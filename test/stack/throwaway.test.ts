import { beforeAll, describe, expect, it } from "bun:test";

import { required } from "@open-workspace/core/shared";
import {
  hooks,
  useFreshWorkspace,
  worker,
  env,
} from "@open-workspace/core/testing";
import { z } from "zod";

useFreshWorkspace();

const origin = "http://example.test";
let adminCookie = "";
let samCookie = "";
let adminId = "";
let samId = "";
let samPrimaryId = "";
let teamInboxId = "";
let teamId = "";

const throwawaySchema = z.object({
  id: z.string(),
  address: z.string(),
  label: z.string().nullable(),
  mailboxId: z.string(),
  enabled: z.boolean(),
});

const errorSchema = z.object({ error: z.object({ message: z.string() }) });

async function call(
  cookie: string,
  path: string,
  init: { method?: string; json?: unknown } = {}
) {
  const response = await worker.fetch(
    new Request(`${origin}${path}`, {
      method: init.method ?? "GET",
      headers: { cookie, origin, "content-type": "application/json" },
      body: init.json === undefined ? undefined : JSON.stringify(init.json),
    })
  );

  const body: unknown = await response.json();

  return { status: response.status, body };
}

function sessionCookie(response: Response) {
  return required(
    response.headers
      .getSetCookie()
      .map((header) => header.split(";", 1)[0] ?? "")
      .find((pair) => pair.startsWith("op_session_dev=")),
    "signing in sets a session cookie"
  );
}

async function create(mailboxId: string, label: string | null = null) {
  const response = await call(samCookie, "/api/throwaway-addresses", {
    method: "POST",
    json: { mailboxId, label },
  });

  expect(response.status).toBe(201);

  return z.object({ address: throwawaySchema }).parse(response.body).address;
}

function setEnabled(id: string, enabled: boolean) {
  return call(samCookie, `/api/throwaway-addresses/${id}`, {
    method: "PATCH",
    json: { enabled },
  });
}

/** Mail for `to` as Email Routing hands it over; Email's rejection, if any. */
async function deliver(to: string) {
  const from = "shop@outside.test";
  const messageId = `${crypto.randomUUID()}@outside.test`;

  const raw = [
    `Received: from mail.outside.test (192.0.2.10)`,
    `        by cloudflare-email.net (cloudflare) id ${messageId.slice(0, 12)}`,
    `        for <${to}>; Sat, 14 Nov 2026 10:00:00 +0000`,
    `Authentication-Results: mx.cloudflare.net; dmarc=pass header.from=outside.test policy.dmarc=reject; spf=pass smtp.mailfrom=${from}`,
    `From: Shop <${from}>`,
    `To: ${to}`,
    "Subject: Your order",
    `Message-ID: <${messageId}>`,
    "",
    "Thanks for your order.",
  ].join("\r\n");

  const result = await hooks.email({ from, to, raw });

  expect(result.error).toBeUndefined();

  return result.rejection;
}

/** The alias core holds for a throwaway, by its address. */
function coreAlias(address: string) {
  const [localPart, domain] = address.split("@");

  return env.DB.prepare(
    `SELECT id, delivery, alias_of AS aliasOf, created_by_user_id AS createdBy
     FROM mailboxes WHERE local_part = ? AND domain = ?`
  )
    .bind(localPart, domain)
    .first<{
      id: string;
      delivery: string;
      aliasOf: string;
      createdBy: string;
    }>();
}

function moduleRow(id: string) {
  return env.DB.prepare(
    "SELECT id, mailbox_id AS mailboxId FROM throwaway_addresses WHERE id = ?"
  )
    .bind(id)
    .first<{ id: string; mailboxId: string | null }>();
}

beforeAll(async () => {
  const bootstrap = await worker.fetch(
    new Request(`${origin}/api/auth/mock/bootstrap`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Admin", email: "admin@example.test" }),
    })
  );

  expect(bootstrap.status).toBe(200);
  adminCookie = sessionCookie(bootstrap);
  adminId = required(
    await env.DB.prepare("SELECT id FROM users WHERE role = 'admin'").first<{
      id: string;
    }>(),
    "the bootstrap creates an admin"
  ).id;

  const invited = await call(adminCookie, "/api/admin/invitations", {
    method: "POST",
    json: { name: "Sam", email: "sam@example.test" },
  });

  samId = z
    .object({ accessLink: z.object({ userId: z.string() }) })
    .parse(invited.body).accessLink.userId;
  await env.DB.prepare("UPDATE users SET status = 'active' WHERE id = ?")
    .bind(samId)
    .run();
  samPrimaryId = required(
    await env.DB.prepare(
      "SELECT id FROM mailboxes WHERE owner_user_id = ? AND is_primary = 1"
    )
      .bind(samId)
      .first<{ id: string }>(),
    "an invited person has a primary mailbox"
  ).id;

  const team = await call(adminCookie, "/api/admin/teams", {
    method: "POST",
    json: {
      name: "Support",
      slug: "support",
      description: null,
      everyone: false,
      members: [{ userId: samId, canSend: true }],
    },
  });

  teamId = z.object({ teamId: z.string() }).parse(team.body).teamId;

  const inbox = await call(adminCookie, "/api/admin/mailboxes", {
    method: "POST",
    json: {
      address: "support@example.test",
      displayName: "Support",
      ownerUserId: null,
      teamId,
      delivery: "inbox",
      listPosting: "workspace",
    },
  });

  teamInboxId = z.object({ mailboxId: z.string() }).parse(inbox.body).mailboxId;

  const login = await worker.fetch(
    new Request(`${origin}/api/auth/mock/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ userId: samId }),
    })
  );

  samCookie = sessionCookie(login);
  await login.json();
});

describe("throwaway addresses", () => {
  it("are core aliases of a mailbox the person can send from", async () => {
    const list = await call(samCookie, "/api/throwaway-addresses");

    expect(list.status).toBe(200);
    expect(
      z
        .object({ mailboxes: z.array(z.object({ id: z.string() })) })
        .parse(list.body)
        .mailboxes.map((mailbox) => mailbox.id)
        .toSorted()
    ).toEqual([samPrimaryId, teamInboxId].toSorted());

    const throwaway = await create(samPrimaryId, "Bike shop");

    expect(throwaway.address).toMatch(/^[a-z]+-[a-z]+-\d{4}@example\.test$/u);
    expect(throwaway).toMatchObject({
      label: "Bike shop",
      mailboxId: samPrimaryId,
      enabled: true,
    });
    expect(await coreAlias(throwaway.address)).toMatchObject({
      delivery: "alias",
      aliasOf: samPrimaryId,
      createdBy: samId,
    });
    expect(await deliver(throwaway.address)).toBeUndefined();
  });

  it("refuses a mailbox the person can't send from", async () => {
    const adminPrimary = required(
      await env.DB.prepare(
        "SELECT id FROM mailboxes WHERE owner_user_id = ? AND is_primary = 1"
      )
        .bind(adminId)
        .first<{ id: string }>(),
      "the admin has a primary mailbox"
    ).id;

    const response = await call(samCookie, "/api/throwaway-addresses", {
      method: "POST",
      json: { mailboxId: adminPrimary, label: null },
    });

    expect(response.status).toBe(403);
  });

  it("off removes the alias so mail is rejected; on brings it back", async () => {
    const throwaway = await create(samPrimaryId);
    const off = await setEnabled(throwaway.id, false);

    expect(off.status).toBe(200);
    expect(
      z.object({ address: throwawaySchema }).parse(off.body).address.enabled
    ).toBe(false);
    expect(await coreAlias(throwaway.address)).toBeNull();
    expect(await moduleRow(throwaway.id)).toEqual({
      id: throwaway.id,
      mailboxId: null,
    });
    expect(await deliver(throwaway.address)).toBeString();

    const on = await setEnabled(throwaway.id, true);

    expect(on.status).toBe(200);
    expect(await coreAlias(throwaway.address)).toMatchObject({
      aliasOf: samPrimaryId,
    });
    expect(await deliver(throwaway.address)).toBeUndefined();
  });

  it("stays off when core refuses the address because it was taken", async () => {
    const throwaway = await create(samPrimaryId);

    await setEnabled(throwaway.id, false);

    const taken = await call(adminCookie, "/api/admin/mailboxes", {
      method: "POST",
      json: {
        address: throwaway.address,
        displayName: "Taken",
        ownerUserId: adminId,
        teamId: null,
        delivery: "inbox",
      },
    });

    expect(taken.status).toBe(201);

    const on = await setEnabled(throwaway.id, true);

    expect(on.status).toBe(409);
    expect(errorSchema.parse(on.body).error.message).toContain("Someone else");
    expect(await moduleRow(throwaway.id)).toMatchObject({ mailboxId: null });
  });

  it("can be deleted, and go when an admin deletes the alias", async () => {
    const mine = await create(samPrimaryId, "Newsletter");

    const deleted = await call(
      samCookie,
      `/api/throwaway-addresses/${mine.id}`,
      { method: "DELETE" }
    );

    expect(deleted.status).toBe(200);
    expect(await moduleRow(mine.id)).toBeNull();
    expect(await coreAlias(mine.address)).toBeNull();
    expect(await deliver(mine.address)).toBeString();

    const other = await create(samPrimaryId, "Forum");
    const alias = required(await coreAlias(other.address), "it is on");

    const removed = await call(
      adminCookie,
      `/api/admin/mailboxes/${alias.id}`,
      { method: "DELETE" }
    );

    expect(removed.status).toBe(200);
    expect(await moduleRow(other.id)).toBeNull();
  });

  it("hold at most 200 per person, turned-off ones included", async () => {
    const { total } = required(
      await env.DB.prepare(
        "SELECT count(*) AS total FROM throwaway_addresses WHERE created_by_user_id = ?"
      )
        .bind(samId)
        .first<{ total: number }>(),
      "count returns a row"
    );

    // Turned-off throwaways, without aliases, up to one below the limit.
    const statements = Array.from({ length: 199 - total }, (_, index) =>
      env.DB.prepare(
        `INSERT INTO throwaway_addresses (id, address, target_mailbox_id, created_by_user_id)
         VALUES (?, ?, ?, ?)`
      ).bind(
        `thr_filler_${index}`,
        `filler-${index}@example.test`,
        samPrimaryId,
        samId
      )
    );

    await env.DB.batch(statements);
    await create(samPrimaryId);

    const over = await call(samCookie, "/api/throwaway-addresses", {
      method: "POST",
      json: { mailboxId: samPrimaryId, label: null },
    });

    expect(over.status).toBe(409);
    expect(errorSchema.parse(over.body).error.message).toContain("200");

    await env.DB.prepare(
      "DELETE FROM throwaway_addresses WHERE id LIKE 'thr_filler_%'"
    ).run();
  });

  it("go when their person loses send access or is disabled", async () => {
    const teamOn = await create(teamInboxId, "Desk");
    const teamOff = await create(teamInboxId, "Desk, off");

    await setEnabled(teamOff.id, false);

    const personal = await create(samPrimaryId, "Mine");

    const offTeam = await call(
      adminCookie,
      `/api/admin/teams/person/${samId}`,
      {
        method: "PATCH",
        json: { add: [], remove: [teamId] },
      }
    );

    expect(offTeam.status).toBe(200);
    expect(await moduleRow(teamOn.id)).toBeNull();
    expect(await moduleRow(teamOff.id)).toBeNull();
    expect(await coreAlias(teamOn.address)).toBeNull();
    expect(await deliver(teamOn.address)).toBeString();
    expect(await moduleRow(personal.id)).not.toBeNull();
    expect(await deliver(personal.address)).toBeUndefined();

    const disabled = await call(adminCookie, `/api/admin/users/${samId}`, {
      method: "PATCH",
      json: { status: "disabled" },
    });

    expect(disabled.status).toBe(200);

    const left = await env.DB.prepare(
      "SELECT count(*) AS total FROM throwaway_addresses WHERE created_by_user_id = ?"
    )
      .bind(samId)
      .first<{ total: number }>();

    expect(left?.total).toBe(0);
    expect(await coreAlias(personal.address)).toBeNull();
    expect(await deliver(personal.address)).toBeString();
  });
});
