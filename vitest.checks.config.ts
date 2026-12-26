import { defineConfig } from "vitest/config";

// Slower tests that prove the checks themselves work. Run with `pnpm test:checks`.
export default defineConfig({
  test: {
    include: ["packages/tools/setup-test/**/*.test.ts"],
    allowOnly: false,
    testTimeout: 60_000,
  },
});
