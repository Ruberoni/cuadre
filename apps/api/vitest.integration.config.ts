import { defineConfig } from "vitest/config";
import { INTEGRATION_WORKERS } from "./test/test-database.ts";

export default defineConfig({
  test: {
    include: ["src/**/*.int.test.ts"],
    globalSetup: ["./test/integration.setup.ts"],
    setupFiles: ["./test/fast-check.setup.ts"],
    fileParallelism: true,
    maxWorkers: INTEGRATION_WORKERS,
  },
});
