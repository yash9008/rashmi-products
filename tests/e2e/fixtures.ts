import { expect, type Page } from "@playwright/test";
import type {
  AuthSessionResponse,
  SyncOperation,
  SyncPreOrderRow,
  SyncPullResponse,
  SyncPushRequest,
  SyncUdhariOrderRow,
  SyncUdhariPaymentRow,
  SyncLedgerEntryRow,
} from "@/types/sync";
import type { CashBoxMode } from "@/types/ledger";

export const FROZEN_NOW = new Date("2027-01-02T12:00:00+05:30"); // Sat 2 Jan 2027, IST
export const TODAY = "2027-01-02";
export const YESTERDAY = "2027-01-01";
export const DEC_31 = "2026-12-31";
export const DEC_20 = "2026-12-20";
export const DEC_15 = "2026-12-15";
export const NOV_25 = "2026-11-25";

const STAMP = "2027-01-02T06:30:00.000Z";
const BASE_TS = Date.parse(STAMP);
const CURSOR = "2027-01-02T06:30:00.000Z";

export type Theme = "dark" | "light";

let seq = 0;
function nextIso(offsetSec?: number): string {
  seq += 1;
  const s = offsetSec ?? seq;
  return new Date(BASE_TS + s * 1000).toISOString();
}

function entry(
  date: string,
  id: string,
  type: "income" | "expense",
  party: string,
  amount: number,
  mode: "cash" | "upi",
  extra?: Partial<SyncLedgerEntryRow>
): SyncLedgerEntryRow {
  return {
    date,
    id,
    type,
    party,
    amount,
    mode,
    createdAt: extra?.createdAt ?? nextIso(),
    updatedAt: STAMP,
    clientUpdatedAt: BASE_TS,
    deletedAt: null,
    ...extra,
  };
}

function udhariOrder(
  id: string,
  date: string,
  customer: string,
  productName: string,
  quantity: number,
  unit: "pkt" | "pc" | "kg",
  unitRate: number,
  amount: number,
  extra?: Partial<SyncUdhariOrderRow>
): SyncUdhariOrderRow {
  return {
    id,
    date,
    customer,
    productName,
    quantity,
    unit,
    unitRate,
    amount,
    createdAt: extra?.createdAt ?? nextIso(),
    updatedAt: STAMP,
    clientUpdatedAt: BASE_TS,
    deletedAt: null,
    ...extra,
  };
}

function udhariPayment(
  id: string,
  date: string,
  customer: string,
  amount: number,
  mode: "cash" | "upi",
  ledgerEntryId: string,
  extra?: Partial<SyncUdhariPaymentRow>
): SyncUdhariPaymentRow {
  return {
    id,
    date,
    customer,
    amount,
    mode,
    ledgerEntryId,
    createdAt: extra?.createdAt ?? nextIso(),
    updatedAt: STAMP,
    clientUpdatedAt: BASE_TS,
    deletedAt: null,
    ...extra,
  };
}

function preOrder(
  id: string,
  deliveryDate: string,
  customer: string,
  status: SyncPreOrderRow["status"],
  items: SyncPreOrderRow["items"],
  advanceAmount: number,
  extra?: Partial<SyncPreOrderRow>
): SyncPreOrderRow {
  const totalAmount = items.reduce((sum, item) => sum + item.amount, 0);
  return {
    id,
    campaign: "General",
    deliveryDate,
    deliverySlot: "07:00 AM",
    customer,
    channel: "wholesale",
    items,
    totalAmount,
    advanceAmount,
    advanceMode: advanceAmount > 0 ? "cash" : undefined,
    advanceDate: advanceAmount > 0 ? YESTERDAY : undefined,
    status,
    createdAt: extra?.createdAt ?? nextIso(),
    updatedAt: STAMP,
    clientUpdatedAt: BASE_TS,
    deletedAt: null,
    ...extra,
  };
}

export interface BuildPullOptions {
  cashBoxMode?: CashBoxMode;
  includePriorDayCount?: boolean;
  emptyPriorDayCount?: boolean;
}

/**
 * Deterministic multi-month fixture spanning Dec 2026 → Jan 2027.
 * Never touches `data/ledger.json` or live Supabase.
 */
export function buildE2EPull(options?: BuildPullOptions): SyncPullResponse {
  seq = 0;
  const cashBoxMode: CashBoxMode = options?.cashBoxMode ?? "monthly-reset";

  const ledgerEntries: SyncLedgerEntryRow[] = [
    // Dec 2026 entries (so closed-month Dec statement + Prior-Month Bag work)
    entry(DEC_15, "e-dec15-1", "income", "Anand Sweets", 2400, "cash", {
      items: [
        {
          productId: "puranpoli",
          productName: "Puranpoli",
          quantity: 20,
          unit: "pkt",
          piecesPerPacket: 2,
          unitRate: 120,
          amount: 2400,
        },
      ],
      handledBy: "yash",
      createdAt: "2026-12-15T06:00:00.000Z",
    }),
    entry(DEC_15, "e-dec15-2", "expense", "Dal", 800, "cash", {
      handledBy: "rashmi",
      createdAt: "2026-12-15T07:00:00.000Z",
    }),
    entry(DEC_20, "e-dec20-1", "income", "Suruchi Sweets", 1800, "upi", {
      items: [
        {
          productId: "theple",
          productName: "Theple",
          quantity: 20,
          unit: "pkt",
          piecesPerPacket: 2,
          unitRate: 90,
          amount: 1800,
        },
      ],
      handledBy: "yash",
      createdAt: "2026-12-20T06:00:00.000Z",
    }),
    entry(DEC_20, "e-dec20-2", "income", "Patil Snacks", 600, "cash", {
      udhariPaymentId: "up-patil-dec",
      note: "Cleared Dec bill",
      handledBy: "yash",
      createdAt: "2026-12-20T09:00:00.000Z",
    }),
    entry(DEC_31, "e-dec31-1", "income", "Anand Sweets", 3600, "cash", {
      items: [
        {
          productId: "puranpoli",
          productName: "Puranpoli",
          quantity: 30,
          unit: "pkt",
          piecesPerPacket: 2,
          unitRate: 120,
          amount: 3600,
        },
      ],
      handledBy: "yash",
      createdAt: "2026-12-31T08:00:00.000Z",
    }),
    entry(DEC_31, "e-dec31-2", "expense", "Packing bags", 600, "cash", {
      handledBy: "vinod",
      createdAt: "2026-12-31T09:00:00.000Z",
    }),

    // Jan 1 2027
    entry(YESTERDAY, "e-jan1-1", "income", "Suruchi Sweets", 1350, "cash", {
      items: [
        {
          productId: "theple",
          productName: "Theple",
          quantity: 15,
          unit: "pkt",
          piecesPerPacket: 2,
          unitRate: 90,
          amount: 1350,
        },
      ],
      handledBy: "yash",
      createdAt: "2027-01-01T06:00:00.000Z",
    }),
    entry(YESTERDAY, "e-jan1-2", "income", "Hanuman Corner", 960, "upi", {
      items: [
        {
          productId: "telpoli",
          productName: "Telpoli",
          quantity: 8,
          unit: "pkt",
          piecesPerPacket: 2,
          unitRate: 120,
          amount: 960,
        },
      ],
      handledBy: "yash",
      createdAt: "2027-01-01T07:00:00.000Z",
    }),

    // Jan 2 2027 (Today)
    entry(TODAY, "e-jan2-1", "income", "Anand Sweets", 1200, "cash", {
      items: [
        {
          productId: "puranpoli",
          productName: "Puranpoli",
          quantity: 10,
          unit: "pkt",
          piecesPerPacket: 2,
          unitRate: 120,
          amount: 1200,
        },
      ],
      handledBy: "yash",
      createdAt: "2027-01-02T04:00:00.000Z",
    }),
    entry(TODAY, "e-jan2-2", "income", "Counter", 420, "upi", {
      items: [
        {
          productId: "ukdiche-modak",
          productName: "Ukdiche Modak",
          quantity: 12,
          unit: "pc",
          unitRate: 35,
          amount: 420,
        },
      ],
      handledBy: "yash",
      createdAt: "2027-01-02T04:30:00.000Z",
    }),
    // Linked Udhari payment paying Dec Udhari on Jan 2 → triggers "For Dec Udhari"
    entry(TODAY, "e-jan2-udhari", "income", "Khedekar Caterers", 400, "upi", {
      udhariPaymentId: "up-khedekar-jan2",
      note: "Part payment",
      handledBy: "yash",
      createdAt: "2027-01-02T05:00:00.000Z",
    }),
    // Expense assigned to Dec 2026 P&L (accrualMonth) → triggers amber "For Dec" badge
    entry(TODAY, "e-jan2-rent", "expense", "Rent", 1500, "cash", {
      accrualMonth: "2026-12",
      note: "Shop rent",
      handledBy: "rashmi",
      createdAt: "2027-01-02T05:30:00.000Z",
    }),
    entry(TODAY, "e-jan2-dal", "expense", "Dal", 500, "cash", {
      handledBy: "vinod",
      createdAt: "2027-01-02T06:00:00.000Z",
    }),
  ];

  const udhariOrders: SyncUdhariOrderRow[] = [
    // Cleared customer (Patil Snacks: billed 600 in Dec, paid 600 in Dec)
    udhariOrder("uo-patil-1", DEC_15, "Patil Snacks", "Theple", 6, "pkt", 100, 600, {
      productId: "theple",
      piecesPerPacket: 2,
      createdAt: "2026-12-15T05:00:00.000Z",
    }),
    // Khedekar Caterers: Dec unpaid (1000 - 400 paid = 600 remaining) + Jan unpaid (480)
    udhariOrder(
      "uo-khedekar-dec",
      DEC_20,
      "Khedekar Caterers",
      "Puranpoli",
      10,
      "pkt",
      100,
      1000,
      {
        productId: "puranpoli",
        piecesPerPacket: 2,
        deliveryCharge: 0,
        createdAt: "2026-12-20T05:00:00.000Z",
      }
    ),
    udhariOrder(
      "uo-khedekar-jan",
      TODAY,
      "Khedekar Caterers",
      "Theple",
      4,
      "pkt",
      120,
      480,
      {
        productId: "theple",
        piecesPerPacket: 2,
        note: "Morning drop",
        createdAt: "2027-01-02T04:10:00.000Z",
      }
    ),
    // Yojak Bhide (monthly billing cycle + 3 branches): Dec order + Jan orders
    udhariOrder(
      "uo-yojak-dec",
      DEC_31,
      "Yojak Bhide",
      "Puranpoli",
      10,
      "pkt",
      110,
      1100,
      {
        productId: "puranpoli",
        piecesPerPacket: 2,
        note: "Maruti Mandir",
        createdAt: "2026-12-31T05:00:00.000Z",
      }
    ),
    udhariOrder(
      "uo-yojak-jan",
      TODAY,
      "Yojak Bhide",
      "Telpoli",
      5,
      "pkt",
      110,
      550,
      {
        productId: "telpoli",
        piecesPerPacket: 2,
        note: "Gokhale Naka",
        createdAt: "2027-01-02T04:20:00.000Z",
      }
    ),
    // Mai: today Udhari order (groups with Yojak + Khedekar in "Credit given today")
    udhariOrder("uo-mai-jan", TODAY, "Mai", "Theple", 3, "pkt", 90, 270, {
      productId: "theple",
      piecesPerPacket: 2,
      createdAt: "2027-01-02T04:40:00.000Z",
    }),
  ];

  const udhariPayments: SyncUdhariPaymentRow[] = [
    udhariPayment("up-patil-dec", DEC_20, "Patil Snacks", 600, "cash", "e-dec20-2", {
      note: "Cleared Dec bill",
      createdAt: "2026-12-20T09:00:00.000Z",
    }),
    udhariPayment(
      "up-khedekar-jan2",
      TODAY,
      "Khedekar Caterers",
      400,
      "upi",
      "e-jan2-udhari",
      {
        note: "Part payment",
        createdAt: "2027-01-02T05:00:00.000Z",
      }
    ),
  ];

  const preOrders: SyncPreOrderRow[] = [
    preOrder(
      "po-1",
      TODAY,
      "Anand Sweets",
      "booked",
      [
        {
          productId: "puranpoli",
          productName: "Puranpoli",
          quantity: 12,
          unit: "pkt",
          piecesPerPacket: 2,
          unitRate: 120,
          amount: 1440,
        },
      ],
      500,
      {
        deliverySlot: "08:00 AM",
        note: "Morning box",
        createdAt: "2027-01-01T10:00:00.000Z",
      }
    ),
    preOrder(
      "po-2",
      "2027-01-03",
      "Suruchi Sweets",
      "preparing",
      [
        {
          productId: "ukdiche-modak",
          productName: "Ukdiche Modak",
          quantity: 25,
          unit: "pc",
          unitRate: 30,
          amount: 750,
        },
      ],
      0,
      {
        campaign: "Ganpati Modak",
        deliverySlot: "10:00 AM",
        createdAt: "2027-01-01T11:00:00.000Z",
      }
    ),
    preOrder(
      "po-3",
      TODAY,
      "Hanuman Corner",
      "ready",
      [
        {
          productId: "theple",
          productName: "Theple",
          quantity: 8,
          unit: "pkt",
          piecesPerPacket: 2,
          unitRate: 90,
          amount: 720,
        },
      ],
      720,
      {
        deliverySlot: "06:30 AM",
        createdAt: "2027-01-01T12:00:00.000Z",
      }
    ),
  ];

  // Note: `dayReconciliations` carries a 12-day-old actual cash count on Dec 20
  // when needed so `Verify pouch · 13d` lights up automatically.
  const dayReconciliations = [
    {
      date: DEC_15,
      openingCashOverride: 1000,
      cashAdded: 0,
      cashAddedSource: "pocket" as const,
      cashDeposited: 0,
      cashDepositedTarget: "bank" as const,
      actualCashCount: options?.emptyPriorDayCount ? null : 2600,
      updatedAt: STAMP,
      clientUpdatedAt: BASE_TS,
      deletedAt: null,
    },
    {
      date: DEC_31,
      openingCashOverride: null,
      cashAdded: 0,
      cashAddedSource: "pocket" as const,
      cashDeposited: 0,
      cashDepositedTarget: "bank" as const,
      actualCashCount: null,
      updatedAt: STAMP,
      clientUpdatedAt: BASE_TS,
      deletedAt: null,
    },
    {
      date: YESTERDAY,
      openingCashOverride: null,
      cashAdded: 0,
      cashAddedSource: "pocket" as const,
      cashDeposited: 0,
      cashDepositedTarget: "bank" as const,
      actualCashCount: null,
      updatedAt: STAMP,
      clientUpdatedAt: BASE_TS,
      deletedAt: null,
    },
    {
      date: TODAY,
      openingCashOverride: null,
      cashAdded: 0,
      cashAddedSource: "pocket" as const,
      cashDeposited: 0,
      cashDepositedTarget: "bank" as const,
      actualCashCount: null,
      updatedAt: STAMP,
      clientUpdatedAt: BASE_TS,
      deletedAt: null,
    },
  ];

  return {
    backend: "local",
    mode: "full",
    cursor: CURSOR,
    changes: {
      ledgerEntries,
      dayReconciliations,
      products: [
        {
          id: "puranpoli",
          name: "Puranpoli",
          marathiName: "पुरणपोळी",
          defaultUnit: "pkt",
          allowedUnits: ["pkt", "pc"],
          piecesPerPacket: 2,
          defaultPacketRate: 120,
          defaultPieceRate: 60,
          directPacketRate: 140,
          directPieceRate: 70,
          sortOrder: 0,
          updatedAt: STAMP,
          clientUpdatedAt: BASE_TS,
          deletedAt: null,
        },
        {
          id: "telpoli",
          name: "Telpoli",
          marathiName: "तेलपोळी",
          defaultUnit: "pkt",
          allowedUnits: ["pkt", "pc"],
          piecesPerPacket: 2,
          defaultPacketRate: 110,
          defaultPieceRate: 55,
          directPacketRate: 130,
          directPieceRate: 65,
          sortOrder: 1,
          updatedAt: STAMP,
          clientUpdatedAt: BASE_TS,
          deletedAt: null,
        },
        {
          id: "theple",
          name: "Theple",
          marathiName: "थेपले",
          defaultUnit: "pkt",
          allowedUnits: ["pkt", "pc"],
          piecesPerPacket: 2,
          defaultPacketRate: 90,
          defaultPieceRate: 45,
          directPacketRate: 110,
          directPieceRate: 55,
          sortOrder: 2,
          updatedAt: STAMP,
          clientUpdatedAt: BASE_TS,
          deletedAt: null,
        },
        {
          id: "ukdiche-modak",
          name: "Ukdiche Modak",
          marathiName: "उकडीचे मोदक",
          defaultUnit: "pc",
          allowedUnits: ["pc"],
          defaultPieceRate: 30,
          directPieceRate: 35,
          sortOrder: 3,
          updatedAt: STAMP,
          clientUpdatedAt: BASE_TS,
          deletedAt: null,
        },
        {
          id: "shakarpali",
          name: "Shakarpali",
          marathiName: "शंकरपाळी",
          defaultUnit: "kg",
          allowedUnits: ["kg"],
          defaultKgRate: 480,
          directKgRate: 540,
          sortOrder: 4,
          updatedAt: STAMP,
          clientUpdatedAt: BASE_TS,
          deletedAt: null,
        },
        {
          id: "ladu",
          name: "Ladu",
          marathiName: "लाडू",
          defaultUnit: "pc",
          allowedUnits: ["pc", "kg"],
          defaultPieceRate: 25,
          defaultKgRate: 520,
          directPieceRate: 30,
          directKgRate: 600,
          sortOrder: 5,
          updatedAt: STAMP,
          clientUpdatedAt: BASE_TS,
          deletedAt: null,
        },
      ],
      udhariOrders,
      udhariPayments,
      preOrders,
      pouchSettlements: [],
      settings: {
        cashBoxMode,
        knownIncomeParties: [
          "Anand Sweets",
          "Suruchi Sweets",
          "Hanuman Corner",
          "Yojak Bhide",
          "Counter",
        ],
        knownExpenseLabels: ["Dal", "Rent", "Labour", "Packing bags", "Tempo rent"],
        knownUdhariCustomers: [
          "Khedekar Caterers",
          "Yojak Bhide",
          "Mai",
          "Patil Snacks",
        ],
        partyChannels: {
          "anand sweets": "wholesale",
          "suruchi sweets": "wholesale",
          "hanuman corner": "wholesale",
          "yojak bhide": "wholesale",
          counter: "direct",
        },
        partyRates: {
          "anand sweets": {
            puranpoli: { pkt: 120, pc: 60 },
          },
          "suruchi sweets": {
            theple: { pkt: 90 },
          },
        },
        udhariBillingCycles: {
          "yojak bhide": "monthly",
        },
        profiles: [
          { id: "yash", name: "Yash" },
          { id: "rashmi", name: "Rashmi" },
          { id: "vinod", name: "Vinod" },
        ],
        updatedAt: STAMP,
        clientUpdatedAt: BASE_TS,
      },
    },
  };
}

export interface MountedApp {
  pushedOps: SyncOperation[];
  pushRequests: SyncPushRequest[];
}

export async function mountMockedApp(
  page: Page,
  options?: {
    theme?: Theme;
    pull?: SyncPullResponse;
    viewport?: { width: number; height: number };
    activeProfileId?: string | null;
  }
): Promise<MountedApp> {
  const theme = options?.theme ?? "dark";
  const pull = options?.pull ?? buildE2EPull();
  const pushedOps: SyncOperation[] = [];
  const pushRequests: SyncPushRequest[] = [];

  if (options?.viewport) {
    await page.setViewportSize(options.viewport);
  }

  // Mock authenticated local session so functional specs never depend on `.auth/state.json`.
  const sessionBody: AuthSessionResponse = {
    backend: "local",
    pinRequired: false,
    authenticated: true,
    deviceLabel: "E2E",
    demo: false,
  };
  await page.route("**/api/auth/session", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "cache-control": "no-store" },
      body: JSON.stringify(sessionBody),
    })
  );

  // Serve deterministic fixture for every sync pull; after the initial full
  // pull, return empty deltas so client mutations stay intact in memory.
  let pulledOnce = false;
  await page.route("**/api/sync/pull*", (route) => {
    const body: SyncPullResponse = pulledOnce
      ? {
          backend: "local",
          mode: "delta",
          cursor: CURSOR,
          changes: {
            ledgerEntries: [],
            dayReconciliations: [],
            products: [],
            udhariOrders: [],
            udhariPayments: [],
            preOrders: [],
            pouchSettlements: [],
            settings: null,
          },
        }
      : pull;
    pulledOnce = true;
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "cache-control": "no-store" },
      body: JSON.stringify(body),
    });
  });

  // Capture every push strictly in memory — never touch live backend or disk.
  await page.route("**/api/sync/push", async (route) => {
    const raw = route.request().postData();
    if (raw) {
      const parsed = JSON.parse(raw) as SyncPushRequest;
      pushRequests.push(parsed);
      if (Array.isArray(parsed.operations)) {
        pushedOps.push(...parsed.operations);
      }
    }
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "cache-control": "no-store" },
      body: JSON.stringify({
        ok: true,
        backend: "local",
        appliedCount: 1,
        cursor: CURSOR,
      }),
    });
  });

  const activeProfileId =
    options && "activeProfileId" in options ? options.activeProfileId : "yash";
  await page.addInitScript(
    ({ themeValue, profileId }: { themeValue: string; profileId: string | null }) => {
      window.localStorage.setItem("rashmi-theme", themeValue);
      if (profileId) {
        window.localStorage.setItem("rojmel.activeProfile.v1", profileId);
        window.localStorage.setItem("activeProfileId", profileId);
      }
    },
    { themeValue: theme, profileId: activeProfileId ?? null }
  );

  await page.clock.setFixedTime(FROZEN_NOW);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.addStyleTag({
    content: "nextjs-portal { display: none !important; }",
  });

  await page
    .locator('nav[aria-label="Primary navigation"]')
    .waitFor({ state: "attached", timeout: 90_000 });

  // Wait for the initial mocked full pull to hydrate before navigating.
  // Desktop rail uses "Daily Cashbook"; mobile bottom nav uses "Cashbook".
  const cashbookBtn = navFor(page).getByRole("button", {
    name: /^(Daily )?Cashbook/,
  });
  await expect(cashbookBtn).toBeVisible({ timeout: 30_000 });
  await cashbookBtn.click();

  await expect(page.getByRole("heading", { name: /Today · 2 Jan/ })).toBeVisible({
    timeout: 30_000,
  });

  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await waitRaf(page);
  return { pushedOps, pushRequests };
}

export async function waitRaf(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      )
  );
}

export function navFor(page: Page) {
  const width = page.viewportSize()?.width ?? 1280;
  return page.getByRole("navigation", {
    name: width >= 768 ? "Primary navigation" : "Mobile navigation",
  });
}

export async function expectNoHorizontalOverflow(page: Page) {
  await waitRaf(page);
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    metrics.scrollWidth - metrics.innerWidth,
    `Horizontal overflow detected: scrollWidth=${metrics.scrollWidth}, innerWidth=${metrics.innerWidth}`
  ).toBeLessThanOrEqual(0);
}

export async function parkMouse(page: Page) {
  await page.mouse.move(1, 1);
}
