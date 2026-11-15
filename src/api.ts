import { apiFetch } from "@open-workspace/core/ui";
import { hc } from "hono/client";

import type { ThrowawayAppType } from "../worker/routes";

/** Typed client for the module's routes; `apiFetch` keeps D1 reads consistent with this tab's writes. */
export const throwawayApi = hc<ThrowawayAppType>(window.location.origin, {
  fetch: apiFetch,
});
