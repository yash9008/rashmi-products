"use client";

import * as React from "react";
import { ArrowDown, ArrowUp, ChevronDown } from "lucide-react";
import { cn } from "cn";
import { CurrencyAmount } from "@/components/CurrencyAmount";
import { ChannelBadge } from "@/components/LedgerWorkspace";
import { formatINR } from "@/lib/format";
import { CHANNEL_LABELS, isSyntheticWalkInParty } from "@/lib/party-channels";
import type {
  CustomerChannel,
  DayRecord,
  GroupedTotal,
  MonthlyStatement,
} from "@/types/ledger";
import type { UdhariPaymentMonthAttribution } from "@/lib/udhari";
import type { ProductChannelFilter } from "@/lib/product-analytics";
import {
  BREAKDOWN_LIMIT,
  buildChannelShares,
  buildReceivedPartyUdhariCues,
  channelLabel,
  computeIncomeChannelSplit,
  isUdhariOnlyRow,
  scopedBreakdown,
  scopedTotals,
  UPI_OUT_SEGMENT_CLASS,
  type ChannelScope,
  type ReceivedPartyUdhariCue,
} from "./helpers";

/** Local view filter — it never touches an accounting total. */
type ChannelFilter = ProductChannelFilter;
type PartyBasis = "sales" | "received";
type ExpenseBasis = "earned" | "paid";

const CHANNEL_FILTER_OPTIONS: Array<{ value: ChannelFilter; label: string }> = [
  { value: "all", label: "All" },
  { value: "wholesale", label: "Wholesale" },
  { value: "direct", label: "Direct" },
];

const PARTY_BASIS_OPTIONS: Array<{ value: PartyBasis; label: string }> = [
  { value: "sales", label: "Sales" },
  { value: "received", label: "Received" },
];

const EXPENSE_BASIS_OPTIONS: Array<{ value: ExpenseBasis; label: string }> = [
  { value: "earned", label: "This Month" },
  { value: "paid", label: "Paid Here" },
];

interface BreakdownCardsProps {
  statement: MonthlyStatement;
  scope: ChannelScope;
  expanded: boolean;
  onToggleExpanded: () => void;
  /** Raw day records for received-party Udhari month cues. */
  daysByDate: Record<string, DayRecord>;
  /** Live month attribution per Udhari payment id. */
  udhariPaymentAttributions?: Map<string, UdhariPaymentMonthAttribution>;
  /** Explicit channel overrides keyed by `normalizePartyKey(name)`. */
  partyChannels?: Record<string, CustomerChannel>;
  /** Normalised Udhari customer keys — they resolve `Shop` by default. */
  udhariPartyKeys?: Set<string>;
  /** Persists one party's `Shop | Direct` channel (shared with Cashbook). */
  onSetPartyChannel?: (party: string, channel: CustomerChannel) => void;
  /** Optional controlled Wholesale / Direct view filter (defaults to local). */
  channelFilter?: ChannelFilter;
  onChannelFilterChange?: (filter: ChannelFilter) => void;
}

function MoMDeltaBadge({
  row,
  invert = false,
}: {
  row: GroupedTotal;
  invert?: boolean;
}) {
  if (row.deltaPercent == null) return null;
  const favorable = invert
    ? row.deltaAmount !== undefined && row.deltaAmount <= 0
    : row.deltaPercent >= 0;
  return (
    <span
      className={cn(
        "num-tabular inline-flex items-center gap-0.5 rounded-full px-1.5 py-px text-[10px] font-medium",
        favorable ? "bg-income-soft text-income" : "bg-muted text-muted-foreground"
      )}
    >
      {row.deltaPercent >= 0 ? (
        <ArrowUp className="size-2.5" strokeWidth={1.6} aria-hidden="true" />
      ) : (
        <ArrowDown className="size-2.5" strokeWidth={1.6} aria-hidden="true" />
      )}
      <span>{Math.abs(row.deltaPercent).toFixed(0)}%</span>
    </span>
  );
}

function BreakdownRowItem({
  row,
  scope,
  momLabel,
  kind,
  channel,
  onToggleChannel,
  udhariCue,
}: {
  row: GroupedTotal;
  scope: ChannelScope;
  momLabel: string | null;
  kind: "income" | "expense";
  /** Income only, and only for a named party (never a Walk-in row). */
  channel?: CustomerChannel;
  onToggleChannel?: () => void;
  /** Received view only: prior-month Udhari collection cue for this party. */
  udhariCue?: ReceivedPartyUdhariCue;
}) {
  const shares = buildChannelShares(row);
  const udhariTotal = row.udhariTotal ?? 0;
  const udhariOnly = kind === "income" && isUdhariOnlyRow(row, scope);
  const barWidth = Math.min(100, Math.max(0, row.sharePercent));
  // In a single-channel scope the row total is already that channel's —
  // a dual-tone bar would claim the other channel's share, so stay single.
  const cashWidth =
    scope === "all" ? (barWidth * shares.cashPercent) / 100 : barWidth;
  const upiWidth =
    scope === "all" ? (barWidth * shares.upiPercent) / 100 : 0;
  const udhariWidth =
    scope === "all" ? (barWidth * shares.udhariPercent) / 100 : 0;

  const cashSegmentClass = kind === "income" ? "bg-income" : "bg-expense";
  const upiSegmentClass =
    kind === "income" ? "bg-primary" : UPI_OUT_SEGMENT_CLASS;

  const splitParts: string[] = [];
  if (scope === "all" && row.cashTotal + row.upiTotal + udhariTotal > 0) {
    if (row.cashTotal > 0) {
      splitParts.push(`Cash ${shares.cashPercent.toFixed(0)}%`);
    }
    if (row.upiTotal > 0) {
      splitParts.push(`UPI ${shares.upiPercent.toFixed(0)}%`);
    }
    if (udhariTotal > 0) {
      splitParts.push(`Udhari ${shares.udhariPercent.toFixed(0)}%`);
    }
  }

  const amount = (
    <CurrencyAmount
      value={row.total}
      className={cn(
        "min-w-[4.75rem] shrink-0 justify-end whitespace-nowrap text-[13px] font-semibold",
        kind === "income" ? "text-income" : "text-expense"
      )}
    />
  );

  return (
    <li className="flex flex-col gap-1.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-2.5 sm:px-5">
      {/* Mobile: name + amount share line 1 (bar/% go full-width below);
          sm+ contents makes the amount join the right-hand cluster. */}
      <div className="flex min-w-0 items-start justify-between gap-3 sm:contents">
        <div className="flex min-w-0 flex-col gap-0.5 sm:w-[144px] sm:shrink-0 lg:w-[132px] xl:w-[152px] 2xl:w-[168px]">
        <span className="truncate text-[13px] font-medium text-body-ink" title={row.name}>
          {row.name}
        </span>
        <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px] text-muted-foreground">
          <span className={cn(udhariOnly && "font-medium text-udhari")}>
            {channelLabel(row, scope)}
          </span>
          {row.accrualNote && (
            <span className="inline-flex items-center rounded-full bg-muted px-1.5 py-px text-[10px] font-medium text-muted-foreground">
              {row.accrualNote}
            </span>
          )}
          {udhariCue && (
            <span className="inline-flex items-center rounded-full bg-udhari-soft px-1.5 py-px text-[10px] font-medium text-udhari">
              {udhariCue.label}
            </span>
          )}
          {channel && (
            <>
              {!udhariCue && !row.accrualNote && <span aria-hidden="true">·</span>}
              {/* One tap flips this party everywhere. On paper the badge is a
                  plain read-only word — never a control. */}
              <ChannelBadge
                channel={channel}
                onToggle={onToggleChannel}
                className="print:hidden"
              />
              <span className="hidden print:inline">
                {CHANNEL_LABELS[channel]}
              </span>
            </>
          )}
          {momLabel && row.deltaPercent != null && (
            <>
              <span aria-hidden="true">·</span>
              <MoMDeltaBadge row={row} invert={kind === "expense"} />
              <span className="num-tabular">vs {momLabel}</span>
            </>
          )}
          </span>
        </div>
        <span aria-hidden="true" className="shrink-0 sm:hidden">
          {amount}
        </span>
      </div>
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <div
          className="flex h-1.5 min-w-[44px] flex-1 gap-[2px] overflow-hidden rounded-full bg-muted xl:min-w-[76px] 2xl:min-w-[120px]"
          role="img"
          aria-label={
            splitParts.length > 0
              ? `${row.name} split: ${splitParts.join(", ")}`
              : undefined
          }
        >
          {scope === "all" ? (
            <>
              {cashWidth > 0 && (
                <div
                  className={cn("h-full min-w-[3px]", cashSegmentClass)}
                  style={{ width: `${cashWidth}%` }}
                />
              )}
              {upiWidth > 0 && (
                <div
                  className={cn("h-full min-w-[3px]", upiSegmentClass)}
                  style={{ width: `${upiWidth}%` }}
                />
              )}
              {udhariWidth > 0 && (
                <div
                  className="h-full min-w-[3px] bg-udhari"
                  style={{ width: `${udhariWidth}%` }}
                />
              )}
            </>
          ) : (
            barWidth > 0 && (
              <div
                className={cn(
                  "h-full min-w-[3px]",
                  scope === "cash" ? cashSegmentClass : upiSegmentClass
                )}
                style={{ width: `${barWidth}%` }}
              />
            )
          )}
        </div>
        <span className="num-tabular w-10 shrink-0 text-right text-[11px] text-muted-foreground">
          {row.sharePercent.toFixed(1)}%
        </span>
        <span className="shrink-0 max-sm:hidden">{amount}</span>
      </div>
    </li>
  );
}

/** Compact Wholesale-vs-Direct summary strip for the income card header. */
function ChannelSplitStrip({
  wholesale,
  direct,
}: {
  wholesale: { total: number; sharePercent: number };
  direct: { total: number; sharePercent: number };
}) {
  const wholesaleWidth = Math.min(100, Math.max(0, wholesale.sharePercent));
  return (
    <div className="flex min-w-0 items-center gap-2">
      <div
        className="flex h-1.5 w-14 shrink-0 overflow-hidden rounded-full bg-muted"
        role="img"
        aria-label={`Wholesale ${wholesale.sharePercent.toFixed(0)}%, Direct ${direct.sharePercent.toFixed(0)}%`}
      >
        {wholesaleWidth > 0 && (
          <div
            className="h-full bg-primary"
            style={{ width: `${wholesaleWidth}%` }}
          />
        )}
        {wholesaleWidth < 100 && (
          <div
            className="h-full flex-1 bg-primary/35"
            aria-hidden="true"
          />
        )}
      </div>
      <span className="num-tabular truncate text-[10px] text-muted-foreground">
        <span className="font-medium text-body-ink">Wholesale</span>{" "}
        {formatINR(wholesale.total)} · {wholesale.sharePercent.toFixed(0)}%
      </span>
      <span aria-hidden="true" className="text-[10px] text-muted-foreground">
        ·
      </span>
      <span className="num-tabular truncate text-[10px] text-muted-foreground">
        <span className="font-medium text-body-ink">Direct</span>{" "}
        {formatINR(direct.total)} · {direct.sharePercent.toFixed(0)}%
      </span>
    </div>
  );
}

export function BreakdownCards({
  statement,
  scope,
  expanded,
  onToggleExpanded,
  daysByDate,
  udhariPaymentAttributions,
  partyChannels,
  udhariPartyKeys,
  onSetPartyChannel,
  channelFilter: controlledChannelFilter,
  onChannelFilterChange,
}: BreakdownCardsProps) {
  const mom = statement.momComparison;
  const scoped = scopedTotals(statement, scope);

  // Purely local: switching the pill re-slices the panel, never a total.
  // The filter is stored WITH its period, so a period switch falls back to
  // "All" by itself — a stale `Direct` chip must never open a new month on a
  // false empty state.
  const statementPeriodKey =
    statement.mode === "monthly" && statement.yearMonth
      ? statement.yearMonth
      : `${statement.startDate}:${statement.endDate}`;
  const [channelFilterState, setChannelFilterState] = React.useState<{
    period: string;
    filter: ChannelFilter;
  }>({ period: statementPeriodKey, filter: "all" });
  const localChannelFilter: ChannelFilter =
    channelFilterState.period === statementPeriodKey
      ? channelFilterState.filter
      : "all";
  const channelFilter: ChannelFilter =
    controlledChannelFilter ?? localChannelFilter;
  const setChannelFilter = (filter: ChannelFilter) => {
    setChannelFilterState({ period: statementPeriodKey, filter });
    onChannelFilterChange?.(filter);
  };

  // Sales | Received basis — period-keyed, defaults to Sales in All Business.
  // Cash / UPI scopes always show received (Udhari orders have no channel).
  const [partyBasisState, setPartyBasisState] = React.useState<{
    period: string;
    basis: PartyBasis;
  }>({ period: statementPeriodKey, basis: "sales" });
  const localPartyBasis: PartyBasis =
    partyBasisState.period === statementPeriodKey
      ? partyBasisState.basis
      : "sales";
  const effectivePartyBasis: PartyBasis =
    scope === "all" ? localPartyBasis : "received";
  const setPartyBasis = (basis: PartyBasis) =>
    setPartyBasisState({ period: statementPeriodKey, basis });

  // This Month | Paid Here expense basis — period-keyed, defaults to earned.
  const [expenseBasisState, setExpenseBasisState] = React.useState<{
    period: string;
    basis: ExpenseBasis;
  }>({ period: statementPeriodKey, basis: "earned" });
  const localExpenseBasis: ExpenseBasis =
    expenseBasisState.period === statementPeriodKey
      ? expenseBasisState.basis
      : "earned";
  const canToggleExpenseBasis =
    scope === "all" &&
    statement.mode === "monthly" &&
    (statement.accrualExpensesIncluded > 0 ||
      statement.accrualExpensesExcluded > 0);
  const effectiveExpenseBasis: ExpenseBasis =
    scope === "all" && statement.mode === "monthly"
      ? localExpenseBasis
      : "paid";
  const setExpenseBasis = (basis: ExpenseBasis) =>
    setExpenseBasisState({ period: statementPeriodKey, basis });

  const isSalesBasis = effectivePartyBasis === "sales";
  const incomePanelTotal = isSalesBasis
    ? statement.earnedIncome
    : scoped.inflow;
  const salesByPartyRows = statement.salesByParty;
  const incomeByPartyRows = statement.incomeByParty;

  const fullIncomeRows = React.useMemo(
    () =>
      scopedBreakdown(
        isSalesBasis ? salesByPartyRows : incomeByPartyRows,
        scope,
        incomePanelTotal
      ),
    [
      isSalesBasis,
      salesByPartyRows,
      incomeByPartyRows,
      scope,
      incomePanelTotal,
    ]
  );
  const incomeSplit = React.useMemo(
    () => computeIncomeChannelSplit(fullIncomeRows, partyChannels, udhariPartyKeys),
    [fullIncomeRows, partyChannels, udhariPartyKeys]
  );

  // Walk-in rows are locked Direct: they stay in the Direct bucket, but they
  // never carry a clickable badge (see the row renderer below).
  const taggedIncomeRows = incomeSplit.rows;

  const filteredIncomeRows = taggedIncomeRows.filter(
    (row) => channelFilter === "all" || row.channel === channelFilter
  );
  const filteredIncomeTotal = Math.round(
    filteredIncomeRows.reduce((sum, row) => sum + row.total, 0) * 100
  ) / 100;
  // Shares (and therefore bar widths) belong to the rows actually on screen,
  // so a filtered panel still reads as a complete 100%.
  const incomeRows = filteredIncomeRows.map((row) => ({
    ...row,
    sharePercent:
      filteredIncomeTotal > 0
        ? Math.round((row.total / filteredIncomeTotal) * 1000) / 10
        : 0,
  }));

  const receivedUdhariCues = React.useMemo(
    () =>
      !isSalesBasis
        ? buildReceivedPartyUdhariCues(
            daysByDate,
            statement.startDate,
            statement.endDate,
            udhariPaymentAttributions,
            scope
          )
        : new Map<string, ReceivedPartyUdhariCue>(),
    [
      isSalesBasis,
      daysByDate,
      statement.startDate,
      statement.endDate,
      udhariPaymentAttributions,
      scope,
    ]
  );

  const expenseSourceRows =
    effectiveExpenseBasis === "earned"
      ? statement.earnedExpensesByLabel
      : statement.expensesByLabel;
  const expensePanelTotal =
    effectiveExpenseBasis === "earned"
      ? statement.earnedExpenses
      : scoped.outflow;
  const expenseRows = scopedBreakdown(
    expenseSourceRows,
    scope,
    expensePanelTotal
  );

  const visibleIncomeRows = expanded
    ? incomeRows
    : incomeRows.slice(0, BREAKDOWN_LIMIT);
  const visibleExpenseRows = expanded
    ? expenseRows
    : expenseRows.slice(0, BREAKDOWN_LIMIT);

  const topThreeShare = (rows: GroupedTotal[]) =>
    rows.slice(0, 3).reduce((sum, row) => sum + row.sharePercent, 0);

  const momLabel = mom && scope === "all" ? mom.comparisonRangeLabel : null;

  const incomeHeaderTotal =
    channelFilter === "all" ? incomePanelTotal : filteredIncomeTotal;

  const filterLabel =
    channelFilter === "wholesale" ? "Wholesale" : "Direct";

  const incomeCardTitle = isSalesBasis
    ? "Sales by Party"
    : scope === "upi"
      ? "UPI Inflow by Party"
      : "Money Received";
  const incomeCardSubtitle = isSalesBasis
    ? "Cash + UPI + Udhari · Share of panel"
    : scope === "cash"
      ? "Cash received · Share of panel"
      : scope === "upi"
        ? "UPI received · Share of panel"
        : "Cash + UPI received · Share of panel";
  const incomeCardSubtitleTitle = isSalesBasis
    ? "Earned sales in this period — Cash + UPI sales plus Udhari billed. Share of panel."
    : "Cash/UPI actually received in this period (incl. Udhari collections received). Share of panel.";

  return (
    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
      {/* Income by party */}
      <section className="flex flex-col overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(22,22,20,0.035)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] print-exact print-reset print-avoid-break">
        <div className="flex flex-col gap-2 border-b border-border/70 bg-surface-warm px-4 py-3 sm:px-5">
          <div className="flex items-start justify-between gap-2 sm:items-center">
            <div className="flex min-w-0 flex-col gap-0.5">
              <div className="flex min-w-0 flex-wrap items-baseline gap-2">
                <h2 className="metric-label">{incomeCardTitle}</h2>
                <span
                  className="hidden shrink-0 text-[10px] text-muted-foreground min-[420px]:inline"
                  title={incomeCardSubtitleTitle}
                >
                  {incomeCardSubtitle}
                </span>
                {/* Unfiltered: desktop keeps the Top-3 share, mobile hands
                    that space to the channel split strip below. Filtered: the
                    panel names its own top three. */}
                {incomeRows.length >= 3 && (
                  <span
                    className={cn(
                      "num-tabular shrink-0 rounded-full bg-income-soft px-1.5 py-0.5 text-[10px] font-medium text-income",
                      channelFilter === "all" && "hidden sm:inline"
                    )}
                  >
                    Top 3
                    {channelFilter === "wholesale"
                      ? " shops"
                      : channelFilter === "direct"
                        ? " direct"
                        : ""}{" "}
                    = {topThreeShare(incomeRows).toFixed(0)}%
                  </span>
                )}
              </div>
              <span className="text-[10px] text-muted-foreground min-[420px]:hidden">
                {incomeCardSubtitle}
              </span>
            </div>
            <CurrencyAmount
              value={incomeHeaderTotal}
              className={cn(
                "shrink-0 text-sm font-semibold",
                incomeHeaderTotal > 0 ? "text-income" : "text-muted-foreground"
              )}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
            {channelFilter === "all" ? (
              incomeSplit.total > 0 ? (
                <ChannelSplitStrip
                  wholesale={incomeSplit.wholesale}
                  direct={incomeSplit.direct}
                />
              ) : (
                <span aria-hidden="true" />
              )
            ) : (
              <span className="num-tabular text-[10px] text-muted-foreground">
                {incomeRows.length}{" "}
                {incomeRows.length === 1 ? "party" : "parties"} ·{" "}
                {CHANNEL_LABELS[channelFilter]}
              </span>
            )}

            {/* View toggles — never printed, and they never edit a figure. */}
            <div className="no-print flex shrink-0 flex-wrap items-center gap-1.5">
              {scope === "all" && (
                <div
                  role="group"
                  aria-label="Income basis"
                  className="inline-flex shrink-0 items-center gap-0.5 rounded-lg bg-muted p-0.5 dark:bg-background"
                >
                  {PARTY_BASIS_OPTIONS.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={effectivePartyBasis === option.value}
                      onClick={() => setPartyBasis(option.value)}
                      className={cn(
                        "rounded-[6px] px-2 py-0.5 text-[10px] font-medium transition-colors",
                        effectivePartyBasis === option.value
                          ? "bg-card text-foreground shadow-[0_1px_2px_rgba(22,22,20,0.06)] dark:ring-1 dark:ring-border"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              )}
              <div
                role="group"
                aria-label="Filter income parties by channel"
                className="inline-flex shrink-0 items-center gap-0.5 rounded-lg bg-muted p-0.5 dark:bg-background"
              >
                {CHANNEL_FILTER_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={channelFilter === option.value}
                    onClick={() => setChannelFilter(option.value)}
                    className={cn(
                      "rounded-[6px] px-2 py-0.5 text-[10px] font-medium transition-colors",
                      channelFilter === option.value
                        ? "bg-card text-foreground shadow-[0_1px_2px_rgba(22,22,20,0.06)] dark:ring-1 dark:ring-border"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {incomeRows.length === 0 ? (
          <div className="flex flex-col items-center gap-1 px-4 py-8 text-center">
            <p className="text-sm text-muted-foreground">
              {taggedIncomeRows.length === 0
                ? isSalesBasis
                  ? "No sales in this period."
                  : "No income entries in this period."
                : `No ${filterLabel} parties in this period.`}
            </p>
            {taggedIncomeRows.length > 0 && (
              <button
                type="button"
                onClick={() => setChannelFilter("all")}
                className="no-print text-[11px] font-medium text-primary underline underline-offset-2"
              >
                Show all parties
              </button>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-border/70">
            {visibleIncomeRows.map((row) => (
              <BreakdownRowItem
                key={row.name}
                row={row}
                scope={scope}
                momLabel={momLabel}
                kind="income"
                channel={
                  isSyntheticWalkInParty(row.name) ? undefined : row.channel
                }
                udhariCue={receivedUdhariCues.get(row.name.trim().toLowerCase())}
                onToggleChannel={
                  onSetPartyChannel
                    ? () =>
                        onSetPartyChannel(
                          row.name,
                          row.channel === "wholesale" ? "direct" : "wholesale"
                        )
                    : undefined
                }
              />
            ))}
          </ul>
        )}

        {incomeRows.length > BREAKDOWN_LIMIT && (
          <div className="no-print mt-auto border-t border-border/70 px-4 py-2.5 sm:px-5">
            <button
              type="button"
              onClick={onToggleExpanded}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-body-ink hover:text-foreground"
            >
              {expanded
                ? `Show top ${BREAKDOWN_LIMIT}`
                : `Show all ${incomeRows.length}`}
                <ChevronDown
                  aria-hidden="true"
                  strokeWidth={1.8}
                  className={cn(
                    "size-3.5 transition-transform",
                    expanded && "rotate-180"
                  )}
                />
            </button>
          </div>
        )}
      </section>

      {/* Expenses by category */}
      <section className="flex flex-col overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(22,22,20,0.035)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] print-exact print-reset print-avoid-break">
        <div className="flex flex-col gap-2 border-b border-border/70 bg-surface-warm px-4 py-3 sm:px-5">
          <div className="flex items-start justify-between gap-2 sm:items-center">
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
              <h2 className="metric-label">Expenses by Category</h2>
              <span className="shrink-0 text-[10px] text-muted-foreground">
                Share of panel
              </span>
              {expenseRows.length >= 3 && (
                <span className="num-tabular shrink-0 rounded-full bg-expense-soft px-1.5 py-0.5 text-[10px] font-medium text-expense">
                  Top 3 = {topThreeShare(expenseRows).toFixed(0)}%
                </span>
              )}
            </div>
            <CurrencyAmount
              value={expensePanelTotal}
              className={cn(
                "shrink-0 text-sm font-semibold",
                expensePanelTotal > 0 ? "text-expense" : "text-muted-foreground"
              )}
            />
          </div>
          {canToggleExpenseBasis && (
            <div className="flex items-center justify-between gap-2">
              <div
                role="group"
                aria-label="Expense timing basis"
                className="no-print inline-flex shrink-0 items-center gap-0.5 rounded-lg bg-muted p-0.5 dark:bg-background"
              >
                {EXPENSE_BASIS_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={effectiveExpenseBasis === option.value}
                    onClick={() => setExpenseBasis(option.value)}
                    title={
                      option.value === "earned"
                        ? "Expenses counted in this month's P&L (incl. For-month accrual)"
                        : "Expenses actually paid in this period"
                    }
                    className={cn(
                      "rounded-[6px] px-2 py-0.5 text-[10px] font-medium transition-colors",
                      effectiveExpenseBasis === option.value
                        ? "bg-card text-foreground shadow-[0_1px_2px_rgba(22,22,20,0.06)] dark:ring-1 dark:ring-border"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {expenseRows.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">
            No expense entries in this period.
          </p>
        ) : (
          <ul className="divide-y divide-border/70">
            {visibleExpenseRows.map((row) => (
              <BreakdownRowItem
                key={row.name}
                row={row}
                scope={scope}
                momLabel={momLabel}
                kind="expense"
              />
            ))}
          </ul>
        )}

        {expenseRows.length > BREAKDOWN_LIMIT && (
          <div className="no-print mt-auto border-t border-border/70 px-4 py-2.5 sm:px-5">
            <button
              type="button"
              onClick={onToggleExpanded}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-body-ink hover:text-foreground"
            >
              {expanded
                ? `Show top ${BREAKDOWN_LIMIT}`
                : `Show all ${expenseRows.length}`}
                <ChevronDown
                  aria-hidden="true"
                  strokeWidth={1.8}
                  className={cn(
                    "size-3.5 transition-transform",
                    expanded && "rotate-180"
                  )}
                />
          </button>
          </div>
        )}
      </section>
    </div>
  );
}
