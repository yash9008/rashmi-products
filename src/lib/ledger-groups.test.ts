import assert from "node:assert/strict";
import test from "node:test";
import { computeDaySummary } from "@/lib/accounting";
import {
  groupLedgerEntries,
  normalizeLedgerParty,
  normalizeLedgerPartyAndMode,
} from "@/lib/ledger-groups";
import type { DayRecord, LedgerEntry, LedgerStore } from "@/types/ledger";

function makeEntry(
  id: string,
  amount: number,
  mode: LedgerEntry["mode"],
  extra: Partial<LedgerEntry> = {}
): LedgerEntry {
  return {
    id,
    type: "income",
    party: "",
    amount,
    mode,
    createdAt: "2026-12-14T10:00:00.000Z",
    ...extra,
  };
}

function makeDay(
  date: string,
  overrides: Partial<DayRecord> & { entries?: LedgerEntry[] } = {}
): DayRecord {
  return {
    date,
    entries: [],
    openingCashOverride: null,
    cashAdded: 0,
    cashDeposited: 0,
    actualCashCount: null,
    ...overrides,
  };
}

function makeStore(days: DayRecord[]): LedgerStore {
  return {
    version: 1,
    cashBoxMode: "continuous",
    days: Object.fromEntries(days.map((day) => [day.date, day])),
    knownIncomeParties: [],
    knownExpenseLabels: [],
    products: [],
    udhariOrders: [],
    udhariPayments: [],
    knownUdhariCustomers: [],
  };
}

/* ------------------- Cash vs UPI party rollups (grouping) ------------------ */

test("same party with Cash and UPI entries never collapses into one row", () => {
  const entries = [
    makeEntry("a", 500, "cash", { party: "Suruchi Sweets" }),
    makeEntry("b", 375, "cash", { party: "Suruchi Sweets" }),
    makeEntry("c", 200, "upi", { party: "Suruchi Sweets" }),
  ];

  const groups = groupLedgerEntries(entries, normalizeLedgerPartyAndMode);

  assert.equal(groups.length, 2);

  const cashGroup = groups[0];
  assert.equal(cashGroup.isGrouped, true);
  assert.equal(cashGroup.entries.length, 2);
  assert.equal(cashGroup.totalAmount, 875);
  assert.ok(cashGroup.entries.every((entry) => entry.mode === "cash"));

  const upiGroup = groups[1];
  assert.equal(upiGroup.isGrouped, false);
  assert.equal(upiGroup.entries.length, 1);
  assert.equal(upiGroup.totalAmount, 200);
  assert.ok(upiGroup.entries.every((entry) => entry.mode === "upi"));

  // No group ever carries the ambiguous ₹1,075 total.
  assert.ok(!groups.some((group) => group.totalAmount === 1075));
});

test("party-only grouping still merges the channels (unchanged helper)", () => {
  const entries = [
    makeEntry("a", 500, "cash", { party: "Suruchi Sweets" }),
    makeEntry("b", 375, "cash", { party: "Suruchi Sweets" }),
    makeEntry("c", 200, "upi", { party: "Suruchi Sweets" }),
  ];

  const legacy = groupLedgerEntries(entries, normalizeLedgerParty);

  assert.equal(legacy.length, 1);
  assert.equal(legacy[0].totalAmount, 1075);
  assert.equal(legacy[0].entries.length, 3);
});

test("unnamed entries across both modes stay standalone", () => {
  const entries = [
    makeEntry("wn-1", 100, "cash", { party: "" }),
    makeEntry("wn-2", 250, "cash", { party: "   " }),
    makeEntry("wn-3", 900, "upi", { party: "" }),
  ];

  const groups = groupLedgerEntries(entries, normalizeLedgerPartyAndMode);

  assert.equal(groups.length, 3);
  assert.deepEqual(
    groups.map((group) => group.key),
    ["wn-1", "wn-2", "wn-3"]
  );
  assert.ok(groups.every((group) => !group.isGrouped));
  assert.deepEqual(
    groups.map((group) => group.totalAmount),
    [100, 250, 900]
  );
});

test("normalizeLedgerPartyAndMode keys by lowercased party and mode", () => {
  assert.equal(
    normalizeLedgerPartyAndMode(
      makeEntry("a", 1, "cash", { party: "  Suruchi Sweets " })
    ),
    "suruchi sweets::cash"
  );
  assert.equal(
    normalizeLedgerPartyAndMode(makeEntry("b", 1, "upi", { party: "SURUCHI SWEETS" })),
    "suruchi sweets::upi"
  );
  assert.equal(
    normalizeLedgerPartyAndMode(makeEntry("c", 1, "upi", { party: "  " })),
    ""
  );
});

/* ------------------- DaySummary KPI math (pure accounting) ---------------- */

test("mixed cash + UPI day separates the pouch from the business net", () => {
  // 14 Dec: Opening 59032, Cash In 1675, Cash Out 400, UPI Out 2060.
  const store = makeStore([
    makeDay("2026-12-14", {
      openingCashOverride: 59032,
      entries: [
        makeEntry("in-1", 1675, "cash", { type: "income", party: "Shops" }),
        makeEntry("out-1", 400, "cash", { type: "expense", party: "Tempo" }),
        makeEntry("out-2", 2060, "upi", { type: "expense", party: "Supplier" }),
      ],
    }),
  ]);

  const summary = computeDaySummary("2026-12-14", store);

  assert.equal(summary.closingCash, 60307);
  assert.equal(summary.cashDayNet, 1275);
  assert.equal(summary.totalIncome, 1675);
  assert.equal(summary.upiIncome, 0);
  assert.equal(summary.cashExpenses, 400);
  assert.equal(summary.upiExpenses, 2060);
  assert.equal(summary.totalExpenses, 2460);
  assert.equal(summary.dayNet, -785);
  assert.equal(summary.upiNet, -2060);
});

test("a UPI-only day leaves the cash box untouched", () => {
  const store = makeStore([
    makeDay("2026-12-15", {
      openingCashOverride: 1000,
      entries: [
        makeEntry("in-1", 500, "upi", { type: "income", party: "GPay" }),
        makeEntry("out-1", 200, "upi", { type: "expense", party: "Online" }),
      ],
    }),
  ]);

  const summary = computeDaySummary("2026-12-15", store);

  assert.equal(summary.cashIncome, 0);
  assert.equal(summary.cashExpenses, 0);
  assert.equal(summary.cashDayNet, 0);
  assert.equal(summary.closingCash, summary.openingCash);
  assert.equal(summary.closingCash, 1000);
  assert.equal(summary.dayNet, 300);
  assert.equal(summary.upiNet, 300);
});

test("float and deposit move the pouch without touching the day net", () => {
  const store = makeStore([
    makeDay("2026-12-16", {
      openingCashOverride: 1000,
      cashAdded: 200,
      cashDeposited: 300,
      entries: [
        makeEntry("in-1", 500, "cash", { type: "income", party: "Shop" }),
        makeEntry("out-1", 100, "cash", { type: "expense", party: "Tea" }),
        makeEntry("out-2", 400, "upi", { type: "expense", party: "Online" }),
      ],
    }),
  ]);

  const summary = computeDaySummary("2026-12-16", store);

  assert.equal(summary.cashDayNet, 400);
  assert.equal(summary.closingCash, 1300);
  assert.equal(summary.totalIncome, 500);
  assert.equal(summary.totalExpenses, 500);
  assert.equal(summary.dayNet, 0);
});
