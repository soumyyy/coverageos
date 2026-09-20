import { defineConfig } from "vitest/config";
export default defineConfig({
  test: { include: ["test/sandbox/**/*.sandbox.test.ts"], testTimeout: 600_000, hookTimeout: 60_000 },
});
