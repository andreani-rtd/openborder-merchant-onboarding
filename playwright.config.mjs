import { defineConfig } from "@playwright/test";

// Headless Chrome by default. PLAYWRIGHT_CHANNEL=chromium uses Playwright's bundled browser instead.
export default defineConfig({
  testDir: "test/ui",
  testMatch: "*.spec.mjs",
  timeout: 30_000,
  workers: 2,
  reporter: process.env.CI ? "line" : "list",
  use: {
    channel: process.env.PLAYWRIGHT_CHANNEL || "chrome",
    headless: true,
    viewport: { width: 1280, height: 900 },
    video: process.env.PW_VIDEO ? "on" : "off",
    trace: "retain-on-failure",
  },
});
