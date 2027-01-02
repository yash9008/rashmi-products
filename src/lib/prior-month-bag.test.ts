import assert from "node:assert/strict";
import test from "node:test";
import { computeDaySummary } from "@/lib/accounting";
import { computePriorMonthBagState } from "@/lib/prior-month-bag";
import {
  type DayRecord,
  type LedgerEntry,
  type LedgerStore,
} from "@/types/ledger";

function makeEntry(
  id: string,
  type: LedgerEntry["type"],
  amount: number,
  extra: Partial<LedgerEntry> = {}
): LedgerEntry {
  return {
    id,
    type,
    party: type === "income" ? "Walk-in Cash" : "Stock",
    amount,
    mode: "cash",
    createdAt: "2026-12-01T10:00:00.000Z",
    ...extra,
  };
}

function makeDay(
  date: string,
  entries: LedgerEntry[] = [],
  extra: Partial<DayRecord> = {}
): DayRecord {
  return {
    date,
    entries,
    openingCashOverride: null,
    cashAdded: 0,
    cashDeposited: 0,
    actualCashCount: null,
    ...extra,
  };
}

function makeStore(
  days: DayRecord[],
  cashBoxMode: LedgerStore["cashBoxMode"] = "continuous"
): LedgerStore {
  return {
    version: 1,
    cashBoxMode,
    days: Object.fromEntries(days.map((day) => [day.date, day])),
    knownIncomeParties: [],
    knownExpenseLabels: [],
    products: [],
    udhariOrders: [],
    udhariPayments: [],
    knownUdhariCustomers: [],
  };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

test("prior-month bag: continuous Dec 31 closing ₹1,87,040 + Jan 1 +₹5,429 cash income", () => {
  const store = makeStore([
    makeDay("2026-12-31", [makeEntry("inc-dec", "income", 187040)]),
    makeDay("2027-01-01", [makeEntry("inc-jan", "income", 5429)]),
  ]);

  const state = computePriorMonthBagState(store, "2027-01-02");
  assert.deepEqual(state, {
    prevYearMonth: "2026-12",
    prevMonthShort: "Dec",
    settleDate: "2026-12-31",
    settleDateLabel: "31 Dec",
    priorBagAmount: 187040,
    thisMonthShort: "Jan",
    thisMonthPureCash: 5429,
    isSeparatePouch: false,
  });

  const current = computeDaySummary("2027-01-02", store);
  assert.ok(state);
  assert.equal(
    round2(state.priorBagAmount + state.thisMonthPureCash),
    current.effectiveClosingCash
  );
});

test("prior-month bag: monthly-reset keeps Dec pouch separate and hero is pure Jan cash", () => {
  const store = makeStore(
    [
      makeDay("2026-12-31", [makeEntry("inc-dec", "income", 187040)]),
      makeDay("2027-01-01", [makeEntry("inc-jan", "income", 5429)]),
    ],
    "monthly-reset"
  );

  const current = computeDaySummary("2027-01-02", store);
  assert.equal(current.openingCash, 5429);
  assert.equal(current.effectiveClosingCash, 5429);

  assert.deepEqual(computePriorMonthBagState(store, "2027-01-02"), {
    prevYearMonth: "2026-12",
    prevMonthShort: "Dec",
    settleDate: "2026-12-31",
    settleDateLabel: "31 Dec",
    priorBagAmount: 187040,
    thisMonthShort: "Jan",
    thisMonthPureCash: 5429,
    isSeparatePouch: true,
  });
});

test("prior-month bag: monthly-reset settling Dec 31 to ₹0 auto-hides the pill", () => {
  const store = makeStore(
    [
      makeDay(
        "2026-12-31",
        [
          makeEntry("inc-dec", "income", 20000),
          makeEntry("exp-rent", "expense", 5000),
        ],
        { cashDeposited: 15000 }
      ),
      makeDay("2027-01-01", [makeEntry("inc-jan", "income", 1500)]),
    ],
    "monthly-reset"
  );

  assert.equal(computeDaySummary("2026-12-31", store).effectiveClosingCash, 0);
  assert.equal(computePriorMonthBagState(store, "2027-01-02"), null);
});

test("prior-month bag: continuous settling Dec 31 to ₹0 auto-hides the pill", () => {
  const store = makeStore([
    makeDay("2026-12-31", [
      makeEntry("inc-dec", "income", 20000),
      makeEntry("exp-dec", "expense", 5000),
    ], { cashDeposited: 15000 }),
    makeDay("2027-01-01", [makeEntry("inc-jan", "income", 1500)]),
  ]);

  assert.equal(computeDaySummary("2026-12-31", store).effectiveClosingCash, 0);
  assert.equal(computePriorMonthBagState(store, "2027-01-02"), null);
});

test("prior-month bag: no prior data returns null in both modes", () => {
  for (const mode of ["continuous", "monthly-reset"] as const) {
    const store = makeStore(
      [
        makeDay("2027-01-01", [makeEntry("inc-jan", "income", 1500)]),
        // Empty shell day with no meaningful fields is ignored.
        makeDay("2026-12-31"),
      ],
      mode
    );

    assert.equal(computePriorMonthBagState(store, "2027-01-02"), null);
    assert.equal(computePriorMonthBagState(makeStore([], mode), "2027-01-02"), null);
  }
});

test("prior-month bag: negative prior closing cash returns null in both modes", () => {
  for (const mode of ["continuous", "monthly-reset"] as const) {
    const store = makeStore(
      [
        makeDay("2026-12-31", [
          makeEntry("inc-dec", "income", 100),
          makeEntry("exp-dec", "expense", 500),
        ]),
        makeDay("2027-01-01", [makeEntry("inc-jan", "income", 800)]),
      ],
      mode
    );

    assert.equal(computePriorMonthBagState(store, "2027-01-02"), null);
  }
});

test("prior-month bag: daily-zero mode returns null", () => {
  const days = [
    makeDay("2026-12-31", [makeEntry("inc-dec", "income", 25000)]),
    makeDay("2027-01-01", [makeEntry("inc-jan", "income", 1200)]),
  ];

  assert.equal(
    computePriorMonthBagState(makeStore(days, "daily-zero"), "2027-01-02"),
    null
  );
});

test("prior-month bag: conservation holds with fractional paise and negative this-month cash (continuous)", () => {
  const store = makeStore([
    makeDay("2026-12-31", [makeEntry("inc-dec", "income", 1234.55)]),
    makeDay("2027-01-01", [makeEntry("inc-jan", "income", 0.15)]),
    makeDay("2027-01-02", [makeEntry("exp-jan", "expense", 200.1)]),
  ]);

  const state = computePriorMonthBagState(store, "2027-01-02");
  assert.ok(state);
  assert.equal(state.priorBagAmount, 1234.55);
  assert.equal(state.thisMonthPureCash, -199.95);
  assert.equal(state.isSeparatePouch, false);

  const current = computeDaySummary("2027-01-02", store);
  assert.equal(current.effectiveClosingCash, 1034.6);
  assert.equal(
    round2(state.priorBagAmount + state.thisMonthPureCash),
    current.effectiveClosingCash
  );
});

test("prior-month bag: monthly-reset negative this-month cash does not borrow from prior pouch", () => {
  const store = makeStore(
    [
      makeDay("2026-12-31", [makeEntry("inc-dec", "income", 1234.55)]),
      makeDay("2027-01-01", [makeEntry("inc-jan", "income", 0.15)]),
      makeDay("2027-01-02", [makeEntry("exp-jan", "expense", 200.1)]),
    ],
    "monthly-reset"
  );

  const state = computePriorMonthBagState(store, "2027-01-02");
  assert.ok(state);
  assert.equal(state.isSeparatePouch, true);
  assert.equal(state.priorBagAmount, 1234.55);
  assert.equal(state.thisMonthPureCash, -199.95);

  const current = computeDaySummary("2027-01-02", store);
  assert.equal(current.effectiveClosingCash, -199.95);
});
