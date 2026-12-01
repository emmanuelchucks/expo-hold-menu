import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/web",
  testMatch: "**/*.e2e.ts",
  timeout: 30_000,
  retries: 0,
  projects: [
    { name: "chromium", use: { browserName: "chromium", viewport: { width: 430, height: 860 } } },
    { name: "webkit", use: { browserName: "webkit", viewport: { width: 430, height: 860 } } },
  ],
});
