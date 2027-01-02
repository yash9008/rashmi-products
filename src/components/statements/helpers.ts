import type {
  AccrualExpenseAdjustment,
  CustomerChannel,
  DayRecord,
  DaySummary,
  GroupedTotal,
  MonthlyStatement,
  UdhariOrder,
} from "@/types/ledger";
import type { UdhariPaymentMonthAttribution } from "@/lib/udhari";
import {
  CHANNEL_LABELS,
  resolvePartyChannel,
  toPaise,
} from "@/lib/party-channels";
import {
  formatCompactRangeLabel,
  formatINR,
  formatMonthNameShort,
  formatShortDate,
  getDefaultEntryLabel,
  getYearMonth,
  parseISODate,
} from "@/lib/format";
import { getCashBoxChangeOffset } from "@/lib/cash-profiles";

/**
 * Shared types + pure derived-series helpers for the Statements surface.
 * Everything here is presentation math over fields the statement already
 * carries — no accounting rules live in this file (see
 * `src/lib/accounting.ts` `buildStatementRange`).
 */

export type ChannelScope = "all" | "cash" | "upi";
export type StatementChartMode = "flow" | "cumulative" | "dailyNet";
export type TableFilter = "recorded" | "all" | "exceptions";

export const BREAKDOWN_LIMIT = 6;

/** UPI-Out fill shared by Daily Flow stack, legend, KPI micro-bar and
 *  expense breakdown segments (identical in both themes, everywhere). */
export const UPI_OUT_SEGMENT_CLASS = "border border-expense bg-expense/85 dark:bg-expense/40";

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

/* ------------------------- Scoped day figures ------------------------- */
/* Verbatim semantics from the former MonthlyStatementView helpers. */

export function scopedIncome(day: DaySummary, scope: ChannelScope): number {
  if (scope === "cash") return day.cashIncome;
  if (scope === "upi") return day.upiIncome;
  return day.totalIncome;
}

export function scopedExpenses(day: DaySummary, scope: ChannelScope): number {
  if (scope === "cash") return day.cashExpenses;
  if (scope === "upi") return day.upiExpenses;
  return day.totalExpenses;
}

export function scopedNet(day: DaySummary, scope: ChannelScope): number {
  if (scope === "cash") return day.cashDayNet;
  if (scope === "upi") return day.upiNet;
  return day.dayNet;
}

export function scopedEntryCount(
  day: DaySummary,
  scope: ChannelScope
): number {
  if (scope === "cash") return day.cashIncomeCount + day.cashExpenseCount;
  if (scope === "upi") return day.upiIncomeCount + day.upiExpenseCount;
  return day.incomeCount + day.expenseCount;
}

export function dayHasRecordedRow(day: DaySummary): boolean {
  return (
    day.incomeCount > 0 ||
    day.expenseCount > 0 ||
    day.cashAdded > 0 ||
    day.cashDeposited > 0 ||
    day.openingSource === "manual" ||
    day.actualCashCount !== null
  );
}

export function dayIsException(day: DaySummary): boolean {
  return (
    (day.countVariance !== null && day.countVariance !== 0) ||
    day.hasCashShortfall ||
    day.cashAdded > 0 ||
    day.dayNet < 0
  );
}

/** Period totals for one channel scope (former parent `scoped` memo). */
export function scopedTotals(
  statement: MonthlyStatement,
  scope: ChannelScope
): {
  inflow: number;
  outflow: number;
  net: number;
  activeDays: number;
  upiChangeReimbursed: number;
} {
  if (scope === "cash") {
    return {
      inflow: statement.cashIncome,
      outflow: statement.cashExpenses,
      net: statement.cashNet,
      activeDays: statement.days.filter(
        (d) => d.cashIncomeCount + d.cashExpenseCount > 0
      ).length,
      upiChangeReimbursed: statement.totalUpiChangeReimbursed,
    };
  }
  if (scope === "upi") {
    return {
      inflow: statement.upiIncome,
      outflow: statement.upiExpenses,
      net: statement.upiNet,
      activeDays: statement.days.filter(
        (d) =>
          d.upiIncomeCount + d.upiExpenseCount > 0 ||
          d.upiChangeReimbursed > 0
      ).length,
      upiChangeReimbursed: statement.totalUpiChangeReimbursed,
    };
  }
  return {
    inflow: statement.totalIncome,
    outflow: statement.totalExpenses,
    net: statement.netProfit,
    activeDays: statement.activeDaysCount,
    upiChangeReimbursed: statement.totalUpiChangeReimbursed,
  };
}

/* ------------------------------ Breakdowns ----------------------------- */

export function channelLabel(row: GroupedTotal, scope: ChannelScope): string {
  if (scope === "cash") return "Cash";
  if (scope === "upi") return "UPI";
  const parts: string[] = [];
  if (row.cashTotal > 0) parts.push("Cash");
  if (row.upiTotal > 0) parts.push("UPI");
  if ((row.udhariTotal ?? 0) > 0) parts.push("Udhari");
  if (parts.length === 0) return "Cash";
  return parts.join(" + ");
}

/** True when a row's money came exclusively from Udhari billing. */
export function isUdhariOnlyRow(
  row: Pick<GroupedTotal, "cashTotal" | "upiTotal"> & { udhariTotal?: number },
  scope: ChannelScope
): boolean {
  return (
    scope === "all" &&
    (row.udhariTotal ?? 0) > 0 &&
    row.cashTotal <= 0 &&
    row.upiTotal <= 0
  );
}

export function scopedBreakdown(
  rows: GroupedTotal[],
  scope: ChannelScope,
  total: number
): GroupedTotal[] {
  const projected =
    scope === "all"
      ? rows
      : rows
          .map((row) => ({
            ...row,
            total: scope === "cash" ? row.cashTotal : row.upiTotal,
          }))
          .filter((row) => row.total > 0);

  return projected
    .map((row) => ({
      ...row,
      // True 1-decimal rounding (may sum to 99.9/100.1 — footnoted in UI).
      sharePercent:
        total > 0 ? Math.round((row.total / total) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
}

/* ---------------------- Wholesale / Direct channel split ---------------------- */

export interface PartyChannelRow extends GroupedTotal {
  /** Derived label only — never written back onto the accounting row. */
  channel: CustomerChannel;
}

/**
 * Tag each income party row (as produced by `computeMonthlyStatement` →
 * `incomeByParty`, optionally already projected by `scopedBreakdown`) with its
 * derived channel. Amounts are copied verbatim; nothing is recalculated.
 */
export function deriveIncomeChannelRows(
  rows: GroupedTotal[],
  partyChannels?: Record<string, CustomerChannel> | null,
  udhariPartyKeys?: Iterable<string> | null
): PartyChannelRow[] {
  return rows.map((row) => ({
    ...row,
    channel: resolvePartyChannel(row.name, partyChannels, udhariPartyKeys),
  }));
}

export interface ChannelBucket {
  channel: CustomerChannel;
  /** UI label: `Shop` for wholesale, `Direct` for direct. */
  label: string;
  total: number;
  /** Exact integer paise — conservation must be checked on this field. */
  totalPaise: number;
  count: number;
  sharePercent: number;
}

export interface IncomeChannelSplit {
  wholesale: ChannelBucket;
  direct: ChannelBucket;
  /** Rupee total of both buckets (= scoped income of the rows passed in). */
  total: number;
  totalPaise: number;
  /** The same rows, tagged with `channel`, sorted exactly as the input. */
  rows: PartyChannelRow[];
}

/**
 * Wholesale/direct split of a scoped income breakdown.
 *
 * Summed in integer paise, so `wholesale.totalPaise + direct.totalPaise ===
 * totalPaise` holds exactly (no float drift, no rounding leftovers) for any
 * mix of Cash/UPI/Udhari-linked/Walk-in rows. Shares are presentation-only
 * 1-decimal values of the split total.
 */
export function computeIncomeChannelSplit(
  rows: GroupedTotal[],
  partyChannels?: Record<string, CustomerChannel> | null,
  udhariPartyKeys?: Iterable<string> | null
): IncomeChannelSplit {
  const channelRows = deriveIncomeChannelRows(
    rows,
    partyChannels,
    udhariPartyKeys
  );
  let wholesalePaise = 0;
  let directPaise = 0;
  let wholesaleCount = 0;
  let directCount = 0;

  for (const row of channelRows) {
    const paise = toPaise(row.total);
    if (row.channel === "wholesale") {
      wholesalePaise += paise;
      wholesaleCount += row.count;
    } else {
      directPaise += paise;
      directCount += row.count;
    }
  }

  const totalPaise = wholesalePaise + directPaise;
  const total = totalPaise / 100;

  return {
    wholesale: {
      channel: "wholesale",
      label: CHANNEL_LABELS.wholesale,
      total: wholesalePaise / 100,
      totalPaise: wholesalePaise,
      count: wholesaleCount,
      sharePercent: safeSharePercent(wholesalePaise, totalPaise),
    },
    direct: {
      channel: "direct",
      label: CHANNEL_LABELS.direct,
      total: directPaise / 100,
      totalPaise: directPaise,
      count: directCount,
      sharePercent: safeSharePercent(directPaise, totalPaise),
    },
    total,
    totalPaise,
    rows: channelRows,
  };
}

/* --------------------------- Udhari activity --------------------------- */

/** True when the period moved any Udhari money in either direction. */
export function hasUdhariActivity(
  statement: Pick<
    MonthlyStatement,
    "udhariBilledThisMonth" | "linkedUdhariCollectedThisMonth"
  >
): boolean {
  return (
    statement.udhariBilledThisMonth > 0 ||
    statement.linkedUdhariCollectedThisMonth > 0
  );
}

/** Billed amount per calendar date, from the orders prop. */
export function buildBilledByDate(
  orders: Array<Pick<UdhariOrder, "date" | "amount">>
): Map<string, number> {
  const map = new Map<string, number>();
  for (const order of orders) {
    const amount = Number.isFinite(order.amount) ? order.amount : 0;
    map.set(order.date, roundMoney((map.get(order.date) ?? 0) + amount));
  }
  return map;
}

export interface LinkedCollectedByDate {
  total: number;
  cash: number;
  upi: number;
}

/**
 * Linked Udhari collections per date, walked from the ledger entries —
 * exactly the entries `earnedProfit` reverses (income entries carrying a
 * `udhariPaymentId`), split by entry mode so the earned-income split below
 * can subtract each channel's collections from its own income.
 */
export function buildLinkedByDate(
  daysByDate: Record<string, Pick<DayRecord, "entries">>
): Map<string, LinkedCollectedByDate> {
  const map = new Map<string, LinkedCollectedByDate>();
  for (const [date, record] of Object.entries(daysByDate)) {
    let cash = 0;
    let upi = 0;
    for (const entry of record.entries) {
      if (entry.type !== "income" || !entry.udhariPaymentId) continue;
      const amount = Number.isFinite(entry.amount) ? entry.amount : 0;
      if (entry.mode === "upi") upi += amount;
      else cash += amount;
    }
    if (cash !== 0 || upi !== 0) {
      map.set(date, {
        cash: roundMoney(cash),
        upi: roundMoney(upi),
        total: roundMoney(cash + upi),
      });
    }
  }
  return map;
}

export interface EarnedIncomeSplit {
  /** Cash income excluding linked Udhari collections. */
  cash: number;
  /** UPI income excluding linked Udhari collections. */
  upi: number;
  /** Udhari billed in the period. */
  udhari: number;
  /** Denominator for every share: the statement's `earnedIncome`. */
  total: number;
}

/**
 * Accrual-basis income split: cash + upi + udhari-billed = earnedIncome.
 * Linked collections already sit inside cash/upi income, so each channel is
 * reduced by the collections recorded through that channel before billed is
 * added back — the same reversal `earnedProfit` performs, per channel.
 */
export function buildEarnedIncomeSplit(
  statement: Pick<
    MonthlyStatement,
    | "startDate"
    | "endDate"
    | "cashIncome"
    | "upiIncome"
    | "earnedIncome"
    | "udhariBilledThisMonth"
  >,
  daysByDate: Record<string, Pick<DayRecord, "entries">>
): EarnedIncomeSplit {
  const linkedByDate = buildLinkedByDate(daysByDate);
  let linkedCash = 0;
  let linkedUpi = 0;
  for (const [date, linked] of linkedByDate) {
    if (date < statement.startDate || date > statement.endDate) continue;
    linkedCash += linked.cash;
    linkedUpi += linked.upi;
  }
  // No clamping on the channel segments: cash + upi + billed reconstructs
  // earnedIncome by construction. Display widths/shares guard negatives via
  // `safeSharePercent` / `Math.max(0, …)` at the render sites.
  return {
    cash: roundMoney(statement.cashIncome - linkedCash),
    upi: roundMoney(statement.upiIncome - linkedUpi),
    udhari: Math.max(0, statement.udhariBilledThisMonth),
    total: statement.earnedIncome,
  };
}

/* ----------------------------- Profit bridge ---------------------------- */

export interface ProfitBridgeModel {
  cashProfit: number;
  billed: number;
  paidLinked: number;
  earnedProfit: number;
  hasUdhariActivity: boolean;
}

/**
 * Cash → Earned waterfall inputs. `paidLinked` is the entry-walked linked
 * collection (`linkedUdhariCollectedThisMonth`) — the amount `netProfit`
 * already counted and `earnedProfit` reverses — never the payments-based
 * `udhariCollectedThisMonth`.
 */
export function buildProfitBridge(
  statement: Pick<
    MonthlyStatement,
    | "netProfit"
    | "udhariBilledThisMonth"
    | "linkedUdhariCollectedThisMonth"
    | "earnedProfit"
  >
): ProfitBridgeModel {
  return {
    cashProfit: statement.netProfit,
    billed: statement.udhariBilledThisMonth,
    paidLinked: statement.linkedUdhariCollectedThisMonth,
    earnedProfit: statement.earnedProfit,
    hasUdhariActivity: hasUdhariActivity(statement),
  };
}

/* -------------------- Received-profit gap cues ------------------------- */

export type ReceivedProfitGapCueKey = "udhari" | "expense-timing";
export type ReceivedProfitGapCueTone = "udhari" | "income" | "muted";

export interface ReceivedProfitGapCue {
  key: ReceivedProfitGapCueKey;
  text: string;
  tone: ReceivedProfitGapCueTone;
}

/**
 * Plain-language lines explaining the gap between Earned Profit (accrual) and
 * Received Profit (cash). Uses the entry-walked `linkedUdhariCollectedThisMonth`
 * — never the payments-based `udhariCollectedThisMonth` — because only linked
 * entries are what `earnedProfit` reverses. Both cue deltas sum exactly to
 * `earnedProfit − netProfit`.
 */
export function buildReceivedProfitGapCues(
  statement: Pick<
    MonthlyStatement,
    | "yearMonth"
    | "startDate"
    | "endDate"
    | "udhariBilledThisMonth"
    | "linkedUdhariCollectedThisMonth"
    | "accrualExpensesExcluded"
    | "accrualExpensesIncluded"
  >
): ReceivedProfitGapCue[] {
  const cues: ReceivedProfitGapCue[] = [];
  const monthLabel =
    statement.yearMonth !== null
      ? formatMonthNameShort(statement.yearMonth)
      : formatCompactRangeLabel(statement.startDate, statement.endDate);

  const udhariDelta = roundMoney(
    statement.udhariBilledThisMonth -
      statement.linkedUdhariCollectedThisMonth
  );
  if (udhariDelta > 0) {
    cues.push({
      key: "udhari",
      text: `${formatINR(udhariDelta)} net ${monthLabel} Udhari yet to come in`,
      tone: "udhari",
    });
  } else if (udhariDelta < 0) {
    cues.push({
      key: "udhari",
      text: `Includes ${formatINR(Math.abs(udhariDelta))} more collected than billed (older dues / advances)`,
      tone: "income",
    });
  }

  const expenseTimingDelta = roundMoney(
    statement.accrualExpensesExcluded - statement.accrualExpensesIncluded
  );
  if (expenseTimingDelta > 0) {
    cues.push({
      key: "expense-timing",
      text: `${formatINR(expenseTimingDelta)} other-month expenses paid this month`,
      tone: "muted",
    });
  } else if (expenseTimingDelta < 0) {
    cues.push({
      key: "expense-timing",
      text: `${formatINR(Math.abs(expenseTimingDelta))} this month's expenses paid in another month`,
      tone: "muted",
    });
  }

  return cues;
}

/* ------------------------- Cumulative chart series ---------------------- */

export interface CumulativePoint {
  date: string;
  /** Running scoped cash-basis net up to and including this day. */
  cashCumulative: number;
  /** Running accrual net (All Business only; `null` in Cash/UPI scope). */
  earnedCumulative: number | null;
  /** Scoped net of this single day. */
  dayScopedNet: number;
  /** Earned net of this single day (All Business only). */
  dayEarnedNet: number | null;
  /** Udhari billed on this day. */
  billed: number;
  /** Linked Udhari collected on this day. */
  linkedCollected: number;
}

type CumulativeDay = Pick<DaySummary, "date" | "dayNet" | "cashDayNet" | "upiNet">;

export interface CumulativeAccrualOptions {
  mode: "monthly" | "custom";
  yearMonth: string | null;
  /** Expenses paid inside this period but assigned to another month's P&L. */
  excludedItems: AccrualExpenseAdjustment[];
  /** Expenses paid outside this period that count in this month's P&L. */
  includedTotal: number;
}

/**
 * Per-day earned net = all-business `dayNet` (which already counts linked
 * collections as income) − linked collections that day + billed that day.
 * With no Udhari activity the earned series coincides with the cash series.
 * On monthly All-Business statements, cross-month accrual ("For month")
 * expenses are aligned so the final point always equals `earnedProfit`:
 * excluded expenses paid that day are added back, and expenses paid in
 * another month are anchored on the final point.
 * Values are never clamped: a losing period accumulates below zero.
 */
export function buildCumulativeSeries(
  days: CumulativeDay[],
  daysByDate: Record<string, Pick<DayRecord, "entries">>,
  udhariOrders: Array<Pick<UdhariOrder, "date" | "amount">>,
  scope: ChannelScope,
  accrual?: CumulativeAccrualOptions
): CumulativePoint[] {
  const billedByDate = buildBilledByDate(udhariOrders);
  const linkedByDate = buildLinkedByDate(daysByDate);
  const applyAccrual =
    scope === "all" &&
    accrual?.mode === "monthly" &&
    accrual.yearMonth !== null;

  const excludedByDate = new Map<string, number>();
  if (applyAccrual && accrual) {
    for (const item of accrual.excludedItems) {
      excludedByDate.set(
        item.paidDate,
        roundMoney((excludedByDate.get(item.paidDate) ?? 0) + item.amount)
      );
    }
  }
  const includedTotal =
    applyAccrual && accrual ? roundMoney(accrual.includedTotal) : 0;

  let cashRunning = 0;
  let earnedRunning = 0;

  const series = days.map((day) => {
    const dayScopedNet =
      scope === "cash"
        ? day.cashDayNet
        : scope === "upi"
          ? day.upiNet
          : day.dayNet;
    cashRunning = roundMoney(cashRunning + dayScopedNet);

    const billed = billedByDate.get(day.date) ?? 0;
    const linkedCollected = linkedByDate.get(day.date)?.total ?? 0;
    let dayEarnedNet: number | null = null;
    let earnedCumulative: number | null = null;
    if (scope === "all") {
      const excludedPaid = excludedByDate.get(day.date) ?? 0;
      dayEarnedNet = roundMoney(
        day.dayNet - linkedCollected + billed + excludedPaid
      );
      earnedRunning = roundMoney(earnedRunning + dayEarnedNet);
      earnedCumulative = earnedRunning;
    }

    return {
      date: day.date,
      cashCumulative: cashRunning,
      earnedCumulative,
      dayScopedNet,
      dayEarnedNet,
      billed,
      linkedCollected,
    };
  });

  if (applyAccrual && includedTotal > 0 && series.length > 0) {
    const lastIndex = series.length - 1;
    const last = series[lastIndex];
    if (last.earnedCumulative !== null && last.dayEarnedNet !== null) {
      series[lastIndex] = {
        ...last,
        dayEarnedNet: roundMoney(last.dayEarnedNet - includedTotal),
        earnedCumulative: roundMoney(last.earnedCumulative - includedTotal),
      };
    }
  }

  return series;
}

/* ------------------------------ Safe shares ----------------------------- */

/**
 * Presentation-only carried closing cash for a period with no recorded days:
 * walks the recorded days before `periodStart` applying the same opening /
 * float / deposit / actual-count chain `computeLedgerSummaries` uses, and
 * returns the last effective closing cash. Returns `null` when no recorded
 * day precedes the period, and `0` in daily-zero mode (every day re-zeros).
 * Verified against `computeMonthlyStatement(...).closingCash` in tests.
 */
export function getCarriedClosingCash(
  daysByDate: Record<string, Pick<DayRecord, "entries" | "openingCashOverride" | "cashAdded" | "cashDeposited" | "actualCashCount">>,
  periodStart: string,
  cashBoxMode: MonthlyStatement["cashBoxMode"]
): number | null {
  if (cashBoxMode === "daily-zero") return 0;
  const dates = Object.keys(daysByDate)
    .filter((date) => date < periodStart)
    .sort();
  if (dates.length === 0) return null;

  let lastClosing: number | null = null;
  let lastDate: string | null = null;
  for (const date of dates) {
    const record = daysByDate[date];
    let opening = 0;
    if (
      record.openingCashOverride !== null &&
      Number.isFinite(record.openingCashOverride)
    ) {
      opening = roundMoney(record.openingCashOverride);
    } else if (cashBoxMode === "continuous" && lastClosing !== null) {
      opening = roundMoney(lastClosing);
    } else if (
      cashBoxMode === "monthly-reset" &&
      lastClosing !== null &&
      lastDate !== null &&
      lastDate.slice(0, 7) === date.slice(0, 7)
    ) {
      opening = roundMoney(lastClosing);
    }

    let cashIncome = 0;
    let cashExpenses = 0;
    let upiChangeReimbursed = 0;
    for (const entry of record.entries) {
      if (entry.mode !== "cash") continue;
      const amt = Number.isFinite(entry.amount) ? entry.amount : 0;
      if (entry.type === "income") {
        cashIncome += amt;
        upiChangeReimbursed += getCashBoxChangeOffset(entry);
      } else {
        cashExpenses += amt;
      }
    }
    const closing = roundMoney(
      opening +
        (Number.isFinite(record.cashAdded) ? record.cashAdded : 0) -
        (Number.isFinite(record.cashDeposited) ? record.cashDeposited : 0) +
        roundMoney(cashIncome) -
        roundMoney(cashExpenses) +
        roundMoney(upiChangeReimbursed)
    );
    lastClosing =
      record.actualCashCount !== null &&
      Number.isFinite(record.actualCashCount)
        ? roundMoney(record.actualCashCount)
        : closing;
    lastDate = date;
  }
  return lastClosing === null ? null : roundMoney(lastClosing);
}

/* ------------------- Plain-language period & cash box cues ------------------ */

export type StatementPeriodCueInput = Pick<
  MonthlyStatement,
  "status" | "startDate" | "endDate" | "asOfDate"
>;

function inclusiveDayCount(startDate: string, endDate: string): number {
  const start = parseISODate(startDate).getTime();
  const end = parseISODate(endDate).getTime();
  const diff = Math.round((end - start) / 86_400_000) + 1;
  return Number.isFinite(diff) ? Math.max(1, diff) : 1;
}

/**
 * Short, plain-language period cue for the Monthly Account card header.
 * Never emits accounting jargon like "MTD" — an in-progress month reads as
 * its honest date range (e.g. `1–18 Dec`), a completed month as `Full month`.
 */
export function formatStatementPeriodCue(
  statement: StatementPeriodCueInput
): string {
  if (statement.status === "mtd") {
    return formatCompactRangeLabel(statement.startDate, statement.asOfDate);
  }
  if (statement.status === "custom") {
    return formatCompactRangeLabel(statement.startDate, statement.endDate);
  }
  if (statement.status === "upcoming") return "Upcoming";
  return "Full month";
}

/**
 * Friendly page-header status line (used below `sm`, where the full period
 * title is hidden): e.g. `1–18 Dec · 18 days`, `Full month · 31 days`,
 * `18 Dec · 1 day`. Counts calendar days covered by the period, so an empty
 * month still reports its honest length rather than looking broken.
 */
export function formatStatementHeaderCue(
  statement: StatementPeriodCueInput
): string {
  const coveredEnd =
    statement.status === "mtd" ? statement.asOfDate : statement.endDate;
  const days = inclusiveDayCount(statement.startDate, coveredEnd);
  const dayLabel = `${days} ${days === 1 ? "day" : "days"}`;
  if (statement.status === "closed") return `Full month · ${dayLabel}`;
  if (statement.status === "upcoming") return `Upcoming period · ${dayLabel}`;
  return `${formatStatementPeriodCue(statement)} · ${dayLabel}`;
}

export type CashBoxWalkPartKey =
  | "opening"
  | "cashIn"
  | "cashOut"
  | "upiChange"
  | "float"
  | "deposited";

export interface CashBoxWalkPart {
  key: CashBoxWalkPartKey;
  /** Operator shown before this term (`""` for the leading Opening term). */
  operator: "" | "+" | "−";
  label: string;
  /**
   * Display magnitude: Opening may be negative (rendered with a true minus);
   * every other term is a non-negative magnitude paired with its operator.
   */
  amount: number;
}

/**
 * Plain opening → closing walk for the Cash in Box card:
 * `Opening ₹x + Cash In ₹y − Cash Out ₹z [+ Float ₹f] [− Deposited ₹d]`.
 * Float / Deposited terms appear only when non-zero, so a quiet month stays
 * a three-term sum. Returns parts (not a formatted string) so the view can
 * render `CurrencyAmount` with tabular Indian grouping.
 */
export function buildCashBoxWalkParts(
  statement: Pick<
    MonthlyStatement,
    | "openingCash"
    | "cashIncome"
    | "cashExpenses"
    | "totalCashAdded"
    | "totalCashDeposited"
  > & { totalUpiChangeReimbursed?: number }
): CashBoxWalkPart[] {
  const opening = Number.isFinite(statement.openingCash)
    ? roundMoney(statement.openingCash)
    : 0;
  const cashIn = Number.isFinite(statement.cashIncome)
    ? Math.abs(roundMoney(statement.cashIncome))
    : 0;
  const cashOut = Number.isFinite(statement.cashExpenses)
    ? Math.abs(roundMoney(statement.cashExpenses))
    : 0;
  const upiChange =
    typeof statement.totalUpiChangeReimbursed === "number" &&
    Number.isFinite(statement.totalUpiChangeReimbursed) &&
    statement.totalUpiChangeReimbursed > 0
      ? roundMoney(statement.totalUpiChangeReimbursed)
      : 0;

  const parts: CashBoxWalkPart[] = [
    { key: "opening", operator: "", label: "Opening", amount: opening },
    { key: "cashIn", operator: "+", label: "Cash In", amount: cashIn },
    { key: "cashOut", operator: "−", label: "Cash Out", amount: cashOut },
  ];

  if (upiChange > 0) {
    parts.push({
      key: "upiChange",
      operator: "+",
      label: "Change via GPay",
      amount: upiChange,
    });
  }

  if (statement.totalCashAdded > 0) {
    parts.push({
      key: "float",
      operator: "+",
      label: "Float",
      amount: roundMoney(statement.totalCashAdded),
    });
  }
  if (statement.totalCashDeposited > 0) {
    parts.push({
      key: "deposited",
      operator: "−",
      label: "Deposited",
      amount: roundMoney(statement.totalCashDeposited),
    });
  }

  return parts;
}

export interface EarnedSplitPart {
  key: "cash" | "upi" | "udhari";
  label: string;
  amount: number;
}

/**
 * Non-zero channel labels for the Total Sales subline. Uses only the
 * period's earned split (`cash`, `upi`, `udhari billed in this period`) —
 * never the cumulative all-time pending Udhari balance.
 */
export function buildEarnedSplitParts(
  split: EarnedIncomeSplit
): EarnedSplitPart[] {
  const parts: EarnedSplitPart[] = [];
  if (split.cash > 0) {
    parts.push({ key: "cash", label: "Cash", amount: split.cash });
  }
  if (split.upi > 0) {
    parts.push({ key: "upi", label: "UPI", amount: split.upi });
  }
  if (split.udhari > 0) {
    parts.push({ key: "udhari", label: "Udhari", amount: split.udhari });
  }
  return parts;
}

/**
 * Plain-language sublines explaining cross-month ("For month") expense
 * adjustments in the earned P&L view:
 * - `Incl. Labour (Paid 3 Jan) ₹35,000`
 * - `Not counted in Jan profit: ₹35,000 paid for Dec`
 * Presentation-only over the statement's own `accrual*` fields.
 */
export function buildAccrualAdjustmentLines(
  statement: Pick<
    MonthlyStatement,
    | "yearMonth"
    | "startDate"
    | "accrualIncludedItems"
    | "accrualExcludedItems"
  >
): string[] {
  const lines: string[] = [];
  for (const item of statement.accrualIncludedItems) {
    lines.push(
      `Incl. ${item.party} (Paid ${formatShortDate(item.paidDate)}) ${formatINR(item.amount)}`
    );
  }
  const currentMonthName = formatMonthNameShort(
    statement.yearMonth ?? statement.startDate.slice(0, 7)
  );
  if (statement.accrualExcludedItems.length === 1) {
    const item = statement.accrualExcludedItems[0];
    lines.push(
      `Not counted in ${currentMonthName} profit: ${formatINR(item.amount)} paid for ${formatMonthNameShort(item.accrualMonth)}`
    );
  } else {
    for (const item of statement.accrualExcludedItems) {
      lines.push(
        `Not counted in ${currentMonthName} profit: ${item.party} ${formatINR(item.amount)} paid for ${formatMonthNameShort(item.accrualMonth)}`
      );
    }
  }
  return lines;
}

/** Percentage share with a divide-by-zero / negative-total guard. */
export function safeSharePercent(part: number, total: number): number {
  if (!(total > 0)) return 0;
  const value = Math.max(0, part) / total;
  return Number.isFinite(value) ? value * 100 : 0;
}

export interface DonutShares {
  cashPercent: number;
  upiPercent: number;
  udhariPercent: number;
}

/** Business-mix shares of `earnedIncome` (the split's `total`), true 1-decimal rounding. */
export function buildDonutShares(split: EarnedIncomeSplit): DonutShares {
  return {
    cashPercent: safeSharePercent(split.cash, split.total),
    upiPercent: safeSharePercent(split.upi, split.total),
    udhariPercent: safeSharePercent(split.udhari, split.total),
  };
}

/** Cash/UPI proportions inside one breakdown row (dual-tone bar). */
export function buildDualToneShares(row: Pick<GroupedTotal, "cashTotal" | "upiTotal">): {
  cashPercent: number;
  upiPercent: number;
} {
  const total = row.cashTotal + row.upiTotal;
  return {
    cashPercent: safeSharePercent(row.cashTotal, total),
    upiPercent: safeSharePercent(row.upiTotal, total),
  };
}

/** Cash / UPI / Udhari proportions inside one earned-sales breakdown row. */
export function buildChannelShares(
  row: Pick<GroupedTotal, "cashTotal" | "upiTotal"> & { udhariTotal?: number }
): {
  cashPercent: number;
  upiPercent: number;
  udhariPercent: number;
} {
  const udhariTotal = row.udhariTotal ?? 0;
  const total = row.cashTotal + row.upiTotal + udhariTotal;
  return {
    cashPercent: safeSharePercent(row.cashTotal, total),
    upiPercent: safeSharePercent(row.upiTotal, total),
    udhariPercent: safeSharePercent(udhariTotal, total),
  };
}

/* ------------------- Received-party Udhari month cues ------------------ */

export interface ReceivedPartyUdhariCue {
  kind: "full" | "partial";
  priorMonthAmount: number;
  label: string;
}

function formatPriorMonthLabels(months: string[]): string {
  const shortNames = months.map((yearMonth) => formatMonthNameShort(yearMonth));
  const hasYearCollision = new Set(shortNames).size < shortNames.length;
  const labels = months.map((yearMonth, index) =>
    hasYearCollision
      ? `${shortNames[index]} '${yearMonth.slice(2, 4)}`
      : shortNames[index]
  );
  if (labels.length === 0) return "";
  if (labels.length === 1) return `For ${labels[0]} Udhari`;
  if (labels.length === 2) return `For ${labels[0]} & ${labels[1]} Udhari`;
  if (labels.length === 3) {
    return `For ${labels[0]}, ${labels[1]} & ${labels[2]} Udhari`;
  }
  return `For ${labels[0]}–${labels[labels.length - 1]} Udhari`;
}

/**
 * Per-party amber cues for the Received view: a party whose period receipts
 * came entirely from linked Udhari collections settling an earlier month reads
 * `For Dec Udhari`; a party that also has regular sales reads
 * `incl. ₹2,000 For Dec Udhari` instead of mislabelling the whole row.
 */
export function buildReceivedPartyUdhariCues(
  daysByDate: Record<string, Pick<DayRecord, "entries">>,
  startDate: string,
  endDate: string,
  attributions:
    | Map<string, UdhariPaymentMonthAttribution>
    | null
    | undefined,
  scope: ChannelScope = "all"
): Map<string, ReceivedPartyUdhariCue> {
  const cues = new Map<string, ReceivedPartyUdhariCue>();
  if (!attributions || attributions.size === 0) return cues;

  const totals = new Map<
    string,
    {
      receivedPaise: number;
      priorPaise: number;
      priorMonths: Map<string, number>;
      displayName: string;
    }
  >();

  for (const [date, record] of Object.entries(daysByDate)) {
    if (date < startDate || date > endDate) continue;
    const entryYearMonth = getYearMonth(date);
    for (const entry of record.entries) {
      if (entry.type !== "income") continue;
      if (scope === "cash" && entry.mode !== "cash") continue;
      if (scope === "upi" && entry.mode !== "upi") continue;
      const label = entry.party.trim() || getDefaultEntryLabel(entry.type, entry.mode);
      const key = label.trim().toLowerCase();
      let bucket = totals.get(key);
      if (!bucket) {
        bucket = {
          receivedPaise: 0,
          priorPaise: 0,
          priorMonths: new Map<string, number>(),
          displayName: label,
        };
        totals.set(key, bucket);
      }
      const amountPaise = toPaise(
        Number.isFinite(entry.amount) ? entry.amount : 0
      );
      bucket.receivedPaise += amountPaise;
      if (!entry.udhariPaymentId) continue;
      const attribution = attributions.get(entry.udhariPaymentId);
      if (!attribution) continue;
      for (const month of attribution.months) {
        if (month.amount <= 0) continue;
        if (month.yearMonth >= entryYearMonth) continue;
        const monthPaise = toPaise(month.amount);
        bucket.priorPaise += monthPaise;
        bucket.priorMonths.set(
          month.yearMonth,
          (bucket.priorMonths.get(month.yearMonth) ?? 0) + monthPaise
        );
      }
    }
  }

  for (const [key, bucket] of totals) {
    if (bucket.priorPaise <= 0) continue;
    const monthKeys = Array.from(bucket.priorMonths.keys()).sort();
    const monthLabel = formatPriorMonthLabels(monthKeys);
    if (!monthLabel) continue;
    const priorAmount = bucket.priorPaise / 100;
    const isFull =
      bucket.receivedPaise > 0 && bucket.priorPaise === bucket.receivedPaise;
    cues.set(key, {
      kind: isFull ? "full" : "partial",
      priorMonthAmount: priorAmount,
      label: isFull
        ? monthLabel
        : `incl. ${formatINR(priorAmount)} ${monthLabel}`,
    });
  }
  return cues;
}
