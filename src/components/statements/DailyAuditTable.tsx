import * as React from "react";
import { ArrowDown, ArrowUp, ChevronsUpDown } from "lucide-react";
import { cn } from "cn";
import { CurrencyAmount } from "@/components/CurrencyAmount";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDisplayDate, formatINR } from "@/lib/format";
import type { DaySummary, MonthlyStatement } from "@/types/ledger";
import {
  dayHasRecordedRow,
  dayIsException,
  scopedEntryCount,
  scopedExpenses,
  scopedIncome,
  scopedNet,
  scopedTotals,
  type ChannelScope,
  type TableFilter,
} from "./helpers";

export interface DailyAuditTableProps {
  statement: MonthlyStatement;
  scope: ChannelScope;
  todayISO: string;
  sortedRows: DaySummary[];
  tableFilter: TableFilter;
  onFilterChange: (filter: TableFilter) => void;
  sort: { key: "date" | "net"; dir: "asc" | "desc" };
  onToggleSort: (key: "date" | "net") => void;
  recordedCount: number;
  exceptionCount: number;
  periodLabel: string;
  billedByDate: Map<string, number>;
  onAuditDate: (date: string) => void;
}

/**
 * Audit-grade daily statement (moved verbatim from MonthlyStatementView,
 * with the Udhari-billed date badge as the only deliberate polish).
 */
export const DailyAuditTable = React.forwardRef<
  HTMLElement,
  DailyAuditTableProps
>(function DailyAuditTable(
  {
    statement,
    scope,
    todayISO,
    sortedRows,
    tableFilter,
    onFilterChange,
    sort,
    onToggleSort: toggleSort,
    recordedCount,
    exceptionCount,
    periodLabel,
    billedByDate,
    onAuditDate,
  },
  ref
) {
  const scoped = scopedTotals(statement, scope);
  const showFloatColumn = statement.totalCashAdded > 0;
  const showDepositedColumn = statement.totalCashDeposited > 0;

  /** Rows the on-screen "Exceptions" chip removes — still printed. */
  const hideOnScreen = (day: DaySummary) =>
    tableFilter === "exceptions" && !dayIsException(day);
  const visibleExceptionCount = sortedRows.filter(dayIsException).length;
  const screenRowsEmpty =
    tableFilter === "exceptions" && visibleExceptionCount === 0;

  const udhariBadge = (day: DaySummary) => {
    const billed = billedByDate.get(day.date) ?? 0;
    if (billed <= 0) return null;
    return (
      <span
        className="num-tabular inline-flex items-center rounded-[6px] bg-udhari-soft px-1 py-0.5 text-[10px] font-medium text-udhari"
        title={`Udhari billed ${formatINR(billed)}`}
      >
        Udhari {formatINR(billed)}
      </span>
    );
  };

  return (
    <section
      ref={ref}
      className={cn(
        "print-exact overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(22,22,20,0.035)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] print-reset",
        statement.activeDaysCount === 0 && "hidden print:block"
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 bg-surface-warm px-5 py-3">
        <div className="flex items-baseline gap-2.5">
          <h2 className="metric-label">
            Daily Statement
          </h2>
          {recordedCount > 0 && (
            <span className="no-print hidden text-xs text-muted-foreground sm:inline">
              Click a row to audit the day
            </span>
          )}
        </div>

        <div
          role="group"
          aria-label="Statement day filter"
          className="no-print inline-flex items-center rounded-lg border border-border bg-muted p-0.5 text-[11px] dark:bg-background"
        >
          {(
            [
              { key: "recorded" as TableFilter, label: `Recorded (${recordedCount})` },
              { key: "all" as TableFilter, label: `All (${statement.days.length})` },
              ...(exceptionCount > 0
                ? [
                    {
                      key: "exceptions" as TableFilter,
                      label: `Exceptions (${exceptionCount})`,
                    },
                  ]
                : []),
            ]
          ).map((option) => (
            <button
              key={option.key}
              type="button"
              disabled={statement.activeDaysCount === 0}
              onClick={() => onFilterChange(option.key)}
              aria-pressed={tableFilter === option.key}
              className={cn(
                "num-tabular rounded-md px-2 py-1 font-medium transition-opacity disabled:cursor-not-allowed disabled:opacity-85",
                tableFilter === option.key
                  ? "bg-card text-foreground shadow-[0_1px_2px_rgba(22,22,20,0.08)] dark:ring-1 dark:ring-border"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {sortedRows.length === 0 ? (
        statement.activeDaysCount === 0 ? (
          <p className="px-5 py-4 text-center text-sm text-muted-foreground print:hidden">
            {`No recorded days in ${periodLabel} — switch to All (${statement.days.length}) to view calendar`}
          </p>
        ) : (
          <p className="px-5 py-8 text-center text-sm text-muted-foreground print:hidden">
            {tableFilter === "exceptions"
              ? "No exception days in this period."
              : `No recorded activity in ${periodLabel}. Switch to "All" to inspect calendar dates.`}
          </p>
        )
      ) : (
        <>
          {screenRowsEmpty && (
            <p className="px-5 py-8 text-center text-sm text-muted-foreground print:hidden">
              No exception days in this period.
            </p>
          )}
          {/* Mobile stacked cards. The containers swap (not stack) display
              classes when the chip matches nothing, so the screen shows only
              the notice while the paper still carries every recorded row. */}
          <div
            className={cn(
              "divide-y divide-border/70",
              screenRowsEmpty ? "hidden" : "sm:hidden"
            )}
          >
            {sortedRows.map((day) => {
              const isRecorded = dayHasRecordedRow(day);
              const isFuture = Boolean(todayISO) && day.date > todayISO;
              const flowIn = scopedIncome(day, scope);
              const flowOut = scopedExpenses(day, scope);
              const flowNet = scopedNet(day, scope);
              const hasFlows = scopedEntryCount(day, scope) > 0;
              const hasNetFlow =
                hasFlows ||
                (scope === "upi" && day.upiChangeReimbursed > 0);
              return (
                <button
                  key={day.date}
                  type="button"
                  onClick={() => onAuditDate(day.date)}
                  className={cn(
                    "flex w-full flex-col gap-1.5 px-5 py-3 text-left transition-colors hover:bg-surface-warm/75",
                    !isRecorded && isFuture && "opacity-55",
                    hideOnScreen(day) && "hidden print:flex"
                  )}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-medium text-foreground">
                        {formatDisplayDate(day.date)}
                      </span>
                      {udhariBadge(day)}
                    </span>
                    {scope !== "upi" && (
                      <span className="num-tabular text-xs text-muted-foreground">
                        Closing{" "}
                        <span
                          className={cn(
                            "font-semibold",
                            day.hasCashShortfall ? "text-expense" : "text-foreground"
                          )}
                        >
                          {formatINR(day.effectiveClosingCash)}
                        </span>
                      </span>
                    )}
                  </div>

                  {scope !== "upi" && (
                    <div className="num-tabular flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                      <span>
                        Opening <span className="text-body-ink">{formatINR(day.openingCash)}</span>
                      </span>
                      {day.totalExpenses > 0 && day.upiExpenses > 0 && (
                        <span>incl. UPI out {formatINR(day.upiExpenses)}</span>
                      )}
                    </div>
                  )}

                  <div className="num-tabular flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                    <span>
                      In{" "}
                      <span className="font-medium text-income">
                        {hasFlows || flowIn > 0 ? formatINR(flowIn) : "—"}
                      </span>
                      {" · "}Out{" "}
                      <span className="font-medium text-foreground">
                        {hasFlows || flowOut > 0 ? formatINR(flowOut) : "—"}
                      </span>
                    </span>
                    <span
                      className={cn(
                        "font-medium",
                        !hasNetFlow
                          ? "text-muted-foreground"
                          : flowNet >= 0
                            ? "text-income"
                            : "text-expense"
                      )}
                    >
                      {hasNetFlow ? formatINR(flowNet, { signed: true }) : "—"}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {day.cashAdded > 0 && (
                      <span className="num-tabular rounded-[6px] bg-surface-warm px-1.5 py-0.5 text-[10px] font-medium text-body-ink">
                        +Float {formatINR(day.cashAdded)}
                      </span>
                    )}
                    {day.cashDeposited > 0 && (
                      <span className="num-tabular rounded-[6px] bg-surface-warm px-1.5 py-0.5 text-[10px] font-medium text-body-ink">
                        Dep {formatINR(day.cashDeposited)}
                      </span>
                    )}
                    {day.upiIncome > 0 && scope !== "upi" && (
                      <span className="num-tabular rounded-[6px] bg-primary-soft px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                        UPI in {formatINR(day.upiIncome)}
                      </span>
                    )}
                    {scope !== "all" && day.upiChangeReimbursed > 0 && (
                      <span className="num-tabular rounded-[6px] bg-surface-warm px-1.5 py-0.5 text-[10px] font-medium text-body-ink">
                        {scope === "cash" ? "+" : "−"}
                        {formatINR(day.upiChangeReimbursed)} change
                      </span>
                    )}
                    {day.countVariance !== null && day.countVariance !== 0 && (
                      <span
                        className={cn(
                          "num-tabular rounded-[6px] px-1.5 py-0.5 text-[10px] font-medium",
                          day.countVariance > 0
                            ? "bg-income-soft text-income"
                            : "bg-expense-soft text-expense"
                        )}
                      >
                        Variance {formatINR(day.countVariance, { signed: true })}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}

            <div className="flex flex-col gap-1 bg-surface-warm px-5 py-3 text-xs">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-semibold text-foreground">
                  {statement.mode === "monthly" ? "Month Total" : "Period Total"}
                </span>
                <CurrencyAmount
                  value={scoped.net}
                  signed
                  className={cn(
                    "text-sm font-semibold",
                    scoped.net >= 0 ? "text-income" : "text-expense"
                  )}
                />
              </div>
              <div className="num-tabular flex flex-wrap items-center justify-between gap-2 text-muted-foreground">
                <span>
                  In <span className="font-medium text-income">{formatINR(scoped.inflow)}</span>
                  {" · "}Out{" "}
                  <span className="font-medium text-foreground">{formatINR(scoped.outflow)}</span>
                  {scope !== "all" &&
                    statement.totalUpiChangeReimbursed > 0 && (
                      <span className="block text-[11px]">
                        {scope === "cash" ? "+" : "−"}
                        {formatINR(statement.totalUpiChangeReimbursed)} change via
                        GPay
                      </span>
                    )}
                </span>
                {scope !== "upi" && statement.cashBoxMode !== "daily-zero" && (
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

          {/* Desktop table */}
          <div
            className={cn(
              "overflow-x-auto",
              screenRowsEmpty ? "hidden print:block" : "hidden sm:block"
            )}
          >
            <Table className="[@media_screen]:[&_td]:py-3 [@media_screen]:[&_th]:h-auto [@media_screen]:[&_th]:py-3">
              <TableHeader>
                {scope === "all" ? (
                  <>
                    <TableRow className="border-b border-border bg-surface-warm hover:bg-surface-warm">
                      <TableHead
                        rowSpan={2}
                        aria-sort={
                          sort.key === "date"
                            ? sort.dir === "asc"
                              ? "ascending"
                              : "descending"
                            : "none"
                        }
                        className="px-5 align-bottom text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase"
                      >
                        <button
                          type="button"
                          onClick={() => toggleSort("date")}
                          className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
                        >
                          <span>Date</span>
                          {sort.key === "date" ? (
                            sort.dir === "asc" ? (
                              <ArrowUp className="size-3" strokeWidth={1.8} />
                            ) : (
                              <ArrowDown className="size-3" strokeWidth={1.8} />
                            )
                          ) : (
                            <ChevronsUpDown className="size-3 shrink-0 text-muted-foreground/75" />
                          )}
                        </button>
                      </TableHead>
                      <TableHead
                        colSpan={3}
                        className="border-l border-border text-center text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase"
                      >
                        Business Flow (Cash + UPI)
                      </TableHead>
                      <TableHead
                        colSpan={2}
                        className="border-l border-border bg-muted text-center text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase"
                      >
                        Cash Drawer (Physical)
                      </TableHead>
                    </TableRow>
                    <TableRow className="border-b border-border bg-surface-warm hover:bg-surface-warm">
                      <TableHead className="border-l border-border text-right text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                        Income
                      </TableHead>
                      <TableHead className="text-right text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                        Expenses
                      </TableHead>
                      <TableHead
                        aria-sort={
                          sort.key === "net"
                            ? sort.dir === "asc"
                              ? "ascending"
                              : "descending"
                            : "none"
                        }
                        className="text-right text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase"
                      >
                        <button
                          type="button"
                          onClick={() => toggleSort("net")}
                          className="inline-flex flex-row-reverse items-center gap-1 text-muted-foreground hover:text-foreground"
                        >
                          <span>Day Net</span>
                          {sort.key === "net" ? (
                            sort.dir === "asc" ? (
                              <ArrowUp className="size-3" strokeWidth={1.8} />
                            ) : (
                              <ArrowDown className="size-3" strokeWidth={1.8} />
                            )
                          ) : (
                            <ChevronsUpDown className="size-3 shrink-0 text-muted-foreground/75" />
                          )}
                        </button>
                      </TableHead>
                      <TableHead className="border-l border-border bg-muted text-right text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                        Opening
                      </TableHead>
                      <TableHead className="bg-muted pr-5 text-right text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                        Closing
                      </TableHead>
                    </TableRow>
                  </>
                ) : scope === "cash" ? (
                  <TableRow className="border-b border-border bg-surface-warm hover:bg-surface-warm">
                    <TableHead
                      aria-sort={
                        sort.key === "date"
                          ? sort.dir === "asc"
                            ? "ascending"
                            : "descending"
                          : "none"
                      }
                      className="px-5 text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase"
                    >
                      <button
                        type="button"
                        onClick={() => toggleSort("date")}
                        className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
                      >
                        <span>Date</span>
                        {sort.key === "date" ? (
                          sort.dir === "asc" ? (
                            <ArrowUp className="size-3" strokeWidth={1.8} />
                          ) : (
                            <ArrowDown className="size-3" strokeWidth={1.8} />
                          )
                        ) : (
                          <ChevronsUpDown className="size-3 shrink-0 text-muted-foreground/75" />
                        )}
                      </button>
                    </TableHead>
                    <TableHead className="text-right text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                      Opening
                    </TableHead>
                    <TableHead className="text-right text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                      Float / Dep
                    </TableHead>
                    <TableHead className="text-right text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                      Cash In
                    </TableHead>
                    <TableHead className="text-right text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                      Cash Out
                    </TableHead>
                    <TableHead
                      aria-sort={
                        sort.key === "net"
                          ? sort.dir === "asc"
                            ? "ascending"
                            : "descending"
                          : "none"
                      }
                      className="text-right text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase"
                    >
                      <button
                        type="button"
                        onClick={() => toggleSort("net")}
                        className="inline-flex flex-row-reverse items-center gap-1 text-muted-foreground hover:text-foreground"
                      >
                        <span>Cash Net</span>
                        {sort.key === "net" ? (
                          sort.dir === "asc" ? (
                            <ArrowUp className="size-3" strokeWidth={1.8} />
                          ) : (
                            <ArrowDown className="size-3" strokeWidth={1.8} />
                          )
                        ) : (
                          <ChevronsUpDown className="size-3 shrink-0 text-muted-foreground/75" />
                        )}
                      </button>
                    </TableHead>
                    <TableHead className="pr-5 text-right text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                      Closing
                    </TableHead>
                  </TableRow>
                ) : (
                  <TableRow className="border-b border-border bg-surface-warm hover:bg-surface-warm">
                    <TableHead
                      aria-sort={
                        sort.key === "date"
                          ? sort.dir === "asc"
                            ? "ascending"
                            : "descending"
                          : "none"
                      }
                      className="px-5 text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase"
                    >
                      <button
                        type="button"
                        onClick={() => toggleSort("date")}
                        className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
                      >
                        <span>Date</span>
                        {sort.key === "date" ? (
                          sort.dir === "asc" ? (
                            <ArrowUp className="size-3" strokeWidth={1.8} />
                          ) : (
                            <ArrowDown className="size-3" strokeWidth={1.8} />
                          )
                        ) : (
                          <ChevronsUpDown className="size-3 shrink-0 text-muted-foreground/75" />
                        )}
                      </button>
                    </TableHead>
                    <TableHead className="text-right text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                      UPI In
                    </TableHead>
                    <TableHead className="text-right text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                      UPI Out
                    </TableHead>
                    <TableHead
                      aria-sort={
                        sort.key === "net"
                          ? sort.dir === "asc"
                            ? "ascending"
                            : "descending"
                          : "none"
                      }
                      className="text-right text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase"
                    >
                      <button
                        type="button"
                        onClick={() => toggleSort("net")}
                        className="inline-flex flex-row-reverse items-center gap-1 text-muted-foreground hover:text-foreground"
                      >
                        <span>UPI Net</span>
                        {sort.key === "net" ? (
                          sort.dir === "asc" ? (
                            <ArrowUp className="size-3" strokeWidth={1.8} />
                          ) : (
                            <ArrowDown className="size-3" strokeWidth={1.8} />
                          )
                        ) : (
                          <ChevronsUpDown className="size-3 shrink-0 text-muted-foreground/75" />
                        )}
                      </button>
                    </TableHead>
                    <TableHead className="pr-5 text-right text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                      Entries
                    </TableHead>
                  </TableRow>
                )}
              </TableHeader>

              <TableBody>
                {sortedRows.map((day) => {
                  const isRecorded = dayHasRecordedRow(day);
                  const isFuture = Boolean(todayISO) && day.date > todayISO;
                  const rowClass = cn(
                    "cursor-pointer border-border/70 text-[13px] hover:bg-surface-warm/75",
                    !isRecorded && isFuture && "opacity-55",
                    hideOnScreen(day) && "hidden print:table-row"
                  );
                  const hasFlows = scopedEntryCount(day, scope) > 0;
                  const flowNet = scopedNet(day, scope);
                  const hasUpiFlows =
                    day.upiIncomeCount + day.upiExpenseCount > 0 ||
                    day.upiChangeReimbursed > 0;

                  if (scope === "cash") {
                    return (
                      <TableRow
                        key={day.date}
                        onClick={() => onAuditDate(day.date)}
                        className={rowClass}
                      >
                        <TableCell className="px-5 font-medium text-body-ink">
                          <span className="flex flex-wrap items-center gap-1.5">
                            <span>{formatDisplayDate(day.date)}</span>
                            {udhariBadge(day)}
                          </span>
                        </TableCell>
                        <TableCell className="num-tabular text-right text-body-ink">
                          {formatINR(day.openingCash)}
                        </TableCell>
                        <TableCell className="num-tabular text-right text-muted-foreground">
                          {day.cashAdded === 0 && day.cashDeposited === 0 ? (
                            "—"
                          ) : (
                            <span className="inline-flex flex-col items-end gap-0.5">
                              {day.cashAdded > 0 && (
                                <span>+{formatINR(day.cashAdded)}</span>
                              )}
                              {day.cashDeposited > 0 && (
                                <span>−{formatINR(day.cashDeposited)}</span>
                              )}
                            </span>
                          )}
                        </TableCell>
                        <TableCell
                          className={cn(
                            "num-tabular text-right font-medium",
                            day.cashIncome > 0 ? "text-income" : "text-muted-foreground"
                          )}
                        >
                          {day.cashIncome > 0 ? formatINR(day.cashIncome) : "—"}
                        </TableCell>
                        <TableCell
                          className={cn(
                            "num-tabular text-right font-medium",
                            day.cashExpenses > 0 ? "text-foreground" : "text-muted-foreground"
                          )}
                        >
                          {day.cashExpenses > 0 ? formatINR(day.cashExpenses) : "—"}
                        </TableCell>
                        <TableCell
                          className={cn(
                            "num-tabular text-right font-medium",
                            !hasFlows
                              ? "text-muted-foreground"
                              : day.cashDayNet >= 0
                                ? "text-income"
                                : "text-expense"
                          )}
                        >
                          <span className="inline-flex flex-col items-end gap-0.5">
                            <span>
                              {hasFlows
                                ? formatINR(day.cashDayNet, { signed: true })
                                : "—"}
                            </span>
                            {day.upiChangeReimbursed > 0 && (
                              <span className="text-[10px] font-normal text-muted-foreground">
                                +{formatINR(day.upiChangeReimbursed)} change
                              </span>
                            )}
                          </span>
                        </TableCell>
                        <TableCell
                          className={cn(
                            "num-tabular pr-5 text-right font-semibold",
                            day.hasCashShortfall ? "text-expense" : "text-foreground"
                          )}
                        >
                          {formatINR(day.effectiveClosingCash)}
                        </TableCell>
                      </TableRow>
                    );
                  }

                  if (scope === "upi") {
                    return (
                      <TableRow
                        key={day.date}
                        onClick={() => onAuditDate(day.date)}
                        className={rowClass}
                      >
                        <TableCell className="px-5 font-medium text-body-ink">
                          <span className="flex flex-wrap items-center gap-1.5">
                            <span>{formatDisplayDate(day.date)}</span>
                            {udhariBadge(day)}
                          </span>
                        </TableCell>
                        <TableCell
                          className={cn(
                            "num-tabular text-right font-medium",
                            day.upiIncome > 0 ? "text-income" : "text-muted-foreground"
                          )}
                        >
                          {day.upiIncome > 0 ? formatINR(day.upiIncome) : "—"}
                        </TableCell>
                        <TableCell
                          className={cn(
                            "num-tabular text-right font-medium",
                            day.upiExpenses > 0 ? "text-foreground" : "text-muted-foreground"
                          )}
                        >
                          {day.upiExpenses > 0 ? formatINR(day.upiExpenses) : "—"}
                        </TableCell>
                        <TableCell
                          className={cn(
                            "num-tabular text-right font-medium",
                            !hasUpiFlows
                              ? "text-muted-foreground"
                              : day.upiNet >= 0
                                ? "text-income"
                                : "text-expense"
                          )}
                        >
                          <span className="inline-flex flex-col items-end gap-0.5">
                            <span>
                              {hasUpiFlows
                                ? formatINR(day.upiNet, { signed: true })
                                : "—"}
                            </span>
                            {day.upiChangeReimbursed > 0 && (
                              <span className="text-[10px] font-normal text-muted-foreground">
                                −{formatINR(day.upiChangeReimbursed)} change
                              </span>
                            )}
                          </span>
                        </TableCell>
                        <TableCell className="num-tabular pr-5 text-right text-muted-foreground">
                          {day.upiIncomeCount + day.upiExpenseCount}
                        </TableCell>
                      </TableRow>
                    );
                  }

                  return (
                    <TableRow
                      key={day.date}
                      onClick={() => onAuditDate(day.date)}
                      className={rowClass}
                    >
                      <TableCell className="px-5 font-medium text-body-ink">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span>{formatDisplayDate(day.date)}</span>
                          {udhariBadge(day)}
                          {day.cashAdded > 0 && (
                            <span className="num-tabular rounded-[6px] bg-surface-warm px-1 py-0.5 text-[10px] font-medium text-body-ink">
                              +Float
                            </span>
                          )}
                          {day.cashDeposited > 0 && (
                            <span className="num-tabular rounded-[6px] bg-surface-warm px-1 py-0.5 text-[10px] font-medium text-body-ink">
                              Dep {formatINR(day.cashDeposited)}
                            </span>
                          )}
                          {day.countVariance !== null && day.countVariance !== 0 && (
                            <span
                              className={cn(
                                "num-tabular rounded-[6px] px-1 py-0.5 text-[10px] font-medium",
                                day.countVariance > 0
                                  ? "bg-income-soft text-income"
                                  : "bg-expense-soft text-expense"
                              )}
                            >
                              {formatINR(day.countVariance, { signed: true })}
                            </span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell
                        className={cn(
                          "num-tabular border-l border-border text-right font-medium",
                          day.totalIncome > 0 ? "text-income" : "text-muted-foreground"
                        )}
                      >
                        <span className="inline-flex flex-col items-end gap-0.5">
                          <span>
                            {hasFlows || day.totalIncome > 0
                              ? formatINR(day.totalIncome)
                              : "—"}
                          </span>
                          {day.upiIncome > 0 && (
                            <span className="text-[10px] font-normal text-muted-foreground">
                              incl. UPI {formatINR(day.upiIncome)}
                            </span>
                          )}
                        </span>
                      </TableCell>
                      <TableCell
                        className={cn(
                          "num-tabular text-right font-medium",
                          day.totalExpenses > 0 ? "text-foreground" : "text-muted-foreground"
                        )}
                      >
                        <span className="inline-flex flex-col items-end gap-0.5">
                          <span>
                            {hasFlows || day.totalExpenses > 0
                              ? formatINR(day.totalExpenses)
                              : "—"}
                          </span>
                          {day.upiExpenses > 0 && (
                            <span className="text-[10px] font-normal text-muted-foreground">
                              incl. UPI {formatINR(day.upiExpenses)}
                            </span>
                          )}
                        </span>
                      </TableCell>
                      <TableCell
                        className={cn(
                          "num-tabular text-right font-medium",
                          !hasFlows
                            ? "text-muted-foreground"
                            : flowNet >= 0
                              ? "text-income"
                              : "text-expense"
                        )}
                      >
                        {hasFlows ? formatINR(flowNet, { signed: true }) : "—"}
                      </TableCell>
                      <TableCell className="num-tabular border-l border-border bg-surface-warm/40 text-right text-body-ink">
                        {formatINR(day.openingCash)}
                      </TableCell>
                      <TableCell
                        className={cn(
                          "num-tabular bg-surface-warm/40 pr-5 text-right font-semibold",
                          day.hasCashShortfall ? "text-expense" : "text-foreground"
                        )}
                      >
                        {formatINR(day.effectiveClosingCash)}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>

              <TableFooter className="border-t border-border bg-surface-warm font-semibold">
                <TableRow className="text-[13px] hover:bg-surface-warm">
                  <TableCell className="px-5 text-foreground">
                    {statement.mode === "monthly" ? "Month Total" : "Period Total"}
                  </TableCell>
                  {scope === "all" && (
                    <>
                      <TableCell className="num-tabular border-l border-border text-right text-income">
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
                      <TableCell className="num-tabular border-l border-border text-right text-muted-foreground">
                        {statement.cashBoxMode === "daily-zero"
                          ? "—"
                          : formatINR(statement.openingCash)}
                      </TableCell>
                      <TableCell
                        className={cn(
                          "num-tabular pr-5 text-right",
                          statement.hasCashShortfall ? "text-expense" : "text-foreground"
                        )}
                      >
                        {statement.cashBoxMode === "daily-zero"
                          ? "—"
                          : formatINR(statement.closingCash)}
                      </TableCell>
                    </>
                  )}

                  {scope === "cash" && (
                    <>
                      <TableCell className="num-tabular text-right text-muted-foreground">
                        {statement.cashBoxMode === "daily-zero"
                          ? "—"
                          : formatINR(statement.openingCash)}
                      </TableCell>
                      <TableCell className="num-tabular text-right text-foreground">
                        {showFloatColumn || showDepositedColumn ? (
                          <span className="inline-flex flex-col items-end gap-0.5">
                            {showFloatColumn && (
                              <span>+{formatINR(statement.totalCashAdded)}</span>
                            )}
                            {showDepositedColumn && (
                              <span>−{formatINR(statement.totalCashDeposited)}</span>
                            )}
                          </span>
                        ) : (
                          "—"
                        )}
                      </TableCell>
                      <TableCell className="num-tabular text-right text-income">
                        {formatINR(statement.cashIncome)}
                      </TableCell>
                      <TableCell className="num-tabular text-right text-foreground">
                        {formatINR(statement.cashExpenses)}
                      </TableCell>
                      <TableCell
                        className={cn(
                          "num-tabular text-right",
                          statement.cashNet >= 0 ? "text-income" : "text-expense"
                        )}
                      >
                        <span className="inline-flex flex-col items-end gap-0.5">
                          <span>
                            {formatINR(statement.cashNet, { signed: true })}
                          </span>
                          {statement.totalUpiChangeReimbursed > 0 && (
                            <span className="text-[10px] font-normal text-muted-foreground">
                              +{formatINR(statement.totalUpiChangeReimbursed)}{" "}
                              change via GPay
                            </span>
                          )}
                        </span>
                      </TableCell>
                      <TableCell
                        className={cn(
                          "num-tabular pr-5 text-right",
                          statement.hasCashShortfall ? "text-expense" : "text-foreground"
                        )}
                      >
                        {statement.cashBoxMode === "daily-zero"
                          ? "—"
                          : formatINR(statement.closingCash)}
                      </TableCell>
                    </>
                  )}

                  {scope === "upi" && (
                    <>
                      <TableCell className="num-tabular text-right text-income">
                        {formatINR(statement.upiIncome)}
                      </TableCell>
                      <TableCell className="num-tabular text-right text-foreground">
                        {formatINR(statement.upiExpenses)}
                      </TableCell>
                      <TableCell
                        className={cn(
                          "num-tabular text-right",
                          statement.upiNet >= 0 ? "text-income" : "text-expense"
                        )}
                      >
                        <span className="inline-flex flex-col items-end gap-0.5">
                          <span>
                            {formatINR(statement.upiNet, { signed: true })}
                          </span>
                          {statement.totalUpiChangeReimbursed > 0 && (
                            <span className="text-[10px] font-normal text-muted-foreground">
                              −{formatINR(statement.totalUpiChangeReimbursed)}{" "}
                              change via GPay
                            </span>
                          )}
                        </span>
                      </TableCell>
                      <TableCell className="num-tabular pr-5 text-right text-muted-foreground">
                        {statement.days.reduce(
                          (sum, day) =>
                            sum + day.upiIncomeCount + day.upiExpenseCount,
                          0
                        )}
                      </TableCell>
                    </>
                  )}
                </TableRow>
              </TableFooter>
            </Table>
          </div>
        </>
      )}
    </section>

  );
});
