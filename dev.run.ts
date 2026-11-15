import { demoSeed, devWorkspaceStack } from "@open-workspace/core/dev";
import { Email } from "@open-workspace/email/alchemy";

import { ThrowawayAddresses } from "./alchemy.ts";

/**
 * The workspace on your machine with core's demo (`bun run dev`): no
 * Cloudflare account, the demo sign-in, mail, and throwaway addresses
 * under Settings.
 */
const { stack, stackName } = devWorkspaceStack({
  stack: "ThrowawayAddressesDev",
  modules: [Email(), ThrowawayAddresses()],
  seed: [demoSeed],
  port: Number(process.env.PORT ?? 5190),
});

export { stackName };

export default stack;
