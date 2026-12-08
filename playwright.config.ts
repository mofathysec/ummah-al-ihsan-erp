import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  testMatch: "staff.spec.ts",
  workers: 1,
  timeout: 100_000,
  expect: { timeout: 12_000 },
  reporter: "line",
  use: {
    baseURL: process.env.APP_ORIGIN,
    browserName: "chromium",
    trace: "off",
    actionTimeout: 15_000,
    navigationTimeout: 20_000,
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined },
  },
});
