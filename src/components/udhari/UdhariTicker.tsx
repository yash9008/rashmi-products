"use client";

import * as React from "react";
import { CalendarDays, Package, Plus } from "lucide-react";
import { cn } from "cn";
import { CurrencyAmount } from "@/components/CurrencyAmount";
import {
  TickerStatusPill,
  UdhariMonthPillBar,
} from "@/components/udhari/badges";
import { Button } from "@/components/ui/button";
import { formatINR } from "@/lib/format";
import {
  normalizeCustomerKey,
  type UdhariMonthCohort,
  type UdhariMonthCohortSummary,
} from "@/lib/udhari";
import type { buildUdhariTickerModel } from "@/lib/udhari-ticker";

export interface UdhariTickerProps {
  mobileDetailVisible: boolean;
  cohorts: UdhariMonthCohortSummary;
  currentYearMonth: string;
  effectiveMonthKey: string | null;
  onSelectMonthKey: (monthKey: string | null) => void;
  activeMonthCohort: UdhariMonthCohort | null;
  activeMonthShort: string;
  tickerModel: ReturnType<typeof buildUdhariTickerModel>;
  tickerHeroColor: string;
  agingSplitLine: string;
  countsLine: string;
  advancesChip: React.ReactNode;
  productsCount: number;
  summariesCount: number;
  totalOrdersCount: number;
  totalPaymentsCount: number;
  totalPending: number;
  pinnedMonthlyCustomers: string[];
  billingDueCount?: number;
  onOpenProducts: () => void;
  onOpenBillingDay?: () => void;
  onOpenAddOrder: (customer?: string) => void;
}

export function UdhariTicker({
  mobileDetailVisible,
  cohorts,
  effectiveMonthKey,
  onSelectMonthKey,
  activeMonthCohort,
  tickerModel,
  tickerHeroColor,
  agingSplitLine,
  countsLine,
  advancesChip,
  productsCount,
  summariesCount,
  totalOrdersCount,
  totalPaymentsCount,
  totalPending,
  pinnedMonthlyCustomers,
  billingDueCount = 0,
  onOpenProducts,
  onOpenBillingDay,
  onOpenAddOrder,
}: UdhariTickerProps) {
  const setProductsOpen = (v: boolean) => { if (v) onOpenProducts(); };
  const store = {
    products: { length: productsCount },
    udhariOrders: { length: totalOrdersCount },
    udhariPayments: { length: totalPaymentsCount },
  };
  const summaries = { length: summariesCount };
  const totals = { totalPending };

  const renderTickerCells = (compact = false) =>
    tickerModel.cells.map((cell) => (
      <div
        key={cell.label}
        className={cn(
          compact
            ? "px-2.5 text-right first:pl-0 last:pr-0"
            : "flex min-w-0 flex-col justify-center gap-1 px-4 py-3"
        )}
      >
        <span
          className={cn(
            compact
              ? "block text-[10px] font-medium text-muted-foreground"
              : "block text-[10px] font-semibold tracking-[0.06em] text-muted-foreground uppercase"
          )}
        >
          {cell.label}
        </span>
        <CurrencyAmount
          value={cell.amount}
          className={cn(
            compact
              ? "mt-0.5 text-sm font-semibold"
              : "text-[19px] leading-none font-semibold tracking-[-0.02em]",
            cell.tone === "udhari"
              ? "text-udhari"
              : cell.tone === "income"
                ? "text-income"
                : compact
                  ? "text-foreground"
                  : "text-foreground"
          )}
        />
        <span
          className={cn(
            "num-tabular leading-tight text-muted-foreground",
            compact ? "mt-0.5 block text-[10px] leading-3" : "text-[10.5px]"
          )}
        >
          {cell.sublabel}
        </span>
      </div>
    ));

  return (
    <>
      {/* Top Header + Receivables KPI Cards */}
      <section
        aria-label="Udhari overview"
        className={cn(
          "px-4 pt-4 pb-3 sm:px-6 sm:pt-5 sm:pb-4",
          mobileDetailVisible && "max-sm:hidden"
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-baseline gap-2.5">
            <h1 className="text-[22px] leading-tight font-semibold tracking-[-0.02em] text-foreground sm:text-[24px]">
              Udhari
            </h1>
            <span className="text-[11px] font-medium text-muted-foreground">
              Credit Khata
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenBillingDay && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={onOpenBillingDay}
                className="h-11 text-[13px] font-medium text-body-ink hover:border-primary hover:bg-surface-warm hover:text-primary sm:h-8 sm:text-xs"
              >
                <CalendarDays data-icon="inline-start" strokeWidth={1.6} />
                <span>
                  Billing Day
                  {billingDueCount > 0 ? ` (${billingDueCount})` : ""}
                </span>
              </Button>
            )}

            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setProductsOpen(true)}
              className="h-11 text-[13px] font-medium text-body-ink hover:border-primary hover:bg-surface-warm hover:text-primary sm:h-8 sm:text-xs"
            >
              <Package data-icon="inline-start" strokeWidth={1.6} />
              <span>Products ({store.products.length})</span>
            </Button>

            <Button
              type="button"
              size="sm"
              variant={summaries.length > 0 ? "default" : "outline"}
              onClick={() => onOpenAddOrder()}
              className="hidden h-10 text-[13px] font-medium sm:inline-flex sm:h-8 sm:text-xs lg:hidden"
            >
              <Plus data-icon="inline-start" strokeWidth={1.6} />
              <span>New Udhari</span>
            </Button>
          </div>
        </div>

        {/* Month cohort pill bar — directly above the mobile hero so 3–4
            customer cards stay above the fold. */}
        <div className="mt-3">
          <UdhariMonthPillBar
            cohorts={cohorts}
            selectedMonthKey={effectiveMonthKey}
            onSelectMonth={(next) => onSelectMonthKey(next)}
          />
        </div>

        {/* Calm Slice-style mobile hero (< sm): month cohort or live aging */}
        <div className="mt-3 sm:hidden">
          <div className="rounded-2xl border border-border bg-card px-4 py-4 text-center shadow-[0_1px_2px_rgba(22,22,20,0.035)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
            {activeMonthCohort ? (
              <>
                <span className="metric-label">
                  {activeMonthCohort.label.toUpperCase()} STILL UNPAID TODAY
                </span>
                <div className="mt-1.5 flex items-center justify-center">
                  {activeMonthCohort.unpaid > 0 ? (
                    <CurrencyAmount
                      value={activeMonthCohort.unpaid}
                      variant="hero"
                      className="text-[34px] leading-none font-semibold tracking-[-0.03em] tabular-nums text-udhari"
                    />
                  ) : (
                    <span className="flex items-baseline gap-1.5 text-income">
                      <CurrencyAmount
                        value={0}
                        variant="hero"
                        className="text-[34px] leading-none font-semibold tracking-[-0.03em] tabular-nums text-income"
                      />
                      <span className="text-[14px] font-medium">
                        · All cleared ✓
                      </span>
                    </span>
                  )}
                </div>
                <div
                  className="mx-auto mt-2.5 h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-muted"
                  role="img"
                  aria-label={`${activeMonthCohort.clearedPercent}% cleared`}
                >
                  <div
                    className="h-full rounded-full bg-income transition-[width] duration-300"
                    style={{ width: `${activeMonthCohort.clearedPercent}%` }}
                  />
                </div>
                <p className="num-tabular mt-2 text-[11px] leading-4 text-muted-foreground">
                  Billed {formatINR(activeMonthCohort.billed)} · Cleared{" "}
                  {formatINR(activeMonthCohort.cleared)} (
                  {activeMonthCohort.clearedPercent}%)
                </p>
                {advancesChip && (
                  <div className="mt-2 flex justify-center">{advancesChip}</div>
                )}
              </>
            ) : (
              <>
                <span className="metric-label">Pending Udhari</span>
                <div className="mt-1.5 flex justify-center">
                  <CurrencyAmount
                    value={totals.totalPending}
                    variant="hero"
                    className={cn(
                      "text-[34px] leading-none font-semibold tracking-[-0.03em] tabular-nums",
                      totals.totalPending > 0
                        ? "text-udhari"
                        : store.udhariOrders.length === 0 &&
                            totals.totalPending === 0
                          ? "text-muted-foreground"
                          : "text-income"
                    )}
                  />
                </div>
                <span className="marathi-cue mt-1 block text-[12px] text-muted-foreground">
                  बाकी उधारी
                </span>
                <p className="num-tabular mt-2 text-[11px] leading-4 text-body-ink">
                  {agingSplitLine}
                </p>
                <p className="num-tabular mt-1 text-[11px] leading-4 text-muted-foreground">
                  {countsLine}
                </p>
                {advancesChip && (
                  <div className="mt-2 flex justify-center">{advancesChip}</div>
                )}
              </>
            )}
          </div>
        </div>

        {/* Compact receivables summary for tablet keeps the customer list + New Udhari reachable. */}
        <div className="mt-3 hidden overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(22,22,20,0.035)] sm:block lg:hidden dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
          <div className="flex items-start justify-between gap-3 px-4 py-3.5">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="metric-label">{tickerModel.heroLabel}</span>
                {tickerModel.statusPill && (
                  <TickerStatusPill pill={tickerModel.statusPill} />
                )}
              </div>
              <div className="mt-1.5">
                <CurrencyAmount
                  value={tickerModel.heroAmount}
                  variant="hero"
                  className={cn(
                    "text-[26px] leading-none font-semibold tracking-[-0.025em]",
                    tickerHeroColor
                  )}
                />
              </div>
              {tickerModel.advancesLabel && (
                <span className="num-tabular mt-1.5 inline-flex items-center rounded-full border border-income/25 bg-income-soft px-2 py-0.5 text-[10px] leading-none font-medium text-income whitespace-nowrap">
                  {tickerModel.advancesLabel}
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 divide-x divide-border/70 text-right sm:shrink-0">
              {renderTickerCells(true)}
            </div>
          </div>
          <div className="num-tabular flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 border-t border-border/70 bg-surface-warm/50 px-4 py-2 text-[11px] text-muted-foreground dark:bg-surface-warm/30">
            <span>
              {activeMonthCohort
                ? `${activeMonthCohort.pendingCustomerCount} pending · ${activeMonthCohort.clearedCustomerCount} cleared`
                : countsLine}
            </span>
            <span>
              {store.udhariOrders.length}{" "}
              {store.udhariOrders.length === 1 ? "order" : "orders"} ·{" "}
              {store.udhariPayments.length}{" "}
              {store.udhariPayments.length === 1 ? "payment" : "payments"}
            </span>
          </div>
        </div>

        {/* Desktop Receivables Ticker — one slim hairline bar at lg+: live
            aging or selected-month cohort, advances chip, and order CTA. */}
        <div className="mt-4 hidden overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(22,22,20,0.035)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] lg:grid lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_auto] lg:divide-x lg:divide-border/70">
          <div className="flex min-w-0 flex-col justify-center gap-1 bg-surface-warm/65 px-4 py-3 dark:bg-surface-warm/40">
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <span className="metric-label shrink-0 whitespace-nowrap">
                {tickerModel.heroLabel}
              </span>
              {tickerModel.statusPill && (
                <TickerStatusPill pill={tickerModel.statusPill} />
              )}
              {tickerModel.advancesLabel && (
                <span className="num-tabular inline-flex items-center rounded-full border border-income/25 bg-income-soft px-2 py-0.5 text-[10px] leading-none font-medium text-income whitespace-nowrap">
                  {tickerModel.advancesLabel}
                </span>
              )}
            </div>
            <CurrencyAmount
              value={tickerModel.heroAmount}
              variant="hero"
              className={cn(
                "text-[26px] leading-none font-semibold tracking-[-0.025em]",
                tickerHeroColor
              )}
            />
            <span className="num-tabular text-[10.5px] leading-tight text-muted-foreground">
              {activeMonthCohort
                ? `${activeMonthCohort.pendingCustomerCount} pending · ${activeMonthCohort.clearedCustomerCount} cleared`
                : countsLine}
            </span>
          </div>

          {renderTickerCells(false)}

          <div className="flex items-center gap-2 px-4 py-3">
            <Button
              type="button"
              size="sm"
              onClick={() => onOpenAddOrder()}
              className="h-8 text-xs font-medium whitespace-nowrap"
            >
              <Plus data-icon="inline-start" strokeWidth={1.6} />
              <span>New Order</span>
            </Button>
          </div>
        </div>
      </section>

      {/* Pinned Quick Monthly Dispatch — 2-tap entry for monthly customers */}
      {pinnedMonthlyCustomers.length > 0 && (
        <div
          aria-label="Quick Monthly Dispatch"
          className={cn(
            "flex flex-nowrap items-center gap-1.5 overflow-x-auto border-y border-border/60 bg-surface-warm/60 py-2 pr-6 pl-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [mask-image:linear-gradient(to_right,black_90%,transparent)] sm:flex-wrap sm:px-6 sm:[mask-image:none]",
            mobileDetailVisible && "max-sm:hidden"
          )}
        >
          <span className="shrink-0 text-[10px] font-semibold tracking-[0.06em] whitespace-nowrap text-muted-foreground uppercase">
            Quick Monthly
            <span className="hidden sm:inline"> Dispatch</span>
          </span>
          {pinnedMonthlyCustomers.map((name) => (
            <button
              key={normalizeCustomerKey(name)}
              type="button"
              onClick={() => onOpenAddOrder(name)}
              className="inline-flex min-h-8 shrink-0 items-center rounded-full border border-primary/30 bg-primary-soft/70 px-2.5 text-[11px] font-medium whitespace-nowrap text-primary transition-[scale,background-color] duration-150 ease-[var(--ease-out)] hover:bg-primary-soft active:scale-[0.97] motion-reduce:transition-none sm:min-h-7"
            >
              {name} · Monthly +
            </button>
          ))}
        </div>
      )}

    </>
  );
}
