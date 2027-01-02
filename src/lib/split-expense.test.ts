import assert from "node:assert/strict";
import test from "node:test";
import {
  computeDaySummary,
  computeMonthlyStatement,
} from "@/lib/accounting";
import {
  MAX_SPLIT_EXPENSE_LEGS,
  amountToPaise,
  appendSplitExpenseEntries,
  buildSplitExpenseEntries,
  computeSplitRemainder,
  paiseToInputString,
  removeSplitExpenseEntries,
  validateSplitExpense,
  type SplitExpenseEntryPayload,
  type SplitExpenseLegInput,
} from "@/lib/split-expense";
import type {
  DayRecord,
  LedgerEntry,
  LedgerStore,
  PaymentMode,
} from "@/types/ledger";

const DATE = "2027-01-02";
const TODAY = "2027-01-02";

function makeEntry(
  id: string,
  type: LedgerEntry["type"],
  party: string,
  amount: number,
  mode: PaymentMode,
  extra: Partial<LedgerEntry> = {}
): LedgerEntry {
  return {
    id,
    type,
    party,
    amount,
    mode,
    createdAt: "2027-01-02T06:00:00.000Z",
    ...extra,
  };
}

function makeDay(entries: LedgerEntry[] = []): DayRecord {
  return {
    date: DATE,
    entries,
    openingCashOverride: 10000,
    cashAdded: 0,
    cashDeposited: 0,
    actualCashCount: null,
  };
}

function makeStore(entries: LedgerEntry[] = []): LedgerStore {
  return {
    version: 1,
    cashBoxMode: "continuous",
    days: {
      [DATE]: makeDay(entries),
    },
    knownIncomeParties: [],
    knownExpenseLabels: [],
    products: [],
    udhariOrders: [],
    udhariPayments: [],
    knownUdhariCustomers: [],
  };
}

/**
 * Mirror the hook's standard-entry construction: one normal LedgerEntry per
 * split payload, with `personalUpi` retained only on UPI legs (the same rule
 * `sanitizeEntrySettlementFields` applies before saving).
 */
function entryFromSplitPayload(
  payload: SplitExpenseEntryPayload,
  id: string
): LedgerEntry {
  return {
    id,
    type: "expense",
    party: payload.party,
    ...(payload.note ? { note: payload.note } : {}),
    amount: payload.amount,
    mode: payload.mode,
    ...(payload.handledBy ? { handledBy: payload.handledBy } : {}),
    ...(payload.personalUpi && payload.mode === "upi"
      ? { personalUpi: true }
      : {}),
    ...(payload.accrualMonth ? { accrualMonth: payload.accrualMonth } : {}),
    createdAt: "2027-01-02T07:00:00.000Z",
  };
}

test("split 1: paise precision — ₹3,294.50 and ₹100.00 3-way splits sum in exact integer paise", () => {
  const big: SplitExpenseLegInput[] = [
    { mode: "cash", amount: 1000.1 },
    { mode: "upi", amount: 1294.2 },
    { mode: "cash", amount: 1000.2 },
  ];
  const bigValidation = validateSplitExpense(3294.5, big);
  assert.equal(bigValidation.ok, true);
  if (bigValidation.ok) {
    assert.equal(bigValidation.totalPaise, 329450);
    assert.deepEqual(
      bigValidation.legs.map((leg) => leg.amountPaise),
      [100010, 129420, 100020]
    );
    assert.equal(
      bigValidation.legs.reduce((sum, leg) => sum + leg.amountPaise, 0),
      329450
    );
  }

  const builtBig = buildSplitExpenseEntries(3294.5, big, {
    party: "Samartha",
  });
  assert.equal(builtBig.ok, true);
  if (builtBig.ok) {
    assert.deepEqual(
      builtBig.entries.map((entry) => entry.amount),
      [1000.1, 1294.2, 1000.2]
    );
    assert.equal(
      builtBig.entries.reduce(
        (sum, entry) => sum + (amountToPaise(entry.amount) ?? 0),
        0
      ),
      329450
    );
  }

  // Classic 3-way rupee split: 33.33 + 33.33 + 33.34 = 100.00 exactly.
  const third = buildSplitExpenseEntries(
    100,
    [
      { mode: "cash", amount: 33.33 },
      { mode: "upi", amount: 33.33 },
      { mode: "cash", amount: 33.34 },
    ],
    { party: "Samartha" }
  );
  assert.equal(third.ok, true);
  if (third.ok) {
    assert.deepEqual(
      third.entries.map((entry) => amountToPaise(entry.amount)),
      [3333, 3333, 3334]
    );
    assert.equal(third.totalPaise, 10000);
  }

  // A single paise short must be rejected — never rounded away.
  const onePaiseShort = validateSplitExpense(100, [
    { mode: "cash", amount: 33.33 },
    { mode: "upi", amount: 33.33 },
    { mode: "cash", amount: 33.33 },
  ]);
  assert.equal(onePaiseShort.ok, false);
  if (!onePaiseShort.ok) {
    assert.ok(onePaiseShort.errors.some((e) => e.code === "sum-mismatch"));
  }

  const onePaiseOverBig = validateSplitExpense(3294.5, [
    { mode: "cash", amount: 1000.1 },
    { mode: "upi", amount: 1294.2 },
    { mode: "cash", amount: 1000.21 },
  ]);
  assert.equal(onePaiseOverBig.ok, false);
  if (!onePaiseOverBig.ok) {
    assert.ok(onePaiseOverBig.errors.some((e) => e.code === "sum-mismatch"));
  }

  // Float-hostile decimals still land on exact paise.
  const hostile = validateSplitExpense(0.3, [
    { mode: "cash", amount: 0.1 },
    { mode: "upi", amount: 0.2 },
  ]);
  assert.equal(hostile.ok, true);
  if (hostile.ok) {
    assert.equal(hostile.totalPaise, 30);
    assert.equal(paiseToInputString(179400), "1794");
    assert.equal(paiseToInputString(129420), "1294.20");
    assert.equal(paiseToInputString(3333), "33.33");
    assert.equal(paiseToInputString(0), "");
  }
});

test("split 2: remainder auto-fill is exact, clamps over-allocation, and never produces a negative/zero leg", () => {
  const auto = computeSplitRemainder(3294, [1500]);
  assert.equal(auto.status, "remaining");
  assert.equal(auto.totalPaise, 329400);
  assert.equal(auto.enteredPaise, 150000);
  assert.equal(auto.remainingPaise, 179400);
  assert.equal(auto.remainingAmount, 1794);
  assert.equal(auto.autoFillAmount, 1794);
  assert.equal(auto.autoFillInput, "1794");
  assert.equal(auto.canAutoFill, true);

  const autoPaise = computeSplitRemainder(3294.5, [1000.1]);
  assert.equal(autoPaise.remainingPaise, 229440);
  assert.equal(autoPaise.autoFillInput, "2294.40");

  // Two entered legs feeding the third.
  const autoThird = computeSplitRemainder(3294.5, [1000.1, 1294.2]);
  assert.equal(autoThird.remainingPaise, 100020);
  assert.equal(autoThird.autoFillInput, "1000.20");

  // Leg 1 exceeds the total: clearly reported as over, auto-fill stays empty.
  const over = computeSplitRemainder(3294, [4000]);
  assert.equal(over.status, "over");
  assert.equal(over.remainingPaise, -70600);
  assert.equal(over.overAllocatedPaise, 70600);
  assert.equal(over.overAllocatedAmount, 706);
  assert.equal(over.canAutoFill, false);
  assert.equal(over.autoFillAmount, null);
  assert.equal(over.autoFillInput, "");
  assert.ok(!over.autoFillInput.startsWith("-"));

  // Exact already: do not fill a zero last leg.
  const exact = computeSplitRemainder(100, [100]);
  assert.equal(exact.status, "exact");
  assert.equal(exact.remainingPaise, 0);
  assert.equal(exact.canAutoFill, false);
  assert.equal(exact.autoFillInput, "");

  // Invalid total reports clearly without inventing an amount.
  const invalid = computeSplitRemainder(0, [50]);
  assert.equal(invalid.status, "invalid-total");
  assert.equal(invalid.canAutoFill, false);
  assert.equal(invalid.autoFillInput, "");
});

test("split 3: accounting parity — split rows and manual rows produce identical Cash/UPI/expense/net totals", () => {
  const baseEntries = [
    makeEntry("base-inc-cash", "income", "Anand Sweets", 1200, "cash"),
    makeEntry("base-inc-upi", "income", "Counter", 420.5, "upi"),
  ];

  const built = buildSplitExpenseEntries(
    3294,
    [
      { mode: "cash", amount: 1500 },
      { mode: "upi", amount: 1794 },
    ],
    { party: "Samartha", note: "Diwali stock", handledBy: "yash" }
  );
  assert.equal(built.ok, true);
  if (!built.ok) return;

  const splitEntries = built.entries.map((payload, index) =>
    entryFromSplitPayload(payload, `split-${index}`)
  );

  const manualEntries = [
    makeEntry("manual-cash", "expense", "Samartha", 1500, "cash", {
      note: "Diwali stock",
      handledBy: "yash",
    }),
    makeEntry("manual-upi", "expense", "Samartha", 1794, "upi", {
      note: "Diwali stock",
      handledBy: "yash",
    }),
  ];

  const splitStore = appendSplitExpenseEntries(
    makeStore(baseEntries),
    DATE,
    splitEntries
  );
  const manualStore = makeStore([...baseEntries, ...manualEntries]);

  const splitDay = computeDaySummary(DATE, splitStore);
  const manualDay = computeDaySummary(DATE, manualStore);

  // Whole-day accounting snapshot must match to the paise.
  assert.deepEqual(
    {
      cashExpenses: splitDay.cashExpenses,
      upiExpenses: splitDay.upiExpenses,
      totalExpenses: splitDay.totalExpenses,
      cashIncome: splitDay.cashIncome,
      upiIncome: splitDay.upiIncome,
      totalIncome: splitDay.totalIncome,
      closingCash: splitDay.closingCash,
      cashDayNet: splitDay.cashDayNet,
      upiNet: splitDay.upiNet,
      dayNet: splitDay.dayNet,
      expenseCount: splitDay.expenseCount,
      cashExpenseCount: splitDay.cashExpenseCount,
      upiExpenseCount: splitDay.upiExpenseCount,
    },
    {
      cashExpenses: manualDay.cashExpenses,
      upiExpenses: manualDay.upiExpenses,
      totalExpenses: manualDay.totalExpenses,
      cashIncome: manualDay.cashIncome,
      upiIncome: manualDay.upiIncome,
      totalIncome: manualDay.totalIncome,
      closingCash: manualDay.closingCash,
      cashDayNet: manualDay.cashDayNet,
      upiNet: manualDay.upiNet,
      dayNet: manualDay.dayNet,
      expenseCount: manualDay.expenseCount,
      cashExpenseCount: manualDay.cashExpenseCount,
      upiExpenseCount: manualDay.upiExpenseCount,
    }
  );
  assert.equal(splitDay.cashExpenses, 1500);
  assert.equal(splitDay.upiExpenses, 1794);
  assert.equal(splitDay.totalExpenses, 3294);
  assert.equal(splitDay.cashExpenseCount, 1);
  assert.equal(splitDay.upiExpenseCount, 1);
  assert.equal(splitDay.closingCash, manualDay.closingCash);

  const splitStatement = computeMonthlyStatement("2027-01", splitStore, TODAY);
  const manualStatement = computeMonthlyStatement("2027-01", manualStore, TODAY);
  assert.deepEqual(
    {
      cashExpenses: splitStatement.cashExpenses,
      upiExpenses: splitStatement.upiExpenses,
      totalExpenses: splitStatement.totalExpenses,
      closingCash: splitStatement.closingCash,
      cashNet: splitStatement.cashNet,
      upiNet: splitStatement.upiNet,
      netProfit: splitStatement.netProfit,
      expensesByLabel: splitStatement.expensesByLabel,
    },
    {
      cashExpenses: manualStatement.cashExpenses,
      upiExpenses: manualStatement.upiExpenses,
      totalExpenses: manualStatement.totalExpenses,
      closingCash: manualStatement.closingCash,
      cashNet: manualStatement.cashNet,
      upiNet: manualStatement.upiNet,
      netProfit: manualStatement.netProfit,
      expensesByLabel: manualStatement.expensesByLabel,
    }
  );

  // Both legs stay under one identical vendor label for rollups.
  assert.equal(splitStatement.expensesByLabel.length, 1);
  assert.equal(splitStatement.expensesByLabel[0].name, "Samartha");
  assert.equal(splitStatement.expensesByLabel[0].total, 3294);
  assert.equal(splitStatement.expensesByLabel[0].cashTotal, 1500);
  assert.equal(splitStatement.expensesByLabel[0].upiTotal, 1794);
  assert.equal(splitStatement.expensesByLabel[0].count, 2);
});

test("split 4: strict validator rejects over-allocation, zero/negative/empty legs, and invalid inputs", () => {
  const overAllocated = validateSplitExpense(100, [
    { mode: "cash", amount: 150 },
    { mode: "upi", amount: 10 },
  ]);
  assert.equal(overAllocated.ok, false);
  if (!overAllocated.ok) {
    assert.ok(overAllocated.errors.some((e) => e.code === "sum-mismatch"));
  }

  const zeroLeg = validateSplitExpense(100, [
    { mode: "cash", amount: 0 },
    { mode: "upi", amount: 100 },
  ]);
  assert.equal(zeroLeg.ok, false);
  if (!zeroLeg.ok) {
    assert.ok(zeroLeg.errors.some((e) => e.code === "non-positive-leg"));
  }

  const negativeLeg = validateSplitExpense(100, [
    { mode: "cash", amount: -10 },
    { mode: "upi", amount: 110 },
  ]);
  assert.equal(negativeLeg.ok, false);
  if (!negativeLeg.ok) {
    assert.ok(negativeLeg.errors.some((e) => e.code === "non-positive-leg"));
  }

  const emptyLeg = validateSplitExpense(100, [
    { mode: "cash", amount: null },
    { mode: "upi", amount: 100 },
  ]);
  assert.equal(emptyLeg.ok, false);
  if (!emptyLeg.ok) {
    assert.ok(emptyLeg.errors.some((e) => e.code === "empty-leg"));
  }

  // "bank" is not an expense payment mode in this cashbook (only Cash/UPI).
  const invalidMode = validateSplitExpense(100, [
    { mode: "bank", amount: 40 },
    { mode: "upi", amount: 60 },
  ]);
  assert.equal(invalidMode.ok, false);
  if (!invalidMode.ok) {
    assert.ok(invalidMode.errors.some((e) => e.code === "invalid-mode"));
  }

  // Equal same-mode legs are legal (per-transaction limits, two accounts):
  // only positive paise amounts summing exactly to the bill are required.
  const equalSameModeLegs = validateSplitExpense(1000, [
    { mode: "upi", amount: 500 },
    { mode: "upi", amount: 500 },
  ]);
  assert.equal(equalSameModeLegs.ok, true);

  const sameModeDifferentAmounts = validateSplitExpense(100, [
    { mode: "cash", amount: 40 },
    { mode: "cash", amount: 60 },
  ]);
  assert.equal(sameModeDifferentAmounts.ok, true);

  const tooFew = validateSplitExpense(100, [{ mode: "cash", amount: 100 }]);
  assert.equal(tooFew.ok, false);
  if (!tooFew.ok) {
    assert.ok(tooFew.errors.some((e) => e.code === "invalid-leg-count"));
  }

  const tooMany = validateSplitExpense(100, [
    { mode: "cash", amount: 25 },
    { mode: "upi", amount: 25 },
    { mode: "cash", amount: 25 },
    { mode: "upi", amount: 25 },
  ]);
  assert.equal(tooMany.ok, false);
  if (!tooMany.ok) {
    assert.ok(tooMany.errors.some((e) => e.code === "invalid-leg-count"));
  }

  const subPaisaZero = validateSplitExpense(1, [
    { mode: "cash", amount: 0.001 },
    { mode: "upi", amount: 0.999 },
  ]);
  assert.equal(subPaisaZero.ok, false);
  if (!subPaisaZero.ok) {
    assert.ok(subPaisaZero.errors.some((e) => e.code === "non-positive-leg"));
  }

  const nonFinite = validateSplitExpense(Number.NaN, [
    { mode: "cash", amount: Number.POSITIVE_INFINITY },
    { mode: "upi", amount: Number.NaN },
  ]);
  assert.equal(nonFinite.ok, false);
  if (!nonFinite.ok) {
    assert.ok(nonFinite.errors.some((e) => e.code === "invalid-total"));
    assert.ok(nonFinite.errors.some((e) => e.code === "invalid-amount"));
  }

  const badTotal = buildSplitExpenseEntries(
    -5,
    [
      { mode: "cash", amount: 5 },
      { mode: "upi", amount: 0 },
    ],
    { party: "Samartha" }
  );
  assert.equal(badTotal.ok, false);

  const missingParty = buildSplitExpenseEntries(
    100,
    [
      { mode: "cash", amount: 40 },
      { mode: "upi", amount: 60 },
    ],
    { party: "   " }
  );
  assert.equal(missingParty.ok, false);
  if (!missingParty.ok) {
    assert.ok(missingParty.errors.some((e) => e.code === "missing-party"));
  }
});

test("split 4b: equal same-mode legs are valid and produce exact accounting totals", () => {
  // Real-world split: ₹2,500 = Cash ₹500 + UPI ₹1,000 (account A) + UPI ₹1,000 (account B).
  const threeLeg = buildSplitExpenseEntries(
    2500,
    [
      { mode: "cash", amount: 500 },
      { mode: "upi", amount: 1000 },
      { mode: "upi", amount: 1000 },
    ],
    { party: "Samartha" }
  );
  assert.equal(threeLeg.ok, true);
  if (!threeLeg.ok) return;
  assert.equal(threeLeg.totalPaise, 250000);
  assert.deepEqual(
    threeLeg.entries.map((entry) => ({
      mode: entry.mode,
      amountPaise: amountToPaise(entry.amount),
      party: entry.party,
    })),
    [
      { mode: "cash", amountPaise: 50000, party: "Samartha" },
      { mode: "upi", amountPaise: 100000, party: "Samartha" },
      { mode: "upi", amountPaise: 100000, party: "Samartha" },
    ]
  );

  const threeLegStore = appendSplitExpenseEntries(
    makeStore([]),
    DATE,
    threeLeg.entries.map((payload, index) =>
      entryFromSplitPayload(payload, `three-leg-${index}`)
    )
  );
  const threeLegDay = computeDaySummary(DATE, threeLegStore);
  assert.equal(threeLegDay.cashExpenses, 500);
  assert.equal(threeLegDay.upiExpenses, 2000);
  assert.equal(threeLegDay.totalExpenses, 2500);
  assert.equal(threeLegDay.closingCash, 10000 - 500);
  assert.equal(threeLegDay.cashExpenseCount, 1);
  assert.equal(threeLegDay.upiExpenseCount, 2);

  // Two equal UPI transfers: ₹500 + ₹500 = ₹1,000.
  const equalUpi = buildSplitExpenseEntries(
    1000,
    [
      { mode: "upi", amount: 500 },
      { mode: "upi", amount: 500 },
    ],
    { party: "Samartha" }
  );
  assert.equal(equalUpi.ok, true);
  if (!equalUpi.ok) return;
  assert.equal(equalUpi.totalPaise, 100000);
  assert.deepEqual(
    equalUpi.entries.map((entry) => ({
      mode: entry.mode,
      amountPaise: amountToPaise(entry.amount),
    })),
    [
      { mode: "upi", amountPaise: 50000 },
      { mode: "upi", amountPaise: 50000 },
    ]
  );

  const equalUpiStore = appendSplitExpenseEntries(
    makeStore([]),
    DATE,
    equalUpi.entries.map((payload, index) =>
      entryFromSplitPayload(payload, `equal-upi-${index}`)
    )
  );
  const equalUpiDay = computeDaySummary(DATE, equalUpiStore);
  assert.equal(equalUpiDay.cashExpenses, 0);
  assert.equal(equalUpiDay.upiExpenses, 1000);
  assert.equal(equalUpiDay.totalExpenses, 1000);
  assert.equal(equalUpiDay.closingCash, 10000);
  assert.equal(equalUpiDay.expenseCount, 2);
  assert.equal(equalUpiDay.upiExpenseCount, 2);
});

test("split 5: payload builder preserves shared party/note/attribution and defaults to 2–3 legs", () => {
  const twoLegs = buildSplitExpenseEntries(
    3294,
    [
      { mode: "cash", amount: 1500 },
      { mode: "upi", amount: 1794 },
    ],
    {
      party: "  Samartha  ",
      note: "  Stock bill  ",
      handledBy: "yash",
      personalUpi: true,
      accrualMonth: "2026-12",
    }
  );
  assert.equal(twoLegs.ok, true);
  if (twoLegs.ok) {
    assert.equal(twoLegs.entries.length, 2);
    assert.deepEqual(
      twoLegs.entries.map((entry) => entry.party),
      ["Samartha", "Samartha"]
    );
    assert.deepEqual(
      twoLegs.entries.map((entry) => entry.note),
      ["Stock bill", "Stock bill"]
    );
    assert.deepEqual(
      twoLegs.entries.map((entry) => entry.mode),
      ["cash", "upi"]
    );
    assert.deepEqual(
      twoLegs.entries.map((entry) => entry.amount),
      [1500, 1794]
    );
    assert.ok(twoLegs.entries.every((entry) => entry.type === "expense"));
    assert.ok(twoLegs.entries.every((entry) => entry.handledBy === "yash"));
    assert.ok(twoLegs.entries.every((entry) => entry.personalUpi === true));
    assert.ok(
      twoLegs.entries.every((entry) => entry.accrualMonth === "2026-12")
    );
    // No hidden split/batch field is persisted on standard payloads.
    for (const entry of twoLegs.entries) {
      assert.deepEqual(
        Object.keys(entry).sort(),
        [
          "accrualMonth",
          "amount",
          "handledBy",
          "mode",
          "note",
          "party",
          "personalUpi",
          "type",
        ]
      );
    }
  }

  const maxLegs = buildSplitExpenseEntries(
    3294.5,
    [
      { mode: "cash", amount: 1000.1 },
      { mode: "upi", amount: 1294.2 },
      { mode: "cash", amount: 1000.2 },
    ],
    { party: "Samartha" }
  );
  assert.equal(maxLegs.ok, true);
  if (maxLegs.ok) assert.equal(maxLegs.entries.length, MAX_SPLIT_EXPENSE_LEGS);

  const explicitUnassigned = buildSplitExpenseEntries(
    100,
    [
      { mode: "cash", amount: 40 },
      { mode: "upi", amount: 60 },
    ],
    { party: "Samartha", handledBy: null }
  );
  assert.equal(explicitUnassigned.ok, true);
  if (explicitUnassigned.ok) {
    assert.ok(
      explicitUnassigned.entries.every((entry) => entry.handledBy === null)
    );
  }
});

test("split 6: undo atomicity — removing a split batch deletes every leg and leaves pre-existing rows untouched", () => {
  const preExisting = [
    makeEntry("old-1", "income", "Anand Sweets", 1200, "cash"),
    makeEntry("old-2", "expense", "Dal", 500, "cash"),
    makeEntry("old-3", "expense", "Rent", 1500, "cash", {
      accrualMonth: "2026-12",
    }),
  ];
  const otherDay: DayRecord = {
    date: "2027-01-01",
    entries: [makeEntry("other-day-1", "expense", "Labour", 800, "cash")],
    openingCashOverride: null,
    cashAdded: 0,
    cashDeposited: 0,
    actualCashCount: null,
  };

  const built = buildSplitExpenseEntries(
    3294,
    [
      { mode: "cash", amount: 1500 },
      { mode: "upi", amount: 1794 },
    ],
    { party: "Samartha" }
  );
  assert.equal(built.ok, true);
  if (!built.ok) return;
  const batchEntries = built.entries.map((payload, index) =>
    entryFromSplitPayload(payload, `split-leg-${index}`)
  );

  const before = {
    ...makeStore(preExisting),
    days: {
      [DATE]: makeDay(preExisting),
      "2027-01-01": otherDay,
    },
  };

  const added = appendSplitExpenseEntries(before, DATE, batchEntries);
  assert.deepEqual(
    added.days[DATE].entries.map((entry) => entry.id),
    ["old-1", "old-2", "old-3", "split-leg-0", "split-leg-1"]
  );
  assert.deepEqual(added.days["2027-01-01"], otherDay);
  // Original store is not mutated by the atomic add.
  assert.deepEqual(
    before.days[DATE].entries.map((entry) => entry.id),
    ["old-1", "old-2", "old-3"]
  );

  const undone = removeSplitExpenseEntries(
    added,
    DATE,
    batchEntries.map((entry) => entry.id)
  );
  assert.deepEqual(
    undone.days[DATE].entries.map((entry) => entry.id),
    ["old-1", "old-2", "old-3"]
  );
  assert.deepEqual(undone.days[DATE].entries, preExisting);
  assert.deepEqual(undone.days["2027-01-01"], otherDay);

  // A repeated Undo (or an id that is already gone) is a safe no-op.
  const secondUndo = removeSplitExpenseEntries(
    undone,
    DATE,
    batchEntries.map((entry) => entry.id)
  );
  assert.equal(secondUndo, undone);
  assert.deepEqual(
    secondUndo.days[DATE].entries.map((entry) => entry.id),
    ["old-1", "old-2", "old-3"]
  );
});
