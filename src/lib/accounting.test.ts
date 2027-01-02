import assert from "node:assert/strict";
import test from "node:test";
import {
  computeDaySummary,
  computeMonthlyStatement,
  computePeriodStatement,
  listAvailableMonths,
} from "@/lib/accounting";
import { buildCashBoxWalkParts } from "@/components/statements/helpers";
import { normalizeAccrualMonth, normalizeStore } from "@/lib/storage";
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

/* ---------------- Delivery Person Settlement Model ------------------------ */

test("Settlement 1: ₹900 bill + ₹100 own change (Cash & UPI) settled From pouch conserves cash, UPI and P&L", () => {
  const suruchi = makeEntry("suruchi-1", "income", 900, {
    party: "Suruchi Sweets",
    handledBy: "yash",
    changeGiven: 100,
    changeGivenMode: "cash",
    changeReimburseMode: "pouch",
  });
  const day: DayRecord = {
    ...makeDay("2026-12-01", [suruchi]),
    openingCashOverride: 1000,
  };
  const store = makeStore([day]);

  const summary = computeDaySummary("2026-12-01", store);
  assert.equal(summary.totalIncome, 900, "bill revenue is ₹900, not ₹1,000");
  assert.equal(summary.cashIncome, 900);
  assert.equal(summary.upiChangeReimbursed, 0);
  assert.equal(summary.cashDayNet, 900);
  assert.equal(summary.upiNet, 0);
  assert.equal(summary.dayNet, 900);
  assert.equal(summary.closingCash, 1900);
  assert.equal(round2(summary.cashDayNet + summary.upiNet), summary.dayNet);

  const statement = computeMonthlyStatement("2026-12", store, "2026-12-15");
  assert.equal(statement.totalIncome, 900);
  assert.equal(statement.netProfit, 900);
  assert.equal(statement.cashIncome, 900);
  assert.equal(statement.totalUpiChangeReimbursed, 0);
  assert.equal(statement.cashNet, 900);
  assert.equal(statement.upiNet, 0);
  assert.equal(statement.cashNet + statement.upiNet, statement.netProfit);
  assert.equal(statement.openingCash, 1000);
  assert.equal(statement.closingCash, 1900);
  assert.equal(statement.manualOpeningAdjustment, 0);
  assert.equal(
    statement.incomeByParty.find((row) => row.name === "Suruchi Sweets")?.total,
    900
  );

  const walkParts = buildCashBoxWalkParts(statement);
  assert.equal(
    walkParts.find((part) => part.key === "upiChange"),
    undefined,
    "no GPay change offset when change comes back from the pouch"
  );
  const walkedClosing = walkParts.reduce(
    (sum, part) =>
      part.operator === "−" ? sum - part.amount : sum + part.amount,
    0
  );
  assert.equal(walkedClosing, statement.closingCash);
});

test("Settlement 2: ₹900 bill + ₹100 own change (UPI & Cash) reimbursed Via GPay conserves cash, UPI and P&L", () => {
  const suruchi = makeEntry("suruchi-1", "income", 900, {
    party: "Suruchi Sweets",
    handledBy: "yash",
    changeGiven: 100,
    changeGivenMode: "upi",
    changeReimburseMode: "upi",
  });
  const day: DayRecord = {
    ...makeDay("2026-12-01", [suruchi]),
    openingCashOverride: 1000,
  };
  const store = makeStore([day]);

  const summary = computeDaySummary("2026-12-01", store);
  assert.equal(summary.totalIncome, 900);
  assert.equal(summary.cashIncome, 900);
  assert.equal(summary.upiChangeReimbursed, 100);
  assert.equal(summary.cashDayNet, 1000);
  assert.equal(summary.upiNet, -100);
  assert.equal(summary.dayNet, 900);
  assert.equal(summary.closingCash, 2000);
  assert.equal(
    round2(summary.cashDayNet + summary.upiNet),
    summary.dayNet,
    "cash + UPI net equals day net"
  );
  assert.equal(summary.cashDayNet + summary.upiNet, summary.dayNet);

  const statement = computeMonthlyStatement("2026-12", store, "2026-12-15");
  assert.equal(statement.totalIncome, 900);
  assert.equal(statement.netProfit, 900);
  assert.equal(statement.cashIncome, 900);
  assert.equal(statement.totalUpiChangeReimbursed, 100);
  assert.equal(statement.cashNet, 1000);
  assert.equal(statement.upiNet, -100);
  assert.equal(statement.cashNet + statement.upiNet, statement.netProfit);
  assert.equal(statement.openingCash, 1000);
  assert.equal(statement.closingCash, 2000);
  assert.equal(
    statement.manualOpeningAdjustment,
    0,
    "Cash Bridge reconciles exactly with GPay change reimbursement"
  );

  const walkParts = buildCashBoxWalkParts(statement);
  const changePart = walkParts.find((part) => part.key === "upiChange");
  assert.deepEqual(changePart, {
    key: "upiChange",
    operator: "+",
    label: "Change via GPay",
    amount: 100,
  });
  const walkedClosing = walkParts.reduce(
    (sum, part) =>
      part.operator === "−" ? sum - part.amount : sum + part.amount,
    0
  );
  assert.equal(walkedClosing, statement.closingCash);
});

test("Settlement 3: mixed day conserves Closing Cash, UPI Net and Net Profit across day + statement", () => {
  const store = makeStore([
    {
      ...makeDay("2026-12-01", [
        // Pouch-settled change: box +900, handoff net 900 (drop 1000, take 100 back)
        makeEntry("pouch-change", "income", 900, {
          party: "Anand Sweets",
          handledBy: "yash",
          changeGiven: 100,
          changeGivenMode: "cash",
          changeReimburseMode: "pouch",
        }),
        // GPay-settled change: box +550, UPI -50, handoff net 550 + GPay back 50
        makeEntry("gpay-change", "income", 500, {
          party: "Suruchi Sweets",
          handledBy: "yash",
          changeGiven: 50,
          changeGivenMode: "upi",
          changeReimburseMode: "upi",
        }),
        // Cash expense paid from pocket
        makeEntry("cash-out", "expense", 200, {
          party: "Dal",
          handledBy: "yash",
        }),
        // Business UPI expense paid from personal UPI
        makeEntry("personal-upi", "expense", 1320, {
          party: "Oil",
          mode: "upi",
          handledBy: "yash",
          personalUpi: true,
        }),
      ]),
      openingCashOverride: 1000,
    },
  ]);

  const summary = computeDaySummary("2026-12-01", store);
  assert.equal(summary.totalIncome, 1400);
  assert.equal(summary.cashIncome, 1400);
  assert.equal(summary.totalExpenses, 1520);
  assert.equal(summary.upiChangeReimbursed, 50);
  assert.equal(summary.cashDayNet, 1250);
  assert.equal(summary.upiNet, -1370);
  assert.equal(summary.dayNet, -120);
  assert.equal(summary.closingCash, 2250);
  assert.equal(summary.cashDayNet + summary.upiNet, summary.dayNet);

  const statement = computeMonthlyStatement("2026-12", store, "2026-12-15");
  assert.equal(statement.totalIncome, 1400);
  assert.equal(statement.totalExpenses, 1520);
  assert.equal(statement.netProfit, -120);
  assert.equal(statement.totalUpiChangeReimbursed, 50);
  assert.equal(statement.cashNet, 1250);
  assert.equal(statement.upiNet, -1370);
  assert.equal(statement.cashNet + statement.upiNet, statement.netProfit);
  assert.equal(statement.closingCash, 2250);
  assert.equal(statement.manualOpeningAdjustment, 0);
});

test("Settlement 4: fractional rounding has no float drift and conserves totals", () => {
  const store = makeStore([
    {
      ...makeDay("2026-12-01", [
        makeEntry("a", "income", 450.5, {
          changeGiven: 49.5,
          changeGivenMode: "upi",
          changeReimburseMode: "upi",
          handledBy: "yash",
        }),
        makeEntry("b", "income", 100.1, {
          changeGiven: 0.2,
          changeGivenMode: "cash",
          changeReimburseMode: "upi",
          handledBy: "yash",
        }),
      ]),
      openingCashOverride: 0,
    },
  ]);

  const summary = computeDaySummary("2026-12-01", store);
  assert.equal(summary.cashIncome, 550.6);
  assert.equal(summary.upiChangeReimbursed, 49.7);
  assert.equal(summary.cashDayNet, 600.3);
  assert.equal(summary.upiNet, -49.7);
  assert.equal(summary.dayNet, 550.6);
  assert.equal(summary.closingCash, 600.3);
  assert.equal(round2(summary.cashDayNet + summary.upiNet), summary.dayNet);

  const statement = computeMonthlyStatement("2026-12", store, "2026-12-15");
  assert.equal(statement.cashNet, 600.3);
  assert.equal(statement.upiNet, -49.7);
  assert.equal(statement.netProfit, 550.6);
  assert.equal(round2(statement.cashNet + statement.upiNet), statement.netProfit);
  assert.equal(statement.manualOpeningAdjustment, 0);
});

test("Settlement 5: Oil ₹1,320 UPI expense leaves closing cash unchanged with or without personal UPI", () => {
  const makeOilStore = (personalUpi: boolean, handledBy: string) =>
    makeStore([
      {
        ...makeDay("2026-12-01", [
          makeEntry("oil-1", "expense", 1320, {
            party: "Oil",
            mode: "upi",
            handledBy,
            ...(personalUpi ? { personalUpi: true } : {}),
          }),
        ]),
        openingCashOverride: 5000,
      },
    ]);

  for (const [personalUpi, handledBy] of [
    [false, "rashmi"],
    [true, "yash"],
  ] as const) {
    const store = makeOilStore(personalUpi, handledBy);
    const summary = computeDaySummary("2026-12-01", store);
    assert.equal(summary.closingCash, 5000);
    assert.equal(summary.cashDayNet, 0);
    assert.equal(summary.upiNet, -1320);
    assert.equal(summary.dayNet, -1320);

    const statement = computeMonthlyStatement("2026-12", store, "2026-12-15");
    assert.equal(statement.closingCash, 5000);
    assert.equal(statement.upiNet, -1320);
    assert.equal(statement.netProfit, -1320);
    assert.equal(statement.cashNet + statement.upiNet, statement.netProfit);
    assert.equal(statement.manualOpeningAdjustment, 0);
  }
});

test("Settlement 6: storage sanitization strips invalid values and combinations", () => {
  const baseDay = {
    date: "2026-12-10",
    openingCashOverride: null,
    cashAdded: 0,
    cashDeposited: 0,
    actualCashCount: null,
  };
  const rawEntry = (
    id: string,
    type: "income" | "expense",
    mode: "cash" | "upi",
    extra: Record<string, unknown> = {}
  ) => ({
    id,
    type,
    party: id,
    amount: 100,
    mode,
    createdAt: "2026-12-10T10:00:00.000Z",
    ...extra,
  });

  const normalized = normalizeStore({
    version: 1,
    cashBoxMode: "continuous",
    days: {
      "2026-12-10": {
        ...baseDay,
        entries: [
          rawEntry("neg", "income", "cash", {
            handledBy: "yash",
            changeGiven: -5,
            changeGivenMode: "upi",
            changeReimburseMode: "upi",
          }),
          rawEntry("nan", "income", "cash", {
            handledBy: "yash",
            changeGiven: Number.NaN,
            changeGivenMode: "cash",
            changeReimburseMode: "pouch",
          }),
          rawEntry("exp-change", "expense", "cash", {
            handledBy: "yash",
            changeGiven: 20,
            changeReimburseMode: "upi",
          }),
          rawEntry("upi-change", "income", "upi", {
            handledBy: "yash",
            changeGiven: 20,
            changeReimburseMode: "upi",
          }),
          rawEntry("no-handler", "expense", "upi", {
            personalUpi: true,
          }),
          rawEntry("empty-handler", "expense", "upi", {
            handledBy: "   ",
            personalUpi: true,
          }),
          rawEntry("upi-income", "income", "upi", {
            handledBy: "yash",
            personalUpi: true,
          }),
          rawEntry("cash-expense", "expense", "cash", {
            handledBy: "yash",
            personalUpi: true,
          }),
          rawEntry("valid-change", "income", "cash", {
            handledBy: "rashmi",
            changeGiven: 12.345,
            changeGivenMode: "cash",
            changeReimburseMode: "upi",
          }),
          rawEntry("valid-pouch-change", "income", "cash", {
            changeGiven: 50,
            changeGivenMode: "cash",
          }),
          rawEntry("valid-gpay-pouch", "income", "cash", {
            changeGiven: 50,
            changeGivenMode: "upi",
          }),
          rawEntry("valid-personal-expense", "expense", "upi", {
            handledBy: "yash",
            personalUpi: true,
          }),
        ],
      },
    },
    knownIncomeParties: [],
    knownExpenseLabels: [],
    products: [],
    udhariOrders: [],
    udhariPayments: [],
    knownUdhariCustomers: [],
  });
  assert.ok(normalized);
  const entries = normalized!.days["2026-12-10"].entries;
  const byId = (id: string) => entries.find((entry) => entry.id === id)!;

  for (const id of [
    "neg",
    "nan",
    "exp-change",
    "upi-change",
    "no-handler",
    "empty-handler",
    "upi-income",
    "cash-expense",
  ]) {
    const entry = byId(id);
    assert.equal("changeGiven" in entry, false, `${id} change stripped`);
    assert.equal("changeGivenMode" in entry, false, `${id} change mode stripped`);
    assert.equal(
      "changeReimburseMode" in entry,
      false,
      `${id} reimburse mode stripped`
    );
    assert.equal("personalUpi" in entry, false, `${id} personal UPI stripped`);
  }

  const validChange = byId("valid-change");
  assert.equal(validChange.changeGiven, 12.35);
  assert.equal(validChange.changeGivenMode, "cash");
  assert.equal(validChange.changeReimburseMode, "upi");
  assert.equal("personalUpi" in validChange, false);

  const pouchChange = byId("valid-pouch-change");
  assert.equal(pouchChange.changeGiven, 50);
  assert.equal(pouchChange.changeGivenMode, "cash");
  assert.equal(pouchChange.changeReimburseMode, "pouch");
  assert.equal("handledBy" in pouchChange, false);

  const gpayPouch = byId("valid-gpay-pouch");
  assert.equal(gpayPouch.changeGiven, 50);
  assert.equal(gpayPouch.changeGivenMode, "upi");
  assert.equal(
    gpayPouch.changeReimburseMode,
    "upi",
    "Pouch + UPI change is settled via business UPI (no person to reimburse)"
  );

  const validPersonalExpense = byId("valid-personal-expense");
  assert.equal("changeGiven" in validPersonalExpense, false);
  assert.equal(validPersonalExpense.personalUpi, true);

  const summary = computeDaySummary("2026-12-10", normalized!);
  assert.equal(
    summary.upiChangeReimbursed,
    12.35 + 50,
    "only valid cash-income offsets with effective UPI reimbursement count"
  );
});

test("Accrual 1: cross-month expense hits P&L once while cash leaves the pouch on the paid date", () => {
  const baseline = makeStore([
    makeDay("2026-12-31", [
      makeEntry("dec-sales", "income", 187040, {
        party: "Anand Sweets",
        mode: "cash",
      }),
    ]),
  ]);
  const store = makeStore([
    makeDay("2026-12-31", [
      makeEntry("dec-sales", "income", 187040, {
        party: "Anand Sweets",
        mode: "cash",
      }),
    ]),
    makeDay("2027-01-03", [
      makeEntry("jan-labour", "expense", 35000, {
        party: "Labour",
        mode: "cash",
        accrualMonth: "2026-12",
      }),
    ]),
  ]);

  // Physical cash: Dec 31 unchanged; Jan 3 drops by the paid amount.
  const dec31 = computeDaySummary("2026-12-31", store);
  assert.equal(dec31.closingCash, 187040);
  const jan3 = computeDaySummary("2027-01-03", store);
  assert.equal(jan3.openingCash, 187040);
  assert.equal(jan3.closingCash, 152040);

  const decBaseline = computeMonthlyStatement("2026-12", baseline, "2027-01-31");
  const dec = computeMonthlyStatement("2026-12", store, "2027-01-31");
  assert.equal(dec.cashExpenses, 0);
  assert.equal(dec.cashExpenses, decBaseline.cashExpenses);
  assert.equal(dec.closingCash, 187040);
  assert.equal(dec.earnedExpenses, 35000);
  assert.equal(dec.earnedExpenses, decBaseline.earnedExpenses + 35000);
  assert.equal(dec.earnedProfit, decBaseline.earnedProfit - 35000);
  assert.equal(dec.earnedProfit, 187040 - 35000);
  assert.equal(dec.accrualExpensesIncluded, 35000);
  assert.equal(dec.accrualExpensesExcluded, 0);
  assert.deepEqual(dec.accrualIncludedItems, [
    {
      id: "jan-labour",
      paidDate: "2027-01-03",
      party: "Labour",
      amount: 35000,
      mode: "cash",
      accrualMonth: "2026-12",
    },
  ]);
  assert.deepEqual(dec.accrualExcludedItems, []);

  const jan = computeMonthlyStatement("2027-01", store, "2027-01-31");
  assert.equal(jan.cashExpenses, 35000);
  assert.equal(jan.totalExpenses, 35000);
  assert.equal(jan.earnedExpenses, 0);
  assert.equal(jan.earnedProfit, 0);
  assert.equal(jan.netProfit, -35000);
  assert.equal(jan.closingCash, 152040);
  assert.equal(jan.accrualExpensesIncluded, 0);
  assert.equal(jan.accrualExpensesExcluded, 35000);
  assert.deepEqual(jan.accrualExcludedItems, [
    {
      id: "jan-labour",
      paidDate: "2027-01-03",
      party: "Labour",
      amount: 35000,
      mode: "cash",
      accrualMonth: "2026-12",
    },
  ]);
  assert.deepEqual(jan.accrualIncludedItems, []);

  // Zero double-counting across the two months.
  assert.equal(
    dec.earnedExpenses + jan.earnedExpenses,
    dec.cashExpenses + jan.cashExpenses
  );
  assert.equal(
    dec.earnedProfit + jan.earnedProfit,
    decBaseline.earnedProfit - 35000
  );

  // Months listing includes both the paid month and the assigned month, even
  // when the assigned month has no stored day of its own.
  const onlyJanStore = makeStore([
    makeDay("2027-01-03", [
      makeEntry("jan-labour", "expense", 35000, {
        party: "Labour",
        mode: "cash",
        accrualMonth: "2026-12",
      }),
    ]),
  ]);
  const months = listAvailableMonths(onlyJanStore);
  assert.ok(months.some((m) => m.yearMonth === "2027-01"));
  const decSummary = months.find((m) => m.yearMonth === "2026-12");
  assert.ok(decSummary);
  assert.equal(decSummary.earnedProfit, -35000);
});

test("Accrual 2: same-month, income and invalid accrual values are stripped; custom ranges stay cash-basis", () => {
  assert.equal(
    normalizeAccrualMonth("2027-01", "expense", "2027-01-03"),
    undefined
  );
  assert.equal(
    normalizeAccrualMonth("2026-12", "income", "2027-01-03"),
    undefined
  );
  assert.equal(
    normalizeAccrualMonth("2026-13", "expense", "2027-01-03"),
    undefined
  );
  assert.equal(
    normalizeAccrualMonth("invalid", "expense", "2027-01-03"),
    undefined
  );
  assert.equal(
    normalizeAccrualMonth("2026-12", "expense", "2027-01-03"),
    "2026-12"
  );

  const rawEntries: LedgerEntry[] = [
    makeEntry("same-month", "expense", 100, { accrualMonth: "2027-01" }),
    makeEntry("income-accrual", "income", 500, {
      accrualMonth: "2026-12",
    }),
    makeEntry("bad-month", "expense", 200, { accrualMonth: "2026-13" }),
    makeEntry("bad-text", "expense", 300, { accrualMonth: "invalid" }),
    makeEntry("valid-cross", "expense", 400, { accrualMonth: "2026-12" }),
  ];
  const rawStore: LedgerStore = {
    ...makeStore([]),
    days: {
      "2027-01-03": makeDay("2027-01-03", rawEntries),
    },
  };
  const normalized = normalizeStore(rawStore);
  assert.ok(normalized);
  const entries = normalized.days["2027-01-03"].entries;
  const byId = (id: string) => entries.find((entry) => entry.id === id)!;
  assert.equal("accrualMonth" in byId("same-month"), false);
  assert.equal("accrualMonth" in byId("income-accrual"), false);
  assert.equal("accrualMonth" in byId("bad-month"), false);
  assert.equal("accrualMonth" in byId("bad-text"), false);
  assert.equal(byId("valid-cross").accrualMonth, "2026-12");

  // Even when raw store skips normalization, accounting only counts the valid
  // cross-month expense; same-month/income/invalid produce zero adjustment.
  const jan = computeMonthlyStatement("2027-01", rawStore, "2027-01-31");
  assert.equal(jan.accrualExpensesIncluded, 0);
  assert.equal(jan.accrualIncludedItems.length, 0);
  assert.equal(jan.accrualExpensesExcluded, 400);
  assert.equal(jan.accrualExcludedItems.length, 1);
  assert.equal(jan.accrualExcludedItems[0].id, "valid-cross");
  assert.equal(jan.operatingExpenses, 100 + 200 + 300 + 400);
  assert.equal(jan.earnedExpenses, 100 + 200 + 300);
  assert.equal(jan.earnedProfit, 500 - (100 + 200 + 300));

  const custom = computePeriodStatement(
    "2027-01-01",
    "2027-01-31",
    rawStore,
    "2027-01-31"
  );
  assert.equal(custom.accrualExpensesIncluded, 0);
  assert.equal(custom.accrualExpensesExcluded, 0);
  assert.deepEqual(custom.accrualIncludedItems, []);
  assert.deepEqual(custom.accrualExcludedItems, []);
  assert.equal(custom.earnedExpenses, custom.operatingExpenses);
  assert.equal(custom.earnedProfit, custom.earnedIncome - custom.operatingExpenses);
});

/* ------------------- Udhari net roll-forward & realization ---------------- */

test("Udhari roll-forward 1: advance → pending crossing keeps openingNet + billed − collected === closingNet", () => {
  const store = makeStore(
    [],
    [
      makeOrder("ord-a-dec", "2026-12-10", 10000, "A"),
      makeOrder("ord-b-jan", "2027-01-12", 5000, "B"),
    ],
    [makePayment("pay-b-adv", "2026-12-05", 2000, "entry-b-adv", "B")]
  );

  const jan = computeMonthlyStatement("2027-01", store, TODAY);
  assert.equal(jan.udhariOpeningPending, 10000);
  assert.equal(jan.udhariOpeningAdvance, 2000);
  assert.equal(jan.udhariOpeningNet, 8000);
  assert.equal(jan.totalOutstandingUdhari, 13000);
  assert.equal(jan.udhariClosingAdvance, 0);
  assert.equal(jan.udhariClosingNet, 13000);
  assert.equal(
    round2(jan.udhariOpeningNet + jan.udhariBilledThisMonth - jan.udhariCollectedThisMonth),
    jan.udhariClosingNet
  );
});

test("Udhari roll-forward 2: overpayment creating a new advance keeps the net identity exact", () => {
  const store = makeStore(
    [],
    [
      makeOrder("ord-a-dec", "2026-12-10", 4000, "A"),
      makeOrder("ord-a-jan", "2027-01-08", 2000, "A"),
    ],
    [makePayment("pay-a-jan", "2027-01-20", 9000, "entry-a-jan", "A")]
  );

  const jan = computeMonthlyStatement("2027-01", store, TODAY);
  assert.equal(jan.udhariOpeningNet, 4000);
  assert.equal(jan.udhariBilledThisMonth, 2000);
  assert.equal(jan.udhariCollectedThisMonth, 9000);
  assert.equal(jan.totalOutstandingUdhari, 0);
  assert.equal(jan.udhariClosingAdvance, 3000);
  assert.equal(jan.udhariClosingNet, -3000);
  assert.equal(
    round2(jan.udhariOpeningNet + jan.udhariBilledThisMonth - jan.udhariCollectedThisMonth),
    jan.udhariClosingNet
  );
});

test("Udhari roll-forward 3: multi-month FIFO + subsequent realization on closed December", () => {
  const decOrder = makeOrder("ord-dec", "2026-12-10", 10000);
  const janOrder = makeOrder("ord-jan", "2027-01-10", 10000);
  const febOrder = makeOrder("ord-feb", "2027-02-10", 10000);
  const lump = makePayment("pay-feb-lump", "2027-02-12", 12000, "entry-lump");
  const linked: UdhariPayment = {
    ...makePayment("pay-feb-linked", "2027-02-15", 3000, "entry-linked"),
    orderId: febOrder.id,
  };
  const store = makeStore(
    [],
    [decOrder, janOrder, febOrder],
    [lump, linked]
  );

  const dec = computeMonthlyStatement("2026-12", store, TODAY);
  assert.equal(dec.status, "closed");
  // Historical period-end pending stays frozen at ₹10,000.
  assert.equal(dec.totalOutstandingUdhari, 10000);
  assert.equal(dec.udhariStillUnpaidInPeriod, 10000);
  assert.equal(dec.udhariOpeningNet, 0);
  assert.equal(dec.udhariClosingNet, 10000);
  assert.equal(
    round2(dec.udhariOpeningNet + dec.udhariBilledThisMonth - dec.udhariCollectedThisMonth),
    dec.udhariClosingNet
  );

  assert.ok(dec.udhariCohortLive, "closed December has live cohort snapshot");
  assert.equal(dec.udhariCohortLive.billed, 10000);
  assert.equal(dec.udhariCohortLive.stillUnpaidToday, 0);
  assert.equal(dec.udhariCohortLive.clearedAfterPeriod, 10000);
  assert.equal(dec.udhariCohortLive.clearedCustomersToday, 1);
  assert.equal(dec.udhariCohortLive.pendingCustomersToday, 0);
});

/* ------------------- Statements CA alignment: breakdowns ------------------ */

test("Sales vs Received: salesByParty foots to earnedIncome and excludes linked Udhari collections", () => {
  const store = makeStore(
    [
      makeDay("2027-01-05", [
        makeEntry("inc-anand", "income", 5000, {
          party: "Anand",
          mode: "cash",
        }),
        makeEntry("inc-aarekar", "income", 4625, {
          party: "Aarekar",
          mode: "upi",
          udhariPaymentId: "pay-aarekar-dec",
        }),
      ]),
    ],
    [
      makeOrder("ord-aarekar-dec", "2026-12-18", 4625, "Aarekar"),
      makeOrder("ord-salvi-jan", "2027-01-10", 2485, "Salvi"),
    ],
    [
      {
        ...makePayment(
          "pay-aarekar-dec",
          "2027-01-05",
          4625,
          "inc-aarekar",
          "Aarekar"
        ),
        mode: "upi",
      },
    ]
  );

  const jan = computeMonthlyStatement("2027-01", store, TODAY);
  assert.equal(jan.totalIncome, 9625);
  assert.equal(jan.earnedIncome, 7485);

  const sales = jan.salesByParty;
  const salesNames = sales.map((row) => row.name);
  assert.ok(salesNames.includes("Anand"));
  assert.ok(salesNames.includes("Salvi"));
  assert.ok(
    !salesNames.some((name) => name.toLowerCase() === "aarekar"),
    "linked Udhari collection must never appear as earned sales"
  );

  const anand = sales.find((row) => row.name === "Anand")!;
  assert.equal(anand.total, 5000);
  assert.equal(anand.cashTotal, 5000);
  assert.equal(anand.upiTotal, 0);
  assert.equal(anand.udhariTotal ?? 0, 0);

  const salvi = sales.find((row) => row.name === "Salvi")!;
  assert.equal(salvi.total, 2485);
  assert.equal(salvi.cashTotal, 0);
  assert.equal(salvi.upiTotal, 0);
  assert.equal(salvi.udhariTotal, 2485);

  for (const row of sales) {
    assert.equal(
      round2(row.cashTotal + row.upiTotal + (row.udhariTotal ?? 0)),
      row.total,
      `channel components must equal total for ${row.name}`
    );
  }

  assert.equal(
    round2(sales.reduce((sum, row) => sum + row.total, 0)),
    jan.earnedIncome,
    "salesByParty must foot to earnedIncome exactly"
  );

  // Received view keeps its existing cash-basis composition.
  const received = jan.incomeByParty;
  assert.ok(received.some((row) => row.name === "Anand"));
  assert.ok(received.some((row) => row.name === "Aarekar"));
  assert.equal(
    round2(received.reduce((sum, row) => sum + row.total, 0)),
    jan.totalIncome
  );
});

test("Earned expenses: earnedExpensesByLabel aligns For-month accrual and foots to earnedExpenses", () => {
  const store = makeStore([
    makeDay("2027-01-02", [
      makeEntry("exp-gas", "expense", 1600, {
        party: "Gas",
        mode: "cash",
      }),
    ]),
    makeDay("2027-01-03", [
      makeEntry("exp-labour", "expense", 60000, {
        party: "Labour",
        mode: "cash",
        accrualMonth: "2026-12",
      }),
      makeEntry("exp-rent", "expense", 30000, {
        party: "Rent",
        mode: "upi",
        accrualMonth: "2026-12",
      }),
    ]),
  ]);

  const jan = computeMonthlyStatement("2027-01", store, TODAY);
  assert.equal(jan.earnedExpenses, 1600);
  assert.equal(jan.earnedExpensesByLabel.length, 1);
  assert.deepEqual(
    jan.earnedExpensesByLabel.map((row) => ({
      name: row.name,
      total: row.total,
      cash: row.cashTotal,
      upi: row.upiTotal,
      accrualNote: row.accrualNote,
    })),
    [{ name: "Gas", total: 1600, cash: 1600, upi: 0, accrualNote: undefined }]
  );
  assert.equal(
    round2(
      jan.earnedExpensesByLabel.reduce((sum, row) => sum + row.total, 0)
    ),
    jan.earnedExpenses
  );
  assert.equal(jan.expensesByLabel.length, 3);
  assert.equal(
    round2(jan.expensesByLabel.reduce((sum, row) => sum + row.total, 0)),
    91600
  );

  const dec = computeMonthlyStatement("2026-12", store, TODAY);
  assert.equal(dec.earnedExpenses, 90000);
  assert.equal(dec.earnedExpensesByLabel.length, 2);
  const labour = dec.earnedExpensesByLabel.find((row) => row.name === "Labour")!;
  const rent = dec.earnedExpensesByLabel.find((row) => row.name === "Rent")!;
  assert.equal(labour.total, 60000);
  assert.equal(labour.cashTotal, 60000);
  assert.equal(labour.upiTotal, 0);
  assert.equal(labour.accrualNote, "Paid in Jan");
  assert.equal(rent.total, 30000);
  assert.equal(rent.cashTotal, 0);
  assert.equal(rent.upiTotal, 30000);
  assert.equal(rent.accrualNote, "Paid in Jan");
  assert.equal(
    round2(
      dec.earnedExpensesByLabel.reduce((sum, row) => sum + row.total, 0)
    ),
    dec.earnedExpenses
  );
});
