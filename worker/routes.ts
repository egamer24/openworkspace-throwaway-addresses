import {
  apiError,
  createDb,
  createId,
  createMailboxAddress,
  deleteMailboxAddress,
  mailboxAccess,
  mailboxAddressSql,
  mailboxes,
  oauthScope,
  requireAuth,
  users,
  zValidator,
} from "@open-workspace/core/module";
import type { AppEnv, Database } from "@open-workspace/core/module";
import { and, count, desc, eq, isNull, notExists } from "drizzle-orm";
import { Hono } from "hono";
import type { Context } from "hono";
import { z } from "zod";

import {
  MAX_THROWAWAYS_PER_USER,
  THROWAWAY_LABEL_MAX,
  THROWAWAY_READ_SCOPE,
  THROWAWAY_WRITE_SCOPE,
} from "../shared/module";
import { throwawayAddresses } from "./schema";
import { throwawayLocalPart } from "./words";

type Defer = (task: Promise<unknown>) => void;

type Row = typeof throwawayAddresses.$inferSelect;

const labelSchema = z
  .string()
  .trim()
  .max(THROWAWAY_LABEL_MAX)
  .transform((value) => value || null)
  .nullable();

export const createThrowawaySchema = z.object({
  mailboxId: z.string().min(1),
  label: labelSchema.default(null),
});

export const updateThrowawaySchema = z
  .object({ enabled: z.boolean().optional(), label: labelSchema.optional() })
  .refine(
    (input) => input.enabled !== undefined || input.label !== undefined,
    "Nothing to update"
  );

/** What the API shows: `mailboxId` is the mailbox it delivers into. */
function view(row: Row) {
  return {
    id: row.id,
    address: row.address,
    label: row.label,
    mailboxId: row.targetMailboxId,
    enabled: row.mailboxId !== null,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Mailboxes `userId` may send from (`mailbox_access`, inboxes only), which a throwaway may deliver into. */
function sendableMailboxes(db: Database, userId: string, mailboxId?: string) {
  return db
    .select({
      id: mailboxes.id,
      address: mailboxAddressSql,
      domain: mailboxes.domain,
      ownerUserId: mailboxes.ownerUserId,
      teamId: mailboxes.teamId,
    })
    .from(mailboxAccess)
    .innerJoin(mailboxes, eq(mailboxes.id, mailboxAccess.mailboxId))
    .where(
      and(
        eq(mailboxAccess.userId, userId),
        eq(mailboxAccess.canSend, true),
        mailboxId ? eq(mailboxes.id, mailboxId) : undefined
      )
    )
    .orderBy(mailboxAddressSql);
}

type Target = Awaited<ReturnType<typeof sendableMailboxes>>[number];

/** Asks core for `address` as an alias of `target`, with core's checks and webhooks. */
function createAlias(
  c: Context<AppEnv>,
  db: Database,
  address: string,
  target: Target
) {
  return createMailboxAddress(
    c.env,
    db,
    {
      address,
      // Admins see this in Addresses; the label stays private.
      displayName: "Throwaway address",
      ownerUserId: target.ownerUserId,
      teamId: target.teamId,
      delivery: "alias",
      aliasOf: target.id,
    },
    c.get("user").id,
    defer(c)
  );
}

function defer(c: Context<AppEnv>): Defer {
  return (task) => c.executionCtx.waitUntil(task);
}

function ownRow(db: Database, userId: string, id: string) {
  return db
    .select()
    .from(throwawayAddresses)
    .where(
      and(
        eq(throwawayAddresses.id, id),
        eq(throwawayAddresses.createdByUserId, userId)
      )
    )
    .then((rows) => rows[0]);
}

function notFound(c: Context<AppEnv>) {
  return apiError(c, 404, "NOT_FOUND", "Throwaway address not found");
}

function retry(c: Context<AppEnv>) {
  return apiError(
    c,
    409,
    "CONFLICT",
    "The address changed meanwhile; try again"
  );
}

/**
 * Turns a throwaway off: forgets its alias first, so deleting the alias
 * doesn't take the row with it (the foreign key cascades), then deletes the
 * alias through core. Mail to the address is then refused like any unknown
 * address. False if core didn't delete it; the row keeps its alias then.
 */
async function turnOff(env: Env, db: Database, row: Row, later: Defer) {
  if (!row.mailboxId) return true;

  await db
    .update(throwawayAddresses)
    .set({ mailboxId: null })
    .where(eq(throwawayAddresses.id, row.id));

  const result = await deleteMailboxAddress(env, db, row.mailboxId, later);

  if (result === "deleted") return true;

  await db
    .update(throwawayAddresses)
    .set({ mailboxId: row.mailboxId })
    .where(eq(throwawayAddresses.id, row.id));

  return false;
}

/**
 * Turns a throwaway on again: core creates the same address as a new alias,
 * if it is still free and the creator may still send from the target.
 */
async function turnOn(c: Context<AppEnv>, db: Database, row: Row) {
  const [target] = await sendableMailboxes(
    db,
    row.createdByUserId,
    row.targetMailboxId
  );

  if (!target) {
    return apiError(c, 403, "FORBIDDEN", "Send access is required");
  }

  const created = await createAlias(c, db, row.address, target);

  if (!("mailboxId" in created)) {
    return apiError(
      c,
      created.status === 409 ? 409 : 400,
      created.status === 409 ? "CONFLICT" : "BAD_REQUEST",
      created.status === 409
        ? "Someone else uses this address now; delete it and generate a new one"
        : created.refusal
    );
  }

  const [updated] = await db
    .update(throwawayAddresses)
    .set({ mailboxId: created.mailboxId })
    .where(
      and(
        eq(throwawayAddresses.id, row.id),
        isNull(throwawayAddresses.mailboxId)
      )
    )
    .returning();

  if (!updated) {
    // Deleted or turned on meanwhile: the alias just made has no row.
    await deleteMailboxAddress(c.env, db, created.mailboxId, defer(c));

    return retry(c);
  }

  return c.json({ ok: true as const, address: view(updated) });
}

/**
 * Settings → Throwaway addresses, for the browser and, through the MCP
 * server, for apps: every route declares the OAuth scope a token needs, and
 * acts only on the signed-in person's own throwaways.
 */
const throwawayRoutes = new Hono<AppEnv>()
  .use("*", requireAuth)
  .get("/", oauthScope(THROWAWAY_READ_SCOPE), async (c) => {
    const db = createDb(c.env.DB);
    const userId = c.get("user").id;

    const [rows, sendable] = await Promise.all([
      db
        .select()
        .from(throwawayAddresses)
        .where(eq(throwawayAddresses.createdByUserId, userId))
        .orderBy(desc(throwawayAddresses.createdAt)),
      sendableMailboxes(db, userId),
    ]);

    return c.json({
      ok: true as const,
      limit: MAX_THROWAWAYS_PER_USER,
      addresses: rows.map(view),
      mailboxes: sendable.map(({ id, address }) => ({ id, address })),
    });
  })
  .post(
    "/",
    oauthScope(THROWAWAY_WRITE_SCOPE),
    zValidator("json", createThrowawaySchema),
    async (c) => {
      const db = createDb(c.env.DB);
      const userId = c.get("user").id;
      const input = c.req.valid("json");
      const [target] = await sendableMailboxes(db, userId, input.mailboxId);

      if (!target) {
        return apiError(c, 403, "FORBIDDEN", "Send access is required");
      }

      // ponytail: two creates at once can pass this at 199; a cap, not a quota.
      const [held] = await db
        .select({ total: count() })
        .from(throwawayAddresses)
        .where(eq(throwawayAddresses.createdByUserId, userId));

      if ((held?.total ?? 0) >= MAX_THROWAWAYS_PER_USER) {
        return apiError(
          c,
          409,
          "CONFLICT",
          `You can have at most ${MAX_THROWAWAYS_PER_USER} throwaway addresses`
        );
      }

      for (let attempt = 0; attempt < 5; attempt += 1) {
        const address = `${throwawayLocalPart()}@${target.domain}`;
        // oxlint-disable-next-line eslint/no-await-in-loop -- retries only on a collision, which is rare
        const created = await createAlias(c, db, address, target);

        if (!("mailboxId" in created)) {
          if (created.status === 409) continue;

          return apiError(c, 400, "BAD_REQUEST", created.refusal);
        }

        // oxlint-disable-next-line eslint/no-await-in-loop -- as above
        const [row] = await db
          .insert(throwawayAddresses)
          .values({
            id: createId("thr"),
            address,
            mailboxId: created.mailboxId,
            targetMailboxId: target.id,
            createdByUserId: userId,
            label: input.label,
          })
          // Another throwaway, turned off, still holds the address.
          .onConflictDoNothing()
          .returning();

        if (row) return c.json({ ok: true as const, address: view(row) }, 201);

        // oxlint-disable-next-line eslint/no-await-in-loop -- as above
        await deleteMailboxAddress(c.env, db, created.mailboxId, defer(c));
      }

      return apiError(c, 409, "CONFLICT", "No free address found; try again");
    }
  )
  .patch(
    "/:id",
    oauthScope(THROWAWAY_WRITE_SCOPE),
    zValidator("json", updateThrowawaySchema),
    async (c) => {
      const db = createDb(c.env.DB);
      const input = c.req.valid("json");
      let row = await ownRow(db, c.get("user").id, c.req.param("id"));

      if (!row) return notFound(c);

      if (input.label !== undefined) {
        [row] = await db
          .update(throwawayAddresses)
          .set({ label: input.label })
          .where(eq(throwawayAddresses.id, row.id))
          .returning();

        if (!row) return notFound(c);
      }

      if (input.enabled === true && !row.mailboxId) {
        return turnOn(c, db, row);
      }

      if (input.enabled === false && row.mailboxId) {
        if (!(await turnOff(c.env, db, row, defer(c)))) return retry(c);

        row = { ...row, mailboxId: null };
      }

      return c.json({ ok: true as const, address: view(row) });
    }
  )
  .delete("/:id", oauthScope(THROWAWAY_WRITE_SCOPE), async (c) => {
    const db = createDb(c.env.DB);
    const row = await ownRow(db, c.get("user").id, c.req.param("id"));

    if (!row) return notFound(c);

    if (!(await turnOff(c.env, db, row, defer(c)))) return retry(c);

    await db
      .delete(throwawayAddresses)
      .where(eq(throwawayAddresses.id, row.id));

    return c.json({ ok: true as const });
  });

/**
 * `hooks.mailboxAccessChanged`: deletes every throwaway whose creator is no
 * longer active or may no longer send from its target, with its alias if it
 * is on. Its label goes with it; nothing of it is kept.
 */
export async function dropLostThrowaways(env: Env, later: Defer) {
  const db = createDb(env.DB);

  const lost = await db
    .select()
    .from(throwawayAddresses)
    .where(
      notExists(
        db
          .select({ one: mailboxAccess.mailboxId })
          .from(mailboxAccess)
          .innerJoin(users, eq(users.id, mailboxAccess.userId))
          .where(
            and(
              eq(mailboxAccess.mailboxId, throwawayAddresses.targetMailboxId),
              eq(mailboxAccess.userId, throwawayAddresses.createdByUserId),
              eq(mailboxAccess.canSend, true),
              eq(users.status, "active")
            )
          )
      )
    );

  // An alias's row goes with it (the foreign key cascades); one core
  // couldn't delete stays, and the next access change tries again.
  // ponytail: one request deletes them all; a person with hundreds on can
  // reach the Worker's subrequest limit, then a queue would spread it out.
  await Promise.all(
    lost.map((row) =>
      row.mailboxId
        ? deleteMailboxAddress(env, db, row.mailboxId, later)
        : db.delete(throwawayAddresses).where(eq(throwawayAddresses.id, row.id))
    )
  );
}

/** Routes under /api: the browser's, and the MCP tools' backend. */
export const throwawayAccountApi = new Hono<AppEnv>().route(
  "/throwaway-addresses",
  throwawayRoutes
);

/** The module's routes as the browser's typed client sees them. */
export const throwawayBrowserApi = new Hono<AppEnv>().route(
  "/api",
  throwawayAccountApi
);

export type ThrowawayAppType = typeof throwawayBrowserApi;
