"use client";

import * as React from "react";
import { AlertCircle, ArrowDown, ArrowRight, ArrowUp, ChevronsUpDown } from "lucide-react";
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
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  formatCompactRangeLabel,
  formatDisplayDate,
  formatINR,
  formatMonthNameShort,
  formatMonthYear,
  formatShortDate,
  formatWeekdayShort,
  getDefaultEntryLabel,
  getYearMonth,
  shiftYearMonth,
} from "@/lib/format";
import {
  type AvailableMonthSummary,
  type DayRecord,
  type DaySummary,
  type GroupedTotal,
  type MonthlyStatement,
  type UdhariOrder,
} from "@/types/ledger";

type ChannelScope = "all" | "cash" | "upi";
type ChartMode = "flow" | "trend";
type TableFilter = "recorded" | "all" | "exceptions";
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

const BREAKDOWN_LIMIT = 6;

/**
 * Shared column template for the Settlement Rails header and every rail row.
 * `Outflow` is dropped below `sm`, where four numeric columns would clip `Net`
 * on 320–375px phones.
 */
const railGridClass =
  "grid items-center grid-cols-[minmax(0,1fr)_minmax(0,4.5rem)_minmax(0,5rem)] gap-x-2 sm:grid-cols-[minmax(0,1fr)_5.5rem_5.5rem_6rem] sm:gap-x-3 lg:grid-cols-[minmax(0,1fr)_4.5rem_4.5rem_5rem] lg:gap-x-2 xl:grid-cols-[minmax(0,1fr)_5.5rem_5.5rem_6rem] xl:gap-x-3";

function dayHasRecordedRow(day: DaySummary): boolean {
  return (
    day.incomeCount > 0 ||
    day.expenseCount > 0 ||
    day.cashAdded > 0 ||
    day.cashDeposited > 0 ||
    day.openingSource === "manual" ||
    day.actualCashCount !== null
  );
}

function dayIsException(day: DaySummary): boolean {
  return (
    (day.countVariance !== null && day.countVariance !== 0) ||
    day.hasCashShortfall ||
    day.cashAdded > 0 ||
    day.dayNet < 0
  );
}

function scopedIncome(day: DaySummary, scope: ChannelScope): number {
  if (scope === "cash") return day.cashIncome;
  if (scope === "upi") return day.upiIncome;
  return day.totalIncome;
}

function scopedExpenses(day: DaySummary, scope: ChannelScope): number {
  if (scope === "cash") return day.cashExpenses;
  if (scope === "upi") return day.upiExpenses;
  return day.totalExpenses;
}

function scopedNet(day: DaySummary, scope: ChannelScope): number {
  if (scope === "cash") return day.cashDayNet;
  if (scope === "upi") return day.upiNet;
  return day.dayNet;
}

function scopedEntryCount(day: DaySummary, scope: ChannelScope): number {
  if (scope === "cash") return day.cashIncomeCount + day.cashExpenseCount;
  if (scope === "upi") return day.upiIncomeCount + day.upiExpenseCount;
  return day.incomeCount + day.expenseCount;
}

function channelLabel(row: GroupedTotal, scope: ChannelScope): string {
  if (scope === "cash") return "Cash";
  if (scope === "upi") return "UPI";
  if (row.cashTotal > 0 && row.upiTotal > 0) return "Cash + UPI";
  if (row.upiTotal > 0) return "UPI";
  return "Cash";
}

function scopedBreakdown(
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
      sharePercent:
        total > 0 ? Math.round((row.total / total) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
}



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
  const [chartMode, setChartMode] = React.useState<ChartMode>("flow");
  const [showFullMonthChart, setShowFullMonthChart] = React.useState(false);
  const [hoveredDate, setHoveredDate] = React.useState<string | null>(null);
  const [selectedChartDate, setSelectedChartDate] = React.useState<string | null>(
    null
  );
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

  const canFocusChartWindow =
    statement.mode === "monthly" &&
    statement.status === "mtd" &&
    statement.days.length > 14 &&
    parseInt(statement.asOfDate.slice(8, 10), 10) <= 14;

  const chartDays = React.useMemo(() => {
    if (!canFocusChartWindow || showFullMonthChart) {
      return statement.days;
    }
    const asOfDayNum = parseInt(statement.asOfDate.slice(8, 10), 10);
    const windowSize = Math.min(statement.days.length, Math.max(asOfDayNum, 10));
    return statement.days.slice(0, windowSize);
  }, [canFocusChartWindow, showFullMonthChart, statement.days, statement.asOfDate]);

  const periodLabel = React.useMemo(() => {
    if (statement.mode === "monthly" && statement.yearMonth) {
      return formatMonthYear(statement.yearMonth);
    }
    return `${formatDisplayDate(statement.startDate)} – ${formatDisplayDate(statement.endDate)}`;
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
        ? "1-Day Statement · Custom Range"
        : `${rangeDays}-Day Handoff Statement · Custom Range`;
    }
    if (statement.status === "mtd") {
      return `Monthly Statement · As of ${formatShortDate(statement.asOfDate)}`;
    }
    if (statement.status === "upcoming") return "Monthly Statement · Upcoming";
    return "Monthly Statement · Closed Month";
  }, [statement.status, statement.asOfDate, statement.days.length]);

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

  const scoped = React.useMemo(() => {
    if (scope === "cash") {
      return {
        inflow: statement.cashIncome,
        outflow: statement.cashExpenses,
        net: statement.cashNet,
        activeDays: statement.days.filter(
          (d) => d.cashIncomeCount + d.cashExpenseCount > 0
        ).length,
      };
    }
    if (scope === "upi") {
      return {
        inflow: statement.upiIncome,
        outflow: statement.upiExpenses,
        net: statement.upiNet,
        activeDays: statement.days.filter(
          (d) => d.upiIncomeCount + d.upiExpenseCount > 0
        ).length,
      };
    }
    return {
      inflow: statement.totalIncome,
      outflow: statement.totalExpenses,
      net: statement.netProfit,
      activeDays: statement.activeDaysCount,
    };
  }, [scope, statement]);

  const scopedMarginPercent =
    scoped.inflow > 0 ? (scoped.net / scoped.inflow) * 100 : null;
  const avgPerDay =
    scoped.activeDays > 0 ? scoped.inflow / scoped.activeDays : 0;
  const outflowSharePercent =
    scoped.inflow > 0 ? (scoped.outflow / scoped.inflow) * 100 : null;

  const mom = statement.momComparison;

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

  /* --------------------------------- Chart --------------------------------- */
  const maxChartValue = React.useMemo(() => {
    let max = 0;
    for (const day of chartDays) {
      if (chartMode === "trend") {
        max = Math.max(max, Math.abs(scopedNet(day, scope)));
      } else {
        max = Math.max(
          max,
          scopedIncome(day, scope),
          scopedExpenses(day, scope)
        );
      }
    }
    if (max <= 0) return 1000;
    if (max >= 1000) {
      return Math.ceil((max * 1.12) / 1000) * 1000;
    }
    return Math.max(100, Math.ceil((max * 1.12) / 100) * 100);
  }, [chartDays, chartMode, scope]);

  const avgDailyInflow = React.useMemo(() => {
    let sum = 0;
    let activeCount = 0;
    for (const day of chartDays) {
      const inc = scopedIncome(day, scope);
      const exp = scopedExpenses(day, scope);
      sum += inc;
      if (inc > 0 || exp > 0) activeCount += 1;
    }
    return activeCount > 0 ? sum / activeCount : 0;
  }, [chartDays, scope]);

  const avgLinePercent =
    maxChartValue > 0 ? Math.min(100, (avgDailyInflow / maxChartValue) * 100) : 0;

  const chartAxisTicks = React.useMemo(() => {
    const total = chartDays.length;
    if (total === 0) return [];
    const build = (indices: number[]) =>
      Array.from(new Set(indices.filter((i) => i >= 0 && i < total))).map(
        (index) => ({
          index,
          label:
            statement.mode === "monthly"
              ? String(parseInt(chartDays[index].date.slice(8, 10), 10))
              : formatShortDate(chartDays[index].date),
          hasVariance: Boolean(
            chartDays[index].countVariance !== null &&
              chartDays[index].countVariance !== 0
          ),
        })
      );

    if (statement.mode === "monthly") {
      if (total <= 14) {
        return build(chartDays.map((_, index) => index));
      }
      return build([0, 7, 14, 21, total - 1]);
    }
    if (total === 1) return build([0]);
    const mid = Math.floor((total - 1) / 2);
    return build([0, mid, total - 1]);
  }, [chartDays, statement.mode]);

  const chartTickByIndex = React.useMemo(
    () => new Map(chartAxisTicks.map((tick) => [tick.index, tick])),
    [chartAxisTicks]
  );

  const activeChartDate = selectedChartDate ?? hoveredDate;
  const activeChartIndex = React.useMemo(
    () =>
      activeChartDate
        ? chartDays.findIndex((d) => d.date === activeChartDate)
        : -1,
    [activeChartDate, chartDays]
  );
  const activeChartDay =
    activeChartIndex >= 0 ? chartDays[activeChartIndex] : null;
  const activeChartPct =
    activeChartIndex >= 0 && chartDays.length > 0
      ? ((activeChartIndex + 0.5) / chartDays.length) * 100
      : 50;
  const activeChartAlign: "left" | "center" | "right" =
    activeChartPct < 20 ? "left" : activeChartPct > 80 ? "right" : "center";

  const avgLineBottomPercent = Math.min(96, avgLinePercent);

  const handleBarClick = (date: string) => {
    setSelectedChartDate((prev) => (prev === date ? null : date));
  };

  /* ------------------------------ Breakdowns ------------------------------- */
  const incomeRows = React.useMemo(
    () => scopedBreakdown(statement.incomeByParty, scope, scoped.inflow),
    [statement.incomeByParty, scope, scoped.inflow]
  );

  const expenseRows = React.useMemo(
    () => scopedBreakdown(statement.expensesByLabel, scope, scoped.outflow),
    [statement.expensesByLabel, scope, scoped.outflow]
  );

  const visibleIncomeRows = breakdownExpanded
    ? incomeRows
    : incomeRows.slice(0, BREAKDOWN_LIMIT);
  const visibleExpenseRows = breakdownExpanded
    ? expenseRows
    : expenseRows.slice(0, BREAKDOWN_LIMIT);

  const topThreeShare = (rows: GroupedTotal[]) =>
    rows.slice(0, 3).reduce((sum, row) => sum + row.sharePercent, 0);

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
  // non-exception rows only (`hideOnScreen` at the render sites) — a short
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

  /** Rows the on-screen "Exceptions" chip removes — still printed. */
  const hideOnScreen = (day: DaySummary) =>
    tableFilter === "exceptions" && !dayIsException(day);
  /** Exception days left after the period-scoped row set is applied. */
  const visibleExceptionCount = sortedRows.filter(dayIsException).length;
  /** The chip is on but nothing matches it: say so on screen, print the rows. */
  const screenRowsEmpty =
    tableFilter === "exceptions" && visibleExceptionCount === 0;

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

  /* -------------------------------- Helpers -------------------------------- */
  const summaryLineParts: string[] = [];
  if (scopedMarginPercent !== null) {
    const formattedMargin =
      scopedMarginPercent < 0
        ? `−${Math.abs(scopedMarginPercent).toFixed(1)}%`
        : `${scopedMarginPercent.toFixed(1)}%`;
    summaryLineParts.push(`${formattedMargin} margin`);
  }
  summaryLineParts.push(
    `${scoped.activeDays} ${scoped.activeDays === 1 ? "active day" : "active days"}`
  );
  if (scoped.activeDays > 0) {
    summaryLineParts.push(`Avg ${formatINR(avgPerDay)}/day`);
  }

  const scopeLabel = scope === "cash" ? "Cash" : scope === "upi" ? "Online / UPI" : "All Business";

  const scopeIncomeLabel =
    scope === "cash" ? "Cash Inflow" : scope === "upi" ? "UPI Inflow" : "Total Inflow";
  const scopeExpenseLabel =
    scope === "cash"
      ? "Cash Outflow"
      : scope === "upi"
        ? "UPI Outflow"
        : "Total Outflow";
  const scopeNetLabel =
    scope === "cash" ? "Cash Net" : scope === "upi" ? "UPI Net" : "Net Profit";

  const showFloatColumn = statement.totalCashAdded > 0;
  const showDepositedColumn = statement.totalCashDeposited > 0;

  const renderMoMDelta = (
    deltaAmount: number,
    deltaPercent: number | null,
    invert = false
  ) => {
    if (!mom) return null;
    const favorable = invert ? deltaAmount <= 0 : deltaAmount >= 0;
    return (
      <span
        className={cn(
          "num-tabular text-[11px] font-medium",
          favorable ? "text-income" : "text-muted-foreground"
        )}
      >
        {deltaPercent !== null
          ? `${deltaPercent >= 0 ? "+" : ""}${deltaPercent.toFixed(1)}% vs ${mom.comparisonRangeLabel}`
          : `${formatINR(deltaAmount, { signed: true })} vs ${mom.comparisonRangeLabel}`}
      </span>
    );
  };

  return (
    <div className="flex flex-col gap-5 bg-background px-4 pt-4 pb-6 sm:px-6 sm:pt-5 print:bg-white print:px-0 print:py-0">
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
        <div className="hidden flex-wrap items-baseline gap-2.5 sm:flex">
          <h1 className="text-[20px] leading-tight font-semibold tracking-[-0.02em] text-foreground sm:text-[22px]">
            {periodLabel}
          </h1>
          <span className="hidden text-[11px] font-medium tracking-[0.04em] text-muted-foreground uppercase sm:inline">
            {subtitle}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Channel scope — only meaningful for the statement itself */}
          {statementTab === "statement" && (
            <div
              role="group"
              aria-label="Channel scope"
              className="no-print inline-flex shrink-0 items-center rounded-md border border-border bg-muted p-0.5 dark:bg-background text-[11px]"
            >
              {SCOPE_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setScope(option.value)}
                  aria-pressed={scope === option.value}
                  className={cn(
                    "rounded-md px-2 py-1 font-medium transition-colors",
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
            className="no-print inline-flex shrink-0 items-center rounded-md border border-border bg-muted p-0.5 dark:bg-background text-[11px]"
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
                  "rounded-md px-2 py-1 font-medium transition-colors",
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
      {/* Quiet prompt when the selected month has no entries yet */}
      {showEmptyMonthBanner && fallbackMonth && (
        <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3 text-xs shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <span className="text-body-ink">
            <strong className="font-semibold text-foreground">{periodLabel}</strong> has no
            entries yet.
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onSelectMonth(fallbackMonth.yearMonth)}
            className="h-7 border-border bg-background text-xs font-medium text-foreground hover:bg-muted"
          >
            <span>View {fallbackMonth.fullLabel} statement</span>
            <ArrowRight data-icon="inline-end" />
          </Button>
        </div>
      )}

      {/* Pillar 1 — Zoho Books summary cards */}
      <section aria-label="Statement highlights" className="print-exact print-avoid-break">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 print:grid-cols-4">
          {/* Net */}
          <div className="metric-card relative col-span-2 overflow-hidden px-4 py-3.5 lg:col-span-1 print:col-span-1">
            <span
              className={cn(
                "absolute inset-x-0 top-0 h-[2px]",
                scoped.net > 0
                  ? "bg-[#059669]"
                  : scoped.net < 0
                    ? "bg-[#DC2626]"
                    : "bg-muted-foreground/40"
              )}
              aria-hidden="true"
            />
            <span className="metric-label">
              {scopeNetLabel}
            </span>
            <div className="mt-1.5 flex flex-wrap items-baseline gap-2">
              <CurrencyAmount
                value={scoped.net}
                signed
                variant="hero"
                className={cn(
                  "text-[26px] leading-none font-semibold tracking-[-0.025em] sm:text-[30px] print:text-xl",
                  scoped.net > 0
                    ? "text-income"
                    : scoped.net < 0
                      ? "text-expense"
                      : "text-foreground"
                )}
              />
              {mom && scope === "all" && (
                <span
                  className={cn(
                    "num-tabular inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium",
                    mom.netDeltaAmount >= 0
                      ? "bg-income-soft text-income"
                      : "bg-expense-soft text-expense"
                  )}
                >
                  {mom.netDeltaPercent !== null ? (
                    <>
                      {mom.netDeltaPercent >= 0 ? (
                        <ArrowUp className="size-3" strokeWidth={1.8} />
                      ) : (
                        <ArrowDown className="size-3" strokeWidth={1.8} />
                      )}
                      <span>{Math.abs(mom.netDeltaPercent).toFixed(1)}%</span>
                    </>
                  ) : (
                    <span>
                      {formatINR(mom.netDeltaAmount, { signed: true })}
                    </span>
                  )}
                </span>
              )}
            </div>
            <span className="num-tabular mt-1.5 block text-[11px] text-muted-foreground">
              {summaryLineParts.join(" · ")}
            </span>
            {scope === "all" &&
              (statement.udhariBilledThisMonth > 0 ||
                statement.linkedUdhariCollectedThisMonth > 0) && (
                <div className="mt-1.5 border-t border-border/60 pt-1.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                    <span className="text-[11px] font-medium text-muted-foreground">
                      Earned profit (incl. Udhari)
                    </span>
                    <CurrencyAmount
                      value={statement.earnedProfit}
                      signed
                      className={cn(
                        "text-[12px] leading-none font-semibold",
                        statement.earnedProfit > 0
                          ? "text-income"
                          : statement.earnedProfit < 0
                            ? "text-expense"
                            : "text-foreground"
                      )}
                    />
                  </div>
                  <span className="num-tabular mt-0.5 block text-[11px] text-muted-foreground">
                    + billed {formatINR(statement.udhariBilledThisMonth)} − udhari paid{" "}
                    {formatINR(statement.linkedUdhariCollectedThisMonth)}
                  </span>
                  {mom && (
                    <span className="mt-0.5 block">
                      {renderMoMDelta(
                        mom.earnedDeltaAmount,
                        mom.earnedDeltaPercent
                      )}
                    </span>
                  )}
                </div>
              )}
          </div>

          {/* Inflow */}
          <div className="metric-card relative overflow-hidden px-4 py-3.5">
            <span
              className="absolute inset-x-0 top-0 h-[2px] bg-[#059669]"
              aria-hidden="true"
            />
            <span className="metric-label">
              {scopeIncomeLabel}
            </span>
            <div className="mt-1.5">
              <CurrencyAmount
                value={scoped.inflow}
                className="text-[20px] leading-none font-semibold tracking-[-0.015em] text-income sm:text-[22px] print:text-[16px]"
              />
            </div>
            <div className="mt-1.5 flex flex-col gap-0.5">
              {mom && scope === "all" && (
                <span>{renderMoMDelta(mom.incomeDeltaAmount, mom.incomeDeltaPercent)}</span>
              )}
              <span className="num-tabular text-[11px] text-muted-foreground">
                {scope === "all"
                  ? `Cash ${formatINR(statement.cashIncome)} · UPI ${formatINR(statement.upiIncome)}`
                  : `${scoped.activeDays} ${scoped.activeDays === 1 ? "day" : "days"} of inflow`}
              </span>
            </div>
          </div>

          {/* Outflow */}
          <div className="metric-card relative overflow-hidden px-4 py-3.5">
            <span
              className="absolute inset-x-0 top-0 h-[2px] bg-[#DC2626]"
              aria-hidden="true"
            />
            <span className="metric-label">
              {scopeExpenseLabel}
            </span>
            <div className="mt-1.5">
              <CurrencyAmount
                value={scoped.outflow}
                className="text-[20px] leading-none font-semibold tracking-[-0.015em] text-expense sm:text-[22px] print:text-[16px]"
              />
            </div>
            <div className="mt-1.5 flex flex-col gap-0.5">
              {mom && scope === "all" && (
                <span>
                  {renderMoMDelta(
                    mom.expenseDeltaAmount,
                    mom.expenseDeltaPercent,
                    true
                  )}
                </span>
              )}
              <span className="num-tabular text-[11px] text-muted-foreground">
                {scope === "all"
                  ? `Cash ${formatINR(statement.cashExpenses)} · UPI ${formatINR(statement.upiExpenses)}`
                  : outflowSharePercent !== null
                    ? `${outflowSharePercent.toFixed(1)}% of inflow`
                    : "No inflow"}
              </span>
            </div>
          </div>

          {/* Closing cash / UPI net */}
          <div className="metric-card relative col-span-2 overflow-hidden px-4 py-3.5 lg:col-span-1 print:col-span-1">
            <span
              className="absolute inset-x-0 top-0 h-[2px] bg-primary"
              aria-hidden="true"
            />
            <span className="metric-label">
              {scope === "upi" ? "Bank / UPI Net" : "Closing Cash"}
            </span>
            <div className="mt-1.5">
              <CurrencyAmount
                value={scope === "upi" ? statement.upiNet : statement.closingCash}
                signed={scope === "upi"}
                className={cn(
                  "text-[22px] leading-none font-semibold tracking-[-0.015em] print:text-[18px]",
                  scope === "upi"
                    ? statement.upiNet > 0
                      ? "text-income"
                      : statement.upiNet < 0
                        ? "text-expense"
                        : "text-muted-foreground"
                    : statement.hasCashShortfall
                      ? "text-expense"
                      : "text-foreground"
                )}
              />
            </div>
            <span
              className={cn(
                "num-tabular mt-1.5 block text-[11px] text-muted-foreground",
                scope === "cash" && "print:hidden"
              )}
            >
              {scope === "upi"
                ? `Cash in hand ${formatINR(statement.closingCash)}`
                : `Bank / UPI net ${formatINR(statement.upiNet)}`}
            </span>
          </div>
        </div>
      </section>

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

      {/* Pillar 2 — Treasury anatomy */}
      <section
        aria-label="Treasury anatomy"
        className="grid grid-cols-1 gap-5 lg:grid-cols-2 print-avoid-break"
      >
        {/* Left — Cash Reconciliation */}
        <div className="flex flex-col overflow-hidden rounded-lg border border-border bg-card shadow-[0_1px_2px_rgba(15,23,42,0.04)] print-exact print-reset">
          <div className="flex min-h-10 items-center justify-between gap-2 border-b border-border bg-surface-warm px-5 py-2.5 lg:h-10">
            <h2 className="metric-label">
              Cash Reconciliation
            </h2>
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

          <div className="flex items-center justify-between gap-3 border-b border-border bg-surface-warm px-5 py-2.5 text-[13px]">
            <span className="text-body-ink">
              Opening cash ({formatShortDate(statement.startDate)})
            </span>
            <CurrencyAmount
              value={statement.openingCash}
              className="font-medium text-foreground"
            />
          </div>

          <div className="flex flex-1 flex-col gap-2 px-5 py-3.5 text-[13px]">
            <div className="flex items-center justify-between gap-3">
              <span className="text-body-ink">Cash income</span>
              <CurrencyAmount
                value={statement.cashIncome}
                signed
                className={cn(
                  "font-medium",
                  statement.cashIncome > 0 ? "text-income" : "text-muted-foreground"
                )}
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="text-body-ink">Cash expenses</span>
              <CurrencyAmount
                value={statement.cashExpenses}
                forceMinus={statement.cashExpenses > 0}
                className="font-medium text-body-ink"
              />
            </div>

            {statement.totalCashAdded > 0 && (
              <div className="flex items-center justify-between gap-3">
                <span className="text-body-ink">
                  Cash added
                  {statement.pocketFloatAdded > 0 && statement.bankWithdrawalAdded > 0
                    ? " (Pocket + Bank/ATM)"
                    : statement.bankWithdrawalAdded > 0
                      ? " (Bank/ATM)"
                      : statement.pocketFloatAdded > 0
                        ? " (Pocket Float)"
                        : ""}
                </span>
                <CurrencyAmount
                  value={statement.totalCashAdded}
                  signed
                  className="font-medium text-foreground"
                />
              </div>
            )}

            {statement.depositedToBank > 0 && (
              <div className="flex items-center justify-between gap-3">
                <span className="text-body-ink">Deposited to Bank / Safe</span>
                <CurrencyAmount
                  value={statement.depositedToBank}
                  forceMinus
                  className="font-medium text-body-ink"
                />
              </div>
            )}

            {statement.ownerDrawTotal > 0 && (
              <div className="flex items-center justify-between gap-3">
                <span className="text-body-ink">Owner Draw</span>
                <CurrencyAmount
                  value={statement.ownerDrawTotal}
                  forceMinus
                  className="font-medium text-body-ink"
                />
              </div>
            )}

            {statement.reimbursedToPocket > 0 && (
              <div className="flex items-center justify-between gap-3">
                <span className="text-body-ink">Reimbursed to Pocket</span>
                <CurrencyAmount
                  value={statement.reimbursedToPocket}
                  forceMinus
                  className="font-medium text-body-ink"
                />
              </div>
            )}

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
                    statement.totalCountVariance > 0 ? "text-income" : "text-expense"
                  )}
                />
              </div>
            )}

            {statement.monthResetAdjustment !== 0 && (
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">Month-end cash reset</span>
                <CurrencyAmount
                  value={statement.monthResetAdjustment}
                  signed
                  className="font-medium text-muted-foreground"
                />
              </div>
            )}

            {statement.manualOpeningAdjustment !== 0 && (
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">Manual opening adj.</span>
                <CurrencyAmount
                  value={statement.manualOpeningAdjustment}
                  signed
                  className="font-medium text-muted-foreground"
                />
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
        </div>

        {/* Right — three stacked modules */}
        <div className="flex flex-col overflow-hidden rounded-lg border border-border bg-card shadow-[0_1px_2px_rgba(15,23,42,0.04)] print-exact print-reset">
          {/* 1. Revenue allocation */}
          <div className="border-b border-border">
            <div className="flex min-h-10 flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-warm px-5 py-2.5 lg:h-10">
              <h2 className="metric-label">
                Revenue Allocation
              </h2>
              <span className="num-tabular text-[11px] text-muted-foreground">
                100% = {formatINR(scoped.inflow)}
              </span>
            </div>

            <div className="flex flex-col gap-2 px-5 py-3.5">
              {scoped.inflow > 0 ? (
                scoped.net >= 0 ? (
                  <div className="flex h-2.5 w-full gap-[2px] overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-l-full bg-[#DC2626] transition-all"
                      style={{
                        width: `${Math.min(100, (scoped.outflow / scoped.inflow) * 100)}%`,
                      }}
                    />
                    <div
                      className="h-full rounded-r-full bg-[#059669] transition-all"
                      style={{
                        width: `${Math.max(0, 100 - Math.min(100, (scoped.outflow / scoped.inflow) * 100))}%`,
                      }}
                    />
                  </div>
                ) : (
                  <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[#DC2626]" />
                )
              ) : (
                <div className="h-2.5 w-full rounded-full bg-muted" />
              )}

              <div className="num-tabular flex items-center justify-between text-[11px] text-muted-foreground">
                <span
                  className={cn(
                    scoped.outflow > scoped.inflow && "font-medium text-expense"
                  )}
                >
                  Expenses{" "}
                  {outflowSharePercent !== null
                    ? `${outflowSharePercent.toFixed(1)}%`
                    : "0.0%"}
                </span>
                <span
                  className={cn(
                    scoped.net >= 0 ? "text-income" : "font-medium text-expense"
                  )}
                >
                  {scoped.net < 0 ? "Overrun" : "Margin"}{" "}
                  {scopedMarginPercent !== null
                    ? `${scopedMarginPercent < 0 ? "−" : ""}${Math.abs(scopedMarginPercent).toFixed(1)}%`
                    : "—"}
                </span>
              </div>

              {scoped.inflow > 0 && scoped.net < 0 && (
                <span className="num-tabular text-[11px] font-medium text-expense">
                  Expenses exceed inflow by{" "}
                  {formatINR(scoped.outflow - scoped.inflow)}
                </span>
              )}
            </div>
          </div>

          {/* 2. Settlement rails */}
          <div className="border-b border-border">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border bg-surface-warm px-5 py-2.5">
              <h2 className="metric-label">
                Settlement Rails
              </h2>
              <span className="text-[11px] text-muted-foreground">
                Tap a rail to scope
              </span>
            </div>

            <div className="px-3 py-3 sm:px-5">
              <div className="flex flex-col gap-1 text-[11px]">
                <div
                  className={cn(
                    railGridClass,
                    "border border-transparent px-1.5 py-1.5 text-muted-foreground"
                  )}
                >
                  <span className="pl-3">Channel</span>
                  <span className="text-right">Inflow</span>
                  <span className="hidden justify-end sm:flex">Outflow</span>
                  <span className="text-right">Net</span>
                </div>

                {(
                  [
                    {
                      value: "cash" as ChannelScope,
                      label: "Physical Cash",
                      inflow: statement.cashIncome,
                      outflow: statement.cashExpenses,
                      net: statement.cashNet,
                    },
                    {
                      value: "upi" as ChannelScope,
                      label: "Online / UPI",
                      inflow: statement.upiIncome,
                      outflow: statement.upiExpenses,
                      net: statement.upiNet,
                    },
                  ] satisfies Array<{
                    value: ChannelScope;
                    label: string;
                    inflow: number;
                    outflow: number;
                    net: number;
                  }>
                ).map((rail) => {
                  const isActive = scope === rail.value;
                  return (
                    <button
                      key={rail.value}
                      type="button"
                      onClick={() => setScope(isActive ? "all" : rail.value)}
                      aria-pressed={isActive}
                      className={cn(
                        railGridClass,
                        "w-full rounded-md border px-1.5 py-1.5 text-left transition-colors",
                        isActive
                          ? "border-primary-soft-border bg-primary-soft text-foreground"
                          : "border-transparent hover:bg-surface-warm"
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-1.5 text-[13px] font-medium text-body-ink">
                        <span
                          className={cn(
                            "size-1.5 rounded-full",
                            rail.value === "cash" ? "bg-muted-foreground" : "bg-[#059669]"
                          )}
                          aria-hidden="true"
                        />
                        <span className="truncate">{rail.label}</span>
                      </span>
                      <CurrencyAmount
                        value={rail.inflow}
                        className={cn(
                          "justify-end text-[13px]",
                          rail.inflow > 0 ? "text-income" : "text-muted-foreground"
                        )}
                      />
                      <CurrencyAmount
                        value={rail.outflow}
                        className="hidden justify-end text-[13px] text-body-ink sm:flex"
                      />
                      <CurrencyAmount
                        value={rail.net}
                        signed
                        className={cn(
                          "justify-end text-[13px] font-semibold",
                          rail.net > 0
                            ? "text-income"
                            : rail.net < 0
                              ? "text-expense"
                              : "text-muted-foreground"
                        )}
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 3. Udhari credit pulse — Settlement rails above already draw the rule */}
          <div className="flex flex-1 flex-col justify-center gap-1 bg-surface-warm px-5 py-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-xs text-body-ink">
                Udhari ({udhariPeriodLabel})
              </span>
              {statement.totalOutstandingUdhari > 0 && (
                <button
                  type="button"
                  onClick={onOpenUdhari}
                  className="no-print num-tabular inline-flex items-center gap-1 text-[13px] font-semibold text-udhari hover:underline"
                >
                  <span>Pending {formatINR(statement.totalOutstandingUdhari)}</span>
                  <ArrowRight className="size-3" strokeWidth={1.6} />
                </button>
              )}
            </div>
            <span className="num-tabular text-[11px] text-muted-foreground">
              Billed {formatINR(statement.udhariBilledThisMonth)} · Paid{" "}
              {formatINR(statement.udhariCollectedThisMonth)}
              {statement.udhariOrderCount > 0
                ? ` · ${statement.udhariOrderCount} ${statement.udhariOrderCount === 1 ? "order" : "orders"}`
                : ""}
            </span>
          </div>
        </div>
      </section>

      {/* Pillar 3 — Actionable daily cashflow chart */}
      <section
        aria-label="Daily cashflow chart"
        className="print-exact overflow-hidden rounded-lg border border-border bg-card shadow-[0_1px_2px_rgba(15,23,42,0.04)] print-reset print-avoid-break"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-surface-warm px-4 py-2.5 sm:px-5">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <h2 className="metric-label">
              Daily Cashflow
            </h2>
            <span className="text-xs text-muted-foreground">{scopeLabel}</span>
            <div className="flex items-center gap-3 text-xs text-muted-foreground">
              {chartMode === "flow" ? (
                <>
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="size-2 rounded-[2px] bg-[#059669]"
                      aria-hidden="true"
                    />
                    <span>Inflow</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="size-2 rounded-[2px] bg-[#DC2626]"
                      aria-hidden="true"
                    />
                    <span>Outflow</span>
                  </span>
                </>
              ) : (
                <>
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="size-2 rounded-[2px] bg-[#059669]"
                      aria-hidden="true"
                    />
                    <span>Surplus</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="size-2 rounded-[2px] bg-[#F43F5E]"
                      aria-hidden="true"
                    />
                    <span>Deficit</span>
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="no-print flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Chart mode"
              className="inline-flex items-center rounded-md border border-border bg-muted p-0.5 dark:bg-background text-[11px]"
            >
              <button
                type="button"
                onClick={() => setChartMode("flow")}
                aria-pressed={chartMode === "flow"}
                className={cn(
                  "rounded-md px-2 py-1 font-medium transition-colors",
                  chartMode === "flow"
                    ? "bg-card text-foreground shadow-[0_1px_2px_rgba(15,23,42,0.08)] dark:ring-1 dark:ring-border"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                Daily Flow
              </button>
              <button
                type="button"
                onClick={() => setChartMode("trend")}
                aria-pressed={chartMode === "trend"}
                className={cn(
                  "rounded-md px-2 py-1 font-medium transition-colors",
                  chartMode === "trend"
                    ? "bg-card text-foreground shadow-[0_1px_2px_rgba(15,23,42,0.08)] dark:ring-1 dark:ring-border"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                Net Trend
              </button>
            </div>

            {canFocusChartWindow && (
              <div
                role="group"
                aria-label="Chart date range"
                className="inline-flex items-center rounded-md border border-border bg-muted p-0.5 dark:bg-background text-[11px]"
              >
                <button
                  type="button"
                  onClick={() => setShowFullMonthChart(false)}
                  aria-pressed={!showFullMonthChart}
                  className={cn(
                    "num-tabular rounded-md px-2 py-1 font-medium transition-colors",
                    !showFullMonthChart
                      ? "bg-card text-foreground shadow-[0_1px_2px_rgba(15,23,42,0.08)] dark:ring-1 dark:ring-border"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  Days 1–
                  {Math.min(
                    statement.days.length,
                    Math.max(parseInt(statement.asOfDate.slice(8, 10), 10), 10)
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setShowFullMonthChart(true)}
                  aria-pressed={showFullMonthChart}
                  className={cn(
                    "num-tabular rounded-md px-2 py-1 font-medium transition-colors",
                    showFullMonthChart
                      ? "bg-card text-foreground shadow-[0_1px_2px_rgba(15,23,42,0.08)] dark:ring-1 dark:ring-border"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  All {statement.days.length}d
                </button>
              </div>
            )}
          </div>
        </div>

        {statement.activeDaysCount === 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-6 text-xs text-muted-foreground">
            <span>No transactions recorded in {periodLabel}.</span>
            {fallbackMonth && !showEmptyMonthBanner && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onSelectMonth(fallbackMonth.yearMonth)}
                className="no-print h-7 border-border bg-background text-xs font-medium text-foreground"
              >
                <span>View {fallbackMonth.fullLabel}</span>
                <ArrowRight data-icon="inline-end" />
              </Button>
            )}
          </div>
        ) : (
          <div className="px-5 pt-4 pb-3.5">
            <div className="grid grid-cols-[auto_1fr] gap-2.5 sm:gap-3">
              {/* Y axis gutter */}
              <div className="num-tabular relative h-36 min-w-10 text-right text-[10px] leading-none font-medium text-muted-foreground">
                {chartMode === "flow" ? (
                  <>
                    <span className="block">{formatINR(maxChartValue)}</span>
                    <span className="absolute top-1/2 right-0 -translate-y-1/2">
                      {formatINR(Math.round(maxChartValue / 2))}
                    </span>
                    <span className="absolute right-0 bottom-0">₹0</span>
                  </>
                ) : (
                  <>
                    <span className="block">
                      +{formatINR(maxChartValue)}
                    </span>
                    <span className="absolute top-1/2 right-0 -translate-y-1/2">
                      ₹0
                    </span>
                    <span className="absolute right-0 bottom-0">
                      −{formatINR(maxChartValue)}
                    </span>
                  </>
                )}
              </div>

              <div className="relative">
                <div className="relative">
                  {/* Gridlines */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 flex flex-col justify-between pb-px"
                  >
                    <div className="border-t border-dashed border-border/75" />
                    <div className="border-t border-dashed border-border/60" />
                    <div className="h-px" />
                  </div>

                  {/* Baseline for Net Trend */}
                  {chartMode === "trend" && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-primary/30"
                    />
                  )}

                  {/* Avg benchmark line */}
                  {chartMode === "flow" && avgDailyInflow > 0 && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 z-10"
                      style={{ bottom: `${avgLineBottomPercent}%` }}
                    >
                      <div className="border-t border-dashed border-udhari/45" />
                      <span className="num-tabular absolute -top-2 left-0 inline-flex rounded-full border border-udhari/30 bg-card px-1.5 py-[1px] text-[10px] font-medium text-udhari">
                        Avg {formatINR(avgDailyInflow)}/day
                      </span>
                    </div>
                  )}

                  <div
                    className={cn(
                      "relative flex h-36 gap-1 border-b border-border pb-px sm:gap-1.5",
                      chartMode === "flow" ? "items-end" : "items-stretch"
                    )}
                    role="group"
                    aria-label="Daily cashflow bars"
                  >
                    {chartDays.map((day) => {
                      const income = scopedIncome(day, scope);
                      const expense = scopedExpenses(day, scope);
                      const net = scopedNet(day, scope);
                      const isActive = activeChartDate === day.date;
                      const isFuture = Boolean(todayISO) && day.date > todayISO;
                      const hasActivity =
                        chartMode === "flow"
                          ? income > 0 || expense > 0
                          : net !== 0;

                      const incomePct =
                        income > 0
                          ? Math.max(4, (income / maxChartValue) * 100)
                          : 0;
                      const expensePct =
                        expense > 0
                          ? Math.max(4, (expense / maxChartValue) * 100)
                          : 0;
                      const netPct =
                        net !== 0
                          ? Math.max(3, (Math.abs(net) / maxChartValue) * 100)
                          : 0;

                      return (
                        <button
                          key={day.date}
                          type="button"
                          onClick={() => handleBarClick(day.date)}
                          onMouseEnter={() => setHoveredDate(day.date)}
                          onMouseLeave={() =>
                            setHoveredDate((prev) =>
                              prev === day.date ? null : prev
                            )
                          }
                          onFocus={() => setHoveredDate(day.date)}
                          onBlur={() =>
                            setHoveredDate((prev) =>
                              prev === day.date ? null : prev
                            )
                          }
                          aria-pressed={isActive}
                          aria-label={`${formatDisplayDate(day.date)}: Inflow ${formatINR(income)}, Outflow ${formatINR(expense)}, Net ${formatINR(net, { signed: true })}`}
                          className={cn(
                            "group relative flex h-full min-w-0 flex-1 justify-center rounded-t-[4px] px-0.5 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/50",
                            chartMode === "flow"
                              ? "items-end gap-[3px]"
                              : "items-stretch",
                            isActive
                              ? "bg-primary/[0.06]"
                              : "hover:bg-primary/[0.035]"
                          )}
                        >
                          {chartMode === "flow" ? (
                            hasActivity ? (
                              <>
                                {income > 0 && (
                                  <span
                                    className={cn(
                                      "w-full max-w-[16px] rounded-t-[3px] bg-[#059669] transition-opacity",
                                      !isActive && "opacity-90"
                                    )}
                                    style={{ height: `${incomePct}%` }}
                                  />
                                )}
                                {expense > 0 && (
                                  <span
                                    className={cn(
                                      "w-full max-w-[16px] rounded-t-[3px] bg-[#DC2626] transition-opacity",
                                      !isActive && "opacity-90"
                                    )}
                                    style={{ height: `${expensePct}%` }}
                                  />
                                )}
                              </>
                            ) : (
                              <span
                                className={cn(
                                  "mb-px h-[2px] w-full max-w-[14px] rounded-full",
                                  isFuture ? "bg-border/50" : "bg-border"
                                )}
                              />
                            )
                          ) : hasActivity ? (
                            <span
                              className={cn(
                                "absolute left-1/2 w-full max-w-[14px] -translate-x-1/2 rounded-[2px] transition-opacity",
                                net >= 0 ? "bg-[#059669]" : "bg-[#F43F5E]",
                                !isActive && "opacity-90"
                              )}
                              style={
                                net >= 0
                                  ? {
                                      bottom: "50%",
                                      height: `${Math.min(50, netPct / 2)}%`,
                                    }
                                  : {
                                      top: "50%",
                                      height: `${Math.min(50, netPct / 2)}%`,
                                    }
                              }
                            />
                          ) : (
                            <span
                              className={cn(
                                "absolute top-1/2 left-1/2 h-[2px] w-full max-w-[14px] -translate-x-1/2 rounded-full",
                                isFuture ? "bg-border/50" : "bg-border"
                              )}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Anchored floating day popover */}
                {activeChartDay && (
                  <div
                    role="dialog"
                    aria-label={`Day summary for ${formatDisplayDate(activeChartDay.date)}`}
                    className={cn(
                      "no-print absolute top-1 z-20 w-56 rounded-lg border border-border bg-card p-2.5 text-xs shadow-[0_4px_16px_rgba(15,23,42,0.10)] dark:shadow-[0_8px_24px_rgba(0,0,0,0.55)]",
                      activeChartAlign === "center" && "-translate-x-1/2"
                    )}
                    style={
                      activeChartAlign === "left"
                        ? { left: 0 }
                        : activeChartAlign === "right"
                          ? { right: 0 }
                          : { left: `${activeChartPct}%` }
                    }
                  >
                    <div className="flex items-baseline justify-between gap-2 border-b border-border pb-1.5">
                      <span className="font-semibold text-foreground">
                        {formatWeekdayShort(activeChartDay.date)}
                      </span>
                      <span
                        className={cn(
                          "num-tabular font-medium",
                          scopedNet(activeChartDay, scope) >= 0
                            ? "text-income"
                            : "text-expense"
                        )}
                      >
                        {formatINR(scopedNet(activeChartDay, scope), { signed: true })}
                      </span>
                    </div>
                    <dl className="num-tabular flex flex-col gap-1 pt-1.5 text-[11px]">
                      <div className="flex items-center justify-between gap-2">
                        <dt className="text-muted-foreground">Cash / UPI In</dt>
                        <dd className="text-body-ink">
                          {formatINR(activeChartDay.cashIncome)} ·{" "}
                          {formatINR(activeChartDay.upiIncome)}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <dt className="text-muted-foreground">Expenses</dt>
                        <dd className="text-body-ink">
                          {formatINR(activeChartDay.totalExpenses)}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <dt className="text-muted-foreground">Net</dt>
                        <dd
                          className={cn(
                            activeChartDay.dayNet >= 0
                              ? "text-income"
                              : "text-expense"
                          )}
                        >
                          {formatINR(activeChartDay.dayNet, { signed: true })}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <dt className="text-muted-foreground">Closing Cash</dt>
                        <dd
                          className={cn(
                            activeChartDay.hasCashShortfall
                              ? "text-expense"
                              : "text-foreground"
                          )}
                        >
                          {formatINR(activeChartDay.effectiveClosingCash)}
                        </dd>
                      </div>
                    </dl>
                    <button
                      type="button"
                      onClick={() => setAuditDate(activeChartDay.date)}
                      className="mt-2 inline-flex w-full items-center justify-center gap-1 rounded-md border border-border bg-surface-warm px-2 py-1 text-[11px] font-medium text-foreground hover:bg-muted"
                    >
                      <span>Inspect day</span>
                      <ArrowRight className="size-3" strokeWidth={1.6} />
                    </button>
                  </div>
                )}

                {/* Centered x-axis ticks — one flex slot per day so each tick sits
                    exactly under its bar (gap-matched to the bar strip) */}
                <div className="mt-2 flex h-4 gap-1 text-[11px] text-muted-foreground sm:gap-1.5">
                  {chartDays.map((day, index) => {
                    const tick = chartTickByIndex.get(index);
                    return (
                      <span
                        key={day.date}
                        className="relative flex min-w-0 flex-1 justify-center"
                      >
                        {tick && (
                          <>
                            <span className="num-tabular whitespace-nowrap">
                              {tick.label}
                            </span>
                            {tick.hasVariance && (
                              <span
                                className="absolute -top-1 left-1/2 size-1 -translate-x-1/2 rounded-full bg-udhari/70"
                                aria-hidden="true"
                              />
                            )}
                          </>
                        )}
                      </span>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Pillar 4 — Symmetric breakdowns */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Income by party */}
        <section className="flex flex-col overflow-hidden rounded-lg border border-border bg-card shadow-[0_1px_2px_rgba(15,23,42,0.04)] print-exact print-reset print-avoid-break">
          <div className="flex items-center justify-between gap-2 border-b border-border bg-surface-warm px-4 py-2.5 sm:px-5">
            <div className="flex min-w-0 items-baseline gap-2">
              <h2 className="metric-label">
                {scope === "upi" ? "UPI Inflow by Party" : "Income by Party"}
              </h2>
              {incomeRows.length >= 3 && (
                <span className="num-tabular shrink-0 rounded-full bg-income-soft px-1.5 py-0.5 text-[10px] font-medium text-income">
                  Top 3 = {topThreeShare(incomeRows).toFixed(0)}%
                </span>
              )}
            </div>
            <CurrencyAmount
              value={scoped.inflow}
              className="shrink-0 text-sm font-semibold text-income"
            />
          </div>

          {incomeRows.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">
              No income entries in this period.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {visibleIncomeRows.map((row) => (
                <li
                  key={row.name}
                  className="flex items-center justify-between gap-3 px-4 py-2.5"
                >
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="truncate text-[13px] font-medium text-body-ink">
                      {row.name}
                    </span>
                    <span className="flex flex-wrap items-center gap-x-1.5 text-[11px] text-muted-foreground">
                      <span>{channelLabel(row, scope)}</span>
                      {mom && scope === "all" && row.deltaPercent != null && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span
                            className={cn(
                              "num-tabular font-medium",
                              row.deltaPercent >= 0
                                ? "text-income"
                                : "text-muted-foreground"
                            )}
                          >
                            {row.deltaPercent >= 0 ? "+" : ""}
                            {row.deltaPercent.toFixed(0)}% vs{" "}
                            {mom.comparisonRangeLabel}
                          </span>
                        </>
                      )}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <div className="h-1.5 w-8 overflow-hidden rounded-full bg-muted sm:w-10">
                      <div
                        className="h-full rounded-full bg-[#059669]"
                        style={{ width: `${Math.min(100, row.sharePercent)}%` }}
                      />
                    </div>
                    <span className="num-tabular w-10 text-right text-[11px] text-muted-foreground">
                      {row.sharePercent.toFixed(1)}%
                    </span>
                    <CurrencyAmount
                      value={row.total}
                      className="w-20 justify-end text-[13px] font-semibold text-income"
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}

          {incomeRows.length > BREAKDOWN_LIMIT && (
            <div className="mt-auto border-t border-border px-4 py-2">
              <button
                type="button"
                onClick={() => setBreakdownExpanded((prev) => !prev)}
                className="text-[11px] font-medium text-body-ink hover:text-foreground"
              >
                {breakdownExpanded
                  ? `Show top ${BREAKDOWN_LIMIT}`
                  : `Show all ${incomeRows.length}`}
              </button>
            </div>
          )}
        </section>

        {/* Expenses by category */}
        <section className="flex flex-col overflow-hidden rounded-lg border border-border bg-card shadow-[0_1px_2px_rgba(15,23,42,0.04)] print-exact print-reset print-avoid-break">
          <div className="flex items-center justify-between gap-2 border-b border-border bg-surface-warm px-4 py-2.5 sm:px-5">
            <div className="flex min-w-0 items-baseline gap-2">
              <h2 className="metric-label">
                Expenses by Category
              </h2>
              {expenseRows.length >= 3 && (
                <span className="num-tabular shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                  Top 3 = {topThreeShare(expenseRows).toFixed(0)}%
                </span>
              )}
            </div>
            <CurrencyAmount
              value={scoped.outflow}
              className="shrink-0 text-sm font-semibold text-foreground"
            />
          </div>

          {expenseRows.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">
              No expense entries in this period.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {visibleExpenseRows.map((row) => (
                <li
                  key={row.name}
                  className="flex items-center justify-between gap-3 px-4 py-2.5"
                >
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="truncate text-[13px] font-medium text-body-ink">
                      {row.name}
                    </span>
                    <span className="flex flex-wrap items-center gap-x-1.5 text-[11px] text-muted-foreground">
                      <span>{channelLabel(row, scope)}</span>
                      {mom && scope === "all" && row.deltaPercent != null && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span
                            className={cn(
                              "num-tabular font-medium",
                              row.deltaAmount !== undefined && row.deltaAmount <= 0
                                ? "text-income"
                                : "text-muted-foreground"
                            )}
                          >
                            {row.deltaPercent >= 0 ? "+" : ""}
                            {row.deltaPercent.toFixed(0)}% vs{" "}
                            {mom.comparisonRangeLabel}
                          </span>
                        </>
                      )}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <div className="h-1.5 w-8 overflow-hidden rounded-full bg-muted sm:w-10">
                      <div
                        className="h-full rounded-full bg-[#DC2626]"
                        style={{ width: `${Math.min(100, row.sharePercent)}%` }}
                      />
                    </div>
                    <span className="num-tabular w-10 text-right text-[11px] text-muted-foreground">
                      {row.sharePercent.toFixed(1)}%
                    </span>
                    <CurrencyAmount
                      value={row.total}
                      className="w-20 justify-end text-[13px] font-semibold text-foreground"
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}

          {expenseRows.length > BREAKDOWN_LIMIT && (
            <div className="mt-auto border-t border-border px-4 py-2">
              <button
                type="button"
                onClick={() => setBreakdownExpanded((prev) => !prev)}
                className="text-[11px] font-medium text-body-ink hover:text-foreground"
              >
                {breakdownExpanded
                  ? `Show top ${BREAKDOWN_LIMIT}`
                  : `Show all ${expenseRows.length}`}
              </button>
            </div>
          )}
        </section>
      </div>

      {/* Pillar 5 — Audit-grade daily statement */}
      <section
        ref={tableSectionRef}
        className="print-exact overflow-hidden rounded-lg border border-border bg-card shadow-[0_1px_2px_rgba(15,23,42,0.04)] print-reset"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-surface-warm px-4 py-2.5 sm:px-5">
          <div className="flex items-baseline gap-2.5">
            <h2 className="metric-label">
              Daily Statement
            </h2>
            <span className="hidden text-xs text-muted-foreground sm:inline">
              Click a row to audit the day
            </span>
          </div>

          <div
            role="group"
            aria-label="Statement day filter"
            className="no-print inline-flex items-center rounded-md border border-border bg-muted p-0.5 text-[11px] dark:bg-background"
          >
            {(
              [
                { key: "recorded" as TableFilter, label: `Recorded (${recordedRows.length})` },
                { key: "all" as TableFilter, label: `All (${statement.days.length})` },
                ...(exceptionRows.length > 0
                  ? [
                      {
                        key: "exceptions" as TableFilter,
                        label: `Exceptions (${exceptionRows.length})`,
                      },
                    ]
                  : []),
              ]
            ).map((option) => (
              <button
                key={option.key}
                type="button"
                onClick={() => setTableFilter(option.key)}
                aria-pressed={tableFilter === option.key}
                className={cn(
                  "num-tabular rounded-md px-2 py-1 font-medium transition-colors",
                  tableFilter === option.key
                    ? "bg-card text-foreground shadow-[0_1px_2px_rgba(15,23,42,0.08)] dark:ring-1 dark:ring-border"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        {sortedRows.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground print:hidden">
            {tableFilter === "exceptions"
              ? "No exception days in this period."
              : `No recorded activity in ${periodLabel}. Switch to "All" to inspect calendar dates.`}
          </p>
        ) : (
          <>
            {screenRowsEmpty && (
              <p className="px-4 py-8 text-center text-sm text-muted-foreground print:hidden">
                No exception days in this period.
              </p>
            )}
            {/* Mobile stacked cards. The containers swap (not stack) display
                classes when the chip matches nothing, so the screen shows only
                the notice while the paper still carries every recorded row. */}
            <div
              className={cn(
                "divide-y divide-border",
                screenRowsEmpty ? "hidden" : "sm:hidden"
              )}
            >
              {sortedRows.map((day) => {
                const isRecorded = dayHasRecordedRow(day);
                const isFuture = Boolean(todayISO) && day.date > todayISO;
                const flowIn = scopedIncome(day, scope);
                const flowOut = scopedExpenses(day, scope);
                const flowNet = scopedNet(day, scope);
                const hasFlows = scopedEntryCount(day, scope) > 0;
                return (
                  <button
                    key={day.date}
                    type="button"
                    onClick={() => setAuditDate(day.date)}
                    className={cn(
                      "flex w-full flex-col gap-1.5 px-4 py-3 text-left transition-colors hover:bg-surface-warm/70",
                      !isRecorded && isFuture && "opacity-55",
                      hideOnScreen(day) && "hidden print:flex"
                    )}
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-medium text-foreground">
                        {formatDisplayDate(day.date)}
                      </span>
                      {scope !== "upi" && (
                        <span className="num-tabular text-xs text-muted-foreground">
                          Closing{" "}
                          <span
                            className={cn(
                              "font-semibold",
                              day.hasCashShortfall ? "text-expense" : "text-foreground"
                            )}
                          >
                            {formatINR(day.effectiveClosingCash)}
                          </span>
                        </span>
                      )}
                    </div>

                    {scope !== "upi" && (
                      <div className="num-tabular flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                        <span>
                          Opening <span className="text-body-ink">{formatINR(day.openingCash)}</span>
                        </span>
                        {day.totalExpenses > 0 && day.upiExpenses > 0 && (
                          <span>incl. UPI out {formatINR(day.upiExpenses)}</span>
                        )}
                      </div>
                    )}

                    <div className="num-tabular flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                      <span>
                        In{" "}
                        <span className="font-medium text-income">
                          {hasFlows || flowIn > 0 ? formatINR(flowIn) : "—"}
                        </span>
                        {" · "}Out{" "}
                        <span className="font-medium text-foreground">
                          {hasFlows || flowOut > 0 ? formatINR(flowOut) : "—"}
                        </span>
                      </span>
                      <span
                        className={cn(
                          "font-medium",
                          !hasFlows
                            ? "text-muted-foreground"
                            : flowNet >= 0
                              ? "text-income"
                              : "text-expense"
                        )}
                      >
                        {hasFlows ? formatINR(flowNet, { signed: true }) : "—"}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {day.cashAdded > 0 && (
                        <span className="num-tabular rounded-[6px] bg-surface-warm px-1.5 py-0.5 text-[10px] font-medium text-body-ink">
                          +Float {formatINR(day.cashAdded)}
                        </span>
                      )}
                      {day.cashDeposited > 0 && (
                        <span className="num-tabular rounded-[6px] bg-surface-warm px-1.5 py-0.5 text-[10px] font-medium text-body-ink">
                          Dep {formatINR(day.cashDeposited)}
                        </span>
                      )}
                      {day.upiIncome > 0 && scope !== "upi" && (
                        <span className="num-tabular rounded-[6px] bg-primary-soft px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                          UPI in {formatINR(day.upiIncome)}
                        </span>
                      )}
                      {day.countVariance !== null && day.countVariance !== 0 && (
                        <span
                          className={cn(
                            "num-tabular rounded-[6px] px-1.5 py-0.5 text-[10px] font-medium",
                            day.countVariance > 0
                              ? "bg-income-soft text-income"
                              : "bg-expense-soft text-expense"
                          )}
                        >
                          Variance {formatINR(day.countVariance, { signed: true })}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}

              <div className="flex flex-col gap-1 bg-surface-warm px-4 py-3 text-xs">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-semibold text-foreground">
                    {statement.mode === "monthly" ? "Month Total" : "Period Total"}
                  </span>
                  <CurrencyAmount
                    value={scoped.net}
                    signed
                    className={cn(
                      "text-sm font-semibold",
                      scoped.net >= 0 ? "text-income" : "text-expense"
                    )}
                  />
                </div>
                <div className="num-tabular flex flex-wrap items-center justify-between gap-2 text-muted-foreground">
                  <span>
                    In <span className="font-medium text-income">{formatINR(scoped.inflow)}</span>
                    {" · "}Out{" "}
                    <span className="font-medium text-foreground">{formatINR(scoped.outflow)}</span>
                  </span>
                  {scope !== "upi" && statement.cashBoxMode !== "daily-zero" && (
                    <span>
                      Closing{" "}
                      <span
                        className={cn(
                          "font-semibold",
                          statement.hasCashShortfall ? "text-expense" : "text-foreground"
                        )}
                      >
                        {formatINR(statement.closingCash)}
                      </span>
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Desktop table */}
            <div
              className={cn(
                "overflow-x-auto",
                screenRowsEmpty ? "hidden print:block" : "hidden sm:block"
              )}
            >
              <Table>
                <TableHeader>
                  {scope === "all" ? (
                    <>
                      <TableRow className="border-b border-border bg-surface-warm hover:bg-surface-warm">
                        <TableHead
                          rowSpan={2}
                          aria-sort={
                            sort.key === "date"
                              ? sort.dir === "asc"
                                ? "ascending"
                                : "descending"
                              : "none"
                          }
                          className="px-4 align-bottom text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase"
                        >
                          <button
                            type="button"
                            onClick={() => toggleSort("date")}
                            className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
                          >
                            <span>Date</span>
                            {sort.key === "date" ? (
                              sort.dir === "asc" ? (
                                <ArrowUp className="size-3" strokeWidth={1.8} />
                              ) : (
                                <ArrowDown className="size-3" strokeWidth={1.8} />
                              )
                            ) : (
                              <ChevronsUpDown className="size-3 shrink-0 text-muted-foreground/75" />
                            )}
                          </button>
                        </TableHead>
                        <TableHead
                          colSpan={3}
                          className="border-l border-border text-center text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase"
                        >
                          Business Flow (Cash + UPI)
                        </TableHead>
                        <TableHead
                          colSpan={2}
                          className="border-l border-border bg-muted text-center text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase"
                        >
                          Cash Drawer (Physical)
                        </TableHead>
                      </TableRow>
                      <TableRow className="border-b border-border bg-surface-warm hover:bg-surface-warm">
                        <TableHead className="border-l border-border text-right text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                          Income
                        </TableHead>
                        <TableHead className="text-right text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                          Expenses
                        </TableHead>
                        <TableHead
                          aria-sort={
                            sort.key === "net"
                              ? sort.dir === "asc"
                                ? "ascending"
                                : "descending"
                              : "none"
                          }
                          className="text-right text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase"
                        >
                          <button
                            type="button"
                            onClick={() => toggleSort("net")}
                            className="inline-flex flex-row-reverse items-center gap-1 text-muted-foreground hover:text-foreground"
                          >
                            <span>Day Net</span>
                            {sort.key === "net" ? (
                              sort.dir === "asc" ? (
                                <ArrowUp className="size-3" strokeWidth={1.8} />
                              ) : (
                                <ArrowDown className="size-3" strokeWidth={1.8} />
                              )
                            ) : (
                              <ChevronsUpDown className="size-3 shrink-0 text-muted-foreground/75" />
                            )}
                          </button>
                        </TableHead>
                        <TableHead className="border-l border-border bg-muted text-right text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                          Opening
                        </TableHead>
                        <TableHead className="bg-muted pr-4 text-right text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                          Closing
                        </TableHead>
                      </TableRow>
                    </>
                  ) : scope === "cash" ? (
                    <TableRow className="border-b border-border bg-surface-warm hover:bg-surface-warm">
                      <TableHead
                        aria-sort={
                          sort.key === "date"
                            ? sort.dir === "asc"
                              ? "ascending"
                              : "descending"
                            : "none"
                        }
                        className="px-4 text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase"
                      >
                        <button
                          type="button"
                          onClick={() => toggleSort("date")}
                          className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
                        >
                          <span>Date</span>
                          {sort.key === "date" ? (
                            sort.dir === "asc" ? (
                              <ArrowUp className="size-3" strokeWidth={1.8} />
                            ) : (
                              <ArrowDown className="size-3" strokeWidth={1.8} />
                            )
                          ) : (
                            <ChevronsUpDown className="size-3 shrink-0 text-muted-foreground/75" />
                          )}
                        </button>
                      </TableHead>
                      <TableHead className="text-right text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                        Opening
                      </TableHead>
                      <TableHead className="text-right text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                        Float / Dep
                      </TableHead>
                      <TableHead className="text-right text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                        Cash In
                      </TableHead>
                      <TableHead className="text-right text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                        Cash Out
                      </TableHead>
                      <TableHead
                        aria-sort={
                          sort.key === "net"
                            ? sort.dir === "asc"
                              ? "ascending"
                              : "descending"
                            : "none"
                        }
                        className="text-right text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase"
                      >
                        <button
                          type="button"
                          onClick={() => toggleSort("net")}
                          className="inline-flex flex-row-reverse items-center gap-1 text-muted-foreground hover:text-foreground"
                        >
                          <span>Cash Net</span>
                          {sort.key === "net" ? (
                            sort.dir === "asc" ? (
                              <ArrowUp className="size-3" strokeWidth={1.8} />
                            ) : (
                              <ArrowDown className="size-3" strokeWidth={1.8} />
                            )
                          ) : (
                            <ChevronsUpDown className="size-3 shrink-0 text-muted-foreground/75" />
                          )}
                        </button>
                      </TableHead>
                      <TableHead className="pr-4 text-right text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                        Closing
                      </TableHead>
                    </TableRow>
                  ) : (
                    <TableRow className="border-b border-border bg-surface-warm hover:bg-surface-warm">
                      <TableHead
                        aria-sort={
                          sort.key === "date"
                            ? sort.dir === "asc"
                              ? "ascending"
                              : "descending"
                            : "none"
                        }
                        className="px-4 text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase"
                      >
                        <button
                          type="button"
                          onClick={() => toggleSort("date")}
                          className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
                        >
                          <span>Date</span>
                          {sort.key === "date" ? (
                            sort.dir === "asc" ? (
                              <ArrowUp className="size-3" strokeWidth={1.8} />
                            ) : (
                              <ArrowDown className="size-3" strokeWidth={1.8} />
                            )
                          ) : (
                            <ChevronsUpDown className="size-3 shrink-0 text-muted-foreground/75" />
                          )}
                        </button>
                      </TableHead>
                      <TableHead className="text-right text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                        UPI In
                      </TableHead>
                      <TableHead className="text-right text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                        UPI Out
                      </TableHead>
                      <TableHead
                        aria-sort={
                          sort.key === "net"
                            ? sort.dir === "asc"
                              ? "ascending"
                              : "descending"
                            : "none"
                        }
                        className="text-right text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase"
                      >
                        <button
                          type="button"
                          onClick={() => toggleSort("net")}
                          className="inline-flex flex-row-reverse items-center gap-1 text-muted-foreground hover:text-foreground"
                        >
                          <span>UPI Net</span>
                          {sort.key === "net" ? (
                            sort.dir === "asc" ? (
                              <ArrowUp className="size-3" strokeWidth={1.8} />
                            ) : (
                              <ArrowDown className="size-3" strokeWidth={1.8} />
                            )
                          ) : (
                            <ChevronsUpDown className="size-3 shrink-0 text-muted-foreground/75" />
                          )}
                        </button>
                      </TableHead>
                      <TableHead className="pr-4 text-right text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                        Entries
                      </TableHead>
                    </TableRow>
                  )}
                </TableHeader>

                <TableBody>
                  {sortedRows.map((day) => {
                    const isRecorded = dayHasRecordedRow(day);
                    const isFuture = Boolean(todayISO) && day.date > todayISO;
                    const rowClass = cn(
                      "cursor-pointer border-border text-[13px] hover:bg-primary-soft/50",
                      !isRecorded && isFuture && "opacity-55",
                      hideOnScreen(day) && "hidden print:table-row"
                    );
                    const hasFlows = scopedEntryCount(day, scope) > 0;
                    const flowNet = scopedNet(day, scope);

                    if (scope === "cash") {
                      return (
                        <TableRow
                          key={day.date}
                          onClick={() => setAuditDate(day.date)}
                          className={rowClass}
                        >
                          <TableCell className="px-4 font-medium text-body-ink">
                            {formatDisplayDate(day.date)}
                          </TableCell>
                          <TableCell className="num-tabular text-right text-body-ink">
                            {formatINR(day.openingCash)}
                          </TableCell>
                          <TableCell className="num-tabular text-right text-muted-foreground">
                            {day.cashAdded === 0 && day.cashDeposited === 0 ? (
                              "—"
                            ) : (
                              <span className="inline-flex flex-col items-end gap-0.5">
                                {day.cashAdded > 0 && (
                                  <span>+{formatINR(day.cashAdded)}</span>
                                )}
                                {day.cashDeposited > 0 && (
                                  <span>−{formatINR(day.cashDeposited)}</span>
                                )}
                              </span>
                            )}
                          </TableCell>
                          <TableCell
                            className={cn(
                              "num-tabular text-right font-medium",
                              day.cashIncome > 0 ? "text-income" : "text-muted-foreground"
                            )}
                          >
                            {day.cashIncome > 0 ? formatINR(day.cashIncome) : "—"}
                          </TableCell>
                          <TableCell
                            className={cn(
                              "num-tabular text-right font-medium",
                              day.cashExpenses > 0 ? "text-foreground" : "text-muted-foreground"
                            )}
                          >
                            {day.cashExpenses > 0 ? formatINR(day.cashExpenses) : "—"}
                          </TableCell>
                          <TableCell
                            className={cn(
                              "num-tabular text-right font-medium",
                              !hasFlows
                                ? "text-muted-foreground"
                                : day.cashDayNet >= 0
                                  ? "text-income"
                                  : "text-expense"
                            )}
                          >
                            {hasFlows ? formatINR(day.cashDayNet, { signed: true }) : "—"}
                          </TableCell>
                          <TableCell
                            className={cn(
                              "num-tabular pr-4 text-right font-semibold",
                              day.hasCashShortfall ? "text-expense" : "text-foreground"
                            )}
                          >
                            {formatINR(day.effectiveClosingCash)}
                          </TableCell>
                        </TableRow>
                      );
                    }

                    if (scope === "upi") {
                      return (
                        <TableRow
                          key={day.date}
                          onClick={() => setAuditDate(day.date)}
                          className={rowClass}
                        >
                          <TableCell className="px-4 font-medium text-body-ink">
                            {formatDisplayDate(day.date)}
                          </TableCell>
                          <TableCell
                            className={cn(
                              "num-tabular text-right font-medium",
                              day.upiIncome > 0 ? "text-income" : "text-muted-foreground"
                            )}
                          >
                            {day.upiIncome > 0 ? formatINR(day.upiIncome) : "—"}
                          </TableCell>
                          <TableCell
                            className={cn(
                              "num-tabular text-right font-medium",
                              day.upiExpenses > 0 ? "text-foreground" : "text-muted-foreground"
                            )}
                          >
                            {day.upiExpenses > 0 ? formatINR(day.upiExpenses) : "—"}
                          </TableCell>
                          <TableCell
                            className={cn(
                              "num-tabular text-right font-medium",
                              day.upiIncomeCount + day.upiExpenseCount === 0
                                ? "text-muted-foreground"
                                : day.upiNet >= 0
                                  ? "text-income"
                                  : "text-expense"
                            )}
                          >
                            {day.upiIncomeCount + day.upiExpenseCount === 0
                              ? "—"
                              : formatINR(day.upiNet, { signed: true })}
                          </TableCell>
                          <TableCell className="num-tabular pr-4 text-right text-muted-foreground">
                            {day.upiIncomeCount + day.upiExpenseCount}
                          </TableCell>
                        </TableRow>
                      );
                    }

                    return (
                      <TableRow
                        key={day.date}
                        onClick={() => setAuditDate(day.date)}
                        className={rowClass}
                      >
                        <TableCell className="px-4 font-medium text-body-ink">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span>{formatDisplayDate(day.date)}</span>
                            {day.cashAdded > 0 && (
                              <span className="num-tabular rounded-[6px] bg-surface-warm px-1 py-0.5 text-[10px] font-medium text-body-ink">
                                +Float
                              </span>
                            )}
                            {day.cashDeposited > 0 && (
                              <span className="num-tabular rounded-[6px] bg-surface-warm px-1 py-0.5 text-[10px] font-medium text-body-ink">
                                Dep {formatINR(day.cashDeposited)}
                              </span>
                            )}
                            {day.countVariance !== null && day.countVariance !== 0 && (
                              <span
                                className={cn(
                                  "num-tabular rounded-[6px] px-1 py-0.5 text-[10px] font-medium",
                                  day.countVariance > 0
                                    ? "bg-income-soft text-income"
                                    : "bg-expense-soft text-expense"
                                )}
                              >
                                {formatINR(day.countVariance, { signed: true })}
                              </span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell
                          className={cn(
                            "num-tabular border-l border-border text-right font-medium",
                            day.totalIncome > 0 ? "text-income" : "text-muted-foreground"
                          )}
                        >
                          <span className="inline-flex flex-col items-end gap-0.5">
                            <span>
                              {hasFlows || day.totalIncome > 0
                                ? formatINR(day.totalIncome)
                                : "—"}
                            </span>
                            {day.upiIncome > 0 && (
                              <span className="text-[10px] font-normal text-muted-foreground">
                                incl. UPI {formatINR(day.upiIncome)}
                              </span>
                            )}
                          </span>
                        </TableCell>
                        <TableCell
                          className={cn(
                            "num-tabular text-right font-medium",
                            day.totalExpenses > 0 ? "text-foreground" : "text-muted-foreground"
                          )}
                        >
                          <span className="inline-flex flex-col items-end gap-0.5">
                            <span>
                              {hasFlows || day.totalExpenses > 0
                                ? formatINR(day.totalExpenses)
                                : "—"}
                            </span>
                            {day.upiExpenses > 0 && (
                              <span className="text-[10px] font-normal text-muted-foreground">
                                incl. UPI {formatINR(day.upiExpenses)}
                              </span>
                            )}
                          </span>
                        </TableCell>
                        <TableCell
                          className={cn(
                            "num-tabular text-right font-medium",
                            !hasFlows
                              ? "text-muted-foreground"
                              : flowNet >= 0
                                ? "text-income"
                                : "text-expense"
                          )}
                        >
                          {hasFlows ? formatINR(flowNet, { signed: true }) : "—"}
                        </TableCell>
                        <TableCell className="num-tabular border-l border-border bg-surface-warm/40 text-right text-body-ink">
                          {formatINR(day.openingCash)}
                        </TableCell>
                        <TableCell
                          className={cn(
                            "num-tabular bg-surface-warm/40 pr-4 text-right font-semibold",
                            day.hasCashShortfall ? "text-expense" : "text-foreground"
                          )}
                        >
                          {formatINR(day.effectiveClosingCash)}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>

                <TableFooter className="border-t border-border bg-surface-warm font-semibold">
                  <TableRow className="text-[13px] hover:bg-surface-warm">
                    <TableCell className="px-4 text-foreground">
                      {statement.mode === "monthly" ? "Month Total" : "Period Total"}
                    </TableCell>
                    {scope === "all" && (
                      <>
                        <TableCell className="num-tabular border-l border-border text-right text-income">
                          {formatINR(statement.totalIncome)}
                        </TableCell>
                        <TableCell className="num-tabular text-right text-foreground">
                          {formatINR(statement.totalExpenses)}
                        </TableCell>
                        <TableCell
                          className={cn(
                            "num-tabular text-right",
                            statement.netProfit >= 0 ? "text-income" : "text-expense"
                          )}
                        >
                          {formatINR(statement.netProfit, { signed: true })}
                        </TableCell>
                        <TableCell className="num-tabular border-l border-border text-right text-muted-foreground">
                          {statement.cashBoxMode === "daily-zero"
                            ? "—"
                            : formatINR(statement.openingCash)}
                        </TableCell>
                        <TableCell
                          className={cn(
                            "num-tabular pr-4 text-right",
                            statement.hasCashShortfall ? "text-expense" : "text-foreground"
                          )}
                        >
                          {statement.cashBoxMode === "daily-zero"
                            ? "—"
                            : formatINR(statement.closingCash)}
                        </TableCell>
                      </>
                    )}

                    {scope === "cash" && (
                      <>
                        <TableCell className="num-tabular text-right text-muted-foreground">
                          {statement.cashBoxMode === "daily-zero"
                            ? "—"
                            : formatINR(statement.openingCash)}
                        </TableCell>
                        <TableCell className="num-tabular text-right text-foreground">
                          {showFloatColumn || showDepositedColumn ? (
                            <span className="inline-flex flex-col items-end gap-0.5">
                              {showFloatColumn && (
                                <span>+{formatINR(statement.totalCashAdded)}</span>
                              )}
                              {showDepositedColumn && (
                                <span>−{formatINR(statement.totalCashDeposited)}</span>
                              )}
                            </span>
                          ) : (
                            "—"
                          )}
                        </TableCell>
                        <TableCell className="num-tabular text-right text-income">
                          {formatINR(statement.cashIncome)}
                        </TableCell>
                        <TableCell className="num-tabular text-right text-foreground">
                          {formatINR(statement.cashExpenses)}
                        </TableCell>
                        <TableCell
                          className={cn(
                            "num-tabular text-right",
                            statement.cashNet >= 0 ? "text-income" : "text-expense"
                          )}
                        >
                          {formatINR(statement.cashNet, { signed: true })}
                        </TableCell>
                        <TableCell
                          className={cn(
                            "num-tabular pr-4 text-right",
                            statement.hasCashShortfall ? "text-expense" : "text-foreground"
                          )}
                        >
                          {statement.cashBoxMode === "daily-zero"
                            ? "—"
                            : formatINR(statement.closingCash)}
                        </TableCell>
                      </>
                    )}

                    {scope === "upi" && (
                      <>
                        <TableCell className="num-tabular text-right text-income">
                          {formatINR(statement.upiIncome)}
                        </TableCell>
                        <TableCell className="num-tabular text-right text-foreground">
                          {formatINR(statement.upiExpenses)}
                        </TableCell>
                        <TableCell
                          className={cn(
                            "num-tabular text-right",
                            statement.upiNet >= 0 ? "text-income" : "text-expense"
                          )}
                        >
                          {formatINR(statement.upiNet, { signed: true })}
                        </TableCell>
                        <TableCell className="num-tabular pr-4 text-right text-muted-foreground">
                          {statement.days.reduce(
                            (sum, day) =>
                              sum + day.upiIncomeCount + day.upiExpenseCount,
                            0
                          )}
                        </TableCell>
                      </>
                    )}
                  </TableRow>
                </TableFooter>
              </Table>
            </div>
          </>
        )}
      </section>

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
