"use client";

import * as React from "react";
import { AlertCircle, ArrowRight, ChevronDown } from "lucide-react";
import { cn } from "cn";
import { CurrencyAmount } from "@/components/CurrencyAmount";
import { DayAuditSheet } from "@/components/DayAuditSheet";
import { Button } from "@/components/ui/button";
import {
  SlidingThumb,
  useSlidingThumb,
} from "@/components/ui/sliding-segmented";
import {
  formatCompactRangeLabel,
  formatDisplayDate,
  formatINR,
  formatMonthNameShort,
  formatMonthYear,
  formatShortDate,
  getDefaultEntryLabel,
  shiftYearMonth,
} from "@/lib/format";
import { buildStatementsPeriodsRail } from "@/lib/statements-rail";
import { computeUdhariPaymentMonthAttributions } from "@/lib/udhari";
import type {
  AvailableMonthSummary,
  CustomerChannel,
  DayRecord,
  LedgerStore,
  MonthlyStatement,
  UdhariOrder,
} from "@/types/ledger";
import { BreakdownCards } from "@/components/statements/BreakdownCards";
import { DailyAuditTable } from "@/components/statements/DailyAuditTable";
import { ProductSalesCard } from "@/components/statements/ProductSalesCard";
import {
  computeProductSalesBreakdown,
  type ProductChannelFilter,
} from "@/lib/product-analytics";
import { ProfitBridgeCard } from "@/components/statements/ProfitBridgeCard";
import { StatementChartCard } from "@/components/statements/StatementChartCard";
import { StatementKpiStrip } from "@/components/statements/StatementKpiStrip";
import { TreasuryHealthRow } from "@/components/statements/TreasuryHealthRow";
import {
  buildBilledByDate,
  buildEarnedIncomeSplit,
  formatStatementHeaderCue,
  getCarriedClosingCash,
  dayHasRecordedRow,
  dayIsException,
  scopedNet,
  type ChannelScope,
  type TableFilter,
} from "@/components/statements/helpers";

interface MonthlyStatementViewProps {
  statement: MonthlyStatement;
  /** Full store snapshot for product sales derivations (read-only). */
  store: LedgerStore;
  availableMonths: AvailableMonthSummary[];
  todayISO: string;
  onSelectMonth: (yearMonth: string) => void;
  /** Desktop Periods rail Quick Handoff presets (`Last 7 days` / `Last 30 days`). */
  onSelectCustomRange?: (startDate: string, endDate: string) => void;
  onInspectDate: (date: string) => void;
  onOpenUdhari: (monthKey?: string) => void;
  daysByDate: Record<string, DayRecord>;
  udhariOrders: UdhariOrder[];
  /** Mirrors the day-audit sheet's open state, so the page can guard its modals. */
  onModalOpenChange?: (open: boolean) => void;
  /** Explicit channel overrides keyed by `normalizePartyKey(name)`. */
  partyChannels?: Record<string, CustomerChannel>;
  /** Normalised Udhari customer keys — they resolve `Shop` by default. */
  udhariPartyKeys?: Set<string>;
  /** Persists one party's `Shop | Direct` channel (shared with Cashbook). */
  onSetPartyChannel?: (party: string, channel: CustomerChannel) => void;
}

const SCOPE_OPTIONS: Array<{ value: ChannelScope; label: string }> = [
  { value: "all", label: "All Business" },
  { value: "cash", label: "Cash" },
  { value: "upi", label: "Online / UPI" },
];

export function MonthlyStatementView({
  statement,
  store,
  availableMonths,
  todayISO,
  onSelectMonth,
  onSelectCustomRange,
  onInspectDate,
  onOpenUdhari,
  daysByDate,
  udhariOrders,
  onModalOpenChange,
  partyChannels,
  udhariPartyKeys,
  onSetPartyChannel,
}: MonthlyStatementViewProps) {
  const [scope, setScope] = React.useState<ChannelScope>("all");
  // A filter only means something inside the period it was picked in: carried
  // across a month switch, an "Exceptions" chip can leave a table showing its
  // header and Month Total with no rows under them. The period is stored with
  // the filter, so a period switch falls back to "recorded" by itself.
  const statementPeriodKey =
    statement.mode === "monthly" && statement.yearMonth
      ? statement.yearMonth
      : `${statement.startDate}:${statement.endDate}`;
  const [filterState, setFilterState] = React.useState<{
    period: string;
    filter: TableFilter;
  }>({ period: statementPeriodKey, filter: "recorded" });
  const tableFilter: TableFilter =
    filterState.period === statementPeriodKey ? filterState.filter : "recorded";
  const setTableFilter = (filter: TableFilter) =>
    setFilterState({ period: statementPeriodKey, filter });
  const [sort, setSort] = React.useState<{
    key: "date" | "net";
    dir: "asc" | "desc";
  }>({ key: "date", dir: "asc" });
  const [breakdownExpanded, setBreakdownExpanded] = React.useState(false);
  // Wholesale / Direct view filter shared by BreakdownCards and Products Sold.
  // Stored with its period, so a period switch falls back to "All" by itself.
  const [channelFilterState, setChannelFilterState] = React.useState<{
    period: string;
    filter: ProductChannelFilter;
  }>({ period: statementPeriodKey, filter: "all" });
  const channelFilter: ProductChannelFilter =
    channelFilterState.period === statementPeriodKey
      ? channelFilterState.filter
      : "all";
  const setChannelFilter = (filter: ProductChannelFilter) =>
    setChannelFilterState({ period: statementPeriodKey, filter });
  const [auditDate, setAuditDate] = React.useState<string | null>(null);
  // Detailed analysis (profit bridge, charts, cash reconciliation, business
  // mix) stays folded on screen for a calm ledger-first read; it always
  // prints in full regardless of this screen-only toggle.
  const [detailsOpen, setDetailsOpen] = React.useState(false);
  const scopeTrackRef = React.useRef<HTMLDivElement>(null);
  const scopeThumb = useSlidingThumb(scopeTrackRef, scope);
  const tableSectionRef = React.useRef<HTMLElement | null>(null);

  const productBreakdown = React.useMemo(
    () =>
      computeProductSalesBreakdown({
        store,
        startDate: statement.startDate,
        endDate: statement.endDate,
        scope,
        channelFilter,
      }),
    [
      store,
      statement.startDate,
      statement.endDate,
      scope,
      channelFilter,
    ]
  );

  const periodLabel = React.useMemo(() => {
    if (statement.mode === "monthly" && statement.yearMonth) {
      return formatMonthYear(statement.yearMonth);
    }
    return `${formatDisplayDate(statement.startDate)} \u2013 ${formatDisplayDate(statement.endDate)}`;
  }, [statement.mode, statement.yearMonth, statement.startDate, statement.endDate]);

  const udhariPeriodLabel = React.useMemo(() => {
    if (statement.mode === "monthly" && statement.yearMonth) {
      return formatMonthNameShort(statement.yearMonth);
    }
    return formatCompactRangeLabel(statement.startDate, statement.endDate);
  }, [statement.mode, statement.yearMonth, statement.startDate, statement.endDate]);

  const subtitle = React.useMemo(() => {
    if (statement.status === "custom") {
      const rangeDays = statement.days.length;
      return rangeDays === 1
        ? "1-Day Handoff \u00b7 Custom Range"
        : `${rangeDays}-Day Handoff \u00b7 Custom Range`;
    }
    if (statement.status === "mtd") return "Monthly Statement";
    if (statement.status === "upcoming") return "Upcoming Period";
    return "Closed Month";
  }, [statement.status, statement.days.length]);

  const fallbackMonth = React.useMemo(() => {
    const activeMonths = availableMonths.filter((m) => m.activeDaysCount > 0);
    if (statement.yearMonth) {
      const prevYM = shiftYearMonth(statement.yearMonth, -1);
      const prevMatch = activeMonths.find((m) => m.yearMonth === prevYM);
      if (prevMatch) return prevMatch;
      return activeMonths.find((m) => m.yearMonth !== statement.yearMonth) ?? null;
    }
    return activeMonths[0] ?? null;
  }, [availableMonths, statement.yearMonth]);

  const showEmptyMonthBanner =
    statement.mode === "monthly" &&
    statement.recordedDays.length === 0 &&
    fallbackMonth !== null;

  const periodsRail = React.useMemo(
    () =>
      buildStatementsPeriodsRail({
        availableMonths,
        todayISO,
        currentStatement: statement,
      }),
    [availableMonths, todayISO, statement]
  );

  const earnedSplit = React.useMemo(
    () => buildEarnedIncomeSplit(statement, daysByDate),
    [statement, daysByDate]
  );
  const carriedClosingCash = React.useMemo(
    () =>
      getCarriedClosingCash(
        daysByDate,
        statement.startDate,
        statement.cashBoxMode
      ),
    [daysByDate, statement.startDate, statement.cashBoxMode]
  );
  const billedByDate = React.useMemo(
    () => buildBilledByDate(udhariOrders),
    [udhariOrders]
  );
  const udhariPaymentAttributions = React.useMemo(
    () =>
      computeUdhariPaymentMonthAttributions(
        store.udhariOrders ?? [],
        store.udhariPayments ?? []
      ),
    [store.udhariOrders, store.udhariPayments]
  );
  const hasStatementActivity =
    statement.activeDaysCount > 0 ||
    statement.udhariOrderCount > 0 ||
    statement.accrualExpensesIncluded > 0;

  /* ----------------------------- Attention strip ---------------------------- */
  const attentionItems = React.useMemo(() => {
    const items: Array<{ key: string; label: string; tone: "expense" | "udhari" }> = [];
    if (statement.hasCashShortfall) {
      items.push({
        key: "shortfall",
        label: `Cash shortfall ${formatINR(Math.abs(statement.closingCash))}`,
        tone: "expense",
      });
    }
    if (statement.netPocketReimbursementDue !== 0) {
      items.push({
        key: "pocket",
        label: `${
          statement.netPocketReimbursementDue > 0
            ? "Pocket reimbursement due"
            : "Pocket over-reimbursed"
        } ${formatINR(Math.abs(statement.netPocketReimbursementDue))}`,
        tone: "udhari",
      });
    }
    if (statement.totalCountVariance !== 0) {
      items.push({
        key: "variance",
        label: `Count variance ${formatINR(statement.totalCountVariance, { signed: true })} across ${statement.varianceDaysCount} ${statement.varianceDaysCount === 1 ? "day" : "days"}`,
        tone: "udhari",
      });
    }
    return items;
  }, [statement]);

  const showAttentionStrip = attentionItems.length > 0;

  const handleFilterExceptions = () => {
    setTableFilter("exceptions");
    requestAnimationFrame(() => {
      tableSectionRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    });
  };

  /* --------------------------------- Table --------------------------------- */
  const recordedRows = React.useMemo(
    () => statement.days.filter(dayHasRecordedRow),
    [statement.days]
  );
  const exceptionRows = React.useMemo(
    () => statement.days.filter(dayIsException),
    [statement.days]
  );

  // The printed table has to reproduce the printed "Month Total", so the row
  // set is the whole recorded period. On screen the "Exceptions" chip hides the
  // non-exception rows only (`hideOnScreen` in DailyAuditTable) — a short
  // exception-only table under a full-period footer cannot be reconciled on
  // paper.
  const tableRows = React.useMemo(
    () => (tableFilter === "all" ? statement.days : recordedRows),
    [tableFilter, statement.days, recordedRows]
  );

  const sortedRows = React.useMemo(() => {
    const rows = [...tableRows];
    const dir = sort.dir === "asc" ? 1 : -1;
    rows.sort((a, b) => {
      if (sort.key === "date") return a.date.localeCompare(b.date) * dir;
      const diff = scopedNet(a, scope) - scopedNet(b, scope);
      return diff !== 0 ? diff * dir : a.date.localeCompare(b.date);
    });
    return rows;
  }, [tableRows, sort, scope]);

  const toggleSort = (key: "date" | "net") => {
    setSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === "asc" ? "desc" : "asc" }
        : { key, dir: key === "date" ? "asc" : "desc" }
    );
  };

  const auditSummary = React.useMemo(
    () =>
      auditDate
        ? statement.days.find((day) => day.date === auditDate) ?? null
        : null,
    [auditDate, statement.days]
  );
  const auditOrders = React.useMemo(
    () => (auditDate ? udhariOrders.filter((o) => o.date === auditDate) : []),
    [auditDate, udhariOrders]
  );

  // Mirror the audit sheet's open state, so the page can guard its other modals.
  // The cleanup matters: "Open in Daily Cashbook" closes the sheet and switches
  // view in one event, unmounting this component before it can report `false`.
  React.useEffect(() => {
    onModalOpenChange?.(auditDate !== null);
    return () => onModalOpenChange?.(false);
  }, [auditDate, onModalOpenChange]);

  /* ---------------- Print-only online register appendix ---------------- */
  // Every `mode: "upi"` entry inside the printed period, oldest first. This
  // table is the only paper record of the individual online payments behind
  // the aggregate net.
  const printUpiRows = React.useMemo(() => {
    const rows: Array<{
      id: string;
      date: string;
      party: string;
      fallback: string;
      note?: string;
      amount: number;
      isIncome: boolean;
    }> = [];

    for (const [date, record] of Object.entries(daysByDate)) {
      if (date < statement.startDate || date > statement.endDate) continue;
      for (const entry of record.entries) {
        if (entry.mode !== "upi") continue;
        rows.push({
          id: entry.id,
          date,
          party: entry.party,
          fallback: getDefaultEntryLabel(entry.type, entry.mode),
          note: entry.note,
          amount: entry.amount,
          isIncome: entry.type === "income",
        });
      }
    }

    rows.sort((a, b) => a.date.localeCompare(b.date));
    return rows;
  }, [daysByDate, statement.startDate, statement.endDate]);

  const scopeLabel = scope === "cash" ? "Cash" : scope === "upi" ? "Online / UPI" : "All Business";

  const dailyAuditTable = (
    <DailyAuditTable
      ref={tableSectionRef}
      statement={statement}
      scope={scope}
      todayISO={todayISO}
      sortedRows={sortedRows}
      tableFilter={tableFilter}
      onFilterChange={setTableFilter}
      sort={sort}
      onToggleSort={toggleSort}
      recordedCount={recordedRows.length}
      exceptionCount={exceptionRows.length}
      periodLabel={periodLabel}
      billedByDate={billedByDate}
      onAuditDate={setAuditDate}
    />
  );

  return (
    <div className="flex flex-col gap-5 bg-background px-4 pt-3 pb-24 sm:px-6 sm:pt-5 sm:pb-6 print:bg-white print:px-0 print:py-0">
      {/* Print-Only A4 Letterhead — always present so a print always yields the
          full statement. */}
      <div className="hidden border-b border-border pb-3 print:block">
        <div className="flex items-baseline justify-between gap-4">
          <div className="flex flex-col gap-0.5">
            <span className="text-[11px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
              Rashmi Products
            </span>
            <h1 className="text-lg font-semibold tracking-tight text-foreground">
              {statement.mode === "monthly" ? "Monthly Statement" : "Handoff Statement"} ·{" "}
              {periodLabel}
              {/* The paper names its own scope — a Cash- or UPI-only sheet must
                  not be read as the full statement. */}
              {scope !== "all" && <> · {scopeLabel}</>}
            </h1>
          </div>
          <span className="num-tabular text-right text-xs font-medium text-muted-foreground">
            {statement.status === "mtd"
              ? `Month to Date (as of ${formatShortDate(statement.asOfDate)})`
              : statement.status === "closed"
                ? "Closed Period"
                : statement.status === "custom"
                  ? "Custom Range"
                  : "Upcoming Period"}
          </span>
        </div>
      </div>

      {/* Desktop 2-pane layout: Periods rail + statement workspace. Collapses
          to a single column below `lg` and to a plain block in print. */}
      <div className="lg:flex lg:items-start lg:gap-4 print:block">
        {/* Desktop Periods rail (lg+ only; hidden on mobile/tablet and print) */}
        <aside
          aria-label="Statement periods"
          className="no-print hidden lg:flex print:hidden w-[252px] xl:w-[268px] shrink-0 flex-col self-start overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(22,22,20,0.03)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border bg-surface-warm px-3 py-2">
            <h2 className="min-w-0 truncate text-xs font-semibold text-foreground">
              Periods
            </h2>
            <span className="num-tabular inline-flex shrink-0 items-center rounded-full border border-border bg-card px-2 py-0.5 text-[10.5px] leading-none font-medium whitespace-nowrap text-muted-foreground">
              {periodsRail.months.length}
            </span>
          </div>

          <div className="flex flex-col py-1">
            {periodsRail.months.map((row) => (
              <button
                key={row.yearMonth}
                type="button"
                aria-pressed={row.active}
                onClick={() => onSelectMonth(row.yearMonth)}
                className={cn(
                  "flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition-colors motion-reduce:transition-none",
                  row.active ? "bg-primary-soft" : "hover:bg-surface-warm/70"
                )}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    className={cn(
                      "inline-flex size-7 shrink-0 items-center justify-center rounded-md border text-[10px] font-semibold tracking-wide uppercase",
                      row.active
                        ? "border-primary-soft-border bg-card text-foreground"
                        : "border-border bg-surface-warm text-muted-foreground"
                    )}
                  >
                    {row.shortMonth}
                  </span>
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="truncate text-xs font-medium text-foreground">
                      {row.label}
                    </span>
                    <span className="num-tabular truncate text-[10.5px] leading-tight text-muted-foreground">
                      {row.activeDaysCount > 0
                        ? `${row.statusLabel} · ${row.activeDaysCount} ${
                            row.activeDaysCount === 1 ? "day" : "days"
                          }`
                        : row.hasUdhariActivity
                          ? `${row.statusLabel} · Udhari`
                          : `${row.statusLabel} · 0 days`}
                    </span>
                  </span>
                </span>
                <span
                  title="Monthly Profit (earned)"
                  className={cn(
                    "num-tabular shrink-0 text-[11.5px] font-semibold whitespace-nowrap",
                    row.isEmpty
                      ? "text-muted-foreground"
                      : row.displayProfit > 0
                        ? "text-income"
                        : row.displayProfit < 0
                          ? "text-expense"
                          : "text-muted-foreground"
                  )}
                >
                  {row.isEmpty ? (
                    "—"
                  ) : (
                    <CurrencyAmount value={row.displayProfit} signed />
                  )}
                </span>
              </button>
            ))}
          </div>

          {onSelectCustomRange && periodsRail.presets.length > 0 && (
            <div className="flex flex-col border-t border-border/70 py-1">
              <span className="px-3 pt-2.5 pb-1 text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                Quick Handoff
              </span>
              {periodsRail.presets.map((preset) => (
                <button
                  key={preset.key}
                  type="button"
                  aria-pressed={preset.active}
                  onClick={() =>
                    onSelectCustomRange(preset.startDate, preset.endDate)
                  }
                  className={cn(
                    "flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition-colors motion-reduce:transition-none",
                    preset.active
                      ? "bg-primary-soft"
                      : "hover:bg-surface-warm/70"
                  )}
                >
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="truncate text-xs font-medium text-foreground">
                      {preset.label}
                    </span>
                    <span className="num-tabular truncate text-[10.5px] leading-tight text-muted-foreground">
                      {formatCompactRangeLabel(
                        preset.startDate,
                        preset.endDate
                      )}{" "}
                      · {preset.days} days
                    </span>
                  </span>
                  <ArrowRight
                    className="size-3 shrink-0 text-muted-foreground"
                    strokeWidth={1.6}
                    aria-hidden="true"
                  />
                </button>
              ))}
            </div>
          )}
        </aside>

        {/* Right Statement Workspace */}
        <div className="flex min-w-0 flex-1 flex-col gap-5">
      {/* Title Row + Channel Scope Switcher — page-header rhythm (same
          unboxed title row as the Cashbook) instead of a second card band.
          On a phone the month is already named above, so below `sm` this drops
          the duplicate `h1`; the pills stay grouped on their own row. */}
      <div className="no-print flex flex-wrap items-center justify-between gap-2 sm:items-center sm:gap-3">
        {/* Below `sm` the visible h1 is dropped, so keep a real top-level
            heading for assistive tech rather than leaving the page h2-first. */}
        <h1 className="sr-only sm:hidden">{periodLabel} statement</h1>
        <span className="num-tabular text-[13px] font-medium text-muted-foreground sm:hidden">
          {formatStatementHeaderCue(statement)}
        </span>
        <div className="hidden flex-wrap items-baseline gap-2.5 sm:flex">
          <h1 className="text-[22px] leading-tight font-semibold tracking-[-0.02em] text-foreground sm:text-[24px]">
            {periodLabel}
          </h1>
          <span className="text-[11px] font-medium text-muted-foreground sm:inline">
            {subtitle}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
          {/* Channel scope — All / Cash / Online / UPI for the statement itself */}
          <div
            ref={scopeTrackRef}
            role="group"
            aria-label="Channel scope"
            data-thumb-ready={scopeThumb.ready ? "true" : "false"}
            className="motion-segmented-track no-print relative inline-flex shrink-0 items-center rounded-lg border border-border bg-muted p-0.5 text-xs dark:bg-background max-sm:flex max-sm:flex-1 max-sm:justify-center"
          >
            <SlidingThumb {...scopeThumb} />
            {SCOPE_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => setScope(option.value)}
                aria-pressed={scope === option.value}
                className={cn(
                  "relative z-10 inline-flex items-center justify-center rounded-md px-2.5 py-1.5 font-medium transition-[scale,color,background-color,box-shadow] duration-150 ease-[var(--ease-out)] active:scale-[0.97] max-sm:min-h-[38px] max-sm:flex-1 max-sm:whitespace-nowrap sm:py-1",
                  scope === option.value
                    ? "bg-card text-foreground shadow-[0_1px_2px_rgba(22,22,20,0.08)] dark:ring-1 dark:ring-border"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Vertical stack of the statement body — the same subtree prints. */}
      <div className="flex flex-col gap-5">
      <StatementKpiStrip
        statement={statement}
        scope={scope}
        carriedClosingCash={carriedClosingCash}
        onOpenUdhari={onOpenUdhari}
        earnedSplit={earnedSplit}
      />

      {/* Conditional attention strip */}
      {showAttentionStrip && (
        <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-udhari/30 bg-udhari-soft px-4 py-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
              <AlertCircle
                className="size-3.5 text-udhari"
                strokeWidth={1.6}
                aria-hidden="true"
              />
              Needs attention
            </span>
            {attentionItems.map((item) => (
              <span
                key={item.key}
                className={cn(
                  "num-tabular",
                  item.tone === "expense" ? "text-expense" : "text-udhari"
                )}
              >
                {item.label}
              </span>
            ))}
          </div>
          <button
            type="button"
            onClick={handleFilterExceptions}
            className="inline-flex items-center gap-1 text-xs font-medium text-udhari hover:underline"
          >
            <span>Filter exceptions</span>
            <ArrowRight className="size-3" strokeWidth={1.6} />
          </button>
        </div>
      )}

      {!hasStatementActivity ? (
        <>
          <section
            aria-label="Empty period"
            className="print-exact overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(22,22,20,0.035)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] print-reset"
          >
            <div className="flex flex-col items-center justify-center gap-1.5 px-5 py-5 text-center">
              <span className="text-sm font-medium text-foreground">
                No entries in {periodLabel}
              </span>
              <span className="num-tabular text-[12px] text-muted-foreground sm:whitespace-nowrap">
                {scope === "cash"
                  ? `Cash In ${formatINR(statement.cashIncome)} − Cash Out ${formatINR(statement.cashExpenses)} = Cash Net ${formatINR(statement.cashNet, { signed: true })}`
                  : scope === "upi"
                    ? `UPI In ${formatINR(statement.upiIncome)} − UPI Out ${formatINR(statement.upiExpenses)} = UPI Net ${formatINR(statement.upiNet, { signed: true })}`
                    : statement.accrualExpensesIncluded > 0 ||
                        statement.accrualExpensesExcluded > 0
                      ? `Earned Income ${formatINR(statement.earnedIncome)} − P&L Expenses ${formatINR(statement.earnedExpenses)} = Monthly Profit ${formatINR(statement.earnedProfit, { signed: true })}`
                      : `Received ${formatINR(statement.netProfit)} + Udhari Billed ${formatINR(statement.udhariBilledThisMonth)} − Udhari Received ${formatINR(statement.linkedUdhariCollectedThisMonth)} = Monthly Profit ${formatINR(statement.earnedProfit, { signed: true })}`}
              </span>
              <span className="num-tabular text-[12px] whitespace-nowrap text-muted-foreground">
                {`Opening ${
                  carriedClosingCash !== null
                    ? formatINR(carriedClosingCash)
                    : formatINR(statement.openingCash)
                } → Closing ${
                  carriedClosingCash !== null
                    ? formatINR(carriedClosingCash)
                    : formatINR(statement.closingCash)
                }`}
              </span>
              {showEmptyMonthBanner && fallbackMonth && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onSelectMonth(fallbackMonth.yearMonth)}
                  className="no-print mt-1 h-8 border-border bg-background text-xs font-medium text-foreground hover:bg-muted"
                >
                  <span>View {fallbackMonth.fullLabel} statement</span>
                  <ArrowRight data-icon="inline-end" />
                </Button>
              )}
            </div>
          </section>

          <TreasuryHealthRow
            statement={statement}
            scope={scope}
            onScopeChange={setScope}
            onOpenUdhari={onOpenUdhari}
            earnedSplit={earnedSplit}
            udhariPeriodLabel={udhariPeriodLabel}
          />

          {dailyAuditTable}
        </>
      ) : (
        <>
          <ProductSalesCard breakdown={productBreakdown} />

          <BreakdownCards
            statement={statement}
            scope={scope}
            expanded={breakdownExpanded}
            onToggleExpanded={() => setBreakdownExpanded((prev) => !prev)}
            daysByDate={daysByDate}
            udhariPaymentAttributions={udhariPaymentAttributions}
            partyChannels={partyChannels}
            udhariPartyKeys={udhariPartyKeys}
            onSetPartyChannel={onSetPartyChannel}
            channelFilter={channelFilter}
            onChannelFilterChange={setChannelFilter}
          />

          {dailyAuditTable}

          {/* Detailed analysis & charts — folded by default for a calm
              ledger-first phone read, always expanded in print. */}
          <div className="flex flex-col">
            <button
              type="button"
              onClick={() => setDetailsOpen((prev) => !prev)}
              aria-expanded={detailsOpen}
              aria-controls="statement-detailed-analysis"
              className="no-print flex min-h-[56px] w-full items-center justify-between gap-3 rounded-xl border border-border bg-card px-5 py-3.5 text-left shadow-[0_1px_2px_rgba(22,22,20,0.035)] transition-[background-color,border-color,scale] duration-150 ease-[var(--ease-out)] active:scale-[0.99] hover:border-border/90 hover:bg-surface-warm/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
            >
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="text-sm font-semibold tracking-tight text-foreground">
                  Detailed Analysis &amp; Charts
                </span>
                <span className="text-[13px] leading-5 text-muted-foreground">
                  Profit bridge, daily graph, cash reconciliation &amp; business mix
                </span>
              </span>
              <ChevronDown
                className={cn(
                  "size-4 shrink-0 text-muted-foreground transition-transform duration-200 ease-[var(--ease-out)] motion-reduce:transition-none",
                  detailsOpen && "rotate-180"
                )}
                strokeWidth={1.6}
                aria-hidden="true"
              />
            </button>

            <div
              id="statement-detailed-analysis"
              data-open={detailsOpen ? "true" : "false"}
              aria-hidden={!detailsOpen}
              inert={!detailsOpen}
              className="motion-collapsible print:block"
            >
              <div className="motion-collapsible-inner -mx-1 px-1 pb-1 print:m-0 print:p-0">
                <div className="flex flex-col gap-5 pt-5 print:pt-0">
            <ProfitBridgeCard
              statement={statement}
              scope={scope}
              onScopeChange={setScope}
              onOpenUdhari={() =>
                onOpenUdhari(
                  statement.mode === "monthly"
                    ? (statement.yearMonth ?? undefined)
                    : undefined
                )
              }
              earnedSplit={earnedSplit}
              periodLabel={periodLabel}
            />

            <StatementChartCard
              statement={statement}
              scope={scope}
              todayISO={todayISO}
              daysByDate={daysByDate}
              udhariOrders={udhariOrders}
              periodLabel={periodLabel}
              fallbackMonth={fallbackMonth}
              showEmptyMonthBanner={showEmptyMonthBanner}
              onSelectMonth={onSelectMonth}
              onAuditDate={setAuditDate}
            />

            <TreasuryHealthRow
              statement={statement}
              scope={scope}
              onScopeChange={setScope}
              onOpenUdhari={onOpenUdhari}
              earnedSplit={earnedSplit}
              udhariPeriodLabel={udhariPeriodLabel}
            />
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Print-only online register appendix — on paper the owner would
          otherwise get only the aggregate "Bank / UPI net" and could not
          reconstruct a specific supplier payment. It prints whenever the sheet
          carries online figures (All or Online / UPI scope); a Cash-scoped sheet
          stays cash-only by design. */}
      {scope !== "cash" && (
        <div className="hidden border-t border-border pt-4 print:block">
          <div className="print-avoid-break">
            <div className="flex items-baseline justify-between gap-3 pb-1">
              <h2 className="text-xs font-semibold tracking-[0.08em] text-foreground uppercase">
                Online / UPI Register
              </h2>
              <span className="num-tabular text-[11px] text-muted-foreground">
                {printUpiRows.length}{" "}
                {printUpiRows.length === 1 ? "entry" : "entries"} · {periodLabel}
              </span>
            </div>
            <p className="pb-2 text-[11px] text-muted-foreground">
              Detail behind the Bank / UPI figures above — already included in this
              statement.
            </p>
          </div>

          {printUpiRows.length === 0 ? (
            <p className="text-[11px] text-muted-foreground">
              No online / UPI entries in this period.
            </p>
          ) : (
            <table className="w-full border-collapse text-[11px]">
              <thead className="print-avoid-break">
                <tr className="border-b border-border text-left text-muted-foreground">
                  <th className="py-1.5 pr-3 font-semibold tracking-[0.04em] uppercase">
                    Date
                  </th>
                  <th className="py-1.5 pr-3 font-semibold tracking-[0.04em] uppercase">
                    Party / Particulars
                  </th>
                  <th className="py-1.5 pr-3 font-semibold tracking-[0.04em] uppercase">
                    Note
                  </th>
                  <th className="py-1.5 text-right font-semibold tracking-[0.04em] uppercase">
                    Amount
                  </th>
                </tr>
              </thead>
              <tbody>
                {printUpiRows.map((row) => (
                  <tr key={row.id} className="border-b border-border/60 print-avoid-break">
                    <td className="num-tabular py-1.5 pr-3 whitespace-nowrap text-foreground">
                      {formatDisplayDate(row.date)}
                    </td>
                    <td className="py-1.5 pr-3 text-foreground">
                      {row.party || row.fallback}
                      {row.isIncome ? null : (
                        <span className="ml-1 text-muted-foreground">(Paid out)</span>
                      )}
                    </td>
                    <td className="py-1.5 pr-3 text-muted-foreground">
                      {row.note || "—"}
                    </td>
                    <td
                      className={cn(
                        "num-tabular py-1.5 text-right font-medium",
                        row.isIncome ? "text-income" : "text-expense"
                      )}
                    >
                      <CurrencyAmount
                        value={row.amount}
                        signed={row.isIncome}
                        forceMinus={!row.isIncome}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                {/* Hand-check subtotal. Each figure sits in the Amount column,
                    right-aligned with the rows above, and is labelled on its own
                    row — so "In", "Out" and "Net" can never be read as the
                    signed net of the column they sum. */}
                <tr className="print-avoid-break border-t border-border">
                  <td
                    colSpan={3}
                    className="py-1.5 pr-3 text-right text-muted-foreground"
                  >
                    Online inflow
                  </td>
                  <td className="num-tabular py-1.5 text-right font-medium text-income">
                    {formatINR(statement.upiIncome)}
                  </td>
                </tr>
                <tr className="print-avoid-break border-t border-border/60">
                  <td
                    colSpan={3}
                    className="py-1.5 pr-3 text-right text-muted-foreground"
                  >
                    Online outflow
                  </td>
                  <td className="num-tabular py-1.5 text-right font-medium text-expense">
                    <CurrencyAmount value={statement.upiExpenses} forceMinus />
                  </td>
                </tr>
                <tr className="print-avoid-break border-t border-border">
                  <td colSpan={3} className="py-1.5 pr-3 text-right font-semibold">
                    Period online net
                  </td>
                  <td
                    className={cn(
                      "num-tabular py-1.5 text-right font-semibold",
                      statement.upiNet >= 0 ? "text-income" : "text-expense"
                    )}
                  >
                    <CurrencyAmount value={statement.upiNet} signed />
                  </td>
                </tr>
              </tfoot>
            </table>
          )}
        </div>
      )}

      {/* Print-only handoff sign-off */}
      <div className="hidden border-t border-border pt-4 print:block print-avoid-break">
        <div className="grid grid-cols-2 gap-10 text-[11px] text-foreground">
          <div className="flex flex-col gap-7">
            <span className="text-xs font-semibold">Prepared &amp; Handed Over By</span>
            <div className="flex items-baseline justify-between border-t border-foreground/40 pt-1 text-muted-foreground">
              <span>Signature</span>
              <span>Date</span>
            </div>
            <span className="num-tabular">
              Closing Cash:{" "}
              <strong
                className={cn(
                  "font-semibold",
                  statement.hasCashShortfall ? "text-expense" : "text-foreground"
                )}
              >
                {formatINR(statement.closingCash)}
              </strong>
            </span>
          </div>
          <div className="flex flex-col gap-7">
            <span className="text-xs font-semibold">
              Verified &amp; Received By
            </span>
            <div className="flex items-baseline justify-between border-t border-foreground/40 pt-1 text-muted-foreground">
              <span>Signature</span>
              <span>Date</span>
            </div>
            <span className="num-tabular">
              Counted Cash:{" "}
              <strong className="font-semibold text-foreground">
                {formatINR(
                  statement.days
                    .slice()
                    .reverse()
                    .find((day) => day.actualCashCount !== null)
                    ?.effectiveClosingCash ?? statement.closingCash
                )}
              </strong>
            </span>
          </div>
        </div>
        <p className="mt-4 text-[10px] text-muted-foreground">
          Generated {formatDisplayDate(statement.asOfDate)} · Rashmi Products ·{" "}
          {statement.mode === "monthly" ? "Monthly" : "Custom range"} statement
        </p>
      </div>
      </div>
        </div>
      </div>

      <DayAuditSheet
        open={auditDate !== null}
        onOpenChange={(open) => {
          if (!open) setAuditDate(null);
        }}
        daySummary={auditSummary}
        dayRecord={auditDate ? daysByDate[auditDate] ?? null : null}
        dayUdhariOrders={auditOrders}
        udhariPaymentAttributions={udhariPaymentAttributions}
        onOpenInCashbook={onInspectDate}
      />
    </div>
  );
}
