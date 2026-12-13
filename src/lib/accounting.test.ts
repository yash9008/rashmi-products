import assert from "node:assert/strict";
import test from "node:test";
import {
  computeMonthlyStatement,
  computePeriodStatement,
} from "@/lib/accounting";
import {
  type DayRecord,
  type LedgerEntry,
  type LedgerStore,
  type UdhariOrder,
  type UdhariPayment,
} from "@/types/ledger";

const TODAY = "2027-04-15";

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

function makeDay(date: string, entries: LedgerEntry[] = []): DayRecord {
  return {
    date,
    entries,
    openingCashOverride: null,
    cashAdded: 0,
    cashDeposited: 0,
    actualCashCount: null,
  };
}

function makeOrder(
  id: string,
  date: string,
  amount: number,
  customer = "Khedekar"
): UdhariOrder {
  return {
    id,
    date,
    customer,
    productName: `Item ${id}`,
    quantity: 1,
    unit: "pkt",
    unitRate: amount,
    amount,
    createdAt: `${date}T10:00:00.000Z`,
  };
}

function makePayment(
  id: string,
  date: string,
  amount: number,
  entryId: string,
  customer = "Khedekar"
): UdhariPayment {
  return {
    id,
    date,
    customer,
    amount,
    mode: "cash",
    ledgerEntryId: entryId,
    createdAt: `${date}T10:00:00.000Z`,
  };
}

function makeStore(
  days: DayRecord[] = [],
  orders: UdhariOrder[] = [],
  payments: UdhariPayment[] = []
): LedgerStore {
  return {
    version: 1,
    cashBoxMode: "continuous",
    days: Object.fromEntries(days.map((day) => [day.date, day])),
    knownIncomeParties: [],
    knownExpenseLabels: [],
    products: [],
    udhariOrders: orders,
    udhariPayments: payments,
    knownUdhariCustomers: [],
  };
}

function round2(value: number) {
  return Math.round(value * 100) / 100;
}

// E1 — an order billed in December but paid in March is earned in December and
// the March collection must not leak back into December's figures.
test("E1: cross-month Udhari counts once, in the billed month", () => {
  const december = [
    makeDay("2026-12-05", [makeEntry("inc-dec", "income", 8000)]),
    makeDay("2026-12-06", [makeEntry("exp-dec", "expense", 10000)]),
  ];
  const order = makeOrder("ord-1", "2026-12-15", 5000);

  const beforeMarch = computeMonthlyStatement(
    "2026-12",
    makeStore(december, [order]),
    TODAY
  );
  assert.equal(beforeMarch.netProfit, -2000);
  assert.equal(beforeMarch.earnedProfit, 3000);

  // The payment arrives in March with its linked income entry in March.
  const march = [
    makeDay("2027-03-01", [
      makeEntry("inc-mar", "income", 12000),
      makeEntry("exp-mar", "expense", 10000),
    ]),
    makeDay("2027-03-10", [
      makeEntry("inc-mar-link", "income", 5000, {
        party: "Khedekar",
        mode: "upi",
        udhariPaymentId: "upay-1",
      }),
    ]),
  ];
  const payment = {
    ...makePayment("upay-1", "2027-03-10", 5000, "inc-mar-link"),
    mode: "upi" as const,
  };
  const store = makeStore([...december, ...march], [order], [payment]);

  const decemberAfter = computeMonthlyStatement("2026-12", store, TODAY);
  assert.equal(decemberAfter.netProfit, -2000);
  assert.equal(decemberAfter.earnedProfit, 3000);
  assert.equal(decemberAfter.linkedUdhariCollectedThisMonth, 0);

  const marchAfter = computeMonthlyStatement("2027-03", store, TODAY);
  assert.equal(marchAfter.netProfit, 7000);
  assert.equal(marchAfter.earnedProfit, 2000);
  assert.equal(marchAfter.linkedUdhariCollectedThisMonth, 5000);
});

// E2 — a partial payment in the billed month still earns the full billed amount.
test("E2: same-month partial payment earns the full billed amount once", () => {
  const store = makeStore(
    [
      makeDay("2026-12-10"),
      makeDay("2026-12-12", [
        makeEntry("inc-dec-link", "income", 400, {
          party: "Khedekar",
          udhariPaymentId: "upay-1",
        }),
      ]),
    ],
    [makeOrder("ord-1", "2026-12-10", 1000)],
    [makePayment("upay-1", "2026-12-12", 400, "inc-dec-link")]
  );

  const statement = computeMonthlyStatement("2026-12", store, TODAY);
  assert.equal(statement.netProfit, 400);
  assert.equal(statement.earnedProfit, 1000);
  assert.equal(statement.earnedIncome, 1000);
});

// E3 — an advance collected before the order is not earned until it is billed.
test("E3: advance collected first is earned only when billed", () => {
  const store = makeStore(
    [
      makeDay("2026-12-20", [
        makeEntry("inc-adv", "income", 3000, {
          party: "Khedekar",
          udhariPaymentId: "upay-1",
        }),
      ]),
    ],
    [makeOrder("ord-1", "2027-01-08", 2000)],
    [makePayment("upay-1", "2026-12-20", 3000, "inc-adv")]
  );

  const december = computeMonthlyStatement("2026-12", store, TODAY);
  assert.equal(december.netProfit, 3000);
  assert.equal(december.earnedProfit, 0);
  assert.equal(december.earnedProfitMarginPercent, null);

  const january = computeMonthlyStatement("2027-01", store, TODAY);
  assert.equal(january.netProfit, 0);
  assert.equal(january.earnedProfit, 2000);
});

// E4 — a payment with no linked income entry was never counted in netProfit,
// so it must not be subtracted from earned profit either.
test("E4: orphan payment does not reduce earned profit", () => {
  const store = makeStore(
    [makeDay("2026-12-10")],
    [makeOrder("ord-1", "2026-12-10", 1000)],
    [makePayment("upay-orphan", "2026-12-12", 500, "entry-that-does-not-exist")]
  );

  const statement = computeMonthlyStatement("2026-12", store, TODAY);
  assert.equal(statement.netProfit, 0);
  assert.equal(statement.earnedProfit, 1000);
  assert.equal(
    statement.earnedProfit,
    round2(statement.netProfit + statement.udhariBilledThisMonth)
  );
});

// E5 — paise stay exact through the earned derivation.
test("E5: paise amounts round to 2dp with no drift", () => {
  const store = makeStore(
    [
      makeDay("2026-12-01", [makeEntry("exp-1", "expense", 10.01)]),
      makeDay("2026-12-10", [
        makeEntry("inc-link", "income", 50, {
          party: "Khedekar",
          udhariPaymentId: "upay-1",
        }),
      ]),
    ],
    [
      makeOrder("ord-1", "2026-12-02", 33.33),
      makeOrder("ord-2", "2026-12-03", 33.33),
      makeOrder("ord-3", "2026-12-04", 33.33),
    ],
    [makePayment("upay-1", "2026-12-10", 50, "inc-link")]
  );

  const statement = computeMonthlyStatement("2026-12", store, TODAY);
  assert.equal(statement.udhariBilledThisMonth, 99.99);
  assert.equal(statement.totalIncome, 50);
  assert.equal(statement.operatingExpenses, 10.01);
  assert.equal(statement.netProfit, 39.99);
  assert.equal(statement.earnedIncome, 99.99);
  assert.equal(statement.earnedProfit, 89.98);
  assert.equal(
    statement.earnedProfit,
    round2(statement.earnedIncome - statement.operatingExpenses)
  );
});

// E6 — without Udhari the two bases collapse to the same numbers.
test("E6: no Udhari makes earned equal cash-basis profit", () => {
  const store = makeStore(
    [
      makeDay("2026-12-05", [makeEntry("inc-1", "income", 5000)]),
      makeDay("2026-12-06", [makeEntry("exp-1", "expense", 2000)]),
    ],
    [],
    []
  );

  const statement = computeMonthlyStatement("2026-12", store, TODAY);
  assert.equal(statement.netProfit, 3000);
  assert.equal(statement.earnedProfit, statement.netProfit);
  assert.equal(statement.earnedIncome, statement.totalIncome);
  assert.equal(
    statement.earnedProfitMarginPercent,
    statement.profitMarginPercent
  );
});

// E7 — a custom range spanning bill and collection counts each exactly once.
test("E7: custom range counts billed and linked collection once", () => {
  const store = makeStore(
    [
      makeDay("2026-12-05", [makeEntry("inc-dec", "income", 8000)]),
      makeDay("2026-12-06", [makeEntry("exp-dec", "expense", 10000)]),
      makeDay("2027-03-01", [
        makeEntry("inc-mar", "income", 12000),
        makeEntry("exp-mar", "expense", 10000),
      ]),
      makeDay("2027-03-10", [
        makeEntry("inc-mar-link", "income", 5000, {
          party: "Khedekar",
          udhariPaymentId: "upay-1",
        }),
      ]),
    ],
    [makeOrder("ord-1", "2026-12-15", 5000)],
    [makePayment("upay-1", "2027-03-10", 5000, "inc-mar-link")]
  );

  const statement = computePeriodStatement(
    "2026-12-01",
    "2027-03-31",
    store,
    TODAY
  );
  assert.equal(statement.totalIncome, 25000);
  assert.equal(statement.operatingExpenses, 20000);
  assert.equal(statement.netProfit, 5000);
  assert.equal(statement.udhariBilledThisMonth, 5000);
  assert.equal(statement.earnedIncome, 25000);
  assert.equal(statement.earnedProfit, 5000);
});

// E8 — a payment whose linked entry lands in the next period must not be
// subtracted in either period's wrong place: Dec reverses nothing, Jan
// reverses exactly the entry it holds.
test("E8: cross-period link reverses only in the entry's period", () => {
  const store = makeStore(
    [
      makeDay("2026-12-05", [makeEntry("inc-dec", "income", 8000)]),
      makeDay("2026-12-06", [makeEntry("exp-dec", "expense", 10000)]),
      makeDay("2027-01-02", [
        makeEntry("inc-jan-link", "income", 5000, {
          party: "Khedekar",
          udhariPaymentId: "upay-1",
        }),
      ]),
    ],
    [makeOrder("ord-1", "2026-12-15", 5000)],
    [makePayment("upay-1", "2026-12-31", 5000, "inc-jan-link")]
  );

  const december = computeMonthlyStatement("2026-12", store, TODAY);
  assert.equal(december.udhariCollectedThisMonth, 5000);
  assert.equal(december.linkedUdhariCollectedThisMonth, 0);
  assert.equal(december.netProfit, -2000);
  assert.equal(december.earnedProfit, 3000);

  const january = computeMonthlyStatement("2027-01", store, TODAY);
  assert.equal(january.linkedUdhariCollectedThisMonth, 5000);
  assert.equal(january.netProfit, 5000);
  assert.equal(
    january.earnedProfit,
    round2(january.netProfit - january.linkedUdhariCollectedThisMonth)
  );
  assert.equal(january.earnedProfit, 0);
});

// E9 — earned MoM fields track the previous period's accrued profit, for both
// closed and same-period-MTD comparisons.
test("E9: earned MoM compares against the previous period's earned profit", () => {
  const store = makeStore(
    [
      makeDay("2026-11-05", [makeEntry("inc-nov", "income", 10000)]),
      makeDay("2026-11-06", [makeEntry("exp-nov", "expense", 4000)]),
      makeDay("2026-12-05", [makeEntry("inc-dec", "income", 8000)]),
      makeDay("2026-12-06", [makeEntry("exp-dec", "expense", 10000)]),
      makeDay("2026-12-20", [
        makeEntry("inc-dec-link", "income", 2000, {
          party: "Khedekar",
          udhariPaymentId: "upay-1",
        }),
      ]),
    ],
    [
      makeOrder("ord-nov", "2026-11-10", 5000),
      makeOrder("ord-dec", "2026-12-15", 5000),
    ],
    [makePayment("upay-1", "2026-12-20", 2000, "inc-dec-link")]
  );

  // Closed December: previous = full November.
  const closed = computeMonthlyStatement("2026-12", store, TODAY);
  assert.equal(closed.status, "closed");
  assert.equal(closed.netProfit, 0);
  assert.equal(closed.earnedProfit, 3000);
  assert.ok(closed.momComparison);
  assert.equal(closed.momComparison.isSamePeriodMTD, false);
  assert.equal(closed.momComparison.prevEarnedNet, 11000);
  assert.equal(closed.momComparison.earnedDeltaAmount, -8000);
  assert.equal(closed.momComparison.earnedDeltaPercent, -72.7);

  // Same month, MTD on Dec 20: previous = Nov 1–20, same earnings.
  const mtd = computeMonthlyStatement("2026-12", store, "2026-12-20");
  assert.equal(mtd.status, "mtd");
  assert.ok(mtd.momComparison);
  assert.equal(mtd.momComparison.isSamePeriodMTD, true);
  assert.equal(mtd.momComparison.prevEarnedNet, 11000);
  assert.equal(mtd.momComparison.earnedDeltaAmount, -8000);
  assert.equal(mtd.momComparison.earnedDeltaPercent, -72.7);
});
