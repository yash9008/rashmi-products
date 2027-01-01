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
  buildAccrualAdjustmentLines,
  buildCashBoxWalkParts,
  buildEarnedSplitParts,
  formatStatementPeriodCue,
  hasUdhariActivity,
  scopedTotals,
  type ChannelScope,
  type EarnedIncomeSplit,
} from "./helpers";

interface StatementKpiStripProps {
  statement: MonthlyStatement;
  scope: ChannelScope;
  carriedClosingCash: number | null;
  onOpenUdhari: () => void;
  earnedSplit: EarnedIncomeSplit;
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
        "num-tabular inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium",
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

type RowTone = "income" | "expense" | "neutral";

function toneForSigned(value: number): RowTone {
  if (value > 0) return "income";
  if (value < 0) return "expense";
  return "neutral";
}

/**
 * One plain-language ledger equation row: readable label + Marathi cue on
 * the left, crisp right-aligned figure on the right, optional quiet subline.
 */
function AccountRow({
  label,
  cue,
  value,
  signed = false,
  forceMinus = false,
  tone,
  subline,
  pill,
  hero = false,
}: {
  label: string;
  cue: string;
  value: number;
  signed?: boolean;
  forceMinus?: boolean;
  tone: RowTone;
  subline?: string;
  pill?: React.ReactNode;
  hero?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-3">
        <span className="flex flex-wrap items-baseline gap-x-1.5 text-[14px] leading-5 font-medium text-foreground">
          <span>{label}</span>
          <span className="marathi-cue text-[13px] font-normal text-muted-foreground">
            {cue}
          </span>
        </span>
        <span className="inline-flex shrink-0 items-center justify-end gap-2">
          {pill}
          <CurrencyAmount
            value={value}
            signed={signed}
            forceMinus={forceMinus}
            variant={hero ? "hero" : "default"}
            className={cn(
              hero
                ? "text-[28px] leading-none font-semibold tracking-[-0.025em] sm:text-[32px] print:text-[22px]"
                : "text-[17px] leading-none font-semibold tracking-[-0.01em] sm:text-[18px] print:text-[14px]",
              tone === "income"
                ? "text-income"
                : tone === "expense"
                  ? "text-expense"
                  : "text-muted-foreground"
            )}
          />
        </span>
      </div>
      {subline && (
        <span className="num-tabular text-xs leading-5 text-muted-foreground">
          {subline}
        </span>
      )}
    </div>
  );
}

export function StatementKpiStrip({
  statement,
  scope,
  carriedClosingCash,
  onOpenUdhari,
  earnedSplit,
}: StatementKpiStripProps) {
  const mom = statement.momComparison;
  const scoped = scopedTotals(statement, scope);
  const isAllScope = scope === "all";
  const isEmptyPeriod = statement.activeDaysCount === 0;

  const carriedFromLabel = formatMonthNameShort(
    shiftYearMonth(getYearMonth(statement.startDate), -1)
  );

  const earnedProfit = statement.earnedProfit;
  const hasAccrualAdjustment =
    isAllScope &&
    (statement.accrualExpensesIncluded > 0 ||
      statement.accrualExpensesExcluded > 0);
  const pnlExpenses = isAllScope
    ? statement.earnedExpenses
    : statement.totalExpenses;
  const accrualAdjustmentLines = hasAccrualAdjustment
    ? buildAccrualAdjustmentLines(statement)
    : [];
  // MoM pills never render against a zero current-period figure or an empty
  // period — a ↓100.0% badge on ₹0 reads as a loss that did not happen.
  const showProfitMoM =
    mom !== null && isAllScope && earnedProfit !== 0 && scoped.activeDays > 0;
  const showExpenseMoM =
    mom !== null &&
    isAllScope &&
    pnlExpenses !== 0 &&
    scoped.activeDays > 0;

  const splitParts = buildEarnedSplitParts(earnedSplit);
  const salesSubline =
    statement.earnedIncome > 0 && splitParts.length > 0
      ? splitParts
          .map((part) => `${part.label} ${formatINR(part.amount)}`)
          .join(" · ")
      : undefined;

  const expenseChannelParts: string[] = [];
  if (statement.cashExpenses > 0) {
    expenseChannelParts.push(`Cash ${formatINR(statement.cashExpenses)}`);
  }
  if (statement.upiExpenses > 0) {
    expenseChannelParts.push(`UPI ${formatINR(statement.upiExpenses)}`);
  }
  const expenseSubline =
    !hasAccrualAdjustment &&
    statement.totalExpenses > 0 &&
    expenseChannelParts.length > 0
      ? expenseChannelParts.join(" · ")
      : undefined;

  const showReceivedProfit =
    hasUdhariActivity(statement) ||
    statement.netProfit !== statement.earnedProfit ||
    statement.earnedExpenses !== statement.totalExpenses;

  const averageBasis = isAllScope
    ? statement.earnedIncome
    : scope === "cash"
      ? statement.cashIncome
      : statement.upiIncome;
  const avgPerActiveDay =
    scoped.activeDays > 0 ? averageBasis / scoped.activeDays : 0;

  const boxClosingCash =
    isEmptyPeriod && carriedClosingCash !== null
      ? carriedClosingCash
      : statement.closingCash;
  const isBoxShortfall = statement.hasCashShortfall || boxClosingCash < 0;
  const walkParts = buildCashBoxWalkParts(statement);
  const showCarriedBox = isEmptyPeriod && carriedClosingCash !== null;

  return (
    <section
      aria-label="Statement highlights"
      className="print-exact print-avoid-break"
    >
      <div className="grid grid-cols-1 divide-y divide-border/70 overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(22,22,20,0.035)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] lg:grid-cols-[1.45fr_1fr] lg:divide-x lg:divide-y-0 print:grid-cols-[1.4fr_1fr] print:divide-x print:divide-y-0 print:divide-border print:border-border print:shadow-none print-reset print-exact">
        {/* Column 1 — plain ledger equation (Monthly Account) */}
        <div className="relative overflow-hidden p-5 sm:p-6 print:px-5 print:py-4">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <div className="flex items-baseline gap-2">
              <h2 className="text-[14px] font-semibold tracking-tight text-foreground sm:text-[15px]">
                Monthly Account
              </h2>
              <span className="marathi-cue text-[13px] text-muted-foreground">
                हिशोब
              </span>
            </div>
            <span className="num-tabular text-[13px] font-medium text-muted-foreground">
              {formatStatementPeriodCue(statement)}
            </span>
          </div>

          {isAllScope ? (
            <>
              <div className="mt-4 flex flex-col gap-4">
                <AccountRow
                  label="Total Sales"
                  cue="एकूण जमा"
                  value={statement.earnedIncome}
                  tone={statement.earnedIncome > 0 ? "income" : "neutral"}
                  subline={salesSubline}
                />

                <AccountRow
                  label="Expenses"
                  cue="खर्च"
                  value={pnlExpenses}
                  forceMinus={pnlExpenses > 0}
                  tone={pnlExpenses > 0 ? "expense" : "neutral"}
                  subline={expenseSubline}
                  pill={
                    showExpenseMoM && mom ? (
                      <MoMPill
                        deltaAmount={mom.expenseDeltaAmount}
                        deltaPercent={mom.expenseDeltaPercent}
                        invert
                      />
                    ) : undefined
                  }
                />
                {hasAccrualAdjustment &&
                  accrualAdjustmentLines.length > 0 && (
                    <div
                      aria-label="Expense month adjustments"
                      className="rounded-lg border border-udhari/30 bg-udhari-soft/50 px-3 py-2 text-[11px] leading-4 text-udhari"
                    >
                      {accrualAdjustmentLines.map((line, index) => (
                        <p key={`${line}-${index}`} className="num-tabular">
                          {line}
                        </p>
                      ))}
                    </div>
                  )}
              </div>

              <div className="mt-4 border-t border-border/70 pt-4">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
                  <span className="flex flex-wrap items-baseline gap-x-2 text-[14px] leading-5 font-semibold text-foreground">
                    <span>Monthly Profit</span>
                    <span className="marathi-cue text-[13px] font-normal text-muted-foreground">
                      एकूण नफा
                    </span>
                  </span>
                  {showProfitMoM && mom && (
                    <MoMPill
                      deltaAmount={mom.earnedDeltaAmount}
                      deltaPercent={mom.earnedDeltaPercent}
                    />
                  )}
                </div>
                <div className="mt-2">
                  <CurrencyAmount
                    value={earnedProfit}
                    signed
                    variant="hero"
                    className={cn(
                      "text-[32px] leading-none font-semibold tracking-[-0.025em] sm:text-[34px] print:text-[22px]",
                      earnedProfit > 0
                        ? "text-income"
                        : earnedProfit < 0
                          ? "text-expense"
                          : "text-muted-foreground"
                    )}
                  />
                </div>

                {showReceivedProfit && (
                  <div className="mt-3.5 flex items-center justify-between gap-3 rounded-lg bg-surface-warm px-3.5 py-2.5">
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span className="flex flex-wrap items-baseline gap-x-1.5 text-[13px] font-medium text-foreground">
                        <span>Received Profit</span>
                        <span className="marathi-cue text-xs font-normal text-muted-foreground">
                          रोख + UPI नफा
                        </span>
                      </span>
                      <span className="text-xs leading-4 text-muted-foreground">
                        Received after expenses
                      </span>
                    </div>
                    <CurrencyAmount
                      value={statement.netProfit}
                      signed
                      className={cn(
                        "shrink-0 text-[17px] font-semibold",
                        statement.netProfit > 0
                          ? "text-income"
                          : statement.netProfit < 0
                            ? "text-expense"
                            : "text-muted-foreground"
                      )}
                    />
                  </div>
                )}
              </div>
            </>
          ) : scope === "cash" ? (
            <>
              <div className="mt-4 flex flex-col gap-4">
                <AccountRow
                  label="Cash In"
                  cue="रोख जमा"
                  value={statement.cashIncome}
                  tone={statement.cashIncome > 0 ? "income" : "neutral"}
                />
                <AccountRow
                  label="Cash Expenses"
                  cue="रोख खर्च"
                  value={statement.cashExpenses}
                  forceMinus={statement.cashExpenses > 0}
                  tone={statement.cashExpenses > 0 ? "expense" : "neutral"}
                />
                {statement.totalUpiChangeReimbursed > 0 && (
                  <AccountRow
                    label="Change via GPay"
                    cue="UPI बदल"
                    value={statement.totalUpiChangeReimbursed}
                    tone="income"
                  />
                )}
              </div>
              <div className="mt-4 border-t border-border/70 pt-4">
                <AccountRow
                  label="Cash Net"
                  cue="रोख निव्वळ"
                  value={statement.cashNet}
                  signed
                  tone={toneForSigned(statement.cashNet)}
                  hero
                />
              </div>
            </>
          ) : (
            <>
              <div className="mt-4 flex flex-col gap-4">
                <AccountRow
                  label="UPI In"
                  cue="UPI जमा"
                  value={statement.upiIncome}
                  tone={statement.upiIncome > 0 ? "income" : "neutral"}
                />
                <AccountRow
                  label="UPI Expenses"
                  cue="UPI खर्च"
                  value={statement.upiExpenses}
                  forceMinus={statement.upiExpenses > 0}
                  tone={statement.upiExpenses > 0 ? "expense" : "neutral"}
                />
                {statement.totalUpiChangeReimbursed > 0 && (
                  <AccountRow
                    label="Change via GPay"
                    cue="UPI बदल"
                    value={statement.totalUpiChangeReimbursed}
                    forceMinus
                    tone="expense"
                  />
                )}
              </div>
              <div className="mt-4 border-t border-border/70 pt-4">
                <AccountRow
                  label="UPI Net"
                  cue="UPI निव्वळ"
                  value={statement.upiNet}
                  signed
                  tone={toneForSigned(statement.upiNet)}
                  hero
                />
              </div>
            </>
          )}

          {scoped.activeDays > 0 && (
            <p className="num-tabular mt-4 border-t border-border/70 pt-3 text-xs leading-5 text-muted-foreground">
              {scoped.activeDays} active{" "}
              {scoped.activeDays === 1 ? "day" : "days"} · Avg{" "}
              {formatINR(Math.round(avgPerActiveDay))}/day
            </p>
          )}
        </div>

        {/* Column 2 — Cash in Box + Pending Udhari */}
        <div className="relative flex flex-col overflow-hidden bg-surface-warm/65 dark:bg-surface-warm/40 print:bg-surface-warm/65">
          <div className="p-5 sm:p-6 print:px-5 print:py-4">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="text-[14px] font-semibold tracking-tight text-foreground sm:text-[15px]">
                Cash in Box
              </span>
              <span className="marathi-cue text-[13px] text-muted-foreground">
                रोख शिल्लक
              </span>
            </div>
            <div className="mt-2">
              <CurrencyAmount
                value={boxClosingCash}
                variant="hero"
                className={cn(
                  "text-[32px] leading-none font-semibold tracking-[-0.025em] sm:text-[34px] print:text-[22px]",
                  isBoxShortfall ? "text-expense" : "text-foreground"
                )}
              />
            </div>

            {showCarriedBox ? (
              <p className="num-tabular mt-2 text-xs leading-5 text-muted-foreground">
                Carried from {carriedFromLabel}
              </p>
            ) : (
              <div className="num-tabular mt-2 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-xs leading-5 text-muted-foreground">
                {walkParts.map((part) => (
                  <span
                    key={part.key}
                    className="inline-flex items-baseline gap-1 whitespace-nowrap"
                  >
                    {part.operator && (
                      <span aria-hidden="true" className="font-medium">
                        {part.operator}
                      </span>
                    )}
                    <span>{part.label}</span>
                    <CurrencyAmount
                      value={part.amount}
                      className="font-medium text-body-ink"
                    />
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="mt-auto border-t border-border/70 print:border-border">
            {statement.totalOutstandingUdhari > 0 ? (
              <button
                type="button"
                onClick={onOpenUdhari}
                className="group flex min-h-[52px] w-full items-center justify-between gap-3 px-5 py-3 text-left transition-colors hover:bg-surface-warm focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring sm:px-6 print:px-5 print:py-2"
              >
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="flex flex-wrap items-baseline gap-x-1.5 text-[14px] font-medium text-foreground">
                    <span>Pending Udhari</span>
                    <span className="marathi-cue text-[13px] font-normal text-muted-foreground">
                      बाकी उधारी
                    </span>
                  </span>
                  <span className="no-print inline-flex items-center gap-1 text-xs font-medium text-primary">
                    <span>View customers</span>
                    <ArrowRight
                      className="size-3.5 shrink-0"
                      strokeWidth={1.6}
                      aria-hidden="true"
                    />
                  </span>
                </span>
                <span className="num-tabular shrink-0 text-lg font-semibold text-udhari">
                  {formatINR(statement.totalOutstandingUdhari)}
                </span>
              </button>
            ) : (
              <div className="flex min-h-[52px] w-full items-center justify-between gap-3 px-5 py-3 sm:px-6 print:px-5 print:py-2">
                <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 text-[14px] font-medium text-foreground">
                  <span>Pending Udhari</span>
                  <span className="marathi-cue text-[13px] font-normal text-muted-foreground">
                    बाकी उधारी
                  </span>
                </span>
                <span className="num-tabular shrink-0 text-[13px] font-medium text-income">
                  All settled · ₹0
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
