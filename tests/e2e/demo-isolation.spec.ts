import { test, expect } from "@playwright/test";
import { expectNoHorizontalOverflow, FROZEN_NOW } from "./fixtures";

/**
 * Demo Mode isolation suite — runs against the REAL local Next.js auth routes
 * on port 3104 (configured with `APP_PIN=246810`, `APP_DEMO_PIN=0000`, blank
 * Supabase env vars). Proves Demo PIN unlocks only a browser-isolated sample
 * ledger, displays DEMO badge/banner, and never executes live sync writes.
 */
test.describe("Demo Mode isolation (real auth routes)", () => {
  test("Demo PIN 0000 shows Demo badge on desktop, banner on mobile, and blocks live sync writes", async ({
    page,
  }) => {
    const syncPushRequests: { url: string; status: number }[] = [];
    page.on("response", (response) => {
      if (response.url().includes("/api/sync/push")) {
        syncPushRequests.push({
          url: response.url(),
          status: response.status(),
        });
      }
    });

    await page.setViewportSize({ width: 1280, height: 860 });
    await page.clock.setFixedTime(FROZEN_NOW);
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.addStyleTag({
      content: "nextjs-portal { display: none !important; }",
    });

    // Real PIN gate must appear because APP_PIN=246810 is set on the server
    const pinInput = page.locator("#business-pin-input");
    await expect(pinInput).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText(/Demo mode: enter 0000/i)).toBeVisible();

    // Unlock with Demo PIN 0000
    await pinInput.fill("0000");
    await page.getByRole("button", { name: "Unlock Ledger" }).click();

    await expect(
      page.locator('nav[aria-label="Primary navigation"]')
    ).toBeAttached({ timeout: 60_000 });

    // Confirm /api/auth/session reports demo: true
    const sessionCheck = await page.evaluate(async () => {
      const res = await fetch("/api/auth/session", { cache: "no-store" });
      return res.json();
    });
    expect(sessionCheck.demo).toBe(true);
    expect(sessionCheck.authenticated).toBe(true);

    // Desktop Demo pill badge is visible
    await expect(
      page.getByTitle(/Demo mode — sample data only/i)
    ).toBeVisible();
    await expectNoHorizontalOverflow(page);

    // Direct write attempt against /api/sync/push with the demo session cookie MUST return 403
    const directPushStatus = await page.evaluate(async () => {
      const res = await fetch("/api/sync/push", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ deviceId: "demo-test", operations: [] }),
      });
      return res.status;
    });
    expect(directPushStatus).toBe(403);

    // Direct read attempt against /api/sync/pull with the demo session cookie MUST return 403
    const directPullStatus = await page.evaluate(async () => {
      const res = await fetch("/api/sync/pull?mode=full");
      return res.status;
    });
    expect(directPullStatus).toBe(403);

    // Reloading on mobile (390×844) preserves Demo Mode banner & never fires successful sync writes
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.addStyleTag({
      content: "nextjs-portal { display: none !important; }",
    });
    await expect(
      page.getByText(/Demo mode · sample data only — live ledger untouched/i)
    ).toBeVisible({ timeout: 60_000 });
    await expectNoHorizontalOverflow(page);

    // Assert NO live sync push ever returned 2xx
    const successfulPushes = syncPushRequests.filter(
      (r) => r.status >= 200 && r.status < 300
    );
    expect(successfulPushes).toHaveLength(0);
  });
});
