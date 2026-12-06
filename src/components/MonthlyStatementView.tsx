"use client";

import * as React from "react";
import {
  AlertCircle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
} from "lucide-react";
import { cn } from "cn";
import { CurrencyAmount } from "@/components/CurrencyAmount";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  formatCompactRangeLabel,
  formatDisplayDate,
  formatINR,
  formatMonthNameShort,
  formatMonthYear,
  formatShortDate,
  formatWeekdayShort,
  shiftYearMonth,
} from "@/lib/format";
import {
  type AvailableMonthSummary,
  type DaySummary,
  type MonthlyStatement,
} from "@/types/ledger";

interface MonthlyStatementViewProps {
  statement: MonthlyStatement;
  availableMonths: AvailableMonthSummary[];
  todayISO: string;
  onSelectMonth: (yearMonth: string) => void;
  onInspectDate: (date: string) => void;
  onOpenUdhari: () => void;
  onOpenSettlePouch?: (yearMonth: string) => void;
}

function dayHasRecordedRow(day: DaySummary): boolean {
  return (
    day.incomeCount > 0 ||
    day.expenseCount > 0 ||
    day.cashAdded > 0 ||
    day.cashDeposited > 0 ||
    day.pouchSaved > 0 ||
    day.pouchDrawerAdjustment !== 0 ||
    day.openingSource === "manual" ||
    day.actualCashCount !== null
  );
}

export function MonthlyStatementView({
  statement,
  availableMonths,
  todayISO,
  onSelectMonth,
  onInspectDate,
  onOpenUdhari,
  onOpenSettlePouch,
}: MonthlyStatementViewProps) {
  const [hoveredDate, setHoveredDate] = React.useState<string | null>(null);
  const [showAllDays, setShowAllDays] = React.useState(false);
  const [showFullMonthChart, setShowFullMonthChart] = React.useState(false);

  const canFocusChartWindow =
    statement.mode === "monthly" &&
    statement.status === "mtd" &&
    statement.days.length > 14 &&
    parseInt(statement.asOfDate.slice(8, 10), 10) <= 14;

  const chartDays = React.useMemo(() => {
    if (!canFocusChartWindow || showFullMonthChart) {
      return statement.days;
    }
    const asOfDayNum = parseInt(statement.asOfDate.slice(8, 10), 10);
    const windowSize = Math.min(statement.days.length, Math.max(asOfDayNum, 10));
    return statement.days.slice(0, windowSize);
  }, [canFocusChartWindow, showFullMonthChart, statement.days, statement.asOfDate]);

  const periodLabel = React.useMemo(() => {
    if (statement.mode === "monthly" && statement.yearMonth) {
      return formatMonthYear(statement.yearMonth);
    }
    return `${formatDisplayDate(statement.startDate)} – ${formatDisplayDate(statement.endDate)}`;
  }, [statement.mode, statement.yearMonth, statement.startDate, statement.endDate]);

  const udhariPeriodLabel = React.useMemo(() => {
    if (statement.mode === "monthly" && statement.yearMonth) {
      return formatMonthNameShort(statement.yearMonth);
    }
    return formatCompactRangeLabel(statement.startDate, statement.endDate);
  }, [statement.mode, statement.yearMonth, statement.startDate, statement.endDate]);

  const fallbackMonth = React.useMemo(() => {
    const activeMonths = availableMonths.filter((m) => m.activeDaysCount > 0);
    if (statement.yearMonth) {
      const prevYM = shiftYearMonth(statement.yearMonth, -1);
      const prevMatch = activeMonths.find((m) => m.yearMonth === prevYM);
      if (prevMatch) return prevMatch;
      return activeMonths.find((m) => m.yearMonth !== statement.yearMonth) ?? null;
    }
    return activeMonths[0] ?? null;
  }, [availableMonths, statement.yearMonth]);

  const showEmptyMonthBanner =
    statement.mode === "monthly" &&
    statement.recordedDays.length === 0 &&
    fallbackMonth !== null;

  const hoveredDay = React.useMemo(
    () =>
      hoveredDate
        ? statement.days.find((d) => d.date === hoveredDate) ?? null
        : null,
    [hoveredDate, statement.days]
  );

  const maxDailyFlow = React.useMemo(() => {
    let max = 0;
    for (const d of statement.days) {
      if (d.totalIncome > max) max = d.totalIncome;
      if (d.totalExpenses > max) max = d.totalExpenses;
    }
    if (max <= 0) return 1000;
    if (max >= 1000) {
      return Math.ceil((max * 1.12) / 1000) * 1000;
    }
    return Math.max(100, Math.ceil((max * 1.12) / 100) * 100);
  }, [statement.days]);

  const chartAxisTicks = React.useMemo(() => {
    const total = chartDays.length;
    if (total === 0) return [];
    if (statement.mode === "monthly") {
      if (total <= 14) {
        return chartDays.map((d, index) => ({
          index,
          label: String(parseInt(d.date.slice(8, 10), 10)),
        }));
      }
      const candidateIndices = [0, 7, 14, 21, total - 1];
      const unique = Array.from(
        new Set(candidateIndices.filter((i) => i >= 0 && i < total))
      );
      return unique.map((index) => ({
        index,
        label: String(parseInt(chartDays[index].date.slice(8, 10), 10)),
      }));
    }
    if (total === 1) {
      return [{ index: 0, label: formatShortDate(chartDays[0].date) }];
    }
    const mid = Math.floor((total - 1) / 2);
    const unique = Array.from(new Set([0, mid, total - 1]));
    return unique.map((index) => ({
      index,
      label: formatShortDate(chartDays[index].date),
    }));
  }, [chartDays, statement.mode]);

  const recordedRows = React.useMemo(
    () => statement.days.filter(dayHasRecordedRow),
    [statement.days]
  );

  const tableRows = showAllDays ? statement.days : recordedRows;
  const showFloatColumn = statement.totalCashAdded > 0;
  const showDepositedColumn = statement.totalCashDeposited > 0;
  const showPouchColumn = statement.totalPouchSaved > 0;

  const summaryLineParts: string[] = [];
  summaryLineParts.push(
    `${statement.activeDaysCount} ${statement.activeDaysCount === 1 ? "active day" : "active days"}`
  );
  if (statement.profitMarginPercent !== null) {
    const formattedMargin =
      statement.profitMarginPercent < 0
        ? `−${Math.abs(statement.profitMarginPercent).toFixed(1)}%`
        : `${statement.profitMarginPercent.toFixed(1)}%`;
    summaryLineParts.push(`${formattedMargin} margin`);
  }
  if (statement.activeDaysCount > 0) {
    summaryLineParts.push(`Avg ${formatINR(statement.avgDailyIncome)}/day`);
  }

  const incomeExpenseTotal = statement.totalIncome + statement.totalExpenses;
  const incomeSharePct =
    incomeExpenseTotal > 0
      ? Math.round((statement.totalIncome / incomeExpenseTotal) * 100)
      : 50;

  const mom = statement.momComparison;

  return (
    <div className="flex flex-col gap-5 bg-background px-4 pt-4 pb-6 sm:px-6 sm:pt-5 print:bg-white print:px-0 print:py-0">
      {/* Clean Single On-Page Title Row (no double heading with TopBar) */}
      <div className="no-print flex flex-wrap items-baseline justify-between gap-2.5">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <h1 className="text-[22px] leading-tight font-medium tracking-[-0.02em] text-foreground sm:text-[24px]">
            {periodLabel}
          </h1>
          <span className="text-xs font-normal text-muted-foreground">
            Monthly Statement
          </span>
        </div>
      </div>

      {/* Print-Only Statement Header */}
      <div className="hidden border-b border-border pb-3 print:block">
        <div className="flex items-baseline justify-between gap-4">
          <h1 className="text-lg font-semibold tracking-tight text-foreground">
            Rashmi Products — Monthly Statement · {periodLabel}
          </h1>
          <span className="num-tabular text-xs font-medium text-muted-foreground">
            {statement.status === "mtd"
              ? `Month to Date (as of ${formatShortDate(statement.asOfDate)})`
              : statement.status === "closed"
                ? "Closed Period"
                : statement.status === "custom"
                  ? "Custom Range"
                  : "Upcoming Period"}
          </span>
        </div>
      </div>

      {/* Quiet 1-click prompt when the current/selected month has no entries yet */}
      {showEmptyMonthBanner && fallbackMonth && (
        <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 text-xs">
          <span className="text-body-ink">
            <strong className="font-semibold text-foreground">{periodLabel}</strong> has no
            entries yet.
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onSelectMonth(fallbackMonth.yearMonth)}
            className="h-7 border-border bg-background text-xs font-medium text-foreground hover:bg-muted"
          >
            <span>View {fallbackMonth.fullLabel} statement</span>
            <ArrowRight data-icon="inline-end" />
          </Button>
        </div>
      )}

      {/* Section 1: Statement Executive Summary (2-Part Top Grid) */}
      <section
        aria-label="Statement executive summary"
        className="grid grid-cols-1 gap-5 lg:grid-cols-[1.55fr_1fr]"
      >
        {/* Left Card — Profit & Loss Overview */}
        <div className="flex flex-col justify-between overflow-hidden rounded-xl border border-border bg-card print-reset print-avoid-break">
          <div className="flex flex-col gap-3 px-5 py-4 sm:py-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-normal text-muted-foreground">
                {statement.mode === "monthly" ? "Net Profit" : "Period Net"}
              </span>
              {statement.status === "mtd" && (
                <span className="num-tabular text-xs font-normal text-muted-foreground">
                  As of {formatShortDate(statement.asOfDate)}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-baseline gap-2.5">
              <CurrencyAmount
                value={statement.netProfit}
                signed
                variant="hero"
                className={cn(
                  "text-[34px] leading-none font-medium tracking-[-0.025em]",
                  statement.netProfit > 0
                    ? "text-income"
                    : statement.netProfit < 0
                      ? "text-expense"
                      : "text-foreground"
                )}
              />

              {mom && (
                <span
                  className={cn(
                    "num-tabular inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium",
                    mom.netDeltaAmount >= 0
                      ? "bg-income-soft text-income"
                      : "bg-expense-soft text-expense"
                  )}
                >
                  {mom.netDeltaPercent !== null ? (
                    <>
                      {mom.netDeltaPercent >= 0 ? (
                        <ArrowUp className="size-3" strokeWidth={1.8} />
                      ) : (
                        <ArrowDown className="size-3" strokeWidth={1.8} />
                      )}
                      <span>
                        {Math.abs(mom.netDeltaPercent).toFixed(1)}% vs{" "}
                        {mom.comparisonRangeLabel}
                      </span>
                    </>
                  ) : (
                    <span>
                      {formatINR(mom.netDeltaAmount, { signed: true })} vs{" "}
                      {mom.comparisonRangeLabel}
                    </span>
                  )}
                </span>
              )}
            </div>

            <p className="num-tabular text-xs text-muted-foreground">
              {summaryLineParts.join(" · ")}
            </p>

            {/* Proportional Income vs Expenses Ratio Bar — crisp Ink vs Forest Green with 2px gap */}
            {incomeExpenseTotal > 0 && (
              <div className="flex flex-col gap-1.5 pt-0.5">
                <div className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-l-full bg-income transition-all"
                    style={{ width: `${incomeSharePct}%` }}
                  />
                  <div
                    className="h-full rounded-r-full bg-foreground/75 transition-all"
                    style={{ width: `${100 - incomeSharePct}%` }}
                  />
                </div>
                <div className="num-tabular flex items-center justify-between text-xs text-muted-foreground">
                  <span>Inflow {incomeSharePct}%</span>
                  <span>Outflow {100 - incomeSharePct}%</span>
                </div>
              </div>
            )}

            {statement.pouchExpenseApplied > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-warm px-3 py-2 text-xs text-muted-foreground">
                <span className="num-tabular">
                  Operating{" "}
                  <span className="font-medium text-foreground">
                    {formatINR(statement.operatingProfit, { signed: true })}
                  </span>{" "}
                  ·{" "}
                  {statement.pouchSettlement
                    ? `Rent & Labour −${formatINR(statement.pouchActualTotal)} (settled ${formatShortDate(statement.pouchSettlement.settledDate)})`
                    : `Pouch reserve −${formatINR(statement.pouchAccruedReserve)} (${formatINR(statement.totalPouchSaved)} funded)`}
                </span>
                {statement.mode === "monthly" &&
                  statement.yearMonth &&
                  onOpenSettlePouch &&
                  (statement.pouchSettlement || statement.totalPouchSaved > 0) && (
                    <button
                      type="button"
                      onClick={() => onOpenSettlePouch(statement.yearMonth!)}
                      className="no-print shrink-0 font-medium text-foreground underline decoration-border underline-offset-4 hover:decoration-foreground"
                    >
                      {statement.pouchSettlement ? "Edit settlement" : "Settle pouch →"}
                    </button>
                  )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 divide-x divide-border border-t border-border">
            <div className="flex flex-col gap-1 px-4 py-3.5 sm:px-5 sm:py-4">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-normal text-muted-foreground">
                  Total Income
                </span>
                {mom && (
                  <span
                    className={cn(
                      "num-tabular hidden text-xs font-medium sm:inline",
                      mom.incomeDeltaAmount >= 0
                        ? "text-income"
                        : "text-muted-foreground"
                    )}
                  >
                    {mom.incomeDeltaPercent !== null
                      ? `${mom.incomeDeltaPercent >= 0 ? "+" : ""}${mom.incomeDeltaPercent.toFixed(1)}% vs ${mom.comparisonRangeLabel}`
                      : `${formatINR(mom.incomeDeltaAmount, { signed: true })} vs ${mom.comparisonRangeLabel}`}
                  </span>
                )}
              </div>
              <CurrencyAmount
                value={statement.totalIncome}
                className="text-[20px] font-medium tracking-[-0.015em] text-income"
              />
              {statement.upiIncome > 0 && (
                <span className="num-tabular flex flex-col gap-0.5 text-xs text-muted-foreground sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-1.5">
                  <span className="whitespace-nowrap">
                    Cash {formatINR(statement.cashIncome)}
                  </span>
                  <span className="hidden sm:inline">·</span>
                  <span className="whitespace-nowrap">
                    UPI {formatINR(statement.upiIncome)}
                  </span>
                </span>
              )}
            </div>

            <div className="flex flex-col gap-1 px-4 py-3.5 sm:px-5 sm:py-4">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-normal text-muted-foreground">
                  Total Expenses
                </span>
                {mom && (
                  <span
                    className={cn(
                      "num-tabular text-xs font-medium",
                      mom.expenseDeltaAmount <= 0
                        ? "text-income"
                        : "text-muted-foreground"
                    )}
                  >
                    {mom.expenseDeltaPercent !== null
                      ? `${mom.expenseDeltaPercent >= 0 ? "+" : ""}${mom.expenseDeltaPercent.toFixed(1)}% vs ${mom.comparisonRangeLabel}`
                      : `${formatINR(mom.expenseDeltaAmount, { signed: true })} vs ${mom.comparisonRangeLabel}`}
                  </span>
                )}
              </div>
              <CurrencyAmount
                value={statement.totalExpenses}
                className="text-[20px] font-medium tracking-[-0.015em] text-foreground"
              />
              {statement.pouchExpenseApplied > 0 && (
                <span className="num-tabular flex flex-col gap-0.5 text-xs text-muted-foreground sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-1.5">
                  <span className="whitespace-nowrap">
                    Daily {formatINR(statement.operatingExpenses)}
                  </span>
                  <span className="hidden sm:inline">·</span>
                  <span className="whitespace-nowrap">
                    {statement.pouchIsSettled ? "Rent & Labour" : "Pouch"}{" "}
                    {formatINR(statement.pouchExpenseApplied)}
                  </span>
                </span>
              )}
              {statement.upiExpenses > 0 && (
                <span className="num-tabular flex flex-col gap-0.5 text-xs text-muted-foreground sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-1.5">
                  <span className="whitespace-nowrap">
                    Daily Cash {formatINR(statement.cashExpenses)}
                  </span>
                  <span className="hidden sm:inline">·</span>
                  <span className="whitespace-nowrap">
                    UPI {formatINR(statement.upiExpenses)}
                  </span>
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Right Card — Cash Reconciliation Bridge */}
        <div className="flex flex-col justify-between overflow-hidden rounded-xl border border-border bg-card print-reset print-avoid-break">
          <div>
            <div className="flex items-center justify-between gap-2 border-b border-border px-5 py-3">
              <h2 className="text-sm font-semibold text-foreground">
                Cash Reconciliation
              </h2>
              {statement.hasCashShortfall ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-expense-soft px-2 py-0.5 text-[11px] font-medium text-expense">
                  <AlertCircle className="size-3" strokeWidth={1.6} aria-hidden="true" />
                  <span>Shortfall</span>
                </span>
              ) : (
                <span className="text-[11px] font-medium text-muted-foreground">
                  Cash drawer
                </span>
              )}
            </div>

            <div className="flex flex-col gap-2 px-5 py-3.5 text-[13px]">
              <div className="flex items-center justify-between gap-3">
                <span className="text-body-ink">
                  Opening cash ({formatShortDate(statement.startDate)})
                </span>
                <CurrencyAmount
                  value={statement.openingCash}
                  className="font-medium text-foreground"
                />
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-body-ink">Cash income</span>
                <CurrencyAmount
                  value={statement.cashIncome}
                  signed={statement.cashIncome > 0}
                  className={cn(
                    "font-medium",
                    statement.cashIncome > 0 ? "text-income" : "text-muted-foreground"
                  )}
                />
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-body-ink">Cash expenses</span>
                <CurrencyAmount
                  value={statement.cashExpenses}
                  forceMinus={statement.cashExpenses > 0}
                  className="font-medium text-body-ink"
                />
              </div>

              {statement.totalCashAdded > 0 && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-body-ink">
                    Cash added
                    {statement.bankWithdrawalAdded > 0 && statement.pocketFloatAdded === 0
                      ? " (Bank/ATM)"
                      : ""}
                  </span>
                  <span className="num-tabular font-medium text-foreground">
                    +{formatINR(statement.totalCashAdded)}
                  </span>
                </div>
              )}

              {statement.totalCashDeposited > 0 && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-body-ink">Cash out / deposited</span>
                  <span className="num-tabular font-medium text-body-ink">
                    −{formatINR(statement.totalCashDeposited)}
                  </span>
                </div>
              )}

              {statement.totalPouchSaved > 0 && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-body-ink">Moved to Pouch</span>
                  <CurrencyAmount
                    value={statement.totalPouchSaved}
                    forceMinus
                    className="font-medium text-body-ink"
                  />
                </div>
              )}

              {statement.pouchDrawerAdjustment !== 0 && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-body-ink">Pouch settlement adj.</span>
                  <span className="num-tabular font-medium text-foreground">
                    {formatINR(statement.pouchDrawerAdjustment, { signed: true })}
                  </span>
                </div>
              )}

              {statement.totalCountVariance !== 0 && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-muted-foreground">
                    Cash count variance ({statement.varianceDaysCount}{" "}
                    {statement.varianceDaysCount === 1 ? "day" : "days"})
                  </span>
                  <span
                    className={cn(
                      "num-tabular font-medium",
                      statement.totalCountVariance > 0
                        ? "text-income"
                        : "text-expense"
                    )}
                  >
                    {formatINR(statement.totalCountVariance, { signed: true })}
                  </span>
                </div>
              )}

              {statement.monthResetAdjustment !== 0 && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-muted-foreground">Month-end cash reset</span>
                  <span className="num-tabular font-medium text-muted-foreground">
                    {formatINR(statement.monthResetAdjustment, { signed: true })}
                  </span>
                </div>
              )}

              {statement.manualOpeningAdjustment !== 0 && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-muted-foreground">Manual opening adj.</span>
                  <span className="num-tabular font-medium text-muted-foreground">
                    {formatINR(statement.manualOpeningAdjustment, { signed: true })}
                  </span>
                </div>
              )}

              <div className="my-0.5 border-t border-border" />

              <div className="flex items-center justify-between gap-3">
                <span className="font-semibold text-foreground">
                  {statement.cashBoxMode === "daily-zero"
                    ? "Net cash flow"
                    : "Closing cash in hand"}
                </span>
                <CurrencyAmount
                  value={statement.closingCash}
                  className={cn(
                    "text-[15px] font-semibold",
                    statement.hasCashShortfall ? "text-expense" : "text-foreground"
                  )}
                />
              </div>
            </div>
          </div>

          {(statement.upiIncome > 0 ||
            statement.upiExpenses > 0 ||
            statement.netPocketReimbursementDue !== 0 ||
            statement.pouchMonthTarget > 0 ||
            statement.totalPouchSaved > 0 ||
            statement.udhariBilledThisMonth > 0 ||
            statement.udhariCollectedThisMonth > 0 ||
            statement.totalOutstandingUdhari > 0) && (
            <div className="flex flex-col gap-1.5 border-t border-border bg-surface-warm/75 px-5 py-3 text-xs">
              {(statement.upiIncome > 0 || statement.upiExpenses > 0) && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-body-ink">
                    Bank / UPI net{" "}
                    <span className="text-[11px] text-muted-foreground">
                      (In {formatINR(statement.upiIncome)} · Out{" "}
                      {formatINR(statement.upiExpenses)})
                    </span>
                  </span>
                  <CurrencyAmount
                    value={statement.upiNet}
                    signed
                    className={cn(
                      "font-semibold",
                      statement.upiNet >= 0 ? "text-income" : "text-expense"
                    )}
                  />
                </div>
              )}

              {statement.netPocketReimbursementDue !== 0 && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-body-ink">
                    {statement.netPocketReimbursementDue > 0
                      ? "Pocket reimbursement due"
                      : "Pocket over-reimbursed"}
                  </span>
                  <span className="num-tabular font-semibold text-udhari">
                    {formatINR(Math.abs(statement.netPocketReimbursementDue))}
                  </span>
                </div>
              )}

              {(statement.pouchMonthTarget > 0 || statement.totalPouchSaved > 0) && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-body-ink">
                    Rent &amp; Labour Pouch
                    {statement.pouchIsSettled ? " (Settled)" : ""}
                  </span>
                  <span className="num-tabular font-semibold text-foreground">
                    {formatINR(statement.totalPouchSaved + statement.pouchRolledIn)}
                    {statement.pouchMonthTarget > 0 && (
                      <span className="font-normal text-muted-foreground">
                        {" "}
                        / {formatINR(statement.pouchMonthTarget)}
                      </span>
                    )}
                  </span>
                </div>
              )}

              {(statement.udhariBilledThisMonth > 0 ||
                statement.udhariCollectedThisMonth > 0 ||
                statement.totalOutstandingUdhari > 0) && (
                <div className="flex items-start justify-between gap-3 pt-1 text-xs">
                  <div className="flex min-w-0 flex-col">
                    <span className="text-body-ink">
                      Udhari ({udhariPeriodLabel})
                    </span>
                    <span className="num-tabular text-[11px] text-muted-foreground">
                      Billed {formatINR(statement.udhariBilledThisMonth)} · Paid{" "}
                      {formatINR(statement.udhariCollectedThisMonth)}
                    </span>
                  </div>

                  {statement.totalOutstandingUdhari > 0 && (
                    <button
                      type="button"
                      onClick={onOpenUdhari}
                      className="no-print num-tabular inline-flex shrink-0 items-center gap-1 font-semibold text-udhari hover:underline"
                    >
                      <span>
                        Pending {formatINR(statement.totalOutstandingUdhari)}
                      </span>
                      <ArrowRight className="size-3" strokeWidth={1.6} />
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Section 2: Focused Daily Cashflow Chart */}
      <section
        aria-label="Daily cashflow chart"
        className="overflow-hidden rounded-xl border border-border bg-card print-reset print-avoid-break"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <h2 className="text-sm font-semibold text-foreground">
              Daily Cashflow
            </h2>
            <span className="text-xs text-muted-foreground">Cash + UPI</span>
            <div className="flex items-center gap-3 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-[2px] bg-income" aria-hidden="true" />
                <span>Income</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="size-2 rounded-[2px] bg-foreground/75"
                  aria-hidden="true"
                />
                <span>Expenses</span>
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="num-tabular text-xs text-muted-foreground">
              {hoveredDay ? (
                <span className="text-foreground">
                  <span className="font-medium">
                    {formatWeekdayShort(hoveredDay.date)}
                  </span>{" "}
                  · In{" "}
                  <span className="font-medium text-income">
                    {formatINR(hoveredDay.totalIncome)}
                  </span>{" "}
                  · Out{" "}
                  <span className="font-medium text-foreground">
                    {formatINR(hoveredDay.totalExpenses)}
                  </span>{" "}
                  · Net{" "}
                  <span
                    className={cn(
                      "font-medium",
                      hoveredDay.dayNet >= 0 ? "text-income" : "text-expense"
                    )}
                  >
                    {formatINR(hoveredDay.dayNet, { signed: true })}
                  </span>
                </span>
              ) : statement.bestDay ? (
                <span>
                  Best day:{" "}
                  <span className="font-medium text-foreground">
                    {formatWeekdayShort(statement.bestDay.date)}
                  </span>{" "}
                  (
                  <span
                    className={cn(
                      "font-medium",
                      statement.bestDay.dayNet >= 0
                        ? "text-income"
                        : "text-expense"
                    )}
                  >
                    {formatINR(statement.bestDay.dayNet, { signed: true })}
                  </span>
                  )
                </span>
              ) : (
                <span>No active days</span>
              )}
            </div>

            {canFocusChartWindow && (
              <div
                role="group"
                aria-label="Chart date range"
                className="no-print inline-flex items-center rounded-lg bg-muted p-0.5 text-[11px]"
              >
                <button
                  type="button"
                  onClick={() => setShowFullMonthChart(false)}
                  className={cn(
                    "num-tabular rounded-md px-2 py-0.5 font-medium transition-colors",
                    !showFullMonthChart
                      ? "bg-card text-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  Days 1–{Math.min(statement.days.length, Math.max(parseInt(statement.asOfDate.slice(8, 10), 10), 10))}
                </button>
                <button
                  type="button"
                  onClick={() => setShowFullMonthChart(true)}
                  className={cn(
                    "num-tabular rounded-md px-2 py-0.5 font-medium transition-colors",
                    showFullMonthChart
                      ? "bg-card text-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  All {statement.days.length}d
                </button>
              </div>
            )}
          </div>
        </div>

        {statement.activeDaysCount === 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-6 text-xs text-muted-foreground">
            <span>No transactions recorded in {periodLabel}.</span>
            {fallbackMonth && !showEmptyMonthBanner && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onSelectMonth(fallbackMonth.yearMonth)}
                className="no-print h-7 border-border bg-background text-xs font-medium text-foreground"
              >
                <span>View {fallbackMonth.fullLabel}</span>
                <ArrowRight data-icon="inline-end" />
              </Button>
            )}
          </div>
        ) : (
          <div className="px-5 pt-4 pb-3.5">
            <div className="grid grid-cols-[auto_1fr] gap-2.5 sm:gap-3">
              {/* Dedicated Left Y-Axis Gutter (aligned directly to gridlines) */}
              <div className="num-tabular relative h-36 min-w-10 text-right text-[10px] leading-none font-medium text-muted-foreground">
                <span className="block">{formatINR(maxDailyFlow)}</span>
                <span className="absolute top-1/2 right-0 -translate-y-1/2">
                  {formatINR(Math.round(maxDailyFlow / 2))}
                </span>
                <span className="absolute right-0 bottom-0">₹0</span>
              </div>

              <div>
                <div className="relative">
                  {/* Faint Horizontal Accounting Ledger Gridlines */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 flex flex-col justify-between pb-px"
                  >
                    <div className="border-t border-dashed border-border/75" />
                    <div className="border-t border-dashed border-border/60" />
                    <div className="h-px" />
                  </div>

                  <div
                    className="relative flex h-36 items-end gap-1 border-b border-border pb-px sm:gap-1.5"
                    role="list"
                    aria-label="Daily income and expense bars"
                  >
                    {chartDays.map((day) => {
                      const incomePct =
                        day.totalIncome > 0
                          ? Math.max(4, Math.round((day.totalIncome / maxDailyFlow) * 100))
                          : 0;
                      const expensePct =
                        day.totalExpenses > 0
                          ? Math.max(4, Math.round((day.totalExpenses / maxDailyFlow) * 100))
                          : 0;
                      const isHovered = hoveredDate === day.date;
                      const isFuture = Boolean(todayISO) && day.date > todayISO;
                      const hasActivity = day.totalIncome > 0 || day.totalExpenses > 0;

                      return (
                        <button
                          key={day.date}
                          type="button"
                          role="listitem"
                          onClick={() => onInspectDate(day.date)}
                          onMouseEnter={() => setHoveredDate(day.date)}
                          onMouseLeave={() =>
                            setHoveredDate((prev) => (prev === day.date ? null : prev))
                          }
                          onFocus={() => setHoveredDate(day.date)}
                          onBlur={() =>
                            setHoveredDate((prev) => (prev === day.date ? null : prev))
                          }
                          aria-label={`${formatDisplayDate(day.date)}: Income ${formatINR(day.totalIncome)}, Expenses ${formatINR(day.totalExpenses)}, Net ${formatINR(day.dayNet, { signed: true })}`}
                          className={cn(
                            "group relative flex h-full min-w-0 flex-1 items-end justify-center gap-[3px] rounded-t-[4px] px-0.5 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-foreground/40",
                            isHovered ? "bg-foreground/[0.055]" : "hover:bg-foreground/[0.03]"
                          )}
                        >
                          {hasActivity ? (
                            <>
                              {day.totalIncome > 0 && (
                                <span
                                  className={cn(
                                    "w-full max-w-[16px] rounded-t-[3px] bg-income transition-opacity",
                                    !isHovered && "opacity-90"
                                  )}
                                  style={{ height: `${incomePct}%` }}
                                />
                              )}
                              {day.totalExpenses > 0 && (
                                <span
                                  className={cn(
                                    "w-full max-w-[16px] rounded-t-[3px] bg-foreground/75 transition-opacity",
                                    isHovered && "bg-foreground"
                                  )}
                                  style={{ height: `${expensePct}%` }}
                                />
                              )}
                            </>
                          ) : (
                            <span
                              className={cn(
                                "h-[2px] w-full max-w-[14px] rounded-full",
                                isFuture ? "bg-border/50" : "bg-border"
                              )}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Synchronized 1:1 X-Axis Ticks centered directly under each bar slot */}
                {chartDays.length <= 14 ? (
                  <div className="mt-2 flex items-center gap-1 text-[11px] text-muted-foreground sm:gap-1.5">
                    {chartDays.map((day) => (
                      <span
                        key={day.date}
                        className="num-tabular min-w-0 flex-1 text-center"
                      >
                        {parseInt(day.date.slice(8, 10), 10)}
                      </span>
                    ))}
                  </div>
                ) : (
                  chartAxisTicks.length > 0 && (
                    <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground">
                      {chartAxisTicks.map((tick) => (
                        <span key={tick.index} className="num-tabular">
                          {tick.label}
                        </span>
                      ))}
                    </div>
                  )
                )}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Section 3: Ledger Breakdowns */}
      {/* 1. Party & Expense Breakdown */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="overflow-hidden rounded-xl border border-border bg-card print-reset print-avoid-break">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <h2 className="text-sm font-semibold text-foreground">
              Income by Party
            </h2>
            <CurrencyAmount
              value={statement.totalIncome}
              className="text-sm font-semibold text-income"
            />
          </div>
          {statement.incomeByParty.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">
              No income entries in this period.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/50 hover:bg-muted/50">
                  <TableHead className="px-4 text-xs text-muted-foreground">
                    Party
                  </TableHead>
                  <TableHead className="text-right text-xs text-muted-foreground">
                    Entries
                  </TableHead>
                  <TableHead className="text-right text-xs text-muted-foreground">
                    Share
                  </TableHead>
                  <TableHead className="pr-4 text-right text-xs text-muted-foreground">
                    Total
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {statement.incomeByParty.map((row) => (
                  <TableRow key={row.name} className="text-[13px]">
                    <TableCell className="px-4 whitespace-normal font-medium text-body-ink">
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <span>{row.name}</span>
                        {row.deltaPercent !== undefined &&
                          row.deltaPercent !== null &&
                          mom && (
                            <span
                              className={cn(
                                "num-tabular whitespace-nowrap text-[11px] font-medium",
                                row.deltaPercent >= 0
                                  ? "text-income"
                                  : "text-muted-foreground"
                              )}
                            >
                              {row.deltaPercent >= 0 ? "+" : ""}
                              {row.deltaPercent.toFixed(0)}% vs {mom.comparisonRangeLabel}
                            </span>
                          )}
                      </div>
                    </TableCell>
                    <TableCell className="num-tabular text-right text-muted-foreground">
                      {row.count}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-2">
                        <div className="hidden h-1.5 w-12 overflow-hidden rounded-full bg-muted xl:block">
                          <div
                            className="h-full rounded-full bg-income/80"
                            style={{ width: `${Math.min(100, row.sharePercent)}%` }}
                          />
                        </div>
                        <span className="num-tabular text-xs text-muted-foreground">
                          {row.sharePercent.toFixed(1)}%
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="pr-4 text-right">
                      <CurrencyAmount
                        value={row.total}
                        className="font-semibold text-income"
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </section>

        <section className="overflow-hidden rounded-xl border border-border bg-card print-reset print-avoid-break">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <h2 className="text-sm font-semibold text-foreground">
              Expenses by Category
            </h2>
            <CurrencyAmount
              value={statement.totalExpenses}
              className="text-sm font-semibold text-foreground"
            />
          </div>
          {statement.expensesByLabel.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">
              No expense entries in this period.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/50 hover:bg-muted/50">
                  <TableHead className="px-4 text-xs text-muted-foreground">
                    Category
                  </TableHead>
                  <TableHead className="text-right text-xs text-muted-foreground">
                    Entries
                  </TableHead>
                  <TableHead className="text-right text-xs text-muted-foreground">
                    Share
                  </TableHead>
                  <TableHead className="pr-4 text-right text-xs text-muted-foreground">
                    Total
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {statement.expensesByLabel.map((row) => (
                  <TableRow key={row.name} className="text-[13px]">
                    <TableCell className="px-4 whitespace-normal font-medium text-body-ink">
                      {row.name}
                    </TableCell>
                    <TableCell className="num-tabular text-right text-muted-foreground">
                      {row.count}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-2">
                        <div className="hidden h-1.5 w-12 overflow-hidden rounded-full bg-muted xl:block">
                          <div
                            className="h-full rounded-full bg-foreground/70"
                            style={{ width: `${Math.min(100, row.sharePercent)}%` }}
                          />
                        </div>
                        <span className="num-tabular text-xs text-muted-foreground">
                          {row.sharePercent.toFixed(1)}%
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="pr-4 text-right">
                      <CurrencyAmount
                        value={row.total}
                        className="font-semibold text-foreground"
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </section>
      </div>

      {/* 2. Day-by-Day Statement Table */}
      <section className="overflow-hidden rounded-xl border border-border bg-card print-reset">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div className="flex items-baseline gap-2.5">
            <h2 className="text-sm font-semibold text-foreground">
              Daily Statement
            </h2>
            <span className="hidden text-xs text-muted-foreground sm:inline">
              Click a row to open in Daily Cashbook
            </span>
          </div>

          <div
            role="group"
            aria-label="Statement day filter"
            className="no-print inline-flex items-center rounded-lg border border-border bg-muted/60 p-0.5 text-xs"
          >
            <button
              type="button"
              onClick={() => setShowAllDays(false)}
              className={cn(
                "num-tabular rounded-md px-2.5 py-1 font-medium transition-colors",
                !showAllDays
                  ? "bg-card text-foreground shadow-2xs"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              Recorded days ({recordedRows.length})
            </button>
            <button
              type="button"
              onClick={() => setShowAllDays(true)}
              className={cn(
                "num-tabular rounded-md px-2.5 py-1 font-medium transition-colors",
                showAllDays
                  ? "bg-card text-foreground shadow-2xs"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              All days ({statement.days.length})
            </button>
          </div>
        </div>

        {tableRows.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">
            No recorded activity in {periodLabel}. Switch to &ldquo;All days&rdquo; to
            inspect calendar dates.
          </p>
        ) : (
          <>
            {/* Mobile Stacked Daily Cards (< 640px — zero horizontal clipping!) */}
            <div className="divide-y divide-border/75 sm:hidden">
              {tableRows.map((day) => {
                const isRecorded = dayHasRecordedRow(day);
                const isFuture = Boolean(todayISO) && day.date > todayISO;
                const hasFlows =
                  day.incomeCount > 0 ||
                  day.expenseCount > 0 ||
                  day.pouchSaved > 0;
                return (
                  <button
                    key={day.date}
                    type="button"
                    onClick={() => onInspectDate(day.date)}
                    className={cn(
                      "flex w-full flex-col gap-1.5 px-4 py-3 text-left transition-colors hover:bg-surface-warm/70",
                      !isRecorded && isFuture && "opacity-55"
                    )}
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-medium text-foreground">
                        {formatDisplayDate(day.date)}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        Closing{" "}
                        <CurrencyAmount
                          value={day.effectiveClosingCash}
                          className={cn(
                            "text-sm font-semibold",
                            day.hasCashShortfall
                              ? "text-expense"
                              : "text-foreground"
                          )}
                        />
                      </span>
                    </div>
                    <div className="num-tabular flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                      <span>
                        In{" "}
                        <span className="font-medium text-income">
                          {hasFlows || day.totalIncome > 0
                            ? formatINR(day.totalIncome)
                            : "—"}
                        </span>
                        {" · "}Out{" "}
                        <span className="font-medium text-foreground">
                          {hasFlows || day.totalExpenses > 0
                            ? formatINR(day.totalExpenses)
                            : "—"}
                        </span>
                        {day.pouchSaved > 0 && (
                          <> · Pouch {formatINR(day.pouchSaved)}</>
                        )}
                      </span>
                      <span
                        className={cn(
                          "font-medium",
                          !hasFlows
                            ? "text-muted-foreground"
                            : day.dayNet >= 0
                              ? "text-income"
                              : "text-expense"
                        )}
                      >
                        {hasFlows ? formatINR(day.dayNet, { signed: true }) : "—"}
                      </span>
                    </div>
                  </button>
                );
              })}

              {/* Mobile Period Total Footer Card */}
              <div className="flex flex-col gap-1 bg-surface-warm px-4 py-3 text-xs">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-semibold text-foreground">
                    {statement.mode === "monthly" ? "Month Total" : "Period Total"}
                  </span>
                  <CurrencyAmount
                    value={statement.netProfit}
                    signed
                    className={cn(
                      "text-sm font-semibold",
                      statement.netProfit >= 0 ? "text-income" : "text-expense"
                    )}
                  />
                </div>
                <div className="num-tabular flex flex-wrap items-center justify-between gap-2 text-muted-foreground">
                  <span>
                    In <span className="font-medium text-income">{formatINR(statement.totalIncome)}</span>
                    {" · "}Out <span className="font-medium text-foreground">{formatINR(statement.totalExpenses)}</span>
                  </span>
                  {statement.cashBoxMode !== "daily-zero" && (
                    <span>
                      Closing{" "}
                      <span
                        className={cn(
                          "font-semibold",
                          statement.hasCashShortfall ? "text-expense" : "text-foreground"
                        )}
                      >
                        {formatINR(statement.closingCash)}
                      </span>
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Desktop Full Tabular Statement (>= 640px) */}
            <div className="hidden overflow-x-auto sm:block">
              <Table>
            <TableHeader>
              <TableRow className="bg-muted/60 hover:bg-muted/60">
                <TableHead className="px-4 text-xs text-muted-foreground">
                  Date
                </TableHead>
                <TableHead className="text-right text-xs text-muted-foreground">
                  Opening
                </TableHead>
                {showFloatColumn && (
                  <TableHead className="text-right text-xs text-muted-foreground">
                    Float
                  </TableHead>
                )}
                {showDepositedColumn && (
                  <TableHead className="text-right text-xs text-muted-foreground">
                    Deposited
                  </TableHead>
                )}
                {showPouchColumn && (
                  <TableHead className="text-right text-xs text-muted-foreground">
                    Pouch
                  </TableHead>
                )}
                <TableHead className="text-right text-xs text-muted-foreground">
                  Income
                </TableHead>
                <TableHead className="text-right text-xs text-muted-foreground">
                  Expenses
                </TableHead>
                <TableHead className="text-right text-xs text-muted-foreground">
                  Day Net
                </TableHead>
                <TableHead className="pr-4 text-right text-xs text-muted-foreground">
                  Closing
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tableRows.map((day) => {
                const isRecorded = dayHasRecordedRow(day);
                const isFuture = Boolean(todayISO) && day.date > todayISO;
                const hasFlows =
                  day.incomeCount > 0 ||
                  day.expenseCount > 0 ||
                  day.pouchSaved > 0;
                return (
                  <TableRow
                    key={day.date}
                    onClick={() => onInspectDate(day.date)}
                    className={cn(
                      "cursor-pointer text-[13px] hover:bg-muted/50",
                      !isRecorded && isFuture && "opacity-55"
                    )}
                  >
                    <TableCell className="px-4 font-medium text-body-ink">
                      <span>{formatDisplayDate(day.date)}</span>
                    </TableCell>
                    <TableCell className="num-tabular text-right text-body-ink">
                      {formatINR(day.openingCash)}
                    </TableCell>
                    {showFloatColumn && (
                      <TableCell className="num-tabular text-right text-muted-foreground">
                        {day.cashAdded > 0 ? formatINR(day.cashAdded) : "—"}
                      </TableCell>
                    )}
                    {showDepositedColumn && (
                      <TableCell className="num-tabular text-right text-muted-foreground">
                        {day.cashDeposited > 0 ? formatINR(day.cashDeposited) : "—"}
                      </TableCell>
                    )}
                    {showPouchColumn && (
                      <TableCell className="num-tabular text-right text-muted-foreground">
                        {day.pouchSaved > 0 ? formatINR(day.pouchSaved) : "—"}
                      </TableCell>
                    )}
                    <TableCell
                      className={cn(
                        "num-tabular text-right font-medium",
                        day.totalIncome > 0 ? "text-income" : "text-muted-foreground"
                      )}
                    >
                      {hasFlows || day.totalIncome > 0
                        ? formatINR(day.totalIncome)
                        : "—"}
                    </TableCell>
                    <TableCell
                      className={cn(
                        "num-tabular text-right font-medium",
                        day.totalExpenses > 0
                          ? "text-foreground"
                          : "text-muted-foreground"
                      )}
                    >
                      {hasFlows || day.totalExpenses > 0
                        ? formatINR(day.totalExpenses)
                        : "—"}
                    </TableCell>
                    <TableCell
                      className={cn(
                        "num-tabular text-right font-medium",
                        !hasFlows
                          ? "text-muted-foreground"
                          : day.dayNet >= 0
                            ? "text-income"
                            : "text-expense"
                      )}
                    >
                      {hasFlows ? formatINR(day.dayNet, { signed: true }) : "—"}
                    </TableCell>
                    <TableCell
                      className={cn(
                        "num-tabular pr-4 text-right font-semibold",
                        day.hasCashShortfall ? "text-expense" : "text-foreground"
                      )}
                    >
                      {formatINR(day.effectiveClosingCash)}
                      {day.countVariance !== null && day.countVariance !== 0 && (
                        <span className="ml-1 text-[10px] font-medium text-muted-foreground">
                          ({formatINR(day.countVariance, { signed: true })})
                        </span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
            <TableFooter className="bg-muted/35 font-semibold">
              <TableRow className="text-[13px] hover:bg-muted/35">
                <TableCell className="px-4 text-foreground">
                  {statement.mode === "monthly" ? "Month Total" : "Period Total"}
                </TableCell>
                <TableCell className="num-tabular text-right text-muted-foreground">
                  {statement.cashBoxMode === "daily-zero"
                    ? "—"
                    : formatINR(statement.openingCash)}
                </TableCell>
                {showFloatColumn && (
                  <TableCell className="num-tabular text-right text-foreground">
                    {formatINR(statement.totalCashAdded)}
                  </TableCell>
                )}
                {showDepositedColumn && (
                  <TableCell className="num-tabular text-right text-foreground">
                    {formatINR(statement.totalCashDeposited)}
                  </TableCell>
                )}
                {showPouchColumn && (
                  <TableCell className="num-tabular text-right text-foreground">
                    {formatINR(statement.totalPouchSaved)}
                  </TableCell>
                )}
                <TableCell className="num-tabular text-right text-income">
                  {formatINR(statement.totalIncome)}
                </TableCell>
                <TableCell className="num-tabular text-right text-foreground">
                  {formatINR(statement.totalExpenses)}
                </TableCell>
                <TableCell
                  className={cn(
                    "num-tabular text-right",
                    statement.netProfit >= 0 ? "text-income" : "text-expense"
                  )}
                >
                  {formatINR(statement.netProfit, { signed: true })}
                </TableCell>
                <TableCell
                  className={cn(
                    "num-tabular pr-4 text-right",
                    statement.hasCashShortfall ? "text-expense" : "text-foreground"
                  )}
                >
                  {statement.cashBoxMode === "daily-zero"
                    ? "—"
                    : formatINR(statement.closingCash)}
                </TableCell>
              </TableRow>
            </TableFooter>
              </Table>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
