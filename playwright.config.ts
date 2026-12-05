import { defineConfig } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";

const apiPort = process.env.ELFIN_UI_API_PORT || "18787";
const uiPort = process.env.ELFIN_UI_PORT || "5174";
const uiURL = `http://127.0.0.1:${uiPort}`;

export default defineConfig({
  testDir: "tests/ui",
  timeout: 30_000,
  expect: { timeout: 8_000 },
  fullyParallel: false,
  workers: 1,
  retries: 1,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: uiURL,
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  webServer: [
    {
      command: "node tests/ui-api.mjs",
      env: {
        NODE_ENV: "test",
        CITY_CODE: "HH",
        CITY_CODES: "HH",
        DATA_DIR: path.join(tmpdir(), `elfin-ui-pw-${randomUUID()}`),
        DATABASE_URL: "",
        DEMO_CATALOG: "1",
        ENABLE_LIVE_ORDERS: "1",
        ORDER_FIXTURES: "1",
        ORDER_FIXTURE_NOW: "2026-10-28T10:00:00Z",
        JWT_SECRET: "elfin-qa-ui",
        TELEGRAM_BOT_TOKEN: "elfin-qa-ui-bot",
        TELEGRAM_BOT_USERNAME: "elfinappbot",
        TELEGRAM_TEST_MODE: "1",
        TELEGRAM_TEST_IDS: "",
        ALLOW_DEV_AUTH: "1",
        PORT: apiPort,
      },
      url: `http://127.0.0.1:${apiPort}/api/health`,
      reuseExistingServer: false,
      timeout: 20_000,
    },
    {
      command: "npm run dev -- --host 127.0.0.1",
      env: { ELFIN_DEV_API_PORT: apiPort, ELFIN_DEV_UI_PORT: uiPort, VITE_API_BASE_URL: "" },
      url: uiURL,
      reuseExistingServer: false,
      timeout: 20_000,
    },
  ],
});
