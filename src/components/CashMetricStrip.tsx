"use client";

import * as React from "react";
import { AlertCircle } from "lucide-react";
import { cn } from "cn";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { formatDisplayDate, formatINR, formatShortDate } from "@/lib/format";
import { type CashBoxMode, type DaySummary } from "@/types/ledger";

interface CashMetricStripProps {
  summary: DaySummary;
  todayISO: string;
  cashBoxMode: CashBoxMode;
  todayUdhariTotal?: number;
  todayUdhariCount?: number;
  onOpenUdhari?: () => void;
  onOpenReconcile: (
    focusField?: "opening" | "added" | "deposited"
  ) => void;
  viewModeSlot?: React.ReactNode;
}

export function CashMetricStrip({
  summary,
  todayISO,
  cashBoxMode,
  todayUdhariTotal = 0,
  todayUdhariCount = 0,
  onOpenUdhari,
  onOpenReconcile,
  viewModeSlot,
}: CashMetricStripProps) {
  const openingOrigin =
    summary.openingSource === "manual"
      ? "Manual"
      : summary.openingSource === "month-reset"
        ? "New month ₹0"
        : summary.openingSource === "carried" && summary.carriedFromDate
          ? summary.carriedFromActualCount
            ? `Counted ${formatShortDate(summary.carriedFromDate)}`
            : `From ${formatShortDate(summary.carriedFromDate)}`
          : cashBoxMode === "daily-zero"
            ? "Fresh ₹0"
            : "Start of ledger";

  const headingLabel =
    todayISO && summary.date === todayISO
      ? `Today · ${formatShortDate(summary.date)}`
      : formatDisplayDate(summary.date);

  const adjustmentSummary = [
    summary.pouchSaved > 0 ? `Pouch −${formatINR(summary.pouchSaved)}` : null,
    summary.cashAdded > 0 ? `Float +${formatINR(summary.cashAdded)}` : null,
    summary.cashDeposited > 0
      ? `Dep −${formatINR(summary.cashDeposited)}`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <section
      aria-label="Daily cash overview"
      className="px-4 pt-4 pb-3 sm:px-6 sm:pt-5 sm:pb-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <h1 className="text-[20px] font-semibold tracking-[-0.02em] text-foreground sm:text-[22px]">
            {headingLabel}
          </h1>
          <span className="text-xs font-medium text-muted-foreground">
            Cashbook
          </span>
          {todayUdhariTotal > 0 && onOpenUdhari && (
            <button
              type="button"
              onClick={onOpenUdhari}
              className="num-tabular inline-flex items-center rounded-full border border-udhari/25 bg-udhari-soft/75 px-2.5 py-0.5 text-[11px] font-medium text-udhari transition-colors hover:bg-udhari-soft sm:hidden"
            >
              Udhari today: {formatINR(todayUdhariTotal)} ({todayUdhariCount}) →
            </button>
          )}
        </div>

        {viewModeSlot && <div className="shrink-0">{viewModeSlot}</div>}
      </div>

      {/* Mobile Compact Hero + 3-Cell Micro Strip */}
      <div className="mt-3 overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(28,27,24,0.04)] sm:hidden">
        <div className="flex items-stretch justify-between gap-3 bg-surface-warm px-4 py-3">
          <div className="flex flex-col justify-between gap-1">
            <span className="text-[11px] font-medium text-muted-foreground">
              Closing cash
            </span>
            <div className="flex min-h-[26px] items-center gap-1.5">
              <span
                className={cn(
                  "num-tabular text-[21px] leading-tight font-semibold tracking-[-0.02em]",
                  summary.hasCashShortfall ? "text-expense" : "text-foreground"
                )}
              >
                {formatINR(summary.closingCash)}
              </span>
              {summary.hasCashShortfall && (
                <button
                  type="button"
                  aria-label={`Cash shortfall of ${formatINR(summary.cashShortfallAmount)}`}
                  onClick={() => onOpenReconcile("opening")}
                  className="inline-flex items-center text-expense"
                >
                  <AlertCircle className="size-3.5" />
                </button>
              )}
            </div>
            {summary.hasCashShortfall ? (
              <div className="flex items-center gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={() => onOpenReconcile("opening")}
                  className="font-medium text-body-ink underline decoration-border/80 underline-offset-4 hover:text-foreground hover:decoration-foreground"
                >
                  Set opening
                </button>
                <span className="text-muted-foreground">·</span>
                <button
                  type="button"
                  onClick={() => onOpenReconcile("added")}
                  className="font-medium text-body-ink underline decoration-border/80 underline-offset-4 hover:text-foreground hover:decoration-foreground"
                >
                  Add float
                </button>
              </div>
            ) : adjustmentSummary ? (
              <span className="num-tabular text-[11px] text-muted-foreground">
                {adjustmentSummary}
              </span>
            ) : null}
          </div>

          <div className="flex flex-col items-end justify-between gap-1 text-right">
            <span className="text-[11px] font-medium text-muted-foreground">
              Today&apos;s net
            </span>
            <span
              className={cn(
                "num-tabular flex min-h-[26px] items-center text-[16px] font-semibold tracking-[-0.015em]",
                summary.cashDayNet > 0
                  ? "text-income"
                  : summary.cashDayNet < 0
                    ? "text-expense"
                    : "text-foreground"
              )}
            >
              {summary.cashDayNet === 0
                ? "₹0"
                : formatINR(summary.cashDayNet, { signed: true })}
            </span>
            {summary.pouchReserveApplied > 0 && (
              <span className="num-tabular text-[10px] text-muted-foreground">
                Incl. −{formatINR(summary.pouchReserveApplied)} pouch
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-3 divide-x divide-border/70 border-t border-border/80">
          <button
            type="button"
            onClick={() => onOpenReconcile("opening")}
            className="flex flex-col gap-0.5 px-3 py-2 text-left transition-colors hover:bg-muted/35"
          >
            <span className="text-[11px] font-medium text-muted-foreground">
              Opening
            </span>
            <span className="num-tabular text-[14px] font-semibold text-foreground">
              {formatINR(summary.openingCash)}
            </span>
          </button>

          <div className="flex flex-col gap-0.5 px-3 py-2">
            <span className="text-[11px] font-medium text-muted-foreground">
              Cash in
            </span>
            <span
              className={cn(
                "num-tabular text-[14px] font-semibold",
                summary.cashIncome > 0 ? "text-income" : "text-muted-foreground"
              )}
            >
              {formatINR(summary.cashIncome)}
            </span>
          </div>

          <div className="flex flex-col gap-0.5 px-3 py-2">
            <span className="text-[11px] font-medium text-muted-foreground">
              Cash out
            </span>
            <span
              className={cn(
                "num-tabular text-[14px] font-semibold",
                summary.cashExpenses > 0
                  ? "text-foreground"
                  : "text-muted-foreground"
              )}
            >
              {formatINR(summary.cashExpenses)}
            </span>
          </div>
        </div>
      </div>

      {/* Desktop Crisp White Ledger Card with Clear Focal Hierarchy */}
      <div className="mt-3 hidden overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(28,27,24,0.04)] sm:grid sm:grid-cols-5 sm:divide-x sm:divide-border/80">
        <button
          type="button"
          onClick={() => onOpenReconcile("opening")}
          className="group flex flex-col justify-between gap-1 px-4 py-3.5 text-left transition-colors hover:bg-surface-warm"
        >
          <span className="whitespace-nowrap text-xs font-medium text-muted-foreground group-hover:text-foreground">
            Opening cash
          </span>
          <span className="num-tabular flex min-h-[32px] items-baseline text-[16px] font-medium tracking-[-0.015em] text-foreground">
            {formatINR(summary.openingCash)}
          </span>
          <span className="text-[11px] text-muted-foreground">
            {openingOrigin}
          </span>
        </button>

        <div className="flex flex-col justify-between gap-1 px-4 py-3.5">
          <span className="text-xs font-medium text-muted-foreground">
            Cash income
          </span>
          <span
            className={cn(
              "num-tabular flex min-h-[32px] items-baseline text-[16px] font-medium tracking-[-0.015em]",
              summary.cashIncome > 0 ? "text-income" : "text-muted-foreground"
            )}
          >
            {formatINR(summary.cashIncome)}
          </span>
          <span className="num-tabular text-[11px] text-muted-foreground">
            {summary.cashIncomeCount}{" "}
            {summary.cashIncomeCount === 1 ? "entry" : "entries"}
          </span>
        </div>

        <div className="flex flex-col justify-between gap-1 px-4 py-3.5">
          <span className="text-xs font-medium text-muted-foreground">
            Cash expenses
          </span>
          <span
            className={cn(
              "num-tabular flex min-h-[32px] items-baseline text-[16px] font-medium tracking-[-0.015em]",
              summary.cashExpenses > 0
                ? "text-foreground"
                : "text-muted-foreground"
            )}
          >
            {formatINR(summary.cashExpenses)}
          </span>
          <span className="num-tabular text-[11px] text-muted-foreground">
            {summary.cashExpenseCount}{" "}
            {summary.cashExpenseCount === 1 ? "entry" : "entries"}
          </span>
        </div>

        <div className="flex flex-col justify-between gap-1 bg-surface-warm/45 px-4 py-3.5">
          <span className="whitespace-nowrap text-xs font-medium text-muted-foreground">
            Today&apos;s net
          </span>
          <span
            className={cn(
              "num-tabular flex min-h-[32px] items-baseline text-[21px] leading-tight font-semibold tracking-[-0.02em]",
              summary.cashDayNet > 0
                ? "text-income"
                : summary.cashDayNet < 0
                  ? "text-expense"
                  : "text-foreground"
            )}
          >
            {summary.cashDayNet === 0
              ? "₹0"
              : formatINR(summary.cashDayNet, { signed: true })}
          </span>
          <span className="num-tabular text-[11px] text-muted-foreground">
            {summary.pouchReserveApplied > 0
              ? `Incl. −${formatINR(summary.pouchReserveApplied)}/day pouch`
              : "Pure cash P&L"}
          </span>
        </div>

        <div className="flex flex-col justify-between gap-1 bg-surface-warm px-4 py-3.5 text-right">
          <span className="whitespace-nowrap text-xs font-medium text-muted-foreground">
            Closing cash
          </span>
          <div className="flex min-h-[32px] items-center justify-end gap-1.5">
            <span
              className={cn(
                "num-tabular text-[25px] leading-tight font-semibold tracking-[-0.02em]",
                summary.hasCashShortfall ? "text-expense" : "text-foreground"
              )}
            >
              {formatINR(summary.closingCash)}
            </span>
            {summary.hasCashShortfall && (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      aria-label={`Cash shortfall of ${formatINR(summary.cashShortfallAmount)}`}
                      onClick={() => onOpenReconcile("opening")}
                      className="inline-flex items-center text-expense"
                    >
                      <AlertCircle className="size-3.5" />
                    </button>
                  }
                />
                <TooltipContent side="bottom" className="max-w-64">
                  Cash paid out exceeds cash in hand by{" "}
                  {formatINR(summary.cashShortfallAmount)}. Set Opening Cash,
                  add Pocket Float, or tag bank payments as UPI.
                </TooltipContent>
              </Tooltip>
            )}
          </div>
          {summary.hasCashShortfall ? (
            <div className="flex items-center justify-end gap-2 text-[11px]">
              <button
                type="button"
                onClick={() => onOpenReconcile("opening")}
                className="font-medium text-body-ink underline decoration-border/80 underline-offset-4 hover:text-foreground hover:decoration-foreground"
              >
                Set opening
              </button>
              <span className="text-muted-foreground">·</span>
              <button
                type="button"
                onClick={() => onOpenReconcile("added")}
                className="font-medium text-body-ink underline decoration-border/80 underline-offset-4 hover:text-foreground hover:decoration-foreground"
              >
                Add float
              </button>
            </div>
          ) : adjustmentSummary ? (
            <span className="num-tabular text-[11px] text-muted-foreground">
              {adjustmentSummary}
            </span>
          ) : (
            <span className="text-[11px] text-muted-foreground">
              In drawer
            </span>
          )}
        </div>
      </div>
    </section>
  );
}
