# Throwaway addresses for OpenWorkspace

A community module for [OpenWorkspace](https://github.com/iivankin/openworkspace).
It adds **Settings → Throwaway addresses**: anyone who can send from a
mailbox generates random receive-only addresses that deliver into it, such as
`quiet-otter-4821@acme.com` for a shop's sign-up form. Each one has a private
label and an on/off switch. A person can have up to 200.

Throwaway addresses only receive mail. Replies go out from the mailbox's own
address.

## Compatibility

**Requires `@open-workspace/core` 0.4.3 or later**, meaning the first release
after 0.4.2. The module uses `createMailboxAddress`, `deleteMailboxAddress` and
`hooks.mailboxAccessChanged`, which reached core's `master` in
iivankin/openworkspace@a8f3245. 0.4.2, the latest release on npm today, doesn't
have them. `package.json` declares the requirement as the peer dependency
`"@open-workspace/core": ">=0.4.3"`.

You also need the mail module, `@open-workspace/email`. Without it nothing
receives mail at any address.

## Install

In your deployment project:

```sh
bun add openworkspace-throwaway-addresses
```

List the module after `Email()` in `alchemy.run.ts`:

```ts
import { Email } from "@open-workspace/email/alchemy";
import { ThrowawayAddresses } from "openworkspace-throwaway-addresses";

OpenWorkspace({
  hostname: "mail.acme.com",
  mailDomains: ["acme.com"],
  modules: [Email(), ThrowawayAddresses()],
});
```

Then run `bun run deploy`. The package already contains its migration
(`migrations/0000_throwaway_addresses.sql`), and core applies it on deploy as
`modules/throwaways/…`, so you don't run `db:generate` for an
installed copy. `bun run db:generate` is only for working on the module: when
you change `worker/schema.ts`, it writes the next migration.

## How it works

- **Each throwaway is a core alias.** Generating one calls core's
  `createMailboxAddress` with delivery `alias` and `aliasOf` set to the
  chosen mailbox. Core runs the same checks as the admin API: the domain must
  be one of the workspace's, the address must be free, and the delivery must
  be valid. It also sends the `mailbox.created` webhook and runs the other
  modules' `mailboxSaved` hooks. If the random address is taken, the module
  tries another one, up to five times. The alias has the same owner or team
  as the mailbox it delivers into, and `createdByUserId` names the person who
  made it. Administrators see it in **Administration → Addresses** with the
  display name "Throwaway address". They never see the label.
- **Who can create one.** Anyone who can send from the mailbox, by core's
  `mailbox_access` view: your own inboxes, and the inboxes of teams where you
  have send rights. Mailing lists and other aliases can't be targets.
- **The module's table** (`throwaway_addresses`) stores the id, the address,
  the alias's mailbox id (null while the throwaway is off), the target
  mailbox, the creator, the label and when it was created.

### Off means the address is removed

The module can't add a check to inbound mail, and core has no "disabled"
state for an address. So **turning a throwaway off deletes its core alias**
with `deleteMailboxAddress`, which sends `mailbox.deleted`. The module keeps
its own row, with the address and the label. **Turning it back on** asks core
to create the same address again as a new alias, with a new mailbox id. That
only works if the address is still free. If someone else has taken it
meanwhile, core refuses, the throwaway stays off, and you can delete it and
generate a new one. The module won't give an address to a new throwaway while
a turned-off throwaway still holds it.

What this means in practice:

- While a throwaway is off, its domain treats its address like any other
  unused one. **If the domain has a catch-all mailbox, mail to a turned-off
  throwaway goes to the catch-all**, not back to the sender. The original
  in-mail version refused it outright. A module can't do that.
- While a throwaway is off, an administrator could give its address to
  someone else, as described above.
- Core's `mailbox.created`/`mailbox.deleted` webhooks fire on every switch.

We considered other options. Changing the alias's delivery isn't possible,
because the module API has no update call. Pointing the alias at a dead
mailbox would still deliver mail somewhere. Deleting the alias is the only
option that really stops delivery.

### Losing access

Core runs `hooks.mailboxAccessChanged` after someone may have lost access to a
mailbox. For example, a person was disabled or taken off a team, a team's send
rights changed, or a team address moved to another team. The module then
looks for throwaways whose creator is no longer `active`, or no longer has
`can_send` on the target in `mailbox_access`. It **deletes them entirely**:
the alias through `deleteMailboxAddress`, and the row with it, whether the
throwaway was on or off. They don't come back if the person regains access
later.

## Data and privacy

The module stores, per throwaway, the address, the label (free text the
person writes, so treat it as personal data), the creator's user id, the
target mailbox id, the alias's mailbox id and the creation time. It stores
nothing about the mail itself. The mail module handles messages.

Rows never outlive what they belong to. The table's foreign keys cascade:

| When this is deleted…                                                 | …the row goes too  |
| --------------------------------------------------------------------- | ------------------ |
| The throwaway, by its owner (Settings, API or MCP)                    | yes                |
| Its alias, by an administrator in Administration → Addresses          | yes                |
| The target mailbox (core deletes the mailbox's aliases first)         | yes                |
| The creator's user account                                            | yes                |
| The creator's access: disabled, or can no longer send from the target | yes (via the hook) |

Labels are never sent to core, webhooks or administrators. The `mailbox.*`
webhooks carry the address and the display name "Throwaway address".

The module doesn't take part in core's backups yet. A restore brings back
core's aliases but not this module's rows, so restored throwaways keep
delivering, and only an administrator can delete them, in Addresses.

## Permissions and scopes

There are no administrator permissions. Everything acts on the signed-in
person's own throwaways. Administrators manage the aliases with core's
Addresses page.

OAuth scopes, for apps and MCP clients:

| Scope                       | Allows                                     | Default |
| --------------------------- | ------------------------------------------ | ------- |
| `throwaway_addresses.read`  | Listing your throwaways                    | yes     |
| `throwaway_addresses.write` | Creating, turning off/on and deleting them | no      |

## API

All routes are under `/api/throwaway-addresses` and need a signed-in person,
either a browser session or an OAuth token with the scope shown.

| Method and path | Scope   | Body                   | Does                                                                                       |
| --------------- | ------- | ---------------------- | ------------------------------------------------------------------------------------------ |
| `GET /`         | `read`  |                        | `{ limit, addresses, mailboxes }`: your throwaways, and the mailboxes a new one may target |
| `POST /`        | `write` | `{ mailboxId, label }` | Generates one (201). 403 without send access, 409 at the limit                             |
| `PATCH /:id`    | `write` | `{ enabled?, label? }` | Turns it off or on, or changes the label. 409 if the address was taken                     |
| `DELETE /:id`   | `write` |                        | Deletes it and its alias                                                                   |

A throwaway looks like
`{ id, address, label, mailboxId, enabled, createdAt }`, where `mailboxId` is
the mailbox it delivers into.

MCP tools: `list_throwaway_addresses` (read), `create_throwaway_address`,
`set_throwaway_address_enabled` and `delete_throwaway_address` (write).

## Developing

Until core 0.4.3 is on npm, the dev dependencies on `@open-workspace/core` and
`@open-workspace/email` point at tarballs in `.core/` (gitignored). To build
them from an installed checkout of iivankin/openworkspace at a8f3245 or later,
run:

```sh
bun scripts/pack-core.ts ../openworkspace
bun install
```

Once core 0.4.3 is published, set both dev dependencies to it and delete
`scripts/pack-core.ts`.

```sh
bun run typecheck
bun run lint && bun run format:check   # upstream's oxlint/oxfmt config
bun run test:unit                      # the address generator
bun run test:stack                     # core + mail + this module on Alchemy's local runtime
bun run dev                            # http://localhost:5190, "Open seeded local demo"
```

## License

Apache-2.0, like OpenWorkspace. `tools/oxlint/anti-slop` is vendored from
upstream under its MIT license.
