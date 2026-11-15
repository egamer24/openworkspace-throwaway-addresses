import type { WorkspaceModule } from "@open-workspace/core/module";

import { THROWAWAY_MODULE, throwawayOauthScopes } from "../shared/module";
import { dropLostThrowaways, throwawayAccountApi } from "./routes";

/** The Worker half: `ThrowawayAddresses()` points the generated Worker entry at this factory (../index.ts). */
export function throwawayAddresses(): WorkspaceModule {
  return {
    name: THROWAWAY_MODULE,
    accountApi: throwawayAccountApi,
    oauthScopes: throwawayOauthScopes,
    // Loaded with the first MCP request only.
    mcpTools: () =>
      import("./mcp").then((tools) => tools.registerThrowawayTools),
    hooks: { mailboxAccessChanged: dropLostThrowaways },
  };
}
