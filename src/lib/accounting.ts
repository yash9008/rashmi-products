import {
  type AvailableMonthSummary,
  type DayRecord,
  type DaySummary,
  type GroupedTotal,
  type LedgerStore,
  type MonthlyStatement,
  type PendingPouchSettlement,
  type PouchDayStatus,
  type StatementMoMComparison,
} from "@/types/ledger";
import {
  DEFAULT_POUCH_DAILY_TARGET,
  DEFAULT_POUCH_START_DATE,
} from "@/lib/storage";
import {
  formatCompactRangeLabel,
  formatMonthNameShort,
  formatMonthShort,
  formatMonthYear,
  getCurrentYearMonth,
  getDateRange,
  getDefaultEntryLabel,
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
    pouchSaved: null,
    actualCashCount: null,
  };
}

export function getPouchConfig(store: LedgerStore): {
  dailyTarget: number;
  startDate: string;
} {
  const dailyTarget =
    typeof store.pouchDailyTarget === "number" &&
    Number.isFinite(store.pouchDailyTarget) &&
    store.pouchDailyTarget >= 0
      ? roundMoney(store.pouchDailyTarget)
      : DEFAULT_POUCH_DAILY_TARGET;
  const startDate =
    typeof store.pouchStartDate === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(store.pouchStartDate.trim())
      ? store.pouchStartDate.trim()
      : DEFAULT_POUCH_START_DATE;
  return { dailyTarget, startDate };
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

interface LedgerPouchComputation {
  summaries: Record<string, DaySummary>;
  savedByMonth: Map<string, number>;
  rolledInByMonth: Map<string, number>;
  drawerAdjByDate: Map<string, number>;
}

/**
 * Compute daily business flow (resets fresh at ₹0 daily), automatic cash-only
 * Rent & Labour pouch sweeps, and physical cash in hand iteratively across sorted
 * active dates so continuous carry-forward and monthly pouch rollovers stay exact.
 */
function computeLedgerPouchAndSummaries(
  store: LedgerStore,
  includeDate?: string
): LedgerPouchComputation {
  const { dailyTarget, startDate } = getPouchConfig(store);
  const savedByMonth = new Map<string, number>();
  const rolledInByMonth = new Map<string, number>();
  const drawerAdjByDate = new Map<string, number>();
  const settledMonthsProcessed = new Set<string>();

  const dateSet = new Set<string>(
    Object.keys(store.days).filter((d) => dayHasData(store.days[d]))
  );
  for (const settlement of Object.values(store.pouchSettlements ?? {})) {
    if (settlement?.settledDate && /^\d{4}-\d{2}-\d{2}$/.test(settlement.settledDate)) {
      dateSet.add(settlement.settledDate);
    }
  }
  if (includeDate) {
    dateSet.add(includeDate);
  }
  const sortedDates = Array.from(dateSet).sort();
  const summaries: Record<string, DaySummary> = {};

  const finalizeMonthsBefore = (nextYM: string | null) => {
    const candidateMonths = new Set<string>([
      ...Object.keys(store.pouchSettlements ?? {}),
      ...savedByMonth.keys(),
      ...rolledInByMonth.keys(),
    ]);
    for (const ym of Array.from(candidateMonths).sort()) {
      if (settledMonthsProcessed.has(ym)) continue;
      if (nextYM !== null && ym >= nextYM) continue;
      settledMonthsProcessed.add(ym);

      const settlement = store.pouchSettlements?.[ym];
      if (!settlement) continue;

      const savedInMonth = savedByMonth.get(ym) ?? 0;
      const rolledIn = rolledInByMonth.get(ym) ?? 0;
      const totalAvailable = roundMoney(savedInMonth + rolledIn);
      const actualTotal = roundMoney(
        settlement.rentAmount + settlement.labourAmount + settlement.otherAmount
      );
      const diff = roundMoney(totalAvailable - actualTotal);

      if (diff > 0) {
        if (settlement.leftoverAction === "drawer") {
          drawerAdjByDate.set(
            settlement.settledDate,
            roundMoney((drawerAdjByDate.get(settlement.settledDate) ?? 0) + diff)
          );
        } else if (settlement.leftoverAction === "next-pouch") {
          const nextMonth = shiftYearMonth(ym, 1);
          rolledInByMonth.set(
            nextMonth,
            roundMoney((rolledInByMonth.get(nextMonth) ?? 0) + diff)
          );
        }
      } else if (diff < 0 && settlement.shortfallSource === "drawer") {
        drawerAdjByDate.set(
          settlement.settledDate,
          roundMoney((drawerAdjByDate.get(settlement.settledDate) ?? 0) + diff)
        );
      }
    }
  };

  let lastClosingCash: number | null = null;
  let lastRecordedDate: string | null = null;
  let lastWasActualCount = false;

  for (const date of sortedDates) {
    const day = store.days[date] ?? createBlankDayRecord(date);
    const currentYM = getYearMonth(date);

    finalizeMonthsBefore(currentYM);

    let openingCash = 0;
    let openingSource: DaySummary["openingSource"] = "zero";
    let carriedFromDate: string | null = null;
    let carriedFromActualCount = false;

    if (day.openingCashOverride !== null && Number.isFinite(day.openingCashOverride)) {
      openingCash = roundMoney(day.openingCashOverride);
      openingSource = "manual";
    } else if (store.cashBoxMode === "continuous" && lastClosingCash !== null) {
      openingCash = roundMoney(lastClosingCash);
      openingSource = "carried";
      carriedFromDate = lastRecordedDate;
      carriedFromActualCount = lastWasActualCount;
    } else if (store.cashBoxMode === "monthly-reset") {
      if (
        lastClosingCash !== null &&
        lastRecordedDate !== null &&
        getYearMonth(lastRecordedDate) === currentYM
      ) {
        openingCash = roundMoney(lastClosingCash);
        openingSource = "carried";
        carriedFromDate = lastRecordedDate;
        carriedFromActualCount = lastWasActualCount;
      } else if (
        lastRecordedDate !== null &&
        getYearMonth(lastRecordedDate) !== currentYM
      ) {
        openingCash = 0;
        openingSource = "month-reset";
      }
    }

    let cashIncome = 0;
    let upiIncome = 0;
    let cashExpenses = 0;
    let upiExpenses = 0;
    let incomeCount = 0;
    let expenseCount = 0;
    let cashIncomeCount = 0;
    let cashExpenseCount = 0;
    let upiIncomeCount = 0;
    let upiExpenseCount = 0;

    for (const entry of day.entries) {
      const amt = Number.isFinite(entry.amount) ? entry.amount : 0;
      if (entry.type === "income") {
        incomeCount += 1;
        if (entry.mode === "upi") {
          upiIncome += amt;
          upiIncomeCount += 1;
        } else {
          cashIncome += amt;
          cashIncomeCount += 1;
        }
      } else {
        expenseCount += 1;
        if (entry.mode === "upi") {
          upiExpenses += amt;
          upiExpenseCount += 1;
        } else {
          cashExpenses += amt;
          cashExpenseCount += 1;
        }
      }
    }

    cashIncome = roundMoney(cashIncome);
    upiIncome = roundMoney(upiIncome);
    const totalIncome = roundMoney(cashIncome + upiIncome);

    cashExpenses = roundMoney(cashExpenses);
    upiExpenses = roundMoney(upiExpenses);
    const totalExpenses = roundMoney(cashExpenses + upiExpenses);

    const operatingNet = roundMoney(totalIncome - totalExpenses);
    const cashAdded = roundMoney(Number.isFinite(day.cashAdded) ? day.cashAdded : 0);
    const cashDeposited = roundMoney(
      Number.isFinite(day.cashDeposited) ? day.cashDeposited : 0
    );
    const cashAddedSource = day.cashAddedSource ?? "pocket";
    const cashDepositedTarget = day.cashDepositedTarget ?? "owner";
    const pouchDrawerAdjustment = roundMoney(drawerAdjByDate.get(date) ?? 0);

    // Physical cash available in the drawer before sweeping into the Rent & Labour pouch.
    const availableCashBeforePouch = roundMoney(
      openingCash +
        cashAdded -
        cashDeposited +
        pouchDrawerAdjustment +
        cashIncome -
        cashExpenses
    );

    const isEligibleDate = dailyTarget > 0 && date >= startDate;
    const monthStart = `${currentYM}-01`;
    const eligibleStart = startDate > monthStart ? startDate : monthStart;
    const dayIndexInEligible =
      isEligibleDate && eligibleStart <= date
        ? Number(date.slice(8, 10)) - Number(eligibleStart.slice(8, 10)) + 1
        : 0;
    const targetToDate = roundMoney(dayIndexInEligible * dailyTarget);
    const savedBeforeDate = roundMoney(
      (rolledInByMonth.get(currentYM) ?? 0) + (savedByMonth.get(currentYM) ?? 0)
    );
    const dueToday = isEligibleDate
      ? Math.max(0, roundMoney(targetToDate - savedBeforeDate))
      : 0;

    const hasDayActivity =
      incomeCount > 0 ||
      expenseCount > 0 ||
      cashAdded !== 0 ||
      cashDeposited !== 0 ||
      day.openingCashOverride !== null ||
      pouchDrawerAdjustment !== 0;

    const pouchAutoAmount =
      isEligibleDate && hasDayActivity
        ? roundMoney(Math.min(dueToday, Math.max(0, availableCashBeforePouch)))
        : 0;

    const isPouchManual = false;
    const pouchSaved = pouchAutoAmount;

    if (pouchSaved > 0) {
      savedByMonth.set(
        currentYM,
        roundMoney((savedByMonth.get(currentYM) ?? 0) + pouchSaved)
      );
    }

    // Today's Net reflects today's operating flow minus the daily Rent & Labour pouch reserve (when active).
    const hasActivity = incomeCount > 0 || expenseCount > 0 || pouchSaved > 0;
    const pouchReserveApplied = isEligibleDate && hasActivity ? dailyTarget : 0;
    const dayNet = roundMoney(operatingNet - pouchReserveApplied);
    const cashDayNet = roundMoney(cashIncome - cashExpenses - pouchReserveApplied);
    const upiNet = roundMoney(upiIncome - upiExpenses);

    // Physical cash in hand = Available Physical Cash - Pouch Saved.
    const closingCash = roundMoney(availableCashBeforePouch - pouchSaved);

    const hasCashShortfall = closingCash < 0;
    const cashShortfallAmount = hasCashShortfall ? roundMoney(Math.abs(closingCash)) : 0;

    const actualCashCount =
      day.actualCashCount !== null && Number.isFinite(day.actualCashCount)
        ? roundMoney(day.actualCashCount)
        : null;
    const countVariance =
      actualCashCount !== null ? roundMoney(actualCashCount - closingCash) : null;
    const effectiveClosingCash =
      actualCashCount !== null ? actualCashCount : closingCash;

    summaries[date] = {
      date,
      openingCash,
      openingSource,
      carriedFromDate,
      carriedFromActualCount,
      cashAdded,
      cashAddedSource,
      cashDeposited,
      cashDepositedTarget,
      cashIncome,
      upiIncome,
      totalIncome,
      cashExpenses,
      upiExpenses,
      totalExpenses,
      operatingNet,
      pouchSaved,
      pouchAutoAmount,
      isPouchManual,
      availableCashBeforePouch,
      pouchReserveApplied,
      pouchDrawerAdjustment,
      dayNet,
      cashDayNet,
      upiNet,
      closingCash,
      effectiveClosingCash,
      hasCashShortfall,
      cashShortfallAmount,
      actualCashCount,
      countVariance,
      incomeCount,
      expenseCount,
      cashIncomeCount,
      cashExpenseCount,
      upiIncomeCount,
      upiExpenseCount,
      ...(day.note ? { note: day.note } : {}),
    };

    if (dayHasData(store.days[date]) || pouchDrawerAdjustment !== 0) {
      lastClosingCash = effectiveClosingCash;
      lastRecordedDate = date;
      lastWasActualCount = actualCashCount !== null;
    }
  }

  finalizeMonthsBefore(null);

  return { summaries, savedByMonth, rolledInByMonth, drawerAdjByDate };
}

export function computeAllDaySummaries(
  store: LedgerStore,
  includeDate?: string
): Record<string, DaySummary> {
  return computeLedgerPouchAndSummaries(store, includeDate).summaries;
}

export function computeDaySummary(date: string, store: LedgerStore): DaySummary {
  const summaries = computeAllDaySummaries(store, date);
  return summaries[date];
}

export function computePouchDayStatus(
  date: string,
  store: LedgerStore
): PouchDayStatus {
  const { dailyTarget, startDate } = getPouchConfig(store);
  const yearMonth = getYearMonth(date);
  const { startDate: monthStart, endDate: monthEnd } = getMonthDateBounds(yearMonth);
  const isEligibleDate = dailyTarget > 0 && date >= startDate;

  const eligibleStart = startDate > monthStart ? startDate : monthStart;
  const eligibleDaysInMonth =
    dailyTarget > 0 && eligibleStart <= monthEnd
      ? getDateRange(eligibleStart, monthEnd).length
      : 0;
  const monthTarget = roundMoney(eligibleDaysInMonth * dailyTarget);

  const dayIndexInEligible =
    isEligibleDate && eligibleStart <= date
      ? Number(date.slice(8, 10)) - Number(eligibleStart.slice(8, 10)) + 1
      : 0;
  const targetToDate = roundMoney(dayIndexInEligible * dailyTarget);

  const { summaries, rolledInByMonth } = computeLedgerPouchAndSummaries(
    store,
    date
  );
  const rolledInFromPrevMonth = roundMoney(rolledInByMonth.get(yearMonth) ?? 0);

  let savedBeforeInMonth = 0;
  let savedToday = 0;
  let savedInMonth = 0;

  for (const [d, summary] of Object.entries(summaries)) {
    if (getYearMonth(d) !== yearMonth) continue;
    const saved = summary.pouchSaved;
    if (saved > 0) {
      savedInMonth = roundMoney(savedInMonth + saved);
      if (d < date) {
        savedBeforeInMonth = roundMoney(savedBeforeInMonth + saved);
      }
    }
    if (d === date) {
      savedToday = saved;
    }
  }

  const daySummary = summaries[date];
  const savedBeforeDate = roundMoney(rolledInFromPrevMonth + savedBeforeInMonth);
  const savedThroughDate = roundMoney(savedBeforeDate + savedToday);
  const savedTotalThisMonth = roundMoney(rolledInFromPrevMonth + savedInMonth);

  const dueToday = isEligibleDate
    ? Math.max(0, roundMoney(targetToDate - savedBeforeDate))
    : 0;
  const remainingDueToday = isEligibleDate
    ? Math.max(0, roundMoney(targetToDate - savedThroughDate))
    : 0;
  const settlement = store.pouchSettlements?.[yearMonth] ?? null;

  return {
    yearMonth,
    dailyTarget,
    startDate,
    isEligibleDate,
    monthTarget,
    rolledInFromPrevMonth,
    savedBeforeDate,
    savedToday,
    isManualOverride: daySummary?.isPouchManual ?? false,
    autoSweepAmount: daySummary?.pouchAutoAmount ?? 0,
    availableCashBeforePouch: daySummary?.availableCashBeforePouch ?? 0,
    savedThroughDate,
    savedTotalThisMonth,
    targetToDate,
    dueToday,
    remainingDueToday,
    isMonthSettled: settlement !== null,
    settlement,
  };
}

export function listPendingPouchSettlements(
  store: LedgerStore,
  referenceDate: string
): PendingPouchSettlement[] {
  const { dailyTarget, startDate } = getPouchConfig(store);
  const refYM = getYearMonth(referenceDate);
  const { savedByMonth, rolledInByMonth } = computeLedgerPouchAndSummaries(store);

  const monthCandidates = new Set<string>();
  for (const ym of savedByMonth.keys()) {
    monthCandidates.add(ym);
  }
  for (const ym of rolledInByMonth.keys()) {
    monthCandidates.add(ym);
  }

  const pending: PendingPouchSettlement[] = [];
  for (const ym of Array.from(monthCandidates).sort((a, b) => b.localeCompare(a))) {
    if (ym >= refYM) continue;
    if (store.pouchSettlements?.[ym]) continue;
    const { startDate: monthStart, endDate: monthEnd } = getMonthDateBounds(ym);
    if (monthEnd < startDate) continue;

    const savedInMonth = savedByMonth.get(ym) ?? 0;
    const rolledInFromPrevMonth = roundMoney(rolledInByMonth.get(ym) ?? 0);
    const savedTotal = roundMoney(savedInMonth + rolledInFromPrevMonth);
    if (savedTotal <= 0) continue;

    const eligibleStart = startDate > monthStart ? startDate : monthStart;
    const eligibleDaysInMonth =
      dailyTarget > 0 && eligibleStart <= monthEnd
        ? getDateRange(eligibleStart, monthEnd).length
        : 0;

    pending.push({
      yearMonth: ym,
      savedTotal,
      rolledInFromPrevMonth,
      monthTarget: roundMoney(eligibleDaysInMonth * dailyTarget),
    });
  }

  return pending;
}

function computePercentDelta(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous <= 0) {
    return null;
  }
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

interface GroupedStatBucket {
  displayName: string;
  total: number;
  cashTotal: number;
  upiTotal: number;
  count: number;
}

function buildGroupedTotals(
  map: Map<string, GroupedStatBucket>,
  grandTotal: number,
  prevMap?: Map<string, number>
): GroupedTotal[] {
  return Array.from(map.entries())
    .map(([key, stats]) => {
      const total = roundMoney(stats.total);
      const prevTotal = prevMap?.get(key);
      const hasPrev = typeof prevTotal === "number" && Number.isFinite(prevTotal);
      return {
        name: stats.displayName,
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
  carriedFromDate: string | null,
  carriedFromActualCount = false
): DaySummary {
  const roundedOpening = roundMoney(openingCash);
  const hasCashShortfall = roundedOpening < 0;
  return {
    date,
    openingCash: roundedOpening,
    openingSource,
    carriedFromDate,
    carriedFromActualCount,
    cashAdded: 0,
    cashAddedSource: "pocket",
    cashDeposited: 0,
    cashDepositedTarget: "owner",
    cashIncome: 0,
    upiIncome: 0,
    totalIncome: 0,
    cashExpenses: 0,
    upiExpenses: 0,
    totalExpenses: 0,
    operatingNet: 0,
    pouchSaved: 0,
    pouchAutoAmount: 0,
    isPouchManual: false,
    availableCashBeforePouch: roundedOpening,
    pouchReserveApplied: 0,
    pouchDrawerAdjustment: 0,
    dayNet: 0,
    cashDayNet: 0,
    upiNet: 0,
    closingCash: roundedOpening,
    effectiveClosingCash: roundedOpening,
    hasCashShortfall,
    cashShortfallAmount: hasCashShortfall ? roundMoney(Math.abs(roundedOpening)) : 0,
    actualCashCount: null,
    countVariance: null,
    incomeCount: 0,
    expenseCount: 0,
    cashIncomeCount: 0,
    cashExpenseCount: 0,
    upiIncomeCount: 0,
    upiExpenseCount: 0,
  };
}

function getTotalOutstandingUdhari(store: LedgerStore, asOfDate?: string): number {
  const customerSummaries = computeUdhariCustomerSummaries(
    store.udhariOrders ?? [],
    store.udhariPayments ?? [],
    asOfDate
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
  rolledInByMonth: Map<string, number>;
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
  rolledInByMonth,
  totalOutstandingUdhari,
  prevPartyMap,
}: BuildStatementRangeArgs): MonthlyStatement {
  const normalizedStart = startDate <= endDate ? startDate : endDate;
  const normalizedEnd = startDate <= endDate ? endDate : startDate;
  const datesInRange = getDateRange(normalizedStart, normalizedEnd);

  const recordedDatesSorted = Object.keys(allSummaries).sort();
  let runningClosingCash: number | null = null;
  let runningLastDate: string | null = null;
  let runningWasActualCount = false;
  let hadPriorMonthData = false;

  const startYM = getYearMonth(normalizedStart);

  if (store.cashBoxMode === "continuous" || store.cashBoxMode === "monthly-reset") {
    for (let i = recordedDatesSorted.length - 1; i >= 0; i -= 1) {
      const d = recordedDatesSorted[i];
      if (d < normalizedStart) {
        if (store.cashBoxMode === "continuous" || getYearMonth(d) === startYM) {
          runningClosingCash = allSummaries[d].effectiveClosingCash;
          runningLastDate = d;
          runningWasActualCount = allSummaries[d].actualCashCount !== null;
        } else {
          hadPriorMonthData = true;
        }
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
  let totalPouchSaved = 0;
  let pouchDrawerAdjustment = 0;
  let totalCountVariance = 0;
  let varianceDaysCount = 0;
  let pocketFloatAdded = 0;
  let bankWithdrawalAdded = 0;
  let reimbursedToPocket = 0;

  const { dailyTarget, startDate: pouchStartDate } = getPouchConfig(store);

  const incomeMap = new Map<string, GroupedStatBucket>();
  const expenseMap = new Map<string, GroupedStatBucket>();

  for (const date of datesInRange) {
    const dayRecord = store.days[date];
    const existingSummary = allSummaries[date];
    const hasData =
      dayHasData(dayRecord) || (existingSummary?.pouchDrawerAdjustment ?? 0) !== 0;
    const currentYM = getYearMonth(date);

    let summary: DaySummary;
    if (existingSummary) {
      summary = existingSummary;
    } else if (store.cashBoxMode === "continuous" && runningClosingCash !== null) {
      summary = synthesizeEmptyDaySummary(
        date,
        runningClosingCash,
        "carried",
        runningLastDate,
        runningWasActualCount
      );
    } else if (store.cashBoxMode === "monthly-reset") {
      if (
        runningClosingCash !== null &&
        runningLastDate !== null &&
        getYearMonth(runningLastDate) === currentYM
      ) {
        summary = synthesizeEmptyDaySummary(
          date,
          runningClosingCash,
          "carried",
          runningLastDate,
          runningWasActualCount
        );
      } else if (
        (runningLastDate !== null && getYearMonth(runningLastDate) !== currentYM) ||
        (hadPriorMonthData && currentYM === startYM)
      ) {
        summary = synthesizeEmptyDaySummary(date, 0, "month-reset", null, false);
        runningClosingCash = 0;
        runningLastDate = date;
        runningWasActualCount = false;
      } else {
        summary = synthesizeEmptyDaySummary(date, 0, "zero", null, false);
      }
    } else {
      summary = synthesizeEmptyDaySummary(date, 0, "zero", null, false);
    }

    days.push(summary);

    if (hasData) {
      recordedDays.push(summary);
      if (store.cashBoxMode === "continuous" || store.cashBoxMode === "monthly-reset") {
        runningClosingCash = summary.effectiveClosingCash;
        runningLastDate = date;
        runningWasActualCount = summary.actualCashCount !== null;
      }
    }

    if (summary.incomeCount > 0 || summary.expenseCount > 0 || summary.pouchSaved > 0) {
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
    totalPouchSaved += summary.pouchSaved;
    pouchDrawerAdjustment += summary.pouchDrawerAdjustment;

    if (summary.countVariance !== null && summary.countVariance !== 0) {
      totalCountVariance += summary.countVariance;
      varianceDaysCount += 1;
    }

    if (summary.cashAdded > 0) {
      if (summary.cashAddedSource === "bank") {
        bankWithdrawalAdded += summary.cashAdded;
      } else {
        pocketFloatAdded += summary.cashAdded;
      }
    }

    if (summary.cashDeposited > 0 && summary.cashDepositedTarget === "reimburse") {
      reimbursedToPocket += summary.cashDeposited;
    }

    if (dayRecord) {
      for (const entry of dayRecord.entries) {
        const label =
          entry.party.trim() || getDefaultEntryLabel(entry.type, entry.mode);
        const key = label.toLowerCase();
        const targetMap = entry.type === "income" ? incomeMap : expenseMap;
        const current = targetMap.get(key) ?? {
          displayName: label,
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
        targetMap.set(key, current);
      }
    }
  }

  const roundedCashIncome = roundMoney(cashIncome);
  const roundedUpiIncome = roundMoney(upiIncome);
  const totalIncome = roundMoney(roundedCashIncome + roundedUpiIncome);

  const roundedCashExpenses = roundMoney(cashExpenses);
  const roundedUpiExpenses = roundMoney(upiExpenses);
  const operatingExpenses = roundMoney(roundedCashExpenses + roundedUpiExpenses);

  const cashNet = roundMoney(roundedCashIncome - roundedCashExpenses);
  const upiNet = roundMoney(roundedUpiIncome - roundedUpiExpenses);

  const operatingProfit = roundMoney(totalIncome - operatingExpenses);

  const pouchSettlement =
    mode === "monthly" && yearMonth
      ? store.pouchSettlements?.[yearMonth] ?? null
      : null;

  let pouchMonthTarget = 0;
  let pouchRolledIn = 0;
  if (mode === "monthly" && yearMonth) {
    const bounds = getMonthDateBounds(yearMonth);
    const eligibleStart =
      pouchStartDate > bounds.startDate ? pouchStartDate : bounds.startDate;
    const eligibleDays =
      dailyTarget > 0 && eligibleStart <= bounds.endDate
        ? getDateRange(eligibleStart, bounds.endDate).length
        : 0;
    pouchMonthTarget = roundMoney(eligibleDays * dailyTarget);
    pouchRolledIn = roundMoney(rolledInByMonth.get(yearMonth) ?? 0);
  }

  let pouchAccruedReserve = 0;
  let pouchActualRent = 0;
  let pouchActualLabour = 0;
  let pouchActualOther = 0;
  let pouchActualTotal = 0;
  let pouchExpenseApplied = 0;
  const pouchIsSettled = pouchSettlement !== null;

  if (pouchSettlement) {
    pouchActualRent = roundMoney(pouchSettlement.rentAmount);
    pouchActualLabour = roundMoney(pouchSettlement.labourAmount);
    pouchActualOther = roundMoney(pouchSettlement.otherAmount);
    pouchActualTotal = roundMoney(
      pouchActualRent + pouchActualLabour + pouchActualOther
    );
    pouchExpenseApplied = pouchActualTotal;

    const addFixedBucket = (label: string, amt: number) => {
      if (amt <= 0) return;
      const key = label.toLowerCase();
      const existing = expenseMap.get(key) ?? {
        displayName: label,
        total: 0,
        cashTotal: 0,
        upiTotal: 0,
        count: 0,
      };
      existing.total = roundMoney(existing.total + amt);
      existing.cashTotal = roundMoney(existing.cashTotal + amt);
      existing.count += 1;
      expenseMap.set(key, existing);
    };

    addFixedBucket("Rent (Pouch)", pouchActualRent);
    addFixedBucket("Labour (Pouch)", pouchActualLabour);
    addFixedBucket("Other Fixed (Pouch)", pouchActualOther);
  } else {
    pouchAccruedReserve = roundMoney(
      days.reduce((sum, d) => sum + d.pouchReserveApplied, 0)
    );
    const reserveDaysCount = days.filter((d) => d.pouchReserveApplied > 0).length;
    pouchExpenseApplied = pouchAccruedReserve;

    if (pouchAccruedReserve > 0) {
      const label = "Rent & Labour (Reserve)";
      const key = label.toLowerCase();
      const existing = expenseMap.get(key) ?? {
        displayName: label,
        total: 0,
        cashTotal: 0,
        upiTotal: 0,
        count: 0,
      };
      existing.total = roundMoney(existing.total + pouchAccruedReserve);
      existing.cashTotal = roundMoney(existing.cashTotal + pouchAccruedReserve);
      existing.count += reserveDaysCount;
      expenseMap.set(key, existing);
    }
  }

  const totalExpenses = roundMoney(operatingExpenses + pouchExpenseApplied);
  const netProfit = roundMoney(totalIncome - totalExpenses);
  const profitMarginPercent =
    totalIncome > 0 ? Math.round((netProfit / totalIncome) * 1000) / 10 : null;
  const avgDailyIncome =
    activeDaysCount > 0 ? roundMoney(totalIncome / activeDaysCount) : 0;

  const roundedCashAdded = roundMoney(totalCashAdded);
  const roundedCashDeposited = roundMoney(totalCashDeposited);
  const roundedTotalPouchSaved = roundMoney(totalPouchSaved);
  const roundedPouchDrawerAdjustment = roundMoney(pouchDrawerAdjustment);
  const roundedTotalCountVariance = roundMoney(totalCountVariance);
  const roundedPocketFloatAdded = roundMoney(pocketFloatAdded);
  const roundedBankWithdrawalAdded = roundMoney(bankWithdrawalAdded);
  const roundedReimbursedToPocket = roundMoney(reimbursedToPocket);
  const netPocketReimbursementDue = roundMoney(
    roundedPocketFloatAdded - roundedReimbursedToPocket
  );

  let monthResetAdjustment = 0;
  if (store.cashBoxMode === "monthly-reset") {
    for (let i = 1; i < days.length; i += 1) {
      if (
        days[i].openingSource === "month-reset" &&
        getYearMonth(days[i].date) !== getYearMonth(days[i - 1].date)
      ) {
        monthResetAdjustment = roundMoney(
          monthResetAdjustment + (0 - days[i - 1].effectiveClosingCash)
        );
      }
    }
  }

  let openingCash = 0;
  let closingCash = 0;
  let manualOpeningAdjustment = 0;

  if (store.cashBoxMode === "daily-zero") {
    openingCash = 0;
    closingCash = roundMoney(
      roundedCashIncome -
        roundedCashExpenses +
        roundedCashAdded -
        roundedCashDeposited -
        roundedTotalPouchSaved +
        roundedPouchDrawerAdjustment
    );
    monthResetAdjustment = 0;
    manualOpeningAdjustment = 0;
  } else {
    openingCash = days.length > 0 ? days[0].openingCash : 0;
    closingCash = days.length > 0 ? days[days.length - 1].effectiveClosingCash : 0;
    const expectedBridgeClosing = roundMoney(
      openingCash +
        roundedCashIncome -
        roundedCashExpenses +
        roundedCashAdded -
        roundedCashDeposited -
        roundedTotalPouchSaved +
        roundedPouchDrawerAdjustment +
        roundedTotalCountVariance +
        monthResetAdjustment
    );
    manualOpeningAdjustment = roundMoney(closingCash - expectedBridgeClosing);
  }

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
    cashBoxMode: store.cashBoxMode,
    yearMonth,
    startDate: normalizedStart,
    endDate: normalizedEnd,
    asOfDate,
    status,
    days,
    recordedDays,
    activeDaysCount,
    totalIncome,
    operatingExpenses,
    operatingProfit,
    totalExpenses,
    netProfit,
    pouchDailyTarget: dailyTarget,
    pouchAccruedReserve,
    pouchActualRent,
    pouchActualLabour,
    pouchActualOther,
    pouchActualTotal,
    pouchExpenseApplied,
    pouchIsSettled,
    pouchSettlement,
    totalPouchSaved: roundedTotalPouchSaved,
    pouchRolledIn,
    pouchMonthTarget,
    pouchDrawerAdjustment: roundedPouchDrawerAdjustment,
    profitMarginPercent,
    avgDailyIncome,
    bestDay,
    cashIncome: roundedCashIncome,
    upiIncome: roundedUpiIncome,
    cashExpenses: roundedCashExpenses,
    upiExpenses: roundedUpiExpenses,
    cashNet,
    upiNet,
    openingCash,
    totalCashAdded: roundedCashAdded,
    totalCashDeposited: roundedCashDeposited,
    closingCash,
    totalCountVariance: roundedTotalCountVariance,
    varianceDaysCount,
    monthResetAdjustment,
    manualOpeningAdjustment,
    pocketFloatAdded: roundedPocketFloatAdded,
    bankWithdrawalAdded: roundedBankWithdrawalAdded,
    reimbursedToPocket: roundedReimbursedToPocket,
    netPocketReimbursementDue,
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
  const { summaries: allSummaries, rolledInByMonth } =
    computeLedgerPouchAndSummaries(store);
  const totalOutstandingUdhari = getTotalOutstandingUdhari(store, asOfDate);

  return buildStatementRange({
    mode: "custom",
    yearMonth: null,
    startDate: normalizedStart,
    endDate: normalizedEnd,
    status: "custom",
    asOfDate,
    store,
    allSummaries,
    rolledInByMonth,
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

  const { summaries: allSummaries, rolledInByMonth } =
    computeLedgerPouchAndSummaries(store);
  const totalOutstandingUdhari = getTotalOutstandingUdhari(store, asOfDate);

  const prevYM = shiftYearMonth(yearMonth, -1);
  const prevBounds = getMonthDateBounds(prevYM);
  const isSamePeriodMTD = status === "mtd";
  const prevEndDay = isSamePeriodMTD
    ? Math.min(Math.max(1, Number(effectiveToday.slice(8, 10)) || 1), prevBounds.daysInMonth)
    : prevBounds.daysInMonth;
  const prevCompareEndDate = isSamePeriodMTD
    ? `${prevYM}-${String(prevEndDay).padStart(2, "0")}`
    : prevBounds.endDate;
  const comparisonRangeLabel = isSamePeriodMTD
    ? formatCompactRangeLabel(prevBounds.startDate, prevCompareEndDate)
    : formatMonthNameShort(prevYM);

  const prevStatement = buildStatementRange({
    mode: "monthly",
    yearMonth: prevYM,
    startDate: prevBounds.startDate,
    endDate: prevCompareEndDate,
    status: "closed",
    asOfDate: prevCompareEndDate,
    store,
    allSummaries,
    rolledInByMonth,
    totalOutstandingUdhari: getTotalOutstandingUdhari(store, prevCompareEndDate),
  });

  let momComparison: StatementMoMComparison | null = null;
  let prevPartyMap: Map<string, number> | undefined;

  if (prevStatement.activeDaysCount > 0) {
    prevPartyMap = new Map(
      prevStatement.incomeByParty.map((row) => [row.name.trim().toLowerCase(), row.total])
    );
    momComparison = {
      prevYearMonth: prevYM,
      prevMonthLabel: formatMonthNameShort(prevYM),
      isSamePeriodMTD,
      comparisonRangeLabel,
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
    rolledInByMonth,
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
  for (const ym of Object.keys(store.pouchSettlements ?? {})) {
    monthSet.add(ym);
  }

  const { summaries: allSummaries, rolledInByMonth } =
    computeLedgerPouchAndSummaries(store);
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
      rolledInByMonth,
      totalOutstandingUdhari: getTotalOutstandingUdhari(store, endDate),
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
