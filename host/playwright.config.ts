import { defineConfig } from "@playwright/test";

// The built host (`host/out`) under Playwright's `_electron`; `npm run test:host` builds first.
export default defineConfig({
  globalSetup: "./first-start.ts",
  testDir: "tests",
  testMatch: "*.e2e.ts",
  outputDir: "test-results",
  timeout: 180_000,
  workers: 1,
  reporter: "list",
});
