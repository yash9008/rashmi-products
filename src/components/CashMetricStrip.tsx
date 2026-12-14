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

/**
 * Compact Cash-vs-UPI breakdown for a KPI sub-line.
 *
 * The daily ledger now carries both channels, so every income/expense figure
 * says where the money actually came from: a pure-cash day reads `All cash`
 * instead of `Cash ₹x · UPI ₹0`, keeping the pouch arithmetic obvious.
 */
function modeSplitLabel(cash: number, upi: number, emptyLabel: string): string {
  if (cash <= 0 && upi <= 0) return emptyLabel;
  if (upi <= 0) return "All cash";
  if (cash <= 0) return "All UPI";
  return `Cash ${formatINR(cash)} · UPI ${formatINR(upi)}`;
}

/**
 * Accent edge for a KPI card, drawn as an inner strip clipped by the card's own
 * rounding. A `border-l-[3px]` cannot provide this: the 3px side stroke meets
 * the 1px top/bottom border at the corner arc and leaves a notch. Tones map to
 * the semantic tokens, so the edge tracks its numeral in dark mode instead of
 * staying at the light-theme hex.
 */
function AccentBar({
  tone,
}: {
  tone: "primary" | "income" | "expense" | "muted";
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute inset-y-0 left-0 w-[3px]",
        tone === "primary" && "bg-primary",
        tone === "income" && "bg-income",
        tone === "expense" && "bg-expense",
        tone === "muted" && "bg-muted-foreground/40"
      )}
    />
  );
}

/** Signed arrow that tracks the direction of a cash-flow figure. */
function FlowArrow({
  value,
  className,
}: {
  value: number;
  className?: string;
}) {
  if (value === 0) return null;
  return value > 0 ? (
    <ArrowUpRight
      className={cn("text-income", className)}
      strokeWidth={2}
      aria-hidden="true"
    />
  ) : (
    <ArrowDownRight
      className={cn("text-expense", className)}
      strokeWidth={2}
      aria-hidden="true"
    />
  );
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

  const hasUpiActivity = summary.upiIncome > 0 || summary.upiExpenses > 0;

  const incomeSplit = modeSplitLabel(
    summary.cashIncome,
    summary.upiIncome,
    "No income yet"
  );
  const expenseSplit = modeSplitLabel(
    summary.cashExpenses,
    summary.upiExpenses,
    "No expenses yet"
  );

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
        {/* Hero: the physical pouch — closing cash and exactly what to add. */}
        <div
          className={cn(
            metricCardClass,
            "relative overflow-hidden p-3.5"
          )}
        >
          <AccentBar tone="primary" />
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
                  <button
                    type="button"
                    onClick={() => onOpenReconcile("opening")}
                    className={cn(
                      metricLinkClass,
                      "num-tabular inline-flex items-baseline gap-1"
                    )}
                  >
                    <span>Opening</span>
                    <CurrencyAmount value={summary.openingCash} />
                  </button>
                  {adjustmentSummary && (
                    <>
                      <span className="text-muted-foreground/60">·</span>
                      <span className={metricHelpClass}>{adjustmentSummary}</span>
                    </>
                  )}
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
              <span className={metricLabelClass}>Cash for box</span>
              <span
                className={cn(
                  "inline-flex items-center gap-1 text-[18px] leading-tight font-semibold tracking-[-0.015em]",
                  summary.cashDayNet < 0 ? "text-expense" : "text-foreground"
                )}
              >
                <FlowArrow
                  value={summary.cashDayNet}
                  className="size-3.5 shrink-0"
                />
                <CurrencyAmount value={summary.cashDayNet} signed />
              </span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div
            className={cn(
              metricCardClass,
              "relative flex min-w-0 flex-col gap-1 overflow-hidden p-2.5"
            )}
          >
            <AccentBar tone="income" />
            <span className={metricLabelClass}>Income</span>
            <CurrencyAmount
              value={summary.totalIncome}
              className={cn(
                "min-w-0 truncate text-[14px] font-semibold",
                summary.totalIncome > 0 ? "text-income" : "text-muted-foreground"
              )}
            />
            <span className="num-tabular truncate text-[11px] text-muted-foreground">
              {incomeSplit}
            </span>
          </div>

          <div
            className={cn(
              metricCardClass,
              "relative flex min-w-0 flex-col gap-1 overflow-hidden p-2.5"
            )}
          >
            <AccentBar tone="expense" />
            <span className={metricLabelClass}>Expenses</span>
            <CurrencyAmount
              value={summary.totalExpenses}
              className={cn(
                "min-w-0 truncate text-[14px] font-semibold",
                summary.totalExpenses > 0
                  ? "text-expense"
                  : "text-muted-foreground"
              )}
            />
            <span className="num-tabular truncate text-[11px] text-muted-foreground">
              {expenseSplit}
            </span>
          </div>

          <div
            className={cn(
              metricCardClass,
              "relative flex min-w-0 flex-col gap-1 overflow-hidden p-2.5"
            )}
          >
            <AccentBar tone="primary" />
            <span className={metricLabelClass}>Day net</span>
            <span
              className={cn(
                "inline-flex min-w-0 items-center gap-0.5 text-[14px] font-semibold",
                summary.dayNet < 0 ? "text-expense" : "text-foreground"
              )}
            >
              <FlowArrow value={summary.dayNet} className="size-3 shrink-0" />
              <CurrencyAmount
                value={summary.dayNet}
                signed
                className="min-w-0 truncate"
              />
            </span>
            <span className="num-tabular truncate text-[11px] text-muted-foreground">
              {hasUpiActivity ? "Cash + UPI" : "Cash only"}
            </span>
          </div>
        </div>
      </div>

      {/* Desktop KPI Summary Cards */}
      <div className="mt-4 hidden gap-3 lg:grid lg:grid-cols-[1.45fr_repeat(4,1fr)]">
        {/* Hero: Closing cash — the pouch delta rides inside this card so the
            cash-box arithmetic can never be read apart from the cash box. */}
        <div
          className={cn(
            metricCardClass,
            "relative flex flex-col justify-between gap-2 overflow-hidden p-4"
          )}
        >
          <AccentBar tone="primary" />
          <div className="flex items-start justify-between gap-2">
            <span className={metricLabelClass}>Closing cash</span>
            <span className="flex shrink-0 flex-col items-end gap-0.5 text-right">
              <span className={metricLabelClass}>Cash for box</span>
              <span
                className={cn(
                  "inline-flex items-center gap-1 text-[13px] leading-none font-semibold tracking-[-0.01em]",
                  summary.cashDayNet < 0 ? "text-expense" : "text-foreground"
                )}
              >
                <FlowArrow
                  value={summary.cashDayNet}
                  className="size-3.5 shrink-0"
                />
                <CurrencyAmount value={summary.cashDayNet} signed />
              </span>
            </span>
          </div>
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
            "group relative flex flex-col justify-between gap-2 overflow-hidden p-4 text-left transition-colors hover:bg-surface-warm"
          )}
        >
          <AccentBar tone="muted" />
          <span className={metricLabelClass}>Opening cash</span>
          <CurrencyAmount
            value={summary.openingCash}
            className="text-[19px] leading-none font-semibold tracking-[-0.015em] text-foreground"
          />
          <span className="text-xs text-muted-foreground group-hover:text-foreground">
            {openingOrigin}
          </span>
        </button>

        {/* Total income — cash + UPI */}
        <div
          className={cn(
            metricCardClass,
            "relative flex flex-col justify-between gap-2 overflow-hidden p-4"
          )}
        >
          <AccentBar tone="income" />
          <span className={metricLabelClass}>Total income</span>
          <CurrencyAmount
            value={summary.totalIncome}
            className={cn(
              "text-[19px] leading-none font-semibold tracking-[-0.015em]",
              summary.totalIncome > 0 ? "text-income" : "text-muted-foreground"
            )}
          />
          <span className={cn(metricHelpClass, "truncate")}>
            {summary.upiIncome === 0 && summary.incomeCount > 0
              ? `${summary.incomeCount} ${
                  summary.incomeCount === 1 ? "entry" : "entries"
                } · All cash`
              : modeSplitLabel(
                  summary.cashIncome,
                  summary.upiIncome,
                  "No income yet"
                )}
          </span>
        </div>

        {/* Total expenses — cash + UPI */}
        <div
          className={cn(
            metricCardClass,
            "relative flex flex-col justify-between gap-2 overflow-hidden p-4"
          )}
        >
          <AccentBar tone="expense" />
          <span className={metricLabelClass}>Total expenses</span>
          <CurrencyAmount
            value={summary.totalExpenses}
            className={cn(
              "text-[19px] leading-none font-semibold tracking-[-0.015em]",
              summary.totalExpenses > 0
                ? "text-expense"
                : "text-muted-foreground"
            )}
          />
          <span className={cn(metricHelpClass, "truncate")}>
            {summary.upiExpenses === 0 && summary.expenseCount > 0
              ? `${summary.expenseCount} ${
                  summary.expenseCount === 1 ? "entry" : "entries"
                } · All cash`
              : modeSplitLabel(
                  summary.cashExpenses,
                  summary.upiExpenses,
                  "No expenses yet"
                )}
          </span>
        </div>

        {/* Day Net — full business flow, both channels */}
        <div
          className={cn(
            metricCardClass,
            "relative flex flex-col justify-between gap-2 overflow-hidden p-4"
          )}
        >
          <AccentBar tone="primary" />
          <span className={metricLabelClass}>
            {isViewingToday ? "Today's net" : "Day net"}
          </span>
          <span
            className={cn(
              "inline-flex items-center gap-1 text-[19px] leading-none font-semibold tracking-[-0.015em]",
              summary.dayNet < 0 ? "text-expense" : "text-foreground"
            )}
          >
            <FlowArrow value={summary.dayNet} className="size-4 shrink-0" />
            <CurrencyAmount value={summary.dayNet} signed />
          </span>
          <span className={cn(metricHelpClass, "truncate")}>
            {hasUpiActivity ? "Cash + UPI P&L" : "Pure cash P&L"}
          </span>
        </div>
      </div>
    </section>
  );
}
