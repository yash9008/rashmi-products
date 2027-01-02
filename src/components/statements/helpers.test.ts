import assert from "node:assert/strict";
import test from "node:test";
import { computeMonthlyStatement } from "@/lib/accounting";
import { collectUdhariPartyKeys, toPaise } from "@/lib/party-channels";
import { computeUdhariPaymentMonthAttributions } from "@/lib/udhari";
import {
  buildCashBoxWalkParts,
  buildCumulativeSeries,
  buildDonutShares,
  buildDualToneShares,
  buildEarnedIncomeSplit,
  buildEarnedSplitParts,
  buildProfitBridge,
  buildReceivedPartyUdhariCues,
  buildReceivedProfitGapCues,
  computeIncomeChannelSplit,
  deriveIncomeChannelRows,
  formatStatementHeaderCue,
  formatStatementPeriodCue,
  getCarriedClosingCash,
  scopedBreakdown,
  safeSharePercent,
  type ChannelScope,
} from "./helpers";
import type {
  DayRecord,
  GroupedTotal,
  LedgerEntry,
  LedgerStore,
  MonthlyStatement,
  UdhariOrder,
  UdhariPayment,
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

/* ------------------- Wholesale / Direct channel split ------------------- */

function makeChannelRow(
  name: string,
  total: number,
  cashTotal: number,
  upiTotal: number,
  count = 1
): GroupedTotal {
  return { name, total, cashTotal, upiTotal, count, sharePercent: 0 };
}

test("E: channel split conserves 2-decimal income exactly (no rounding drift)", () => {
  const rows = [
    makeChannelRow("Anand Sweets (आनंद)", 1250.55, 1250.55, 0, 2),
    makeChannelRow("Khedekar", 800.1, 800.1, 0), // Udhari customer
    makeChannelRow("Walk-in Cash", 3540.45, 3540.45, 0, 3),
    makeChannelRow("Walk-in UPI", 999.99, 0, 999.99, 4),
    makeChannelRow("समर्थ", 200, 200, 0),
  ];

  const split = computeIncomeChannelSplit(rows, { mai: "direct" }, ["khedekar"]);

  // Paise conservation is exact: this is the invariant the UI can foot.
  assert.equal(
    split.wholesale.totalPaise + split.direct.totalPaise,
    split.totalPaise
  );
  assert.equal(split.totalPaise, 679109);
  assert.equal(split.wholesale.totalPaise, 205065); // Anand + Khedekar
  assert.equal(split.direct.totalPaise, 474044); // Walk-ins + समर्थ
  assert.equal(
    Math.round((split.wholesale.total + split.direct.total) * 100) / 100,
    split.total
  );

  // Rows keep their amounts verbatim; only `channel` is added.
  assert.deepEqual(
    split.rows.map((r) => [r.name, r.total, r.channel]),
    [
      ["Anand Sweets (आनंद)", 1250.55, "wholesale"],
      ["Khedekar", 800.1, "wholesale"],
      ["Walk-in Cash", 3540.45, "direct"],
      ["Walk-in UPI", 999.99, "direct"],
      ["समर्थ", 200, "direct"],
    ]
  );
  assert.equal(split.wholesale.count, 3);
  assert.equal(split.direct.count, 8);
  assert.equal(split.wholesale.label, "Shop");
  assert.equal(split.direct.label, "Direct");
  assert.ok(Math.abs(split.wholesale.sharePercent + split.direct.sharePercent - 100) < 1e-9);
});

test("E: split foots against a real statement without moving any accounting figure", () => {
  const entries: LedgerEntry[] = [
    {
      id: "e1",
      type: "income",
      party: "Anand Sweets (आनंद)",
      amount: 880,
      mode: "cash",
      createdAt: "2026-12-02T10:00:00.000Z",
    },
    // Legacy unnamed cash/UPI rows become Walk-in Cash / Walk-in UPI.
    { id: "e2", type: "income", party: "", amount: 3540, mode: "cash", createdAt: "2026-12-02T10:01:00.000Z" },
    { id: "e3", type: "income", party: "", amount: 200, mode: "upi", createdAt: "2026-12-02T10:02:00.000Z" },
    // Linked Udhari collection: an income entry that must not double-count.
    {
      id: "e4",
      type: "income",
      party: "Khedekar",
      amount: 500,
      mode: "cash",
      udhariPaymentId: "pay-1",
      createdAt: "2026-12-02T10:03:00.000Z",
    },
    { id: "e5", type: "expense", party: "भाडे", amount: 1300, mode: "cash", createdAt: "2026-12-02T10:04:00.000Z" },
  ];
  const day: DayRecord = makeRecord(entries);
  day.date = "2026-12-02";
  const store: LedgerStore = {
    version: 1,
    cashBoxMode: "continuous",
    days: { "2026-12-02": day },
    knownIncomeParties: [],
    knownExpenseLabels: [],
    products: [],
    udhariOrders: [
      {
        id: "o1",
        date: "2026-12-01",
        customer: "Khedekar",
        productName: "Puranpoli",
        quantity: 2,
        unit: "pkt",
        unitRate: 250,
        amount: 500,
        createdAt: "2026-12-01T10:00:00.000Z",
      },
    ],
    udhariPayments: [
      {
        id: "pay-1",
        date: "2026-12-02",
        customer: "Khedekar",
        amount: 500,
        mode: "cash",
        ledgerEntryId: "e4",
        createdAt: "2026-12-02T10:03:00.000Z",
      },
    ],
    knownUdhariCustomers: ["Khedekar"],
    partyChannels: { mai: "direct" },
  };

  const statement = computeMonthlyStatement("2026-12", store, "2026-12-13");
  const udhariKeys = collectUdhariPartyKeys(store);
  const split = computeIncomeChannelSplit(
    statement.incomeByParty,
    store.partyChannels,
    udhariKeys
  );

  assert.equal(split.totalPaise, toPaise(statement.totalIncome));
  assert.equal(toPaise(split.wholesale.total), 138000); // Anand + Khedekar
  assert.equal(toPaise(split.direct.total), 374000); // Walk-in Cash + UPI
  assert.equal(split.wholesale.total + split.direct.total, statement.totalIncome);

  // Accounting figures are untouched by the derivation (byte-for-byte).
  assert.equal(statement.totalIncome, 5120);
  assert.equal(statement.cashIncome, 4920);
  assert.equal(statement.upiIncome, 200);
  assert.equal(statement.totalExpenses, 1300);
  assert.equal(statement.netProfit, 3820);
  assert.equal(statement.earnedProfit, 3820); // 3820 − 500 linked + 500 billed
  assert.equal(statement.closingCash, 3620); // cash box: 4,920 in − 1,300 out

  // Cash-scoped breakdown foots the same way.
  const cashRows = scopedBreakdown(
    statement.incomeByParty,
    "cash",
    statement.cashIncome
  );
  const cashSplit = computeIncomeChannelSplit(
    cashRows,
    store.partyChannels,
    udhariKeys
  );
  assert.equal(cashSplit.totalPaise, toPaise(statement.cashIncome));
  assert.equal(
    cashSplit.wholesale.totalPaise + cashSplit.direct.totalPaise,
    cashSplit.totalPaise
  );

  // Channel tagging is derived only; the accounting rows are not mutated.
  const tagged = deriveIncomeChannelRows(statement.incomeByParty, undefined, udhariKeys);
  assert.equal(tagged.find((r) => r.name === "Khedekar")?.channel, "wholesale");
  assert.equal(tagged.find((r) => r.name === "Walk-in UPI")?.channel, "direct");
  assert.equal("channel" in statement.incomeByParty[0], false);
});

/* ------------------- Readable redesign pure helpers ------------------ */

test("F: prior-month Udhari carry-forward never conflates with this period's Udhari change", () => {
  // Prior months left ₹80,000 pending across all customers; THIS period billed
  // ₹10,000 and collected ₹4,000 of older Udhari through cash.
  const statement = {
    startDate: "2026-12-01",
    endDate: "2026-12-31",
    asOfDate: "2026-12-18",
    status: "mtd" as const,
    cashIncome: 54000, // includes the ₹4,000 linked collection
    upiIncome: 10000,
    earnedIncome: 70000, // 54,000 + 10,000 − 4,000 linked + 10,000 billed
    udhariBilledThisMonth: 10000,
    linkedUdhariCollectedThisMonth: 4000,
    totalOutstandingUdhari: 80000, // cumulative across all time
    netProfit: 50000, // totalIncome 64,000 − expenses 14,000
    earnedProfit: 56000, // 50,000 + 10,000 − 4,000
  };
  const daysByDate = {
    "2026-12-05": makeRecord([
      makeEntry("linked-cash", 4000, { udhariPaymentId: "pay-prior" }),
    ]),
  };

  const split = buildEarnedIncomeSplit(statement, daysByDate);
  assert.equal(split.cash, 50000);
  assert.equal(split.upi, 10000);
  assert.equal(split.udhari, 10000);
  assert.equal(split.total, 70000);
  assert.notEqual(
    split.udhari,
    statement.totalOutstandingUdhari,
    "sales split uses billed-this-period, never cumulative pending"
  );

  const parts = buildEarnedSplitParts(split);
  assert.deepEqual(
    parts.map((p) => [p.label, p.amount]),
    [
      ["Cash", 50000],
      ["UPI", 10000],
      ["Udhari", 10000],
    ]
  );
  assert.equal(
    parts.reduce((sum, p) => sum + p.amount, 0),
    split.total,
    "sales subline foots to total sales"
  );

  // This period's net Udhari change (Earned Profit − Net Profit) is
  // billed − linked = ₹6,000, completely separate from ₹80,000 pending.
  assert.equal(statement.earnedProfit - statement.netProfit, 6000);
  assert.equal(
    statement.udhariBilledThisMonth -
      statement.linkedUdhariCollectedThisMonth,
    6000
  );
  assert.notEqual(
    statement.totalOutstandingUdhari,
    statement.earnedProfit - statement.netProfit
  );

  const bridge = buildProfitBridge(statement);
  assert.equal(bridge.paidLinked, 4000);
  assert.equal(
    bridge.cashProfit + bridge.billed - bridge.paidLinked,
    bridge.earnedProfit
  );
});

test("G: cash box walk includes Float/Deposited only when non-zero and handles zero/negative cash", () => {
  const plain = buildCashBoxWalkParts({
    openingCash: 1000,
    cashIncome: 5000,
    cashExpenses: 8000,
    totalCashAdded: 0,
    totalCashDeposited: 0,
  });
  assert.deepEqual(
    plain.map((p) => [p.key, p.operator, p.amount]),
    [
      ["opening", "", 1000],
      ["cashIn", "+", 5000],
      ["cashOut", "−", 8000],
    ]
  );

  const withAdjustments = buildCashBoxWalkParts({
    openingCash: 2000,
    cashIncome: 3000,
    cashExpenses: 1000,
    totalCashAdded: 1500,
    totalCashDeposited: 2500,
  });
  assert.deepEqual(
    withAdjustments.map((p) => [p.key, p.operator, p.amount]),
    [
      ["opening", "", 2000],
      ["cashIn", "+", 3000],
      ["cashOut", "−", 1000],
      ["float", "+", 1500],
      ["deposited", "−", 2500],
    ]
  );

  // Shortfall (negative closing cash) keeps a clean three-term walk that
  // still foots: Opening 500 + Cash In 1,000 − Cash Out 4,000 = −2,500.
  const shortfall = buildCashBoxWalkParts({
    openingCash: 500,
    cashIncome: 1000,
    cashExpenses: 4000,
    totalCashAdded: 0,
    totalCashDeposited: 0,
  });
  assert.equal(shortfall.length, 3, "no Float/Deposited terms when zero");
  const shortfallClosing = shortfall.reduce(
    (sum, part) =>
      part.operator === "−" ? sum - part.amount : sum + part.amount,
    0
  );
  assert.equal(shortfallClosing, -2500);

  // Zero / negative opening is preserved exactly (rendered with true minus).
  const zeroClosing = buildCashBoxWalkParts({
    openingCash: -250,
    cashIncome: 250,
    cashExpenses: 0,
    totalCashAdded: 0,
    totalCashDeposited: 0,
  });
  assert.equal(zeroClosing[0]?.amount, -250);
  assert.deepEqual(
    zeroClosing.map((p) => p.operator),
    ["", "+", "−"]
  );
  assert.equal(
    zeroClosing.reduce(
      (sum, part) =>
        part.operator === "−" ? sum - part.amount : sum + part.amount,
      0
    ),
    0
  );
});

test("H: period cues stay plain-language (never MTD) for MTD, closed, custom and empty months", () => {
  const mtd = {
    status: "mtd" as const,
    startDate: "2026-12-01",
    endDate: "2026-12-31",
    asOfDate: "2026-12-18",
  };
  assert.equal(formatStatementPeriodCue(mtd), "1–18 Dec");
  assert.equal(formatStatementHeaderCue(mtd), "1–18 Dec · 18 days");

  const closed = {
    status: "closed" as const,
    startDate: "2026-11-01",
    endDate: "2026-11-30",
    asOfDate: "2026-11-30",
  };
  assert.equal(formatStatementPeriodCue(closed), "Full month");
  assert.equal(formatStatementHeaderCue(closed), "Full month · 30 days");

  const singleDay = {
    status: "custom" as const,
    startDate: "2026-12-18",
    endDate: "2026-12-18",
    asOfDate: "2026-12-18",
  };
  assert.equal(formatStatementPeriodCue(singleDay), "18 Dec");
  assert.equal(formatStatementHeaderCue(singleDay), "18 Dec · 1 day");

  const crossMonth = {
    status: "custom" as const,
    startDate: "2026-11-28",
    endDate: "2026-12-03",
    asOfDate: "2026-12-03",
  };
  assert.equal(formatStatementPeriodCue(crossMonth), "28 Nov–3 Dec");
  assert.equal(
    formatStatementHeaderCue(crossMonth),
    "28 Nov–3 Dec · 6 days"
  );

  // 0-active-day empty months report the honest period instead of breaking.
  const emptyClosed = { ...closed, activeDaysCount: 0 };
  assert.equal(formatStatementPeriodCue(emptyClosed), "Full month");
  assert.equal(formatStatementHeaderCue(emptyClosed), "Full month · 30 days");
  const emptyMtd = { ...mtd, activeDaysCount: 0 };
  assert.equal(formatStatementPeriodCue(emptyMtd), "1–18 Dec");
  assert.equal(formatStatementHeaderCue(emptyMtd), "1–18 Dec · 18 days");

  const upcoming = {
    status: "upcoming" as const,
    startDate: "2027-01-01",
    endDate: "2027-01-31",
    asOfDate: "2027-01-31",
  };
  const allCues = [
    mtd,
    closed,
    singleDay,
    crossMonth,
    emptyClosed,
    emptyMtd,
    upcoming,
  ].map((s) => `${formatStatementPeriodCue(s)} ${formatStatementHeaderCue(s)}`);
  for (const cue of allCues) {
    assert.ok(
      !/\bMTD\b/i.test(cue),
      `period cue must not emit MTD jargon: "${cue}"`
    );
  }
});

/* --------------------- Received-Profit gap cues -------------------------- */

test("Received-profit cues: uses linked collection (never payments-based) and names both Udhari and expense timing", () => {
  const paymentsBased = { udhariCollectedThisMonth: 9999 };
  const statement = {
    ...paymentsBased,
    yearMonth: "2027-01",
    startDate: "2027-01-01",
    endDate: "2027-01-31",
    udhariBilledThisMonth: 5775,
    linkedUdhariCollectedThisMonth: 2500,
    accrualExpensesExcluded: 1000,
    accrualExpensesIncluded: 0,
    netProfit: 10000,
    earnedProfit: 14275,
  };
  const cues = buildReceivedProfitGapCues(statement);
  assert.deepEqual(cues, [
    {
      key: "udhari",
      text: "₹3,275 net Jan Udhari yet to come in",
      tone: "udhari",
    },
    {
      key: "expense-timing",
      text: "₹1,000 other-month expenses paid this month",
      tone: "muted",
    },
  ]);
  // The payments-based total (₹9,999) is never used for the gap wording.
  assert.ok(!cues.some((cue) => cue.text.includes("9,999")));
  assert.ok(!cues.some((cue) => cue.text.includes("4,224")));

  // Both cue deltas sum exactly to Earned Profit − Net Profit.
  const udhariDelta = statement.udhariBilledThisMonth - statement.linkedUdhariCollectedThisMonth;
  const expenseTimingDelta =
    statement.accrualExpensesExcluded - statement.accrualExpensesIncluded;
  assert.equal(
    udhariDelta + expenseTimingDelta,
    statement.earnedProfit - statement.netProfit
  );
});

test("Received-profit cues: over-collected wording covers older dues / advances", () => {
  const statement = {
    yearMonth: "2027-01",
    startDate: "2027-01-01",
    endDate: "2027-01-31",
    udhariBilledThisMonth: 1000,
    linkedUdhariCollectedThisMonth: 2500,
    accrualExpensesExcluded: 0,
    accrualExpensesIncluded: 0,
    netProfit: 5000,
    earnedProfit: 3500,
  };
  const cues = buildReceivedProfitGapCues(statement);
  assert.deepEqual(cues, [
    {
      key: "udhari",
      text: "Includes ₹1,500 more collected than billed (older dues / advances)",
      tone: "income",
    },
  ]);
  assert.equal(
    (statement.udhariBilledThisMonth -
      statement.linkedUdhariCollectedThisMonth) +
      (statement.accrualExpensesExcluded -
        statement.accrualExpensesIncluded),
    statement.earnedProfit - statement.netProfit
  );
});

test("Received-profit cues: expenses paid in another month use timing wording and never blame Udhari", () => {
  const statement = {
    yearMonth: "2027-01",
    startDate: "2027-01-01",
    endDate: "2027-01-31",
    udhariBilledThisMonth: 0,
    linkedUdhariCollectedThisMonth: 0,
    accrualExpensesExcluded: 0,
    accrualExpensesIncluded: 700,
    netProfit: 5000,
    earnedProfit: 4300,
  };
  const cues = buildReceivedProfitGapCues(statement);
  assert.deepEqual(cues, [
    {
      key: "expense-timing",
      text: "₹700 this month's expenses paid in another month",
      tone: "muted",
    },
  ]);
  assert.equal(cues.some((cue) => cue.key === "udhari"), false);
});

/* ----------------------- Statements CA alignment -------------------------- */

function makeDatedRecord(
  date: string,
  entries: LedgerEntry[] = []
): DayRecord {
  return {
    date,
    entries,
    openingCashOverride: null,
    cashAdded: 0,
    cashDeposited: 0,
    actualCashCount: null,
  };
}

function makeDatedStore(days: DayRecord[]): LedgerStore {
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

test("Cumulative Earned Profit endpoint matches statement.earnedProfit with For-month accrual", () => {
  const store = makeDatedStore([
    makeDatedRecord("2026-12-05", [
      makeEntry("inc-dec", 150000, { party: "Dec sale" }),
    ]),
    makeDatedRecord("2027-01-03", [
      makeEntry("rent-jan-for-dec", 90000, {
        type: "expense",
        party: "Rent",
        mode: "cash",
        accrualMonth: "2026-12",
      }),
    ]),
    makeDatedRecord("2027-01-05", [
      makeEntry("inc-jan", 100000, { party: "Jan sale" }),
    ]),
  ]);

  const dec = computeMonthlyStatement("2026-12", store, "2027-02-15");
  const jan = computeMonthlyStatement("2027-01", store, "2027-02-15");
  assert.equal(dec.earnedProfit, 60000);
  assert.equal(dec.accrualExpensesIncluded, 90000);
  assert.equal(jan.earnedProfit, 100000);
  assert.equal(jan.accrualExpensesExcluded, 90000);

  for (const statement of [dec, jan]) {
    const series = buildCumulativeSeries(
      statement.days,
      store.days,
      store.udhariOrders ?? [],
      "all",
      {
        mode: statement.mode,
        yearMonth: statement.yearMonth,
        excludedItems: statement.accrualExcludedItems,
        includedTotal: statement.accrualExpensesIncluded,
      }
    );
    const last = series[series.length - 1];
    assert.equal(
      last.earnedCumulative,
      statement.earnedProfit,
      `${statement.yearMonth} cumulative earned endpoint must equal earnedProfit`
    );
  }
});

test("Received party Udhari cues: pure prior-month collection vs mixed current sale", () => {
  const orders: UdhariOrder[] = [
    {
      id: "o-dec-aarekar",
      date: "2026-12-18",
      customer: "aarekar",
      productName: "Puranpoli",
      quantity: 1,
      unit: "pkt",
      unitRate: 4625,
      amount: 4625,
      createdAt: "2026-12-18T10:00:00.000Z",
    },
    {
      id: "o-dec-anand",
      date: "2026-12-10",
      customer: "Anand",
      productName: "Puranpoli",
      quantity: 1,
      unit: "pkt",
      unitRate: 2000,
      amount: 2000,
      createdAt: "2026-12-10T10:00:00.000Z",
    },
  ];
  const payments: UdhariPayment[] = [
    {
      id: "pay-aarekar",
      date: "2027-01-05",
      customer: "aarekar",
      amount: 4625,
      mode: "upi",
      ledgerEntryId: "e-aarekar",
      createdAt: "2027-01-05T10:00:00.000Z",
    },
    {
      id: "pay-anand",
      date: "2027-01-06",
      customer: "Anand",
      amount: 2000,
      mode: "cash",
      ledgerEntryId: "e-anand-udhari",
      createdAt: "2027-01-06T10:00:00.000Z",
    },
  ];
  const attributions = computeUdhariPaymentMonthAttributions(orders, payments);
  const daysByDate: Record<string, DayRecord> = {
    "2027-01-05": makeDatedRecord("2027-01-05", [
      makeEntry("e-aarekar", 4625, {
        party: "aarekar",
        mode: "upi",
        udhariPaymentId: "pay-aarekar",
      }),
    ]),
    "2027-01-06": makeDatedRecord("2027-01-06", [
      makeEntry("e-anand-sale", 5000, { party: "Anand", mode: "cash" }),
      makeEntry("e-anand-udhari", 2000, {
        party: "Anand",
        mode: "cash",
        udhariPaymentId: "pay-anand",
      }),
    ]),
  };

  const cues = buildReceivedPartyUdhariCues(
    daysByDate,
    "2027-01-01",
    "2027-01-31",
    attributions,
    "all"
  );
  const aarekar = cues.get("aarekar");
  assert.equal(aarekar?.kind, "full");
  assert.equal(aarekar?.priorMonthAmount, 4625);
  assert.equal(aarekar?.label, "For Dec Udhari");

  const anand = cues.get("anand");
  assert.equal(anand?.kind, "partial");
  assert.equal(anand?.priorMonthAmount, 2000);
  assert.equal(anand?.label, "incl. ₹2,000 For Dec Udhari");
});
