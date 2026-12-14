import { mkdir } from "node:fs/promises";
import path from "node:path";
import { chromium } from "@playwright/test";

const BASE_URL = "http://localhost:3000";
const STATE_PATH = path.join(process.cwd(), ".auth", "state.json");
const PIN_INPUT = "#business-pin-input";
const PRIMARY_NAV = 'nav[aria-label="Primary navigation"]';

/**
 * One-time per run: save a storageState so the specs start already unlocked.
 *
 * The default run (see playwright.config.ts) launches a dev server on the local
 * file backend, where the app does not require a PIN, so this only records the
 * empty state. If a dev server that requires the business PIN is reused, the
 * gate is unlocked headlessly with the `E2E_PIN` env var and the resulting
 * session cookie is persisted. The PIN is never printed, logged or committed.
 */
export default async function globalSetup(): Promise<void> {
  await mkdir(path.dirname(STATE_PATH), { recursive: true });

  const browser = await chromium.launch();
  const context = await browser.newContext({
    baseURL: BASE_URL,
    timezoneId: "Asia/Kolkata",
    locale: "en-IN",
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();

  await page.goto("/", { waitUntil: "domcontentloaded" });

  // The page first renders a skeleton while /api/auth/session resolves, then
  // either the PIN gate or the workspace. Wait for one of the two.
  await page.waitForFunction(
    (pinSelector) =>
      Boolean(document.querySelector(pinSelector)) ||
      Boolean(document.querySelector('nav[aria-label="Primary navigation"]')),
    PIN_INPUT,
    { timeout: 90_000 }
  );

  if (await page.locator(PIN_INPUT).count()) {
    if (await page.getByText("Business PIN not configured").isVisible()) {
      throw new Error(
        "The dev server reports a misconfigured business PIN (Supabase backend in production mode without APP_PIN). Start a local dev server or fix the server env."
      );
    }

    const pin = process.env.E2E_PIN?.trim();
    if (!pin) {
      throw new Error(
        "The dev server requires the business PIN but E2E_PIN is not set. Re-run with E2E_PIN=<pin> or start the dev server on the local file backend (blank SUPABASE_URL and APP_PIN, as playwright.config.ts does)."
      );
    }

    await page.locator(PIN_INPUT).fill(pin);
    await page.getByRole("button", { name: "Unlock Ledger" }).click();

    const alert = page.getByRole("alert");
    await Promise.race([
      page.locator(PRIMARY_NAV).waitFor({ timeout: 60_000 }),
      alert.waitFor({ timeout: 60_000 }).then(async () => {
        const message = (await alert.textContent())?.trim();
        throw new Error(
          `Headless unlock with E2E_PIN failed: ${message ?? "unknown PIN error"}`
        );
      }),
    ]);
  }

  await context.storageState({ path: STATE_PATH });
  await browser.close();
}
