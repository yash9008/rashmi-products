"use client";

import * as React from "react";
import { Search, X } from "lucide-react";
import { cn } from "cn";
import { CurrencyAmount } from "@/components/CurrencyAmount";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  LedgerWorkspace,
  type LedgerViewMode,
} from "@/components/LedgerWorkspace";
import {
  FULL_MONTHS,
  formatINR,
  formatMonthNameShort,
  formatShortDate,
} from "@/lib/format";
import {
  type DayRecord,
  type EntryType,
  type LedgerEntry,
  type PaymentMode,
  type UdhariOrder,
} from "@/types/ledger";

/**
 * Everything the online register needs from its owner, so the register can
 * hand the same handlers to <LedgerWorkspace> that the Cashbook uses.
 * Every callback mirrors the Cashbook's own signature — no new store calls.
 */
export interface BankOnlineHandlers {
  onAddEntry: (payload: {
    type: EntryType;
    party: string;
    note?: string;
    amount: number;
    mode: PaymentMode;
    /** The day the entry files to — the register's selected day. */
    targetDate?: string;
  }) => void;
  onUpdateEntry: (
    id: string,
    patch: { party: string; note?: string; amount: number; mode: PaymentMode }
  ) => void;
  onDeleteEntry: (id: string) => void;
  onOpenUdhariDrawer: (prefillCustomer?: string) => void;
  onDeleteUdhariOrder: (id: string) => void;
  onOpenCustomerUdhari: (customer: string) => void;
}

interface BankOnlineStatementViewProps {
  /** Month being reviewed (YYYY-MM). The register only ever renders for a
   * monthly statement, so this is never null. */
  yearMonth: string;
  /** The statement's as-of day (YYYY-MM-DD). The register never reads a clock. */
  asOfDate: string;
  /** Today (YYYY-MM-DD) — the upper bound for the day the register files to. */
  todayISO: string;
  /** Every day record in the store — the view scopes them itself. */
  daysByDate: Record<string, DayRecord>;
  knownIncomeParties: string[];
  knownExpenseLabels: string[];
  incomeQuickPick: string[];
  expenseQuickPick: string[];
  udhariOrders: UdhariOrder[];
  pendingUdhariByCustomer?: Record<string, { customer: string; balance: number }>;
  viewMode: LedgerViewMode;
  onViewModeChange: (mode: LedgerViewMode) => void;
  /** The day the register is showing. */
  selectedDay: string | null;
  onSelectDay: (date: string) => void;
  /** Opens the online-entry sheet, filing to the register's selected day. */
  onAddOnlineEntry: (targetDate?: string) => void;
  /** Reports the day the register files to, so the page's global day chip can
   * follow the ledger instead of guessing. */
  onResolveDay?: (date: string) => void;
  /** Month truth for the net banner's context line (the register is always
   * All-scope): the UPI net must never read as a business-wide result. */
  monthEarnedProfit?: number;
  monthCashNet?: number;
  handlers: BankOnlineHandlers;
}

interface OnlineDay {
  date: string;
  net: number;
  income: number;
  expenses: number;
  entryCount: number;
}

/** Compact day label, e.g. "10 Dec". */
function dayLabel(dateISO: string): string {
  return formatShortDate(dateISO);
}

/** Day label with the year, e.g. "7 Dec 2026". */
function dayLabelWithYear(dateISO: string): string {
  return `${formatShortDate(dateISO)} ${dateISO.slice(0, 4)}`;
}

/**
 * The online register: a month of `mode: "upi"` activity, presented as a day
 * strip plus the very same <LedgerWorkspace> the Cashbook uses — so edit,
 * delete, search, quick-picks and the Udhari link all behave exactly as they
 * do on the cash side.
 */
export function BankOnlineStatementView({
  yearMonth,
  asOfDate,
  todayISO,
  daysByDate,
  knownIncomeParties,
  knownExpenseLabels,
  incomeQuickPick,
  expenseQuickPick,
  udhariOrders,
  pendingUdhariByCustomer,
  viewMode,
  onViewModeChange,
  selectedDay,
  onSelectDay,
  onAddOnlineEntry,
  onResolveDay,
  monthEarnedProfit,
  monthCashNet,
  handlers,
}: BankOnlineStatementViewProps) {
  // The register keeps its OWN search box. A query typed in the Cashbook must
  // never silently filter this register's rows — the owner would see rows
  // missing with no banner and no way to clear them.
  const [search, setSearch] = React.useState("");

  const scopeLabel = formatMonthNameShort(yearMonth);
  /** Full month name for the net card's scope qualifier, e.g. "December". */
  const monthName = FULL_MONTHS[Number(yearMonth.slice(5, 7)) - 1] ?? scopeLabel;

  /** Days inside the reviewed period that carry at least one UPI entry. */
  const days = React.useMemo<OnlineDay[]>(() => {
    const collected: OnlineDay[] = [];
    for (const [date, record] of Object.entries(daysByDate)) {
      if (!date.startsWith(yearMonth)) continue;

      const upiEntries = record.entries.filter((entry) => entry.mode === "upi");
      if (upiEntries.length === 0) continue;

      let income = 0;
      let expenses = 0;
      for (const entry of upiEntries) {
        if (entry.type === "income") income += entry.amount;
        else expenses += entry.amount;
      }
      const roundedIncome = Math.round(income * 100) / 100;
      const roundedExpenses = Math.round(expenses * 100) / 100;
      collected.push({
        date,
        income: roundedIncome,
        expenses: roundedExpenses,
        net: Math.round((roundedIncome - roundedExpenses) * 100) / 100,
        entryCount: upiEntries.length,
      });
    }
    collected.sort((a, b) => a.date.localeCompare(b.date));
    return collected;
  }, [daysByDate, yearMonth]);

  const totals = React.useMemo(() => {
    let income = 0;
    let expenses = 0;
    for (const day of days) {
      income += day.income;
      expenses += day.expenses;
    }
    const roundedIncome = Math.round(income * 100) / 100;
    const roundedExpenses = Math.round(expenses * 100) / 100;
    return {
      income: roundedIncome,
      expenses: roundedExpenses,
      net: Math.round((roundedIncome - roundedExpenses) * 100) / 100,
    };
  }, [days]);

  const netTone =
    totals.net > 0
      ? "text-income"
      : totals.net < 0
        ? "text-expense"
        : "text-foreground";

  const maxAbsDayNet = days.reduce(
    (max, day) => Math.max(max, Math.abs(day.net)),
    0
  );

  // The most recent day with UPI activity is the one shown by default.
  const activeDay =
    days.find((day) => day.date === selectedDay) ?? days[days.length - 1] ?? null;

  // The day the register files to. It always belongs to the register's OWN
  // month — an ambient selected day from another month must never win.
  const registerTargetDay = React.useMemo(() => {
    let target: string;
    if (activeDay) {
      target = activeDay.date;
    } else if (asOfDate.startsWith(yearMonth)) {
      // No UPI day in this month yet. File to the as-of day when it falls
      // inside the month under review, and to the month's own last day
      // otherwise (a closed or past month).
      target = asOfDate;
    } else {
      const year = Number(yearMonth.slice(0, 4));
      const month = Number(yearMonth.slice(5, 7));
      const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
      target = `${yearMonth}-${String(lastDay).padStart(2, "0")}`;
    }
    // An upcoming month's as-of day is its end date, which is still in the
    // future. Never pre-file an entry to a day that has not happened yet.
    return todayISO && target > todayISO ? todayISO : target;
  }, [activeDay, asOfDate, yearMonth, todayISO]);

  // Let the page's global day chip follow the day this register files to.
  React.useEffect(() => {
    onResolveDay?.(registerTargetDay);
  }, [onResolveDay, registerTargetDay]);

  const selectedEntries = React.useMemo<LedgerEntry[]>(() => {
    if (!activeDay) return [];
    return (daysByDate[activeDay.date]?.entries ?? []).filter(
      (entry) => entry.mode === "upi"
    );
  }, [activeDay, daysByDate]);

  const selectedDayOrders = React.useMemo(
    () =>
      activeDay
        ? udhariOrders.filter((order) => order.date === activeDay.date)
        : [],
    [activeDay, udhariOrders]
  );

  const selectedTotals = React.useMemo(() => {
    if (!activeDay) return { income: 0, expenses: 0 };
    return { income: activeDay.income, expenses: activeDay.expenses };
  }, [activeDay]);

  // The caption above the ledger must never claim more rows than the ledger
  // shows, so the ledger reports its own filtered row count back up.
  const activeDate = activeDay?.date ?? null;
  const [reportedRows, setReportedRows] = React.useState<{
    date: string;
    count: number;
  } | null>(null);

  const handleFilteredCountChange = React.useCallback(
    (count: number) => {
      if (!activeDate) return;
      setReportedRows({ date: activeDate, count });
    },
    [activeDate]
  );

  const visibleEntryCount =
    activeDate && reportedRows?.date === activeDate
      ? reportedRows.count
      : selectedEntries.length;

  const incomeInputRef = React.useRef<HTMLInputElement>(null);
  const expenseInputRef = React.useRef<HTMLInputElement>(null);

  // The composer files to the same clamped day the page is told about — a
  // future-dated row must never pull a new entry past today.
  const handleAddEntry = React.useCallback(
    (payload: {
      type: EntryType;
      party: string;
      note?: string;
      amount: number;
      mode: PaymentMode;
    }) => {
      handlers.onAddEntry({
        ...payload,
        mode: "upi",
        targetDate: registerTargetDay,
      });
    },
    [handlers, registerTargetDay]
  );

  // The scope line above the ledger — so the day-scoped footers below are
  // visibly NOT the month net shown above them. Its count follows the rows the
  // ledger actually shows, so a search can never contradict the table.
  const scopeHeading = activeDay
    ? `${dayLabelWithYear(activeDay.date)} · ${visibleEntryCount} ${
        visibleEntryCount === 1 ? "entry" : "entries"
      }`
    : null;

  return (
    // Screen-only register — printing always yields the statement.
    <div className="no-print flex flex-col gap-3 bg-background pt-4 pb-6 sm:gap-4">
      {/* Month-scoped net strip — labelled with the month so it is visibly a
          month figure above a day-scoped ledger. Compact below `sm` so the
          first register row is reachable without scrolling past chrome. */}
      <div className="metric-card px-4 py-2.5 sm:py-3">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <div className="min-w-0">
            <span className="metric-label">Online net · {monthName}</span>
            <span className="num-tabular mt-0.5 block text-[11px] text-muted-foreground">
              In {formatINR(totals.income)} · Out {formatINR(totals.expenses)}
              {monthEarnedProfit !== undefined && monthCashNet !== undefined && (
                <>
                  {" · Month Earned "}
                  {formatINR(monthEarnedProfit, { signed: true })}
                  {" · Cash Net "}
                  {formatINR(monthCashNet, { signed: true })}
                </>
              )}
            </span>
          </div>
          <CurrencyAmount
            value={totals.net}
            signed
            variant="hero"
            className={cn(
              "text-[22px] leading-none font-semibold tracking-[-0.025em] sm:text-[26px]",
              netTone
            )}
          />
        </div>
      </div>

      {/* Day strip — one chip per day that has UPI activity. Every day is
          rendered (the strip wraps) so no day is unreachable for review. */}
      {days.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <div
            role="group"
            aria-label="Days with online activity"
            className="flex flex-wrap items-center gap-1.5"
          >
            {days.map((day) => {
              const isActive = activeDay?.date === day.date;
              // A day carrying most of the month's online net must outweigh
              // trivial days at a glance — weight/size scale with magnitude.
              const isMajor =
                days.length > 1 &&
                maxAbsDayNet > 0 &&
                Math.abs(day.net) >= maxAbsDayNet * 0.5;
              return (
                <button
                  key={day.date}
                  type="button"
                  onClick={() => onSelectDay(day.date)}
                  aria-pressed={isActive}
                  title={`${dayLabel(day.date)} · ${day.entryCount} ${day.entryCount === 1 ? "entry" : "entries"}`}
                  className={cn(
                    "inline-flex shrink-0 items-center gap-2 rounded-full border whitespace-nowrap transition-colors",
                    isMajor
                      ? "min-h-9 border-foreground/40 px-3.5 py-1.5 text-[12px] font-bold"
                      : "min-h-8 px-3 py-1 text-[11.5px]",
                    // Selected keeps the green/red +/− amount semantics on a
                    // soft tint — never white-on-blue washout.
                    isActive
                      ? "border-primary bg-primary-soft text-foreground"
                      : "border-input bg-card text-body-ink hover:border-primary hover:bg-primary-soft hover:text-primary"
                  )}
                >
                  <span className="num-tabular font-medium">
                    {dayLabel(day.date)}
                  </span>
                  <CurrencyAmount
                    value={day.net}
                    signed
                    className={cn(
                      "num-tabular",
                      isMajor && "font-bold",
                      day.net > 0
                        ? "text-income"
                        : day.net < 0
                          ? "text-expense"
                          : "text-muted-foreground"
                    )}
                  />
                </button>
              );
            })}
          </div>
          <span className="text-[11px] text-muted-foreground">
            Only days with UPI activity
          </span>
        </div>
      )}

      {/* Register's own search — the page-level Cashbook query never leaks in.
          Desktop gets the same Split / Table control the Cashbook shows; the
          ledger's own switcher only exists below `lg`. */}
      <div className="flex items-center justify-between gap-2">
        <div className="relative w-full sm:max-w-72">
          <Search
            strokeWidth={1.6}
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search this day's online entries..."
            aria-label="Search online register entries"
            className="h-8 bg-card pr-8 pl-8 text-[13px] placeholder:text-muted-foreground"
          />
          {search && (
            <button
              type="button"
              aria-label="Clear register search"
              onClick={() => setSearch("")}
              className="absolute top-1/2 right-2 -translate-y-1/2 rounded-[6px] p-0.5 text-muted-foreground hover:text-foreground"
            >
              <X className="size-3.5" strokeWidth={1.6} />
            </button>
          )}
        </div>

        <div
          role="group"
          aria-label="Register ledger view"
          className="hidden shrink-0 items-center rounded-md border border-border bg-muted p-0.5 text-[11px] dark:bg-background lg:inline-flex"
        >
          {(
            [
              { value: "split" as LedgerViewMode, label: "Split" },
              { value: "table" as LedgerViewMode, label: "Table" },
            ] as const
          ).map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => onViewModeChange(option.value)}
              aria-pressed={viewMode === option.value}
              className={cn(
                "rounded-md px-2 py-1 font-medium transition-colors",
                viewMode === option.value
                  ? "bg-card text-foreground shadow-[0_1px_2px_rgba(15,23,42,0.08)] dark:ring-1 dark:ring-border"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {/* The register itself — the same ledger the Cashbook uses, scoped to UPI.
          The caption shares the page gutter (the page owns it, so the ledger
          opts out of its own `px-4 sm:px-6`), keeping caption and sheet flush
          with the card, chips and search above. */}
      {activeDay ? (
        <div className="flex flex-col gap-1.5">
          <h2 className="border-t border-border pt-3 text-[15px] font-semibold tracking-[-0.01em] text-foreground">
            {scopeHeading}
          </h2>
          <LedgerWorkspace
            key={`bank-online-${activeDay.date}`}
            inset={false}
            fixedMode="upi"
            viewMode={viewMode}
            onViewModeChange={onViewModeChange}
            entries={selectedEntries}
            search={search}
            onClearSearch={() => setSearch("")}
            onFilteredCountChange={handleFilteredCountChange}
            totalIncome={selectedTotals.income}
            totalExpenses={selectedTotals.expenses}
            incomeSuggestions={knownIncomeParties}
            expenseSuggestions={knownExpenseLabels}
            incomeQuickPick={incomeQuickPick}
            expenseQuickPick={expenseQuickPick}
            dayUdhariOrders={selectedDayOrders}
            pendingUdhariByCustomer={pendingUdhariByCustomer}
            incomeInputRef={incomeInputRef}
            expenseInputRef={expenseInputRef}
            onAddEntry={handleAddEntry}
            onUpdateEntry={handlers.onUpdateEntry}
            onDeleteEntry={handlers.onDeleteEntry}
            onOpenUdhariDrawer={handlers.onOpenUdhariDrawer}
            onDeleteUdhariOrder={handlers.onDeleteUdhariOrder}
            onOpenCustomerUdhari={handlers.onOpenCustomerUdhari}
          />
        </div>
      ) : (
        /* Quiet one-line empty state — never a blank page */
        <div className="flex flex-col items-start justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3.5 sm:flex-row sm:items-center">
          <span className="text-xs text-body-ink">
            No online / bank entries in {scopeLabel} yet.
          </span>
          <Button
            type="button"
            size="sm"
            onClick={() => onAddOnlineEntry(registerTargetDay)}
            className="h-8 shrink-0 text-xs font-medium"
          >
            Add online entry
          </Button>
        </div>
      )}
    </div>
  );
}
