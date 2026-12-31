"use client";

import * as React from "react";
import {
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FlaskConical,
  Landmark,
  Menu,
  Moon,
  MoreHorizontal,
  Plus,
  Printer,
  Search,
  SlidersHorizontal,
  Sun,
  X,
} from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { ProfileMenu } from "@/components/Profiles";
import { useTheme } from "@/components/ThemeProvider";
import {
  formatCompactRangeLabel,
  formatINR,
  formatMonthShort,
  formatMonthYear,
  formatShortDate,
  getCurrentYearMonth,
  getMonthDateBounds,
  getTodayISO,
  shiftDate,
  shiftYearMonth,
} from "@/lib/format";
import { type AppView } from "@/components/AppSidebar";
import {
  type AvailableMonthSummary,
  type MonthlyStatement,
} from "@/types/ledger";
import { type SyncBackend, type SyncStatus } from "@/types/sync";

interface TopBarProps {
  activeView: AppView;
  demoMode?: boolean;
  selectedDate: string;
  todayISO: string;
  statementMode: "monthly" | "custom";
  statementMonth: string;
  customStart: string;
  customEnd: string;
  statementStatus: MonthlyStatement["status"];
  availableMonths: AvailableMonthSummary[];
  search: string;
  onSearchChange: (value: string) => void;
  hasCashShortfall: boolean;
  syncStatus: SyncStatus;
  syncBackend: SyncBackend | null;
  pendingSyncCount: number;
  onManualSync: () => void;
  onOpenMobileSidebar: () => void;
  onSelectDate: (date: string) => void;
  onShiftDate: (delta: number) => void;
  onOpenReconcile: () => void;
  onSelectStatementMonth: (yearMonth: string) => void;
  onShiftStatementMonth: (delta: number) => void;
  onSelectCustomRange: (startDate: string, endDate: string) => void;
  onExportStatementCSV?: () => void;
  onOpenOnlineEntry: () => void;
  onOpenNewPreOrder?: () => void;
  /** True when the statement period has zero recorded days — Print/CSV stay
   *  rendered (no layout shift) but muted and inert. */
  statementIsEmpty?: boolean;
  /** Whether the Print action applies to the current statement view. */
  canPrint?: boolean;
  /**
   * Whether the CSV export applies. The CSV is the full statement export — it
   * always carries every channel (cash + UPI rows), unlike Print, which follows
   * the on-screen channel scope. The button says so via its title.
   */
  canExportCSV?: boolean;
}

export function TopBar({
  activeView,
  demoMode = false,
  selectedDate,
  todayISO,
  statementMode,
  statementMonth,
  customStart,
  customEnd,
  statementStatus,
  availableMonths,
  search,
  onSearchChange,
  hasCashShortfall,
  syncStatus,
  syncBackend,
  pendingSyncCount,
  onManualSync,
  onOpenMobileSidebar,
  onSelectDate,
  onShiftDate,
  onOpenReconcile,
  onSelectStatementMonth,
  onShiftStatementMonth,
  onSelectCustomRange,
  onExportStatementCSV,
  onOpenOnlineEntry,
  onOpenNewPreOrder,
  canPrint = true,
  statementIsEmpty = false,
  canExportCSV = true,
}: TopBarProps) {
  const [dateOpen, setDateOpen] = React.useState(false);
  const [periodOpen, setPeriodOpen] = React.useState(false);
  const [mobileExportOpen, setMobileExportOpen] = React.useState(false);
  const { isDark, toggleTheme } = useTheme();
  const [customExpanded, setCustomExpanded] = React.useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = React.useState(false);
  const [draftStart, setDraftStart] = React.useState(customStart);
  const [draftEnd, setDraftEnd] = React.useState(customEnd);
  const mobileSearchInputRef = React.useRef<HTMLInputElement>(null);

  const searchPlaceholder =
    activeView === "udhari"
      ? "Search customer or product..."
      : activeView === "preorders"
        ? "Search pre-order customer or item..."
        : "Search party, note, amount...";

  const searchAriaLabel =
    activeView === "udhari"
      ? "Search udhari customers or products"
      : activeView === "preorders"
        ? "Search pre-orders"
        : "Search ledger entries";

  const handlePeriodOpenChange = (open: boolean) => {
    if (open) {
      setDraftStart(customStart);
      setDraftEnd(customEnd);
      setCustomExpanded(statementMode === "custom");
    }
    setPeriodOpen(open);
  };

  const monthOptions = React.useMemo(() => {
    const byMonth = new Map<string, AvailableMonthSummary>();
    for (const item of availableMonths) {
      byMonth.set(item.yearMonth, item);
    }

    const currentYM = todayISO ? getCurrentYearMonth(todayISO) : null;
    if (currentYM && !byMonth.has(currentYM)) {
      byMonth.set(currentYM, {
        yearMonth: currentYM,
        shortLabel: formatMonthShort(currentYM),
        fullLabel: formatMonthYear(currentYM),
        netProfit: 0,
        totalIncome: 0,
        totalExpenses: 0,
        activeDaysCount: 0,
        hasUdhariActivity: false,
      });
    }

    return Array.from(byMonth.values()).sort((a, b) =>
      b.yearMonth.localeCompare(a.yearMonth)
    );
  }, [availableMonths, todayISO]);

  // Quick handoff presets anchor on today (falling back to the latest recorded
  // month end, then the real system date) so one tap jumps to the right window.
  const presetAnchor = React.useMemo(() => {
    if (todayISO) return todayISO;
    const latestMonth = availableMonths
      .map((item) => item.yearMonth)
      .sort((a, b) => b.localeCompare(a))[0];
    if (latestMonth) return getMonthDateBounds(latestMonth).endDate;
    return getTodayISO();
  }, [todayISO, availableMonths]);

  const presetCurrentYM = getCurrentYearMonth(todayISO || presetAnchor);

  const quickPresets: Array<{ label: string; apply: () => void }> = [
    {
      label: "This Month",
      apply: () => onSelectStatementMonth(presetCurrentYM),
    },
    {
      label: "Last 3 Days",
      apply: () => onSelectCustomRange(shiftDate(presetAnchor, -2), presetAnchor),
    },
    {
      label: "Last 7 Days",
      apply: () => onSelectCustomRange(shiftDate(presetAnchor, -6), presetAnchor),
    },
    {
      label: "Last Month",
      apply: () => onSelectStatementMonth(shiftYearMonth(presetCurrentYM, -1)),
    },
  ];

  const statusLabel =
    statementStatus === "mtd"
      ? "This month"
      : statementStatus === "custom"
        ? "Custom"
        : statementStatus === "upcoming"
          ? "Upcoming"
          : "Closed";

  const showMobileSyncDot =
    syncBackend !== "local" &&
    (syncStatus === "error" ||
      syncStatus === "offline" ||
      pendingSyncCount > 0);
  const syncDotClass =
    syncStatus === "error" ? "bg-expense" : "bg-udhari";

  const renderPeriodPicker = (fullWidth = false) => (
    <div
      className={cn(
        "flex items-center rounded-lg border bg-card",
        fullWidth && "w-full justify-between"
      )}
    >
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label="Previous month"
        onClick={() => onShiftStatementMonth(-1)}
        className="h-8 w-8 rounded-r-none text-muted-foreground hover:text-foreground"
      >
        <ChevronLeft strokeWidth={1.6} />
      </Button>

      <Popover open={periodOpen} onOpenChange={handlePeriodOpenChange}>
        <PopoverTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={`Choose statement period: ${
                statementMode === "monthly"
                  ? formatMonthYear(statementMonth)
                  : formatCompactRangeLabel(customStart, customEnd)
              }`}
              className={cn(
                "h-8 rounded-none px-2.5 text-[13px] font-medium text-foreground",
                fullWidth && "flex-1 justify-center"
              )}
            >
              <CalendarDays
                data-icon="inline-start"
                strokeWidth={1.6}
                className="text-muted-foreground"
              />
              {statementMode === "monthly" ? (
                <span>{formatMonthYear(statementMonth)}</span>
              ) : (
                <span className="num-tabular">
                  {formatCompactRangeLabel(customStart, customEnd)}
                </span>
              )}
              <ChevronDown
                data-icon="inline-end"
                strokeWidth={1.6}
                className="text-muted-foreground"
              />
            </Button>
          }
        />
        <PopoverContent align="end" className="w-72 p-2.5">
          <div className="grid grid-cols-2 gap-1.5 pb-0.5">
            {quickPresets.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  preset.apply();
                  setPeriodOpen(false);
                }}
                className="rounded-lg border border-border bg-card px-2 py-1.5 text-left text-xs font-medium text-body-ink transition-colors hover:bg-surface-warm hover:text-foreground"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <Separator className="my-1.5" />

          <div className="flex items-center justify-between gap-2 px-1 pb-1.5">
            <span className="text-xs font-semibold text-foreground">
              Statement Period
            </span>
            {statementMode === "custom" && (
              <button
                type="button"
                onClick={() => {
                  onSelectStatementMonth(statementMonth);
                  setPeriodOpen(false);
                }}
                className="text-xs font-medium text-primary hover:underline"
              >
                Monthly view
              </button>
            )}
          </div>

          <div className="flex max-h-56 flex-col gap-0.5 overflow-y-auto">
            {monthOptions.map((item) => {
              const isSelected =
                statementMode === "monthly" &&
                item.yearMonth === statementMonth;
              const profit = item.earnedProfit ?? item.netProfit;
              const hasActivity =
                item.activeDaysCount > 0 ||
                item.hasUdhariActivity ||
                profit !== 0;
              return (
                <button
                  key={item.yearMonth}
                  type="button"
                  onClick={() => {
                    onSelectStatementMonth(item.yearMonth);
                    setPeriodOpen(false);
                  }}
                  className={cn(
                    "flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors",
                    isSelected
                      ? "bg-primary-soft font-medium text-primary"
                      : "font-normal text-body-ink hover:bg-muted hover:text-foreground"
                  )}
                >
                  <span className="truncate">{item.shortLabel}</span>
                  {hasActivity ? (
                    <span
                      className={cn(
                        "num-tabular shrink-0 font-medium",
                        profit >= 0 ? "text-income" : "text-expense"
                      )}
                    >
                      {formatINR(profit, { signed: true })}
                    </span>
                  ) : (
                    <span className="shrink-0 text-xs text-muted-foreground">
                      No entries
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <Separator className="my-1.5" />

          <div className="flex flex-col gap-2 px-1 pt-0.5">
            <button
              type="button"
              onClick={() => setCustomExpanded((prev) => !prev)}
              className="flex items-center justify-between py-1 text-left text-xs font-medium text-body-ink hover:text-foreground"
            >
              <span>Custom date range</span>
              <ChevronDown
                strokeWidth={1.6}
                className={cn(
                  "size-3.5 text-muted-foreground transition-transform",
                  customExpanded && "rotate-180"
                )}
              />
            </button>

            {customExpanded && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!draftStart || !draftEnd) return;
                  const s = draftStart <= draftEnd ? draftStart : draftEnd;
                  const end = draftStart <= draftEnd ? draftEnd : draftStart;
                  onSelectCustomRange(s, end);
                  setPeriodOpen(false);
                }}
                className="flex flex-col gap-2 pb-1"
              >
                <div className="grid grid-cols-2 gap-1.5">
                  <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                    <span>From</span>
                    <Input
                      type="date"
                      value={draftStart}
                      onChange={(e) => setDraftStart(e.target.value)}
                      aria-label="Custom start date"
                      className="h-8 bg-card px-2 text-xs"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                    <span>To</span>
                    <Input
                      type="date"
                      value={draftEnd}
                      onChange={(e) => setDraftEnd(e.target.value)}
                      aria-label="Custom end date"
                      className="h-8 bg-card px-2 text-xs"
                    />
                  </label>
                </div>
                <Button
                  type="submit"
                  size="sm"
                  disabled={!draftStart || !draftEnd}
                  className="h-8 w-full text-xs"
                >
                  Apply range
                </Button>
              </form>
            )}
          </div>
        </PopoverContent>
      </Popover>

      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label="Next month"
        onClick={() => onShiftStatementMonth(1)}
        className="h-8 w-8 rounded-l-none text-muted-foreground hover:text-foreground"
      >
        <ChevronRight strokeWidth={1.6} />
      </Button>
    </div>
  );

  return (
    <header className="chrome-translucent no-print pt-safe sticky top-0 z-20 w-full border-b border-border bg-card/85 backdrop-blur-md dark:bg-card/85">
      <div className="flex h-14 w-full items-center justify-between gap-2 px-4 sm:gap-3 sm:px-6">
        <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2">
          {/* Mobile menu button — sync dot shown ONLY on cloud error/offline */}
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Open menu and days"
            onClick={onOpenMobileSidebar}
            className="relative h-10 w-10 shrink-0 text-foreground md:hidden"
          >
            <Menu className="size-[18px]" strokeWidth={1.6} />
            {showMobileSyncDot && (
              <span
                className={cn(
                  "absolute top-2 right-2 size-1.5 rounded-full ring-2 ring-background",
                  syncDotClass
                )}
                aria-hidden="true"
              />
            )}
          </Button>

          {demoMode && (
            <span
              title="Demo mode — sample data only. The live ledger is untouched."
              className="hidden h-6 shrink-0 items-center gap-1 rounded-full bg-warning-soft px-2 text-[10px] font-semibold tracking-wide text-warning uppercase md:inline-flex"
            >
              <FlaskConical className="size-3" strokeWidth={1.8} />
              Demo
            </span>
          )}

          {activeView === "daily" || activeView === "udhari" ? (
            <>
              <div className="relative hidden w-full max-w-80 sm:block">
                <Search
                  strokeWidth={1.6}
                  className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  value={search}
                  onChange={(e) => onSearchChange(e.target.value)}
                  placeholder={searchPlaceholder}
                  aria-label={searchAriaLabel}
                  className="h-8 border-transparent bg-muted/65 pr-8 pl-8 text-[13px] placeholder:text-muted-foreground hover:bg-muted focus-visible:border-primary focus-visible:bg-card focus-visible:ring-2 focus-visible:ring-primary/25"
                />
                {search && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => onSearchChange("")}
                    className="absolute top-1/2 right-2 -translate-y-1/2 rounded-[6px] p-0.5 text-muted-foreground hover:text-foreground"
                  >
                    <X className="size-3.5" strokeWidth={1.6} />
                  </button>
                )}
              </div>

              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Toggle search"
                aria-expanded={mobileSearchOpen || Boolean(search)}
                onClick={() => {
                  const next = !(mobileSearchOpen || Boolean(search));
                  setMobileSearchOpen(next);
                  if (next) {
                    requestAnimationFrame(() =>
                      mobileSearchInputRef.current?.focus()
                    );
                  }
                }}
                className={cn(
                  "relative h-10 w-10 shrink-0 sm:hidden",
                  mobileSearchOpen || search
                    ? "bg-primary-soft text-primary"
                    : "text-muted-foreground"
                )}
              >
                <Search className="size-[18px]" strokeWidth={1.6} />
                {search && (
                  <span
                    className="absolute top-2 right-2 size-1.5 rounded-full bg-income"
                    aria-hidden="true"
                  />
                )}
              </Button>
            </>
          ) : activeView === "assistant" ? (
            <div className="flex min-w-0 items-center gap-2">
              <span className="hidden shrink-0 truncate text-[11px] font-medium text-muted-foreground sm:inline">
                Rashmi Products /
              </span>
              <span className="truncate text-[13px] font-semibold tracking-[-0.01em] text-foreground">
                Assistant
              </span>
              <span className="marathi-cue hidden shrink-0 items-baseline gap-1 text-[11px] font-medium text-muted-foreground sm:inline-flex">
                <span aria-hidden="true">·</span>
                <span>सहाय्यक</span>
              </span>
            </div>
          ) : activeView === "preorders" ? (
            <div className="flex min-w-0 items-center gap-2">
              <span className="hidden shrink-0 truncate text-[11px] font-medium text-muted-foreground sm:inline">
                Rashmi Products /
              </span>
              <span className="truncate text-[13px] font-semibold tracking-[-0.01em] text-foreground">
                Pre-Orders
              </span>
              <span className="marathi-cue hidden shrink-0 items-baseline gap-1 text-[11px] font-medium text-muted-foreground sm:inline-flex">
                <span aria-hidden="true">·</span>
                <span>आगाऊ ऑर्डर</span>
              </span>
            </div>
          ) : (
            <div className="flex min-w-0 items-center gap-2">
              <span className="hidden shrink-0 truncate text-[11px] font-medium text-muted-foreground sm:inline">
                Rashmi Products /
              </span>
              <span className="truncate text-[13px] font-semibold tracking-[-0.01em] text-foreground">
                <span className="sm:hidden">Statements</span>
                <span className="hidden sm:inline">Financial Statements</span>
              </span>
              {/* Quiet inline status: the tinted pill competed with the
                  period stepper and actions. It returns at sm, where the row
                  has room; below sm the page header carries the status. */}
              <span className="hidden shrink-0 items-baseline gap-1 text-[11px] font-medium text-muted-foreground sm:inline-flex">
                <span aria-hidden="true">·</span>
                <span>{statusLabel}</span>
              </span>
            </div>
          )}
        </div>

        {(activeView === "daily") && (
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {/* Mobile Web active-profile pill (desktop uses the sidebar pill).
                Hidden on phones: the mobile sidebar drawer owns profile
                switching, keeping the Cashbook header from crowding the date
                stepper and search button. */}
            <div className="hidden sm:block">
              <ProfileMenu variant="topbar" />
            </div>
            <div className="flex items-center rounded-lg border bg-card">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Previous day"
                onClick={() => onShiftDate(-1)}
                className="h-10 w-10 rounded-r-none text-muted-foreground hover:text-foreground sm:h-8 sm:w-8"
              >
                <ChevronLeft strokeWidth={1.6} />
              </Button>

              <Popover open={dateOpen} onOpenChange={setDateOpen}>
                <PopoverTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-10 rounded-none px-2 text-sm font-medium text-foreground sm:h-8 sm:px-2.5 sm:text-[13px]"
                    >
                      <CalendarDays
                        data-icon="inline-start"
                        strokeWidth={1.6}
                        className="text-muted-foreground"
                      />
                      {!todayISO ? (
                        <span>Today</span>
                      ) : (
                        <span>{formatShortDate(selectedDate)}</span>
                      )}
                    </Button>
                  }
                />
                <PopoverContent align="end" className="w-64 p-3">
                  <PopoverHeader>
                    <PopoverTitle className="text-xs font-semibold">
                      Jump to Date
                    </PopoverTitle>
                  </PopoverHeader>
                  <div className="flex items-center gap-2">
                    <Input
                      type="date"
                      value={selectedDate}
                      max={todayISO || undefined}
                      onChange={(e) => {
                        if (e.target.value) {
                          onSelectDate(
                            todayISO && e.target.value > todayISO
                              ? todayISO
                              : e.target.value
                          );
                          setDateOpen(false);
                        }
                      }}
                      aria-label="Choose date"
                    />
                    {todayISO && selectedDate !== todayISO && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          onSelectDate(todayISO);
                          setDateOpen(false);
                        }}
                      >
                        Today
                      </Button>
                    )}
                  </div>
                </PopoverContent>
              </Popover>

              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Next day"
                title={
                  todayISO && selectedDate >= todayISO
                    ? "Already on the latest day"
                    : "Next day"
                }
                disabled={Boolean(todayISO) && selectedDate >= todayISO}
                onClick={() => onShiftDate(1)}
                className="h-10 w-10 rounded-l-none text-muted-foreground hover:text-foreground sm:h-8 sm:w-8"
              >
                <ChevronRight strokeWidth={1.6} />
              </Button>
            </div>

            {todayISO && selectedDate !== todayISO && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onSelectDate(todayISO)}
                className="hidden h-8 px-2.5 text-xs font-medium text-body-ink hover:bg-surface-warm hover:text-foreground lg:inline-flex"
              >
                Today
              </Button>
            )}

            {activeView === "daily" && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onOpenReconcile}
                aria-label="Drawer adjustments"
                title={
                  hasCashShortfall
                    ? "Cash shortfall — set opening cash or add float"
                    : "Drawer adjustments"
                }
                className="hidden h-8 shrink-0 px-2.5 text-xs font-medium text-body-ink hover:bg-surface-warm hover:text-foreground sm:inline-flex"
              >
                <SlidersHorizontal
                  data-icon="inline-start"
                  strokeWidth={1.6}
                  className="text-muted-foreground"
                />
                <span className="hidden sm:inline">Adjust</span>
              </Button>
            )}
          </div>
        )}

        {activeView === "statements" && (
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <div className="hidden sm:block">{renderPeriodPicker(false)}</div>

            {canPrint && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  if (!statementIsEmpty) window.print();
                }}
                aria-label="Print or save as PDF"
                title="Print or save as PDF (A4)"
                aria-disabled={statementIsEmpty || undefined}
                className={cn(
                  "hidden h-8 px-2 text-xs font-medium text-body-ink hover:bg-surface-warm hover:text-foreground sm:inline-flex sm:px-2.5",
                  statementIsEmpty && "opacity-50"
                )}
              >
                <Printer
                  data-icon="inline-start"
                  strokeWidth={1.6}
                  className="text-muted-foreground"
                />
                <span>PDF</span>
              </Button>
            )}

            {canExportCSV && onExportStatementCSV && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  if (!statementIsEmpty) onExportStatementCSV();
                }}
                aria-label="Export full statement as CSV (all channels)"
                aria-disabled={statementIsEmpty || undefined}
                title="Exports every channel — cash and UPI — regardless of the on-screen scope"
                className={cn(
                  "hidden h-8 px-2 text-xs font-medium text-body-ink hover:bg-surface-warm hover:text-foreground sm:inline-flex sm:px-2.5",
                  statementIsEmpty && "opacity-50"
                )}
              >
                <Download
                  data-icon="inline-start"
                  strokeWidth={1.6}
                  className="text-muted-foreground"
                />
                <span>CSV</span>
              </Button>
            )}

            {(canPrint || (canExportCSV && onExportStatementCSV)) && (
              <Popover open={mobileExportOpen} onOpenChange={setMobileExportOpen}>
                <PopoverTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Statement export options"
                      className="size-10 shrink-0 text-body-ink hover:bg-surface-warm hover:text-foreground sm:hidden"
                    >
                      <MoreHorizontal
                        className="size-[18px]"
                        strokeWidth={1.6}
                      />
                    </Button>
                  }
                />
                <PopoverContent align="end" className="w-56 p-1.5">
                  {canPrint && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileExportOpen(false);
                        if (!statementIsEmpty) window.print();
                      }}
                      aria-disabled={statementIsEmpty || undefined}
                      className={cn(
                        "flex min-h-[44px] w-full items-center gap-2.5 rounded-md px-2.5 text-left text-[13px] font-medium text-foreground transition-colors hover:bg-surface-warm",
                        statementIsEmpty && "opacity-50"
                      )}
                    >
                      <Printer
                        className="size-4 shrink-0 text-muted-foreground"
                        strokeWidth={1.6}
                        aria-hidden="true"
                      />
                      <span>Print / Save PDF</span>
                    </button>
                  )}
                  {canExportCSV && onExportStatementCSV && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileExportOpen(false);
                        if (!statementIsEmpty) onExportStatementCSV();
                      }}
                      aria-disabled={statementIsEmpty || undefined}
                      className={cn(
                        "flex min-h-[44px] w-full items-center gap-2.5 rounded-md px-2.5 text-left text-[13px] font-medium text-foreground transition-colors hover:bg-surface-warm",
                        statementIsEmpty && "opacity-50"
                      )}
                    >
                      <Download
                        className="size-4 shrink-0 text-muted-foreground"
                        strokeWidth={1.6}
                        aria-hidden="true"
                      />
                      <span>Export CSV</span>
                    </button>
                  )}
                </PopoverContent>
              </Popover>
            )}
          </div>
        )}

        {/* Mobile quick sync tap target on Udhari / Pre-Orders / Statements when syncing/offline */}
        {(activeView === "assistant" ||
          activeView === "udhari" ||
          activeView === "preorders" ||
          activeView === "statements") &&
          pendingSyncCount > 0 && (
            <button
              type="button"
              onClick={onManualSync}
              className="text-xs font-medium text-udhari md:hidden"
            >
              Sync ({pendingSyncCount})
            </button>
          )}

        {activeView === "preorders" && onOpenNewPreOrder && (
          <Button
            type="button"
            size="sm"
            onClick={onOpenNewPreOrder}
            aria-label="New Pre-Order"
            className="hidden h-10 shrink-0 items-center gap-1 px-2 text-xs font-semibold sm:inline-flex sm:px-3"
          >
            <Plus data-icon="inline-start" strokeWidth={1.6} />
            <span className="hidden sm:inline">New Pre-Order</span>
            <span className="sm:hidden">New</span>
          </Button>
        )}

        {/* UPI entry — one tap from Udhari / Statements. The Daily Cashbook
            now logs Cash and UPI inline in its own composer, so this chip is
            hidden there (it would be a second, competing entry point) and stays
            a quiet primary-tinted, 40px target on the two views that have no
            composer. `Alt+2` still opens the sheet everywhere. */}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onOpenOnlineEntry}
          aria-label="Add online / bank entry (UPI)"
          title="Add online / bank entry (UPI)"
          className={cn(
            "h-10 shrink-0 items-center justify-center gap-1 rounded-lg bg-primary-soft px-1.5 text-xs font-semibold text-primary hover:bg-primary-soft/75 hover:text-primary",
            "sm:gap-1.5 sm:px-2.5",
            activeView === "daily" || activeView === "assistant"
              ? "hidden"
              : "inline-flex"
          )}
        >
          {/* An inline "+" at every width. A landmark glyph alone reads as the
              "bank view" noun, and a corner dot read as a notification; the
              leading plus names the action, and "UPI" joins it at sm where
              there is room for the word. */}
          <span
            aria-hidden="true"
            className="text-[15px] leading-none font-semibold text-primary"
          >
            +
          </span>
          <Landmark strokeWidth={1.6} className="text-primary" />
          <span className="hidden sm:inline">UPI</span>
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={toggleTheme}
          aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
          className="size-10 shrink-0 text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring md:hidden"
        >
          <Moon className="size-[18px] dark:hidden" strokeWidth={1.6} />
          <Sun className="hidden size-[18px] dark:block" strokeWidth={1.6} />
        </Button>
      </div>

      {/* Mobile demo banner — the header pill is desktop-only */}
      {demoMode && (
        <div className="flex items-center justify-center gap-1.5 border-t border-warning/20 bg-warning-soft px-4 py-1 text-[11px] font-medium text-warning md:hidden">
          <FlaskConical className="size-3 shrink-0" strokeWidth={1.8} />
          <span>Demo mode · sample data only — live ledger untouched</span>
        </div>
      )}

      {/* Mobile Expandable Search Row */}
      {(activeView === "daily" || activeView === "udhari") &&
        (mobileSearchOpen || Boolean(search)) && (
          <div className="border-t border-border px-4 py-2 sm:hidden">
            <div className="relative">
              <Search
                strokeWidth={1.6}
                className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                ref={mobileSearchInputRef}
                value={search}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder={searchPlaceholder}
                aria-label={searchAriaLabel}
                className="h-11 bg-card pr-8 pl-8 text-base sm:h-9 sm:text-sm"
              />
              <button
                type="button"
                aria-label="Close search"
                onClick={() => {
                  onSearchChange("");
                  setMobileSearchOpen(false);
                }}
                className="absolute top-1/2 right-2 -translate-y-1/2 rounded-[6px] p-1 text-muted-foreground hover:text-foreground"
              >
                <X className="size-3.5" strokeWidth={1.6} />
              </button>
            </div>
          </div>
        )}

      {/* Mobile Statements Period Stepper Row */}
      {activeView === "statements" && (
        <div className="border-t border-border px-4 py-2 sm:hidden">
          {renderPeriodPicker(true)}
        </div>
      )}
    </header>
  );
}
