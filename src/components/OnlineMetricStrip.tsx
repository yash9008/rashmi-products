"use client";

import * as React from "react";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { cn } from "cn";
import { CurrencyAmount } from "@/components/CurrencyAmount";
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
  const isViewingToday = Boolean(todayISO) && summary.date === todayISO;
  const isPastDay = Boolean(todayISO) && summary.date < todayISO;
  const headingLabel = isViewingToday
    ? `Today · ${formatShortDate(summary.date)}`
    : formatDisplayDate(summary.date);

  return (
    <section
      aria-label="Online and UPI overview"
      className="px-4 pt-4 pb-3 sm:px-6 sm:pt-5 sm:pb-4"
    >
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
          <span className="hidden text-xs font-normal text-muted-foreground sm:inline">
            Separate from cash drawer
          </span>
        </div>

        {viewModeSlot && <div className="shrink-0">{viewModeSlot}</div>}
      </div>

      {/* Mobile Compact Unboxed Hero + 2-Cell Micro Strip */}
      <div className="mt-3 sm:hidden">
        <div className="flex items-start justify-between gap-3 pb-3">
          <div className="flex flex-col gap-0.5">
            <span className="text-xs font-normal text-muted-foreground">
              {monthShortName} online net
            </span>
            <CurrencyAmount
              value={monthUpiNet}
              signed
              variant="hero"
              className={cn(
                "text-[30px] leading-tight font-medium tracking-[-0.025em]",
                monthUpiNet > 0
                  ? "text-income"
                  : monthUpiNet < 0
                    ? "text-expense"
                    : "text-foreground"
              )}
            />
            <span className="num-tabular text-xs text-muted-foreground">
              In {formatINR(monthUpiIncome)} · Out {formatINR(monthUpiExpenses)}
            </span>
          </div>

          <div className="flex flex-col items-end gap-0.5 text-right">
            <span className="text-xs font-normal text-muted-foreground">
              {isViewingToday ? "Today's net" : "Day net"}
            </span>
            <span className="inline-flex items-center gap-1 text-[18px] font-medium text-foreground">
              {summary.upiNet !== 0 &&
                (summary.upiNet > 0 ? (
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
              <CurrencyAmount value={summary.upiNet} signed />
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 divide-x divide-border/80 border-t border-border/80 pt-2.5">
          <div className="flex flex-col gap-0.5 pr-3">
            <span className="text-xs font-normal text-muted-foreground">
              UPI income
            </span>
            <CurrencyAmount
              value={summary.upiIncome}
              className={cn(
                "text-[15px] font-medium",
                summary.upiIncome > 0 ? "text-income" : "text-muted-foreground"
              )}
            />
          </div>
          <div className="flex flex-col gap-0.5 pl-3">
            <span className="text-xs font-normal text-muted-foreground">
              UPI expenses
            </span>
            <CurrencyAmount
              value={summary.upiExpenses}
              className={cn(
                "text-[15px] font-medium",
                summary.upiExpenses > 0
                  ? "text-foreground"
                  : "text-muted-foreground"
              )}
            />
          </div>
        </div>
      </div>

      {/* Desktop Unboxed Mercury-Style Online Strip */}
      <div className="mt-4 hidden border-b border-border/80 pb-4 sm:grid sm:grid-cols-[1.45fr_repeat(3,1fr)] sm:items-stretch sm:divide-x sm:divide-border/80">
        {/* Hero: Monthly Online Net */}
        <div className="flex flex-col justify-between gap-2 pr-6">
          <span className="text-xs font-normal text-muted-foreground">
            {monthShortName} online net
          </span>
          <CurrencyAmount
            value={monthUpiNet}
            signed
            variant="hero"
            className={cn(
              "text-[34px] leading-none font-medium tracking-[-0.025em]",
              monthUpiNet > 0
                ? "text-income"
                : monthUpiNet < 0
                  ? "text-expense"
                  : "text-foreground"
            )}
          />
          <span className="num-tabular text-xs text-muted-foreground">
            In {formatINR(monthUpiIncome)} · Out {formatINR(monthUpiExpenses)}
          </span>
        </div>

        {/* UPI Income */}
        <div className="flex flex-col justify-between gap-2 px-5">
          <span className="text-xs font-normal text-muted-foreground">
            UPI income
          </span>
          <CurrencyAmount
            value={summary.upiIncome}
            className={cn(
              "text-[19px] leading-none font-medium tracking-[-0.015em]",
              summary.upiIncome > 0 ? "text-income" : "text-muted-foreground"
            )}
          />
          <span className="num-tabular text-xs text-muted-foreground">
            {summary.upiIncomeCount}{" "}
            {summary.upiIncomeCount === 1 ? "entry" : "entries"}
          </span>
        </div>

        {/* UPI Expenses */}
        <div className="flex flex-col justify-between gap-2 px-5">
          <span className="text-xs font-normal text-muted-foreground">
            UPI expenses
          </span>
          <CurrencyAmount
            value={summary.upiExpenses}
            className={cn(
              "text-[19px] leading-none font-medium tracking-[-0.015em]",
              summary.upiExpenses > 0
                ? "text-foreground"
                : "text-muted-foreground"
            )}
          />
          <span className="num-tabular text-xs text-muted-foreground">
            {summary.upiExpenseCount}{" "}
            {summary.upiExpenseCount === 1 ? "entry" : "entries"}
          </span>
        </div>

        {/* Day Online Net */}
        <div className="flex flex-col justify-between gap-2 pl-5">
          <span className="whitespace-nowrap text-xs font-normal text-muted-foreground">
            {isViewingToday ? "Today's online net" : "Day online net"}
          </span>
          <span className="inline-flex items-center gap-1 text-[19px] leading-none font-medium tracking-[-0.015em] text-foreground">
            {summary.upiNet !== 0 &&
              (summary.upiNet > 0 ? (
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
            <CurrencyAmount value={summary.upiNet} signed />
          </span>
          <span className="text-xs text-muted-foreground">
            Bank / GPay flow
          </span>
        </div>
      </div>
    </section>
  );
}
