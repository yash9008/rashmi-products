"use client";

import * as React from "react";
import {
  AlertCircle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
} from "lucide-react";
import { cn } from "cn";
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
    return max > 0 ? max : 1;
  }, [statement.days]);

  const chartAxisTicks = React.useMemo(() => {
    const total = statement.days.length;
    if (total === 0) return [];
    if (statement.mode === "monthly") {
      const candidateIndices = [0, 7, 14, 21, total - 1];
      const unique = Array.from(
        new Set(candidateIndices.filter((i) => i >= 0 && i < total))
      );
      return unique.map((index) => ({
        index,
        label: String(parseInt(statement.days[index].date.slice(8, 10), 10)),
      }));
    }
    if (total === 1) {
      return [{ index: 0, label: formatShortDate(statement.days[0].date) }];
    }
    const mid = Math.floor((total - 1) / 2);
    const unique = Array.from(new Set([0, mid, total - 1]));
    return unique.map((index) => ({
      index,
      label: formatShortDate(statement.days[index].date),
    }));
  }, [statement.days, statement.mode]);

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
    summaryLineParts.push(`${statement.profitMarginPercent.toFixed(1)}% margin`);
  }
  if (statement.activeDaysCount > 0) {
    summaryLineParts.push(`Avg ${formatINR(statement.avgDailyIncome)}/day`);
  }

  const mom = statement.momComparison;

  return (
    <div className="flex flex-col gap-5 bg-background px-4 py-5 sm:px-6 print:bg-white print:px-0 print:py-0">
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
          <div className="flex flex-col gap-2 px-5 py-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted-foreground">
                {statement.mode === "monthly" ? "Net Profit" : "Period Net"}
              </span>
              {statement.status === "mtd" && (
                <span className="num-tabular text-[11px] font-medium text-muted-foreground">
                  As of {formatShortDate(statement.asOfDate)}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-baseline gap-2.5">
              <span
                className={cn(
                  "num-tabular text-[28px] leading-tight font-semibold tracking-[-0.02em]",
                  statement.netProfit >= 0 ? "text-income" : "text-expense"
                )}
              >
                {formatINR(statement.netProfit, { signed: true })}
              </span>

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
                        <ArrowUp className="size-3" />
                      ) : (
                        <ArrowDown className="size-3" />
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

            {statement.pouchExpenseApplied > 0 && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                <span className="num-tabular">
                  Operating{" "}
                  <span className="font-medium text-foreground">
                    {formatINR(statement.operatingProfit, { signed: true })}
                  </span>{" "}
                  ·{" "}
                  {statement.pouchSettlement
                    ? `Rent & Labour −${formatINR(statement.pouchActualTotal)} (settled ${formatShortDate(statement.pouchSettlement.settledDate)})`
                    : `Rent & Labour reserve −${formatINR(statement.pouchAccruedReserve)} (pending settlement)`}
                </span>
                {statement.mode === "monthly" &&
                  statement.yearMonth &&
                  onOpenSettlePouch &&
                  (statement.pouchSettlement || statement.totalPouchSaved > 0) && (
                    <button
                      type="button"
                      onClick={() => onOpenSettlePouch(statement.yearMonth!)}
                      className="no-print font-medium text-udhari hover:underline"
                    >
                      {statement.pouchSettlement ? "Edit settlement" : "Settle pouch →"}
                    </button>
                  )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 divide-y divide-border border-t border-border sm:grid-cols-2 sm:divide-x sm:divide-y-0">
            <div className="flex flex-col gap-1 px-5 py-4">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">
                  Total Income
                </span>
                {mom && (
                  <span
                    className={cn(
                      "num-tabular text-[11px] font-medium",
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
              <span className="num-tabular text-lg font-semibold tracking-[-0.015em] text-income">
                {formatINR(statement.totalIncome)}
              </span>
              {statement.upiIncome > 0 && (
                <span className="num-tabular text-[11px] text-muted-foreground">
                  Cash {formatINR(statement.cashIncome)} · UPI{" "}
                  {formatINR(statement.upiIncome)}
                </span>
              )}
            </div>

            <div className="flex flex-col gap-1 px-5 py-4">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">
                  Total Expenses
                </span>
                {mom && (
                  <span
                    className={cn(
                      "num-tabular text-[11px] font-medium",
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
              <span className="num-tabular text-lg font-semibold tracking-[-0.015em] text-foreground">
                {formatINR(statement.totalExpenses)}
              </span>
              {statement.pouchExpenseApplied > 0 && (
                <span className="num-tabular text-[11px] text-muted-foreground">
                  Daily {formatINR(statement.operatingExpenses)} ·{" "}
                  {statement.pouchIsSettled ? "Rent & Labour" : "Pouch reserve"}{" "}
                  {formatINR(statement.pouchExpenseApplied)}
                </span>
              )}
              {statement.upiExpenses > 0 && (
                <span className="num-tabular text-[11px] text-muted-foreground">
                  Daily Cash {formatINR(statement.cashExpenses)} · UPI{" "}
                  {formatINR(statement.upiExpenses)}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Right Card — Cash Reconciliation Bridge */}
        <div className="flex flex-col justify-between overflow-hidden rounded-xl border border-border bg-card print-reset print-avoid-break">
          <div>
            <div className="flex items-center justify-between gap-2 border-b border-border px-5 py-3.5">
              <h2 className="text-sm font-semibold text-foreground">
                Cash Reconciliation
              </h2>
              <span
                className={cn(
                  "num-tabular inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold",
                  statement.hasCashShortfall
                    ? "bg-expense-soft text-expense"
                    : "bg-muted text-foreground"
                )}
              >
                {statement.hasCashShortfall && (
                  <AlertCircle className="size-3.5" aria-hidden="true" />
                )}
                <span>
                  {statement.cashBoxMode === "daily-zero" ? "Net flow" : "Closing"}{" "}
                  {formatINR(statement.closingCash)}
                </span>
              </span>
            </div>

            <div className="flex flex-col gap-2 px-5 py-4 text-[13px]">
              <div className="flex items-center justify-between gap-3">
                <span className="text-body-ink">
                  Opening cash ({formatShortDate(statement.startDate)})
                </span>
                <span className="num-tabular font-medium text-foreground">
                  {formatINR(statement.openingCash)}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-body-ink">+ Cash income</span>
                <span
                  className={cn(
                    "num-tabular font-medium",
                    statement.cashIncome > 0 ? "text-income" : "text-muted-foreground"
                  )}
                >
                  {statement.cashIncome > 0
                    ? formatINR(statement.cashIncome, { signed: true })
                    : formatINR(0)}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-body-ink">− Cash expenses</span>
                <span className="num-tabular font-medium text-body-ink">
                  {statement.cashExpenses > 0
                    ? `−${formatINR(statement.cashExpenses)}`
                    : formatINR(0)}
                </span>
              </div>

              {statement.totalCashAdded > 0 && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-body-ink">
                    + Cash added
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
                  <span className="text-body-ink">− Cash out / deposited</span>
                  <span className="num-tabular font-medium text-body-ink">
                    −{formatINR(statement.totalCashDeposited)}
                  </span>
                </div>
              )}

              {statement.totalPouchSaved > 0 && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-body-ink">− Moved to Pouch</span>
                  <span className="num-tabular font-medium text-body-ink">
                    −{formatINR(statement.totalPouchSaved)}
                  </span>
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
                <span
                  className={cn(
                    "num-tabular font-semibold",
                    statement.hasCashShortfall ? "text-expense" : "text-foreground"
                  )}
                >
                  {formatINR(statement.closingCash)}
                </span>
              </div>

              {(statement.upiIncome > 0 || statement.upiExpenses > 0) && (
                <div className="flex items-center justify-between gap-3 pt-1 text-xs">
                  <span className="text-muted-foreground">
                    Bank / UPI net (In {formatINR(statement.upiIncome)} · Out{" "}
                    {formatINR(statement.upiExpenses)})
                  </span>
                  <span
                    className={cn(
                      "num-tabular font-semibold",
                      statement.upiNet >= 0 ? "text-income" : "text-expense"
                    )}
                  >
                    {formatINR(statement.upiNet, { signed: true })}
                  </span>
                </div>
              )}

              {statement.netPocketReimbursementDue !== 0 && (
                <div className="flex items-center justify-between gap-3 text-xs">
                  <span className="text-muted-foreground">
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
                <div className="flex items-center justify-between gap-3 pt-1 text-xs">
                  <span className="text-muted-foreground">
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
            </div>
          </div>

          {(statement.udhariBilledThisMonth > 0 ||
            statement.udhariCollectedThisMonth > 0 ||
            statement.totalOutstandingUdhari > 0) && (
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-border bg-muted/25 px-5 py-2.5 text-[11px]">
              <span className="num-tabular text-muted-foreground">
                Udhari ({udhariPeriodLabel}): Billed{" "}
                <span className="font-medium text-foreground">
                  {formatINR(statement.udhariBilledThisMonth)}
                </span>{" "}
                · Collected{" "}
                <span className="font-medium text-income">
                  {formatINR(statement.udhariCollectedThisMonth)}
                </span>{" "}
                (incl. in Income)
              </span>

              {statement.totalOutstandingUdhari > 0 && (
                <button
                  type="button"
                  onClick={onOpenUdhari}
                  className="no-print num-tabular inline-flex shrink-0 items-center gap-1 font-semibold text-udhari hover:underline"
                >
                  <span>
                    Pending {formatINR(statement.totalOutstandingUdhari)} as of{" "}
                    {formatShortDate(statement.asOfDate)}
                  </span>
                  <ArrowRight className="size-3" />
                </button>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Section 2: Calm Daily Cashflow Chart */}
      <section
        aria-label="Daily cashflow chart"
        className="overflow-hidden rounded-xl border border-border bg-card print-reset print-avoid-break"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-4">
            <h2 className="text-sm font-semibold text-foreground">
              Daily Cashflow
            </h2>
            <div className="flex items-center gap-3 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-xs bg-income/80" aria-hidden="true" />
                <span>Income</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="size-2 rounded-xs bg-foreground/40"
                  aria-hidden="true"
                />
                <span>Expenses</span>
              </span>
            </div>
          </div>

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
                    "font-semibold",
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
                    "font-semibold",
                    statement.bestDay.dayNet >= 0 ? "text-income" : "text-expense"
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
            <div className="mb-1 flex items-center justify-end">
              <span className="num-tabular text-[10px] font-medium text-muted-foreground">
                Peak {formatINR(maxDailyFlow)}
              </span>
            </div>

            <div
              className="flex h-36 items-end gap-[3px] border-b border-border pb-px sm:gap-1"
              role="list"
              aria-label="Daily income and expense bars"
            >
              {statement.days.map((day) => {
                const incomePct =
                  day.totalIncome > 0
                    ? Math.max(3, Math.round((day.totalIncome / maxDailyFlow) * 100))
                    : 0;
                const expensePct =
                  day.totalExpenses > 0
                    ? Math.max(3, Math.round((day.totalExpenses / maxDailyFlow) * 100))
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
                      "group relative flex h-full min-w-0 flex-1 items-end justify-center gap-[2px] rounded-t-sm px-px transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-foreground/50",
                      isHovered ? "bg-muted/70" : "hover:bg-muted/40"
                    )}
                  >
                    {hasActivity ? (
                      <>
                        <span
                          className={cn(
                            "w-full max-w-[10px] rounded-t-[2px] transition-opacity",
                            day.totalIncome > 0 ? "bg-income/80" : "bg-transparent",
                            isHovered && day.totalIncome > 0 && "bg-income"
                          )}
                          style={{ height: `${incomePct}%` }}
                        />
                        <span
                          className={cn(
                            "w-full max-w-[10px] rounded-t-[2px] transition-opacity",
                            day.totalExpenses > 0
                              ? "bg-foreground/35"
                              : "bg-transparent",
                            isHovered && day.totalExpenses > 0 && "bg-foreground/65"
                          )}
                          style={{ height: `${expensePct}%` }}
                        />
                      </>
                    ) : (
                      <span
                        className={cn(
                          "h-[2px] w-full max-w-[12px] rounded-full",
                          isFuture ? "bg-border/50" : "bg-border"
                        )}
                      />
                    )}
                  </button>
                );
              })}
            </div>

            {chartAxisTicks.length > 0 && (
              <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground">
                {chartAxisTicks.map((tick) => (
                  <span key={tick.index} className="num-tabular">
                    {tick.label}
                  </span>
                ))}
              </div>
            )}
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
            <span className="num-tabular text-sm font-semibold text-income">
              {formatINR(statement.totalIncome)}
            </span>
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
                    <TableCell className="num-tabular pr-4 text-right font-semibold text-income">
                      {formatINR(row.total)}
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
            <span className="num-tabular text-sm font-semibold text-foreground">
              {formatINR(statement.totalExpenses)}
            </span>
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
                    <TableCell className="num-tabular pr-4 text-right font-semibold text-foreground">
                      {formatINR(row.total)}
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
        )}
      </section>
    </div>
  );
}
