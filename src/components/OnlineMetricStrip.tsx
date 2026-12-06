"use client";

import * as React from "react";
import { cn } from "cn";
import { formatDisplayDate, formatINR, formatShortDate } from "@/lib/format";
import { type DaySummary } from "@/types/ledger";

interface OnlineMetricStripProps {
  summary: DaySummary;
  todayISO: string;
  monthShortName: string;
  monthUpiIncome: number;
  monthUpiExpenses: number;
  monthUpiNet: number;
  viewModeSlot?: React.ReactNode;
}

export function OnlineMetricStrip({
  summary,
  todayISO,
  monthShortName,
  monthUpiIncome,
  monthUpiExpenses,
  monthUpiNet,
  viewModeSlot,
}: OnlineMetricStripProps) {
  const headingLabel =
    todayISO && summary.date === todayISO
      ? `Today · ${formatShortDate(summary.date)}`
      : formatDisplayDate(summary.date);

  return (
    <section
      aria-label="Online and UPI overview"
      className="px-4 pt-4 pb-3 sm:px-6 sm:pt-5 sm:pb-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <h1 className="text-[20px] font-semibold tracking-[-0.02em] text-foreground sm:text-[22px]">
            {headingLabel}
          </h1>
          <span className="text-xs font-medium text-muted-foreground">
            Online / UPI · separate from cash drawer
          </span>
        </div>

        {viewModeSlot && <div className="shrink-0">{viewModeSlot}</div>}
      </div>

      {/* Mobile Compact Hero + 2-Cell Micro Strip */}
      <div className="mt-3 overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(28,27,24,0.04)] sm:hidden">
        <div className="flex items-start justify-between gap-3 bg-surface-warm px-4 py-3">
          <div className="flex flex-col gap-0.5">
            <span className="text-[11px] font-medium text-muted-foreground">
              {monthShortName} online net
            </span>
            <span
              className={cn(
                "num-tabular text-[21px] leading-tight font-semibold tracking-[-0.02em]",
                monthUpiNet > 0
                  ? "text-income"
                  : monthUpiNet < 0
                    ? "text-expense"
                    : "text-foreground"
              )}
            >
              {monthUpiNet === 0
                ? "₹0"
                : formatINR(monthUpiNet, { signed: true })}
            </span>
            <span className="num-tabular text-[11px] text-muted-foreground">
              In {formatINR(monthUpiIncome)} · Out {formatINR(monthUpiExpenses)}
            </span>
          </div>

          <div className="flex flex-col items-end gap-0.5 text-right">
            <span className="text-[11px] font-medium text-muted-foreground">
              Today&apos;s net
            </span>
            <span
              className={cn(
                "num-tabular text-[16px] font-semibold",
                summary.upiNet > 0
                  ? "text-income"
                  : summary.upiNet < 0
                    ? "text-expense"
                    : "text-muted-foreground"
              )}
            >
              {summary.upiNet === 0
                ? "₹0"
                : formatINR(summary.upiNet, { signed: true })}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 divide-x divide-border/70 border-t border-border/80">
          <div className="flex flex-col gap-0.5 px-3 py-2">
            <span className="text-[11px] font-medium text-muted-foreground">
              UPI income
            </span>
            <span
              className={cn(
                "num-tabular text-[14px] font-semibold",
                summary.upiIncome > 0 ? "text-income" : "text-muted-foreground"
              )}
            >
              {formatINR(summary.upiIncome)}
            </span>
          </div>
          <div className="flex flex-col gap-0.5 px-3 py-2">
            <span className="text-[11px] font-medium text-muted-foreground">
              UPI expenses
            </span>
            <span
              className={cn(
                "num-tabular text-[14px] font-semibold",
                summary.upiExpenses > 0
                  ? "text-foreground"
                  : "text-muted-foreground"
              )}
            >
              {formatINR(summary.upiExpenses)}
            </span>
          </div>
        </div>
      </div>

      {/* Desktop Crisp White Online Summary Card */}
      <div className="mt-3 hidden overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(28,27,24,0.04)] sm:grid sm:grid-cols-4 sm:divide-x sm:divide-border/80">
        <div className="flex flex-col justify-between gap-1 px-4 py-3.5">
          <span className="text-xs font-medium text-muted-foreground">
            UPI income
          </span>
          <span
            className={cn(
              "num-tabular flex min-h-[32px] items-baseline text-[16px] font-medium tracking-[-0.015em]",
              summary.upiIncome > 0 ? "text-income" : "text-muted-foreground"
            )}
          >
            {formatINR(summary.upiIncome)}
          </span>
          <span className="num-tabular text-[11px] text-muted-foreground">
            {summary.upiIncomeCount}{" "}
            {summary.upiIncomeCount === 1 ? "entry" : "entries"}
          </span>
        </div>

        <div className="flex flex-col justify-between gap-1 px-4 py-3.5">
          <span className="text-xs font-medium text-muted-foreground">
            UPI expenses
          </span>
          <span
            className={cn(
              "num-tabular flex min-h-[32px] items-baseline text-[16px] font-medium tracking-[-0.015em]",
              summary.upiExpenses > 0
                ? "text-foreground"
                : "text-muted-foreground"
            )}
          >
            {formatINR(summary.upiExpenses)}
          </span>
          <span className="num-tabular text-[11px] text-muted-foreground">
            {summary.upiExpenseCount}{" "}
            {summary.upiExpenseCount === 1 ? "entry" : "entries"}
          </span>
        </div>

        <div className="flex flex-col justify-between gap-1 bg-surface-warm/45 px-4 py-3.5">
          <span className="whitespace-nowrap text-xs font-medium text-muted-foreground">
            Today&apos;s online net
          </span>
          <span
            className={cn(
              "num-tabular flex min-h-[32px] items-baseline text-[20px] leading-tight font-semibold tracking-[-0.02em]",
              summary.upiNet > 0
                ? "text-income"
                : summary.upiNet < 0
                  ? "text-expense"
                  : "text-muted-foreground"
            )}
          >
            {summary.upiNet === 0
              ? "₹0"
              : formatINR(summary.upiNet, { signed: true })}
          </span>
          <span className="text-[11px] text-muted-foreground">
            Bank / GPay flow
          </span>
        </div>

        <div className="flex flex-col justify-between gap-1 bg-surface-warm px-4 py-3.5 text-right">
          <span className="whitespace-nowrap text-xs font-medium text-muted-foreground">
            {monthShortName} online net
          </span>
          <span
            className={cn(
              "num-tabular flex min-h-[32px] items-baseline justify-end text-[25px] leading-tight font-semibold tracking-[-0.02em]",
              monthUpiNet > 0
                ? "text-income"
                : monthUpiNet < 0
                  ? "text-expense"
                  : "text-foreground"
            )}
          >
            {monthUpiNet === 0
              ? "₹0"
              : formatINR(monthUpiNet, { signed: true })}
          </span>
          <span className="num-tabular text-[11px] text-muted-foreground">
            In {formatINR(monthUpiIncome)} · Out {formatINR(monthUpiExpenses)}
          </span>
        </div>
      </div>
    </section>
  );
}
