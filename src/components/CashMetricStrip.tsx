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
      {/* Page Title Row — calm, zero redundant tab repetition */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <h1 className="text-[22px] leading-tight font-medium tracking-[-0.02em] text-foreground sm:text-[24px]">
            {headingLabel}
          </h1>
          {isPastDay && (
            <span className="rounded-full bg-foreground/[0.055] px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
              Past day
            </span>
          )}
        </div>

        {viewModeSlot && <div className="shrink-0">{viewModeSlot}</div>}
      </div>

      {/* Mobile Compact Unboxed Hero + 3-Cell Micro Strip */}
      <div className="mt-3 sm:hidden">
        <div className="flex items-start justify-between gap-3 pb-3">
          <div className="flex flex-col gap-0.5">
            <span className="text-xs font-normal text-muted-foreground">
              Closing cash
            </span>
            <CurrencyAmount
              value={summary.closingCash}
              variant="hero"
              className={cn(
                "text-[30px] leading-tight font-medium tracking-[-0.025em]",
                summary.hasCashShortfall ? "text-expense" : "text-foreground"
              )}
            />
            {summary.hasCashShortfall ? (
              <div className="mt-1 flex flex-col gap-0.5 text-xs">
                <span className="text-expense/90">Drawer shortfall</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenReconcile("opening")}
                    className="font-medium text-body-ink underline decoration-border underline-offset-4 hover:text-foreground"
                  >
                    Set opening
                  </button>
                  <span className="text-muted-foreground/60">·</span>
                  <button
                    type="button"
                    onClick={() => onOpenReconcile("added")}
                    className="font-medium text-body-ink underline decoration-border underline-offset-4 hover:text-foreground"
                  >
                    Add float
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                <span className="num-tabular text-muted-foreground">
                  {adjustmentSummary || "In box"}
                </span>
                <span className="text-muted-foreground/50">·</span>
                <button
                  type="button"
                  onClick={() => onOpenReconcile("deposited")}
                  className="font-medium text-body-ink underline decoration-border underline-offset-4 hover:text-foreground"
                >
                  Deposit
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-col items-end gap-0.5 text-right">
            <span className="text-xs font-normal text-muted-foreground">
              {isViewingToday ? "Today's net" : "Day net"}
            </span>
            <span className="inline-flex items-center gap-1 text-[18px] leading-tight font-medium tracking-[-0.015em] text-foreground">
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

        <div className="grid grid-cols-3 divide-x divide-border/80 border-t border-border/80 pt-2.5">
          <button
            type="button"
            onClick={() => onOpenReconcile("opening")}
            className="flex flex-col gap-0.5 pr-2.5 text-left"
          >
            <span className="text-xs font-normal text-muted-foreground">
              Opening
            </span>
            <CurrencyAmount
              value={summary.openingCash}
              className="text-[15px] font-medium text-foreground"
            />
          </button>

          <div className="flex flex-col gap-0.5 px-2.5">
            <span className="text-xs font-normal text-muted-foreground">
              Cash in
            </span>
            <CurrencyAmount
              value={summary.cashIncome}
              className={cn(
                "text-[15px] font-medium",
                summary.cashIncome > 0 ? "text-income" : "text-muted-foreground"
              )}
            />
          </div>

          <div className="flex flex-col gap-0.5 pl-2.5">
            <span className="text-xs font-normal text-muted-foreground">
              Cash out
            </span>
            <CurrencyAmount
              value={summary.cashExpenses}
              className={cn(
                "text-[15px] font-medium",
                summary.cashExpenses > 0
                  ? "text-foreground"
                  : "text-muted-foreground"
              )}
            />
          </div>
        </div>
      </div>

      {/* Desktop Unboxed Mercury-Style Metric Strip: Unified Top Label & Bottom Caption Baselines */}
      <div className="mt-4 hidden border-b border-border/80 pb-4 sm:grid sm:grid-cols-[1.45fr_repeat(4,1fr)] sm:items-stretch sm:divide-x sm:divide-border/80">
        {/* Hero: Closing cash (left-aligned primary focal point) */}
        <div className="flex flex-col justify-between gap-2 pr-6">
          <span className="text-xs font-normal text-muted-foreground">
            Closing cash
          </span>
          <CurrencyAmount
            value={summary.closingCash}
            variant="hero"
            className={cn(
              "text-[34px] leading-none font-medium tracking-[-0.025em]",
              summary.hasCashShortfall ? "text-expense" : "text-foreground"
            )}
          />
          {summary.hasCashShortfall ? (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
              <span className="whitespace-nowrap text-expense/90">
                Drawer shortfall
              </span>
              <span className="text-muted-foreground/50">·</span>
              <button
                type="button"
                onClick={() => onOpenReconcile("opening")}
                className="whitespace-nowrap font-medium text-body-ink underline decoration-border underline-offset-4 hover:text-foreground hover:decoration-foreground"
              >
                Set opening
              </button>
              <span className="text-muted-foreground/50">·</span>
              <button
                type="button"
                onClick={() => onOpenReconcile("added")}
                className="whitespace-nowrap font-medium text-body-ink underline decoration-border underline-offset-4 hover:text-foreground hover:decoration-foreground"
              >
                Add float
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
              <span className="num-tabular text-muted-foreground">
                {adjustmentSummary || "Physical cash in box"}
              </span>
              <span className="text-muted-foreground/50">·</span>
              <button
                type="button"
                onClick={() => onOpenReconcile("deposited")}
                className="whitespace-nowrap font-medium text-body-ink underline decoration-border underline-offset-4 hover:text-foreground hover:decoration-foreground"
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
          className="group flex flex-col justify-between gap-2 px-5 text-left transition-colors"
        >
          <span className="whitespace-nowrap text-xs font-normal text-muted-foreground group-hover:text-foreground">
            Opening cash
          </span>
          <CurrencyAmount
            value={summary.openingCash}
            className="text-[19px] leading-none font-medium tracking-[-0.015em] text-foreground"
          />
          <span className="text-xs text-muted-foreground">{openingOrigin}</span>
        </button>

        {/* Cash Income */}
        <div className="flex flex-col justify-between gap-2 px-5">
          <span className="whitespace-nowrap text-xs font-normal text-muted-foreground">
            Cash income
          </span>
          <CurrencyAmount
            value={summary.cashIncome}
            className={cn(
              "text-[19px] leading-none font-medium tracking-[-0.015em]",
              summary.cashIncome > 0 ? "text-income" : "text-muted-foreground"
            )}
          />
          <span className="num-tabular text-xs text-muted-foreground">
            {summary.cashIncomeCount}{" "}
            {summary.cashIncomeCount === 1 ? "entry" : "entries"}
          </span>
        </div>

        {/* Cash Expenses */}
        <div className="flex flex-col justify-between gap-2 px-5">
          <span className="whitespace-nowrap text-xs font-normal text-muted-foreground">
            Cash expenses
          </span>
          <CurrencyAmount
            value={summary.cashExpenses}
            className={cn(
              "text-[19px] leading-none font-medium tracking-[-0.015em]",
              summary.cashExpenses > 0
                ? "text-foreground"
                : "text-muted-foreground"
            )}
          />
          <span className="num-tabular text-xs text-muted-foreground">
            {summary.cashExpenseCount}{" "}
            {summary.cashExpenseCount === 1 ? "entry" : "entries"}
          </span>
        </div>

        {/* Day Net (calm charcoal ink + semantic micro-arrow + transparent pouch breakdown) */}
        <div className="flex flex-col justify-between gap-2 pl-5">
          <span className="whitespace-nowrap text-xs font-normal text-muted-foreground">
            {isViewingToday ? "Today's net" : "Day net"}
          </span>
          <span className="inline-flex items-center gap-1 text-[19px] leading-none font-medium tracking-[-0.015em] text-foreground">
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
          <span className="num-tabular text-xs text-muted-foreground">
            Pure cash P&amp;L
          </span>
        </div>
      </div>
    </section>
  );
}
