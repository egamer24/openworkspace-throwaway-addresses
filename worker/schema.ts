import { mailboxes, users } from "@open-workspace/core/module";
import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

/**
 * A person's throwaway addresses. While one is on, `mailboxId` is the core
 * alias (delivery `alias`, `alias_of` = `targetMailboxId`) that receives its
 * mail; turning it off deletes that alias and leaves `mailboxId` null.
 *
 * Every row goes with what it points to: deleting the alias (core's
 * Addresses page, or the access recheck), the target mailbox, or the person
 * deletes the row in the same statement. `bun run db:generate` writes the
 * migrations to ../migrations.
 */
export const throwawayAddresses = sqliteTable(
  "throwaway_addresses",
  {
    id: text("id").primaryKey(),
    /** Kept while off, so turning it on again asks core for the same address. */
    address: text("address").notNull().unique(),
    mailboxId: text("mailbox_id")
      .unique()
      .references(() => mailboxes.id, { onDelete: "cascade" }),
    targetMailboxId: text("target_mailbox_id")
      .notNull()
      .references(() => mailboxes.id, { onDelete: "cascade" }),
    createdByUserId: text("created_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Private to the creator; never sent to core or shown to admins. */
    label: text("label"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (table) => [
    index("throwaway_addresses_creator_idx").on(
      table.createdByUserId,
      table.createdAt
    ),
  ]
);
