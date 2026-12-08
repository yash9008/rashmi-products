"use client";

import * as React from "react";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { cn } from "cn";
import { CurrencyAmount } from "@/components/CurrencyAmount";
import { formatDisplayDate, formatINR, formatShortDate } from "@/lib/format";
import { type CashBoxMode, type DaySummary } from "@/types/ledger";

interface CashMetricStripProps {
  summary: DaySummary;
  todayISO: string;
  cashBoxMode: CashBoxMode;
  onOpenReconcile: (
    focusField?: "opening" | "added" | "deposited"
  ) => void;
  viewModeSlot?: React.ReactNode;
}

const metricLabelClass = "metric-label";

const metricHelpClass = "num-tabular text-xs text-muted-foreground";

const metricCardClass = "metric-card";

const metricLinkClass =
  "whitespace-nowrap font-medium text-primary hover:underline hover:underline-offset-2";

export function CashMetricStrip({
  summary,
  todayISO,
  cashBoxMode,
  onOpenReconcile,
  viewModeSlot,
}: CashMetricStripProps) {
  const openingOrigin =
    summary.openingSource === "manual"
      ? "Manual override"
      : summary.openingSource === "month-reset"
        ? "New month ₹0"
        : summary.openingSource === "carried" && summary.carriedFromDate
          ? summary.carriedFromActualCount
            ? `Counted ${formatShortDate(summary.carriedFromDate)}`
            : `From ${formatShortDate(summary.carriedFromDate)}`
          : cashBoxMode === "daily-zero"
            ? "Fresh ₹0"
            : "Start of ledger";

  const isViewingToday = Boolean(todayISO) && summary.date === todayISO;
  const isPastDay = Boolean(todayISO) && summary.date < todayISO;

  const headingLabel = isViewingToday
    ? `Today · ${formatShortDate(summary.date)}`
    : formatDisplayDate(summary.date);

  const adjustmentSummary = [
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
      className="px-4 pt-4 pb-3 sm:px-6 sm:pt-5 sm:pb-4"
    >
      {/* Page Title Row */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <h1 className="text-[22px] leading-tight font-semibold tracking-[-0.02em] text-foreground sm:text-[24px]">
            {headingLabel}
          </h1>
          {isPastDay && (
            <span className="rounded-md border border-border bg-card px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
              Past day
            </span>
          )}
        </div>

        {viewModeSlot && <div className="shrink-0">{viewModeSlot}</div>}
      </div>

      {/* Compact two-tier KPI cards below lg (640–1023px tablets stay readable) */}
      <div className="mt-3 flex flex-col gap-2.5 lg:hidden">
        <div
          className={cn(
            metricCardClass,
            "border-l-[3px] border-l-primary p-3.5"
          )}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 flex-col gap-1">
              <span className={metricLabelClass}>Closing cash</span>
              <CurrencyAmount
                value={summary.closingCash}
                variant="hero"
                className={cn(
                  "text-[30px] leading-tight font-semibold tracking-[-0.025em]",
                  summary.hasCashShortfall ? "text-expense" : "text-foreground"
                )}
              />
              {summary.hasCashShortfall ? (
                <div className="mt-1 flex flex-col gap-0.5 text-xs">
                  <span className="font-medium text-expense">
                    Drawer shortfall
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenReconcile("opening")}
                      className={metricLinkClass}
                    >
                      Set opening
                    </button>
                    <span className="text-muted-foreground/60">·</span>
                    <button
                      type="button"
                      onClick={() => onOpenReconcile("added")}
                      className={metricLinkClass}
                    >
                      Add float
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                  <span className={metricHelpClass}>
                    {adjustmentSummary || "In box"}
                  </span>
                  <span className="text-muted-foreground/60">·</span>
                  <button
                    type="button"
                    onClick={() => onOpenReconcile("deposited")}
                    className={metricLinkClass}
                  >
                    Deposit
                  </button>
                </div>
              )}
            </div>

            <div className="flex shrink-0 flex-col items-end gap-1 text-right">
              <span className={metricLabelClass}>
                {isViewingToday ? "Today's net" : "Day net"}
              </span>
              <span className="inline-flex items-center gap-1 text-[18px] leading-tight font-semibold tracking-[-0.015em] text-foreground">
                {summary.cashDayNet !== 0 &&
                  (summary.cashDayNet > 0 ? (
                    <ArrowUpRight
                      className="size-3.5 text-income"
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                  ) : (
                    <ArrowDownRight
                      className="size-3.5 text-expense"
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                  ))}
                <CurrencyAmount value={summary.cashDayNet} signed />
              </span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => onOpenReconcile("opening")}
            className={cn(
              metricCardClass,
              "flex min-w-0 flex-col gap-1 overflow-hidden border-l-[3px] border-l-muted-foreground/40 p-2.5 text-left transition-colors hover:bg-surface-warm"
            )}
          >
            <span className={metricLabelClass}>Opening</span>
            <CurrencyAmount
              value={summary.openingCash}
              className="min-w-0 truncate text-[14px] font-semibold text-foreground"
            />
          </button>

          <div
            className={cn(
              metricCardClass,
              "flex min-w-0 flex-col gap-1 overflow-hidden border-l-[3px] border-l-[#059669] p-2.5"
            )}
          >
            <span className={metricLabelClass}>Cash in</span>
            <CurrencyAmount
              value={summary.cashIncome}
              className={cn(
                "min-w-0 truncate text-[14px] font-semibold",
                summary.cashIncome > 0 ? "text-income" : "text-muted-foreground"
              )}
            />
          </div>

          <div
            className={cn(
              metricCardClass,
              "flex min-w-0 flex-col gap-1 overflow-hidden border-l-[3px] border-l-[#DC2626] p-2.5"
            )}
          >
            <span className={metricLabelClass}>Cash out</span>
            <CurrencyAmount
              value={summary.cashExpenses}
              className={cn(
                "min-w-0 truncate text-[14px] font-semibold",
                summary.cashExpenses > 0 ? "text-expense" : "text-muted-foreground"
              )}
            />
          </div>
        </div>
      </div>

      {/* Desktop KPI Summary Cards */}
      <div className="mt-4 hidden gap-3 lg:grid lg:grid-cols-[1.45fr_repeat(4,1fr)]">
        {/* Hero: Closing cash */}
        <div
          className={cn(
            metricCardClass,
            "flex flex-col justify-between gap-2 border-l-[3px] border-l-primary p-4"
          )}
        >
          <span className={metricLabelClass}>Closing cash</span>
          <CurrencyAmount
            value={summary.closingCash}
            variant="hero"
            className={cn(
              "text-[32px] leading-none font-semibold tracking-[-0.025em]",
              summary.hasCashShortfall ? "text-expense" : "text-foreground"
            )}
          />
          {summary.hasCashShortfall ? (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
              <span className="whitespace-nowrap font-medium text-expense">
                Drawer shortfall
              </span>
              <span className="text-muted-foreground/60">·</span>
              <button
                type="button"
                onClick={() => onOpenReconcile("opening")}
                className={metricLinkClass}
              >
                Set opening
              </button>
              <span className="text-muted-foreground/60">·</span>
              <button
                type="button"
                onClick={() => onOpenReconcile("added")}
                className={metricLinkClass}
              >
                Add float
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
              <span className={metricHelpClass}>
                {adjustmentSummary || "Physical cash in box"}
              </span>
              <span className="text-muted-foreground/60">·</span>
              <button
                type="button"
                onClick={() => onOpenReconcile("deposited")}
                className={metricLinkClass}
              >
                Deposit to Bank/Safe
              </button>
            </div>
          )}
        </div>

        {/* Opening Cash */}
        <button
          type="button"
          onClick={() => onOpenReconcile("opening")}
          className={cn(
            metricCardClass,
            "group flex flex-col justify-between gap-2 border-l-[3px] border-l-muted-foreground/40 p-4 text-left transition-colors hover:bg-surface-warm"
          )}
        >
          <span className={metricLabelClass}>Opening cash</span>
          <CurrencyAmount
            value={summary.openingCash}
            className="text-[19px] leading-none font-semibold tracking-[-0.015em] text-foreground"
          />
          <span className="text-xs text-muted-foreground group-hover:text-foreground">
            {openingOrigin}
          </span>
        </button>

        {/* Cash Income */}
        <div
          className={cn(
            metricCardClass,
            "flex flex-col justify-between gap-2 border-l-[3px] border-l-[#059669] p-4"
          )}
        >
          <span className={metricLabelClass}>Cash income</span>
          <CurrencyAmount
            value={summary.cashIncome}
            className={cn(
              "text-[19px] leading-none font-semibold tracking-[-0.015em]",
              summary.cashIncome > 0 ? "text-income" : "text-muted-foreground"
            )}
          />
          <span className={metricHelpClass}>
            {summary.cashIncomeCount}{" "}
            {summary.cashIncomeCount === 1 ? "entry" : "entries"}
          </span>
        </div>

        {/* Cash Expenses */}
        <div
          className={cn(
            metricCardClass,
            "flex flex-col justify-between gap-2 border-l-[3px] border-l-[#DC2626] p-4"
          )}
        >
          <span className={metricLabelClass}>Cash expenses</span>
          <CurrencyAmount
            value={summary.cashExpenses}
            className={cn(
              "text-[19px] leading-none font-semibold tracking-[-0.015em]",
              summary.cashExpenses > 0 ? "text-expense" : "text-muted-foreground"
            )}
          />
          <span className={metricHelpClass}>
            {summary.cashExpenseCount}{" "}
            {summary.cashExpenseCount === 1 ? "entry" : "entries"}
          </span>
        </div>

        {/* Day Net */}
        <div
          className={cn(
            metricCardClass,
            "flex flex-col justify-between gap-2 border-l-[3px] border-l-primary p-4"
          )}
        >
          <span className={metricLabelClass}>
            {isViewingToday ? "Today's net" : "Day net"}
          </span>
          <span
            className={cn(
              "inline-flex items-center gap-1 text-[19px] leading-none font-semibold tracking-[-0.015em]",
              summary.cashDayNet < 0 ? "text-expense" : "text-foreground"
            )}
          >
            {summary.cashDayNet !== 0 &&
              (summary.cashDayNet > 0 ? (
                <ArrowUpRight
                  className="size-4 text-income"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              ) : (
                <ArrowDownRight
                  className="size-4 text-expense"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              ))}
            <CurrencyAmount value={summary.cashDayNet} signed />
          </span>
          <span className={metricHelpClass}>Pure cash P&amp;L</span>
        </div>
      </div>
    </section>
  );
}
