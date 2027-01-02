"use client";

import * as React from "react";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { cn } from "cn";
import { CurrencyAmount } from "@/components/CurrencyAmount";
import { formatDisplayDate, formatINR, formatShortDate } from "@/lib/format";
import type { PouchCheckpoint } from "@/lib/pouch-checkpoint";
import { isPouchVerificationDue } from "@/lib/pouch-verify";
import type { PriorMonthBagState } from "@/lib/prior-month-bag";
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
  /** Read-only prior-month pouch pill (continuous and monthly-reset boxes). */
  priorMonthBag?: PriorMonthBagState | null;
  /** Jump to the prior month's end date to settle the carried bag. */
  onJumpToDate?: (date: string) => void;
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

const metricLinkClass =
  "inline-flex min-h-10 items-center whitespace-nowrap font-medium text-primary hover:underline hover:underline-offset-2 sm:min-h-0";

const metricPendingPouchClass =
  "num-tabular inline-flex min-h-10 items-center gap-1 whitespace-nowrap rounded-full border border-udhari/30 bg-udhari-soft/60 px-2 py-0.5 font-medium text-udhari transition-colors hover:bg-udhari-soft sm:min-h-0";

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

const mobileActionButtonClass =
  "inline-flex min-h-[44px] w-full items-center justify-center gap-1 rounded-xl border border-border bg-surface-warm/60 px-3 text-[13px] font-medium whitespace-nowrap text-foreground transition-colors hover:bg-muted active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/15 motion-reduce:transition-none motion-reduce:active:scale-100";

/**
 * Tonal cash-box delta pill for the phone Slice-style hero:
 * `↑ Box cash +₹X today` / `↓ Box cash −₹X today` (omitting `today` on a past
 * day), or `Box unchanged today` when the physical cash box did not move.
 */
function MobileTodayDeltaPill({
  value,
  isViewingToday,
}: {
  value: number;
  isViewingToday: boolean;
}) {
  if (value === 0) {
    return (
      <span className="mt-2.5 inline-flex min-h-[28px] items-center rounded-full border border-border bg-muted px-2.5 py-1 text-[12px] leading-none font-medium text-muted-foreground">
        Box unchanged{isViewingToday ? " today" : ""}
      </span>
    );
  }
  const isUp = value > 0;
  return (
    <span
      className={cn(
        "mt-2.5 inline-flex min-h-[28px] items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] leading-none font-semibold",
        isUp
          ? "border-income/30 bg-income-soft text-income"
          : "border-expense/30 bg-expense-soft text-expense"
      )}
    >
      {isUp ? (
        <ArrowUpRight className="size-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
      ) : (
        <ArrowDownRight className="size-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
      )}
      <span className="num-tabular inline-flex items-baseline gap-1">
        <span className="font-medium">Box cash</span>
        <CurrencyAmount value={value} signed />
        {isViewingToday && <span className="font-medium">today</span>}
      </span>
    </span>
  );
}

/**
 * Side-by-side phone P&L card (`Income · जमा` / `Expenses · खर्च`) with a
 * clean Cash/UPI split sub-line.
 */
function MobileFlowStatCard({
  label,
  marathi,
  tone,
  total,
  cash,
  upi,
  emptyLabel,
}: {
  label: string;
  marathi: string;
  tone: "income" | "expense";
  total: number;
  cash: number;
  upi: number;
  emptyLabel: string;
}) {
  const isIncome = tone === "income";
  return (
    <div className="min-w-0 rounded-2xl border border-border bg-card p-3.5 shadow-[0_1px_2px_rgba(22,22,20,0.03)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
      <div className="flex min-w-0 items-center gap-1.5">
        <span
          aria-hidden="true"
          className={cn(
            "size-1.5 shrink-0 rounded-full",
            isIncome ? "bg-income" : "bg-expense"
          )}
        />
        <span className="text-[11px] leading-none font-semibold tracking-[0.06em] text-muted-foreground uppercase">
          {label}
        </span>
        <span className="marathi-cue text-[11px] leading-none text-muted-foreground">
          · {marathi}
        </span>
      </div>
      <CurrencyAmount
        value={total}
        className={cn(
          "mt-2.5 text-[22px] leading-none font-semibold tracking-[-0.02em]",
          total > 0
            ? isIncome
              ? "text-income"
              : "text-expense"
            : "text-muted-foreground"
        )}
      />
      <div className="mt-2 text-[11px] leading-tight text-muted-foreground">
        <ModeSplitLines cash={cash} upi={upi} emptyLabel={emptyLabel} />
      </div>
    </div>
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
 * Desktop ticker-bar delta pill: `Box cash +₹X today` / `Box cash −₹X today`
 * (omitting `today` on past days), or `Box unchanged` when the box did not move.
 */
function TickerBoxCashPill({
  value,
  isViewingToday,
}: {
  value: number;
  isViewingToday: boolean;
}) {
  if (value === 0) {
    return (
      <span className="inline-flex items-center rounded-full border border-border bg-muted px-2 py-0.5 text-[10.5px] leading-none font-medium text-muted-foreground">
        Box unchanged{isViewingToday ? " today" : ""}
      </span>
    );
  }
  const isUp = value > 0;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] leading-none font-semibold",
        isUp
          ? "border-income/30 bg-income-soft text-income"
          : "border-expense/30 bg-expense-soft text-expense"
      )}
    >
      {isUp ? (
        <ArrowUpRight
          className="size-3 shrink-0"
          strokeWidth={2}
          aria-hidden="true"
        />
      ) : (
        <ArrowDownRight
          className="size-3 shrink-0"
          strokeWidth={2}
          aria-hidden="true"
        />
      )}
      <span className="num-tabular inline-flex items-baseline gap-1">
        <span className="font-medium">Box cash</span>
        <CurrencyAmount value={value} signed />
        {isViewingToday && <span className="font-medium">today</span>}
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
  centered = false,
  compact = false,
}: {
  checkpoint: PouchCheckpoint;
  onOpenReconcile: (focusField: "count") => void;
  /** `<sm` Slice hero variant: centered, pill-shaped status matching the delta pill. */
  centered?: boolean;
  /** Desktop ticker-bar variant: compact pill that rides beside the hero figure. */
  compact?: boolean;
}) {
  const newCashTone =
    checkpoint.newCashSince > 0
      ? "text-income"
      : checkpoint.newCashSince < 0
        ? "text-expense"
        : "text-muted-foreground";
  if (compact) {
    return (
      <button
        type="button"
        onClick={() => onOpenReconcile("count")}
        title={
          checkpoint.isSameDay
            ? `Verified today: ${formatINR(checkpoint.verifiedAmount)}`
            : `Bundled ${formatShortDate(checkpoint.verifiedDate)}: ${formatINR(checkpoint.verifiedAmount)} · New (${checkpoint.daysSince}d): ${formatINR(checkpoint.newCashSince, { signed: true })}`
        }
        className="num-tabular inline-flex min-w-0 max-w-full flex-wrap items-center gap-x-1 gap-y-0.5 rounded-full border border-border/70 bg-card/70 px-2.5 py-1 text-[10.5px] leading-none font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:bg-primary-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/15 motion-reduce:transition-none"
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
            <span className="whitespace-nowrap">
              Bundled {formatShortDate(checkpoint.verifiedDate)}
            </span>
            <span aria-hidden="true" className="text-muted-foreground/60">
              ·
            </span>
            <span className="whitespace-nowrap">
              New ({checkpoint.daysSince}d){" "}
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
  return (
    <button
      type="button"
      onClick={() => onOpenReconcile("count")}
      className={cn(
        "num-tabular flex min-w-0 flex-wrap items-center gap-x-1 gap-y-0.5 text-[11px] leading-tight text-muted-foreground transition-colors hover:border-primary/40 hover:bg-primary-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/15 motion-reduce:transition-none",
        centered
          ? "mx-auto min-h-[40px] w-fit max-w-full items-center justify-center gap-x-1.5 rounded-full border border-border/70 bg-surface-warm/80 px-3 py-1.5 text-center"
          : "min-h-[44px] w-full rounded-md border border-border bg-surface-warm px-2 py-1 text-left sm:min-h-0"
      )}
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

/**
 * Calm amber pill showing the prior month's un-settled pouch alongside this
 * month's cash. Vanishes automatically when the prior pouch settles to ₹0
 * (or below).
 */
function PriorMonthBagPill({
  bag,
  onJumpToDate,
  compact = false,
}: {
  bag: PriorMonthBagState;
  onJumpToDate?: (date: string) => void;
  compact?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-xl border border-udhari/35 bg-udhari-soft/45 px-3 py-2 text-left",
        compact && "py-1.5"
      )}
    >
      <div className="min-w-0">
        <p
          className={cn(
            "num-tabular leading-tight font-semibold text-udhari",
            compact ? "text-[11px]" : "text-[12px]"
          )}
        >
          {bag.prevMonthShort} pouch open: {formatINR(bag.priorBagAmount)}
        </p>
        <p className="num-tabular mt-0.5 text-[11px] leading-tight text-muted-foreground">
          {bag.isSeparatePouch ? (
            "Separate physical pouch · Auto-hides at ₹0"
          ) : (
            <>
              {bag.thisMonthShort} pure cash:{" "}
              {formatINR(bag.thisMonthPureCash, { signed: true })}
            </>
          )}
        </p>
      </div>
      {onJumpToDate && (
        <button
          type="button"
          onClick={() => onJumpToDate(bag.settleDate)}
          className="num-tabular inline-flex min-h-[36px] shrink-0 items-center rounded-full border border-udhari/35 bg-card/70 px-3 text-[11.5px] leading-none font-medium whitespace-nowrap text-udhari transition-colors hover:bg-udhari-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/15 motion-reduce:transition-none"
        >
          Settle {bag.settleDateLabel} →
        </button>
      )}
    </div>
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
  priorMonthBag,
  onJumpToDate,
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

  const pouchVerifyDue = isPouchVerificationDue(pouchCheckpoint ?? null, 10);
  const pouchVerifyLabel =
    pouchVerifyDue && pouchCheckpoint
      ? `Verify pouch · ${pouchCheckpoint.daysSince}d`
      : "Verify pouch";
  const pouchVerifyClass = pouchVerifyDue
    ? metricPendingPouchClass
    : metricLinkClass;
  const mobileVerifyButtonClass = pouchVerifyDue
    ? cn(
        mobileActionButtonClass,
        "border-udhari/30 bg-udhari-soft/60 text-udhari hover:bg-udhari-soft"
      )
    : mobileActionButtonClass;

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
    summary.cashIncome > 0 ||
    summary.cashExpenses > 0 ||
    summary.upiChangeReimbursed > 0;
  const hasUpiActivity =
    summary.upiIncome > 0 ||
    summary.upiExpenses > 0 ||
    summary.upiChangeReimbursed > 0;

  // Channel nets for the `Day net` sub-line: `cashDayNet` and `upiNet` already
  // include any change reimbursed via GPay on cash income, so the two channels
  // foot exactly to `Day net`.
  const cashNet = summary.cashDayNet;
  const upiNet = summary.upiNet;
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

  // In `monthly-reset` mode the hero is this month's own pouch cash (opened at
  // ₹0), while the prior month sits in a separate physical pouch in the pill.
  const separatePouchLabel =
    priorMonthBag?.isSeparatePouch
      ? `${priorMonthBag.thisMonthShort} Cash in Box`
      : null;

  return (
    <section
      aria-label="Daily cash overview"
      className="px-4 pt-4 pb-3 sm:px-6 sm:pt-5 sm:pb-3.5"
    >
      {/* Title row — the day, then the page's own ledger controls on one line.
          Below `lg` the view switcher drops out (the card carries its own
          3-tab bar), leaving the compact mode filter beside a smaller heading. */}
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-x-3 sm:gap-y-2">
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
          <div className="flex w-full shrink-0 flex-wrap items-center justify-between gap-2 sm:w-auto sm:justify-start">
            {headerControls}
          </div>
        )}
      </div>

      {/* Phone (<sm) Slice-style home: centered Closing Cash hero with a
          tonal cash-box delta pill + cash-in/out proof, a tidy Opening edit
          row and 44px Verify/Deposit buttons, above two calm side-by-side
          Income / Expenses stat cards and a compact Day Business Net strip. */}
      <div className="mt-3 flex flex-col gap-3 sm:hidden">
        <div className="rounded-2xl border border-border bg-card px-4 pt-3.5 pb-3 shadow-[0_1px_2px_rgba(22,22,20,0.035)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
          <div className="flex flex-col items-center text-center">
            <span className="text-[11px] leading-none font-semibold tracking-[0.08em] text-muted-foreground uppercase">
              {separatePouchLabel ?? "Closing cash in box"}
            </span>
            <CurrencyAmount
              value={summary.closingCash}
              variant="hero"
              className={cn(
                "mt-2.5 text-[36px] leading-none font-semibold tracking-[-0.03em] tabular-nums",
                closingTone
              )}
            />
            <MobileTodayDeltaPill
              value={summary.cashDayNet}
              isViewingToday={isViewingToday}
            />
            {(summary.cashIncome > 0 ||
              summary.cashExpenses > 0 ||
              summary.upiChangeReimbursed > 0) && (
              <p className="num-tabular mt-1.5 text-[11px] leading-tight text-muted-foreground">
                Cash in{" "}
                <span className="font-medium text-foreground">
                  {formatINR(summary.cashIncome)}
                </span>
                {summary.upiChangeReimbursed > 0 && (
                  <>
                    {" "}
                    <span aria-hidden="true">+</span> Change{" "}
                    <span className="font-medium text-foreground">
                      {formatINR(summary.upiChangeReimbursed)}
                    </span>
                  </>
                )}{" "}
                <span aria-hidden="true">−</span> Cash out{" "}
                <span className="font-medium text-foreground">
                  {formatINR(summary.cashExpenses)}
                </span>
              </p>
            )}
            {pouchCheckpoint && (
              <div className="mt-2.5 w-full">
                <PouchCheckpointStatus
                  checkpoint={pouchCheckpoint}
                  onOpenReconcile={onOpenReconcile}
                  centered
                />
              </div>
            )}
            {priorMonthBag && (
              <div className="mt-2.5 w-full">
                <PriorMonthBagPill
                  bag={priorMonthBag}
                  onJumpToDate={onJumpToDate}
                />
              </div>
            )}
          </div>

          {summary.hasCashShortfall ? (
            <div className="mt-3 border-t border-border/70 pt-2.5">
              <p className="text-center text-[12px] leading-tight font-medium text-expense">
                Drawer shortfall
              </p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onOpenReconcile("opening")}
                  className={mobileActionButtonClass}
                >
                  Set opening
                </button>
                <button
                  type="button"
                  onClick={() => onOpenReconcile("added")}
                  className={mobileActionButtonClass}
                >
                  Add float
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-3 border-t border-border/70 pt-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[13px] leading-tight font-medium text-foreground">
                    Opening
                  </p>
                  <p className="num-tabular mt-0.5 truncate text-[11px] leading-tight text-muted-foreground">
                    {openingOrigin}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenReconcile("opening")}
                  aria-label={`Edit opening cash ${formatINR(summary.openingCash)} (${openingOrigin})`}
                  className="num-tabular inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-border bg-surface-warm/60 px-2.5 py-1 text-[13px] font-medium text-foreground transition-colors hover:bg-muted active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/15 motion-reduce:transition-none motion-reduce:active:scale-100"
                >
                  <CurrencyAmount value={summary.openingCash} className="font-semibold" />
                  <span className="rounded-full bg-primary-soft px-1.5 py-0.5 text-[10px] leading-none font-medium text-muted-foreground">
                    Edit
                  </span>
                </button>
              </div>
              {adjustmentSummary && (
                <p className="num-tabular mt-1.5 text-[11px] leading-tight text-muted-foreground">
                  {adjustmentSummary}
                </p>
              )}
              <div className="mt-2.5 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onOpenReconcile("count")}
                  className={mobileVerifyButtonClass}
                >
                  {pouchVerifyLabel}
                </button>
                <button
                  type="button"
                  onClick={() => onOpenReconcile("deposited")}
                  className={mobileActionButtonClass}
                >
                  Deposit →
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <MobileFlowStatCard
            label="Income"
            marathi="जमा"
            tone="income"
            total={summary.totalIncome}
            cash={summary.cashIncome}
            upi={summary.upiIncome}
            emptyLabel="No income yet"
          />
          <MobileFlowStatCard
            label="Expenses"
            marathi="खर्च"
            tone="expense"
            total={summary.totalExpenses}
            cash={summary.cashExpenses}
            upi={summary.upiExpenses}
            emptyLabel="No expenses yet"
          />
        </div>

        <div className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-card px-3.5 py-3 shadow-[0_1px_2px_rgba(22,22,20,0.03)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
          <div className="min-w-0">
            <p className="text-[12px] leading-tight font-medium text-foreground">
              {isViewingToday ? "Today’s Business Net" : "Day Business Net"}
            </p>
            <p className="mt-1 text-[11px] leading-tight text-muted-foreground">
              {hasCashActivity && hasUpiActivity
                ? "Cash + UPI combined"
                : dayNetSubline}
            </p>
          </div>
          <CurrencyAmount
            value={summary.dayNet}
            signed
            className={cn(
              "shrink-0 text-[18px] leading-none font-semibold tracking-[-0.02em]",
              summary.dayNet > 0
                ? "text-income"
                : summary.dayNet < 0
                  ? "text-expense"
                  : "text-muted-foreground"
            )}
          />
        </div>
      </div>

      {/* Compact tablet summary (sm–<lg) — unchanged desktop/tablet card. */}
      <div className="mt-2.5 flex flex-col gap-2 lg:hidden">
        <div className="relative hidden overflow-hidden rounded-xl border border-border bg-card px-4 py-3.5 shadow-[0_1px_2px_rgba(22,22,20,0.035)] sm:block dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <span className={metricLabelClass}>
                {separatePouchLabel ?? "Closing cash"}
              </span>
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

          <div className="mt-3 grid grid-cols-3 gap-2 border-t border-border/70 pt-3">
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
            <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 border-t border-border/70 pt-2 text-xs">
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
            <div className="mt-2 flex flex-col gap-0.5 border-t border-border/70 pt-2 text-[13px]">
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
                    className={pouchVerifyClass}
                  >
                    {pouchVerifyLabel}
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

      {/* Desktop Treasury Ticker — one slim hairline bar: the warm cash-box
          hero, three inline hairline-divided P&L cells, and a compact action
          cluster. Desktop pouch handoff lives in `CashbookPeopleRail` beside
          the ledger, so no handoff strip renders below this bar at `lg:`+. */}
      <div className="mt-3 hidden overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(22,22,20,0.035)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] lg:grid lg:grid-cols-[minmax(0,1.45fr)_minmax(0,0.8fr)_minmax(0,0.8fr)_minmax(0,0.8fr)_auto] lg:divide-x lg:divide-border/70">
        {/* Cell 1: Closing cash hero — the pouch delta and checkpoint pill ride
            inside this cell so the cash-box arithmetic never reads apart. */}
        <div className="flex min-w-0 flex-col justify-center gap-1.5 bg-surface-warm/65 px-4 py-3 dark:bg-surface-warm/40">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span className={cn(metricLabelClass, "shrink-0 whitespace-nowrap")}>
              {separatePouchLabel ?? "Closing cash"}
            </span>
            {!summary.hasCashShortfall && (
              <TickerBoxCashPill
                value={summary.cashDayNet}
                isViewingToday={isViewingToday}
              />
            )}
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
            <CurrencyAmount
              value={summary.closingCash}
              variant="hero"
              className={cn(
                "text-[26px] leading-none font-semibold tracking-[-0.03em]",
                closingTone
              )}
            />
            {pouchCheckpoint && (
              <PouchCheckpointStatus
                checkpoint={pouchCheckpoint}
                onOpenReconcile={onOpenReconcile}
                compact
              />
            )}
          </div>
          {summary.hasCashShortfall ? (
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10.5px] leading-tight">
              <span className="font-medium whitespace-nowrap text-expense">
                Drawer shortfall
              </span>
              <span aria-hidden="true" className="text-muted-foreground/60">
                ·
              </span>
              <button
                type="button"
                onClick={() => onOpenReconcile("opening")}
                className="font-medium text-primary hover:underline hover:underline-offset-2"
              >
                Set opening
              </button>
              <span aria-hidden="true" className="text-muted-foreground/60">
                ·
              </span>
              <button
                type="button"
                onClick={() => onOpenReconcile("added")}
                className="font-medium text-primary hover:underline hover:underline-offset-2"
              >
                Add float
              </button>
            </div>
          ) : summary.cashIncome > 0 ||
            summary.cashExpenses > 0 ||
            summary.upiChangeReimbursed > 0 ? (
            <p className="num-tabular text-[10.5px] leading-tight text-muted-foreground">
              Cash in{" "}
              <span className="font-medium text-foreground">
                {formatINR(summary.cashIncome)}
              </span>
              {summary.upiChangeReimbursed > 0 && (
                <>
                  {" "}
                  <span aria-hidden="true">+</span> Change{" "}
                  <span className="font-medium text-foreground">
                    {formatINR(summary.upiChangeReimbursed)}
                  </span>
                </>
              )}{" "}
              <span aria-hidden="true">−</span> Cash out{" "}
              <span className="font-medium text-foreground">
                {formatINR(summary.cashExpenses)}
              </span>
            </p>
          ) : null}
          {priorMonthBag && (
            <PriorMonthBagPill
              bag={priorMonthBag}
              onJumpToDate={onJumpToDate}
              compact
            />
          )}
        </div>

        {/* Income — cash + UPI */}
        <div className="flex min-w-0 flex-col justify-center gap-1 px-3.5 py-3">
          <span className={metricLabelClass}>Income</span>
          <CurrencyAmount
            value={summary.totalIncome}
            className={cn(
              "text-[18px] leading-none font-semibold tracking-[-0.02em]",
              summary.totalIncome > 0 ? "text-income" : "text-muted-foreground"
            )}
          />
          <span className={metricHelpClass}>
            <ChannelSubline segments={incomePair} fallback={incomeSubline} />
          </span>
        </div>

        {/* Expenses — cash + UPI */}
        <div className="flex min-w-0 flex-col justify-center gap-1 px-3.5 py-3">
          <span className={metricLabelClass}>Expenses</span>
          <CurrencyAmount
            value={summary.totalExpenses}
            className={cn(
              "text-[18px] leading-none font-semibold tracking-[-0.02em]",
              summary.totalExpenses > 0
                ? "text-expense"
                : "text-muted-foreground"
            )}
          />
          <span className={metricHelpClass}>
            <ChannelSubline segments={expensePair} fallback={expenseSubline} />
          </span>
        </div>

        {/* Day net — full business flow, both channels */}
        <div className="flex min-w-0 flex-col justify-center gap-1 px-3.5 py-3">
          <span className={metricLabelClass}>
            {isViewingToday ? "Today’s net" : "Day net"}
          </span>
          <span
            className={cn(
              "inline-flex items-center gap-1 text-[18px] leading-none font-semibold tracking-[-0.02em]",
              summary.dayNet < 0 ? "text-expense" : "text-foreground"
            )}
          >
            <FlowArrow value={summary.dayNet} className="size-3.5 shrink-0" />
            <CurrencyAmount value={summary.dayNet} signed />
          </span>
          <span className={metricHelpClass}>
            <ChannelSubline segments={dayNetPair} fallback={dayNetSubline} />
          </span>
        </div>

        {/* Actions — opening, pouch verify, deposit */}
        <div className="flex min-w-0 flex-col items-start justify-center gap-1.5 px-4 py-3 lg:items-end">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5 lg:justify-end">
            <button
              type="button"
              onClick={() => onOpenReconcile("opening")}
              aria-label={`Edit opening cash ${formatINR(summary.openingCash)} (${openingOrigin})`}
              className="num-tabular inline-flex items-baseline gap-1 text-[11.5px] font-medium whitespace-nowrap text-primary hover:underline hover:underline-offset-2"
            >
              <span>Opening</span>
              <CurrencyAmount
                value={summary.openingCash}
                className="font-semibold text-foreground"
              />
            </button>
            <span className="text-[10.5px] whitespace-nowrap text-muted-foreground">
              {openingOrigin}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 lg:justify-end">
            <button
              type="button"
              onClick={() => onOpenReconcile("count")}
              className={cn(
                "inline-flex min-h-6 items-center justify-center rounded-lg border px-2.5 py-1 text-[11px] leading-none font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/15 motion-reduce:transition-none",
                pouchVerifyDue
                  ? "border-udhari/40 bg-udhari-soft/70 text-udhari hover:bg-udhari-soft"
                  : "border-border bg-card text-body-ink hover:border-primary/40 hover:bg-primary-soft hover:text-primary"
              )}
            >
              {pouchVerifyLabel}
            </button>
            <button
              type="button"
              onClick={() => onOpenReconcile("deposited")}
              className="inline-flex min-h-6 items-center justify-center rounded-lg border border-border bg-card px-2.5 py-1 text-[11px] leading-none font-medium whitespace-nowrap text-body-ink transition-colors hover:border-primary/40 hover:bg-primary-soft hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/15 motion-reduce:transition-none"
            >
              Deposit →
            </button>
          </div>
          {adjustmentSummary && (
            <span className="num-tabular text-[10px] leading-none whitespace-nowrap text-muted-foreground">
              {adjustmentSummary}
            </span>
          )}
        </div>
      </div>
    </section>
  );
}
