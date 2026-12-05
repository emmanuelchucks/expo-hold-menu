import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/web",
  testMatch: "**/*.e2e.ts",
  timeout: 30_000,
  retries: 0,
  projects: [
    { name: "chromium-desktop", use: { browserName: "chromium", viewport: { width: 1280, height: 800 } } },
    { name: "chromium-mobile", use: { browserName: "chromium", viewport: { width: 390, height: 844 } } },
    { name: "webkit-mobile", use: { browserName: "webkit", viewport: { width: 390, height: 844 } } },
  ],
});
