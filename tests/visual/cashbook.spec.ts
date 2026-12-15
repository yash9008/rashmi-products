import { test, expect, type Page } from "@playwright/test";
import type { SyncPullResponse } from "@/types/sync";

/**
 * Cashbook (Daily Cashbook) visual-regression + layout-contract suite.
 *
 * Read-only by construction:
 * - Every test only navigates, filters, expands a group and reads geometry.
 *   `/api/sync/push` is aborted for the whole file, and no test clicks `Add`
 *   or presses Enter in an amount field, so no row can be written.
 * - `nested edit row keeps the read indent and Escape writes nothing` is the
 *   one test that opens an edit form, and it cannot write: Escape is its only
 *   exit (never `Save entry`, never Enter in the edit amount), and it asserts
 *   `/api/sync/push` was never even called.
 *
 * Determinism:
 * - The repo's local `data/ledger.json` has no day carrying a same-party Cash
 *   *and* UPI pair, so the ledger is not a stable fixture for this page. Every
 *   test instead mocks `**​/api/sync/pull` with a hand-built full pull (shape:
 *   `src/types/sync.ts`) pinned to 12–13 Dec 2026. `data/ledger.json` is never
 *   edited.
 * - "Today" is frozen at 13 Dec 2026 12:00 IST, so the day heading, the carry
 *   origin and the KPI arithmetic cannot drift between runs.
 * - Theme goes through the same `rashmi-theme` localStorage key the inline
 *   `<head>` script reads.
 */

const FROZEN_NOW = new Date("2026-12-13T12:00:00+05:30"); // Sun 13 Dec 2026, IST
const DAY = "2026-12-13";
const PREV_DAY = "2026-12-12";
const STAMP = "2026-12-13T06:30:00.000Z";
const BASE_TS = Date.parse(STAMP);
const CURSOR = "2026-12-13T06:30:00.000Z";

type Theme = "dark" | "light";

/** Visible table header labels, normalized for exact text assertions. */
async function visibleTableHeadings(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll("thead th")]
      .filter((cell) => cell.getBoundingClientRect().width > 0)
      .map((cell) => (cell.textContent ?? "").replace(/\s+/g, " ").trim())
  );
}

/**
 * Geometry contract for the 375px table: every scroll container around the
 * table must fit, every visible header/figure/footer cell must sit inside the
 * viewport, and the footer's Income/Expenses cells must stay under their own
 * headers (a footer colSpan bug moves them sideways without widening the page).
 */
async function readTableFit(page: Page) {
  return page.evaluate(() => {
    const table = document.querySelector("table");
    if (!table) return null;

    const containers: { tag: string; overflow: number }[] = [];
    let node: Element | null = table;
    while (node) {
      const style = getComputedStyle(node);
      if (
        node.matches('[data-slot="table-container"]') ||
        style.overflowX === "auto" ||
        style.overflowX === "scroll"
      ) {
        containers.push({
          tag: node.getAttribute("data-slot") ?? node.tagName.toLowerCase(),
          overflow: node.scrollWidth - node.clientWidth,
        });
      }
      node = node.parentElement;
    }

    const visible = (element: Element) => {
      const style = getComputedStyle(element);
      return (
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        element.getBoundingClientRect().width > 0
      );
    };
    const inside = (element: Element) => {
      const rect = element.getBoundingClientRect();
      return rect.left >= -0.5 && rect.right <= window.innerWidth + 0.5;
    };

    const headerCells = [...table.querySelectorAll("thead th")].filter(visible);
    const figures = [...table.querySelectorAll("tbody span.num-tabular")].filter(
      visible
    );
    const footerCells = [...table.querySelectorAll("tfoot td")].filter(visible);

    const headerIndex = (needle: string) =>
      headerCells.findIndex((cell) =>
        (cell.textContent ?? "").replace(/\s+/g, " ").includes(needle)
      );
    const incomeIndex = headerIndex("Income");
    const expenseIndex = headerIndex("Expenses");
    const right = (element: Element | undefined) =>
      element ? element.getBoundingClientRect().right : null;

    return {
      documentOverflow:
        document.documentElement.scrollWidth - window.innerWidth,
      tableOverflow: table.scrollWidth - table.clientWidth,
      containers,
      headersInside: headerCells.every(inside),
      figuresInside: figures.every(inside),
      footersInside: footerCells.every(inside),
      headerTexts: headerCells.map((cell) =>
        (cell.textContent ?? "").replace(/\s+/g, " ").trim()
      ),
      visibleHeaderCount: headerCells.length,
      visibleFooterCount: footerCells.length,
      incomeHeaderRight: right(headerCells[incomeIndex]),
      incomeFooterRight: right(footerCells[incomeIndex]),
      expenseHeaderRight: right(headerCells[expenseIndex]),
      expenseFooterRight: right(footerCells[expenseIndex]),
    };
  });
}

/* ------------------------------- fixture -------------------------------- */

let clock = 0;
/** Monotonic `createdAt`, so row order is fixed and derived counts are stable. */
function createdAt(): string {
  clock += 1;
  return new Date(BASE_TS + clock * 1000).toISOString();
}

function entry(
  date: string,
  id: string,
  type: "income" | "expense",
  party: string,
  amount: number,
  mode: "cash" | "upi",
  note?: string
) {
  return {
    date,
    id,
    type,
    party,
    amount,
    mode,
    ...(note ? { note } : {}),
    createdAt: createdAt(),
    updatedAt: STAMP,
    clientUpdatedAt: BASE_TS,
    deletedAt: null,
  };
}

function order(
  id: string,
  customer: string,
  productName: string,
  quantity: number,
  unit: "pkt" | "pc",
  unitRate: number,
  amount: number
) {
  return {
    id,
    date: DAY,
    customer,
    productName,
    quantity,
    unit,
    unitRate,
    amount,
    createdAt: createdAt(),
    updatedAt: STAMP,
    clientUpdatedAt: BASE_TS,
    deletedAt: null,
  };
}

function reconciliation(
  date: string,
  fields: {
    openingCashOverride: number | null;
    cashAdded: number;
    cashDeposited: number;
  }
) {
  return {
    date,
    ...fields,
    cashAddedSource: "pocket" as const,
    cashDepositedTarget: "bank" as const,
    actualCashCount: null,
    updatedAt: STAMP,
    clientUpdatedAt: BASE_TS,
    deletedAt: null,
  };
}

/**
 * The 13 Dec day: same-party Cash + UPI, both channels on expenses, a long
 * direct party name, a repeat cash party (expandable group) and a carried
 * opening from the 12 Dec count.
 */
function baseDay13() {
  clock = 0;
  return {
    ledgerEntries: [
      // 12 Dec — only exists so 13 Dec carries a real opening ("From 12 Dec").
      entry(PREV_DAY, "e12-1", "income", "Suruchi Sweets", 700, "cash"),

      // 13 Dec income: Anand Sweets is the same-party Cash + UPI pair; the UPI
      // row is the only one carrying a `UPI` badge.
      entry(DAY, "e13-1", "income", "Anand Sweets", 500, "cash"),
      entry(DAY, "e13-2", "income", "Anand Sweets", 375, "upi"),
      entry(DAY, "e13-3", "income", "Suruchi Sweets", 880, "cash"),
      entry(DAY, "e13-4", "income", "Suruchi Sweets", 320, "cash", "evening"),
      entry(DAY, "e13-5", "income", "Hanuman Corner", 1260, "upi"),
      entry(
        DAY,
        "e13-6",
        "income",
        "Khedekar Caterers (Gokhale Nagar)",
        3540,
        "cash"
      ),

      // 13 Dec expenses: three cash, one UPI.
      entry(DAY, "e13-7", "expense", "Dal", 640, "cash"),
      entry(DAY, "e13-8", "expense", "Bhade", 1300, "cash"),
      entry(DAY, "e13-9", "expense", "Majuri", 3000, "cash"),
      entry(DAY, "e13-10", "expense", "Tempo rent", 450, "upi"),
    ],
    dayReconciliations: [
      reconciliation(PREV_DAY, {
        openingCashOverride: 3000,
        cashAdded: 0,
        cashDeposited: 0,
      }),
    ],
    udhariOrders: [
      order("u13-1", "Khedekar Caterers (Gokhale Nagar)", "Puranpoli", 4, "pkt", 120, 480),
      order("u13-2", "Mai", "Theple", 3, "pkt", 90, 270),
    ],
  };
}

function buildPull(options?: {
  /** 13 Dec drawer state; defaults to a carried opening + float + deposit. */
  day13?: {
    openingCashOverride: number | null;
    cashAdded: number;
    cashDeposited: number;
  };
}): SyncPullResponse {
  const { ledgerEntries, dayReconciliations, udhariOrders } = baseDay13();
  return {
    backend: "local",
    mode: "full",
    cursor: CURSOR,
    changes: {
      ledgerEntries,
      dayReconciliations: [
        ...dayReconciliations,
        reconciliation(DAY, {
          openingCashOverride: null,
          cashAdded: 500,
          cashDeposited: 800,
          ...options?.day13,
        }),
      ],
      products: [],
      udhariOrders,
      udhariPayments: [],
      settings: {
        cashBoxMode: "continuous",
        knownIncomeParties: [
          "Anand Sweets",
          "Suruchi Sweets",
          "Hanuman Corner",
          "Khedekar Caterers (Gokhale Nagar)",
        ],
        knownExpenseLabels: ["Dal", "Bhade", "Majuri", "Tempo rent"],
        knownUdhariCustomers: ["Khedekar Caterers (Gokhale Nagar)", "Mai"],
        // Anand / Suruchi / Hanuman are wholesale shops; the long catering name
        // is a direct retail buyer.
        partyChannels: {
          "anand sweets": "wholesale",
          "suruchi sweets": "wholesale",
          "hanuman corner": "wholesale",
          "khedekar caterers (gokhale nagar)": "direct",
        },
        updatedAt: STAMP,
        clientUpdatedAt: BASE_TS,
      },
    },
  };
}

/**
 * Same 13 Dec day with entry attribution:
 * - Yash: cash in 500 + 320 = 820; UPI rows (375, 1,260, 450) must be ignored
 * - Rashmi: cash in 880 − cash out 640 = +240
 * - Vinod: cash out only 3,000 = −3,000 (Take from pouch)
 * - e13-6 / e13-8 stay untagged legacy rows (never enter pocket math)
 */
function buildAttributedPull(): SyncPullResponse {
  const pull = buildPull();
  const handledBy: Record<string, string> = {
    "e13-1": "yash",
    "e13-2": "yash",
    "e13-3": "rashmi",
    "e13-4": "yash",
    "e13-5": "yash",
    "e13-7": "rashmi",
    "e13-9": "vinod",
    "e13-10": "yash",
  };
  return {
    ...pull,
    changes: {
      ...pull.changes,
      ledgerEntries: pull.changes.ledgerEntries.map((row) =>
        handledBy[row.id] ? { ...row, handledBy: handledBy[row.id] } : row
      ),
      settings: pull.changes.settings
        ? {
            ...pull.changes.settings,
            profiles: [
              { id: "yash", name: "Yash" },
              { id: "rashmi", name: "Rashmi" },
              { id: "vinod", name: "Vinod" },
            ],
          }
        : pull.changes.settings,
    },
  };
}

/* ------------------------------- helpers -------------------------------- */

async function settle(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      )
  );
  await page.waitForTimeout(150);
}

/** Park the pointer where no row, chip or button can be hovered. */
async function parkMouse(page: Page) {
  await page.mouse.move(1, 1);
}

async function gotoCashbook(
  page: Page,
  theme: Theme,
  pull: SyncPullResponse,
  options?: { activeProfileId?: string | null }
) {
  // Block every write path before the app can fire one.
  await page.route("**/api/sync/push", (route) => route.abort());
  // Serve the fixture instead of the local file ledger.
  await page.route("**/api/sync/pull*", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "cache-control": "no-store" },
      body: JSON.stringify(pull),
    })
  );

  const activeProfileId =
    options && "activeProfileId" in options ? options.activeProfileId : "yash";
  await page.addInitScript(
    ({
      theme: themeValue,
      activeProfileId: profileId,
    }: {
      theme: string;
      activeProfileId: string | null;
    }) => {
      window.localStorage.setItem("rashmi-theme", themeValue);
      if (profileId) {
        window.localStorage.setItem("rojmel.activeProfile.v1", profileId);
        window.localStorage.setItem("activeProfileId", profileId);
      } else {
        window.localStorage.removeItem("rojmel.activeProfile.v1");
        window.localStorage.removeItem("activeProfileId");
      }
    },
    { theme, activeProfileId: activeProfileId ?? null }
  );

  // Freeze Date without faking timers, so hydration, ResizeObserver and fonts
  // behave exactly like a normal session.
  await page.clock.setFixedTime(FROZEN_NOW);

  await page.goto("/", { waitUntil: "domcontentloaded" });

  // The Next dev overlay would sit inside the screenshots and intercept
  // pointer events; hide it so baselines only contain the app's own UI.
  await page.addStyleTag({
    content: "nextjs-portal { display: none !important; }",
  });

  await page
    .locator('nav[aria-label="Primary navigation"]')
    .waitFor({ state: "attached", timeout: 90_000 })
    .catch(() => {
      throw new Error(
        "Workspace never unlocked. Start the dev server on the local file backend (see playwright.config.ts) or set E2E_PIN."
      );
    });

  // The heading only renders once the day is hydrated from the mocked pull.
  await expect(
    page.getByRole("heading", { name: /Today · 13 Dec/ })
  ).toBeVisible({ timeout: 90_000 });

  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await settle(page);
}

/** The visible payment-mode filter group (header row). */
function modeFilter(page: Page) {
  return page.getByRole("group", { name: "Filter by payment mode" });
}

/** The visible desktop income column. */
function incomeColumn(page: Page) {
  return page.locator('section[aria-label="Income ledger column"]:visible');
}

async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

/**
 * Read a rendered rupee figure (`₹300`, `+₹1,485`, `−₹1,185`) back into a
 * number, so a card's semantics can be asserted from its own text instead of
 * from a PNG diff.
 */
function rupees(text: string): number {
  const compact = text.replace(/[\s\u00a0]/g, "");
  const match = /([−+-]?)₹([\d,]+)(?:\.(\d+))?/.exec(compact);
  if (!match) throw new Error(`No rupee figure in ${JSON.stringify(text)}`);
  const sign = match[1] === "−" || match[1] === "-" ? -1 : 1;
  const whole = Number(match[2].replace(/,/g, ""));
  const fraction = match[3] ? Number(`0.${match[3]}`) : 0;
  return sign * (whole + fraction);
}

/* -------------------------------- tests --------------------------------- */

test.describe("cashbook desktop", () => {
  test("desktop dark", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoCashbook(page, "dark", buildPull());

    // Same-party Cash and UPI stay two rows, never one merged ₹875 row, and
    // only the UPI row carries the `UPI` badge.
    const column = incomeColumn(page);
    const anandRows = column.locator("li").filter({ hasText: "Anand Sweets" });
    await expect(anandRows).toHaveCount(2);
    await expect(anandRows.filter({ hasText: "UPI" })).toHaveCount(1);

    // Both columns' composers start on the same Y: the two header bands share
    // one fixed height regardless of the income day-split block inside it.
    const composerTops = await page
      .locator('input[aria-label="Income party name"], input[aria-label="Expense label"]')
      .evaluateAll((elements) =>
        elements
          .filter((element) => element.getBoundingClientRect().height > 0)
          .map((element) => element.getBoundingClientRect().top)
      );
    expect(composerTops).toHaveLength(2);
    expect(Math.abs(composerTops[0] - composerTops[1])).toBeLessThanOrEqual(1);

    /**
     * The `Day net` sub-line carries the two channels' own NETS, not the gross
     * legend it used to repeat: cash 5,240−4,940 = ₹300, upi 1,635−450 =
     * ₹1,185. Asserted from the rendered text because a screenshot cannot tell
     * a revert to the old gross figures from an intended edit — both are just
     * another approvable PNG diff.
     */
    const dayNetLabel = page
      .getByText("Today’s net", { exact: true })
      .filter({ visible: true });
    await expect(dayNetLabel).toHaveCount(1);
    const dayNetCard = dayNetLabel.locator("xpath=..");
    const dayNetText = (
      (await dayNetCard.locator("xpath=./span[last()]").textContent()) ?? ""
    )
      .replace(/\s+/g, " ")
      .trim();
    expect(dayNetText).toBe("Cash ₹300 · UPI ₹1,185");
    const channelFigures = dayNetText.match(/[−+-]?₹[\d,]+/g) ?? [];
    expect(channelFigures).toHaveLength(2);
    const [cashNet, upiNet] = channelFigures.map(rupees);
    expect(cashNet).toBe(300);
    expect(upiNet).toBe(1185);
    // ...and the pair is the card's own hero, so the sub-line can never drift
    // away from the arithmetic printed above it.
    const dayNetHero = rupees(
      (await dayNetCard.locator("xpath=./span[2]").textContent()) ?? ""
    );
    expect(cashNet + upiNet).toBe(dayNetHero);
    expect(dayNetHero).toBe(1485);

    // Today-row semantics in the rail: the date must stay whole beside the
    // `Today` marker and UPI chip at the fixed 232px width.
    const rail = page.locator('aside[aria-label="Workspace navigation"]');
    const railBox = await rail.boundingBox();
    expect(railBox?.width ?? 0).toBeCloseTo(232, 0);
    const todayRow = rail.locator('button[aria-current="date"]');
    await expect(todayRow).toHaveCount(1);
    await expect(todayRow).toHaveAttribute("aria-current", "date");
    await expect(todayRow).toHaveAccessibleName(/Today/);
    const dateSpan = todayRow.locator("span.truncate").first();
    const dateMetrics = await dateSpan.evaluate((element) => ({
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth,
    }));
    expect(dateMetrics.scrollWidth).toBeLessThanOrEqual(dateMetrics.clientWidth);

    await parkMouse(page);
    await expect(page).toHaveScreenshot("cashbook-desktop-dark.png");
  });

  // The three P&L cards' Cash/UPI sub-lines must stack in the `lg` range
  // (1024–1279) as two real lines with the middot hidden — never one line
  // without a separator — and stay on one line with ` · ` at `xl+`.
  test("desktop 1200 stacks the KPI sub-lines", async ({ page }) => {
    const labels = ["Total income", "Total expenses", "Today’s net"];
    const readKpiStrip = () =>
      page.evaluate((labels) => {
        const cards = [
          ...document.querySelectorAll<HTMLElement>(".metric-card"),
        ].filter((card) => card.getBoundingClientRect().height > 0);
        return labels.map((label) => {
          const card = cards.find((candidate) =>
            [...candidate.children].some(
              (child) => (child.textContent ?? "").trim() === label
            )
          );
          if (!card) {
            return {
              label,
              found: false,
              display: "",
              flexDirection: "",
              height: 0,
              fontSize: 0,
              pairText: [] as string[],
              pairTops: [] as number[],
              dotDisplay: null as string | null,
              dotVisible: false,
            };
          }
          const wrapper = card.lastElementChild as HTMLElement;
          const wrapperStyle = getComputedStyle(wrapper);
          const pairSpans = [...wrapper.children].filter(
            (child): child is HTMLElement => child.tagName === "SPAN"
          );
          const dot = [
            ...wrapper.querySelectorAll<HTMLElement>("span"),
          ].find((span) => (span.textContent ?? "").trim() === "·");
          const pairText = pairSpans.map((pair) => {
            const clone = pair.cloneNode(true) as HTMLElement;
            for (const span of clone.querySelectorAll("span")) {
              if ((span.textContent ?? "").trim() === "·") span.remove();
            }
            return (clone.textContent ?? "").trim();
          });
          return {
            label,
            found: true,
            display: wrapperStyle.display,
            flexDirection: wrapperStyle.flexDirection,
            height: wrapper.getBoundingClientRect().height,
            fontSize: parseFloat(wrapperStyle.fontSize),
            pairText,
            pairTops: pairSpans.map((pair) => pair.getBoundingClientRect().top),
            dotDisplay: dot ? getComputedStyle(dot).display : null,
            dotVisible: dot ? dot.getBoundingClientRect().width > 0 : false,
          };
        });
      }, labels);

    await page.setViewportSize({ width: 1200, height: 900 });
    await gotoCashbook(page, "dark", buildPull());

    for (const width of [1024, 1200, 1279]) {
      await page.setViewportSize({ width, height: 900 });
      await settle(page);
      const strip = await readKpiStrip();
      expect(strip).toHaveLength(3);
      for (const card of strip) {
        expect(card.found).toBe(true);
        expect(card.pairText).toEqual([
          expect.stringMatching(/^Cash ₹[\d,]+$/),
          expect.stringMatching(/^UPI ₹[\d,]+$/),
        ]);
        expect(card.display).toBe("flex");
        expect(card.flexDirection).toBe("column");
        expect(card.pairTops).toHaveLength(2);
        expect(card.pairTops[1] - card.pairTops[0]).toBeGreaterThan(
          card.fontSize
        );
        expect(card.height).toBeGreaterThan(card.fontSize * 1.8);
        expect(card.dotDisplay).toBe("none");
        expect(card.dotVisible).toBe(false);
      }
    }

    for (const width of [1440, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await settle(page);
      const strip = await readKpiStrip();
      for (const card of strip) {
        expect(card.found).toBe(true);
        expect(card.pairText).toEqual([
          expect.stringMatching(/^Cash ₹[\d,]+$/),
          expect.stringMatching(/^UPI ₹[\d,]+$/),
        ]);
        expect(card.pairTops).toHaveLength(2);
        expect(
          Math.abs(card.pairTops[1] - card.pairTops[0])
        ).toBeLessThanOrEqual(1);
        expect(card.height).toBeLessThan(card.fontSize * 1.6);
        expect(card.dotDisplay).not.toBe("none");
        expect(card.dotVisible).toBe(true);
      }
    }

    await page.setViewportSize({ width: 1200, height: 900 });
    await settle(page);
    await parkMouse(page);
    await expect(page).toHaveScreenshot("cashbook-desktop-1200-dark.png", {
      maxDiffPixelRatio: 0,
    });
  });

  test("desktop light", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoCashbook(page, "light", buildPull());
    await parkMouse(page);
    await expect(page).toHaveScreenshot("cashbook-desktop-light.png");
  });

  // One line per side in the column header band: the entry count rides beside
  // the title (never orphaned at the far right) and the income day split is a
  // single line inside the same 52px band, so the two composers keep one Y.
  test("header band keeps one line per side at 1440", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoCashbook(page, "dark", buildPull());

    const incomeBand = incomeColumn(page).locator("xpath=./div[1]");
    const expenseBand = page
      .locator('section[aria-label="Expenses ledger column"]:visible')
      .locator("xpath=./div[1]");
    await expect(incomeBand).toBeVisible();
    await expect(expenseBand).toBeVisible();

    // Both bands keep the fixed 52px and sit on the same Y line.
    const bandRects = await Promise.all([
      incomeBand.boundingBox(),
      expenseBand.boundingBox(),
    ]);
    expect(bandRects[0]).not.toBeNull();
    expect(bandRects[1]).not.toBeNull();
    expect(bandRects[0]!.height).toBeCloseTo(52, 0);
    expect(bandRects[1]!.height).toBeCloseTo(52, 0);
    expect(Math.abs(bandRects[0]!.y - bandRects[1]!.y)).toBeLessThanOrEqual(
      1
    );

    // The right cluster is the income band's last child and holds both figures
    // on ONE line: two stacked 10px rows measured ~32px here, a single 11px line
    // cannot reach 1.4x its own font size.
    const split = incomeBand.locator("xpath=./*[last()]");
    await expect(split).toContainText(/Shops ₹[\d,]+/);
    await expect(split).toContainText(/Direct ₹[\d,]+/);

    /**
     * Geometry, not `scrollWidth`: the split cluster is `shrink-0`, so its
     * scrollWidth always equals its clientWidth — the assertion passed even when
     * the section's `overflow-hidden` clipped the cluster outright. The contract
     * is that the cluster sits INSIDE the band and stays clear of the left one.
     */
    const measureBand = () =>
      incomeBand.evaluate((band) => {
        const cluster = band.lastElementChild as HTMLElement;
        const leftCluster = band.firstElementChild as HTMLElement;
        const bandRect = band.getBoundingClientRect();
        const clusterRect = cluster.getBoundingClientRect();
        const leftRect = leftCluster.getBoundingClientRect();
        return {
          /** ≥ 12px of the band's own padding must survive right of the split. */
          insideBand: bandRect.right - clusterRect.right,
          /** ≥ 12px clear air between the count on the left and the split. */
          gapFromLeft: clusterRect.left - leftRect.right,
          height: clusterRect.height,
          fontSize: parseFloat(getComputedStyle(cluster).fontSize),
        };
      });

    const splitMetrics = await measureBand();
    expect(splitMetrics.height).toBeLessThanOrEqual(
      splitMetrics.fontSize * 1.4
    );
    expect(splitMetrics.insideBand).toBeGreaterThanOrEqual(12);
    expect(splitMetrics.gapFromLeft).toBeGreaterThanOrEqual(12);

    // The count is never an orphan: in BOTH bands it lives in the left cluster,
    // beside the title/Marathi cue, and stays on a single line.
    const counts = await Promise.all(
      [incomeBand, expenseBand].map((band) =>
        band.evaluate((element) => {
          const node = [...element.querySelectorAll("span")].find((child) =>
            /^\d+ entr(y|ies)$/.test((child.textContent ?? "").trim())
          );
          if (!node) return null;
          const rect = node.getBoundingClientRect();
          const style = getComputedStyle(node);
          return {
            text: (node.textContent ?? "").trim(),
            height: rect.height,
            fontSize: parseFloat(style.fontSize),
            inLeftCluster: node.parentElement === element.firstElementChild,
          };
        })
      )
    );
    expect(counts[0]).not.toBeNull();
    expect(counts[1]).not.toBeNull();
    expect(counts[0]!.text).toBe("6 entries");
    expect(counts[1]!.text).toBe("4 entries");
    for (const count of counts) {
      expect(count!.inLeftCluster).toBe(true);
      expect(count!.height).toBeLessThanOrEqual(count!.fontSize * 1.4);
    }
    // The expense band has ONE cluster: its right side is empty — no placeholder
    // text, no stranded label. The income band carries the split as a second.
    expect(
      await expenseBand.evaluate((element) => element.children.length)
    ).toBe(1);
    expect(
      await incomeBand.evaluate((element) => element.children.length)
    ).toBe(2);

    // Both composers still start on the same Y.
    const composerTops = await page
      .locator(
        'input[aria-label="Income party name"], input[aria-label="Expense label"]'
      )
      .evaluateAll((elements) =>
        elements
          .filter((element) => element.getBoundingClientRect().height > 0)
          .map((element) => element.getBoundingClientRect().top)
      );
    expect(composerTops).toHaveLength(2);
    expect(Math.abs(composerTops[0] - composerTops[1])).toBeLessThanOrEqual(1);

    // At `xl` (1280) the split is back on one line, still inside the band and
    // still clear of the count.
    await page.setViewportSize({ width: 1280, height: 900 });
    await settle(page);
    await expect(split).toBeVisible();
    const xlMetrics = await measureBand();
    expect(xlMetrics.height).toBeLessThanOrEqual(xlMetrics.fontSize * 1.4);
    expect(xlMetrics.insideBand).toBeGreaterThanOrEqual(12);
    expect(xlMetrics.gapFromLeft).toBeGreaterThanOrEqual(12);

    // At `lg` (1024–1279) the column is only ~380px wide: the same two figures
    // fold into a compact two-line block instead of dropping out of the page (and
    // out of the a11y tree) or truncating an amount. Both amounts must still be
    // real, both counts still show, and the band must stay 52px.
    await page.setViewportSize({ width: 1024, height: 900 });
    await settle(page);
    await expect(split).toBeVisible();
    await expect(split).toContainText(/Shops ₹[\d,]+/);
    await expect(split).toContainText(/Direct ₹[\d,]+/);
    const lgMetrics = await measureBand();
    // Two lines, not one: a single 11px line cannot reach 1.6x its font size.
    expect(lgMetrics.height).toBeGreaterThan(lgMetrics.fontSize * 1.6);
    // The stack still fits the fixed band without clipping or collision.
    expect(lgMetrics.height).toBeLessThanOrEqual(52);
    expect(lgMetrics.insideBand).toBeGreaterThanOrEqual(12);
    expect(lgMetrics.gapFromLeft).toBeGreaterThanOrEqual(12);
    await expect(incomeBand).toContainText(/6 entries/);
    await expect(expenseBand).toContainText(/4 entries/);
    const narrowRects = await Promise.all([
      incomeBand.boundingBox(),
      expenseBand.boundingBox(),
    ]);
    expect(narrowRects[0]!.height).toBeCloseTo(52, 0);
    expect(narrowRects[1]!.height).toBeCloseTo(52, 0);
    // Both composers still start on the same Y in the two-line state.
    const narrowComposerTops = await page
      .locator(
        'input[aria-label="Income party name"], input[aria-label="Expense label"]'
      )
      .evaluateAll((elements) =>
        elements
          .filter((element) => element.getBoundingClientRect().height > 0)
          .map((element) => element.getBoundingClientRect().top)
      );
    expect(narrowComposerTops).toHaveLength(2);
    expect(
      Math.abs(narrowComposerTops[0] - narrowComposerTops[1])
    ).toBeLessThanOrEqual(1);

    // The composers' meta rows do NOT share a natural height at 1024: the
    // income row needs ~351px for both control clusters and wraps
    // `+ Note` / `+ Udhari` onto a second line, while the expense row stays on
    // one. Without a reservation the income list starts ~28px lower and the two
    // 50/50 columns' row rules never align. The composer container query
    // reserves the wrapped height at 1024 and drops it once the composer is
    // wide enough (checked across widths in the dedicated test below).
    const metaRows = await page.evaluate(() => {
      const visible = (label: string) =>
        [
          ...document.querySelectorAll<HTMLElement>(
            `section[aria-label="${label}"]`
          ),
        ].find((element) => element.getBoundingClientRect().height > 0)!;
      const read = (section: HTMLElement) => {
        const notePill = [...section.querySelectorAll("button")].find(
          (button) => (button.textContent ?? "").trim() === "+ Note"
        )!;
        const row = notePill.parentElement!.parentElement as HTMLElement;
        const firstRow = section.querySelector("ul > li") as HTMLElement | null;
        return {
          metaHeight: row.getBoundingClientRect().height,
          metaTop: row.getBoundingClientRect().top,
          firstRule: firstRow ? firstRow.getBoundingClientRect().top : null,
        };
      };
      return {
        income: read(visible("Income ledger column")),
        expense: read(visible("Expenses ledger column")),
      };
    });
    // Same reserved height on both rows (the wrapped case: 28 + 6 + 22.5).
    expect(metaRows.income.metaHeight).toBeGreaterThan(50);
    expect(
      Math.abs(metaRows.income.metaHeight - metaRows.expense.metaHeight)
    ).toBeLessThanOrEqual(0.5);
    expect(metaRows.income.firstRule).not.toBeNull();
    expect(metaRows.expense.firstRule).not.toBeNull();
    // ...so the first entry row — and its rule — share one Y in both columns.
    expect(
      Math.abs(metaRows.income.firstRule! - metaRows.expense.firstRule!)
    ).toBeLessThanOrEqual(0.5);

    // The restored `lg` two-line band was geometry-asserted but never rendered
    // into a baseline, so this round's one recovered state had no visual lock.
    // Shot with zero tolerance: the 2% default tolerates ~18k px at 1024×900,
    // while a one-line revert of the split cluster moves only ~72×27px — the
    // PNG would pass either way and lock nothing.
    await parkMouse(page);
    await settle(page);
    await expect(page).toHaveScreenshot("cashbook-desktop-lg-dark.png", {
      maxDiffPixelRatio: 0,
    });
  });

  // The meta-row reservation is container-scoped: only while the composer box
  // is under the measured wrap threshold (~351px, reserved under 356px). At
  // 1024 both rows reserve the wrapped 56.5px; from 1080 up the income row fits
  // on one line and the reservation (and its dead band) is gone. Both columns'
  // first entry rule must share one Y at every width.
  test("composer meta row reserves wrapped height only when the column is narrow", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoCashbook(page, "dark", buildPull());

    const readMetaRows = () =>
      page.evaluate(() => {
        const visible = (label: string) =>
          [
            ...document.querySelectorAll<HTMLElement>(
              `section[aria-label="${label}"]`
            ),
          ].find((element) => element.getBoundingClientRect().height > 0)!;
        const read = (section: HTMLElement) => {
          const notePill = [...section.querySelectorAll("button")].find(
            (button) => (button.textContent ?? "").trim() === "+ Note"
          )!;
          const row = notePill.parentElement!.parentElement as HTMLElement;
          const firstRow = section.querySelector("ul > li") as HTMLElement | null;
          return {
            metaHeight: row.getBoundingClientRect().height,
            metaTop: row.getBoundingClientRect().top,
            firstRule: firstRow ? firstRow.getBoundingClientRect().top : null,
          };
        };
        return {
          income: read(visible("Income ledger column")),
          expense: read(visible("Expenses ledger column")),
        };
      });

    for (const width of [1024, 1120, 1200, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await settle(page);
      const rows = await readMetaRows();
      expect(rows.income.firstRule).not.toBeNull();
      expect(rows.expense.firstRule).not.toBeNull();
      expect(
        Math.abs(rows.income.firstRule! - rows.expense.firstRule!)
      ).toBeLessThanOrEqual(0.5);
      // At 1024 / 1120 / 1200 the income row wraps (mode + channel + By pill
      // + note/udhari cluster exceed the column), so both reserve 56.5px.
      if (width <= 1200) {
        expect(rows.income.metaHeight).toBeGreaterThan(50);
      } else {
        // 1440 fits the meta row on one ~28px line.
        expect(rows.income.metaHeight).toBeGreaterThan(20);
        expect(rows.income.metaHeight).toBeLessThan(40);
      }
      expect(
        Math.abs(rows.income.metaHeight - rows.expense.metaHeight)
      ).toBeLessThanOrEqual(0.5);
    }
  });

  // Hero footer geometry: at `lg` (1024–1279) the opening line spans both
  // columns so `From 12 Dec` stays on it, and `Deposit →` rides row 2 beside
  // the adjustment text — exactly two rows, never three. At `xl+` the opening
  // and deposit link share one line with the adjustment below, unchanged.
  test("hero footer stays two rows at lg and one line at xl", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1024, height: 900 });
    await gotoCashbook(page, "dark", buildPull());

    const readFooter = () =>
      page.evaluate(() => {
        const cards = [
          ...document.querySelectorAll<HTMLElement>(".metric-card"),
        ].filter((card) => card.getBoundingClientRect().height > 0);
        const hero = cards.find((card) =>
          (card.textContent ?? "").includes("Closing cash")
        )!;
        const footer = hero.lastElementChild as HTMLElement;
        const grid = footer.querySelector(".grid") as HTMLElement;
        const opening = grid.children[0] as HTMLElement;
        const deposit = [...grid.children].find(
          (child) => (child.textContent ?? "").trim() === "Deposit →"
        ) as HTMLElement;
        const adjustment = [...grid.children].find(
          (child) => child !== opening && child !== deposit
        ) as HTMLElement | undefined;
        const rect = (element: HTMLElement) => element.getBoundingClientRect();
        const gridStyle = getComputedStyle(grid);
        const lineHeight =
          parseFloat(gridStyle.lineHeight) ||
          parseFloat(gridStyle.fontSize) * 1.33;
        return {
          gridHeight: rect(grid).height,
          gridWidth: rect(grid).width,
          lineHeight,
          openingTop: rect(opening).top,
          openingBottom: rect(opening).bottom,
          openingLeft: rect(opening).left,
          openingRight: rect(opening).right,
          depositTop: rect(deposit).top,
          depositBottom: rect(deposit).bottom,
          depositLeft: rect(deposit).left,
          depositRight: rect(deposit).right,
          adjustmentTop: adjustment ? rect(adjustment).top : null,
          adjustmentBottom: adjustment ? rect(adjustment).bottom : null,
          adjustmentLeft: adjustment ? rect(adjustment).left : null,
          adjustmentRight: adjustment ? rect(adjustment).right : null,
          adjustmentText: adjustment?.textContent?.trim() ?? null,
        };
      });

    const lg = await readFooter();
    expect(lg.adjustmentTop).not.toBeNull();
    expect(lg.adjustmentText).toMatch(/^Float \+₹[\d,]+ · Dep −₹[\d,]+$/);
    // Opening line spans the full footer width and stays on ONE line.
    expect(Math.abs(lg.openingLeft - lg.adjustmentLeft!)).toBeLessThanOrEqual(1);
    expect(Math.abs(lg.openingRight - lg.depositRight)).toBeLessThanOrEqual(1);
    expect(lg.openingBottom - lg.openingTop).toBeLessThanOrEqual(
      lg.lineHeight * 1.5
    );
    // Exactly two rows: opening on row 1, float/deposit side by side on row 2.
    expect(lg.depositTop - lg.openingTop).toBeGreaterThan(8);
    const depositCenter = (lg.depositTop + lg.depositBottom) / 2;
    const adjustmentCenter = (lg.adjustmentTop! + lg.adjustmentBottom!) / 2;
    expect(Math.abs(depositCenter - adjustmentCenter)).toBeLessThanOrEqual(1);
    expect(Math.abs(lg.depositTop - lg.adjustmentTop!)).toBeLessThanOrEqual(2);
    expect(lg.depositLeft - lg.adjustmentRight!).toBeGreaterThanOrEqual(0);
    // Two ~16px rows + 4px gap, well under 2.6 line-heights.
    expect(lg.gridHeight).toBeLessThan(lg.lineHeight * 2.6);

    // At 1440 the opening and deposit link share row 1, adjustment below.
    await page.setViewportSize({ width: 1440, height: 900 });
    await settle(page);
    const xl = await readFooter();
    expect(xl.adjustmentTop).not.toBeNull();
    expect(Math.abs(xl.openingTop - xl.depositTop)).toBeLessThanOrEqual(1);
    expect(xl.adjustmentTop! - xl.openingTop).toBeGreaterThan(8);
    expect(xl.openingRight).toBeLessThanOrEqual(xl.depositLeft);
    expect(xl.gridHeight).toBeLessThan(xl.lineHeight * 2.6);
  });

  test("table view reserves the row action slot", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoCashbook(page, "dark", buildPull());

    await page
      .getByRole("group", { name: "Ledger layout view" })
      .getByRole("button", { name: "Table" })
      .click();

    const dalRow = page.getByRole("row").filter({ hasText: "Dal" }).first();
    await expect(dalRow).toBeVisible();

    // The row action slot is reserved and inline, never an overlay: it holds a
    // fixed 56px and only fades in, so the ₹ figure beside it stays put and
    // stays legible on hover.
    const slot = dalRow.locator('td:last-child div[class*="sm:w-14"]').first();
    await dalRow.hover();
    await expect(slot).toBeVisible();
    const slotBox = await slot.boundingBox();
    expect(slotBox?.width ?? 0).toBeCloseTo(56, 0);
    await expect(dalRow.locator("td").last()).toContainText("640");

    // A collapsed group hides the nested rail entirely, so the baseline below
    // has to be shot expanded: otherwise neither the read child's rail nor its
    // edit cell appears in any screenshot and deleting the rail would leave
    // the suite green.
    const groupHeader = page
      .locator("tbody tr button[aria-expanded]")
      .filter({ hasText: "Suruchi Sweets" })
      .first();
    await groupHeader.click();
    await expect(groupHeader).toHaveAttribute("aria-expanded", "true");

    const groupLabel = groupHeader.getByText("Suruchi Sweets", { exact: true });
    const nestedLabel = page
      .getByRole("row")
      .filter({ hasText: "evening" })
      .getByText("Suruchi Sweets", { exact: true });

    const [groupLabelBox, nestedLabelBox] = await Promise.all([
      groupLabel.boundingBox(),
      nestedLabel.boundingBox(),
    ]);
    expect(groupLabelBox).not.toBeNull();
    expect(nestedLabelBox).not.toBeNull();

    // The child sits exactly one text line inboard of its group: `ml-4`,
    // `border-l-2`, `pl-4` against the group's own 14px chevron + 8px gap.
    expect(
      Math.abs(nestedLabelBox!.x - groupLabelBox!.x - 12)
    ).toBeLessThanOrEqual(1);

    await parkMouse(page);
    await expect(page).toHaveScreenshot("cashbook-table-dark.png");
  });

  // Hard geometry, not a screenshot: the credit band's order figures must end
  // on the same x as the band's own `Credit given today` total. A 2% snapshot
  // tolerance let a 56–64px inset survive a whole review round, so this stays
  // an exact expectation.
  test("credit band figures share the band total's right edge", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoCashbook(page, "dark", buildPull());

    const band = page.getByRole("group", { name: "Credit given today" });
    await expect(band).toBeVisible();
    const label = band.getByText(/Credit given today/).first();
    await expect(label).toBeVisible();

    const total = band
      .locator("span.num-tabular")
      .filter({ visible: true })
      .first();
    await expect(total).toHaveText(/750/);

    const link = band
      .getByRole("button", { name: "Open Khata →" })
      .filter({ visible: true })
      .first();
    await expect(link).toBeVisible();
    const cluster = link.locator("xpath=..");
    const rowAmount = cluster
      .locator("span.num-tabular")
      .filter({ visible: true })
      .last();
    await expect(rowAmount).toHaveText(/480/);

    const [totalBox, rowBox, linkBox] = await Promise.all([
      total.boundingBox(),
      rowAmount.boundingBox(),
      link.boundingBox(),
    ]);
    expect(totalBox).not.toBeNull();
    expect(rowBox).not.toBeNull();
    expect(linkBox).not.toBeNull();

    // The slot is reserved BEFORE the link, so the amount — not the empty slot —
    // holds the right edge: identical to the band total within 1px.
    const totalRight = totalBox!.x + totalBox!.width;
    const rowRight = rowBox!.x + rowBox!.width;
    expect(Math.abs(totalRight - rowRight)).toBeLessThanOrEqual(1);

    // And the figure is what closes the row: the slot no longer sits between the
    // link and the amount, so the link keeps its own ~8px gap left of the figure
    // instead of 56+16px of empty amber.
    expect(rowBox!.x - (linkBox!.x + linkBox!.width)).toBeLessThanOrEqual(12);

    // The hover trash lives in the void LEFT of the link, never over the figure.
    const trash = band
      .getByRole("button", { name: /Delete credit order for/ })
      .first();
    const trashBox = await trash.boundingBox();
    expect(trashBox).not.toBeNull();
    expect(trashBox!.x + trashBox!.width).toBeLessThanOrEqual(linkBox!.x);
  });

  test("narrow desktop: hero pill wraps, no orphan filter divider", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1040, height: 900 });
    await gotoCashbook(page, "dark", buildPull());

    // 1024–~1110px: the hero is too narrow for label + pill on one line, so the
    // pill drops below. `CLOSING CASH` itself must stay on a single line.
    const label = page
      .getByText("Closing cash", { exact: true })
      .filter({ visible: true });
    const labelBox = await label.boundingBox();
    const labelFont = await label.evaluate((el) =>
      parseFloat(getComputedStyle(el).fontSize)
    );
    expect(labelBox?.height ?? 0).toBeLessThan(labelFont * 1.8);
    // The wider pill belongs to the same card. A document-level scrollWidth
    // check cannot prove this: the root is `lg:overflow-hidden` and the column
    // `overflow-y-auto`, so an escaping pill is simply clipped and the document
    // never widens. Compare the two rects instead.
    const pill = page
      .locator('span[class*="rounded-full"]')
      .filter({ hasText: "Cash for box" })
      .filter({ visible: true })
      .first();
    await expect(pill).toBeVisible();
    const heroCard = pill.locator(
      'xpath=ancestor::div[contains(@class,"metric-card")][1]'
    );
    const [pillBox, heroBox] = await Promise.all([
      pill.boundingBox(),
      heroCard.boundingBox(),
    ]);
    expect(pillBox).not.toBeNull();
    expect(heroBox).not.toBeNull();
    expect(pillBox!.x).toBeGreaterThanOrEqual(heroBox!.x);
    expect(pillBox!.y).toBeGreaterThanOrEqual(heroBox!.y);
    expect(pillBox!.x + pillBox!.width).toBeLessThanOrEqual(
      heroBox!.x + heroBox!.width
    );
    expect(pillBox!.y + pillBox!.height).toBeLessThanOrEqual(
      heroBox!.y + heroBox!.height
    );

    // 640–1023px: `Split | Table` is still folded into the card's own 3-tab bar,
    // so the rule that would separate it must not be left standing alone.
    await page.setViewportSize({ width: 768, height: 900 });
    await settle(page);
    await expect(page.locator("span.h-4.w-px").first()).toBeHidden();
  });

  // Escape is the only way out of an edit row that must never write: the push
  // route stays aborted for the whole file, and this asserts it is never even
  // called.
  test("nested edit row keeps the read indent and Escape writes nothing", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoCashbook(page, "dark", buildPull());

    let pushCalls = 0;
    page.on("request", (request) => {
      if (request.url().includes("/api/sync/push")) pushCalls += 1;
    });

    const groupHeader = incomeColumn(page)
      .locator("button[aria-expanded]")
      .filter({ hasText: "Suruchi Sweets" })
      .first();
    await groupHeader.click();
    await expect(groupHeader).toHaveAttribute("aria-expanded", "true");

    // The nested child that carries the note, so the group header li — whose
    // subtree also contains the child — cannot be matched by accident.
    const childRow = incomeColumn(page)
      .getByText("evening", { exact: true })
      .locator("xpath=ancestor::li[1]");
    await expect(childRow).toBeVisible();

    const labelBox = await childRow
      .getByText("Suruchi Sweets", { exact: true })
      .boundingBox();
    expect(labelBox).not.toBeNull();

    await childRow.hover();
    await childRow
      .getByRole("button", { name: "Edit Suruchi Sweets" })
      .click();

    const editRow = incomeColumn(page)
      .locator("li")
      .filter({ has: page.getByRole("button", { name: "Save entry" }) })
      .first();
    await expect(editRow).toBeVisible();

    const editInput = editRow.locator("input").first();
    const inputBox = await editInput.boundingBox();
    expect(inputBox).not.toBeNull();

    // The edit row is the same child at the same depth: its first field starts
    // where the read row's label started, not 8px inboard and not on the rail.
    expect(Math.abs(inputBox!.x - labelBox!.x)).toBeLessThanOrEqual(1);

    await editInput.press("Escape");
    await expect(editRow).toHaveCount(0);
    await expect(childRow).toBeVisible();
    expect(pushCalls).toBe(0);
  });

  test("cash filter keeps its own row cue and resets on a day change", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoCashbook(page, "dark", buildPull());

    const filter = modeFilter(page);
    await filter.getByRole("button", { name: "Cash" }).click();
    await expect(filter.getByRole("button", { name: "Cash" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    // The compact cue replaces the old full-width segmented strip...
    await expect(page.getByText("Pouch only · Cash rows")).toBeVisible();
    // ...and scoping the day to Cash hides the UPI rows entirely.
    await expect(
      incomeColumn(page).locator("li").filter({ hasText: "Anand Sweets" })
    ).toHaveCount(1);

    await parkMouse(page);
    await expect(page).toHaveScreenshot("cashbook-filter-cash-dark.png");

    // The table view has no mode toggle of its own: it honors the header scope
    // and keeps the same quiet cue.
    await page.getByRole("group", { name: "Ledger layout view" })
      .getByRole("button", { name: "Table" })
      .click();
    await expect(page.getByText("Pouch only · Cash rows")).toBeVisible();
    await expect(
      page.getByRole("cell", { name: /Tempo rent/ })
    ).toHaveCount(0);
    await expect(
      page.getByRole("cell", { name: "Dal", exact: true })
    ).toBeVisible();


    // A read-only day change must not carry the filter into the next day.
    await page.getByRole("button", { name: "Previous day" }).click();
    await expect(
      page.getByRole("heading", { name: /Sat, 12 Dec 2026/ })
    ).toBeVisible();
    await expect(filter.getByRole("button", { name: "All" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    await expect(page.getByText("Pouch only · Cash rows")).toHaveCount(0);
  });

  test("expanded same-party group", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoCashbook(page, "dark", buildPull());

    const groupHeader = incomeColumn(page)
      .locator("button[aria-expanded]")
      .filter({ hasText: "Suruchi Sweets" })
      .first();
    await groupHeader.click();
    await expect(groupHeader).toHaveAttribute("aria-expanded", "true");
    // The rolled-up ₹1,200 header plus its two expanded children.
    await expect(
      incomeColumn(page).getByText("evening").first()
    ).toBeVisible();

    await parkMouse(page);
    await expect(page).toHaveScreenshot("cashbook-groups-dark.png");
  });

  test("drawer shortfall", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    // Same day, but the deposit empties the drawer: closing cash goes negative.
    await gotoCashbook(
      page,
      "dark",
      buildPull({
        day13: { openingCashOverride: 0, cashAdded: 0, cashDeposited: 6000 },
      })
    );

    await expect(
      page.getByText("Drawer shortfall").filter({ visible: true })
    ).toBeVisible();
    // In a shortfall the green pouch pill would contradict the red closing
    // figure, so it must be gone from the DOM — not merely dimmed or hidden.
    // The 2% baseline tolerance alone could not catch it coming back.
    await expect(page.getByText("Cash for box")).toHaveCount(0);
    // ...and the hero's own closing figure carries the shortfall arithmetic:
    // opening 0 + cash net 300 − deposit 6,000 = −5,700.
    const heroCard = page
      .locator(".metric-card")
      .filter({ visible: true })
      .filter({ hasText: "Closing cash" })
      .first();
    await expect(heroCard.locator("span.num-tabular").first()).toHaveText(
      "−₹5,700"
    );
    await parkMouse(page);
    await expect(page).toHaveScreenshot("cashbook-shortfall-dark.png");
  });

  test("no-match search leaves one clear affordance outside the empty states", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoCashbook(page, "dark", buildPull());

    let pushCalls = 0;
    page.on("request", (request) => {
      if (request.url().includes("/api/sync/push")) pushCalls += 1;
    });

    await page
      .locator('input[aria-label="Search ledger entries"]:visible')
      .fill("zzz-no-such-party");
    await settle(page);

    // Exactly one clear affordance inside the ledger workspace: the search
    // banner's `Clear search` button. (The search field's own X lives in the
    // TopBar, outside `main`.)
    const main = page.locator("main");
    await expect(
      main.getByRole("button", { name: "Clear search" })
    ).toHaveCount(1);

    // Each visible column renders its heading and hint with no clear button of
    // its own — the duplicate per-column buttons stayed gone.
    for (const label of ["Income ledger column", "Expenses ledger column"]) {
      const column = page.locator(`section[aria-label="${label}"]:visible`);
      await expect(column.getByText("No matching entries")).toBeVisible();
      await expect(
        column.getByText("Clear the active search or payment mode filter.")
      ).toBeVisible();
      await expect(
        column.getByRole("button", { name: /clear/i })
      ).toHaveCount(0);
    }

    expect(pushCalls).toBe(0);
  });

  test("table distinguishes a blank day from a filtered empty result", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoCashbook(page, "dark", buildPull());

    let pushCalls = 0;
    page.on("request", (request) => {
      if (request.url().includes("/api/sync/push")) pushCalls += 1;
    });

    const tableView = page
      .getByRole("group", { name: "Ledger layout view" })
      .getByRole("button", { name: "Table" });
    await tableView.click();
    await expect(page.getByRole("table")).toBeVisible();

    // Step back to 11 Dec — a day with no entries in the mocked pull.
    await page.getByRole("button", { name: "Previous day" }).click();
    await page.getByRole("button", { name: "Previous day" }).click();
    await expect(
      page.getByRole("heading", { name: /Fri, 11 Dec 2026/ })
    ).toBeVisible();
    await expect(
      page.getByText("No entries logged for this day yet")
    ).toBeVisible();
    await expect(
      page.getByText("Use the quick-add bar above to log a new transaction.")
    ).toBeVisible();
    await expect(
      page.getByText("No ledger entries match the current filters")
    ).toHaveCount(0);

    // Back to 13 Dec: a filtered table (no-match search) keeps the filter
    // wording instead of claiming the day itself is blank.
    await page.getByRole("button", { name: "Next day" }).click();
    await page.getByRole("button", { name: "Next day" }).click();
    await expect(
      page.getByRole("heading", { name: /Today · 13 Dec/ })
    ).toBeVisible();
    if ((await page.getByRole("table").count()) === 0) {
      await tableView.click();
    }
    await page
      .locator('input[aria-label="Search ledger entries"]:visible')
      .fill("zzz-no-such-party");
    await expect(
      page.getByText("No ledger entries match the current filters")
    ).toBeVisible();
    await expect(
      page.getByText("No entries logged for this day yet")
    ).toHaveCount(0);

    expect(pushCalls).toBe(0);
  });

  test("truncated leaf party exposes its full name as a title at 1024", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1024, height: 900 });
    await gotoCashbook(page, "dark", buildPull());

    const party = incomeColumn(page)
      .locator("span[title]")
      .filter({ hasText: "Khedekar Caterers (Gokhale Nagar)" })
      .filter({ visible: true });
    await expect(party).toHaveCount(1);
    await expect(party).toHaveAttribute(
      "title",
      "Khedekar Caterers (Gokhale Nagar)"
    );
    // The title only does useful work while the name is actually clipped.
    const metrics = await party.evaluate((element) => ({
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth,
    }));
    expect(metrics.scrollWidth).toBeGreaterThan(metrics.clientWidth);
  });
});

test.describe("cashbook mobile", () => {
  test("mobile dark", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await gotoCashbook(page, "dark", buildPull());

    await expectNoHorizontalOverflow(page);
    // The mobile tab bar is the only view switcher below `lg`; the mode filter
    // stays in the header instead of stacking a second segmented bar.
    await expect(page.getByRole("group", { name: "Ledger layout view" })).toBeHidden();
    await expect(modeFilter(page)).toBeVisible();

    // The separator between the two stacked channel lines is `sr-only`, so no
    // PNG can prove it exists: deleting it silently restores the AT name
    // `Cash ₹300UPI ₹1,185`. Assert the Day-net card's own normalized text.
    const dayNetName = await page.evaluate(() => {
      const card = [
        ...document.querySelectorAll<HTMLElement>(".metric-card"),
      ].find(
        (element) =>
          element.getBoundingClientRect().height > 0 &&
          (element.textContent ?? "").includes("Day net")
      );
      const subline = card?.lastElementChild as HTMLElement | undefined;
      return (subline?.textContent ?? "").replace(/\s+/g, " ").trim();
    });
    expect(dayNetName).toBe("Cash ₹300 · UPI ₹1,185");

    // A phone leaf figure must share its right edge with the group subtotal
    // above it and the TOTAL footer below: the action pair sits LEFT of the
    // figure at every width instead of pushing it 72px inboard.
    const rightEdges = await page.evaluate(() => {
      const column = document.querySelector(
        'section[aria-label="Income ledger column"]'
      )!;
      const edge = (root: Element | undefined) => {
        const figures = root
          ? [...root.querySelectorAll("span.num-tabular")]
          : [];
        const figure = figures[figures.length - 1];
        return figure ? figure.getBoundingClientRect().right : null;
      };
      const leafRow = [...column.querySelectorAll("li")].find((element) =>
        element.textContent?.includes("Khedekar")
      );
      const groupRow = [...column.querySelectorAll("button[aria-expanded]")].find(
        (element) => element.textContent?.includes("Suruchi")
      );
      const footer = [...column.querySelectorAll("div")]
        .filter((element) => element.textContent?.startsWith("Total"))
        .pop();
      // The footer's right-hand column stacks the total CurrencyAmount above an
      // optional `Cash ₹x · UPI ₹y` sub-line; both are `num-tabular`, so the
      // last one is the sub-line. Measure the total figure (first in column).
      const footerTotal = footer?.lastElementChild
        ? footer.lastElementChild.querySelector("span.num-tabular")
        : null;
      return {
        leaf: edge(leafRow),
        group: edge(groupRow),
        footer: footerTotal ? footerTotal.getBoundingClientRect().right : null,
      };
    });
    expect(rightEdges.leaf).not.toBeNull();
    expect(rightEdges.group).not.toBeNull();
    expect(rightEdges.footer).not.toBeNull();
    expect(Math.abs(rightEdges.leaf! - rightEdges.group!)).toBeLessThanOrEqual(1);
    expect(Math.abs(rightEdges.leaf! - rightEdges.footer!)).toBeLessThanOrEqual(
      1
    );

    await parkMouse(page);
    await expect(page).toHaveScreenshot("cashbook-mobile-dark.png");
  });

  // The contract is Light AND Dark at 375: the quiet chips, the neutral
  // Shop/Direct pill and the `primary-soft` UPI badge are all light-theme
  // surfaces that the dark baseline can never prove.
  test("mobile light", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await gotoCashbook(page, "light", buildPull());

    await expectNoHorizontalOverflow(page);
    await expect(modeFilter(page)).toBeVisible();

    await parkMouse(page);
    await expect(page).toHaveScreenshot("cashbook-mobile-light.png");
  });

  test.describe("cashbook table leftovers", () => {
    test("UPI scope heads the table and records its baseline", async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await gotoCashbook(page, "dark", buildPull());

      const filter = modeFilter(page);
      await filter.getByRole("button", { name: "UPI" }).click();
      await expect(
        filter.getByRole("button", { name: "UPI" })
      ).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByText("UPI only · Online rows")).toBeVisible();

      const income = incomeColumn(page);
      const expense = page.locator(
        'section[aria-label="Expenses ledger column"]:visible'
      );
      await expect(income.locator("h2")).toHaveText("UPI Income");
      await expect(expense.locator("h2")).toHaveText("UPI Expenses");
      await expect(income.locator(".marathi-cue").first()).toHaveText("जमा");
      await expect(expense.locator(".marathi-cue").first()).toHaveText("खर्च");

      // Cash-only rows leave the scoped day entirely.
      await expect(
        income.locator("li").filter({ hasText: "Anand Sweets" })
      ).toHaveCount(1);
      await expect(
        income.locator("li").filter({ hasText: "Suruchi Sweets" })
      ).toHaveCount(0);
      await expect(
        income.locator("li").filter({ hasText: "Khedekar Caterers" })
      ).toHaveCount(0);
      await expect(
        income.locator("li").filter({ hasText: "Hanuman Corner" })
      ).toHaveCount(1);
      await expect(
        expense.locator("li").filter({ hasText: "Tempo rent" })
      ).toHaveCount(1);
      await expect(
        expense.locator("li").filter({ hasText: "Dal" })
      ).toHaveCount(0);
      await expect(
        page.getByRole("group", { name: "Credit given today" })
      ).toHaveCount(0);

      await page
        .getByRole("group", { name: "Ledger layout view" })
        .getByRole("button", { name: "Table" })
        .click();
      await expect(page.getByRole("table")).toBeVisible();

      expect(await visibleTableHeadings(page)).toEqual([
        "Party / Particulars",
        "UPI Income · जमा",
        "UPI Expenses · खर्च",
      ]);
      await expect(
        page.getByRole("columnheader", { name: "Mode" })
      ).toHaveCount(0);
      const fit = await readTableFit(page);
      expect(fit).not.toBeNull();
      expect(fit!.documentOverflow).toBeLessThanOrEqual(0);
      for (const container of fit!.containers) {
        expect(container.overflow).toBeLessThanOrEqual(0);
      }

      await parkMouse(page);
      await expect(page).toHaveScreenshot("cashbook-filter-upi-dark.png");
    });

    test("titles cover group headers, credit band and table leaf rows", async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await gotoCashbook(page, "dark", buildPull());

      const splitGroupHeader = incomeColumn(page)
        .locator("button[aria-expanded]")
        .filter({ hasText: "Suruchi Sweets" })
        .first();
      await expect(
        splitGroupHeader.locator('span[title="Suruchi Sweets"]')
      ).toHaveCount(1);

      await page
        .getByRole("group", { name: "Ledger layout view" })
        .getByRole("button", { name: "Table" })
        .click();
      await expect(page.getByRole("table")).toBeVisible();

      const tableGroupHeader = page
        .locator("tbody button[aria-expanded]")
        .filter({ hasText: "Suruchi Sweets" })
        .first();
      await expect(
        tableGroupHeader.locator('span[title="Suruchi Sweets"]')
      ).toHaveCount(1);

      const leafName = page
        .getByRole("row")
        .filter({ hasText: "Khedekar Caterers (Gokhale Nagar)" })
        .first()
        .locator('span[title="Khedekar Caterers (Gokhale Nagar)"]');
      await expect(leafName).toHaveCount(1);

      const band = page.getByRole("group", { name: "Credit given today" });
      const bandCustomer = band.locator(
        'span[title="Khedekar Caterers (Gokhale Nagar)"]'
      );
      await expect(bandCustomer).toHaveCount(1);

      // The title has to do real work: measure where the name actually clips.
      const measure = (locator: typeof bandCustomer) =>
        locator.evaluate((element) => ({
          clientWidth: (element as HTMLElement).clientWidth,
          scrollWidth: (element as HTMLElement).scrollWidth,
        }));

      await page.setViewportSize({ width: 375, height: 812 });
      await settle(page);
      let creditMetrics = await measure(bandCustomer);
      if (creditMetrics.scrollWidth <= creditMetrics.clientWidth) {
        await page.setViewportSize({ width: 320, height: 812 });
        await settle(page);
        creditMetrics = await measure(bandCustomer);
      }
      expect(creditMetrics.scrollWidth).toBeGreaterThan(
        creditMetrics.clientWidth
      );

      const leafMetrics = await measure(leafName);
      expect(leafMetrics.scrollWidth).toBeGreaterThan(leafMetrics.clientWidth);
    });

    test("375px table fits its scroll containers in All and Cash scopes", async ({
      page,
    }) => {
      await page.setViewportSize({ width: 375, height: 812 });
      await gotoCashbook(page, "dark", buildPull());

      await page.getByRole("tab", { name: "Table" }).click();
      await expect(page.getByRole("table")).toBeVisible();

      const assertFits = async (scope: string) => {
        const fit = await readTableFit(page);
        expect(fit).not.toBeNull();
        expect(fit!.documentOverflow).toBeLessThanOrEqual(0);
        expect(fit!.containers.length).toBeGreaterThan(0);
                  expect(fit!.tableOverflow).toBeLessThanOrEqual(0);
        for (const container of fit!.containers) {
          expect(container.overflow).toBeLessThanOrEqual(0);
        }
        expect(fit!.headersInside).toBe(true);
        expect(fit!.figuresInside).toBe(true);
        expect(fit!.footersInside).toBe(true);

        // At 375 the Mode column is hidden, so th and tfoot share one visible
        // column order and their right edges must line up column for column.
        expect(fit!.visibleHeaderCount).toBe(3);
        expect(fit!.visibleFooterCount).toBe(3);
        expect(fit!.headerTexts.some((text) => text.includes("Mode"))).toBe(
          false
        );
        expect(fit!.headerTexts[1]).toContain("Income");
        expect(fit!.headerTexts[2]).toContain("Expenses");
        if (scope === "cash") {
          expect(fit!.headerTexts[1]).toContain("Cash");
          expect(fit!.headerTexts[2]).toContain("Cash");
        }
        expect(
          Math.abs(fit!.incomeHeaderRight! - fit!.incomeFooterRight!)
        ).toBeLessThanOrEqual(1);
        expect(
          Math.abs(fit!.expenseHeaderRight! - fit!.expenseFooterRight!)
        ).toBeLessThanOrEqual(1);
      };

      await assertFits("all");

      // The phone keeps a quiet channel cue even though the Mode column is
      // gone: UPI rows carry the badge, cash rows stay clean.
      const tempo = page.getByRole("row").filter({ hasText: "Tempo rent" }).first();
      await expect(
        tempo.getByText("UPI", { exact: true }).filter({ visible: true })
      ).toHaveCount(1);
      const dal = page.getByRole("row").filter({ hasText: "Dal" }).first();
      await expect(
        dal.getByText("UPI", { exact: true }).filter({ visible: true })
      ).toHaveCount(0);

      await modeFilter(page).getByRole("button", { name: "Cash" }).click();
      await expect(page.getByText("Pouch only · Cash rows")).toBeVisible();
      await settle(page);
      await assertFits("cash");
    });

    test("table headings mirror Split in Cash and UPI scopes", async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await gotoCashbook(page, "dark", buildPull());

      const filter = modeFilter(page);
      await filter.getByRole("button", { name: "Cash", exact: true }).click();

      const income = incomeColumn(page);
      const expense = page.locator(
        'section[aria-label="Expenses ledger column"]:visible'
      );
      await expect(income.locator("h2")).toHaveText("Cash Income");
      await expect(expense.locator("h2")).toHaveText("Cash Expenses");
      await expect(income.locator(".marathi-cue").first()).toHaveText("रोख जमा");
      await expect(expense.locator(".marathi-cue").first()).toHaveText("रोख खर्च");

      await page
        .getByRole("group", { name: "Ledger layout view" })
        .getByRole("button", { name: "Table" })
        .click();
      await expect(page.getByRole("table")).toBeVisible();
      expect(await visibleTableHeadings(page)).toEqual([
        "Party / Particulars",
        "Cash Income · रोख जमा",
        "Cash Expenses · रोख खर्च",
      ]);
      await expect(
        page.getByRole("columnheader", { name: "Mode" })
      ).toHaveCount(0);

      await filter.getByRole("button", { name: "UPI", exact: true }).click();
      await settle(page);
      expect(await visibleTableHeadings(page)).toEqual([
        "Party / Particulars",
        "UPI Income · जमा",
        "UPI Expenses · खर्च",
      ]);
      await expect(
        page.getByRole("columnheader", { name: "Mode" })
      ).toHaveCount(0);

      await page
        .getByRole("group", { name: "Ledger layout view" })
        .getByRole("button", { name: "Split" })
        .click();
      await settle(page);
      await expect(income.locator("h2")).toHaveText("UPI Income");
      await expect(expense.locator("h2")).toHaveText("UPI Expenses");
      await expect(income.locator(".marathi-cue").first()).toHaveText("जमा");
      await expect(expense.locator(".marathi-cue").first()).toHaveText("खर्च");
    });

    test("table counts follow search and the filtered empty state asks to clear", async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await gotoCashbook(page, "dark", buildPull());

      await page
        .getByRole("group", { name: "Ledger layout view" })
        .getByRole("button", { name: "Table" })
        .click();
      await expect(page.getByRole("table")).toBeVisible();

      const filters = page.getByRole("group", { name: "Filter entries" });
      const search = page.locator(
        'input[aria-label="Search ledger entries"]:visible'
      );

      await search.fill("Anand");
      await settle(page);
      await expect(filters.getByRole("button", { name: "All (2)" })).toBeVisible();
      await expect(
        filters.getByRole("button", { name: "Income (2)" })
      ).toBeVisible();
      await expect(
        filters.getByRole("button", { name: "Expenses (0)" })
      ).toBeVisible();

      await search.fill("zzz-no-such-party");
      await settle(page);
      await expect(filters.getByRole("button", { name: "All (0)" })).toBeVisible();
      await expect(
        filters.getByRole("button", { name: "Income (0)" })
      ).toBeVisible();
      await expect(
        filters.getByRole("button", { name: "Expenses (0)" })
      ).toBeVisible();
      await expect(
        page.getByText("No ledger entries match the current filters")
      ).toBeVisible();
      await expect(
        page.getByText("Clear the active search or filters to see all entries.")
      ).toBeVisible();
      await expect(
        page.getByText("Use the quick-add bar above to log a new transaction.")
      ).toHaveCount(0);
    });
  });

  // The phone keeps the table's inline 32px touch targets: the actions may
  // fade in on desktop, but at 375 they must be full-size and the sheet must
  // never widen the document.
  test("mobile table keeps 32px row actions and no overflow", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await gotoCashbook(page, "dark", buildPull());

    await page.getByRole("tab", { name: "Table" }).click();
    await expect(page.getByRole("table")).toBeVisible();

    const row = page.getByRole("row").filter({ hasText: "Dal" }).first();
    await expect(row).toBeVisible();

    const actions = row.getByRole("button", { name: /^(Edit|Delete) Dal$/ });
    await expect(actions).toHaveCount(2);
    for (const box of await actions.evaluateAll((elements) =>
      elements.map((element) => {
        const rect = element.getBoundingClientRect();
        return { width: rect.width, height: rect.height };
      })
    )) {
      expect(box.width).toBeGreaterThanOrEqual(32);
      expect(box.height).toBeGreaterThanOrEqual(32);
    }

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(overflow).toBeLessThanOrEqual(0);

    // One right edge at 375 for the expense column: the row figure, the
    // `EXPENSES` header above it and the TOTAL footer below. The action pair
    // is ordered before the figure at every width, so it cannot push the
    // amount inboard of its own column.
    const rightEdges = await page.evaluate(() => {
      const table = document.querySelector("table")!;
      const figureRight = (root: Element) => {
        const figures = [...root.querySelectorAll("span.num-tabular")];
        const figure = figures[figures.length - 1];
        return figure ? figure.getBoundingClientRect().right : null;
      };
      const textRight = (root: Element) => {
        const range = document.createRange();
        range.selectNodeContents(root);
        return range.getBoundingClientRect().right;
      };
      const row = [...table.querySelectorAll("tbody tr")].find((tr) =>
        tr.textContent?.includes("Dal")
      );
      const headers = [...table.querySelectorAll("thead th")];
      const footer = table.querySelector("tfoot td:last-child");
      if (!row || !footer) return null;
      return {
        row: figureRight(row),
        header: textRight(headers[headers.length - 1]),
        footer: figureRight(footer),
      };
    });
    expect(rightEdges).not.toBeNull();
    expect(rightEdges!.row).not.toBeNull();
    expect(rightEdges!.footer).not.toBeNull();
    expect(
      Math.abs(rightEdges!.row! - rightEdges!.header)
    ).toBeLessThanOrEqual(1);
    expect(
      Math.abs(rightEdges!.row! - rightEdges!.footer!)
    ).toBeLessThanOrEqual(1);
  });

  test("mobile cash scope keeps its cue and never overflows", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await gotoCashbook(page, "dark", buildPull());

    await modeFilter(page).getByRole("button", { name: "Cash" }).click();

    // The scoped cue and its `Show all` reset must both stay on screen at
    // 375px without widening the document (the All scope is covered above,
    // this is the state the cue adds).
    await expect(page.getByText("Pouch only · Cash rows")).toBeVisible();
    const showAll = page.getByRole("button", { name: "Show all" });
    await expect(showAll).toBeVisible();
    // A 13px-tall link was not a phone-sized target; the reset now carries a
    // 24px box even though its type stays 11px.
    expect((await showAll.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(
      24
    );

    // The reset must actually re-scope the day: click it, then the cue is gone
    // and the header's own `All` segment is the pressed one again. A dead
    // reset would leave both exactly as they were.
    await showAll.click();
    await expect(page.getByText("Pouch only · Cash rows")).toHaveCount(0);
    await expect(
      modeFilter(page).getByRole("button", { name: "All", exact: true })
    ).toHaveAttribute("aria-pressed", "true");
    await expectNoHorizontalOverflow(page);
  });
});

test.describe("cashbook keyboard", () => {
  test("autocomplete is arrow-key driven and closes on pick", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoCashbook(page, "dark", buildPull());

    const party = page.locator('input[aria-label="Income party name"]:visible');
    const amount = page.locator('input[aria-label="Income amount"]:visible');

    // Type a partial name, walk the listbox with ArrowDown, commit with Enter.
    await party.click();
    await party.fill("Suruchi");
    const listbox = page.getByRole("listbox");
    await expect(listbox).toBeVisible();
    await party.press("ArrowDown");
    await party.press("Enter");

    // Enter selects the option and hands focus to the amount field; the
    // listbox closes. Nothing is submitted — no Add click, no amount Enter.
    await expect(amount).toBeFocused();
    await expect(listbox).toHaveCount(0);
    await expect(party).toHaveValue("Suruchi Sweets");

    // The composer's toggles belong to the name they were tapped for: an
    // explicit channel never follows a different party. (The `Cash | UPI` mode
    // only resets on a committed Add, which this read-only suite never does.)
    const channel = page.getByRole("group", { name: "Income channel" });
    await channel.getByRole("button", { name: "Direct" }).click();
    await expect(
      channel.getByRole("button", { name: "Direct" })
    ).toHaveAttribute("aria-pressed", "true");

    await party.fill("Hanuman Corner");
    await expect(
      channel.getByRole("button", { name: "Shop" })
    ).toHaveAttribute("aria-pressed", "true");
  });
});

test.describe("cashbook profiles & pouch handoff", () => {
  test("first visit picker persists the active profile for this device", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoCashbook(page, "dark", buildAttributedPull(), {
      activeProfileId: null,
    });

    const picker = page.getByRole("region", {
      name: "Who is using this device?",
    });
    await expect(picker).toBeVisible();
    await expect(picker.getByRole("button", { name: "Yash" })).toBeVisible();
    await expect(picker.getByRole("button", { name: "Rashmi" })).toBeVisible();
    await expect(picker.getByRole("button", { name: "Vinod" })).toBeVisible();
    await expect(picker.getByRole("button", { name: "+ Add" })).toBeVisible();

    await picker.getByRole("button", { name: "Rashmi" }).click();
    await expect(picker).toHaveCount(0);
    expect(
      await page.evaluate(() =>
        window.localStorage.getItem("rojmel.activeProfile.v1")
      )
    ).toBe("rashmi");
    await expect(
      page.getByRole("button", {
        name: /Active on this device: Rashmi/,
      })
    ).toBeVisible();
    await expect(
      incomeColumn(page).getByRole("button", { name: "Handled by Rashmi" })
    ).toBeVisible();
  });

  test("profile menu switches, creates, renames and removes an unused profile", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoCashbook(page, "dark", buildAttributedPull());

    await page
      .getByRole("button", { name: /Active on this device: Yash/ })
      .click();
    const pop = page.locator('[data-slot="popover-content"]');
    await expect(pop.getByText("Cashbook profiles")).toBeVisible();

    // Vinod is tagged on a row, so it cannot be removed (but can be renamed).
    await expect(
      pop.getByRole("button", { name: "Remove Vinod" })
    ).toBeDisabled();

    // Create custom profile.
    await pop.getByRole("textbox", { name: "New profile name" }).fill("Mama");
    await pop.getByRole("button", { name: "+ Add" }).click();
    await expect(
      pop.getByRole("button", { name: "Rename Mama" })
    ).toBeVisible();
    expect(
      await page.evaluate(() => {
        const store = JSON.parse(
          window.localStorage.getItem("rojmel.ledger.v1") ?? "{}"
        );
        return store.profiles?.map((p: { id: string; name: string }) => p.name);
      })
    ).toEqual(["Yash", "Rashmi", "Vinod", "Mama"]);

    // Rename it.
    await pop.getByRole("button", { name: "Rename Mama" }).click();
    const renameInput = pop.getByRole("textbox", { name: "Rename Mama" });
    await renameInput.fill("Mama Patil");
    await pop.getByRole("button", { name: "Save name for Mama" }).click();
    await expect(
      pop.getByRole("button", { name: "Rename Mama Patil" })
    ).toBeVisible();
    expect(
      await page.evaluate(() => {
        const store = JSON.parse(
          window.localStorage.getItem("rojmel.ledger.v1") ?? "{}"
        );
        return store.profiles?.find(
          (p: { id: string; name: string }) => p.id === "mama"
        )?.name;
      })
    ).toBe("Mama Patil");

    // Remove unused custom profile.
    await pop.getByRole("button", { name: "Remove Mama Patil" }).click();
    await expect(
      pop.getByRole("button", { name: "Rename Mama Patil" })
    ).toHaveCount(0);
    expect(
      await page.evaluate(() => {
        const store = JSON.parse(
          window.localStorage.getItem("rojmel.ledger.v1") ?? "{}"
        );
        return store.profiles?.some(
          (p: { id: string }) => p.id === "mama"
        );
      })
    ).toBe(false);

    // Switch active profile from the same popover.
    await pop.getByRole("button", { name: "Rashmi", exact: true }).click();
    await expect(
      page.getByRole("button", { name: /Active on this device: Rashmi/ })
    ).toBeVisible();
    expect(
      await page.evaluate(() =>
        window.localStorage.getItem("rojmel.activeProfile.v1")
      )
    ).toBe("rashmi");
  });

  test("legacy untagged day has no pouch strip and clean rows", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoCashbook(page, "dark", buildPull());

    await expect(
      page.getByRole("region", { name: /Cash in Pocket/ })
    ).toHaveCount(0);
    const anandRow = incomeColumn(page)
      .locator("li")
      .filter({ hasText: "Anand Sweets" })
      .first();
    await expect(anandRow).toBeVisible();
    await expect(anandRow).not.toContainText("Yash");
  });

  test("pouch handoff uses cash-only math, toggles, filters and leaves closing cash unchanged", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoCashbook(page, "dark", buildAttributedPull());

    const strip = page.getByRole("region", { name: /Cash in Pocket/ });
    await expect(strip).toBeVisible();
    await expect(strip).toContainText("Today's Pouch Handoff");

    const yashCard = strip.locator('[data-profile-card="yash"]');
    const rashmiCard = strip.locator('[data-profile-card="rashmi"]');
    const vinodCard = strip.locator('[data-profile-card="vinod"]');
    await expect(yashCard).toContainText("+₹820");
    await expect(rashmiCard).toContainText("+₹240");
    await expect(vinodCard).toContainText("−₹3,000");
    await expect(vinodCard).toContainText("Take from pouch");
    // UPI entries tagged Yash (₹375 / ₹1,260 / ₹450) never enter pocket math.
    await expect(yashCard).toContainText("Out ₹0");

    // Untagged legacy rows stay clean; tagged rows show a subtle pill.
    const income = incomeColumn(page);
    const khedekarRow = income.locator("li").filter({ hasText: "Khedekar" });
    await expect(khedekarRow).not.toContainText("Yash");
    const anandCashRow = income
      .locator("li")
      .filter({ hasText: "Anand Sweets" })
      .filter({ hasNotText: "UPI" });
    await expect(anandCashRow).toContainText("Yash");

    // Same-party grouping stays clean and expansion reveals each row's owner.
    const suruchiGroup = income
      .locator("button[aria-expanded]")
      .filter({ hasText: "Suruchi Sweets" })
      .first();
    await suruchiGroup.click();
    const suruchiRows = income
      .locator("ul ul > li")
      .filter({ hasText: "Suruchi Sweets" });
    await expect(suruchiRows).toHaveCount(2);
    await expect(suruchiRows.filter({ hasText: "Rashmi" })).toHaveCount(1);
    await expect(suruchiRows.filter({ hasText: "Yash" })).toHaveCount(1);

    // Clicking a person card scopes the rows; Show all resets it.
    await strip.getByRole("button", { name: "Filter entries by Yash" }).click();
    await expect(page.getByText(/Showing only Yash/)).toBeVisible();
    await expect(
      income.locator("li").filter({ hasText: "Khedekar" })
    ).toHaveCount(0);
    // Yash's only expense is the UPI Tempo rent row: UPI rows still carry
    // attribution for filtering even though they stay out of pocket math.
    const expenseColumn = page.locator(
      'section[aria-label="Expenses ledger column"]'
    );
    await expect(
      expenseColumn.locator("li").filter({ hasText: "Tempo rent" })
    ).toHaveCount(1);
    await expect(
      expenseColumn.locator("li").filter({ hasText: "Dal" })
    ).toHaveCount(0);
    await page.getByRole("button", { name: "Show all" }).click();
    await expect(page.getByText(/Showing only Yash/)).toHaveCount(0);
    await expect(
      income.locator("li").filter({ hasText: "Khedekar" })
    ).toHaveCount(1);

    // Toggle checklist state without moving Closing Cash.
    const hero = page
      .locator(".metric-card")
      .filter({ visible: true })
      .filter({ hasText: "Closing cash" })
      .first();
    const closingBefore = (
      await hero.locator("span.num-tabular").first().textContent()
    )?.trim();

    await strip
      .getByRole("button", { name: "○ Put in pouch — Yash" })
      .click();
    await expect(
      strip.getByRole("button", { name: "✓ Put in pouch — Yash" })
    ).toHaveAttribute("aria-pressed", "true");
    const closingAfter = (
      await hero.locator("span.num-tabular").first().textContent()
    )?.trim();
    expect(closingAfter).toBe(closingBefore);

    const persisted = await page.evaluate(() => {
      const store = JSON.parse(
        window.localStorage.getItem("rojmel.ledger.v1") ?? "{}"
      );
      const outbox = JSON.parse(
        window.localStorage.getItem("rojmel.sync.outbox.v1") ?? "[]"
      );
      return {
        handedOver: store.days?.["2026-12-13"]?.pouchHandedOver,
        lastOp: outbox[outbox.length - 1],
      };
    });
    expect(persisted.handedOver).toEqual({ yash: true });
    expect(persisted.lastOp).toMatchObject({
      kind: "upsert_day_reconciliation",
      date: "2026-12-13",
      pouchHandedOver: { yash: true },
    });

    // Unticking clears the persisted key.
    await strip
      .getByRole("button", { name: "✓ Put in pouch — Yash" })
      .click();
    await expect(
      strip.getByRole("button", { name: "○ Put in pouch — Yash" })
    ).toBeVisible();
    expect(
      await page.evaluate(() => {
        const store = JSON.parse(
          window.localStorage.getItem("rojmel.ledger.v1") ?? "{}"
        );
        return store.days?.["2026-12-13"]?.pouchHandedOver;
      })
    ).toBeUndefined();

    // Negative net uses Settle from pouch wording.
    await strip
      .getByRole("button", { name: "○ Settle from pouch — Vinod" })
      .click();
    await expect(
      strip.getByRole("button", { name: "✓ Settled from pouch — Vinod" })
    ).toHaveAttribute("aria-pressed", "true");

    // The person filter also resets automatically when the viewed day changes.
    await strip.getByRole("button", { name: "Filter entries by Yash" }).click();
    await expect(page.getByText(/Showing only Yash/)).toBeVisible();
    await page.getByRole("button", { name: "Previous day" }).click();
    await expect(
      page.getByRole("heading", { name: /Sat, 12 Dec 2026/ })
    ).toBeVisible();
    await expect(page.getByText(/Showing only Yash/)).toHaveCount(0);
  });

  test("composer By pill auto-tags and override persists through edit", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoCashbook(page, "dark", buildAttributedPull());

    const income = incomeColumn(page);
    await income
      .getByRole("button", { name: "Handled by Yash" })
      .click();
    await page
      .locator('[data-slot="popover-content"]')
      .getByRole("button", { name: "Rashmi", exact: true })
      .click();

    await income.locator('input[aria-label="Income party name"]').fill("Test Shop");
    await income.locator('input[aria-label="Income amount"]').fill("100");
    await income.getByRole("button", { name: "Add" }).click();

    const addedRow = income.locator("li").filter({ hasText: "Test Shop" });
    await expect(addedRow).toHaveCount(1);
    await expect(addedRow).toContainText("Rashmi");
    expect(
      await page.evaluate(() => {
        const store = JSON.parse(
          window.localStorage.getItem("rojmel.ledger.v1") ?? "{}"
        );
        const entry = store.days?.["2026-12-13"]?.entries?.find(
          (e: { party?: string }) => e.party === "Test Shop"
        );
        return entry?.handledBy;
      })
    ).toBe("rashmi");

    // Edit attribution to Vinod.
    await addedRow.hover();
    await addedRow.getByRole("button", { name: "Edit Test Shop" }).click();
    await income
      .getByRole("button", { name: "Handled by Rashmi" })
      .click();
    await page
      .locator('[data-slot="popover-content"]')
      .getByRole("button", { name: "Vinod", exact: true })
      .click();
    await income.getByRole("button", { name: "Save entry" }).click();

    const editedRow = income.locator("li").filter({ hasText: "Test Shop" });
    await expect(editedRow).toContainText("Vinod");
    expect(
      await page.evaluate(() => {
        const store = JSON.parse(
          window.localStorage.getItem("rojmel.ledger.v1") ?? "{}"
        );
        const entry = store.days?.["2026-12-13"]?.entries?.find(
          (e: { party?: string }) => e.party === "Test Shop"
        );
        return entry?.handledBy;
      })
    ).toBe("vinod");
  });

  test("pouch handoff stacks under the Closing Cash hero at 375px with no overflow", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await gotoCashbook(page, "dark", buildAttributedPull());
    await expectNoHorizontalOverflow(page);

    const strip = page.getByRole("region", { name: /Cash in Pocket/ });
    await expect(strip).toBeVisible();

    const topbarPill = page.getByRole("button", {
      name: /Active profile: Yash/,
    });
    await expect(topbarPill).toBeVisible();
    await expect(topbarPill).toContainText("Y · Yash");

    const layout = await page.evaluate(() => {
      const cards = [...document.querySelectorAll<HTMLElement>(".metric-card")].filter(
        (card) => card.getBoundingClientRect().height > 0
      );
      const hero = cards.find((card) =>
        (card.textContent ?? "").includes("Closing cash")
      );
      const bottomRow = cards.find(
        (card) =>
          card !== hero && (card.textContent ?? "").includes("Expenses")
      );
      const stripEl = document.querySelector<HTMLElement>(
        'section[aria-label="Cash in Pocket · Pouch Handoff"]'
      );
      const profileCards = [
        ...(stripEl?.querySelectorAll<HTMLElement>("[data-profile-card]") ?? []),
      ].map((el) => {
        const rect = el.getBoundingClientRect();
        return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
      });
      return {
        heroBottom: hero?.getBoundingClientRect().bottom ?? null,
        stripTop: stripEl?.getBoundingClientRect().top ?? null,
        stripBottom: stripEl?.getBoundingClientRect().bottom ?? null,
        bottomRowTop: bottomRow?.getBoundingClientRect().top ?? null,
        profileCards,
      };
    });

    expect(layout.heroBottom).not.toBeNull();
    expect(layout.stripTop).not.toBeNull();
    expect(layout.stripBottom).not.toBeNull();
    expect(layout.bottomRowTop).not.toBeNull();
    expect(layout.stripTop!).toBeGreaterThanOrEqual(layout.heroBottom! - 1);
    expect(layout.stripBottom!).toBeLessThanOrEqual(layout.bottomRowTop! + 1);
    expect(layout.profileCards).toHaveLength(3);
    for (let i = 1; i < layout.profileCards.length; i += 1) {
      const prev = layout.profileCards[i - 1];
      const current = layout.profileCards[i];
      expect(Math.abs(current.left - prev.left)).toBeLessThanOrEqual(1);
      expect(current.top).toBeGreaterThanOrEqual(prev.bottom - 1);
    }
    for (const card of layout.profileCards) {
      expect(card.left).toBeGreaterThanOrEqual(0);
      expect(card.right).toBeLessThanOrEqual(375);
    }

    await strip
      .getByRole("button", { name: "○ Put in pouch — Yash" })
      .click();
    await expect(
      strip.getByRole("button", { name: "✓ Put in pouch — Yash" })
    ).toBeVisible();
    await strip
      .getByRole("button", { name: "Filter entries by Yash" })
      .click();
    await expect(page.getByText(/Showing only Yash/)).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await page.getByRole("button", { name: "Show all" }).click();
    await expectNoHorizontalOverflow(page);
  });

  test("pouch handoff desktop dark baseline", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoCashbook(page, "dark", buildAttributedPull());
    await expect(
      page.getByRole("region", { name: /Cash in Pocket/ })
    ).toBeVisible();
    await parkMouse(page);
    await expect(page).toHaveScreenshot("cashbook-pouch-desktop-dark.png");
  });

  test("pouch handoff mobile dark baseline", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await gotoCashbook(page, "dark", buildAttributedPull());
    await expect(
      page.getByRole("region", { name: /Cash in Pocket/ })
    ).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await parkMouse(page);
    await expect(page).toHaveScreenshot("cashbook-pouch-mobile-dark.png");
  });
});
