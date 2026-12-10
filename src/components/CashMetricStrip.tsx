"use client";

import * as React from "react";
import { ArrowDownRight, ArrowUpRight, Plus } from "lucide-react";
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
  onOpenOnlineEntry: () => void;
  viewModeSlot?: React.ReactNode;
  /** Opens the online / bank register. When absent the rail shows no link. */
  onOpenRegister?: () => void;
}

const metricLabelClass = "metric-label";

const metricHelpClass = "num-tabular text-xs text-muted-foreground";

const metricCardClass = "metric-card";

const metricLinkClass =
  "whitespace-nowrap font-medium text-primary hover:underline hover:underline-offset-2";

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

export function CashMetricStrip({
  summary,
  todayISO,
  cashBoxMode,
  onOpenReconcile,
  onOpenOnlineEntry,
  viewModeSlot,
  onOpenRegister,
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

  // The rail names the day it actually shows — "today" only when it is today.
  const onlineRailLabel = isViewingToday
    ? "Online today"
    : `Online on ${formatShortDate(summary.date)}`;

  const onlineInflow = summary.upiIncome;
  const onlineOutflow = summary.upiExpenses;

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
              "relative flex min-w-0 flex-col gap-1 overflow-hidden p-2.5 text-left transition-colors hover:bg-surface-warm"
            )}
          >
            <AccentBar tone="muted" />
            <span className={metricLabelClass}>Opening</span>
            <CurrencyAmount
              value={summary.openingCash}
              className="min-w-0 truncate text-[14px] font-semibold text-foreground"
            />
          </button>

          <div
            className={cn(
              metricCardClass,
              "relative flex min-w-0 flex-col gap-1 overflow-hidden p-2.5"
            )}
          >
            <AccentBar tone="income" />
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
              "relative flex min-w-0 flex-col gap-1 overflow-hidden p-2.5"
            )}
          >
            <AccentBar tone="expense" />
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
            "relative flex flex-col justify-between gap-2 overflow-hidden p-4"
          )}
        >
          <AccentBar tone="primary" />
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

        {/* Cash Income */}
        <div
          className={cn(
            metricCardClass,
            "relative flex flex-col justify-between gap-2 overflow-hidden p-4"
          )}
        >
          <AccentBar tone="income" />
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
            "relative flex flex-col justify-between gap-2 overflow-hidden p-4"
          )}
        >
          <AccentBar tone="expense" />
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

      {/* Quiet online rail — a single hairline-divided line on the page canvas,
          not a third bordered band. It names the day it shows, reports both
          directions of flow, and only offers the register link when the owner
          can actually open it. The whole line is the add-entry action, so it
          carries a visible "+" and an action-bearing aria-label instead of
          doubling as a dead status label. Below sm the register link drops to
          its own line so a six-digit inflow cannot spill out of the button. */}
      <div className="mt-3 border-t border-border pt-2">
        <div className="flex flex-col gap-1.5 text-xs sm:flex-row sm:items-center sm:justify-between sm:gap-3">
          <button
            type="button"
            onClick={onOpenOnlineEntry}
            aria-label="Add online / bank entry"
            className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-left text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
          >
            <span className="inline-flex min-w-0 items-center gap-1 font-medium text-body-ink">
              <Plus
                aria-hidden="true"
                className="size-3.5 shrink-0 text-primary"
                strokeWidth={2}
              />
              {onlineRailLabel}
            </span>
            <span aria-hidden="true" className="text-muted-foreground">
              ·
            </span>
            {onlineInflow > 0 || onlineOutflow > 0 ? (
              <>
                <span className="num-tabular shrink-0 font-medium text-income">
                  In {formatINR(onlineInflow)}
                </span>
                <span aria-hidden="true" className="text-muted-foreground">
                  ·
                </span>
                <span
                  className={cn(
                    "num-tabular shrink-0 font-medium",
                    onlineOutflow > 0 ? "text-expense" : "text-muted-foreground"
                  )}
                >
                  Out {formatINR(onlineOutflow)}
                </span>
              </>
            ) : (
              <span className="font-medium text-muted-foreground">
                No online entries yet — add one
              </span>
            )}
          </button>

          {onOpenRegister && (
            <button
              type="button"
              onClick={onOpenRegister}
              className="self-start whitespace-nowrap font-medium text-primary hover:underline hover:underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring sm:self-auto sm:shrink-0"
            >
              View register →
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
