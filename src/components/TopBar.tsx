"use client";

import * as React from "react";
import {
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cloud,
  CloudOff,
  Menu,
  Printer,
  RefreshCw,
  Search,
  SlidersHorizontal,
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
import {
  formatCompactRangeLabel,
  formatDisplayDate,
  formatINR,
  formatMonthShort,
  formatMonthYear,
  formatShortDate,
  getCurrentYearMonth,
} from "@/lib/format";
import { type AppView } from "@/components/AppSidebar";
import {
  type AvailableMonthSummary,
  type MonthlyStatement,
} from "@/types/ledger";
import { type SyncStatus } from "@/types/sync";

interface TopBarProps {
  activeView: AppView;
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
  pendingSyncCount: number;
  onManualSync: () => void;
  onOpenMobileSidebar: () => void;
  onSelectDate: (date: string) => void;
  onShiftDate: (delta: number) => void;
  onOpenReconcile: () => void;
  onSelectStatementMonth: (yearMonth: string) => void;
  onShiftStatementMonth: (delta: number) => void;
  onSelectCustomRange: (startDate: string, endDate: string) => void;
}

export function TopBar({
  activeView,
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
  pendingSyncCount,
  onManualSync,
  onOpenMobileSidebar,
  onSelectDate,
  onShiftDate,
  onOpenReconcile,
  onSelectStatementMonth,
  onShiftStatementMonth,
  onSelectCustomRange,
}: TopBarProps) {
  const [dateOpen, setDateOpen] = React.useState(false);
  const [periodOpen, setPeriodOpen] = React.useState(false);
  const [customExpanded, setCustomExpanded] = React.useState(false);
  const [draftStart, setDraftStart] = React.useState(customStart);
  const [draftEnd, setDraftEnd] = React.useState(customEnd);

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

  const statusMeta =
    statementStatus === "mtd"
      ? { label: "MTD", className: "bg-income-soft text-income" }
      : statementStatus === "custom"
        ? { label: "Custom", className: "bg-muted text-muted-foreground" }
        : statementStatus === "upcoming"
          ? { label: "Upcoming", className: "bg-muted text-muted-foreground" }
          : { label: "Closed", className: "bg-muted text-muted-foreground" };

  return (
    <header className="no-print sticky top-0 z-20 flex h-14 w-full items-center justify-between gap-3 border-b border-border bg-background/90 px-4 backdrop-blur-sm sm:px-6">
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Open navigation menu"
          onClick={onOpenMobileSidebar}
          className="md:hidden"
        >
          <Menu />
        </Button>

        {activeView === "daily" ||
        activeView === "online" ||
        activeView === "udhari" ? (
          <div className="relative w-full max-w-80">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={
                activeView === "udhari"
                  ? "Search customer or product..."
                  : activeView === "online"
                    ? "Search UPI party, note, amount..."
                    : "Search party, note, amount..."
              }
              aria-label={
                activeView === "udhari"
                  ? "Search udhari customers or products"
                  : activeView === "online"
                    ? "Search online UPI entries"
                    : "Search ledger entries"
              }
              className="h-[34px] border-border/90 bg-card pl-8 text-xs shadow-2xs placeholder:text-muted-foreground focus-visible:border-foreground/50"
            />
          </div>
        ) : (
          <div className="flex items-center gap-2.5 truncate">
            <h1 className="truncate text-base font-semibold tracking-tight text-foreground">
              Monthly Statement
            </h1>
            <span
              className={cn(
                "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium",
                statusMeta.className
              )}
            >
              {statusMeta.label}
            </span>
          </div>
        )}
      </div>

      {(activeView === "daily" || activeView === "online") && (
        <div className="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={
              syncStatus === "syncing"
                ? "Syncing ledger"
                : pendingSyncCount > 0
                  ? `Sync now (${pendingSyncCount} pending)`
                  : "Sync ledger now"
            }
            onClick={onManualSync}
            className="relative md:hidden"
          >
            {syncStatus === "syncing" ? (
              <RefreshCw className="size-3.5 animate-spin text-muted-foreground" />
            ) : syncStatus === "offline" || syncStatus === "error" || pendingSyncCount > 0 ? (
              <CloudOff
                className={cn(
                  "size-3.5",
                  syncStatus === "error" ? "text-expense" : "text-udhari"
                )}
              />
            ) : (
              <Cloud className="size-3.5 text-income" />
            )}
          </Button>
          <div className="flex items-center rounded-lg border border-border bg-card shadow-2xs">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Previous day"
              onClick={() => onShiftDate(-1)}
              className="rounded-r-none text-muted-foreground hover:text-foreground"
            >
              <ChevronLeft />
            </Button>

            <Popover open={dateOpen} onOpenChange={setDateOpen}>
              <PopoverTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 rounded-none px-2 text-xs font-medium text-foreground sm:px-2.5 sm:text-[13px]"
                  >
                    <CalendarDays data-icon="inline-start" />
                    {!todayISO ? (
                      <span>Today</span>
                    ) : (
                      <>
                        <span className="sm:hidden">
                          {formatShortDate(selectedDate)}
                        </span>
                        <span className="hidden sm:inline">
                          {formatDisplayDate(selectedDate)}
                        </span>
                      </>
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
                    onChange={(e) => {
                      if (e.target.value) {
                        onSelectDate(e.target.value);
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
              onClick={() => onShiftDate(1)}
              className="rounded-l-none text-muted-foreground hover:text-foreground"
            >
              <ChevronRight />
            </Button>
          </div>

          {todayISO && selectedDate !== todayISO && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onSelectDate(todayISO)}
              className="hidden h-8 text-xs font-medium text-muted-foreground hover:text-foreground lg:inline-flex"
            >
              Today
            </Button>
          )}

          {activeView === "daily" && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onOpenReconcile}
              aria-label="Drawer adjustments"
              className="h-8 px-2 text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              <SlidersHorizontal data-icon="inline-start" />
              <span className="hidden sm:inline">Adjust</span>
              {hasCashShortfall && (
                <span
                  className="ml-1 size-1.5 rounded-full bg-expense"
                  aria-hidden="true"
                />
              )}
            </Button>
          )}
        </div>
      )}

      {activeView === "statements" && (
        <div className="flex shrink-0 items-center gap-2">
          <div className="flex items-center rounded-lg border border-border bg-card shadow-2xs">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Previous month"
              onClick={() => onShiftStatementMonth(-1)}
              className="rounded-r-none text-muted-foreground hover:text-foreground"
            >
              <ChevronLeft />
            </Button>

            <Popover open={periodOpen} onOpenChange={handlePeriodOpenChange}>
              <PopoverTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label="Choose statement period"
                    className="h-7 rounded-none px-2 text-xs font-medium text-foreground sm:px-2.5 sm:text-[13px]"
                  >
                    <CalendarDays data-icon="inline-start" />
                    {statementMode === "monthly" ? (
                      <>
                        <span className="sm:hidden">
                          {formatMonthShort(statementMonth)}
                        </span>
                        <span className="hidden sm:inline">
                          {formatMonthYear(statementMonth)}
                        </span>
                      </>
                    ) : (
                      <span className="num-tabular">
                        {formatCompactRangeLabel(customStart, customEnd)}
                      </span>
                    )}
                    <ChevronDown
                      data-icon="inline-end"
                      className="text-muted-foreground"
                    />
                  </Button>
                }
              />
              <PopoverContent align="end" className="w-72 p-2.5">
                <div className="flex items-center justify-between gap-2 px-1 pb-1">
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
                      className="text-[11px] font-medium text-income hover:underline"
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
                    return (
                      <button
                        key={item.yearMonth}
                        type="button"
                        onClick={() => {
                          onSelectStatementMonth(item.yearMonth);
                          setPeriodOpen(false);
                        }}
                        className={cn(
                          "flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors",
                          isSelected
                            ? "bg-muted font-semibold text-foreground"
                            : "text-body-ink hover:bg-muted/60 hover:text-foreground"
                        )}
                      >
                        <span className="truncate">{item.shortLabel}</span>
                        {item.activeDaysCount > 0 ? (
                          <span
                            className={cn(
                              "num-tabular shrink-0 font-medium",
                              item.netProfit >= 0
                                ? "text-income"
                                : "text-expense"
                            )}
                          >
                            {formatINR(item.netProfit, { signed: true })}
                          </span>
                        ) : (
                          <span className="shrink-0 text-[11px] text-muted-foreground">
                            No entries
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                <Separator className="my-1" />

                <div className="flex flex-col gap-2 px-1 pt-0.5">
                  <button
                    type="button"
                    onClick={() => setCustomExpanded((prev) => !prev)}
                    className="flex items-center justify-between py-1 text-left text-xs font-medium text-body-ink hover:text-foreground"
                  >
                    <span>Custom date range</span>
                    <ChevronDown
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
                        <label className="flex flex-col gap-1 text-[11px] text-muted-foreground">
                          <span>From</span>
                          <Input
                            type="date"
                            value={draftStart}
                            onChange={(e) => setDraftStart(e.target.value)}
                            aria-label="Custom start date"
                            className="h-8 bg-card px-2 text-xs"
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-[11px] text-muted-foreground">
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
                        className="h-7 w-full text-xs"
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
              className="rounded-l-none text-muted-foreground hover:text-foreground"
            >
              <ChevronRight />
            </Button>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => window.print()}
            className="h-8 border-border bg-card text-xs font-medium text-foreground shadow-2xs"
          >
            <Printer data-icon="inline-start" />
            <span>Print</span>
          </Button>
        </div>
      )}
    </header>
  );
}
