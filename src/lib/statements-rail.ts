import {
  formatMonthNameShort,
  formatMonthYear,
  parseISODate,
  toISODate,
} from "@/lib/format";
import type { AvailableMonthSummary, MonthlyStatement } from "@/types/ledger";

/**
 * Pure presentation model for the desktop (`lg:`+) Statements "Periods" rail.
 * Everything is derived read-only from the already-computed statement and
 * month summaries — never touches accounting, sync, or storage.
 */

export type StatementsPeriodStatusLabel =
  | "This month"
  | "Closed"
  | "Upcoming";

export interface StatementsPeriodRow {
  yearMonth: string;
  /** `Dec`, `Nov`, … badge label. */
  shortMonth: string;
  /** `December 2026` row label. */
  label: string;
  /** Plain-language status — never "MTD". */
  statusLabel: StatementsPeriodStatusLabel;
  activeDaysCount: number;
  /** True when the month has any Udhari order or payment activity. */
  hasUdhariActivity: boolean;
  /** Accrual profit shown in the rail — mirrors the `Monthly Profit` hero. */
  displayProfit: number;
  /** True when the month has no recorded entries yet (`—` in the rail). */
  isEmpty: boolean;
  /** True when the statement currently on screen is this month. */
  active: boolean;
}

export interface StatementsHandoffPreset {
  key: "last7" | "last30";
  label: "Last 7 days" | "Last 30 days";
  startDate: string;
  endDate: string;
  days: number;
  /** True when the current statement is a custom range matching this preset. */
  active: boolean;
}

export interface StatementsPeriodsRail {
  months: StatementsPeriodRow[];
  presets: StatementsHandoffPreset[];
}

/** Minimal slice of `MonthlyStatement` the rail needs (keeps tests light). */
export type StatementsRailStatement = Pick<
  MonthlyStatement,
  "mode" | "yearMonth" | "startDate" | "endDate" | "status"
> & {
  netProfit?: number;
  earnedProfit?: number;
  activeDaysCount?: number;
  hasUdhariActivity?: boolean;
  udhariOrderCount?: number;
  udhariPaymentCount?: number;
};

function statementHasUdhariActivity(
  statement: StatementsRailStatement
): boolean {
  return Boolean(
    statement.hasUdhariActivity ||
      (statement.udhariOrderCount ?? 0) > 0 ||
      (statement.udhariPaymentCount ?? 0) > 0
  );
}

const YEAR_MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

function isValidISODate(value: string): boolean {
  if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(value)) {
    return false;
  }
  // Reject calendar overflow such as 2026-02-31 (parse rolls it forward).
  return toISODate(parseISODate(value)) === value;
}

/** UTC-safe day shift built on `parseISODate` / `toISODate` (no local TZ drift). */
function shiftISODateUTC(dateISO: string, deltaDays: number): string {
  const dt = parseISODate(dateISO);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return toISODate(dt);
}

function resolveMonthStatusLabel(
  yearMonth: string,
  todayISO: string,
  viewedYearMonth: string | null,
  currentStatement: StatementsRailStatement
): StatementsPeriodStatusLabel {
  if (isValidISODate(todayISO)) {
    const todayYearMonth = todayISO.slice(0, 7);
    if (yearMonth === todayYearMonth) return "This month";
    if (yearMonth > todayYearMonth) return "Upcoming";
    return "Closed";
  }
  if (viewedYearMonth === yearMonth) {
    if (currentStatement.status === "mtd") return "This month";
    if (currentStatement.status === "upcoming") return "Upcoming";
  }
  return "Closed";
}

export function buildStatementsPeriodsRail({
  availableMonths,
  todayISO,
  currentStatement,
}: {
  availableMonths: ReadonlyArray<AvailableMonthSummary> | null | undefined;
  todayISO: string;
  currentStatement: StatementsRailStatement;
}): StatementsPeriodsRail {
  const safeTodayISO = typeof todayISO === "string" ? todayISO.trim() : "";
  const viewedYearMonth =
    currentStatement.mode === "monthly" &&
    typeof currentStatement.yearMonth === "string" &&
    YEAR_MONTH_RE.test(currentStatement.yearMonth)
      ? currentStatement.yearMonth
      : null;

  // Deduplicate by yearMonth (first wins) and skip malformed entries.
  const monthMap = new Map<string, AvailableMonthSummary>();
  for (const summary of availableMonths ?? []) {
    if (!summary) continue;
    const yearMonth = summary.yearMonth;
    if (typeof yearMonth !== "string" || !YEAR_MONTH_RE.test(yearMonth)) {
      continue;
    }
    if (!monthMap.has(yearMonth)) monthMap.set(yearMonth, summary);
  }

  // The month on screen must always have a rail row, even with zero entries.
  if (viewedYearMonth && !monthMap.has(viewedYearMonth)) {
    monthMap.set(viewedYearMonth, {
      yearMonth: viewedYearMonth,
      shortLabel: formatMonthYear(viewedYearMonth),
      fullLabel: formatMonthYear(viewedYearMonth),
      netProfit: currentStatement.netProfit ?? 0,
      ...(currentStatement.earnedProfit !== undefined
        ? { earnedProfit: currentStatement.earnedProfit }
        : {}),
      totalIncome: 0,
      totalExpenses: 0,
      activeDaysCount: currentStatement.activeDaysCount ?? 0,
      hasUdhariActivity: statementHasUdhariActivity(currentStatement),
    });
  }

  const months: StatementsPeriodRow[] = Array.from(monthMap.keys())
    .sort((a, b) => b.localeCompare(a))
    .map((yearMonth) => {
      const summary = monthMap.get(yearMonth) as AvailableMonthSummary;
      const isViewedMonth = yearMonth === viewedYearMonth;
      // For the viewed month the live statement is authoritative.
      const activeDaysCount = isViewedMonth
        ? currentStatement.activeDaysCount ?? summary.activeDaysCount
        : summary.activeDaysCount;
      const hasUdhariActivity = isViewedMonth
        ? statementHasUdhariActivity(currentStatement) ||
          Boolean(summary.hasUdhariActivity)
        : Boolean(summary.hasUdhariActivity);
      const displayProfit = isViewedMonth
        ? currentStatement.earnedProfit ??
          currentStatement.netProfit ??
          summary.earnedProfit ??
          summary.netProfit
        : summary.earnedProfit ?? summary.netProfit;
      return {
        yearMonth,
        shortMonth: formatMonthNameShort(yearMonth),
        label: formatMonthYear(yearMonth),
        statusLabel: resolveMonthStatusLabel(
          yearMonth,
          safeTodayISO,
          viewedYearMonth,
          currentStatement
        ),
        activeDaysCount,
        hasUdhariActivity,
        displayProfit,
        isEmpty:
          activeDaysCount <= 0 && !hasUdhariActivity && displayProfit === 0,
        active: isViewedMonth,
      };
    });

  const presets: StatementsHandoffPreset[] = [];
  if (isValidISODate(safeTodayISO)) {
    const isCustom = currentStatement.mode === "custom";
    const buildPreset = (
      key: "last7" | "last30",
      label: "Last 7 days" | "Last 30 days",
      days: number
    ): StatementsHandoffPreset => {
      const startDate = shiftISODateUTC(safeTodayISO, -(days - 1));
      const endDate = safeTodayISO;
      return {
        key,
        label,
        startDate,
        endDate,
        days,
        active:
          isCustom &&
          currentStatement.startDate === startDate &&
          currentStatement.endDate === endDate,
      };
    };
    presets.push(
      buildPreset("last7", "Last 7 days", 7),
      buildPreset("last30", "Last 30 days", 30)
    );
  }

  return { months, presets };
}
