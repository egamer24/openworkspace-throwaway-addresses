import { entityIdSchema, runTool } from "@open-workspace/core/module";
import type { McpToolRegistrar } from "@open-workspace/core/module";
import { z } from "zod";

import {
  THROWAWAY_LABEL_MAX,
  THROWAWAY_READ_SCOPE,
  THROWAWAY_WRITE_SCOPE,
} from "../shared/module";

const write = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
};

const path = (id: string) => `/throwaway-addresses/${encodeURIComponent(id)}`;

/**
 * Settings → Throwaway addresses as MCP tools. Each is registered through
 * `tool(scope)` and calls the module's own routes in-process (`api`), which
 * check the person's access again.
 */
export const registerThrowawayTools: McpToolRegistrar = (tool, { api }) => {
  tool(THROWAWAY_READ_SCOPE)(
    "list_throwaway_addresses",
    {
      title: "List throwaway addresses",
      description:
        "List the receive-only throwaway addresses the user generated, with their labels, the mailbox each delivers into and whether it is on, and the mailboxes a new one can deliver into.",
      annotations: { ...write, readOnlyHint: true, idempotentHint: true },
    },
    () => runTool(() => api.json("/throwaway-addresses"))
  );

  tool(THROWAWAY_WRITE_SCOPE)(
    "create_throwaway_address",
    {
      title: "Create a throwaway address",
      description:
        "Generate a random receive-only address (like quiet-otter-4821@domain) that delivers into a mailbox the user can send from. Replies still come from the mailbox's own address.",
      inputSchema: z.object({
        mailboxId: entityIdSchema.describe(
          "The mailbox it delivers into, from list_throwaway_addresses."
        ),
        label: z
          .string()
          .trim()
          .max(THROWAWAY_LABEL_MAX)
          .optional()
          .describe("Private note, such as the site the address is for."),
      }),
      annotations: write,
    },
    ({ mailboxId, label }) =>
      runTool(() =>
        api.json("/throwaway-addresses", {
          method: "POST",
          json: { mailboxId, label: label ?? null },
        })
      )
  );

  tool(THROWAWAY_WRITE_SCOPE)(
    "set_throwaway_address_enabled",
    {
      title: "Turn a throwaway address on or off",
      description:
        "Off removes the address from the workspace, so mail to it is rejected like mail to an unknown address (or reaches the domain's catch-all, if it has one). On creates it again, if nobody took it meanwhile.",
      inputSchema: z.object({
        addressId: entityIdSchema,
        enabled: z.boolean(),
      }),
      annotations: { ...write, idempotentHint: true },
    },
    ({ addressId, enabled }) =>
      runTool(() =>
        api.json(path(addressId), { method: "PATCH", json: { enabled } })
      )
  );

  tool(THROWAWAY_WRITE_SCOPE)(
    "delete_throwaway_address",
    {
      title: "Delete a throwaway address",
      description:
        "Delete a throwaway address and its label for good. Mail to it is rejected from then on.",
      inputSchema: z.object({ addressId: entityIdSchema }),
      annotations: { ...write, destructiveHint: true },
    },
    ({ addressId }) =>
      runTool(() => api.json(path(addressId), { method: "DELETE" }))
  );
};
