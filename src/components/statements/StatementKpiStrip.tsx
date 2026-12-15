import * as React from "react";
import { ArrowDown, ArrowRight, ArrowUp } from "lucide-react";
import { cn } from "cn";
import { CurrencyAmount } from "@/components/CurrencyAmount";
import {
  formatINR,
  formatMonthNameShort,
  formatShortDate,
  getYearMonth,
  shiftYearMonth,
} from "@/lib/format";
import type { MonthlyStatement } from "@/types/ledger";
import {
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

/** Concise summary line: margin · active days · avg per active day. */
function SummaryLine({ parts }: { parts: string[] }) {
  if (parts.length === 0) return null;
  return (
    <span className="num-tabular flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-[11px] leading-4 text-muted-foreground">
      {parts.map((part, index) => (
        <React.Fragment key={part}>
          {index > 0 && (
            <span aria-hidden="true" className="shrink-0">
              ·
            </span>
          )}
          <span className="whitespace-nowrap">{part}</span>
        </React.Fragment>
      ))}
    </span>
  );
}

/** Inflow vs outflow share bar — the period's flow shape in one glance. */
function FlowShareBar({
  inflow,
  outflow,
}: {
  inflow: number;
  outflow: number;
}) {
  const total = inflow + outflow;
  if (total <= 0) return null;
  const incomeShare = Math.min(
    100,
    Math.max(0, Math.round((inflow / total) * 100))
  );
  const expenseShare = 100 - incomeShare;
  return (
    <div className="mt-2.5">
      <div
        className="flex h-1.5 w-full gap-0.5 overflow-hidden rounded-full bg-muted"
        role="img"
        aria-label={`Flow split: Inflow ${formatINR(inflow)} (${incomeShare}%), Outflow ${formatINR(outflow)} (${expenseShare}%)`}
      >
        {incomeShare > 0 && (
          <div
            className="h-full rounded-full bg-income"
            style={{ width: `${incomeShare}%` }}
          />
        )}
        {expenseShare > 0 && (
          <div
            className="h-full rounded-full bg-expense"
            style={{ width: `${expenseShare}%` }}
          />
        )}
      </div>
      <div className="num-tabular mt-1 flex items-baseline justify-between gap-2 text-[11px] leading-4 text-muted-foreground">
        <span>Inflow {incomeShare}%</span>
        <span>Outflow {expenseShare}%</span>
      </div>
    </div>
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

  const earnedMargin = formatMarginPercent(
    statement.earnedProfitMarginPercent
  );
  const formattedMargin = formatMarginPercent(scopedMarginPercent);
  const activeDaysLabel = `${scoped.activeDays} ${
    scoped.activeDays === 1 ? "active day" : "active days"
  }`;

  const heroSummaryParts: string[] = [];
  if (showEarnedHero) {
    if (earnedMargin !== null) heroSummaryParts.push(`${earnedMargin} margin`);
    heroSummaryParts.push(activeDaysLabel);
    if (scoped.activeDays > 0) {
      heroSummaryParts.push(
        `Avg earned ${formatINR(Math.round(earnedAvgPerDay))}/day`
      );
    }
  } else {
    if (formattedMargin !== null) heroSummaryParts.push(`${formattedMargin} margin`);
    heroSummaryParts.push(activeDaysLabel);
    if (scoped.activeDays > 0) {
      heroSummaryParts.push(`Avg ${formatINR(Math.round(avgPerDay))}/day`);
    }
  }

  const heroValue = showEarnedHero ? statement.earnedProfit : scoped.net;
  // MoM pills never render against a zero current-period figure or an empty
  // period — a ↓100.0% badge on ₹0 reads as a loss that did not happen.
  const showHeroMoM =
    mom !== null &&
    isAllScope &&
    heroValue !== 0 &&
    scoped.activeDays > 0;
  const showOutflowMoM =
    mom !== null &&
    statement.totalExpenses !== 0 &&
    scoped.activeDays > 0;
  const expenseSplitTotal = statement.totalExpenses;
  const cashExpensePercent =
    expenseSplitTotal > 0
      ? (statement.cashExpenses / expenseSplitTotal) * 100
      : 0;
  const showAsOf =
    statement.status === "mtd" || statement.status === "custom";

  const pendingLink = (
    <>
      {statement.totalOutstandingUdhari > 0 ? (
        <button
          type="button"
          onClick={onOpenUdhari}
          className="num-tabular mt-auto inline-flex min-h-6 items-center gap-1 pt-1.5 text-[11px] font-medium tracking-tight text-udhari transition-colors hover:underline hover:underline-offset-2"
        >
          <span>
            Pending Udhari {formatINR(statement.totalOutstandingUdhari)}
            {isEmptyPeriod && ` · from ${carriedFromLabel}`}
          </span>
          <ArrowRight className="size-3 shrink-0" strokeWidth={1.6} />
        </button>
      ) : (
        <span className="num-tabular mt-auto block pt-1.5 text-[11px] text-muted-foreground">
          Pending Udhari {formatINR(0)}
        </span>
      )}
    </>
  );

  return (
    <section aria-label="Statement highlights" className="print-exact print-avoid-break">
      <div
        className={cn(
          "grid grid-cols-2 gap-3",
          isAllScope
            ? "lg:grid-cols-[1.55fr_1fr_1fr] print:grid-cols-3"
            : "lg:grid-cols-4 print:grid-cols-4"
        )}
      >
        {/* Hero — Earned Profit in All Business scope (every state); scoped Net otherwise */}
        <div
          className={cn(
            "metric-card relative col-span-2 overflow-hidden border-t-[3px] px-4 py-3.5 lg:col-span-1 print:col-span-1",
            // Zero keeps the emerald accent — the hero never loses it.
            heroValue < 0 ? "border-t-expense" : "border-t-income",
            isEmptyPeriod &&
              (heroValue < 0 ? "border-t-expense/35" : "border-t-income/35")
          )}
        >
          <div className="flex items-baseline justify-between gap-2">
            <span className="metric-label block">
              {showEarnedHero ? "Earned Profit" : scopeNetLabel}
            </span>
            {showAsOf && (
              <span className="num-tabular text-[11px] leading-4 text-muted-foreground">
                As of {formatShortDate(statement.asOfDate)}
              </span>
            )}
          </div>

          <div className="mt-1.5 flex flex-wrap items-center gap-2">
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
          </div>

          {showEarnedHero && (
            <div className="mt-2.5 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 border-t border-border pt-2">
              <span className="text-xs font-medium text-body-ink">
                Cash Profit (Received)
              </span>
              <CurrencyAmount
                value={statement.netProfit}
                signed
                className={cn(
                  "text-[14px] font-semibold",
                  statement.netProfit > 0
                    ? "text-income"
                    : statement.netProfit < 0
                      ? "text-expense"
                      : "text-muted-foreground"
                )}
              />
            </div>
          )}

          <div className="mt-1.5">
            <SummaryLine parts={heroSummaryParts} />
          </div>

          <FlowShareBar inflow={scoped.inflow} outflow={scoped.outflow} />
        </div>

        {/* Cash Profit card is folded into the hero's secondary line in All
            Business scope. Scoped views keep their scoped inflow card. */}
        {!isAllScope && (
          <div
            className={cn(
              "metric-card relative overflow-hidden border-t-[3px] border-t-income px-4 py-3.5",
              isEmptyPeriod && "border-t-income/35"
            )}
          >
            <span className="metric-label block max-sm:min-h-8">
              {scope === "cash" ? "Cash Inflow" : "UPI Inflow"}
            </span>
            <div className="mt-1.5">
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
            "metric-card relative flex flex-col overflow-hidden border-t-[3px] px-4 py-3.5",
            isAllScope && "col-span-2 lg:col-span-1 print:col-span-1",
            statement.totalExpenses > 0 ||
              (scope !== "all" && scoped.outflow > 0) ||
              isEmptyPeriod
              ? "border-t-expense"
              : "border-t-muted-foreground/40",
            isEmptyPeriod && "border-t-expense/35"
          )}
        >
          <span
            className={cn(
              "metric-label block",
              !isAllScope && "max-sm:min-h-8"
            )}
          >
            {scope === "all"
              ? "Total Outflow"
              : scope === "cash"
                ? "Cash Outflow"
                : "UPI Outflow"}
          </span>
          <div className="mt-1.5">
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
            <div className="mt-auto flex flex-col gap-1.5 pt-1.5">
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
              <span className="num-tabular flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] leading-4 text-muted-foreground">
                <span className="inline-flex items-center gap-1 whitespace-nowrap">
                  <span
                    className="size-1.5 shrink-0 rounded-full bg-expense"
                    aria-hidden="true"
                  />
                  Cash {formatINR(statement.cashExpenses)}
                </span>
                <span aria-hidden="true">·</span>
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
            <span className="num-tabular mt-auto block pt-1.5 text-[11px] text-muted-foreground">
              {outflowSharePercent !== null
                ? `${outflowSharePercent.toFixed(1)}% of inflow`
                : "No inflow"}
            </span>
          )}
        </div>

        {/* Treasury Snapshot — closing cash; the reconciliation card carries
            the full opening→closing walk, so the KPI stays to one figure. */}
        {scope === "upi" ? (
          <div
            className={cn(
              "metric-card relative col-span-2 flex flex-col overflow-hidden border-t-[3px] border-t-primary px-4 py-3.5 lg:col-span-1 print:col-span-1",
              isEmptyPeriod && "border-t-primary/60"
            )}
          >
            <span className="metric-label block">Bank / UPI Net</span>
            <div className="mt-1.5">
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
            {pendingLink}
          </div>
        ) : (
          <div
            className={cn(
              "metric-card relative col-span-2 flex flex-col overflow-hidden border-t-[3px] border-t-primary px-4 py-3.5 lg:col-span-1 print:col-span-1",
              isEmptyPeriod && "border-t-primary/60"
            )}
          >
            <span className="metric-label block">Closing Cash</span>
            <div className="mt-1.5">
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
            {isEmptyPeriod && carriedClosingCash !== null && (
              <span className="num-tabular mt-1 block text-[11px] leading-4 text-muted-foreground">
                Carried from {carriedFromLabel}
              </span>
            )}
            {pendingLink}
          </div>
        )}
      </div>
    </section>
  );
}
