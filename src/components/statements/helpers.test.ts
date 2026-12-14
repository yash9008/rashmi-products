import assert from "node:assert/strict";
import test from "node:test";
import { computeMonthlyStatement } from "@/lib/accounting";
import {
  buildCumulativeSeries,
  buildDonutShares,
  buildDualToneShares,
  buildEarnedIncomeSplit,
  buildProfitBridge,
  getCarriedClosingCash,
  scopedBreakdown,
  safeSharePercent,
  type ChannelScope,
} from "./helpers";
import type {
  DayRecord,
  LedgerEntry,
  MonthlyStatement,
  UdhariOrder,
} from "@/types/ledger";

function makeEntry(
  id: string,
  amount: number,
  extra: Partial<LedgerEntry> = {}
): LedgerEntry {
  return {
    id,
    type: "income",
    party: "Shop",
    amount,
    mode: "cash",
    createdAt: "2026-12-01T10:00:00.000Z",
    ...extra,
  };
}

function makeRecord(entries: LedgerEntry[] = []): DayRecord {
  return {
    date: "2026-12-01",
    entries,
    openingCashOverride: null,
    cashAdded: 0,
    cashDeposited: 0,
    actualCashCount: null,
  };
}

function makeOrder(id: string, date: string, amount: number): UdhariOrder {
  return {
    id,
    date,
    customer: "Khedekar",
    productName: "Puranpoli",
    quantity: 1,
    unit: "pkt",
    unitRate: amount,
    amount,
    createdAt: `${date}T10:00:00.000Z`,
  };
}

type CumDay = Parameters<typeof buildCumulativeSeries>[0][number];

function makeCumDay(
  date: string,
  dayNet: number,
  cashDayNet = dayNet,
  upiNet = 0
): CumDay {
  return { date, dayNet, cashDayNet, upiNet };
}

test("A: no-Udhari period — earned cumulative coincides with cash cumulative", () => {
  const days = [
    makeCumDay("2026-12-01", 1000),
    makeCumDay("2026-12-02", -400),
    makeCumDay("2026-12-03", 2500),
  ];
  const series = buildCumulativeSeries(days, {}, [], "all");
  assert.deepEqual(
    series.map((p) => p.earnedCumulative),
    series.map((p) => p.cashCumulative)
  );
  assert.deepEqual(
    series.map((p) => p.cashCumulative),
    [1000, 600, 3100]
  );
});

test("B: partial settlement — bridge identity holds exactly", () => {
  const bridge = buildProfitBridge({
    netProfit: 30323,
    udhariBilledThisMonth: 49770,
    linkedUdhariCollectedThisMonth: 20000,
    earnedProfit: 60093,
  });
  assert.equal(
    bridge.cashProfit + bridge.billed - bridge.paidLinked,
    bridge.earnedProfit
  );
  assert.equal(bridge.hasUdhariActivity, true);
});

test("B: donut denominator is earnedIncome, not totalIncome", () => {
  // Cash income ₹80,000 includes a ₹20,000 linked Udhari collection;
  // earned income = 80,000 + 30,000 UPI − 20,000 linked + 49,770 billed.
  const statement = {
    startDate: "2026-12-01",
    endDate: "2026-12-31",
    cashIncome: 80000,
    upiIncome: 30000,
    earnedIncome: 139770,
    udhariBilledThisMonth: 49770,
  } satisfies Pick<
    MonthlyStatement,
    "startDate" | "endDate" | "cashIncome" | "upiIncome" | "earnedIncome" | "udhariBilledThisMonth"
  >;
  const daysByDate = {
    "2026-12-05": makeRecord([
      makeEntry("e1", 60000),
      makeEntry("e2", 20000, { udhariPaymentId: "pay-1" }),
    ]),
    "2026-12-06": makeRecord([makeEntry("e3", 30000, { mode: "upi" })]),
    // Linked collection outside the period must not enter the split.
    "2026-11-20": makeRecord([
      makeEntry("e4", 9999, { udhariPaymentId: "pay-old" }),
    ]),
  };
  const split = buildEarnedIncomeSplit(statement, daysByDate);
  assert.equal(split.cash, 60000);
  assert.equal(split.upi, 30000);
  assert.equal(split.udhari, 49770);
  assert.equal(split.cash + split.upi + split.udhari, split.total);
  const shares = buildDonutShares(split);
  const totalPercent =
    shares.cashPercent + shares.upiPercent + shares.udhariPercent;
  assert.ok(Math.abs(totalPercent - 100) < 1e-9, `shares sum to ${totalPercent}`);
});

test("B: earned split reverses each channel by its own mode's linked collections", () => {
  // Cash income ₹50,000 incl. ₹12,000 cash-linked; UPI income ₹40,000 incl.
  // ₹8,000 UPI-linked. Earned income = 90,000 − 20,000 linked + 30,000 billed.
  const statement = {
    startDate: "2026-12-01",
    endDate: "2026-12-31",
    cashIncome: 50000,
    upiIncome: 40000,
    earnedIncome: 100000,
    udhariBilledThisMonth: 30000,
  } satisfies Pick<
    MonthlyStatement,
    "startDate" | "endDate" | "cashIncome" | "upiIncome" | "earnedIncome" | "udhariBilledThisMonth"
  >;
  const daysByDate = {
    "2026-12-03": makeRecord([
      makeEntry("e1", 38000),
      makeEntry("e2", 12000, { udhariPaymentId: "pay-cash" }),
    ]),
    "2026-12-04": makeRecord([
      makeEntry("e3", 32000, { mode: "upi" }),
      makeEntry("e4", 8000, { mode: "upi", udhariPaymentId: "pay-upi" }),
    ]),
  };
  const split = buildEarnedIncomeSplit(statement, daysByDate);
  assert.equal(split.cash, 38000, "cash reduced only by cash-mode linked");
  assert.equal(split.upi, 32000, "upi reduced only by upi-mode linked");
  assert.equal(split.udhari, 30000);
  assert.equal(
    split.cash + split.upi + split.udhari,
    split.total,
    "segments reconstruct earnedIncome by construction"
  );
});

test("B/C: cumulative earned net reverses linked collections and adds billed per day", () => {
  const days = [
    makeCumDay("2026-12-01", 10000, 10000, 0),
    makeCumDay("2026-12-02", 20000, 12000, 8000),
    makeCumDay("2026-12-03", 5000, 5000, 0),
  ];
  const daysByDate = {
    // ₹20,000 collected toward Udhari on day 2 — already inside dayNet.
    "2026-12-02": makeRecord([
      makeEntry("e1", 20000, { udhariPaymentId: "pay-1" }),
    ]),
    // An expense carrying a payment id must never count as a collection.
    "2026-12-03": makeRecord([
      makeEntry("e2", 7000, { type: "expense", udhariPaymentId: "pay-x" }),
    ]),
  };
  const orders = [
    makeOrder("o1", "2026-12-01", 30000),
    makeOrder("o2", "2026-12-01", 19770),
  ];

  const all = buildCumulativeSeries(days, daysByDate, orders, "all");
  // Day 1 earned: 10,000 − 0 + 49,770 billed = 59,770.
  assert.equal(all[0]?.dayEarnedNet, 59770);
  assert.equal(all[0]?.billed, 49770);
  // Day 2 earned: 20,000 − 20,000 linked + 0 billed = 0.
  assert.equal(all[1]?.dayEarnedNet, 0);
  assert.equal(all[1]?.linkedCollected, 20000);
  // Cash cumulative counts the collection; earned does not double-count it.
  assert.equal(all[2]?.cashCumulative, 35000);
  assert.equal(all[2]?.earnedCumulative, 64770);

  const cashScope: ChannelScope = "cash";
  const cashOnly = buildCumulativeSeries(days, daysByDate, orders, cashScope);
  assert.equal(cashOnly[1]?.earnedCumulative, null);
  assert.equal(cashOnly[1]?.dayEarnedNet, null);
  assert.equal(cashOnly[1]?.cashCumulative, 22000);
});

test("1: carried closing matches the prior period statement's closingCash", () => {
  const dec1 = makeRecord([
    makeEntry("e1", 6000),
    makeEntry("e2", 2000, { type: "expense" }),
  ]);
  dec1.openingCashOverride = 1000;
  dec1.cashAdded = 500;
  const dec2 = makeRecord([
    makeEntry("e3", 4000),
    makeEntry("e4", 1000, { type: "expense", mode: "upi" }),
  ]);
  dec2.cashDeposited = 1500;
  dec2.actualCashCount = 4321; // count overrides book closing
  const daysByDate = { "2026-12-01": dec1, "2026-12-02": dec2 };
  const store: import("@/types/ledger").LedgerStore = {
    version: 1,
    cashBoxMode: "continuous",
    days: daysByDate,
    knownIncomeParties: [],
    knownExpenseLabels: [],
    products: [],
    udhariOrders: [],
    udhariPayments: [],
    knownUdhariCustomers: [],
  };
  const decStatement = computeMonthlyStatement("2026-12", store, "2026-12-13");
  assert.equal(decStatement.closingCash, 4321);
  assert.equal(
    getCarriedClosingCash(daysByDate, "2027-01-01", "continuous"),
    decStatement.closingCash
  );
  // No recorded day before the period -> null (caller falls back to ₹0).
  assert.equal(getCarriedClosingCash(daysByDate, "2026-12-01", "continuous"), null);
  // Daily-zero re-zeros every day.
  assert.equal(getCarriedClosingCash(daysByDate, "2027-01-01", "daily-zero"), 0);
});

test("5: true 1-decimal shares (may sum to 100.1 — footnoted in UI)", () => {
  // Dec-like split: 78286 / 49770 / 7722 of 135778 rounds to
  // 57.7 / 36.7 / 5.7 — displayed verbatim, summing to 100.1 by rounding.
  const donut = buildDonutShares({
    cash: 78286,
    upi: 7722,
    udhari: 49770,
    total: 135778,
  });
  assert.equal(Math.round(donut.cashPercent * 10) / 10, 57.7);
  assert.equal(Math.round(donut.udhariPercent * 10) / 10, 36.7);
  assert.equal(Math.round(donut.upiPercent * 10) / 10, 5.7);
  const rows = scopedBreakdown(
    [
      { name: "A", total: 3, cashTotal: 3, upiTotal: 0, count: 1, sharePercent: 0 },
      { name: "B", total: 3, cashTotal: 0, upiTotal: 3, count: 1, sharePercent: 0 },
      { name: "C", total: 1, cashTotal: 1, upiTotal: 0, count: 1, sharePercent: 0 },
    ],
    "all",
    7
  );
  // 42.9 + 42.9 + 14.3 = 100.1 by true rounding — documented, footnoted in UI.
  assert.equal(
    Math.round(rows.reduce((sum, r) => sum + r.sharePercent, 0) * 10) / 10,
    100.1
  );
});

test("D: zero and negative guards — shares, donut, dual-tone and negative cumulative", () => {
  assert.equal(safeSharePercent(100, 0), 0);
  assert.equal(safeSharePercent(100, -50), 0);
  assert.equal(safeSharePercent(-100, 1000), 0);

  const shares = buildDonutShares({ cash: 0, upi: 0, udhari: 0, total: 0 });
  assert.deepEqual(shares, { cashPercent: 0, upiPercent: 0, udhariPercent: 0 });

  const dual = buildDualToneShares({ cashTotal: 0, upiTotal: 0 });
  assert.deepEqual(dual, { cashPercent: 0, upiPercent: 0 });

  const series = buildCumulativeSeries(
    [makeCumDay("2026-12-01", -5000), makeCumDay("2026-12-02", -3000)],
    {},
    [],
    "all"
  );
  assert.deepEqual(
    series.map((p) => p.cashCumulative),
    [-5000, -8000]
  );
});
