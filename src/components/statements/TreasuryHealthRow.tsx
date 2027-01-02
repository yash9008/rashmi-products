import { AlertCircle, ArrowRight } from "lucide-react";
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
  buildDonutShares,
  type ChannelScope,
  type EarnedIncomeSplit,
} from "./helpers";

interface TreasuryHealthRowProps {
  statement: MonthlyStatement;
  scope: ChannelScope;
  onScopeChange: (scope: ChannelScope) => void;
  onOpenUdhari: () => void;
  earnedSplit: EarnedIncomeSplit;
  udhariPeriodLabel: string;
}

function StepBar({
  label,
  sublabel,
  value,
  signed,
  forceMinus,
  barClass,
  amountClassName,
  maxStep,
}: {
  label: string;
  sublabel?: string;
  value: number;
  signed?: boolean;
  forceMinus?: boolean;
  barClass: string;
  amountClassName: string;
  maxStep: number;
}) {
  const width =
    maxStep > 0 ? Math.min(100, (Math.abs(value) / maxStep) * 100) : 0;
  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0 truncate text-body-ink">
          {label}
          {sublabel && (
            <span className="text-muted-foreground"> {sublabel}</span>
          )}
        </span>
        <CurrencyAmount
          value={value}
          signed={signed}
          forceMinus={forceMinus}
          className={cn("shrink-0 font-medium", amountClassName)}
        />
      </div>
      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-muted">
        <div
          className={cn("h-full rounded-full", barClass)}
          style={{ width: `${width}%` }}
        />
      </div>
    </div>
  );
}

const RING_RADIUS = 44;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export function TreasuryHealthRow({
  statement,
  scope,
  onScopeChange,
  onOpenUdhari,
  earnedSplit,
  udhariPeriodLabel,
}: TreasuryHealthRowProps) {
  const toggleScope = (value: ChannelScope) =>
    onScopeChange(scope === value ? "all" : value);

  const maxStep = Math.max(
    Math.abs(statement.openingCash),
    statement.cashIncome,
    statement.cashExpenses,
    statement.totalUpiChangeReimbursed,
    statement.totalCashAdded,
    statement.totalCashDeposited,
    Math.abs(statement.closingCash),
    0
  );

  const addedSublabel =
    statement.pocketFloatAdded > 0 && statement.bankWithdrawalAdded > 0
      ? "(Pocket + Bank/ATM)"
      : statement.bankWithdrawalAdded > 0
        ? "(Bank/ATM)"
        : statement.pocketFloatAdded > 0
          ? "(Pocket Float)"
          : undefined;

  const depositedSubRows: Array<{ label: string; value: number }> = [];
  if (statement.depositedToBank > 0) {
    depositedSubRows.push({
      label: "Deposited to Bank / Safe",
      value: statement.depositedToBank,
    });
  }
  if (statement.ownerDrawTotal > 0) {
    depositedSubRows.push({
      label: "Owner Draw",
      value: statement.ownerDrawTotal,
    });
  }
  if (statement.reimbursedToPocket > 0) {
    depositedSubRows.push({
      label: "Reimbursed to Pocket",
      value: statement.reimbursedToPocket,
    });
  }

  const hasCallouts =
    statement.totalCountVariance !== 0 ||
    statement.monthResetAdjustment !== 0 ||
    statement.manualOpeningAdjustment !== 0 ||
    statement.netPocketReimbursementDue !== 0;

  const donut = buildDonutShares(earnedSplit);
  // Segment order = clockwise order from the top = legend row order.
  const donutSegments = [
    { key: "cash", percent: donut.cashPercent, strokeClass: "stroke-income" },
    { key: "udhari", percent: donut.udhariPercent, strokeClass: "stroke-udhari" },
    { key: "upi", percent: donut.upiPercent, strokeClass: "stroke-primary" },
  ];
  let donutOffset = 0;

  // Fill is paid ÷ billed (the track itself is the billed denominator);
  // at ₹0 paid the emerald fill is exactly 0% wide — invisible.
  const collectedFillPercent =
    statement.udhariBilledThisMonth > 0
      ? Math.min(
          100,
          (statement.linkedUdhariCollectedThisMonth /
            statement.udhariBilledThisMonth) *
            100
        )
      : statement.linkedUdhariCollectedThisMonth > 0
        ? 100
        : 0;
  const isEmptyPeriod = statement.activeDaysCount === 0;
  const carriedFromLabel = formatMonthNameShort(
    shiftYearMonth(getYearMonth(statement.startDate), -1)
  );

  const channelRows = [
    {
      value: "cash" as ChannelScope,
      label: "Physical Cash",
      dotClass: "bg-income",
      sharePercent: donut.cashPercent,
      inflow: statement.cashIncome,
      outflow: statement.cashExpenses,
      net: statement.cashNet,
    },
    {
      value: "upi" as ChannelScope,
      label: "Online / UPI",
      dotClass: "bg-primary",
      sharePercent: donut.upiPercent,
      inflow: statement.upiIncome,
      outflow: statement.upiExpenses,
      net: statement.upiNet,
    },
  ];

  // One channel row (Cash / UPI): proportional share bar so a 5.7% channel
  // never carries the same visual weight as a 57.7% one; Net stays the hero.
  const renderChannelRow = (row: (typeof channelRows)[number]) => {
    const isActive = scope === row.value;
    return (
      <button
        key={row.value}
        type="button"
        onClick={() => toggleScope(row.value)}
        aria-pressed={isActive}
        className={cn(
          "w-full rounded-md border px-2.5 py-4 text-left transition-colors",
          isActive
            ? "border-primary-soft-border bg-primary-soft"
            : "border-transparent hover:bg-surface-warm"
        )}
      >
        <span className="flex items-center justify-between gap-2">
          <span className="inline-flex min-w-0 items-center gap-1.5 text-[13px] font-medium text-body-ink">
            <span
              className={cn("size-1.5 shrink-0 rounded-full", row.dotClass)}
              aria-hidden="true"
            />
            <span className="truncate">{row.label}</span>
          </span>
          <span className="num-tabular shrink-0 text-[10px] text-muted-foreground">
            {row.sharePercent.toFixed(1)}% of earned
          </span>
        </span>
        <span className="num-tabular mt-0.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
          <span>
            In{" "}
            <span className="font-medium text-income">
              {formatINR(row.inflow)}
            </span>{" "}
            · Out{" "}
            <span className="font-medium text-body-ink">
              {formatINR(row.outflow)}
            </span>
            {row.value === "cash" && statement.totalUpiChangeReimbursed > 0 && (
              <>
                {" "}
                · + Change via GPay{" "}
                <span className="font-medium text-income">
                  {formatINR(statement.totalUpiChangeReimbursed)}
                </span>
              </>
            )}
            {row.value === "upi" && statement.totalUpiChangeReimbursed > 0 && (
              <>
                {" "}
                · − Change via GPay{" "}
                <span className="font-medium text-expense">
                  {formatINR(statement.totalUpiChangeReimbursed)}
                </span>
              </>
            )}
          </span>
          <span
            className={cn(
              "font-semibold",
              row.net > 0
                ? "text-income"
                : row.net < 0
                  ? "text-expense"
                  : "text-muted-foreground"
            )}
          >
            Net {formatINR(row.net, { signed: true })}
          </span>
        </span>
        {/* Bar = share of earned income (same scale as the donut + % text);
            Net sign is carried by the Net figure above, not bar length. */}
        <span className="relative mt-1.5 block" aria-hidden="true">
          <span className="block h-1.5 w-full overflow-hidden rounded-full border border-border bg-surface-warm">
            <span
              className={cn("block h-full rounded-full", row.dotClass)}
              style={{
                width: `${Math.min(100, Math.max(0, row.sharePercent))}%`,
              }}
            />
          </span>
                  </span>
      </button>
    );
  };

  if (statement.activeDaysCount === 0) return null;

  return (
    <section
      aria-label="Treasury health"
      className="grid grid-cols-1 gap-5 lg:grid-cols-[2fr_3fr] print-avoid-break"
    >
      {/* Left — Cash box waterfall */}
            <div className="flex flex-col gap-5">
        <div className="flex flex-col overflow-hidden rounded-lg border border-border bg-card print-exact print-reset">
                <div className="flex min-h-10 items-center justify-between gap-2 border-b border-border bg-surface-warm px-4 py-2.5 lg:h-10">
                  <h2 className="metric-label">Cash Reconciliation</h2>
                  {statement.hasCashShortfall ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-expense-soft px-2 py-0.5 text-[11px] leading-none font-medium text-expense">
                      <AlertCircle className="size-3" strokeWidth={1.6} aria-hidden="true" />
                      <span>Shortfall</span>
                    </span>
                  ) : (
                    <span className="text-[11px] font-medium text-muted-foreground">
                      Continuous box
                    </span>
                  )}
                </div>
        
                <div className="flex flex-col gap-3 px-5 py-3.5 text-[13px]">
                  <StepBar
                    label={`Opening cash (${formatShortDate(statement.startDate)})`}
                    value={statement.openingCash}
                    barClass="bg-muted-foreground"
                    amountClassName="text-foreground"
                    maxStep={maxStep}
                  />
                  <StepBar
                    label="Cash In"
                    value={statement.cashIncome}
                    signed
                    barClass="bg-income"
                    amountClassName={
                      statement.cashIncome > 0 ? "text-income" : "text-muted-foreground"
                    }
                    maxStep={maxStep}
                  />
                  <StepBar
                    label="Cash Out"
                    value={statement.cashExpenses}
                    forceMinus={statement.cashExpenses > 0}
                    barClass="bg-expense"
                    amountClassName="text-body-ink"
                    maxStep={maxStep}
                  />
                  {statement.totalUpiChangeReimbursed > 0 && (
                    <StepBar
                      label="Change via GPay"
                      value={statement.totalUpiChangeReimbursed}
                      signed
                      barClass="bg-income"
                      amountClassName="text-income"
                      maxStep={maxStep}
                    />
                  )}
                  {statement.totalCashAdded > 0 && (
                    <StepBar
                      label="Cash Added (Float)"
                      sublabel={addedSublabel}
                      value={statement.totalCashAdded}
                      signed
                      barClass="bg-primary"
                      amountClassName="text-foreground"
                      maxStep={maxStep}
                    />
                  )}
                  {statement.totalCashDeposited > 0 && (
                    <div>
                      <StepBar
                        label="Deposited"
                        value={statement.totalCashDeposited}
                        forceMinus
                        barClass="bg-muted-foreground"
                        amountClassName="text-body-ink"
                        maxStep={maxStep}
                      />
                      {depositedSubRows.length > 0 && (
                        <div className="mt-1 flex flex-col gap-0.5 pl-3 text-[11px] text-muted-foreground">
                          {depositedSubRows.map((row) => (
                            <span
                              key={row.label}
                              className="num-tabular flex items-center justify-between gap-3"
                            >
                              <span>{row.label}</span>
                              <span>−{formatINR(row.value)}</span>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
        
                <div className="flex items-center justify-between gap-3 border-t border-border bg-surface-warm px-5 py-3">
                  <span className="text-[13px] font-semibold text-foreground">
                    {statement.cashBoxMode === "daily-zero"
                      ? "Net cash flow"
                      : "Closing cash in hand"}
                  </span>
                  <CurrencyAmount
                    value={statement.closingCash}
                    className={cn(
                      "text-[16px] font-semibold",
                      statement.hasCashShortfall ? "text-expense" : "text-foreground"
                    )}
                  />
                </div>
        
                {hasCallouts && (
                  <div className="flex flex-col gap-1.5 border-t border-dashed border-border px-5 py-3 text-xs">
                    {statement.totalCountVariance !== 0 && (
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-muted-foreground">
                          ± Count variance ({statement.varianceDaysCount}{" "}
                          {statement.varianceDaysCount === 1 ? "day" : "days"})
                        </span>
                        <CurrencyAmount
                          value={statement.totalCountVariance}
                          signed
                          className={cn(
                            "font-medium",
                            statement.totalCountVariance > 0
                              ? "text-income"
                              : "text-expense"
                          )}
                        />
                      </div>
                    )}
                    {statement.monthResetAdjustment !== 0 && (
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-muted-foreground">
                          Month-end cash reset
                        </span>
                        <CurrencyAmount
                          value={statement.monthResetAdjustment}
                          signed
                          className="font-medium text-muted-foreground"
                        />
                      </div>
                    )}
                    {statement.manualOpeningAdjustment !== 0 && (
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-muted-foreground">
                          Manual opening adj.
                        </span>
                        <CurrencyAmount
                          value={statement.manualOpeningAdjustment}
                          signed
                          className="font-medium text-muted-foreground"
                        />
                      </div>
                    )}
                    {statement.netPocketReimbursementDue !== 0 && (
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-udhari">
                          {statement.netPocketReimbursementDue > 0
                            ? "Pocket reimbursement due"
                            : "Pocket over-reimbursed"}
                        </span>
                        <CurrencyAmount
                          value={Math.abs(statement.netPocketReimbursementDue)}
                          className="font-medium text-udhari"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="overflow-hidden rounded-lg border border-border bg-card print-exact print-reset">
                <div className="flex flex-col gap-2.5 px-5 py-3.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="metric-label">
                      Udhari Collection ({udhariPeriodLabel})
                    </span>
                    <button
                      type="button"
                      onClick={onOpenUdhari}
                      className="no-print num-tabular inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-udhari hover:underline"
                    >
                      <span>Open Udhari</span>
                      <ArrowRight className="size-3" strokeWidth={1.6} />
                    </button>
                  </div>
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="num-tabular text-[13px] font-semibold text-foreground">
                      {statement.linkedUdhariCollectedThisMonth >
                      statement.udhariBilledThisMonth ? (
                        <>
                          {formatINR(statement.linkedUdhariCollectedThisMonth)}{" "}
                          collected ({formatINR(statement.udhariBilledThisMonth)}{" "}
                          billed)
                        </>
                      ) : statement.udhariBilledThisMonth > 0 ? (
                        <>{Number(collectedFillPercent.toFixed(1))}% collected</>
                      ) : statement.linkedUdhariCollectedThisMonth > 0 ? (
                        <>
                          {formatINR(statement.linkedUdhariCollectedThisMonth)}{" "}
                          collected
                        </>
                      ) : (
                        "No Udhari billed in this period"
                      )}
                    </span>
                    {statement.linkedUdhariCollectedThisMonth >
                      statement.udhariBilledThisMonth && (
                      <span className="text-[11px] text-muted-foreground">
                        Includes older dues / advances
                      </span>
                    )}
                  </div>
                  <div
                    className="relative h-2.5 w-full overflow-hidden rounded-full bg-muted"
                    role="img"
                    aria-label={`Udhari billed ${formatINR(statement.udhariBilledThisMonth)}, paid (linked collections) ${formatINR(statement.linkedUdhariCollectedThisMonth)}`}
                  >
                    {/* Track = billed denominator (neutral muted); fill = paid only. */}
                    {collectedFillPercent > 0 && (
                      <div
                        className="absolute inset-y-0 left-0 bg-income"
                        style={{ width: `${collectedFillPercent}%` }}
                      />
                    )}
                  </div>
                  <span className="num-tabular text-[11px] text-body-ink">
                    {formatINR(statement.linkedUdhariCollectedThisMonth)} paid (linked
                    collections) of {formatINR(statement.udhariBilledThisMonth)} billed
                    {statement.udhariOrderCount > 0
                      ? ` · ${statement.udhariOrderCount} ${statement.udhariOrderCount === 1 ? "order" : "orders"}`
                      : ""}
                  </span>
                </div>
              </div>
      </div>
<div className="flex h-full flex-col overflow-hidden rounded-lg border border-border bg-card print-exact print-reset">
        <div className="flex flex-1 flex-col">
          <div className="flex min-h-10 flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-warm px-4 py-2.5 lg:h-10">
            <h2 className="metric-label">Business Mix</h2>
            <span className="num-tabular text-[11px] text-muted-foreground">
              {earnedSplit.total > 0
                ? "Shares of All Business earned income"
                : "No earned income in this period"}
            </span>
          </div>

          <div className="flex flex-1 flex-col gap-4 px-4 py-4 sm:flex-row sm:items-stretch">
            <div className="flex h-full items-center justify-center">
            <div className="relative size-[110px] shrink-0 select-none lg:size-[140px]">
              <svg
                viewBox="0 0 120 120"
                className="size-full"
                role="img"
                aria-label={
                  earnedSplit.total > 0
                    ? `Business mix: Cash ${donut.cashPercent.toFixed(1)}%, UPI ${donut.upiPercent.toFixed(1)}%, Udhari billed ${donut.udhariPercent.toFixed(1)}% of earned income`
                    : "No earned income in this period"
                }
              >
                <circle
                  cx="60"
                  cy="60"
                  r={RING_RADIUS}
                  fill="none"
                  strokeWidth="6"
                  className="stroke-border"
                />
                <g transform="rotate(-90 60 60)">
                  {donutSegments.map((segment) => {
                    const length =
                      (Math.min(100, Math.max(0, segment.percent)) / 100) *
                      RING_CIRCUMFERENCE;
                    const dashOffset = -donutOffset;
                    donutOffset += length;
                    if (length <= 0) return null;
                    return (
                      <circle
                        key={segment.key}
                        cx="60"
                        cy="60"
                        r={RING_RADIUS}
                        fill="none"
                        strokeWidth="6"
                        strokeDasharray={`${length} ${RING_CIRCUMFERENCE - length}`}
                        strokeDashoffset={dashOffset}
                        className={segment.strokeClass}
                      />
                    );
                  })}
                </g>
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-0.5 px-2 text-center select-none">
                <span className="block text-[9px] leading-[1.15] font-medium text-body-ink uppercase">
                  <span className="block">Earned</span>
                  <span className="block">Income</span>
                </span>
                <CurrencyAmount
                  value={earnedSplit.total}
                  className="text-[10px] leading-tight font-semibold text-foreground"
                />
              </div>
            </div>
            </div>

            <div className="flex min-w-0 flex-1 flex-col justify-center gap-2">
              {/* Legend order = clockwise donut order: Cash → Udhari → UPI. */}
              {channelRows.slice(0, 1).map((row) => renderChannelRow(row))}

              <div className="w-full rounded-md border border-transparent px-2.5 py-4">
                <span className="flex items-center justify-between gap-2">
                  <span className="inline-flex min-w-0 items-center gap-1.5 text-[13px] font-medium text-body-ink">
                    <span
                      className="size-1.5 shrink-0 rounded-full bg-udhari"
                      aria-hidden="true"
                    />
                    <span className="truncate">Udhari billed</span>
                  </span>
                  <span className="num-tabular shrink-0 text-[10px] text-muted-foreground">
                    {donut.udhariPercent.toFixed(1)}% of earned
                  </span>
                </span>
                <span className="num-tabular mt-0.5 flex flex-wrap items-center justify-between gap-x-2 text-[11px]">
                  {statement.udhariOrderCount > 0 && (
                    <span className="text-muted-foreground">
                      {statement.udhariOrderCount}{" "}
                      {statement.udhariOrderCount === 1 ? "order" : "orders"} ·{" "}
                      {formatINR(statement.linkedUdhariCollectedThisMonth)} paid
                    </span>
                  )}
                  <span
                    className={cn(
                      "font-semibold",
                      isEmptyPeriod ? "text-body-ink" : "text-udhari"
                    )}
                  >
                    Outstanding {formatINR(statement.totalOutstandingUdhari)}
                  </span>
                  {isEmptyPeriod && (
                    <span className="text-muted-foreground">
                      · carried from {carriedFromLabel}
                    </span>
                  )}
                </span>
                <span className="relative mt-1.5 block" aria-hidden="true">
                  <span className="block h-1.5 w-full overflow-hidden rounded-full border border-border bg-surface-warm">
                    <span
                      className="block h-full rounded-full bg-udhari"
                      style={{
                        width: `${Math.min(100, Math.max(0, donut.udhariPercent))}%`,
                      }}
                    />
                  </span>
                                  </span>
              </div>

              {channelRows.slice(1).map((row) => renderChannelRow(row))}

              <p
                className="px-2.5 pt-0.5 text-[11px] text-muted-foreground [text-wrap:balance]"
                title="Bars show each channel's share of earned income (excluding linked Udhari collections); “In” is gross received (incl. linked collections)."
              >
                Bar = share of earned income
              </p>
            </div>
          </div>

        </div>

              </div>

    </section>
  );
}
