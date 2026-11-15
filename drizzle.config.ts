import { defineConfig } from "drizzle-kit";

// The module's D1 table. Migrations ship with the package and run on deploy,
// recorded as modules/throwaway-addresses/<file>: never rename the module or its files.
export default defineConfig({
  schema: "./worker/schema.ts",
  out: "./migrations",
  dialect: "sqlite",
});
