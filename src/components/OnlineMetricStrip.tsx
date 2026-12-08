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

const metricLabelClass = "metric-label";

const metricHelpClass = "num-tabular text-xs text-muted-foreground";

const metricCardClass = "metric-card";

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

  const monthNetTone =
    monthUpiNet > 0
      ? "text-income"
      : monthUpiNet < 0
        ? "text-expense"
        : "text-foreground";

  return (
    <section
      aria-label="Online and UPI overview"
      className="px-4 pt-4 pb-3 sm:px-6 sm:pt-5 sm:pb-4"
    >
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
          <span className="hidden text-[11px] font-medium text-muted-foreground sm:inline">
            Separate from cash drawer
          </span>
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
              <span className={metricLabelClass}>
                {monthShortName} online net
              </span>
              <CurrencyAmount
                value={monthUpiNet}
                signed
                variant="hero"
                className={cn(
                  "text-[30px] leading-tight font-semibold tracking-[-0.025em]",
                  monthNetTone
                )}
              />
              <span className={metricHelpClass}>
                In {formatINR(monthUpiIncome)} · Out{" "}
                {formatINR(monthUpiExpenses)}
              </span>
            </div>

            <div className="flex shrink-0 flex-col items-end gap-1 text-right">
              <span className={metricLabelClass}>
                {isViewingToday ? "Today's net" : "Day net"}
              </span>
              <span
                className={cn(
                  "inline-flex items-center gap-1 text-[18px] font-semibold",
                  summary.upiNet < 0 ? "text-expense" : "text-foreground"
                )}
              >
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
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div
            className={cn(
              metricCardClass,
              "flex flex-col gap-1 border-l-[3px] border-l-[#059669] p-2.5"
            )}
          >
            <span className={metricLabelClass}>UPI income</span>
            <CurrencyAmount
              value={summary.upiIncome}
              className={cn(
                "text-[15px] font-semibold",
                summary.upiIncome > 0 ? "text-income" : "text-muted-foreground"
              )}
            />
          </div>
          <div
            className={cn(
              metricCardClass,
              "flex flex-col gap-1 border-l-[3px] border-l-[#DC2626] p-2.5"
            )}
          >
            <span className={metricLabelClass}>UPI expenses</span>
            <CurrencyAmount
              value={summary.upiExpenses}
              className={cn(
                "text-[15px] font-semibold",
                summary.upiExpenses > 0 ? "text-expense" : "text-muted-foreground"
              )}
            />
          </div>
        </div>
      </div>

      {/* Desktop KPI Summary Cards */}
      <div className="mt-4 hidden gap-3 lg:grid lg:grid-cols-[1.45fr_repeat(3,1fr)]">
        {/* Hero: Monthly Online Net */}
        <div
          className={cn(
            metricCardClass,
            "flex flex-col justify-between gap-2 border-l-[3px] border-l-primary p-4"
          )}
        >
          <span className={metricLabelClass}>
            {monthShortName} online net
          </span>
          <CurrencyAmount
            value={monthUpiNet}
            signed
            variant="hero"
            className={cn(
              "text-[32px] leading-none font-semibold tracking-[-0.025em]",
              monthNetTone
            )}
          />
          <span className={metricHelpClass}>
            In {formatINR(monthUpiIncome)} · Out {formatINR(monthUpiExpenses)}
          </span>
        </div>

        {/* UPI Income */}
        <div
          className={cn(
            metricCardClass,
            "flex flex-col justify-between gap-2 border-l-[3px] border-l-[#059669] p-4"
          )}
        >
          <span className={metricLabelClass}>UPI income</span>
          <CurrencyAmount
            value={summary.upiIncome}
            className={cn(
              "text-[19px] leading-none font-semibold tracking-[-0.015em]",
              summary.upiIncome > 0 ? "text-income" : "text-muted-foreground"
            )}
          />
          <span className={metricHelpClass}>
            {summary.upiIncomeCount}{" "}
            {summary.upiIncomeCount === 1 ? "entry" : "entries"}
          </span>
        </div>

        {/* UPI Expenses */}
        <div
          className={cn(
            metricCardClass,
            "flex flex-col justify-between gap-2 border-l-[3px] border-l-[#DC2626] p-4"
          )}
        >
          <span className={metricLabelClass}>UPI expenses</span>
          <CurrencyAmount
            value={summary.upiExpenses}
            className={cn(
              "text-[19px] leading-none font-semibold tracking-[-0.015em]",
              summary.upiExpenses > 0 ? "text-expense" : "text-muted-foreground"
            )}
          />
          <span className={metricHelpClass}>
            {summary.upiExpenseCount}{" "}
            {summary.upiExpenseCount === 1 ? "entry" : "entries"}
          </span>
        </div>

        {/* Day Online Net */}
        <div
          className={cn(
            metricCardClass,
            "flex flex-col justify-between gap-2 border-l-[3px] border-l-primary p-4"
          )}
        >
          <span className={metricLabelClass}>
            {isViewingToday ? "Today's online net" : "Day online net"}
          </span>
          <span
            className={cn(
              "inline-flex items-center gap-1 text-[19px] leading-none font-semibold tracking-[-0.015em]",
              summary.upiNet < 0 ? "text-expense" : "text-foreground"
            )}
          >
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
          <span className="text-xs text-muted-foreground">Bank / GPay flow</span>
        </div>
      </div>
    </section>
  );
}
