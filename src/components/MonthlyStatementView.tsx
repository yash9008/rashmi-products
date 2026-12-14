"use client";

import * as React from "react";
import { AlertCircle, ArrowRight } from "lucide-react";
import { cn } from "cn";
import { CurrencyAmount } from "@/components/CurrencyAmount";
import {
  BankOnlineStatementView,
  type BankOnlineHandlers,
} from "@/components/BankOnlineStatementView";
import { DayAuditSheet } from "@/components/DayAuditSheet";
import { type LedgerViewMode } from "@/components/LedgerWorkspace";
import { Button } from "@/components/ui/button";
import {
  formatCompactRangeLabel,
  formatDisplayDate,
  formatINR,
  formatMonthNameShort,
  formatMonthYear,
  formatShortDate,
  getDefaultEntryLabel,
  getYearMonth,
  shiftYearMonth,
} from "@/lib/format";
import type {
  AvailableMonthSummary,
  CustomerChannel,
  DayRecord,
  MonthlyStatement,
  UdhariOrder,
} from "@/types/ledger";
import { BreakdownCards } from "@/components/statements/BreakdownCards";
import { DailyAuditTable } from "@/components/statements/DailyAuditTable";
import { ProfitBridgeCard } from "@/components/statements/ProfitBridgeCard";
import { StatementChartCard } from "@/components/statements/StatementChartCard";
import { StatementKpiStrip } from "@/components/statements/StatementKpiStrip";
import { TreasuryHealthRow } from "@/components/statements/TreasuryHealthRow";
import {
  buildBilledByDate,
  buildEarnedIncomeSplit,
  getCarriedClosingCash,
  dayHasRecordedRow,
  dayIsException,
  scopedNet,
  type ChannelScope,
  type TableFilter,
} from "@/components/statements/helpers";

export type StatementTab = "statement" | "bank";

interface MonthlyStatementViewProps {
  statement: MonthlyStatement;
  availableMonths: AvailableMonthSummary[];
  todayISO: string;
  onSelectMonth: (yearMonth: string) => void;
  onInspectDate: (date: string) => void;
  onOpenUdhari: () => void;
  daysByDate: Record<string, DayRecord>;
  udhariOrders: UdhariOrder[];
  /** Controlled sub-tab so a caller can jump straight to the register. */
  statementTab: StatementTab;
  onStatementTabChange: (tab: StatementTab) => void;
  /** Mirrors the day-audit sheet's open state, so the page can guard its modals. */
  onModalOpenChange?: (open: boolean) => void;
  /** Props the online register needs from the page. */
  registerProps: BankOnlineRegisterProps;
  /** Explicit channel overrides keyed by `normalizePartyKey(name)`. */
  partyChannels?: Record<string, CustomerChannel>;
  /** Normalised Udhari customer keys — they resolve `Shop` by default. */
  udhariPartyKeys?: Set<string>;
  /** Persists one party's `Shop | Direct` channel (shared with Cashbook). */
  onSetPartyChannel?: (party: string, channel: CustomerChannel) => void;
}

/**
 * Everything the online register needs from the page: its store-backed data,
 * the day it is showing, and the shared ledger handlers.
 */
export interface BankOnlineRegisterProps {
  knownIncomeParties: string[];
  knownExpenseLabels: string[];
  incomeQuickPick: string[];
  expenseQuickPick: string[];
  pendingUdhariByCustomer?: Record<string, { customer: string; balance: number }>;
  viewMode: LedgerViewMode;
  onViewModeChange: (mode: LedgerViewMode) => void;
  selectedDay: string | null;
  onSelectDay: (date: string) => void;
  onAddOnlineEntry: (targetDate?: string) => void;
  /** The day the register resolves to — lets the page's day chip stay in sync. */
  onResolveDay?: (date: string) => void;
  handlers: BankOnlineHandlers;
}

const SCOPE_OPTIONS: Array<{ value: ChannelScope; label: string }> = [
  { value: "all", label: "All Business" },
  { value: "cash", label: "Cash" },
  { value: "upi", label: "Online / UPI" },
];

export function MonthlyStatementView({
  statement,
  availableMonths,
  todayISO,
  onSelectMonth,
  onInspectDate,
  onOpenUdhari,
  daysByDate,
  udhariOrders,
  statementTab,
  onStatementTabChange,
  onModalOpenChange,
  registerProps,
  partyChannels,
  udhariPartyKeys,
  onSetPartyChannel,
}: MonthlyStatementViewProps) {
  // The register tab hides the scope switcher, so a scope carried in from the
  // statement tab would print a "· Cash" letterhead and cash-only KPIs over a
  // page that also carries the full Online / UPI appendix. The bank tab always
  // reads as "all" — derived rather than reset in an effect, so the first
  // painted frame is already right and no cascading render is needed. The
  // appendix itself stays: this tab is where the UPI rows are printed.
  const [statementTabScope, setScope] = React.useState<ChannelScope>("all");
  const scope: ChannelScope =
    statementTab === "bank" ? "all" : statementTabScope;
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
  const [auditDate, setAuditDate] = React.useState<string | null>(null);
  const tableSectionRef = React.useRef<HTMLElement | null>(null);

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
    // Screen only (the print letterhead below keeps its own text): on the
    // Bank / Online sub-tab this eyebrow names the register, not the statement.
    if (statementTab === "bank") {
      return `Online / UPI Register \u00b7 As of ${formatShortDate(statement.asOfDate)}`;
    }
    if (statement.status === "custom") {
      const rangeDays = statement.days.length;
      return rangeDays === 1
        ? "1-Day Statement \u00b7 Custom Range"
        : `${rangeDays}-Day Handoff Statement \u00b7 Custom Range`;
    }
    if (statement.status === "mtd") {
      return `Monthly Statement \u00b7 As of ${formatShortDate(statement.asOfDate)}`;
    }
    if (statement.status === "upcoming") return "Monthly Statement \u00b7 Upcoming";
    return "Monthly Statement \u00b7 Closed Month";
  }, [statementTab, statement.status, statement.asOfDate, statement.days.length]);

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

  // Jump to the month that owns the audited day and open the online register.
  const handleOpenOnline = (date: string) => {
    const yearMonth = getYearMonth(date);
    if (statement.yearMonth !== yearMonth) {
      onSelectMonth(yearMonth);
    }
    registerProps.onSelectDay(date);
    onStatementTabChange("bank");
  };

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
  // Every `mode: "upi"` entry inside the printed period, oldest first. The
  // screen register is no-print, so this table is the only paper record of
  // the individual online payments behind the aggregate net.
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

  return (
    <div className="flex flex-col gap-5 bg-background px-4 pt-4 pb-24 sm:px-6 sm:pt-5 sm:pb-6 print:bg-white print:px-0 print:py-0">
      {/* Print-Only A4 Letterhead — always present so printing from the Bank
          tab still yields the full statement, never a blank page. */}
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

      {/* Title Row + Channel Scope Switcher + Statement sub-tab.
          On a phone the month is already named above and inside the register
          header, so below `sm` this drops the duplicate `h1` AND the card
          chrome: a bordered 52px box whose only occupant was a pill pair read
          as a band between the stepper and the net card. The pills stay grouped
          on their own row. */}
      <div className="no-print flex flex-wrap items-center justify-between gap-2 sm:items-end sm:gap-3 sm:rounded-lg sm:border sm:border-border sm:bg-card sm:px-5 sm:py-4 sm:shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        {/* Below `sm` the visible h1 is dropped, so keep a real top-level
            heading for assistive tech rather than leaving the page h2-first. */}
        <h1 className="sr-only sm:hidden">{periodLabel} statement</h1>
        <span className="text-[11px] font-medium tracking-[0.04em] text-muted-foreground uppercase sm:hidden">
          {statement.status === "mtd"
            ? `MTD \u00b7 As of ${formatShortDate(statement.asOfDate)}`
            : subtitle}
        </span>
        <div className="hidden flex-wrap items-baseline gap-2.5 sm:flex">
          <h1 className="text-[20px] leading-tight font-semibold tracking-[-0.02em] text-foreground sm:text-[22px]">
            {periodLabel}
          </h1>
          <span className="hidden text-[11px] font-medium tracking-[0.04em] text-muted-foreground uppercase sm:inline">
            {subtitle}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
          {/* Channel scope — only meaningful for the statement itself */}
          {statementTab === "statement" && (
            <div
              role="group"
              aria-label="Channel scope"
              className="no-print inline-flex shrink-0 items-center rounded-md border border-border bg-muted p-0.5 dark:bg-background text-[11px] max-sm:flex max-sm:flex-1 max-sm:justify-center"
            >
              {SCOPE_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setScope(option.value)}
                  aria-pressed={scope === option.value}
                  className={cn(
                    "rounded-md px-2 py-1 font-medium transition-colors max-sm:flex-1 max-sm:whitespace-nowrap",
                    scope === option.value
                      ? "bg-card text-foreground shadow-[0_1px_2px_rgba(15,23,42,0.08)] dark:ring-1 dark:ring-border"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>
          )}

          {/* Statement | Bank / Online — one pill idiom, same as the scope chips */}
          <div
            role="group"
            aria-label="Statement view"
            className="no-print inline-flex shrink-0 items-center rounded-md border border-border bg-muted p-0.5 dark:bg-background text-[11px] max-sm:flex max-sm:flex-1 max-sm:justify-center"
          >
            {(
              [
                { value: "statement", label: "Statement" },
                { value: "bank", label: "Bank / Online" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.value}
                type="button"
                onClick={() => onStatementTabChange(tab.value)}
                aria-pressed={statementTab === tab.value}
                className={cn(
                  "rounded-md px-2 py-1 font-medium transition-colors max-sm:flex-1 max-sm:whitespace-nowrap",
                  statementTab === tab.value
                    ? "bg-card text-foreground shadow-[0_1px_2px_rgba(15,23,42,0.08)] dark:ring-1 dark:ring-border"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* A custom range spans days, not months — the register would silently
          under-count, so say so plainly instead of showing partial numbers. */}
      {statementTab === "bank" && statement.mode === "custom" && (
        <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3 text-xs shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <span className="text-body-ink">
            The Bank / Online register covers whole months. Switch to a monthly
            period to review online entries.
          </span>
          <button
            type="button"
            onClick={() => onStatementTabChange("statement")}
            className="shrink-0 rounded-md px-2 py-1 font-medium text-primary transition-colors hover:text-primary/80"
          >
            Show statement →
          </button>
        </div>
      )}

      {statementTab === "bank" && statement.mode === "monthly" && statement.yearMonth && (
        <BankOnlineStatementView
          yearMonth={statement.yearMonth}
          asOfDate={statement.asOfDate}
          todayISO={todayISO}
          daysByDate={daysByDate}
          knownIncomeParties={registerProps.knownIncomeParties}
          knownExpenseLabels={registerProps.knownExpenseLabels}
          incomeQuickPick={registerProps.incomeQuickPick}
          expenseQuickPick={registerProps.expenseQuickPick}
          udhariOrders={udhariOrders}
          pendingUdhariByCustomer={registerProps.pendingUdhariByCustomer}
          viewMode={registerProps.viewMode}
          onViewModeChange={registerProps.onViewModeChange}
          selectedDay={registerProps.selectedDay}
          onSelectDay={registerProps.onSelectDay}
          onAddOnlineEntry={registerProps.onAddOnlineEntry}
          onResolveDay={registerProps.onResolveDay}
          monthEarnedProfit={statement.earnedProfit}
          monthCashNet={statement.cashNet}
          handlers={registerProps.handlers}
        />
      )}

      {/* The statement subtree stays mounted so printing always produces the
          full letterhead and body — it is only hidden on screen. */}
      <div
        className={cn(
          "flex flex-col gap-5",
          statementTab === "bank" && "hidden print:flex"
        )}
      >
      <StatementKpiStrip
        statement={statement}
        scope={scope}
        carriedClosingCash={carriedClosingCash}
        onOpenUdhari={onOpenUdhari}
      />

      {/* Conditional attention strip */}
      {showAttentionStrip && (
        <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-lg border border-udhari/30 bg-udhari-soft px-4 py-2.5">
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

      {statement.activeDaysCount === 0 ? (
        <section
          aria-label="Empty period"
          className="print-exact overflow-hidden rounded-lg border border-border bg-card print-reset"
        >
          <div className="flex flex-col items-center justify-center gap-1.5 px-5 py-5 text-center">
            <span className="text-sm font-medium text-foreground">
              No entries in {periodLabel}
            </span>
            <span className="num-tabular text-[12px] text-muted-foreground sm:whitespace-nowrap">
              {scope === "cash"
                ? `Cash Inflow ${formatINR(statement.cashIncome)} − Cash Outflow ${formatINR(statement.cashExpenses)} = Cash Net ${formatINR(statement.cashNet, { signed: true })}`
                : scope === "upi"
                  ? `UPI Inflow ${formatINR(statement.upiIncome)} − UPI Outflow ${formatINR(statement.upiExpenses)} = UPI Net ${formatINR(statement.upiNet, { signed: true })}`
                  : `Cash Profit ${formatINR(statement.netProfit)} + Billed ${formatINR(statement.udhariBilledThisMonth)} − Paid ${formatINR(statement.linkedUdhariCollectedThisMonth)} = Earned ${formatINR(statement.earnedProfit, { signed: true })}`}
            </span>
            <span className="num-tabular text-[11px] whitespace-nowrap text-muted-foreground">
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
                className="no-print mt-1 h-7 border-border bg-background text-xs font-medium text-foreground hover:bg-muted"
              >
                <span>View {fallbackMonth.fullLabel} statement</span>
                <ArrowRight data-icon="inline-end" />
              </Button>
            )}
          </div>
        </section>
      ) : (
        <>
          <ProfitBridgeCard
            statement={statement}
            scope={scope}
            onScopeChange={setScope}
            onOpenUdhari={onOpenUdhari}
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
        </>
      )}

      <TreasuryHealthRow
        statement={statement}
        scope={scope}
        onScopeChange={setScope}
        onOpenUdhari={onOpenUdhari}
        earnedSplit={earnedSplit}
        udhariPeriodLabel={udhariPeriodLabel}
      />

      {statement.activeDaysCount > 0 && (
        <BreakdownCards
          statement={statement}
          scope={scope}
          expanded={breakdownExpanded}
          onToggleExpanded={() => setBreakdownExpanded((prev) => !prev)}
          partyChannels={partyChannels}
          udhariPartyKeys={udhariPartyKeys}
          onSetPartyChannel={onSetPartyChannel}
        />
      )}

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

      {/* Print-only online register appendix — the screen register is no-print,
          so on paper the owner would otherwise get only the aggregate
          "Bank / UPI net" and could not reconstruct a specific supplier
          payment. The Bank tab always prints it: the scope switcher is
          screen-only, so a leftover "Cash" scope must not strip the very rows
          the owner came to this tab to print. On the Statement tab a
          Cash-scoped sheet stays cash-only by design. */}
      {(scope !== "cash" || statementTab === "bank") && (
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

      <DayAuditSheet
        open={auditDate !== null}
        onOpenChange={(open) => {
          if (!open) setAuditDate(null);
        }}
        daySummary={auditSummary}
        dayRecord={auditDate ? daysByDate[auditDate] ?? null : null}
        dayUdhariOrders={auditOrders}
        onOpenInCashbook={onInspectDate}
        onOpenInOnline={handleOpenOnline}
      />
    </div>
  );
}
