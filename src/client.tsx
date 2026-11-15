import type { ClientModule } from "@open-workspace/core/ui";
import { Shuffle } from "lucide-react";
import { lazy } from "react";

import { THROWAWAY_MODULE } from "../shared/module";

/** The module's part of the browser app: one Settings section, loaded on first open. */
const throwawayAddresses: ClientModule = {
  name: THROWAWAY_MODULE,
  settings: [
    {
      id: "throwaway-addresses",
      label: "Throwaway addresses",
      description: "Random receive-only addresses you can turn off.",
      Icon: Shuffle,
      Component: lazy(() =>
        import("./throwaway-settings").then((module) => ({
          default: module.ThrowawaySettings,
        }))
      ),
    },
  ],
};

export default throwawayAddresses;
