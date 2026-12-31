import assert from "node:assert/strict";
import test from "node:test";
import { buildStatementsPeriodsRail } from "@/lib/statements-rail";
import type { AvailableMonthSummary, MonthlyStatement } from "@/types/ledger";

function makeMonth(
  yearMonth: string,
  overrides: Partial<AvailableMonthSummary> = {}
): AvailableMonthSummary {
  const [year, month] = yearMonth.split("-").map(Number);
  const monthNames = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ];
  return {
    yearMonth,
    shortLabel: `${monthNames[month - 1].slice(0, 3)} ${year}`,
    fullLabel: `${monthNames[month - 1]} ${year}`,
    netProfit: 0,
    totalIncome: 0,
    totalExpenses: 0,
    activeDaysCount: 0,
    hasUdhariActivity: false,
    ...overrides,
  };
}

function makeStatement(
  overrides: Partial<MonthlyStatement> = {}
): Pick<
  MonthlyStatement,
  "mode" | "yearMonth" | "startDate" | "endDate" | "status"
> & { netProfit: number; earnedProfit?: number; activeDaysCount: number } {
  return {
    mode: "monthly",
    yearMonth: "2026-01",
    startDate: "2026-01-01",
    endDate: "2026-01-31",
    status: "mtd",
    netProfit: 0,
    activeDaysCount: 0,
    ...overrides,
  };
}

test("statements rail 1: cross-year presets stay UTC-safe with zero timezone drift", () => {
  const rail = buildStatementsPeriodsRail({
    availableMonths: [],
    todayISO: "2026-01-03",
    currentStatement: makeStatement({
      yearMonth: "2026-01",
      startDate: "2026-01-01",
      endDate: "2026-01-31",
      status: "mtd",
    }),
  });

  assert.deepEqual(
    rail.presets.map((p) => ({
      key: p.key,
      label: p.label,
      startDate: p.startDate,
      endDate: p.endDate,
      days: p.days,
      active: p.active,
    })),
    [
      {
        key: "last7",
        label: "Last 7 days",
        startDate: "2025-12-28",
        endDate: "2026-01-03",
        days: 7,
        active: false,
      },
      {
        key: "last30",
        label: "Last 30 days",
        startDate: "2025-12-05",
        endDate: "2026-01-03",
        days: 30,
        active: false,
      },
    ]
  );
});

test("statements rail 2: plain-language status labels, newest-first order, and empty viewed-month injection", () => {
  const availableMonths = [
    makeMonth("2025-12", {
      netProfit: 1250.5,
      earnedProfit: 1500,
      activeDaysCount: 4,
    }),
    makeMonth("2026-03", { netProfit: -90, activeDaysCount: 2 }),
    makeMonth("2025-11", { netProfit: 400, activeDaysCount: 1 }),
  ];

  const rail = buildStatementsPeriodsRail({
    availableMonths,
    todayISO: "2026-01-15",
    currentStatement: makeStatement({
      yearMonth: "2026-02",
      startDate: "2026-02-01",
      endDate: "2026-02-28",
      status: "upcoming",
      netProfit: 0,
      activeDaysCount: 0,
    }),
  });

  // Newest-first order, with the absent viewed month injected and active.
  assert.deepEqual(
    rail.months.map((m) => m.yearMonth),
    ["2026-03", "2026-02", "2025-12", "2025-11"]
  );

  const labels = rail.months.map((m) => m.statusLabel);
  assert.deepEqual(labels, ["Upcoming", "Upcoming", "Closed", "Closed"]);
  assert.equal(labels.includes("This month"), false);
  for (const label of labels) {
    assert.equal(label.toUpperCase().includes("MTD"), false);
  }

  const injected = rail.months.find((m) => m.yearMonth === "2026-02");
  assert.ok(injected);
  assert.equal(injected.label, "February 2026");
  assert.equal(injected.shortMonth, "Feb");
  assert.equal(injected.isEmpty, true);
  assert.equal(injected.active, true);
  assert.equal(injected.activeDaysCount, 0);
  assert.equal(injected.displayProfit, 0);

  // `earnedProfit` takes precedence over cash-basis `netProfit` so the rail
  // matches the Monthly Profit hero.
  const closed = rail.months.find((m) => m.yearMonth === "2025-12");
  assert.equal(closed?.isEmpty, false);
  assert.equal(closed?.displayProfit, 1500);
  assert.equal(closed?.shortMonth, "Dec");

  // Months without `earnedProfit` fall back to `netProfit`.
  const fallback = rail.months.find((m) => m.yearMonth === "2025-11");
  assert.equal(fallback?.displayProfit, 400);

  // Viewing the current month shows "This month" — never "MTD".
  const currentRail = buildStatementsPeriodsRail({
    availableMonths,
    todayISO: "2026-01-15",
    currentStatement: makeStatement({
      yearMonth: "2026-01",
      startDate: "2026-01-01",
      endDate: "2026-01-31",
      status: "mtd",
      netProfit: 300,
      earnedProfit: 360,
      activeDaysCount: 3,
    }),
  });
  const currentRow = currentRail.months.find(
    (m) => m.yearMonth === "2026-01"
  );
  assert.equal(currentRow?.statusLabel, "This month");
  assert.equal(currentRow?.active, true);
  assert.equal(currentRow?.displayProfit, 360);
  assert.equal(currentRow?.activeDaysCount, 3);
  for (const row of currentRail.months) {
    assert.equal(row.statusLabel.toUpperCase().includes("MTD"), false);
  }
});

test("statements rail 3: active preset detection, monthly mode, empty months, and blank todayISO", () => {
  // Custom range matching Last 7 days marks only that preset active.
  const activeRail = buildStatementsPeriodsRail({
    availableMonths: [],
    todayISO: "2026-12-31",
    currentStatement: makeStatement({
      mode: "custom",
      yearMonth: null,
      startDate: "2026-12-25",
      endDate: "2026-12-31",
      status: "custom",
    }),
  });
  assert.equal(activeRail.months.length, 0);
  assert.equal(activeRail.presets.length, 2);
  assert.deepEqual(
    activeRail.presets.map((p) => [p.key, p.active]),
    [
      ["last7", true],
      ["last30", false],
    ]
  );
  assert.equal(activeRail.presets[1].startDate, "2026-12-02");

  // Monthly mode with dates that coincide with a preset never flags a preset.
  const monthlyRail = buildStatementsPeriodsRail({
    availableMonths: [],
    todayISO: "2026-12-31",
    currentStatement: makeStatement({
      mode: "monthly",
      yearMonth: "2026-12",
      startDate: "2026-12-25",
      endDate: "2026-12-31",
      status: "mtd",
    }),
  });
  assert.deepEqual(
    monthlyRail.presets.map((p) => p.active),
    [false, false]
  );
  assert.equal(monthlyRail.months.length, 1);
  assert.equal(monthlyRail.months[0].yearMonth, "2026-12");
  assert.equal(monthlyRail.months[0].statusLabel, "This month");

  // Matching Last 30 days marks only last30 active.
  const last30Rail = buildStatementsPeriodsRail({
    availableMonths: [],
    todayISO: "2026-12-31",
    currentStatement: makeStatement({
      mode: "custom",
      yearMonth: null,
      startDate: "2026-12-02",
      endDate: "2026-12-31",
      status: "custom",
    }),
  });
  assert.deepEqual(
    last30Rail.presets.map((p) => p.active),
    [false, true]
  );

  // Blank or malformed todayISO omits presets safely without crashing.
  for (const badToday of ["", "   ", "not-a-date", "2026-02-31"]) {
    const rail = buildStatementsPeriodsRail({
      availableMonths: [],
      todayISO: badToday,
      currentStatement: makeStatement({
        mode: "monthly",
        yearMonth: "2026-01",
        startDate: "2026-01-01",
        endDate: "2026-01-31",
        status: "mtd",
      }),
    });
    assert.deepEqual(rail.presets, []);
    assert.equal(rail.months.length, 1);
    assert.equal(rail.months[0].yearMonth, "2026-01");
    assert.equal(rail.months[0].statusLabel, "This month");
    assert.equal(rail.months[0].statusLabel.toUpperCase().includes("MTD"), false);
  }
});

test("statements rail 4: Udhari-only month is never empty and keeps its accrual profit", () => {
  const viewedRail = buildStatementsPeriodsRail({
    availableMonths: [
      makeMonth("2026-02", {
        activeDaysCount: 0,
        netProfit: 0,
        earnedProfit: 450,
        hasUdhariActivity: true,
      }),
    ],
    todayISO: "2026-02-15",
    currentStatement: makeStatement({
      yearMonth: "2026-02",
      startDate: "2026-02-01",
      endDate: "2026-02-28",
      status: "mtd",
      netProfit: 0,
      earnedProfit: 450,
      activeDaysCount: 0,
      udhariOrderCount: 2,
      udhariPaymentCount: 1,
    }),
  });
  const viewedRow = viewedRail.months.find((m) => m.yearMonth === "2026-02");
  assert.equal(viewedRow?.hasUdhariActivity, true);
  assert.equal(viewedRow?.isEmpty, false);
  assert.equal(viewedRow?.displayProfit, 450);

  // Even a Udhari-only historical month with zero profit never reads `—`.
  const historyRail = buildStatementsPeriodsRail({
    availableMonths: [
      makeMonth("2026-01", {
        activeDaysCount: 0,
        netProfit: 0,
        earnedProfit: 0,
        hasUdhariActivity: true,
      }),
    ],
    todayISO: "2026-02-15",
    currentStatement: makeStatement({
      yearMonth: "2026-02",
      startDate: "2026-02-01",
      endDate: "2026-02-28",
      status: "mtd",
    }),
  });
  const historyRow = historyRail.months.find((m) => m.yearMonth === "2026-01");
  assert.equal(historyRow?.hasUdhariActivity, true);
  assert.equal(historyRow?.isEmpty, false);
});
