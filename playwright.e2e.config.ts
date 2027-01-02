import { defineConfig, devices } from "@playwright/test";

const PORT = 3104;
const BASE_URL = `http://localhost:${PORT}`;

/**
 * Full E2E + visual regression suite (Web + Mobile PWA).
 *
 * Isolation guarantees:
 * - Always runs against a dedicated local Next.js server on port 3104 with
 *   Supabase env vars blanked out and a known test PIN (`APP_PIN=246810`,
 *   `APP_DEMO_PIN=0000`) so Demo Mode isolation tests hit real auth routes
 *   without ever touching live Supabase or `data/ledger.json`.
 * - Functional specs mock `/api/auth/session`, `/api/sync/pull`, and
 *   `/api/sync/push` per test with deterministic fixtures pinned to
 *   2 Jan 2027 12:00 IST.
 */
export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  reporter: "line",
  timeout: 90_000,
  expect: {
    timeout: 15_000,
    toHaveScreenshot: {
      animations: "disabled",
      caret: "hide",
      maxDiffPixelRatio: 0.02,
    },
  },
  snapshotPathTemplate: "{testDir}/{testFilePath}-snapshots/{arg}{ext}",
  use: {
    baseURL: BASE_URL,
    deviceScaleFactor: 1,
    timezoneId: "Asia/Kolkata",
    locale: "en-IN",
    trace: "retain-on-failure",
  },
  webServer: {
    command: `npm run dev -- --port ${PORT}`,
    url: BASE_URL,
    reuseExistingServer: false,
    timeout: 240_000,
    stdout: "ignore",
    stderr: "pipe",
    env: {
      PORT: String(PORT),
      SUPABASE_URL: "",
      SUPABASE_SERVICE_ROLE_KEY: "",
      APP_PIN: "246810",
      APP_DEMO_PIN: "0000",
      SESSION_SECRET: "e2e-test-session-secret-0123456789",
    },
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1280, height: 860 },
        deviceScaleFactor: 1,
      },
    },
  ],
});
