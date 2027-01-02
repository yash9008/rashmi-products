import { computeDaySummary } from "@/lib/accounting";
import {
  formatMonthNameShort,
  formatShortDate,
  getMonthDateBounds,
  getYearMonth,
  shiftYearMonth,
} from "@/lib/format";
import type { DayRecord, LedgerStore } from "@/types/ledger";

export interface PriorMonthBagState {
  prevYearMonth: string;
  prevMonthShort: string;
  settleDate: string;
  settleDateLabel: string;
  priorBagAmount: number;
  thisMonthShort: string;
  thisMonthPureCash: number;
}

/** Same meaningful-day check as `accounting.ts` (`dayHasData`). */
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

function roundMoney(value: number): number {
  return Number.isFinite(value) ? Math.round(value * 100) / 100 : 0;
}

export function computePriorMonthBagState(
  store: LedgerStore,
  selectedDate: string
): PriorMonthBagState | null {
  if (store.cashBoxMode !== "continuous") return null;

  const currentYM = getYearMonth(selectedDate);
  const prevYM = shiftYearMonth(currentYM, -1);
  const prevMonthEndDate = getMonthDateBounds(prevYM).endDate;

  const hasPriorMonthData = Object.keys(store.days).some(
    (date) => date <= prevMonthEndDate && dayHasData(store.days[date])
  );
  if (!hasPriorMonthData) return null;

  const priorSummary = computeDaySummary(prevMonthEndDate, store);
  const priorBagAmount = roundMoney(priorSummary.effectiveClosingCash);
  if (priorBagAmount <= 0) return null;

  const currentSummary = computeDaySummary(selectedDate, store);
  const thisMonthPureCash = roundMoney(
    currentSummary.effectiveClosingCash - priorBagAmount
  );

  return {
    prevYearMonth: prevYM,
    prevMonthShort: formatMonthNameShort(prevYM),
    settleDate: prevMonthEndDate,
    settleDateLabel: formatShortDate(prevMonthEndDate),
    priorBagAmount,
    thisMonthShort: formatMonthNameShort(currentYM),
    thisMonthPureCash,
  };
}
