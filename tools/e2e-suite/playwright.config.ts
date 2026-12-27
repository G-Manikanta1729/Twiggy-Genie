import fs from "node:fs";
import { defineConfig, devices } from "@playwright/test";

const DEFAULT_CHROME_WIN =
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

const customExecutable =
  process.env.CHROME_PATH ||
  (fs.existsSync(DEFAULT_CHROME_WIN) ? DEFAULT_CHROME_WIN : undefined);

export default defineConfig({
  testDir: "./tests",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [
    ["list"],
    ["html", { outputFolder: "playwright-report", open: "never" }],
    ["json", { outputFile: "test-results/summary.json" }],
  ],
  use: {
    baseURL: (
      process.env.FRONTEND_URL || "https://twiggy-genie-pied-nine.vercel.app"
    ).replace(/\/+$/, ""),
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    screenshot: "on",
    // Default trace off globally so raw auth headers / cookies / localStorage are NEVER captured in traces
    trace: "off",
    video: "retain-on-failure",
    launchOptions: customExecutable
      ? { executablePath: customExecutable }
      : undefined,
  },
  projects: [
    {
      name: "readonly-desktop",
      testMatch: /frontend\.readonly\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1280, height: 800 },
        // Safe: unauthenticated public pages only
        trace: "retain-on-failure",
      },
    },
    {
      name: "readonly-mobile",
      testMatch: /frontend\.mobile\.spec\.ts/,
      use: {
        ...devices["Pixel 5"],
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        // Safe: unauthenticated public pages only
        trace: "retain-on-failure",
      },
    },
    {
      name: "api-readonly",
      testMatch: /api\.readonly\.spec\.ts/,
    },
    {
      name: "write-e2e",
      testMatch: /e2e\.write\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1280, height: 800 },
        // Authenticated session: use sanitized telemetry JSON + milestone screenshots instead of raw trace.zip
        trace: "off",
      },
    },
    {
      name: "mcp",
      testMatch: /mcp\.spec\.ts/,
      use: {
        trace: "off",
      },
    },
  ],
});
