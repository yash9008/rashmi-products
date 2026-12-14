import * as React from "react";
import { ArrowDown, ArrowRight, ArrowUp } from "lucide-react";
import { cn } from "cn";
import { CurrencyAmount } from "@/components/CurrencyAmount";
import {
  formatINR,
  formatMonthNameShort,
  getYearMonth,
  shiftYearMonth,
} from "@/lib/format";
import type { MonthlyStatement } from "@/types/ledger";
import {
  hasUdhariActivity,
  scopedTotals,
  UPI_OUT_SEGMENT_CLASS,
  type ChannelScope,
} from "./helpers";

interface StatementKpiStripProps {
  statement: MonthlyStatement;
  scope: ChannelScope;
  carriedClosingCash: number | null;
  onOpenUdhari: () => void;
}

function formatMarginPercent(percent: number | null): string | null {
  if (percent === null) return null;
  return percent < 0
    ? `−${Math.abs(percent).toFixed(1)}%`
    : `${percent.toFixed(1)}%`;
}

/** Month-over-month pill (percent when available, signed amount otherwise). */
function MoMPill({
  deltaAmount,
  deltaPercent,
  invert = false,
}: {
  deltaAmount: number;
  deltaPercent: number | null;
  invert?: boolean;
}) {
  const favorable = invert ? deltaAmount <= 0 : deltaAmount >= 0;
  return (
    <span
      className={cn(
        "num-tabular inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium",
        favorable ? "bg-income-soft text-income" : "bg-expense-soft text-expense"
      )}
    >
      {deltaPercent !== null ? (
        <>
          {deltaPercent >= 0 ? (
            <ArrowUp className="size-3" strokeWidth={1.6} />
          ) : (
            <ArrowDown className="size-3" strokeWidth={1.6} />
          )}
          <span>{Math.abs(deltaPercent).toFixed(1)}%</span>
        </>
      ) : (
        <span>{formatINR(deltaAmount, { signed: true })}</span>
      )}
    </span>
  );
}

export function StatementKpiStrip({
  statement,
  scope,
  carriedClosingCash,
  onOpenUdhari,
}: StatementKpiStripProps) {
  const mom = statement.momComparison;
  const scoped = scopedTotals(statement, scope);
  const scopeNetLabel =
    scope === "cash" ? "Cash Net" : scope === "upi" ? "UPI Net" : "Net Profit";
  // Earned Profit is an All-Business accrual figure only — under a Cash or
  // UPI scope it would silently mix channels, so the hero stays cash-basis.
  // In All Business scope the hero is Earned Profit in EVERY state (figure
  // equals Net Profit when the period has no Udhari activity).
  const isAllScope = scope === "all";
  const periodHasUdhari = hasUdhariActivity(statement);
  const showEarnedHero = isAllScope;
  const isEmptyPeriod = statement.activeDaysCount === 0;
  const carriedFromLabel = formatMonthNameShort(
    shiftYearMonth(getYearMonth(statement.startDate), -1)
  );

  const scopedMarginPercent =
    scoped.inflow > 0 ? (scoped.net / scoped.inflow) * 100 : null;
  const avgPerDay =
    scoped.activeDays > 0 ? scoped.inflow / scoped.activeDays : 0;
  const earnedAvgPerDay =
    scoped.activeDays > 0 ? statement.earnedIncome / scoped.activeDays : 0;
  const outflowSharePercent =
    scoped.inflow > 0 ? (scoped.outflow / scoped.inflow) * 100 : null;

  const summaryLineParts: string[] = [];
  const formattedMargin = formatMarginPercent(scopedMarginPercent);
  if (formattedMargin !== null) {
    summaryLineParts.push(`${formattedMargin} margin`);
  }
  summaryLineParts.push(
    `${scoped.activeDays} ${scoped.activeDays === 1 ? "active day" : "active days"}`
  );
  if (scoped.activeDays > 0) {
    summaryLineParts.push("Avg received inflow", `${formatINR(Math.round(avgPerDay))} / active day`);
  }

  const earnedMargin = formatMarginPercent(
    statement.earnedProfitMarginPercent
  );

  const heroValue = showEarnedHero ? statement.earnedProfit : scoped.net;
  // MoM pills never render against a zero current-period figure or an empty
  // period — a ↓100.0% badge on ₹0 reads as a loss that did not happen.
  const showHeroMoM =
    mom !== null &&
    isAllScope &&
    heroValue !== 0 &&
    scoped.activeDays > 0;
  const showNetMoM =
    mom !== null && statement.netProfit !== 0 && scoped.activeDays > 0;
  const showOutflowMoM =
    mom !== null &&
    statement.totalExpenses !== 0 &&
    scoped.activeDays > 0;
  const showIncomeMoM =
    mom !== null &&
    statement.totalIncome !== 0 &&
    statement.activeDaysCount > 0;
  const expenseSplitTotal = statement.totalExpenses;
  const cashExpensePercent =
    expenseSplitTotal > 0
      ? (statement.cashExpenses / expenseSplitTotal) * 100
      : 0;

  const pendingPill = (
    <>
      {statement.totalOutstandingUdhari > 0 ? (
        <button
          type="button"
          onClick={onOpenUdhari}
          className="num-tabular mt-1.5 inline-flex items-center gap-1 rounded-full bg-udhari-soft px-2 py-0.5 text-[11px] font-medium tracking-tight whitespace-nowrap text-udhari transition-colors hover:bg-udhari-soft/70"
        >
          <span>
            Pending Udhari {formatINR(statement.totalOutstandingUdhari)}
            {isEmptyPeriod && ` · from ${carriedFromLabel}`}
          </span>
          <ArrowRight className="size-3" strokeWidth={1.6} />
        </button>
      ) : (
        <span className="num-tabular mt-1.5 block text-[11px] text-muted-foreground">
          Pending Udhari {formatINR(0)}
        </span>
      )}
    </>
  );

  return (
    <section aria-label="Statement highlights" className="print-exact print-avoid-break">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 print:grid-cols-4">
        {/* Hero — Earned Profit in All Business scope (every state); scoped Net otherwise */}
        <div
          className={cn(
            "metric-card relative col-span-2 overflow-hidden border-t-[3px] px-4 py-3.5 lg:col-span-1 lg:px-5 lg:py-3.5 print:col-span-1",
            // Zero keeps the emerald accent — the hero never loses it.
            heroValue < 0 ? "border-t-expense" : "border-t-income",
            isEmptyPeriod &&
              (heroValue < 0 ? "border-t-expense/35" : "border-t-income/35")
          )}
        >
          <span className={cn("metric-label block max-sm:min-h-8")}>
            {showEarnedHero ? "Earned Profit" : scopeNetLabel}
          </span>
          <div className={cn("mt-1.5 flex flex-wrap gap-2", !isEmptyPeriod && "min-h-[30px] lg:min-h-[36px]")}>
            <CurrencyAmount
              value={heroValue}
              signed
              variant="hero"
              className={cn(
                "text-[26px] leading-none font-semibold tracking-[-0.025em] sm:text-[30px] lg:text-[32px] print:text-xl",
                heroValue > 0
                  ? "text-income"
                  : heroValue < 0
                    ? "text-expense"
                    : "text-muted-foreground"
              )}
            />
            {showHeroMoM && mom && (
              <MoMPill
                deltaAmount={mom.earnedDeltaAmount}
                deltaPercent={mom.earnedDeltaPercent}
              />
            )}
            {showEarnedHero && (periodHasUdhari || isEmptyPeriod) && (
              <span
                className={cn(
                  "inline-flex items-center rounded-full border px-1.5 py-0.5 text-[10px] font-medium",
                  isEmptyPeriod
                    ? "border-border bg-muted text-muted-foreground opacity-60"
                    : "border-udhari/30 bg-udhari-soft text-udhari"
                )}
              >
                Delivery basis
              </span>
            )}
          </div>
          {showEarnedHero ? (
            <>
              <span className={cn("num-tabular mt-1.5 flex flex-col text-[11px] text-muted-foreground", !isEmptyPeriod && "min-h-[32px]")}>
                <span className="flex flex-wrap items-baseline gap-x-1.5">
                  {earnedMargin !== null && (
                    <>
                      <span className="whitespace-nowrap">{earnedMargin} margin</span>
                      <span aria-hidden="true" className="shrink-0"> · </span>
                    </>
                  )}
                  <span className="whitespace-nowrap">
                    {scoped.activeDays} {scoped.activeDays === 1 ? "active day" : "active days"}
                  </span>
                </span>
                {scoped.activeDays > 0 && (
                  <span className="whitespace-nowrap">
                    Avg earned income {formatINR(Math.round(earnedAvgPerDay))} / active day
                  </span>
                )}
              </span>
            </>
          ) : (
            <span className="num-tabular mt-1.5 flex flex-wrap items-baseline gap-x-1.5 text-[11px] text-muted-foreground">
              {summaryLineParts.map((part, index) => (
                <React.Fragment key={part}>
                  {index > 0 && (
                    <span aria-hidden="true" className="shrink-0">
                      {" "}
                      ·{" "}
                    </span>
                  )}
                  <span className="whitespace-nowrap">{part}</span>
                </React.Fragment>
              ))}
            </span>
          )}
        </div>

        {/* Cash Profit (Received) — All Business; scoped inflow otherwise */}
        {scope === "all" ? (
          <div
            className={cn(
              "metric-card relative overflow-hidden border-t-[3px] border-t-income px-4 py-3.5",
              isEmptyPeriod && "border-t-income/35"
            )}
          >
            <span className="metric-label block max-sm:min-h-8">Cash Profit (Received)</span>
            <div className="mt-1.5 flex flex-wrap items-baseline gap-2">
              <CurrencyAmount
                value={statement.netProfit}
                signed
                variant="hero"
                className={cn(
                  "text-[20px] leading-none font-semibold tracking-[-0.015em] sm:text-[22px] print:text-[16px]",
                  statement.netProfit > 0
                    ? "text-income"
                    : statement.netProfit < 0
                      ? "text-expense"
                      : "text-muted-foreground"
                )}
              />
              {/* Hero always carries Earned MoM in All Business scope; the
                  cash-basis Net MoM lives here (suppressed at zero/empty). */}
              {showNetMoM && mom && (
                <MoMPill
                  deltaAmount={mom.netDeltaAmount}
                  deltaPercent={mom.netDeltaPercent}
                />
              )}
            </div>
            <div className={cn("num-tabular mt-1.5 flex flex-col gap-0.5 text-[11px] text-muted-foreground", !isEmptyPeriod && "min-h-[80px] sm:min-h-[36px]")}>
              <span
                className={cn(
                  "inline-flex w-fit max-w-full items-center gap-1.5 self-start whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] sm:text-[11px]",
                  statement.cashNet > 0
                    ? "bg-income-soft"
                    : statement.cashNet < 0
                      ? "bg-expense-soft"
                      : "bg-muted"
                )}
              >
                <span className="size-1.5 shrink-0 rounded-full bg-income" aria-hidden="true" />
                <span className="text-body-ink">Cash net</span>
                <span
                  className={cn(
                    "font-semibold",
                    statement.cashNet > 0
                      ? "text-income"
                      : statement.cashNet < 0
                        ? "text-expense"
                        : "text-muted-foreground"
                  )}
                >
                  {formatINR(statement.cashNet, { signed: true })}
                </span>
              </span>
              <span
                className={cn(
                  "inline-flex w-fit max-w-full items-center gap-1.5 self-start whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] sm:text-[11px]",
                  statement.upiNet > 0
                    ? "bg-income-soft"
                    : statement.upiNet < 0
                      ? "bg-expense-soft"
                      : "bg-muted"
                )}
              >
                <span className="size-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />
                <span className="text-body-ink">UPI net</span>
                <span
                  className={cn(
                    "font-semibold",
                    statement.upiNet > 0
                      ? "text-income"
                      : statement.upiNet < 0
                        ? "text-expense"
                        : "text-muted-foreground"
                  )}
                >
                  {formatINR(statement.upiNet, { signed: true })}
                </span>
              </span>
              {scoped.activeDays > 0 && (
                <span className="flex flex-wrap gap-x-1.5">
                  <span className="whitespace-nowrap text-[10px] sm:hidden">
                    Avg in {formatINR(Math.round(avgPerDay))}/active day
                  </span>
                  <span className="hidden whitespace-nowrap sm:inline">Avg received</span>
                  <span className="hidden whitespace-nowrap sm:inline">
                    {formatINR(Math.round(avgPerDay))} / active day
                  </span>
                </span>
              )}
            </div>
            {showIncomeMoM && mom && (
              <span
                className={cn(
                  "num-tabular mt-1.5 block text-[11px] font-medium",
                  mom.incomeDeltaAmount >= 0
                    ? "text-income"
                    : "text-muted-foreground"
                )}
              >
                {mom.incomeDeltaPercent !== null
                  ? `${mom.incomeDeltaPercent >= 0 ? "+" : ""}${mom.incomeDeltaPercent.toFixed(1)}% vs ${mom.comparisonRangeLabel}`
                  : `${formatINR(mom.incomeDeltaAmount, { signed: true })} vs ${mom.comparisonRangeLabel}`}
              </span>
            )}
          </div>
        ) : (
          <div
            className={cn(
              "metric-card relative overflow-hidden border-t-[3px] border-t-income px-4 py-3.5",
              isEmptyPeriod && "border-t-income/35"
            )}
          >
            <span className="metric-label block max-sm:min-h-8">
              {scope === "cash" ? "Cash Inflow" : "UPI Inflow"}
            </span>
            <div className={cn("mt-1.5", !isEmptyPeriod && "min-h-[30px] lg:min-h-[36px]")}>
              <CurrencyAmount
                value={scoped.inflow}
                variant="hero"
                className="text-[20px] leading-none font-semibold tracking-[-0.015em] text-income sm:text-[22px] print:text-[16px]"
              />
            </div>
            <span className="num-tabular mt-1.5 block text-[11px] text-muted-foreground">
              {`${scoped.activeDays} ${scoped.activeDays === 1 ? "day" : "days"} of inflow`}
            </span>
          </div>
        )}

        {/* Total Outflow (Expenses) — All Business; scoped outflow otherwise */}
        <div
          className={cn(
            "metric-card relative overflow-hidden border-t-[3px] px-4 py-3.5",
            statement.totalExpenses > 0 ||
              (scope !== "all" && scoped.outflow > 0) ||
              isEmptyPeriod
              ? "border-t-expense"
              : "border-t-muted-foreground/40",
            isEmptyPeriod && "border-t-expense/35"
          )}
        >
          <span className="metric-label block max-sm:min-h-8">
            {scope === "all"
              ? "Total Outflow (Expenses)"
              : scope === "cash"
                ? "Cash Outflow"
                : "UPI Outflow"}
          </span>
          <div className={cn("mt-1.5", !isEmptyPeriod && "min-h-[30px] lg:min-h-[36px]")}>
            <CurrencyAmount
              value={scope === "all" ? statement.totalExpenses : scoped.outflow}
              variant="hero"
              className={cn(
                "text-[20px] leading-none font-semibold tracking-[-0.015em] sm:text-[22px] print:text-[16px]",
                (scope === "all"
                  ? statement.totalExpenses
                  : scoped.outflow) > 0
                  ? "text-expense"
                  : "text-muted-foreground"
              )}
            />
          </div>
          {scope === "all" ? (
            <div className={cn("mt-1.5 flex flex-col gap-1", !isEmptyPeriod && "min-h-[80px] sm:min-h-[48px]")}>
              {showOutflowMoM && mom && (
                <span>
                  <MoMPill
                    deltaAmount={mom.expenseDeltaAmount}
                    deltaPercent={mom.expenseDeltaPercent}
                    invert
                  />
                </span>
              )}
              <div
                className="flex h-1.5 w-full gap-[2px] overflow-hidden rounded-full bg-muted"
                role="img"
                aria-label={
                  expenseSplitTotal > 0
                    ? `Expenses split: Cash ${formatINR(statement.cashExpenses)}, UPI ${formatINR(statement.upiExpenses)}`
                    : "No expenses in this period"
                }
              >
                {expenseSplitTotal > 0 && (
                  <>
                    <div
                      className="h-full bg-expense"
                      style={{ width: `${Math.min(100, cashExpensePercent)}%` }}
                    />
                    <div
                      className={cn("h-full", UPI_OUT_SEGMENT_CLASS)}
                      style={{
                        width: `${Math.max(0, 100 - Math.min(100, cashExpensePercent))}%`,
                      }}
                    />
                  </>
                )}
              </div>
              <span className="num-tabular mt-1.5 flex flex-col gap-0.5 text-[11px] text-muted-foreground sm:block">
                <span className="inline-flex items-center gap-1 whitespace-nowrap">
                  <span className="size-1.5 shrink-0 rounded-full bg-expense" aria-hidden="true" />
                  Cash {formatINR(statement.cashExpenses)}
                  <span aria-hidden="true" className="hidden sm:inline"> ·</span>
                </span>{" "}
                <span className="inline-flex items-center gap-1 whitespace-nowrap">
                  <span
                    className={cn("size-1.5 shrink-0 rounded-full", UPI_OUT_SEGMENT_CLASS)}
                    aria-hidden="true"
                  />
                  UPI {formatINR(statement.upiExpenses)}
                </span>
              </span>
            </div>
          ) : (
            <span className="num-tabular mt-1.5 block text-[11px] text-muted-foreground">
              {outflowSharePercent !== null
                ? `${outflowSharePercent.toFixed(1)}% of inflow`
                : "No inflow"}
            </span>
          )}
        </div>

        {/* Treasury Snapshot */}
        {scope === "upi" ? (
          <div
            className={cn(
              "metric-card relative col-span-2 overflow-hidden border-t-[3px] border-t-primary px-4 py-3.5 lg:col-span-1 print:col-span-1",
              isEmptyPeriod && "border-t-primary/60"
            )}
          >
            <span className="metric-label block max-sm:min-h-8">Bank / UPI Net</span>
            <div className={cn("mt-1.5", !isEmptyPeriod && "min-h-[30px] lg:min-h-[36px]")}>
              <CurrencyAmount
                value={statement.upiNet}
                signed
                variant="hero"
                className={cn(
                  "text-[22px] leading-none font-semibold tracking-[-0.015em] print:text-[18px]",
                  statement.upiNet > 0
                    ? "text-income"
                    : statement.upiNet < 0
                      ? "text-expense"
                      : "text-muted-foreground"
                )}
              />
            </div>
            <span className="num-tabular mt-1.5 block text-[11px] text-muted-foreground">
              Cash in hand {formatINR(statement.closingCash)}
            </span>
            {pendingPill}
          </div>
        ) : (
          <div
            className={cn(
              "metric-card relative col-span-2 overflow-hidden border-t-[3px] border-t-primary px-4 py-3.5 lg:col-span-1 print:col-span-1",
              isEmptyPeriod && "border-t-primary/60"
            )}
          >
            <span className="flex flex-wrap items-baseline justify-between gap-x-2">
              <span className="metric-label block max-sm:min-h-8">Treasury Snapshot</span>
              <span className="text-[11px] font-medium text-muted-foreground">
                Closing Cash
              </span>
            </span>
            <div className={cn("mt-1.5", !isEmptyPeriod && "min-h-[30px] lg:min-h-[36px]")}>
              <CurrencyAmount
                value={
                  isEmptyPeriod && carriedClosingCash !== null
                    ? carriedClosingCash
                    : statement.closingCash
                }
                variant="hero"
                className={cn(
                  "text-[22px] leading-none font-semibold tracking-[-0.015em] print:text-[18px]",
                  statement.hasCashShortfall
                    ? "text-expense"
                    : "text-foreground"
                )}
              />
            </div>
            <span
              className={cn(
                "num-tabular mt-1.5 block text-[11px] whitespace-nowrap text-muted-foreground",
                scope === "cash" && "print:hidden"
              )}
            >
              {isEmptyPeriod && carriedClosingCash !== null
                ? `Carried from ${carriedFromLabel} · Opening ${formatINR(carriedClosingCash)}`
                : `Opening ${formatINR(statement.openingCash)} → Closing ${formatINR(statement.closingCash)}`}
            </span>
            {pendingPill}
          </div>
        )}
      </div>
    </section>
  );
}
