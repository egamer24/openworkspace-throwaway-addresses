import { join } from "node:path";

import type { WorkspaceModuleInfra } from "@open-workspace/core/alchemy";

import { THROWAWAY_MODULE } from "./shared/module";

/**
 * Throwaway addresses' Alchemy half, listed after mail in
 * `OpenWorkspace({ modules: [Email(), ThrowawayAddresses()] })`: where its
 * Worker code, its migrations and its Settings section are. It keeps its
 * rows in the workspace's D1 database and its addresses in core's, so it
 * declares no resources of its own.
 */
export function ThrowawayAddresses(): WorkspaceModuleInfra {
  return {
    name: THROWAWAY_MODULE,
    server: { entry: join(import.meta.dirname, "index.ts") },
    migrations: join(import.meta.dirname, "migrations"),
    client: { entry: join(import.meta.dirname, "src", "client.tsx") },
  };
}
