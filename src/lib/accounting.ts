import {
  type AccrualExpenseAdjustment,
  type AvailableMonthSummary,
  type DayRecord,
  type DaySummary,
  type GroupedTotal,
  type LedgerStore,
  type MonthlyStatement,
  type StatementMoMComparison,
  type UdhariCohortLive,
} from "@/types/ledger";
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
  shiftDate,
  shiftYearMonth,
} from "@/lib/format";
import {
  computeUdhariCustomerSummaries,
  computeUdhariTotals,
} from "@/lib/udhari";
import { getCashBoxChangeOffset } from "@/lib/cash-profiles";
import { normalizeAccrualMonth } from "@/lib/storage";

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

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

function toPaise(value: number): number {
  return Math.round((Number.isFinite(value) ? value : 0) * 100);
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
 * Compute daily business flow (resets fresh at ₹0 daily) and physical cash in
 * hand iteratively across sorted active dates so continuous carry-forward stays exact.
 */
function computeLedgerSummaries(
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
  const summaries: Record<string, DaySummary> = {};

  let lastClosingCash: number | null = null;
  let lastRecordedDate: string | null = null;
  let lastWasActualCount = false;

  for (const date of sortedDates) {
    const day = store.days[date] ?? createBlankDayRecord(date);
    const currentYM = getYearMonth(date);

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
    let upiChangeReimbursedPaise = 0;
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
      const changeOffset = getCashBoxChangeOffset(entry);
      if (changeOffset > 0) {
        upiChangeReimbursedPaise += Math.round(changeOffset * 100);
      }
    }

    cashIncome = roundMoney(cashIncome);
    upiIncome = roundMoney(upiIncome);
    const upiChangeReimbursed = roundMoney(upiChangeReimbursedPaise / 100);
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
    const cashDepositedTarget = day.cashDepositedTarget ?? "bank";

    const dayNet = operatingNet;
    const cashDayNet = roundMoney(
      cashIncome - cashExpenses + upiChangeReimbursed
    );
    const upiNet = roundMoney(
      upiIncome - upiExpenses - upiChangeReimbursed
    );

    const closingCash = roundMoney(
      openingCash +
        cashAdded -
        cashDeposited +
        cashIncome -
        cashExpenses +
        upiChangeReimbursed
    );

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
      upiChangeReimbursed,
      totalIncome,
      cashExpenses,
      upiExpenses,
      totalExpenses,
      operatingNet,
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

    if (dayHasData(store.days[date])) {
      lastClosingCash = effectiveClosingCash;
      lastRecordedDate = date;
      lastWasActualCount = actualCashCount !== null;
    }
  }

  return summaries;
}

export function computeAllDaySummaries(
  store: LedgerStore,
  includeDate?: string
): Record<string, DaySummary> {
  return computeLedgerSummaries(store, includeDate);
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

interface GroupedStatBucket {
  displayName: string;
  totalPaise: number;
  cashPaise: number;
  upiPaise: number;
  udhariPaise: number;
  count: number;
  accrualMonths?: Set<string>;
}

function addToBucket(
  map: Map<string, GroupedStatBucket>,
  rawLabel: string,
  amountPaise: number,
  mode: "cash" | "upi",
  options?: { udhari?: boolean; accrualMonth?: string }
) {
  const label = rawLabel.trim();
  const key = label.toLowerCase();
  let stats = map.get(key);
  if (!stats) {
    stats = {
      displayName: label,
      totalPaise: 0,
      cashPaise: 0,
      upiPaise: 0,
      udhariPaise: 0,
      count: 0,
    };
    map.set(key, stats);
  }
  stats.totalPaise += amountPaise;
  if (options?.udhari) {
    stats.udhariPaise += amountPaise;
  } else if (mode === "upi") {
    stats.upiPaise += amountPaise;
  } else {
    stats.cashPaise += amountPaise;
  }
  stats.count += 1;
  if (options?.accrualMonth) {
    if (!stats.accrualMonths) stats.accrualMonths = new Set<string>();
    stats.accrualMonths.add(options.accrualMonth);
  }
}

function buildGroupedTotals(
  map: Map<string, GroupedStatBucket>,
  grandTotal: number,
  prevMap?: Map<string, number>
): GroupedTotal[] {
  return Array.from(map.entries())
    .map(([key, stats]) => {
      const total = stats.totalPaise / 100;
      const prevTotal = prevMap?.get(key);
      const hasPrev = typeof prevTotal === "number" && Number.isFinite(prevTotal);
      const accrualNote =
        stats.accrualMonths && stats.accrualMonths.size > 0
          ? stats.accrualMonths.size === 1
            ? `Paid in ${formatMonthNameShort(Array.from(stats.accrualMonths)[0])}`
            : "Paid in other months"
          : undefined;
      return {
        name: stats.displayName,
        total,
        cashTotal: stats.cashPaise / 100,
        upiTotal: stats.upiPaise / 100,
        count: stats.count,
        sharePercent:
          grandTotal > 0 ? Math.round((total / grandTotal) * 1000) / 10 : 0,
        ...(stats.udhariPaise > 0
          ? { udhariTotal: stats.udhariPaise / 100 }
          : {}),
        ...(accrualNote ? { accrualNote } : {}),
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
    cashDepositedTarget: "bank",
    cashIncome: 0,
    upiIncome: 0,
    upiChangeReimbursed: 0,
    totalIncome: 0,
    cashExpenses: 0,
    upiExpenses: 0,
    totalExpenses: 0,
    operatingNet: 0,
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

interface BuildStatementRangeArgs {
  mode: "monthly" | "custom";
  yearMonth: string | null;
  startDate: string;
  endDate: string;
  status: MonthlyStatement["status"];
  asOfDate: string;
  store: LedgerStore;
  allSummaries: Record<string, DaySummary>;
  prevPartyMap?: Map<string, number>;
  prevExpenseMap?: Map<string, number>;
  prevSalesPartyMap?: Map<string, number>;
  prevEarnedExpenseMap?: Map<string, number>;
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
  prevPartyMap,
  prevExpenseMap,
  prevSalesPartyMap,
  prevEarnedExpenseMap,
}: BuildStatementRangeArgs): MonthlyStatement {
  const normalizedStart = startDate <= endDate ? startDate : endDate;
  const normalizedEnd = startDate <= endDate ? endDate : startDate;
  const datesInRange = getDateRange(normalizedStart, normalizedEnd);

  // Udhari opening (day before start) and closing (exact period end) snapshots.
  // Opening / closing net roll forward by payments made inside the period, so
  // advance ↔ pending crossings still satisfy the exact net identity.
  const udhariOrders = store.udhariOrders ?? [];
  const udhariPayments = store.udhariPayments ?? [];
  const prevDayISO = shiftDate(normalizedStart, -1);
  const openingTotals = computeUdhariTotals(
    computeUdhariCustomerSummaries(udhariOrders, udhariPayments, prevDayISO)
  );
  const udhariOpeningPending = openingTotals.totalPending;
  const udhariOpeningAdvance = openingTotals.totalAdvance;
  const udhariOpeningNet = roundMoney(
    udhariOpeningPending - udhariOpeningAdvance
  );

  const closingSummaries = computeUdhariCustomerSummaries(
    udhariOrders,
    udhariPayments,
    normalizedEnd
  );
  const closingTotals = computeUdhariTotals(closingSummaries);
  const totalOutstandingUdhari = closingTotals.totalPending;
  const udhariClosingAdvance = closingTotals.totalAdvance;
  const udhariClosingNet = roundMoney(
    totalOutstandingUdhari - udhariClosingAdvance
  );

  let stillUnpaidPriorPaise = 0;
  let stillUnpaidInPeriodPaise = 0;
  const priorUnpaidMonthKeys = new Set<string>();
  for (const customer of closingSummaries) {
    for (const item of customer.timeline) {
      if (item.kind !== "order") continue;
      const remainingPaise = toPaise(item.remaining);
      if (remainingPaise <= 0) continue;
      if (item.order.date < normalizedStart) {
        stillUnpaidPriorPaise += remainingPaise;
        priorUnpaidMonthKeys.add(item.order.date.slice(0, 7));
      } else if (item.order.date <= normalizedEnd) {
        stillUnpaidInPeriodPaise += remainingPaise;
      }
    }
  }
  const udhariStillUnpaidPriorMonths = stillUnpaidPriorPaise / 100;
  const udhariStillUnpaidInPeriod = stillUnpaidInPeriodPaise / 100;
  const udhariPriorUnpaidMonthKeys = Array.from(priorUnpaidMonthKeys).sort();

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
  let upiChangeReimbursed = 0;
  let totalCashAdded = 0;
  let totalCashDeposited = 0;
  let totalCountVariance = 0;
  let varianceDaysCount = 0;
  let pocketFloatAdded = 0;
  let bankWithdrawalAdded = 0;
  let reimbursedToPocket = 0;
  let depositedToBank = 0;
  let ownerDrawTotal = 0;

  const incomeMap = new Map<string, GroupedStatBucket>();
  const salesMap = new Map<string, GroupedStatBucket>();
  const expenseMap = new Map<string, GroupedStatBucket>();

  for (const date of datesInRange) {
    const dayRecord = store.days[date];
    const existingSummary = allSummaries[date];
    const hasData = dayHasData(dayRecord);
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
    upiChangeReimbursed += summary.upiChangeReimbursed;
    totalCashAdded += summary.cashAdded;
    totalCashDeposited += summary.cashDeposited;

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

    if (summary.cashDeposited > 0) {
      if (summary.cashDepositedTarget === "reimburse") {
        reimbursedToPocket += summary.cashDeposited;
      } else if (summary.cashDepositedTarget === "owner") {
        ownerDrawTotal += summary.cashDeposited;
      } else {
        depositedToBank += summary.cashDeposited;
      }
    }

    if (dayRecord) {
      for (const entry of dayRecord.entries) {
        const label =
          entry.party.trim() || getDefaultEntryLabel(entry.type, entry.mode);
        const amtPaise = toPaise(
          Number.isFinite(entry.amount) ? entry.amount : 0
        );
        if (entry.type === "income") {
          addToBucket(incomeMap, label, amtPaise, entry.mode);
          // Earned sales never include linked Udhari collections, so a
          // collection settling an earlier month's bill cannot double-count.
          if (!entry.udhariPaymentId) {
            addToBucket(salesMap, label, amtPaise, entry.mode);
          }
        } else {
          addToBucket(expenseMap, label, amtPaise, entry.mode);
        }
      }
    }
  }

  // Earned sales also add every Udhari order billed in the period, grouped
  // case-insensitively by party alongside non-linked Cash + UPI sales.
  for (const order of udhariOrders) {
    if (order.date < normalizedStart || order.date > normalizedEnd) continue;
    const label = order.customer.trim() || "Udhari";
    const amtPaise = toPaise(
      Number.isFinite(order.amount) ? order.amount : 0
    );
    addToBucket(salesMap, label, amtPaise, "cash", { udhari: true });
  }

  const roundedCashIncome = roundMoney(cashIncome);
  const roundedUpiIncome = roundMoney(upiIncome);
  const totalIncome = roundMoney(roundedCashIncome + roundedUpiIncome);

  const roundedCashExpenses = roundMoney(cashExpenses);
  const roundedUpiExpenses = roundMoney(upiExpenses);
  const roundedUpiChangeReimbursed = roundMoney(upiChangeReimbursed);
  const operatingExpenses = roundMoney(roundedCashExpenses + roundedUpiExpenses);

  const cashNet = roundMoney(
    roundedCashIncome - roundedCashExpenses + roundedUpiChangeReimbursed
  );
  const upiNet = roundMoney(
    roundedUpiIncome - roundedUpiExpenses - roundedUpiChangeReimbursed
  );

  const operatingProfit = roundMoney(totalIncome - operatingExpenses);

  const totalExpenses = operatingExpenses;
  const netProfit = operatingProfit;
  const profitMarginPercent =
    totalIncome > 0 ? Math.round((netProfit / totalIncome) * 1000) / 10 : null;
  const avgDailyIncome =
    activeDaysCount > 0 ? roundMoney(totalIncome / activeDaysCount) : 0;

  const roundedCashAdded = roundMoney(totalCashAdded);
  const roundedCashDeposited = roundMoney(totalCashDeposited);
  const roundedTotalCountVariance = roundMoney(totalCountVariance);
  const roundedPocketFloatAdded = roundMoney(pocketFloatAdded);
  const roundedBankWithdrawalAdded = roundMoney(bankWithdrawalAdded);
  const roundedReimbursedToPocket = roundMoney(reimbursedToPocket);
  const roundedDepositedToBank = roundMoney(depositedToBank);
  const roundedOwnerDrawTotal = roundMoney(ownerDrawTotal);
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
        roundedUpiChangeReimbursed +
        roundedCashAdded -
        roundedCashDeposited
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
        roundedUpiChangeReimbursed +
        roundedCashAdded -
        roundedCashDeposited +
        roundedTotalCountVariance +
        monthResetAdjustment
    );
    manualOpeningAdjustment = roundMoney(closingCash - expectedBridgeClosing);
  }

  let udhariBilledThisMonth = 0;
  let udhariOrderCount = 0;
  for (const order of udhariOrders) {
    if (order.date >= normalizedStart && order.date <= normalizedEnd) {
      udhariBilledThisMonth = roundMoney(udhariBilledThisMonth + order.amount);
      udhariOrderCount += 1;
    }
  }

  let udhariCollectedThisMonth = 0;
  let udhariPaymentCount = 0;
  for (const payment of udhariPayments) {
    if (payment.date >= normalizedStart && payment.date <= normalizedEnd) {
      udhariCollectedThisMonth = roundMoney(udhariCollectedThisMonth + payment.amount);
      udhariPaymentCount += 1;
    }
  }

  // Closed-month subsequent realization: how much of this month's still-unpaid
  // cohort has been collected since period end, computed from live balances.
  let udhariCohortLive: UdhariCohortLive | null = null;
  if (
    mode === "monthly" &&
    status === "closed" &&
    yearMonth !== null &&
    udhariBilledThisMonth > 0
  ) {
    const liveSummaries = computeUdhariCustomerSummaries(
      udhariOrders,
      udhariPayments
    );
    let liveBilledPaise = 0;
    let liveUnpaidPaise = 0;
    let pendingCustomersToday = 0;
    let clearedCustomersToday = 0;
    for (const customer of liveSummaries) {
      let customerBilledPaise = 0;
      let customerUnpaidPaise = 0;
      for (const item of customer.timeline) {
        if (item.kind !== "order") continue;
        if (item.order.date.slice(0, 7) !== yearMonth) continue;
        customerBilledPaise += toPaise(item.order.amount);
        customerUnpaidPaise += toPaise(item.remaining);
      }
      if (customerBilledPaise > 0) {
        liveBilledPaise += customerBilledPaise;
        liveUnpaidPaise += customerUnpaidPaise;
        if (customerUnpaidPaise > 0) {
          pendingCustomersToday += 1;
        } else {
          clearedCustomersToday += 1;
        }
      }
    }
    const stillUnpaidToday = liveUnpaidPaise / 100;
    udhariCohortLive = {
      billed: liveBilledPaise / 100,
      stillUnpaidToday,
      clearedAfterPeriod: roundMoney(
        Math.max(0, udhariStillUnpaidInPeriod - stillUnpaidToday)
      ),
      pendingCustomersToday,
      clearedCustomersToday,
    };
  }

  // Accrual-basis earner: reverse exactly the Udhari collections netProfit
  // already counted (income entries linked to a payment that sit inside this
  // range), then add everything billed in the range. Walking the in-range
  // ledger entries — not the payments by payment.date — keeps an orphaned or
  // cross-period link from phantom-subtracting money that was never counted.
  let linkedUdhariCollectedInPeriod = 0;
  for (const date of datesInRange) {
    const dayRecord = store.days[date];
    if (!dayRecord) continue;
    for (const entry of dayRecord.entries) {
      if (entry.type !== "income" || !entry.udhariPaymentId) continue;
      const amt = Number.isFinite(entry.amount) ? entry.amount : 0;
      linkedUdhariCollectedInPeriod = roundMoney(
        linkedUdhariCollectedInPeriod + amt
      );
    }
  }

  const earnedIncome = roundMoney(
    totalIncome - linkedUdhariCollectedInPeriod + udhariBilledThisMonth
  );

  // Expense accrual ("For month"): cash leaves the pouch on the physical
  // payment date (summaries/cash bridge untouched), while the P&L counts the
  // expense in its assigned `accrualMonth`. Monthly statements walk every
  // stored day so an expense paid in another month can land in this one and an
  // in-month expense assigned elsewhere can be excluded. Custom ranges stay
  // cash-basis over the picked dates.
  let accrualExpensesIncluded = 0;
  let accrualExpensesExcluded = 0;
  const accrualIncludedItems: AccrualExpenseAdjustment[] = [];
  const accrualExcludedItems: AccrualExpenseAdjustment[] = [];

  if (mode === "monthly" && yearMonth !== null) {
    for (const [date, dayRecord] of Object.entries(store.days)) {
      if (!dayRecord) continue;
      const paidYM = getYearMonth(date);
      for (const entry of dayRecord.entries) {
        if (entry.type !== "expense") continue;
        const accrualMonth = normalizeAccrualMonth(
          entry.accrualMonth,
          entry.type,
          date
        );
        if (!accrualMonth) continue;
        const amt = Number.isFinite(entry.amount) ? entry.amount : 0;
        const adjustment: AccrualExpenseAdjustment = {
          id: entry.id,
          paidDate: date,
          party:
            entry.party.trim() ||
            getDefaultEntryLabel(entry.type, entry.mode),
          amount: amt,
          mode: entry.mode,
          ...(entry.note ? { note: entry.note } : {}),
          accrualMonth,
        };
        if (paidYM === yearMonth && accrualMonth !== yearMonth) {
          accrualExpensesExcluded = roundMoney(accrualExpensesExcluded + amt);
          accrualExcludedItems.push(adjustment);
        } else if (paidYM !== yearMonth && accrualMonth === yearMonth) {
          accrualExpensesIncluded = roundMoney(accrualExpensesIncluded + amt);
          accrualIncludedItems.push(adjustment);
        }
      }
    }
    const sortAdjustments = (a: AccrualExpenseAdjustment, b: AccrualExpenseAdjustment) =>
      a.paidDate.localeCompare(b.paidDate) ||
      a.party.localeCompare(b.party) ||
      a.id.localeCompare(b.id);
    accrualIncludedItems.sort(sortAdjustments);
    accrualExcludedItems.sort(sortAdjustments);
  }

  // Earned P&L expenses by category: paid-in-period expenses minus those
  // assigned to another month, plus cross-month expenses assigned to this
  // month. Built in paise so row totals foot to `earnedExpenses` exactly and
  // Cash/UPI sub-totals still drive the dual-tone expense bars.
  const earnedExpenseMap = new Map<string, GroupedStatBucket>();
  const excludedExpenseIds = new Set(accrualExcludedItems.map((item) => item.id));
  const handledExcludedIds = new Set<string>();
  for (const date of datesInRange) {
    const dayRecord = store.days[date];
    if (!dayRecord) continue;
    for (const entry of dayRecord.entries) {
      if (entry.type !== "expense") continue;
      if (excludedExpenseIds.has(entry.id)) {
        handledExcludedIds.add(entry.id);
        continue;
      }
      const label =
        entry.party.trim() || getDefaultEntryLabel(entry.type, entry.mode);
      const amtPaise = toPaise(
        Number.isFinite(entry.amount) ? entry.amount : 0
      );
      addToBucket(earnedExpenseMap, label, amtPaise, entry.mode);
    }
  }
  if (mode === "monthly" && yearMonth !== null) {
    for (const item of accrualIncludedItems) {
      addToBucket(
        earnedExpenseMap,
        item.party,
        toPaise(item.amount),
        item.mode,
        { accrualMonth: getYearMonth(item.paidDate) }
      );
    }
    // Rare partial-month range (MTD comparison): an in-month excluded expense
    // paid after the comparison window still reduces `earnedExpenses`.
    for (const item of accrualExcludedItems) {
      if (handledExcludedIds.has(item.id)) continue;
      addToBucket(
        earnedExpenseMap,
        item.party,
        -toPaise(item.amount),
        item.mode
      );
    }
  }

  const earnedExpenses = roundMoney(
    operatingExpenses - accrualExpensesExcluded + accrualExpensesIncluded
  );
  const earnedProfit = roundMoney(earnedIncome - earnedExpenses);
  const earnedProfitMarginPercent =
    earnedIncome > 0
      ? Math.round((earnedProfit / earnedIncome) * 1000) / 10
      : null;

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
    profitMarginPercent,
    earnedIncome,
    earnedExpenses,
    accrualExpensesIncluded,
    accrualExpensesExcluded,
    accrualIncludedItems,
    accrualExcludedItems,
    earnedProfit,
    earnedProfitMarginPercent,
    avgDailyIncome,
    bestDay,
    cashIncome: roundedCashIncome,
    upiIncome: roundedUpiIncome,
    cashExpenses: roundedCashExpenses,
    upiExpenses: roundedUpiExpenses,
    totalUpiChangeReimbursed: roundedUpiChangeReimbursed,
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
    depositedToBank: roundedDepositedToBank,
    ownerDrawTotal: roundedOwnerDrawTotal,
    netPocketReimbursementDue,
    hasCashShortfall: closingCash < 0,
    udhariBilledThisMonth,
    udhariOrderCount,
    udhariCollectedThisMonth,
    linkedUdhariCollectedThisMonth: linkedUdhariCollectedInPeriod,
    udhariPaymentCount,
    totalOutstandingUdhari,
    udhariOpeningPending,
    udhariOpeningAdvance,
    udhariOpeningNet,
    udhariClosingAdvance,
    udhariClosingNet,
    udhariStillUnpaidPriorMonths,
    udhariStillUnpaidInPeriod,
    udhariPriorUnpaidMonthKeys,
    udhariCohortLive,
    incomeByParty: buildGroupedTotals(incomeMap, totalIncome, prevPartyMap),
    expensesByLabel: buildGroupedTotals(expenseMap, totalExpenses, prevExpenseMap),
    salesByParty: buildGroupedTotals(salesMap, earnedIncome, prevSalesPartyMap),
    earnedExpensesByLabel: buildGroupedTotals(
      earnedExpenseMap,
      earnedExpenses,
      prevEarnedExpenseMap
    ),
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
  const allSummaries = computeLedgerSummaries(store);

  return buildStatementRange({
    mode: "custom",
    yearMonth: null,
    startDate: normalizedStart,
    endDate: normalizedEnd,
    status: "custom",
    asOfDate,
    store,
    allSummaries,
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

  const allSummaries = computeLedgerSummaries(store);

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
  });

  let momComparison: StatementMoMComparison | null = null;
  let prevPartyMap: Map<string, number> | undefined;
  let prevExpenseMap: Map<string, number> | undefined;
  let prevSalesPartyMap: Map<string, number> | undefined;
  let prevEarnedExpenseMap: Map<string, number> | undefined;

  const prevHasActivity =
    prevStatement.activeDaysCount > 0 ||
    prevStatement.udhariOrderCount > 0 ||
    prevStatement.accrualExpensesIncluded > 0;

  if (prevHasActivity) {
    prevPartyMap = new Map(
      prevStatement.incomeByParty.map((row) => [row.name.trim().toLowerCase(), row.total])
    );
    prevExpenseMap = new Map(
      prevStatement.expensesByLabel.map((row) => [
        row.name.trim().toLowerCase(),
        row.total,
      ])
    );
    prevSalesPartyMap = new Map(
      prevStatement.salesByParty.map((row) => [
        row.name.trim().toLowerCase(),
        row.total,
      ])
    );
    prevEarnedExpenseMap = new Map(
      prevStatement.earnedExpensesByLabel.map((row) => [
        row.name.trim().toLowerCase(),
        row.total,
      ])
    );
    momComparison = {
      prevYearMonth: prevYM,
      prevMonthLabel: formatMonthNameShort(prevYM),
      isSamePeriodMTD,
      comparisonRangeLabel,
      prevIncome: prevStatement.totalIncome,
      prevExpenses: prevStatement.earnedExpenses,
      prevNet: prevStatement.netProfit,
      prevEarnedNet: prevStatement.earnedProfit,
      incomeDeltaAmount: roundMoney(0),
      incomeDeltaPercent: null,
      expenseDeltaAmount: roundMoney(0),
      expenseDeltaPercent: null,
      netDeltaAmount: roundMoney(0),
      netDeltaPercent: null,
      earnedDeltaAmount: roundMoney(0),
      earnedDeltaPercent: null,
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
    prevPartyMap,
    prevExpenseMap,
    prevSalesPartyMap,
    prevEarnedExpenseMap,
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
      currentStatement.earnedExpenses - momComparison.prevExpenses
    );
    momComparison.expenseDeltaPercent = computePercentDelta(
      currentStatement.earnedExpenses,
      momComparison.prevExpenses
    );
    momComparison.netDeltaAmount = roundMoney(
      currentStatement.netProfit - momComparison.prevNet
    );
    momComparison.netDeltaPercent = computePercentDelta(
      currentStatement.netProfit,
      momComparison.prevNet
    );
    momComparison.earnedDeltaAmount = roundMoney(
      currentStatement.earnedProfit - momComparison.prevEarnedNet
    );
    momComparison.earnedDeltaPercent = computePercentDelta(
      currentStatement.earnedProfit,
      momComparison.prevEarnedNet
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
    const day = store.days[date];
    if (dayHasData(day)) {
      monthSet.add(getYearMonth(date));
    }
    for (const entry of day.entries) {
      const accrualMonth = normalizeAccrualMonth(
        entry.accrualMonth,
        entry.type,
        date
      );
      if (accrualMonth) monthSet.add(accrualMonth);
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

  const allSummaries = computeLedgerSummaries(store);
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
    });
    return {
      yearMonth,
      shortLabel: formatMonthShort(yearMonth),
      fullLabel: formatMonthYear(yearMonth),
      netProfit: statement.netProfit,
      earnedProfit: statement.earnedProfit,
      totalIncome: statement.totalIncome,
      totalExpenses: statement.totalExpenses,
      activeDaysCount: statement.activeDaysCount,
      hasUdhariActivity:
        statement.udhariOrderCount > 0 || statement.udhariPaymentCount > 0,
    };
  });
}
