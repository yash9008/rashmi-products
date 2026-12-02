import {
  type AvailableMonthSummary,
  type DayRecord,
  type DaySummary,
  type GroupedTotal,
  type LedgerStore,
  type MonthlyStatement,
  type StatementMoMComparison,
} from "@/types/ledger";
import {
  formatMonthNameShort,
  formatMonthShort,
  formatMonthYear,
  getCurrentYearMonth,
  getDateRange,
  getMonthDateBounds,
  getTodayISO,
  getYearMonth,
  shiftYearMonth,
} from "@/lib/format";
import {
  computeUdhariCustomerSummaries,
  computeUdhariTotals,
} from "@/lib/udhari";

export function createBlankDayRecord(date: string): DayRecord {
  return {
    date,
    entries: [],
    openingCashOverride: null,
    cashAdded: 0,
    cashDeposited: 0,
    actualCashCount: null,
  };
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

function dayHasData(day: DayRecord | undefined): boolean {
  if (!day) return false;
  return (
    day.entries.length > 0 ||
    day.openingCashOverride !== null ||
    day.cashAdded !== 0 ||
    (day.cashDeposited ?? 0) !== 0 ||
    day.actualCashCount !== null
  );
}

/**
 * Compute daily business flow (resets fresh at ₹0 daily) and physical cash in hand
 * iteratively across sorted active dates so continuous carry-forward stays exact.
 */
export function computeAllDaySummaries(
  store: LedgerStore,
  includeDate?: string
): Record<string, DaySummary> {
  const dateSet = new Set<string>(
    Object.keys(store.days).filter((d) => dayHasData(store.days[d]))
  );
  if (includeDate) {
    dateSet.add(includeDate);
  }
  const sortedDates = Array.from(dateSet).sort();
  const result: Record<string, DaySummary> = {};

  let lastClosingCash: number | null = null;
  let lastRecordedDate: string | null = null;

  for (const date of sortedDates) {
    const day = store.days[date] ?? createBlankDayRecord(date);

    let openingCash = 0;
    let openingSource: DaySummary["openingSource"] = "zero";
    let carriedFromDate: string | null = null;

    if (day.openingCashOverride !== null && Number.isFinite(day.openingCashOverride)) {
      openingCash = roundMoney(day.openingCashOverride);
      openingSource = "manual";
    } else if (store.cashBoxMode === "continuous" && lastClosingCash !== null) {
      openingCash = roundMoney(lastClosingCash);
      openingSource = "carried";
      carriedFromDate = lastRecordedDate;
    }

    let cashIncome = 0;
    let upiIncome = 0;
    let cashExpenses = 0;
    let upiExpenses = 0;
    let incomeCount = 0;
    let expenseCount = 0;

    for (const entry of day.entries) {
      const amt = Number.isFinite(entry.amount) ? entry.amount : 0;
      if (entry.type === "income") {
        incomeCount += 1;
        if (entry.mode === "upi") upiIncome += amt;
        else cashIncome += amt;
      } else {
        expenseCount += 1;
        if (entry.mode === "upi") upiExpenses += amt;
        else cashExpenses += amt;
      }
    }

    cashIncome = roundMoney(cashIncome);
    upiIncome = roundMoney(upiIncome);
    const totalIncome = roundMoney(cashIncome + upiIncome);

    cashExpenses = roundMoney(cashExpenses);
    upiExpenses = roundMoney(upiExpenses);
    const totalExpenses = roundMoney(cashExpenses + upiExpenses);

    // Today's Net always reflects only today's business flow (never includes opening cash, float, or deposits).
    const dayNet = roundMoney(totalIncome - totalExpenses);

    const cashAdded = roundMoney(Number.isFinite(day.cashAdded) ? day.cashAdded : 0);
    const cashDeposited = roundMoney(
      Number.isFinite(day.cashDeposited) ? day.cashDeposited : 0
    );
    // Physical cash in hand = Opening + Cash Added - Cash Deposited + Cash Income - Cash Expenses.
    const closingCash = roundMoney(
      openingCash + cashAdded - cashDeposited + cashIncome - cashExpenses
    );

    const hasCashShortfall = closingCash < 0;
    const cashShortfallAmount = hasCashShortfall ? roundMoney(Math.abs(closingCash)) : 0;

    const actualCashCount =
      day.actualCashCount !== null && Number.isFinite(day.actualCashCount)
        ? roundMoney(day.actualCashCount)
        : null;
    const countVariance =
      actualCashCount !== null ? roundMoney(actualCashCount - closingCash) : null;

    result[date] = {
      date,
      openingCash,
      openingSource,
      carriedFromDate,
      cashAdded,
      cashDeposited,
      cashIncome,
      upiIncome,
      totalIncome,
      cashExpenses,
      upiExpenses,
      totalExpenses,
      dayNet,
      closingCash,
      hasCashShortfall,
      cashShortfallAmount,
      actualCashCount,
      countVariance,
      incomeCount,
      expenseCount,
    };

    if (dayHasData(store.days[date])) {
      lastClosingCash = closingCash;
      lastRecordedDate = date;
    }
  }

  return result;
}

export function computeDaySummary(date: string, store: LedgerStore): DaySummary {
  const summaries = computeAllDaySummaries(store, date);
  return summaries[date];
}

function computePercentDelta(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous <= 0) {
    return null;
  }
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

function buildGroupedTotals(
  map: Map<string, { total: number; cashTotal: number; upiTotal: number; count: number }>,
  grandTotal: number,
  prevMap?: Map<string, number>
): GroupedTotal[] {
  return Array.from(map.entries())
    .map(([name, stats]) => {
      const total = roundMoney(stats.total);
      const prevTotal = prevMap?.get(name);
      const hasPrev = typeof prevTotal === "number" && Number.isFinite(prevTotal);
      return {
        name,
        total,
        cashTotal: roundMoney(stats.cashTotal),
        upiTotal: roundMoney(stats.upiTotal),
        count: stats.count,
        sharePercent: grandTotal > 0 ? Math.round((stats.total / grandTotal) * 1000) / 10 : 0,
        ...(hasPrev
          ? {
              prevMonthTotal: roundMoney(prevTotal),
              deltaAmount: roundMoney(total - prevTotal),
              deltaPercent: computePercentDelta(total, prevTotal),
            }
          : {}),
      };
    })
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
}

function synthesizeEmptyDaySummary(
  date: string,
  openingCash: number,
  openingSource: DaySummary["openingSource"],
  carriedFromDate: string | null
): DaySummary {
  const roundedOpening = roundMoney(openingCash);
  const hasCashShortfall = roundedOpening < 0;
  return {
    date,
    openingCash: roundedOpening,
    openingSource,
    carriedFromDate,
    cashAdded: 0,
    cashDeposited: 0,
    cashIncome: 0,
    upiIncome: 0,
    totalIncome: 0,
    cashExpenses: 0,
    upiExpenses: 0,
    totalExpenses: 0,
    dayNet: 0,
    closingCash: roundedOpening,
    hasCashShortfall,
    cashShortfallAmount: hasCashShortfall ? roundMoney(Math.abs(roundedOpening)) : 0,
    actualCashCount: null,
    countVariance: null,
    incomeCount: 0,
    expenseCount: 0,
  };
}

function getTotalOutstandingUdhari(store: LedgerStore): number {
  const customerSummaries = computeUdhariCustomerSummaries(
    store.udhariOrders ?? [],
    store.udhariPayments ?? []
  );
  return computeUdhariTotals(customerSummaries).totalPending;
}

interface BuildStatementRangeArgs {
  mode: "monthly" | "custom";
  yearMonth: string | null;
  startDate: string;
  endDate: string;
  status: MonthlyStatement["status"];
  asOfDate: string;
  store: LedgerStore;
  allSummaries: Record<string, DaySummary>;
  totalOutstandingUdhari: number;
  prevPartyMap?: Map<string, number>;
}

function buildStatementRange({
  mode,
  yearMonth,
  startDate,
  endDate,
  status,
  asOfDate,
  store,
  allSummaries,
  totalOutstandingUdhari,
  prevPartyMap,
}: BuildStatementRangeArgs): MonthlyStatement {
  const normalizedStart = startDate <= endDate ? startDate : endDate;
  const normalizedEnd = startDate <= endDate ? endDate : startDate;
  const datesInRange = getDateRange(normalizedStart, normalizedEnd);

  const recordedDatesSorted = Object.keys(allSummaries).sort();
  let runningClosingCash: number | null = null;
  let runningLastDate: string | null = null;

  if (store.cashBoxMode === "continuous") {
    for (let i = recordedDatesSorted.length - 1; i >= 0; i -= 1) {
      const d = recordedDatesSorted[i];
      if (d < normalizedStart) {
        runningClosingCash = allSummaries[d].closingCash;
        runningLastDate = d;
        break;
      }
    }
  }

  const days: DaySummary[] = [];
  const recordedDays: DaySummary[] = [];
  let activeDaysCount = 0;
  let bestDay: DaySummary | null = null;

  let cashIncome = 0;
  let upiIncome = 0;
  let cashExpenses = 0;
  let upiExpenses = 0;
  let totalCashAdded = 0;
  let totalCashDeposited = 0;

  const incomeMap = new Map<
    string,
    { total: number; cashTotal: number; upiTotal: number; count: number }
  >();
  const expenseMap = new Map<
    string,
    { total: number; cashTotal: number; upiTotal: number; count: number }
  >();

  for (const date of datesInRange) {
    const dayRecord = store.days[date];
    const hasData = dayHasData(dayRecord);
    const existingSummary = allSummaries[date];

    const summary = existingSummary
      ? existingSummary
      : store.cashBoxMode === "continuous" && runningClosingCash !== null
        ? synthesizeEmptyDaySummary(date, runningClosingCash, "carried", runningLastDate)
        : synthesizeEmptyDaySummary(date, 0, "zero", null);

    days.push(summary);

    if (hasData) {
      recordedDays.push(summary);
      if (store.cashBoxMode === "continuous") {
        runningClosingCash = summary.closingCash;
        runningLastDate = date;
      }
    }

    if (summary.incomeCount > 0 || summary.expenseCount > 0) {
      activeDaysCount += 1;
      if (
        !bestDay ||
        summary.dayNet > bestDay.dayNet ||
        (summary.dayNet === bestDay.dayNet && summary.totalIncome > bestDay.totalIncome)
      ) {
        bestDay = summary;
      }
    }

    cashIncome += summary.cashIncome;
    upiIncome += summary.upiIncome;
    cashExpenses += summary.cashExpenses;
    upiExpenses += summary.upiExpenses;
    totalCashAdded += summary.cashAdded;
    totalCashDeposited += summary.cashDeposited;

    if (dayRecord) {
      for (const entry of dayRecord.entries) {
        const label =
          entry.party.trim() ||
          (entry.type === "income" ? "Walk-in Cash" : "Unnamed Expense");
        const targetMap = entry.type === "income" ? incomeMap : expenseMap;
        const current = targetMap.get(label) ?? {
          total: 0,
          cashTotal: 0,
          upiTotal: 0,
          count: 0,
        };
        const amt = Number.isFinite(entry.amount) ? entry.amount : 0;
        current.total += amt;
        if (entry.mode === "upi") current.upiTotal += amt;
        else current.cashTotal += amt;
        current.count += 1;
        targetMap.set(label, current);
      }
    }
  }

  const roundedCashIncome = roundMoney(cashIncome);
  const roundedUpiIncome = roundMoney(upiIncome);
  const totalIncome = roundMoney(roundedCashIncome + roundedUpiIncome);

  const roundedCashExpenses = roundMoney(cashExpenses);
  const roundedUpiExpenses = roundMoney(upiExpenses);
  const totalExpenses = roundMoney(roundedCashExpenses + roundedUpiExpenses);

  const netProfit = roundMoney(totalIncome - totalExpenses);
  const profitMarginPercent =
    totalIncome > 0 ? Math.round((netProfit / totalIncome) * 1000) / 10 : null;
  const avgDailyIncome =
    activeDaysCount > 0 ? roundMoney(totalIncome / activeDaysCount) : 0;

  const roundedCashAdded = roundMoney(totalCashAdded);
  const roundedCashDeposited = roundMoney(totalCashDeposited);

  const openingCash = days.length > 0 ? days[0].openingCash : 0;
  const closingCash =
    days.length > 0
      ? store.cashBoxMode === "continuous"
        ? days[days.length - 1].closingCash
        : roundMoney(
            days.reduce((sum, d) => sum + d.openingCash, 0) +
              roundedCashAdded -
              roundedCashDeposited +
              roundedCashIncome -
              roundedCashExpenses
          )
      : 0;

  const expectedBridgeClosing = roundMoney(
    openingCash +
      roundedCashIncome -
      roundedCashExpenses +
      roundedCashAdded -
      roundedCashDeposited
  );
  const manualOpeningAdjustment = roundMoney(closingCash - expectedBridgeClosing);

  let udhariBilledThisMonth = 0;
  let udhariOrderCount = 0;
  for (const order of store.udhariOrders ?? []) {
    if (order.date >= normalizedStart && order.date <= normalizedEnd) {
      udhariBilledThisMonth = roundMoney(udhariBilledThisMonth + order.amount);
      udhariOrderCount += 1;
    }
  }

  let udhariCollectedThisMonth = 0;
  let udhariPaymentCount = 0;
  for (const payment of store.udhariPayments ?? []) {
    if (payment.date >= normalizedStart && payment.date <= normalizedEnd) {
      udhariCollectedThisMonth = roundMoney(udhariCollectedThisMonth + payment.amount);
      udhariPaymentCount += 1;
    }
  }

  return {
    mode,
    yearMonth,
    startDate: normalizedStart,
    endDate: normalizedEnd,
    asOfDate,
    status,
    days,
    recordedDays,
    activeDaysCount,
    totalIncome,
    totalExpenses,
    netProfit,
    profitMarginPercent,
    avgDailyIncome,
    bestDay,
    cashIncome: roundedCashIncome,
    upiIncome: roundedUpiIncome,
    cashExpenses: roundedCashExpenses,
    upiExpenses: roundedUpiExpenses,
    openingCash,
    totalCashAdded: roundedCashAdded,
    totalCashDeposited: roundedCashDeposited,
    closingCash,
    manualOpeningAdjustment,
    hasCashShortfall: closingCash < 0,
    udhariBilledThisMonth,
    udhariOrderCount,
    udhariCollectedThisMonth,
    udhariPaymentCount,
    totalOutstandingUdhari,
    incomeByParty: buildGroupedTotals(incomeMap, totalIncome, prevPartyMap),
    expensesByLabel: buildGroupedTotals(expenseMap, totalExpenses),
    momComparison: null,
  };
}

export function computePeriodStatement(
  startDate: string,
  endDate: string,
  store: LedgerStore,
  todayISO?: string
): MonthlyStatement {
  const normalizedStart = startDate <= endDate ? startDate : endDate;
  const normalizedEnd = startDate <= endDate ? endDate : startDate;
  const effectiveToday = todayISO || getTodayISO();
  const asOfDate =
    effectiveToday >= normalizedStart && effectiveToday <= normalizedEnd
      ? effectiveToday
      : normalizedEnd;
  const allSummaries = computeAllDaySummaries(store);
  const totalOutstandingUdhari = getTotalOutstandingUdhari(store);

  return buildStatementRange({
    mode: "custom",
    yearMonth: null,
    startDate: normalizedStart,
    endDate: normalizedEnd,
    status: "custom",
    asOfDate,
    store,
    allSummaries,
    totalOutstandingUdhari,
  });
}

export function computeMonthlyStatement(
  yearMonth: string,
  store: LedgerStore,
  todayISO?: string
): MonthlyStatement {
  const effectiveToday = todayISO || getTodayISO();
  const todayYM = getCurrentYearMonth(effectiveToday);
  const { startDate, endDate } = getMonthDateBounds(yearMonth);

  const status: MonthlyStatement["status"] =
    yearMonth === todayYM
      ? "mtd"
      : yearMonth > todayYM
        ? "upcoming"
        : "closed";
  const asOfDate =
    status === "mtd"
      ? effectiveToday
      : endDate;

  const allSummaries = computeAllDaySummaries(store);
  const totalOutstandingUdhari = getTotalOutstandingUdhari(store);

  const prevYM = shiftYearMonth(yearMonth, -1);
  const prevBounds = getMonthDateBounds(prevYM);
  const prevStatement = buildStatementRange({
    mode: "monthly",
    yearMonth: prevYM,
    startDate: prevBounds.startDate,
    endDate: prevBounds.endDate,
    status: "closed",
    asOfDate: prevBounds.endDate,
    store,
    allSummaries,
    totalOutstandingUdhari,
  });

  let momComparison: StatementMoMComparison | null = null;
  let prevPartyMap: Map<string, number> | undefined;

  if (prevStatement.activeDaysCount > 0) {
    prevPartyMap = new Map(
      prevStatement.incomeByParty.map((row) => [row.name, row.total])
    );
    momComparison = {
      prevYearMonth: prevYM,
      prevMonthLabel: formatMonthNameShort(prevYM),
      prevIncome: prevStatement.totalIncome,
      prevExpenses: prevStatement.totalExpenses,
      prevNet: prevStatement.netProfit,
      incomeDeltaAmount: roundMoney(0),
      incomeDeltaPercent: null,
      expenseDeltaAmount: roundMoney(0),
      expenseDeltaPercent: null,
      netDeltaAmount: roundMoney(0),
      netDeltaPercent: null,
    };
  }

  const currentStatement = buildStatementRange({
    mode: "monthly",
    yearMonth,
    startDate,
    endDate,
    status,
    asOfDate,
    store,
    allSummaries,
    totalOutstandingUdhari,
    prevPartyMap,
  });

  if (momComparison) {
    momComparison.incomeDeltaAmount = roundMoney(
      currentStatement.totalIncome - momComparison.prevIncome
    );
    momComparison.incomeDeltaPercent = computePercentDelta(
      currentStatement.totalIncome,
      momComparison.prevIncome
    );
    momComparison.expenseDeltaAmount = roundMoney(
      currentStatement.totalExpenses - momComparison.prevExpenses
    );
    momComparison.expenseDeltaPercent = computePercentDelta(
      currentStatement.totalExpenses,
      momComparison.prevExpenses
    );
    momComparison.netDeltaAmount = roundMoney(
      currentStatement.netProfit - momComparison.prevNet
    );
    momComparison.netDeltaPercent = computePercentDelta(
      currentStatement.netProfit,
      momComparison.prevNet
    );
  }

  return {
    ...currentStatement,
    momComparison,
  };
}

export function listAvailableMonths(store: LedgerStore): AvailableMonthSummary[] {
  const monthSet = new Set<string>();

  for (const date of Object.keys(store.days)) {
    if (dayHasData(store.days[date])) {
      monthSet.add(getYearMonth(date));
    }
  }
  for (const order of store.udhariOrders ?? []) {
    if (order.date) {
      monthSet.add(getYearMonth(order.date));
    }
  }
  for (const payment of store.udhariPayments ?? []) {
    if (payment.date) {
      monthSet.add(getYearMonth(payment.date));
    }
  }

  const allSummaries = computeAllDaySummaries(store);
  const totalOutstandingUdhari = getTotalOutstandingUdhari(store);
  const sortedMonths = Array.from(monthSet).sort((a, b) => b.localeCompare(a));

  return sortedMonths.map((yearMonth) => {
    const { startDate, endDate } = getMonthDateBounds(yearMonth);
    const statement = buildStatementRange({
      mode: "monthly",
      yearMonth,
      startDate,
      endDate,
      status: "closed",
      asOfDate: endDate,
      store,
      allSummaries,
      totalOutstandingUdhari,
    });
    return {
      yearMonth,
      shortLabel: formatMonthShort(yearMonth),
      fullLabel: formatMonthYear(yearMonth),
      netProfit: statement.netProfit,
      totalIncome: statement.totalIncome,
      totalExpenses: statement.totalExpenses,
      activeDaysCount: statement.activeDaysCount,
      hasUdhariActivity:
        statement.udhariOrderCount > 0 || statement.udhariPaymentCount > 0,
    };
  });
}
