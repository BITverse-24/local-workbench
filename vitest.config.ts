import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["core/tests/**/*.test.ts", "cli/tests/**/*.test.ts", "backend/tests/**/*.test.ts", "ai/**/*.test.ts"],
    environment: "node",
    testTimeout: 30000,
  },
});






