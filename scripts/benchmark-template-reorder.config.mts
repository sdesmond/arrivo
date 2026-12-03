import { defineConfig } from "vitest/config";
import { resolve } from "node:path";

export default defineConfig({
  resolve: { alias: { "@": resolve("./src"), "server-only": resolve("tests/support/server-only.ts") } },
  test: { environment: "node", include: ["scripts/benchmark-template-reorder.integration.ts"], testTimeout: 600000 },
});
