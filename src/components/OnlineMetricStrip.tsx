"use client";

import * as React from "react";
import { cn } from "cn";
import { formatDisplayDate, formatINR } from "@/lib/format";
import { type DaySummary } from "@/types/ledger";

interface OnlineMetricStripProps {
  summary: DaySummary;
  todayISO: string;
  monthShortName: string;
  monthUpiIncome: number;
  monthUpiExpenses: number;
  monthUpiNet: number;
}

export function OnlineMetricStrip({
  summary,
  todayISO,
  monthShortName,
  monthUpiIncome,
  monthUpiExpenses,
  monthUpiNet,
}: OnlineMetricStripProps) {
  const headingLabel =
    todayISO && summary.date === todayISO
      ? "Today"
      : formatDisplayDate(summary.date);

  return (
    <section
      aria-label="Online and UPI overview"
      className="px-4 pt-5 pb-4 sm:px-6"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-foreground">
          {headingLabel} · Online / UPI
        </h1>

        <span className="text-xs text-muted-foreground">
          GPay &amp; bank transfers · separate from cash drawer
        </span>
      </div>

      {/* Crisp White Online Summary Card */}
      <div className="mt-3.5 grid grid-cols-2 divide-y divide-border/70 overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(28,27,24,0.04)] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="flex flex-col gap-0.5 px-4 py-3.5">
          <span className="text-xs font-medium text-muted-foreground">
            UPI income
          </span>
          <span className="num-tabular text-[17px] font-semibold tracking-[-0.015em] text-income">
            {formatINR(summary.upiIncome)}
          </span>
          <span className="num-tabular text-[11px] text-muted-foreground">
            {summary.upiIncomeCount}{" "}
            {summary.upiIncomeCount === 1 ? "entry" : "entries"}
          </span>
        </div>

        <div className="flex flex-col gap-0.5 px-4 py-3.5">
          <span className="text-xs font-medium text-muted-foreground">
            UPI expenses
          </span>
          <span className="num-tabular text-[17px] font-semibold tracking-[-0.015em] text-foreground">
            {formatINR(summary.upiExpenses)}
          </span>
          <span className="num-tabular text-[11px] text-muted-foreground">
            {summary.upiExpenseCount}{" "}
            {summary.upiExpenseCount === 1 ? "entry" : "entries"}
          </span>
        </div>

        <div className="flex flex-col gap-0.5 px-4 py-3.5">
          <span className="whitespace-nowrap text-xs font-medium text-muted-foreground">
            Today&apos;s online net
          </span>
          <span
            className={cn(
              "num-tabular text-[17px] font-semibold tracking-[-0.015em]",
              summary.upiNet >= 0 ? "text-income" : "text-expense"
            )}
          >
            {formatINR(summary.upiNet, { signed: true })}
          </span>
          <span className="text-[11px] text-muted-foreground">
            Bank / GPay flow
          </span>
        </div>

        <div className="flex flex-col gap-0.5 bg-muted/30 px-4 py-3.5 sm:items-end sm:text-right">
          <span className="whitespace-nowrap text-xs font-medium text-muted-foreground">
            {monthShortName} online net
          </span>
          <span
            className={cn(
              "num-tabular text-[19px] font-semibold tracking-[-0.015em]",
              monthUpiNet >= 0 ? "text-income" : "text-expense"
            )}
          >
            {formatINR(monthUpiNet, { signed: true })}
          </span>
          <span className="num-tabular text-[11px] text-muted-foreground">
            In {formatINR(monthUpiIncome)} · Out {formatINR(monthUpiExpenses)}
          </span>
        </div>
      </div>
    </section>
  );
}
