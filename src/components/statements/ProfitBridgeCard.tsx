import type { ReactNode } from "react";
import { ArrowRight, Wallet } from "lucide-react";
import { cn } from "cn";
import { CurrencyAmount } from "@/components/CurrencyAmount";
import { formatINR } from "@/lib/format";
import type { MonthlyStatement } from "@/types/ledger";
import {
  buildAccrualAdjustmentLines,
  buildProfitBridge,
  buildDonutShares,
  scopedTotals,
  type ChannelScope,
  type EarnedIncomeSplit,
} from "./helpers";

interface ProfitBridgeCardProps {
  statement: MonthlyStatement;
  scope: ChannelScope;
  onScopeChange: (scope: ChannelScope) => void;
  onOpenUdhari: () => void;
  earnedSplit: EarnedIncomeSplit;
  periodLabel: string;
}

/**
 * Aligned operator prefix inside each waterfall step block (• start, +, −,
 * = result) — the equation reads down the right-hand column itself, never
 * in the gutter between columns.
 */
function OperatorChip({ children }: { children: ReactNode }) {
  return (
    <span
      aria-hidden="true"
      className="flex size-6 shrink-0 items-center justify-center rounded-full border border-border bg-card text-[13px] leading-none font-semibold text-muted-foreground"
    >
      {children}
    </span>
  );
}

export function ProfitBridgeCard({
  statement,
  scope,
  onOpenUdhari,
  earnedSplit,
  periodLabel,
}: ProfitBridgeCardProps) {
  const bridge = buildProfitBridge(statement);
  const isEmptyPeriod = statement.activeDaysCount === 0;

  // Scope coherence: under Cash/UPI scope the waterfall and footer must read
  // as that channel's scoped equation — Earned Profit is All-Business only.
  // The all-business source bars stay, badged as the All Business earned view.
  const isScoped = scope !== "all";
  const scoped = scopedTotals(statement, scope);
  const channelLabel = scope === "cash" ? "Cash" : "UPI";
  const scopedInflowLabel = scope === "cash" ? "Cash Inflow" : "UPI Inflow";
  const scopedOutflowLabel = scope === "cash" ? "Cash Outflow" : "UPI Outflow";
  const scopedNetLabel = scope === "cash" ? "Cash Net" : "UPI Net";

  const hasAccrualAdjustment =
    statement.accrualExpensesIncluded > 0 ||
    statement.accrualExpensesExcluded > 0;
  const pnlExpenses = statement.earnedExpenses;
  const accrualAdjustmentLines = hasAccrualAdjustment
    ? buildAccrualAdjustmentLines(statement)
    : [];
  const sharedScale = Math.max(earnedSplit.total, pnlExpenses, 0);
  const widthOf = (value: number) =>
    sharedScale > 0 ? (Math.max(0, value) / sharedScale) * 100 : 0;


  const linkedReceived =
    statement.cashIncome -
    earnedSplit.cash +
    (statement.upiIncome - earnedSplit.upi);

  const waterfallSteps: Array<{
    key: string;
    label: string;
    value: number;
    connector?: string;
    onClick?: () => void;
    tone: "income" | "expense" | "udhari" | "neutral";
  }> = isScoped
    ? [
        {
          key: "scoped-inflow",
          label: scopedInflowLabel,
          value: scoped.inflow,
          tone: scoped.inflow > 0 ? "income" : "neutral",
        },
        {
          key: "scoped-outflow",
          label: scopedOutflowLabel,
          value: scoped.outflow,
          connector: "−",
          tone: "expense",
        },
        ...(scoped.upiChangeReimbursed > 0
          ? [
              {
                key: "scoped-upi-change",
                label: "Change via GPay",
                value: scoped.upiChangeReimbursed,
                connector: scope === "cash" ? "+" : "−",
                tone: scope === "cash" ? ("income" as const) : ("expense" as const),
              },
            ]
          : []),
      ]
    : [
        {
          key: "cash",
          label: "Cash Profit (Received)",
          value: bridge.cashProfit,
          tone:
            bridge.cashProfit > 0
              ? "income"
              : bridge.cashProfit < 0
                ? "expense"
                : "neutral",
        },
      ];
  if (!isScoped) {
    waterfallSteps.push({
      key: "billed",
      label: "Udhari Billed",
      value: bridge.billed,
      connector: "+",
      onClick: onOpenUdhari,
      tone: "udhari",
    });
  }
  if (!isScoped) {
    waterfallSteps.push({
      key: "paid",
      label: "Udhari Paid (linked collections)",
      value: bridge.paidLinked,
      connector: "−",
      tone: "udhari",
    });
  }
  if (!isScoped && statement.accrualExpensesExcluded > 0) {
    waterfallSteps.push({
      key: "accrual-excluded",
      label: "Other-month expenses paid here",
      value: statement.accrualExpensesExcluded,
      connector: "+",
      tone: "neutral",
    });
  }
  if (!isScoped && statement.accrualExpensesIncluded > 0) {
    waterfallSteps.push({
      key: "accrual-included",
      label: "This month's expenses paid elsewhere",
      value: statement.accrualExpensesIncluded,
      connector: "−",
      tone: "expense",
    });
  }

  const donutShares = buildDonutShares(earnedSplit);
  const earnedSegments = [
    {
      key: "cash",
      label: "Cash",
      value: earnedSplit.cash,
      barClass: "bg-income",
      percent: donutShares.cashPercent,
    },
    {
      key: "udhari",
      label: "Udhari",
      value: earnedSplit.udhari,
      barClass: "bg-udhari",
      percent: donutShares.udhariPercent,
    },
    {
      key: "upi",
      label: "UPI",
      value: earnedSplit.upi,
      barClass: "bg-primary",
      percent: donutShares.upiPercent,
    },
  ];

  const toneClass = (tone: string) =>
    tone === "income"
      ? "text-income"
      : tone === "expense"
        ? "text-expense"
        : tone === "udhari"
          ? "text-udhari"
          : "text-foreground";

  return (
    <section
      aria-label="Profit bridge"
      className="no-print overflow-hidden rounded-lg border border-border bg-card print-reset"
    >
      <div className="flex min-h-10 flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-warm px-4 py-2.5 sm:px-5">
        <h2 className="metric-label">Profit Bridge</h2>
        <span className="num-tabular text-[11px] text-muted-foreground">
          {isScoped
            ? `${channelLabel} scope · ${periodLabel}`
            : `All Business · Earned view · ${periodLabel}`}
        </span>
      </div>

      <div
        className={cn(
          "grid grid-cols-1 px-4 sm:px-5 lg:grid-cols-2",
          isEmptyPeriod ? "gap-3 py-3" : "gap-4 py-3"
        )}
      >
        {/* Left — Income vs Expenses totals on a shared scale. The source
            split (Cash · Udhari · UPI) is shown once, in Business Mix. */}
        <div className={cn("flex flex-col justify-center", isEmptyPeriod ? "gap-3" : "gap-4")}>
          <div>
            <div className="flex flex-wrap items-baseline justify-between gap-2 pb-1.5">
              <span className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-body-ink">
                <span>Earned income</span>
                {isScoped && (
                  <span className="inline-flex items-center rounded-full border border-border bg-surface-warm px-1.5 py-px text-[10px] font-medium text-muted-foreground">
                    All Business earned view
                  </span>
                )}
              </span>
              <CurrencyAmount
                value={earnedSplit.total}
                className="text-[13px] font-semibold text-foreground"
              />
            </div>
            <div
              className="flex h-10 w-full gap-[2px] overflow-hidden rounded-full bg-muted"
              role="img"
              aria-label={`Earned income ${formatINR(earnedSplit.total)}: ${earnedSegments
                .map((seg) => `${seg.label} ${formatINR(seg.value)}`)
                .join(", ")}`}
            >
              {sharedScale > 0 &&
                earnedSegments
                  .filter((seg) => seg.value > 0)
                  .map((seg) => (
                    <div
                      key={seg.key}
                      className={cn(
                        "flex h-full items-center justify-center overflow-hidden",
                        seg.barClass
                      )}
                      style={{ width: `${widthOf(seg.value)}%` }}
                    >
                      {seg.percent >= 16 ? (
                        <span className="num-tabular text-[10px] font-semibold whitespace-nowrap text-card">
                          {seg.label} {seg.percent.toFixed(1)}%
                        </span>
                      ) : null}
                    </div>
                  ))}
            </div>
            <div className="num-tabular flex flex-wrap gap-x-3 gap-y-0.5 px-1.5 pt-1 text-[11px] text-muted-foreground">
              {earnedSegments.map((seg) => (
                <span key={seg.key} className="inline-flex items-center gap-1 whitespace-nowrap">
                  <span
                    className={cn("size-1.5 rounded-full", seg.barClass)}
                    aria-hidden="true"
                  />
                  {seg.label} {formatINR(seg.value)} · {seg.percent.toFixed(1)}%
                </span>
              ))}
            </div>
            <p className="px-1.5 pt-0.5 text-[10px] text-muted-foreground [text-wrap:balance]">
              Shares may not sum to 100% due to rounding
            </p>
          </div>

          <div>
            <div className="flex items-baseline justify-between gap-2 pb-1.5">
              <span className="text-xs font-medium text-body-ink">Expenses</span>
              <CurrencyAmount
                value={pnlExpenses}
                className="text-[13px] font-semibold text-expense"
              />
            </div>
            <div
              className="h-8 w-full overflow-hidden rounded-full bg-muted"
              role="img"
              aria-label={`Expenses ${formatINR(pnlExpenses)}`}
            >
              {sharedScale > 0 && (
                <div
                  className="h-full rounded-full bg-expense"
                  style={{ width: `${widthOf(pnlExpenses)}%` }}
                />
              )}
            </div>
            {isScoped ? (
              (scoped.inflow > 0 || scoped.outflow > 0) && (
                <p className="num-tabular px-1.5 pt-1 text-[11px] text-muted-foreground">
                  {channelLabel} inflow {formatINR(scoped.inflow)} − outflow{" "}
                  {formatINR(scoped.outflow)}
                  {scoped.upiChangeReimbursed > 0
                    ? ` ${scope === "cash" ? "+" : "−"} change via GPay ${formatINR(scoped.upiChangeReimbursed)}`
                    : ""}{" "}
                  = {scopedNetLabel}{" "}
                  <span
                    className={cn(
                      "font-medium",
                      scoped.net >= 0 ? "text-income" : "text-expense"
                    )}
                  >
                    {formatINR(scoped.net, { signed: true })}
                  </span>
                </p>
              )
            ) : (
              sharedScale > 0 && (
                <p className="num-tabular px-1.5 pt-1 text-[11px] text-muted-foreground">
                  Earned income {formatINR(earnedSplit.total)} − expenses{" "}
                  {formatINR(pnlExpenses)} = Earned Profit{" "}
                  <span
                    className={cn(
                      "font-medium",
                      statement.earnedProfit >= 0 ? "text-income" : "text-expense"
                    )}
                  >
                    {formatINR(statement.earnedProfit, { signed: true })}
                  </span>
                </p>
              )
            )}
            {!isScoped &&
              hasAccrualAdjustment &&
              accrualAdjustmentLines.length > 0 && (
                <div className="mt-1.5 rounded-lg border border-udhari/30 bg-udhari-soft/50 px-2.5 py-1.5 text-[11px] leading-4 text-udhari">
                  {accrualAdjustmentLines.map((line, index) => (
                    <p key={`${line}-${index}`} className="num-tabular">
                      {line}
                    </p>
                  ))}
                </div>
              )}
            {linkedReceived > 0 && (
              <p className="px-1.5 pt-0.5 text-[11px] text-muted-foreground">
                {isScoped
                  ? "Bars show the All Business earned view; the equation above is this scope’s."
                  : "Earned income excludes linked Udhari collections — see “Udhari Paid” in the bridge."}
              </p>
            )}
          </div>
        </div>

        {/* Right — Cash → Earned waterfall (All Business), or the scoped
            channel equation (Inflow − Outflow = Net) in Cash/UPI scope */}
        <div className="flex flex-col gap-1.5">
          {waterfallSteps.map((step) => (
            <div key={step.key}>
              {step.onClick ? (
                <button
                  type="button"
                  onClick={step.onClick}
                  className={cn(
                    "flex w-full items-center justify-between gap-3 rounded-lg border border-border bg-surface-warm px-3.5 py-2 text-left transition-colors hover:border-udhari/40",
                    step.value === 0 && "opacity-85"
                  )}
                >
                  <span className="flex min-w-0 flex-1 items-center gap-2.5">
                    <OperatorChip>{step.connector ?? <Wallet aria-hidden="true" strokeWidth={1.6} className="size-3.5" />}</OperatorChip>
                    <span className="min-w-0">
                    <span className="block truncate text-[13px] font-medium text-body-ink">
                      {step.label}
                    </span>
                    <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                      <span className="sm:hidden">Tap to open Udhari</span>
                      <span className="hidden sm:inline">Open Udhari</span>
                      <ArrowRight className="size-3" strokeWidth={1.6} aria-hidden="true" />
                    </span>
                    </span>
                  </span>
                  <CurrencyAmount
                    value={step.value}
                    signed={step.connector === "−" ? false : undefined}
                    forceMinus={step.connector === "−"}
                    className={cn(
                      "shrink-0 text-[15px] font-semibold",
                      toneClass(step.value === 0 ? "neutral" : step.tone)
                    )}
                  />
                </button>
              ) : (
                <div
                  className={cn(
                    "flex flex-1 items-center justify-between gap-3 rounded-lg border border-border bg-surface-warm px-3.5 py-2",
                    step.value === 0 && "opacity-85"
                  )}
                >
                  <span className="flex min-w-0 flex-1 items-center gap-2.5">
                    <OperatorChip>{step.connector ?? <Wallet aria-hidden="true" strokeWidth={1.6} className="size-3.5" />}</OperatorChip>
                    <span className="min-w-0">
                    <span className="block truncate text-[13px] font-medium text-body-ink">
                      {step.label}
                    </span>
                    </span>
                  </span>
                  <CurrencyAmount
                    value={step.value}
                    signed={step.connector !== "−"}
                    forceMinus={step.connector === "−"}
                    className={cn(
                      "shrink-0 text-[15px] font-semibold",
                      toneClass(step.value === 0 ? "neutral" : step.tone)
                    )}
                  />
                </div>
              )}
            </div>
          ))}

          {isScoped ? (
            <>
              <div
                className={cn(
                  "flex items-center justify-between gap-3 rounded-lg border px-3.5 py-2",
                  scoped.net > 0
                    ? "border-income/25 bg-income-soft"
                    : scoped.net < 0
                      ? "border-expense/25 bg-expense-soft"
                      : "border-border bg-surface-warm"
                )}
              >
                <span className="flex min-w-0 flex-1 items-center gap-2.5">
                  <OperatorChip>=</OperatorChip>
                  <span className="min-w-0">
                    <span className="block truncate text-[13px] font-semibold text-foreground">
                      {scopedNetLabel}
                  </span>
                  <span className="block text-[11px] font-medium text-body-ink">
                      This scope’s result — Earned Profit is All Business only
                    </span>
                  </span>
                </span>
                <CurrencyAmount
                  value={scoped.net}
                  signed
                  className={cn(
                    "shrink-0 text-[17px] font-semibold",
                    scoped.net > 0
                      ? "text-income"
                      : scoped.net < 0
                        ? "text-expense"
                        : "text-muted-foreground"
                  )}
                />
              </div>
            </>
          ) : (
            (
              <>
                <div
                  className={cn(
                    "flex items-center justify-between gap-3 rounded-lg border px-3.5 py-2",
                    bridge.earnedProfit > 0
                      ? "border-income/25 bg-income-soft"
                      : bridge.earnedProfit < 0
                        ? "border-expense/25 bg-expense-soft"
                        : "border-border bg-surface-warm"
                  )}
                >
                  <span className="flex min-w-0 flex-1 items-center gap-2.5">
                    <OperatorChip>=</OperatorChip>
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] font-semibold text-foreground">
                        Earned Profit
                    </span>
                    <span className="block text-[11px] font-medium text-body-ink">
                        Delivery basis — billed counts when delivered
                      </span>
                    </span>
                  </span>
                  <CurrencyAmount
                    value={bridge.earnedProfit}
                    signed
                    className={cn(
                      "shrink-0 text-[17px] font-semibold",
                      bridge.earnedProfit > 0
                        ? "text-income"
                        : bridge.earnedProfit < 0
                          ? "text-expense"
                          : "text-muted-foreground"
                    )}
                  />
                </div>
              </>
            )
          )}
        </div>
      </div>
    </section>
  );
}
