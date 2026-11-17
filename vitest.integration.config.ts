import { defineConfig } from "vitest/config";
import base from "./vitest.config.ts";

export default defineConfig({
  ...base,
  test: {
    ...base.test,
    include: ["tests/integration/**/*.test.ts"],
    hookTimeout: 60000,
    testTimeout: 15000,
    fileParallelism: false,
  },
});
