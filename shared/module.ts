/**
 * The module's id, repeated by its three halves: `ThrowawayAddresses()` (its
 * migrations are recorded as `modules/throwaway-addresses/…`, so it never
 * changes), the Worker's `WorkspaceModule.name` and the browser's
 * `ClientModule.name`.
 */
export const THROWAWAY_MODULE = "throwaway-addresses";

/** What an app (an MCP client) may do with the person's own throwaways. */
export const THROWAWAY_READ_SCOPE = "throwaway_addresses.read";
export const THROWAWAY_WRITE_SCOPE = "throwaway_addresses.write";

/** The scopes as the consent screen lists them. An app that asks for nothing may read. */
export const throwawayOauthScopes = {
  group: "throwaway_addresses",
  title: "Throwaway addresses",
  scopes: [
    {
      id: THROWAWAY_READ_SCOPE,
      label: "See your throwaway addresses",
      byDefault: true,
    },
    {
      id: THROWAWAY_WRITE_SCOPE,
      label: "Create, turn off and delete your throwaway addresses",
    },
  ],
};

/** Throwaways each person may hold; turned-off ones count too. */
export const MAX_THROWAWAYS_PER_USER = 200;

export const THROWAWAY_LABEL_MAX = 80;
