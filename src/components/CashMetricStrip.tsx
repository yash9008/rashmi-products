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
}

export function CashMetricStrip({
  summary,
  todayISO,
  cashBoxMode,
  todayUdhariTotal = 0,
  todayUdhariCount = 0,
  onOpenUdhari,
  onOpenReconcile,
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
      ? "Today"
      : formatDisplayDate(summary.date);

  return (
    <section
      aria-label="Daily cash overview"
      className="px-4 pt-5 pb-4 sm:px-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-foreground">
          {headingLabel}
        </h1>

        {todayUdhariTotal > 0 && onOpenUdhari && (
          <button
            type="button"
            onClick={onOpenUdhari}
            className="num-tabular text-xs font-medium text-udhari hover:underline"
          >
            Udhari today: {formatINR(todayUdhariTotal)} ({todayUdhariCount}) →
          </button>
        )}
      </div>

      {/* Crisp White Ledger Card */}
      <div className="mt-3.5 grid grid-cols-2 divide-y divide-border/70 overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(28,27,24,0.04)] sm:grid-cols-5 sm:divide-x sm:divide-y-0">
        <button
          type="button"
          onClick={() => onOpenReconcile("opening")}
          className="group flex flex-col gap-0.5 px-4 py-3.5 text-left transition-colors hover:bg-muted/35"
        >
          <span className="whitespace-nowrap text-xs font-medium text-muted-foreground group-hover:text-foreground">
            Opening cash
          </span>
          <span className="num-tabular text-[17px] font-semibold tracking-[-0.015em] text-foreground">
            {formatINR(summary.openingCash)}
          </span>
          <span className="text-[11px] text-muted-foreground">
            {openingOrigin}
          </span>
        </button>

        <div className="flex flex-col gap-0.5 px-4 py-3.5">
          <span className="text-xs font-medium text-muted-foreground">
            Income
          </span>
          <span className="num-tabular text-[17px] font-semibold tracking-[-0.015em] text-income">
            {formatINR(summary.totalIncome)}
          </span>
          <span className="num-tabular text-[11px] text-muted-foreground">
            {summary.upiIncome > 0
              ? `Cash ${formatINR(summary.cashIncome)} · UPI ${formatINR(summary.upiIncome)}`
              : `${summary.incomeCount} ${summary.incomeCount === 1 ? "entry" : "entries"}`}
          </span>
        </div>

        <div className="flex flex-col gap-0.5 px-4 py-3.5">
          <span className="text-xs font-medium text-muted-foreground">
            Expenses
          </span>
          <span className="num-tabular text-[17px] font-semibold tracking-[-0.015em] text-foreground">
            {formatINR(summary.totalExpenses)}
          </span>
          <span className="num-tabular text-[11px] text-muted-foreground">
            {summary.upiExpenses > 0
              ? `Cash ${formatINR(summary.cashExpenses)} · UPI ${formatINR(summary.upiExpenses)}`
              : `${summary.expenseCount} ${summary.expenseCount === 1 ? "entry" : "entries"}`}
          </span>
        </div>

        <div className="flex flex-col gap-0.5 px-4 py-3.5">
          <span className="whitespace-nowrap text-xs font-medium text-muted-foreground">
            Today&apos;s net
          </span>
          <span
            className={cn(
              "num-tabular text-[17px] font-semibold tracking-[-0.015em]",
              summary.dayNet >= 0 ? "text-income" : "text-expense"
            )}
          >
            {formatINR(summary.dayNet, { signed: true })}
          </span>
          {summary.pouchReserveApplied > 0 && (
            <span className="num-tabular text-[11px] text-muted-foreground">
              Incl. −{formatINR(summary.pouchReserveApplied)}/day pouch
            </span>
          )}
        </div>

        <div className="col-span-2 flex flex-col gap-0.5 bg-muted/30 px-4 py-3.5 sm:col-span-1 sm:items-end sm:text-right">
          <span className="whitespace-nowrap text-xs font-medium text-muted-foreground">
            Closing cash
          </span>
          <div className="flex items-center gap-1.5">
            <span className="num-tabular text-[19px] font-semibold tracking-[-0.015em] text-foreground">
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
            <div className="flex items-center gap-2 text-[11px]">
              <button
                type="button"
                onClick={() => onOpenReconcile("opening")}
                className="font-medium text-expense hover:underline"
              >
                Set opening
              </button>
              <span className="text-muted-foreground">·</span>
              <button
                type="button"
                onClick={() => onOpenReconcile("added")}
                className="font-medium text-expense hover:underline"
              >
                Add float
              </button>
            </div>
          ) : (summary.pouchSaved > 0 ||
              summary.cashAdded > 0 ||
              summary.cashDeposited > 0) ? (
            <span className="num-tabular text-[11px] text-muted-foreground">
              {[
                summary.pouchSaved > 0
                  ? `Pouch −${formatINR(summary.pouchSaved)}`
                  : null,
                summary.cashAdded > 0
                  ? `Float +${formatINR(summary.cashAdded)}`
                  : null,
                summary.cashDeposited > 0
                  ? `Dep −${formatINR(summary.cashDeposited)}`
                  : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          ) : null}
        </div>
      </div>
    </section>
  );
}
