import { test, expect, type Locator, type Page } from "@playwright/test";

/**
 * Statements visual-regression baselines (dark-first, plus a light sanity pair).
 *
 * Read-only by construction:
 * - The specs only navigate, scroll, open the period picker and click view
 *   toggles — no entry is ever added, edited or submitted.
 * - `/api/sync/push` is blocked for every test so nothing can write a real
 *   ledger row through the sync outbox (a previous screenshot run created a
 *   real test payment this way). All navigation requests are GETs.
 *
 * Determinism:
 * - The app clock is frozen at FROZEN_NOW so "today" (the default statement
 *   month, the MTD as-of date and the chart windows) does not drift between
 *   runs. The baselines are generated against the repo's local-file ledger
 *   (`data/ledger.json`); see playwright.config.ts.
 * - Theme is applied through the same `rashmi-theme` localStorage key the
 *   inline <head> script in src/app/layout.tsx reads.
 */

const FROZEN_NOW = new Date("2026-12-13T12:00:00+05:30"); // Sun 13 Dec 2026, IST

type Theme = "dark" | "light";

test.beforeEach(async ({ page }) => {
  // Block every write path before the app can fire one.
  await page.route("**/api/sync/push", (route) => route.abort());

  // Freeze Date without faking timers, so hydration, ResizeObserver and fonts
  // behave exactly like a normal session.
  await page.clock.setFixedTime(FROZEN_NOW);
});

/** Opens the app, switches to Statements and waits until the tab is settled. */
async function gotoStatements(page: Page, theme: Theme) {
  await page.addInitScript((value: string) => {
    window.localStorage.setItem("rashmi-theme", value);
  }, theme);

  // The workspace pulls once on hydration. Waiting for that read guarantees the
  // ledger is loaded before we snapshot.
  const nav = () => {
    const width = page.viewportSize()?.width ?? 1440;
    return page.getByRole("navigation", {
      name: width >= 768 ? "Primary navigation" : "Mobile navigation",
    });
  };

  const pull = page.waitForResponse(
    (response) => response.url().includes("/api/sync/pull"),
    { timeout: 90_000 }
  );

  await page.goto("/", { waitUntil: "domcontentloaded" });

  // The Next dev build badge is a dev-only overlay that would otherwise sit in
  // the snapshots and intercept pointer events over the mobile tab bar. Hide it
  // so the baselines only contain the app's own UI.
  await page.addStyleTag({
    content: "nextjs-portal { display: none !important; }",
  });

  await page
    .locator('nav[aria-label="Primary navigation"]')
    // `attached`, not visible: below `md` the desktop rail is display:none and
    // the workspace is reached through the fixed bottom tab bar instead.
    .waitFor({ state: "attached", timeout: 90_000 })
    .catch(() => {
      throw new Error(
        "Workspace never unlocked. If the dev server requires the business PIN, set E2E_PIN (the auth step lives in tests/visual/global-setup.ts), or start the dev server on the local file backend as playwright.config.ts does."
      );
    });

  expect((await pull).ok()).toBeTruthy();

  await nav().getByRole("button", { name: /^Statements/ }).click();
  await expect(
    page.getByRole("heading", { name: "Daily Cashflow" })
  ).toBeVisible();

  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await settle(page);
}

/** Two frames + a beat, so ResizeObserver measurements and layout settle. */
async function settle(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      )
  );
  await page.waitForTimeout(150);
}

/** Park the pointer where no chart bar, tooltip or row can be hovered. */
async function parkMouse(page: Page) {
  await page.mouse.move(1, 1);
}

/**
 * Scrolls an element to the top of the page scroller, then shifts it down by
 * the sticky TopBar height so its heading is not hidden underneath it.
 */
async function scrollBelowHeader(page: Page, locator: Locator) {
  await locator.evaluate((element) =>
    element.scrollIntoView({ block: "start" })
  );
  await locator.evaluate((element) => {
    let node: HTMLElement | null = element.parentElement;
    while (node) {
      const style = window.getComputedStyle(node);
      if (
        /(auto|scroll)/.test(style.overflowY) &&
        node.scrollHeight > node.clientHeight
      ) {
        node.scrollTop = Math.max(0, node.scrollTop - 72);
        return;
      }
      node = node.parentElement;
    }
    const scroller = document.scrollingElement as HTMLElement | null;
    if (scroller) scroller.scrollTop = Math.max(0, scroller.scrollTop - 72);
  });
}

async function scrollToTop(page: Page) {
  await page.evaluate(() => {
    const scroller = document.scrollingElement as HTMLElement | null;
    if (scroller) scroller.scrollTop = 0;
    for (const node of Array.from(document.querySelectorAll<HTMLElement>("*"))) {
      const style = window.getComputedStyle(node);
      if (/(auto|scroll)/.test(style.overflowY)) node.scrollTop = 0;
    }
  });
}

test.describe("statements dark", () => {
  test("desktop top", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoStatements(page, "dark");
    await parkMouse(page);
    await expect(page).toHaveScreenshot("statement-desktop-dark.png");
  });

  test("desktop scrolled to Business Mix / Udhari Collection", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoStatements(page, "dark");

    const businessMix = page.getByRole("heading", { name: "Business Mix" });
    await expect(businessMix).toBeVisible();
    await scrollBelowHeader(page, businessMix);
    await settle(page);
    await parkMouse(page);

    await expect(page).toHaveScreenshot("statement-scrolled-dark.png");
  });

  test("desktop cumulative chart mode", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoStatements(page, "dark");

    const chart = page.getByRole("region", { name: "Daily cashflow chart" });
    await scrollBelowHeader(page, chart);

    await page
      .getByRole("group", { name: "Chart mode" })
      .getByRole("button", { name: "Cumulative Profit" })
      .click();

    await expect(
      page.getByRole("img", { name: "Cumulative profit across the period" })
    ).toBeVisible();
    await expect(
      chart.getByText("Cash Profit (Received)")
    ).toBeVisible();

    // The plot is measured from its container width; let the observer settle.
    await settle(page);
    await parkMouse(page);

    await expect(page).toHaveScreenshot("chart-cumulative-dark.png");
  });

  test("desktop empty month", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoStatements(page, "dark");

    // `listAvailableMonths` only lists months that have data, so an empty month
    // is not in the picker list. Walk back with the picker's "Previous month"
    // step until the app itself shows its empty-period card (round 7 replaced
    // the old "has no entries yet" banner with an `Empty period` section); that
    // keeps the choice deterministic against whatever months the ledger holds.
    const emptyBanner = page.getByRole("region", { name: "Empty period" });
    const periodTrigger = page.getByRole("button", {
      name: /^Choose statement period:/,
    });
    let found = false;
    for (let step = 0; step < 36 && !found; step += 1) {
      if (await emptyBanner.isVisible().catch(() => false)) {
        found = true;
        break;
      }
      const before = await periodTrigger.getAttribute("aria-label");
      await page.getByRole("button", { name: "Previous month" }).click();
      await expect(periodTrigger).not.toHaveAttribute(
        "aria-label",
        before ?? ""
      );
    }
    test.skip(
      !found,
      "No reliably empty month reachable from the month picker (every listed month has data and 36 months back all had entries)."
    );

    await scrollToTop(page);
    await settle(page);
    await parkMouse(page);

    await expect(page).toHaveScreenshot("statement-empty-dark.png");
  });

  test("desktop Bank / Online register", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoStatements(page, "dark");

    await page
      .getByRole("group", { name: "Statement view" })
      .getByRole("button", { name: "Bank / Online" })
      .click();

    await expect(
      page.getByLabel("Search online register entries")
    ).toBeVisible();
    await scrollToTop(page);
    await settle(page);
    await parkMouse(page);

    await expect(page).toHaveScreenshot("register-desktop-dark.png");
  });

  test("desktop income channel split", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoStatements(page, "dark");

    // The Wholesale/Direct strip, the filter pills and the per-row channel
    // badges live in this panel — none of the earlier baselines reach it.
    const income = page.getByRole("heading", { name: "Income by Party" });
    await expect(income).toBeVisible();
    // The strip and the per-row badges are the two new visual contracts; assert
    // them so a silently missing render can never "pass" as an empty baseline.
    await expect(
      page.getByRole("img", { name: /Wholesale \d+%, Direct \d+%/ }).first()
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Channel: (Shop|Direct)/ }).first()
    ).toBeVisible();
    await scrollBelowHeader(page, income);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await settle(page);
    await parkMouse(page);

    await expect(page).toHaveScreenshot("breakdown-channels-dark.png");
  });

  test("desktop income channel filter Wholesale", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoStatements(page, "dark");

    const income = page.getByRole("heading", { name: "Income by Party" });
    await expect(income).toBeVisible();
    await scrollBelowHeader(page, income);

    // Purely local view filter — it never posts a mutation.
    const filter = page.getByRole("group", {
      name: "Filter income parties by channel",
    });
    await filter.getByRole("button", { name: "Wholesale" }).click();
    await expect(
      filter.getByRole("button", { name: "Wholesale" })
    ).toHaveAttribute("aria-pressed", "true");

    await settle(page);
    await parkMouse(page);
    await expect(page).toHaveScreenshot("breakdown-channels-wholesale-dark.png");
  });

  test("mobile income channel strip", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await gotoStatements(page, "dark");

    const income = page.getByRole("heading", { name: "Income by Party" });
    await expect(income).toBeVisible();
    // On a phone the split strip replaces the cramped Top-3 share.
    await expect(
      page.getByRole("img", { name: /Wholesale \d+%, Direct \d+%/ }).first()
    ).toBeVisible();
    await scrollBelowHeader(page, income);
    await settle(page);
    await parkMouse(page);

    await expect(page).toHaveScreenshot("breakdown-channels-mobile-dark.png");
  });

  test("mobile top", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await gotoStatements(page, "dark");
    await parkMouse(page);
    await expect(page).toHaveScreenshot("statement-mobile-dark.png");
  });

  test("mobile scrolled to Business Mix", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await gotoStatements(page, "dark");

    const businessMix = page.getByRole("heading", { name: "Business Mix" });
    await expect(businessMix).toBeVisible();
    await scrollBelowHeader(page, businessMix);
    await settle(page);
    await parkMouse(page);

    await expect(page).toHaveScreenshot("statement-mobile-scrolled-dark.png");
  });
});

test.describe("statements light sanity", () => {
  test("desktop top", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoStatements(page, "light");
    await parkMouse(page);
    await expect(page).toHaveScreenshot("statement-desktop-light.png");
  });

  test("mobile top", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await gotoStatements(page, "light");
    await parkMouse(page);
    await expect(page).toHaveScreenshot("statement-mobile-light.png");
  });
});
