import path from "node:path";

import { testWorkspaceStack } from "@open-workspace/core/testing";
import { Email } from "@open-workspace/email/alchemy";

import { ThrowawayAddresses } from "../../alchemy.ts";

/** Core, mail (so inbound mail shows what an alias delivers) and this module, wrapped by worker.ts. */
export const { stack, stackName } = testWorkspaceStack({
  stack: "ThrowawayAddressesTest",
  wrap: { entry: path.join(import.meta.dirname, "worker.ts") },
  modules: [Email(), ThrowawayAddresses()],
});
