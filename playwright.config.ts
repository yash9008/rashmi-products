import { defineConfig, devices } from "@playwright/test";

const BASE_URL = "http://localhost:3000";

/**
 * Visual-regression suite for the Statements tab.
 *
 * Determinism:
 * - The suite drives the app's deterministic local-file backend. The dev server
 *   is launched with the Supabase credentials blanked out (`webServer.env`
 *   below), so the app falls back to `data/ledger.json` exactly as documented in
 *   PRODUCT.md. Against the live Supabase backend every screenshot would move
 *   whenever the owner records an entry, and the PIN gate would demand the real
 *   business PIN on every run.
 * - `reuseExistingServer` stays `true`. If a dev server is already on :3000 it
 *   is used as-is with its own env (possibly the live Supabase backend). The
 *   global setup then unlocks through the PIN gate with `E2E_PIN` if one is
 *   shown, and the snapshots only match when the data matches the baselines.
 *   For reproducible baselines, run with no dev server already listening.
 * - Nothing here writes data: the specs only navigate, scroll and click view
 *   toggles, `/api/sync/push` is blocked in the specs, and the local backend's
 *   pull is a read of `data/ledger.json`.
 */
export default defineConfig({
  testDir: "./tests/visual",
  fullyParallel: false,
  workers: 1,
  reporter: "line",
  globalSetup: "./tests/visual/global-setup.ts",
  timeout: 90_000,
  expect: {
    timeout: 15_000,
    toHaveScreenshot: {
      animations: "disabled",
      caret: "hide",
      maxDiffPixelRatio: 0.02,
    },
  },
  // Stable file names: `statement-desktop-dark.png` instead of the default
  // project/platform suffix. This suite targets the owner's Mac only.
  snapshotPathTemplate: "{testDir}/{testFilePath}-snapshots/{arg}{ext}",
  use: {
    baseURL: BASE_URL,
    storageState: ".auth/state.json",
    deviceScaleFactor: 1,
    // Pinned so "today" (MTD statement window, default month) is identical
    // regardless of the machine or the browser locale.
    timezoneId: "Asia/Kolkata",
    locale: "en-IN",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "npm run dev",
    url: BASE_URL,
    reuseExistingServer: true,
    timeout: 240_000,
    stdout: "ignore",
    stderr: "pipe",
    env: {
      SUPABASE_URL: "",
      SUPABASE_SERVICE_ROLE_KEY: "",
      APP_PIN: "",
      SESSION_SECRET: "",
    },
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 1,
      },
    },
  ],
});
