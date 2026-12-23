import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

const src = (p: string) => fileURLToPath(new URL(`./packages/${p}/src/index.ts`, import.meta.url));

export default defineConfig({
  test: {
    include: ["packages/*/test/**/*.test.ts", "apps/*/test/**/*.test.ts"],
    environment: "node",
    alias: {
      "@quarterstack/config": src("config"),
      "@quarterstack/core": src("core"),
      "@quarterstack/db": src("db"),
    },
  },
});
