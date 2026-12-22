"use client";

import * as React from "react";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { cn } from "cn";
import { CurrencyAmount } from "@/components/CurrencyAmount";
import { formatDisplayDate, formatINR, formatShortDate } from "@/lib/format";
import type { PouchCheckpoint } from "@/lib/pouch-checkpoint";
import { type CashBoxMode, type DaySummary } from "@/types/ledger";

interface CashMetricStripProps {
  summary: DaySummary;
  todayISO: string;
  cashBoxMode: CashBoxMode;
  pouchCheckpoint?: PouchCheckpoint | null;
  onOpenReconcile: (
    focusField?: "opening" | "added" | "deposited" | "count"
  ) => void;
  /**
   * Page-level controls that belong on the title row: the `All | Cash | UPI`
   * payment-mode filter and the `Split | Table` switcher. The filter is the one
   * owner of the mode scope (the ledger card only mirrors it), so it rides here
   * instead of costing a full row above the columns.
   */
  headerControls?: React.ReactNode;
  /** Daily Cashbook-only per-person pouch handoff cards (rendered under hero / KPI strip). */
  pouchHandoff?: React.ReactNode;
}

const LG_QUERY = "(min-width: 1024px)";
function subscribeLg(onChange: () => void) {
  const mql = window.matchMedia(LG_QUERY);
  mql.addEventListener("change", onChange);
  return () => mql.removeEventListener("change", onChange);
}
const getLgSnapshot = () => window.matchMedia(LG_QUERY).matches;
const getServerLgSnapshot = () => false;

function useIsLgUp() {
  return React.useSyncExternalStore(
    subscribeLg,
    getLgSnapshot,
    getServerLgSnapshot
  );
}

const metricLabelClass = "metric-label";

const metricHelpClass =
  "num-tabular text-[11px] leading-tight text-muted-foreground lg:max-xl:flex lg:max-xl:flex-col lg:max-xl:gap-0.5";

const metricCardClass = "metric-card";

const metricLinkClass =
  "inline-flex min-h-10 items-center whitespace-nowrap font-medium text-primary hover:underline hover:underline-offset-2 sm:min-h-0";

/**
 * Compact Cash-vs-UPI breakdown for a KPI sub-line.
 *
 * The daily ledger now carries both channels, so every income/expense figure
 * says where the money actually came from: a pure-cash day reads `All cash`
 * instead of `Cash ₹x · UPI ₹0`, keeping the pouch arithmetic obvious.
 */
function modeSplitLabel(cash: number, upi: number, emptyLabel: string): string {
  if (cash <= 0 && upi <= 0) return emptyLabel;
  if (upi <= 0) return "All cash";
  if (cash <= 0) return "All UPI";
  return `Cash ${formatINR(cash)} · UPI ${formatINR(upi)}`;
}

/**
 * Two stacked channel lines, shared by the income/expense cards and the
 * day-net card so all three carry the same two-line stack at `375px`.
 */
function SplitStack({ cash, upi }: { cash: string; upi: string }) {
  return (
    <span className="num-tabular flex flex-col gap-0.5 text-[11px] leading-tight text-muted-foreground">
      <span className="tracking-[-0.01em] whitespace-nowrap">{cash}</span>
      {/*
       * JSX drops the newline between the two stacked spans, so their text ran
       * together as `Cash ₹300UPI ₹1,185`. The middot is screen-reader only and
       * is out of flow (`.sr-only` is absolutely positioned), so the card keeps
       * its two-line layout and gains `Cash ₹300 · UPI ₹1,185` as its name.
       */}
      <span className="sr-only"> · </span>
      <span className="tracking-[-0.01em] whitespace-nowrap">{upi}</span>
    </span>
  );
}

/**
 * Desktop sub-line for a mixed day: `Cash ₹x` / `UPI ₹y` as unbreakable units.
 *
 * At `lg` a P&L card's content box is only ~122px wide while the whole line is
 * ~150px, so the plain string broke between the channel word and its figure
 * (`Cash ₹5,240 · UPI` / `₹1,635`). A rupee amount then started a line under
 * `Cash` with no channel label beside it and read as cash. Each pair is
 * `whitespace-nowrap`, so the only legal break is the separator after the
 * middot — an amount can never sit apart from the channel that earned it.
 */
function ChannelSubline({
  segments,
  fallback,
}: {
  segments: [string, string] | null;
  fallback: string;
}) {
  if (!segments) return <>{fallback}</>;
  return (
    <>
      <span className="whitespace-nowrap">
        {segments[0]}
        {/*
         * At 1024–1279 the wrapper stacks the two pairs into explicit lines
         * (`lg:max-xl:flex-col`), so the separator is not needed and is hidden
         * outright. Keeping it `invisible` still reserved its width, which let
         * the two narrower cards collapse onto one line with no separator at
         * all. At `xl+` the flex column is off and the dot returns inline, so
         * 1440 keeps `Cash ₹x · UPI ₹y` on one line.
         */}
        <span className="lg:max-xl:hidden"> ·</span>
      </span>{" "}
      <span className="whitespace-nowrap">{segments[1]}</span>
    </>
  );
}

/** The `Cash ₹x` / `UPI ₹y` strings; a net may legitimately be negative. */
function channelPair(cash: number, upi: number): [string, string] {
  return [`Cash ${formatINR(cash)}`, `UPI ${formatINR(upi)}`];
}

/**
 * Phone version of the same breakdown.
 *
 * Three KPI cards share 375px, so a single `Cash ₹x · UPI ₹y` line was clipped
 * mid-digit on a mixed day. Stacking the two channels keeps every amount whole
 * and, being tabular, still lines the digits up across the row.
 */
function ModeSplitLines({
  cash,
  upi,
  emptyLabel,
}: {
  cash: number;
  upi: number;
  emptyLabel: string;
}) {
  const className =
    "num-tabular flex flex-col gap-0.5 text-[11px] leading-tight text-muted-foreground";
  if (cash <= 0 && upi <= 0) {
    return <span className={className}>{emptyLabel}</span>;
  }
  if (upi <= 0 || cash <= 0) {
    return (
      <span className={className}>{upi <= 0 ? "All cash" : "All UPI"}</span>
    );
  }
  return (
    <SplitStack
      cash={`Cash ${formatINR(cash)}`}
      upi={`UPI ${formatINR(upi)}`}
    />
  );
}

/**
 * Day-net breakdown: the two channels' own NET figures, not a legend.
 *
 * `Day net` is `Total income − Total expenses`, so its sub-line has to answer
 * the same question per channel — `Cash ₹300 · UPI ₹1,185` — otherwise the third
 * card states where the money moved but never how much of the net each channel
 * carried. Signs survive (`−₹1,185`), and a single-channel day keeps the short
 * wording the rest of the strip uses.
 */
function dayNetSplitLabel(
  cashNet: number,
  upiNet: number,
  hasCash: boolean,
  hasUpi: boolean
): string {
  if (!hasCash && !hasUpi) return "No activity";
  if (!hasUpi) return "All cash";
  if (!hasCash) return "All UPI";
  return `Cash ${formatINR(cashNet)} · UPI ${formatINR(upiNet)}`;
}

function ModeNetLines({
  cashNet,
  upiNet,
  hasCash,
  hasUpi,
}: {
  cashNet: number;
  upiNet: number;
  hasCash: boolean;
  hasUpi: boolean;
}) {
  if (!hasCash || !hasUpi) {
    const className =
      "num-tabular flex flex-col gap-0.5 text-[11px] leading-tight text-muted-foreground";
    return (
      <span className={className}>
        {dayNetSplitLabel(cashNet, upiNet, hasCash, hasUpi)}
      </span>
    );
  }
  return (
    <SplitStack
      cash={`Cash ${formatINR(cashNet)}`}
      upi={`UPI ${formatINR(upiNet)}`}
    />
  );
}

/**
 * Accent edge for a KPI card, drawn as an inner strip clipped by the card's own
 * rounding. A `border-l-[3px]` cannot provide this: the 3px side stroke meets
 * the 1px top/bottom border at the corner arc and leaves a notch. Tones map to
 * the semantic tokens, so the edge tracks its numeral in dark mode instead of
 * staying at the light-theme hex.
 *
 * Only the physical cash box carries this edge: it is the one card whose figure
 * is a pouch instruction rather than a P&L line.
 */
function AccentBar({
  tone,
}: {
  tone: "primary" | "income" | "expense" | "muted";
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute top-px bottom-px left-px w-[3px] rounded-full",
        tone === "primary" && "bg-primary",
        tone === "income" && "bg-income",
        tone === "expense" && "bg-expense",
        tone === "muted" && "bg-muted-foreground/40"
      )}
    />
  );
}

/** Signed arrow that tracks the direction of a cash-flow figure. */
function FlowArrow({
  value,
  className,
}: {
  value: number;
  className?: string;
}) {
  if (value === 0) return null;
  return value > 0 ? (
    <ArrowUpRight
      className={cn("text-income", className)}
      strokeWidth={2}
      aria-hidden="true"
    />
  ) : (
    <ArrowDownRight
      className={cn("text-expense", className)}
      strokeWidth={2}
      aria-hidden="true"
    />
  );
}

/**
 * The `CASH FOR BOX` figure as a tonal pill.
 *
 * Tonal rather than another numeral: it is the delta the pouch must absorb
 * today, and reading it as a chip beside `CLOSING CASH` keeps the two cash-box
 * figures in one glance without a second hero figure competing.
 */
function CashForBoxPill({
  value,
  className,
}: {
  value: number;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5",
        value > 0 && "border-income/30 bg-income-soft text-income",
        value < 0 && "border-expense/30 bg-expense-soft text-expense",
        value === 0 && "border-border bg-muted text-muted-foreground",
        className
      )}
    >
      <span className="text-[10px] leading-none font-semibold tracking-wider uppercase">
        Cash for box
      </span>
      <FlowArrow value={value} className="size-3.5 shrink-0" />
      <span className="num-tabular text-[12px] leading-none font-semibold">
        <CurrencyAmount value={value} signed />
      </span>
    </span>
  );
}

/**
 * Quiet one-line status for the latest verified pouch count. Tapping opens the
 * Reconcile sheet focused on the count field so the owner can re-verify.
 */
function PouchCheckpointStatus({
  checkpoint,
  onOpenReconcile,
}: {
  checkpoint: PouchCheckpoint;
  onOpenReconcile: (focusField: "count") => void;
}) {
  const newCashTone =
    checkpoint.newCashSince > 0
      ? "text-income"
      : checkpoint.newCashSince < 0
        ? "text-expense"
        : "text-muted-foreground";
  return (
    <button
      type="button"
      onClick={() => onOpenReconcile("count")}
      className="num-tabular flex w-full min-w-0 flex-wrap items-center gap-x-1 gap-y-0.5 rounded-md border border-border bg-surface-warm px-2 py-1 text-left text-[11px] leading-tight text-muted-foreground transition-colors hover:border-primary/40 hover:bg-primary-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/15"
    >
      {checkpoint.isSameDay ? (
        <>
          <span className="font-medium text-income">✓ Verified today</span>
          <span aria-hidden="true" className="text-muted-foreground/60">
            ·
          </span>
          <CurrencyAmount
            value={checkpoint.verifiedAmount}
            className="font-medium text-foreground"
          />
        </>
      ) : (
        <>
          <span>
            Bundled {formatShortDate(checkpoint.verifiedDate)}:{" "}
            <CurrencyAmount
              value={checkpoint.verifiedAmount}
              className="font-medium text-foreground"
            />
          </span>
          <span aria-hidden="true" className="text-muted-foreground/60">
            ·
          </span>
          <span>
            New ({checkpoint.daysSince}d):{" "}
            <CurrencyAmount
              value={checkpoint.newCashSince}
              signed
              className={cn("font-medium", newCashTone)}
            />
          </span>
        </>
      )}
    </button>
  );
}

export function CashMetricStrip({
  summary,
  todayISO,
  cashBoxMode,
  pouchCheckpoint,
  onOpenReconcile,
  headerControls,
  pouchHandoff,
}: CashMetricStripProps) {
  const isLgUp = useIsLgUp();
  const openingOrigin =
    summary.openingSource === "manual"
      ? "Manual override"
      : summary.openingSource === "month-reset"
        ? "New month ₹0"
        : summary.openingSource === "carried" && summary.carriedFromDate
          ? summary.carriedFromActualCount
            ? `Counted ${formatShortDate(summary.carriedFromDate)}`
            : `From ${formatShortDate(summary.carriedFromDate)}`
          : cashBoxMode === "daily-zero"
            ? "Fresh ₹0"
            : "Start of ledger";

  const isViewingToday = Boolean(todayISO) && summary.date === todayISO;
  const isPastDay = Boolean(todayISO) && summary.date < todayISO;

  const headingLabel = isViewingToday
    ? `Today · ${formatShortDate(summary.date)}`
    : formatDisplayDate(summary.date);

  const adjustmentSummary = [
    summary.cashAdded > 0 ? `Float +${formatINR(summary.cashAdded)}` : null,
    summary.cashDeposited > 0
      ? `Dep −${formatINR(summary.cashDeposited)}`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const hasCashActivity =
    summary.cashIncome > 0 || summary.cashExpenses > 0;
  const hasUpiActivity = summary.upiIncome > 0 || summary.upiExpenses > 0;

  // Channel nets for the `Day net` sub-line: the same two arithmetic channels
  // that make up `Total income` and `Total expenses`, so the third card's
  // sub-line can be read against its neighbours instead of restating a legend.
  const cashNet =
    Math.round((summary.cashIncome - summary.cashExpenses) * 100) / 100;
  const upiNet =
    Math.round((summary.upiIncome - summary.upiExpenses) * 100) / 100;
  const dayNetSubline = dayNetSplitLabel(
    cashNet,
    upiNet,
    hasCashActivity,
    hasUpiActivity
  );

  const incomeSplit = modeSplitLabel(
    summary.cashIncome,
    summary.upiIncome,
    "No income yet"
  );
  const expenseSplit = modeSplitLabel(
    summary.cashExpenses,
    summary.upiExpenses,
    "No expenses yet"
  );

  // Entry counts keep their place on the all-cash sub-line: a day with rows is
  // never summarised as "All cash" alone when the owner is checking coverage.
  const incomeSubline =
    summary.upiIncome === 0 && summary.incomeCount > 0
      ? `${summary.incomeCount} ${
          summary.incomeCount === 1 ? "entry" : "entries"
        } · All cash`
      : incomeSplit;
  const expenseSubline =
    summary.upiExpenses === 0 && summary.expenseCount > 0
      ? `${summary.expenseCount} ${
          summary.expenseCount === 1 ? "entry" : "entries"
        } · All cash`
      : expenseSplit;

  // Desktop cards read the same pair as `whitespace-nowrap` units, so the
  // channel word and its figure always travel together (see `ChannelSubline`).
  // Only a genuinely two-channel day takes a pair; the day net keeps its pair
  // even when one channel's NET is negative, because activity — not the sign —
  // is what puts both channels on that sub-line.
  const incomePair =
    summary.cashIncome > 0 && summary.upiIncome > 0
      ? channelPair(summary.cashIncome, summary.upiIncome)
      : null;
  const expensePair =
    summary.cashExpenses > 0 && summary.upiExpenses > 0
      ? channelPair(summary.cashExpenses, summary.upiExpenses)
      : null;
  const dayNetPair =
    hasCashActivity && hasUpiActivity ? channelPair(cashNet, upiNet) : null;

  const closingTone = summary.hasCashShortfall
    ? "text-expense"
    : "text-foreground";

  return (
    <section
      aria-label="Daily cash overview"
      className="px-4 pt-3 pb-2.5 sm:px-6 sm:pt-4 sm:pb-3"
    >
      {/* Title row — the day, then the page's own ledger controls on one line.
          Below `lg` the view switcher drops out (the card carries its own
          3-tab bar), leaving the compact mode filter beside a smaller heading. */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-wrap items-baseline gap-2.5">
          <h1 className="text-[19px] leading-tight font-semibold tracking-[-0.02em] text-foreground sm:text-[22px] lg:text-[24px]">
            {headingLabel}
          </h1>
          {isPastDay && (
            <span className="rounded-md border border-border bg-card px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
              Past day
            </span>
          )}
        </div>

        {headerControls && (
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {headerControls}
          </div>
        )}
      </div>

      {/* Compact phone summary — one card keeps the composer close to the
          fold while preserving the cash-box hero + three P&L figures. */}
      <div className="mt-2.5 flex flex-col gap-2 lg:hidden">
        <div className={cn(metricCardClass, "relative overflow-hidden px-3.5 py-2.5")}>
          <AccentBar tone="primary" />
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <span className={metricLabelClass}>Closing cash</span>
              <CurrencyAmount
                value={summary.closingCash}
                variant="hero"
                className={cn(
                  "mt-0.5 block text-[30px] leading-none font-semibold tracking-[-0.025em]",
                  closingTone
                )}
              />
            </div>
            {!summary.hasCashShortfall && (
              <CashForBoxPill value={summary.cashDayNet} />
            )}
          </div>

          {pouchCheckpoint && (
            <PouchCheckpointStatus
              checkpoint={pouchCheckpoint}
              onOpenReconcile={onOpenReconcile}
            />
          )}

          <div className="mt-2 grid grid-cols-3 gap-2 border-t border-border pt-2">
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                Income
              </span>
              <CurrencyAmount
                value={summary.totalIncome}
                className={cn(
                  "text-[15px] font-semibold",
                  summary.totalIncome > 0
                    ? "text-income"
                    : "text-muted-foreground"
                )}
              />
              <ModeSplitLines
                cash={summary.cashIncome}
                upi={summary.upiIncome}
                emptyLabel="No income"
              />
            </div>
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                Expenses
              </span>
              <CurrencyAmount
                value={summary.totalExpenses}
                className={cn(
                  "text-[15px] font-semibold",
                  summary.totalExpenses > 0
                    ? "text-expense"
                    : "text-muted-foreground"
                )}
              />
              <ModeSplitLines
                cash={summary.cashExpenses}
                upi={summary.upiExpenses}
                emptyLabel="No expenses"
              />
            </div>
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                Day net
              </span>
              <span
                className={cn(
                  "inline-flex min-w-0 items-center gap-0.5 text-[15px] font-semibold",
                  summary.dayNet < 0 ? "text-expense" : "text-foreground"
                )}
              >
                <FlowArrow value={summary.dayNet} className="size-3 shrink-0" />
                <CurrencyAmount value={summary.dayNet} signed />
              </span>
              <ModeNetLines
                cashNet={cashNet}
                upiNet={upiNet}
                hasCash={hasCashActivity}
                hasUpi={hasUpiActivity}
              />
            </div>
          </div>

          {summary.hasCashShortfall ? (
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 border-t border-border pt-1 text-xs">
              <span className="font-medium whitespace-nowrap text-expense">
                Drawer shortfall
              </span>
              <span className="text-muted-foreground/60">·</span>
              <button
                type="button"
                onClick={() => onOpenReconcile("opening")}
                className={metricLinkClass}
              >
                Set opening
              </button>
              <span className="text-muted-foreground/60">·</span>
              <button
                type="button"
                onClick={() => onOpenReconcile("added")}
                className={metricLinkClass}
              >
                Add float
              </button>
            </div>
          ) : (
            <div className="mt-1.5 flex flex-col gap-0.5 border-t border-border pt-1 text-[13px]">
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
                  <button
                    type="button"
                    onClick={() => onOpenReconcile("opening")}
                    className={cn(
                      metricLinkClass,
                      "num-tabular inline-flex items-baseline gap-1"
                    )}
                  >
                    <span>Opening</span>
                    <CurrencyAmount value={summary.openingCash} />
                  </button>
                  <span className="text-[12px] text-muted-foreground">
                    {openingOrigin}
                  </span>
                </span>
                <span className="ml-auto inline-flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenReconcile("count")}
                    className={metricLinkClass}
                  >
                    Verify pouch
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenReconcile("deposited")}
                    className={metricLinkClass}
                  >
                    Deposit →
                  </button>
                </span>
              </div>
              {adjustmentSummary && (
                <span className="num-tabular text-[11px] whitespace-nowrap text-muted-foreground">
                  {adjustmentSummary}
                </span>
              )}
            </div>
          )}
        </div>

        {!isLgUp && pouchHandoff}
      </div>

      {/* Desktop KPI Summary Cards — one hero cash box + three P&L cards. */}
      <div className="mt-3 hidden gap-3 lg:grid lg:grid-cols-[1.55fr_1fr_1fr_1fr]">
        {/* Hero: Closing cash — the pouch delta rides inside this card so the
            cash-box arithmetic can never be read apart from the cash box. */}
        <div
          className={cn(
            metricCardClass,
            "relative flex flex-col gap-1.5 overflow-hidden px-4 py-3.5"
          )}
        >
          <AccentBar tone="primary" />
          <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1.5">
            <span className={cn(metricLabelClass, "shrink-0 whitespace-nowrap")}>
              Closing cash
            </span>
            {/* Suppressed in a shortfall: the pouch pill can still read positive
                because `cashDayNet` excludes the deposit, so it would sit green
                beside a red closing figure. The footer carries the shortfall. */}
            {!summary.hasCashShortfall && (
              <CashForBoxPill value={summary.cashDayNet} />
            )}
          </div>
          <CurrencyAmount
            value={summary.closingCash}
            variant="hero"
            className={cn(
              "text-[32px] leading-none font-semibold tracking-[-0.025em]",
              closingTone
            )}
          />

          {pouchCheckpoint && (
            <PouchCheckpointStatus
              checkpoint={pouchCheckpoint}
              onOpenReconcile={onOpenReconcile}
            />
          )}

          {/* Hairline footer inside the hero: the opening the box started from
              and the deposit action on one line, the day's float/deposit on the
              next — a single wrapped line stranded `Deposit →` on its own. */}
          <div className="mt-auto flex flex-col gap-1 border-t border-border pt-2 text-xs">
            {summary.hasCashShortfall ? (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-medium whitespace-nowrap text-expense">
                  Drawer shortfall
                </span>
                <span className="text-muted-foreground/60">·</span>
                <button
                  type="button"
                  onClick={() => onOpenReconcile("opening")}
                  className={metricLinkClass}
                >
                  Set opening
                </button>
                <span className="text-muted-foreground/60">·</span>
                <button
                  type="button"
                  onClick={() => onOpenReconcile("added")}
                  className={metricLinkClass}
                >
                  Add float
                </button>
              </div>
            ) : (
              /* At `lg` the opening row is too narrow for the deposit link
                 beside it; a plain flex row wrapped it onto a line of its own.
                 The footer is a two-column grid: at `lg` the opening line spans
                 both columns so `From 12 Dec` never wraps alone, and the link
                 is pinned to column 2 of row 2 beside the adjustment text
                 (float left, link right). At `xl+` the opening span returns to
                 column 1 and the link returns to row 1 beside it, so the footer
                 stays exactly two rows at every width. */
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1">
                <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 lg:max-xl:col-span-2">
                  <button
                    type="button"
                    onClick={() => onOpenReconcile("opening")}
                    className={cn(
                      metricLinkClass,
                      "num-tabular inline-flex items-baseline gap-1"
                    )}
                  >
                    <span>Opening</span>
                    <CurrencyAmount value={summary.openingCash} />
                  </button>
                  <span className="text-[11px] text-muted-foreground">
                    {openingOrigin}
                  </span>
                </span>
                <span className="inline-flex items-center gap-2 justify-self-end lg:max-xl:col-start-2 lg:max-xl:row-start-2">
                  <button
                    type="button"
                    onClick={() => onOpenReconcile("count")}
                    className={metricLinkClass}
                  >
                    Verify pouch
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenReconcile("deposited")}
                    className={metricLinkClass}
                  >
                    Deposit →
                  </button>
                </span>
                {adjustmentSummary && (
                  <span className="num-tabular col-start-1 row-start-2 self-center text-[10px] whitespace-nowrap text-muted-foreground">
                    {adjustmentSummary}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Total income — cash + UPI */}
        <div
          className={cn(
            metricCardClass,
            "flex flex-col justify-between gap-1.5 px-4 py-3.5"
          )}
        >
          <span className={metricLabelClass}>Total income</span>
          <CurrencyAmount
            value={summary.totalIncome}
            className={cn(
              "text-[22px] leading-none font-semibold tracking-[-0.02em]",
              summary.totalIncome > 0 ? "text-income" : "text-muted-foreground"
            )}
          />
          <span className={metricHelpClass}>
            <ChannelSubline segments={incomePair} fallback={incomeSubline} />
          </span>
        </div>

        {/* Total expenses — cash + UPI */}
        <div
          className={cn(
            metricCardClass,
            "flex flex-col justify-between gap-1.5 px-4 py-3.5"
          )}
        >
          <span className={metricLabelClass}>Total expenses</span>
          <CurrencyAmount
            value={summary.totalExpenses}
            className={cn(
              "text-[22px] leading-none font-semibold tracking-[-0.02em]",
              summary.totalExpenses > 0
                ? "text-expense"
                : "text-muted-foreground"
            )}
          />
          <span className={metricHelpClass}>
            <ChannelSubline segments={expensePair} fallback={expenseSubline} />
          </span>
        </div>

        {/* Day Net — full business flow, both channels */}
        <div
          className={cn(
            metricCardClass,
            "flex flex-col justify-between gap-1.5 px-4 py-3.5"
          )}
        >
          <span className={metricLabelClass}>
            {isViewingToday ? "Today’s net" : "Day net"}
          </span>
          <span
            className={cn(
              "inline-flex items-center gap-1 text-[22px] leading-none font-semibold tracking-[-0.02em]",
              summary.dayNet < 0 ? "text-expense" : "text-foreground"
            )}
          >
            <FlowArrow value={summary.dayNet} className="size-4 shrink-0" />
            <CurrencyAmount value={summary.dayNet} signed />
          </span>
          <span className={metricHelpClass}>
            <ChannelSubline segments={dayNetPair} fallback={dayNetSubline} />
          </span>
        </div>
      </div>

      {/* Desktop pouch handoff strip sits directly under the 4-card KPI strip.
          The mobile instance renders earlier (under the Closing Cash hero). */}
      {isLgUp && pouchHandoff}
    </section>
  );
}
