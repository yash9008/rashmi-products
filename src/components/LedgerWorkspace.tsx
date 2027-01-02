"use client";

import * as React from "react";
import { Plus } from "lucide-react";
import { cn } from "cn";
import { MobileCashbookEntrySheet } from "@/components/MobileCashbookEntrySheet";
import { useProfileControls } from "@/components/Profiles";
import {
  SlidingThumb,
  useSlidingThumb,
} from "@/components/ui/sliding-segmented";
import {
  ChannelBadge,
  ChannelToggle,
  IncomeModeToggle,
  PartyChannelContext,
  PaymentModeToggle,
  usePartyChannelControls,
} from "@/components/cashbook/controls";
import { CreditGivenTodayBand } from "@/components/cashbook/CreditGivenTodayBand";
import { useLedgerRowEditor } from "@/components/cashbook/EntryRowParts";
import { LedgerTableView } from "@/components/cashbook/LedgerTableView";
import { MobileActivityFeed } from "@/components/cashbook/MobileActivityFeed";
import { SplitLedgerColumn } from "@/components/cashbook/SplitLedgerColumn";
import {
  useIsSmUp,
  type IncomeMode,
  type LedgerViewMode,
  type LedgerWorkspaceProps,
  type MobileColumnTab,
  type ModeFilter,
  type TypeFilter,
} from "@/components/cashbook/types";
import { matchesPersonFilter } from "@/lib/cashbook-people-rail";
import { getDefaultEntryLabel } from "@/lib/format";
import {
  UNASSIGNED_PERSON_KEY,
  groupEntriesByPerson,
} from "@/lib/person-groups";
import {
  computeUdhariPaymentMonthAttributions,
  groupDayUdhariOrders,
} from "@/lib/udhari";
import { type EntryType } from "@/types/ledger";

export {
  ChannelBadge,
  ChannelToggle,
  IncomeModeToggle,
  PartyChannelContext,
  PaymentModeToggle,
  usePartyChannelControls,
};
export type { IncomeMode, LedgerViewMode, ModeFilter };

export function LedgerWorkspace({
  entries,
  fixedMode,
  modeFilter: modeFilterProp = "all",
  onModeFilterChange,
  inset = true,
  viewMode,
  onViewModeChange,
  search,
  onClearSearch,
  onFilteredCountChange,
  totalIncome,
  totalExpenses,
  incomeSuggestions,
  expenseSuggestions,
  incomeQuickPick,
  expenseQuickPick,
  dayUdhariOrders,
  pendingUdhariByCustomer,
  incomeInputRef,
  expenseInputRef,
  products = [],
  partyRates,
  allDays,
  allUdhariOrders,
  udhariPayments = [],
  selectedDate,
  udhariBillingCycles,
  onAddUdhariOrders,
  onOpenShopRates,
  onAddEntry,
  onAddSplitExpense,
  onUpdateEntry,
  onDeleteEntry,
  onOpenUdhariDrawer,
  onDeleteUdhariOrder,
  onOpenCustomerUdhari,
  personFilter = null,
  onClearPersonFilter,
  desktopLeftRail,
}: LedgerWorkspaceProps) {
  const [mobileColumn, setMobileColumn] = React.useState<MobileColumnTab>("income");
  const [mobileScope, setMobileScope] = React.useState<
    "all" | "income" | "expense"
  >("all");
  const [mobileGroupMode, setMobileGroupMode] = React.useState<
    "person" | "flat"
  >("person");
  const [desktopGroupMode, setDesktopGroupMode] = React.useState<
    "person" | "flat"
  >("person");
  const [mobileExpandedId, setMobileExpandedId] = React.useState<string | null>(
    null
  );
  const [tableExpandedId, setTableExpandedId] = React.useState<string | null>(
    null
  );
  const [mobileSheet, setMobileSheet] = React.useState<{
    open: boolean;
    type: EntryType;
  }>({ open: false, type: "income" });
  const isSmUp = useIsSmUp();
  const { profiles } = useProfileControls();
  const isUnassignedPersonFilter = personFilter === UNASSIGNED_PERSON_KEY;
  const personFilterName = React.useMemo(() => {
    if (!personFilter) return null;
    if (personFilter === UNASSIGNED_PERSON_KEY) return "Direct / Unassigned";
    return (
      profiles.find((profile) => profile.id === personFilter)?.name ?? personFilter
    );
  }, [personFilter, profiles]);
  // The channel filter is owned by the page (its control lives in the KPI title
  // row, and it resets to `All` on a date switch there). This component only
  // reads it and reports changes back.
  const modeFilter = modeFilterProp;
  const setModeFilter = React.useCallback(
    (next: ModeFilter) => {
      onModeFilterChange?.(next);
    },
    [onModeFilterChange]
  );
  const [typeFilter, setTypeFilter] = React.useState<TypeFilter>("all");
  const [tableAddType, setTableAddType] = React.useState<EntryType>("income");


  const { partyChannels, udhariPartyKeys } = usePartyChannelControls();

  // Rolled-up same-party groups the user has opened. Keys include the first
  // entry id so expansions never leak across dates, channels, or tabs.
  const [expandedGroups, setExpandedGroups] = React.useState<Set<string>>(
    () => new Set()
  );
  // Track newly added entries for this day so ONLY freshly added rows animate in
  // (never existing rows on initial paint, date change, or filter toggle).
  const [entryAnimState, setEntryAnimState] = React.useState<{
    date: string;
    seenIds: Set<string>;
    newIds: Set<string>;
  }>(() => ({
    date: selectedDate,
    seenIds: new Set(entries.map((entry) => entry.id)),
    newIds: new Set(),
  }));

  if (entryAnimState.date !== selectedDate) {
    setEntryAnimState({
      date: selectedDate,
      seenIds: new Set(entries.map((entry) => entry.id)),
      newIds: new Set(),
    });
  } else {
    const missing = entries.filter(
      (entry) => !entryAnimState.seenIds.has(entry.id)
    );
    if (missing.length > 0) {
      const nextSeen = new Set(entryAnimState.seenIds);
      const nextNew = new Set<string>();
      for (const entry of missing) {
        nextSeen.add(entry.id);
        nextNew.add(entry.id);
      }
      setEntryAnimState({
        date: selectedDate,
        seenIds: nextSeen,
        newIds: nextNew,
      });
    }
  }
  const newEntryIds =
    entryAnimState.date === selectedDate ? entryAnimState.newIds : null;

  const smTabTrackRef = React.useRef<HTMLDivElement>(null);
  const smActiveTab =
    viewMode === "table"
      ? "table"
      : mobileColumn === "expense"
        ? "expense"
        : "income";
  const smTabThumb = useSlidingThumb(smTabTrackRef, smActiveTab);

  const phoneTabTrackRef = React.useRef<HTMLDivElement>(null);
  const phoneActiveTab = viewMode === "table" ? "table" : mobileScope;
  const phoneTabThumb = useSlidingThumb(phoneTabTrackRef, phoneActiveTab);

  // Expanded customer groups (and branch buckets inside them) in the Credit
  // given today band; reset whenever the viewed date changes.
  const [expandedCreditKeys, setExpandedCreditKeys] = React.useState<
    Set<string>
  >(() => new Set());
  const [expandedCreditBranchKeys, setExpandedCreditBranchKeys] =
    React.useState<Set<string>>(() => new Set());
  const [expandedCreditDate, setExpandedCreditDate] =
    React.useState(selectedDate);
  if (expandedCreditDate !== selectedDate) {
    setExpandedCreditDate(selectedDate);
    setExpandedCreditKeys(new Set());
    setExpandedCreditBranchKeys(new Set());
  }

  const toggleExpandedGroup = React.useCallback((key: string) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const effectiveModeFilter: ModeFilter = fixedMode ?? modeFilter;

  const udhariPaymentAttributions = React.useMemo(
    () =>
      computeUdhariPaymentMonthAttributions(
        allUdhariOrders ?? [],
        udhariPayments
      ),
    [allUdhariOrders, udhariPayments]
  );


  const filteredEntries = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((entry) => {
      if (effectiveModeFilter !== "all" && entry.mode !== effectiveModeFilter) {
        return false;
      }
      if (!matchesPersonFilter(entry, personFilter)) {
        return false;
      }
      if (!q) return true;
      const fallback = getDefaultEntryLabel(entry.type, entry.mode).toLowerCase();
      return (
        entry.party.toLowerCase().includes(q) ||
        (entry.note?.toLowerCase().includes(q) ?? false) ||
        fallback.includes(q) ||
        String(entry.amount).includes(q)
      );
    });
  }, [entries, effectiveModeFilter, personFilter, search]);

  // Toolbar counts follow the same mode + search scope as the rows, before the
  // table's own type filter narrows them further.
  const filteredCount = filteredEntries.length;
  const filteredIncomeCount = React.useMemo(
      () => filteredEntries.filter((e) => e.type === "income").length,
      [filteredEntries]
    );
  const filteredExpenseCount = React.useMemo(
      () => filteredEntries.filter((e) => e.type === "expense").length,
      [filteredEntries]
    );



  // The table's type filter narrows the ROWS and the footer together: a footer
  // that printed the whole day's Expense total under an `Income` filter made
  // the columns contradict each other. The excluded column now prints "—"
  // instead of a ₹0 that would look like a real, matched zero.
  const visibleEntries = React.useMemo(
    () =>
      viewMode === "table" && typeFilter !== "all"
        ? filteredEntries.filter((entry) => entry.type === typeFilter)
        : filteredEntries,
    [filteredEntries, typeFilter, viewMode]
  );

  const visibleCount = visibleEntries.length;

  const visibleIncomeTotal = React.useMemo(
    () =>
      Math.round(
        visibleEntries
          .filter((entry) => entry.type === "income")
          .reduce((sum, entry) => sum + entry.amount, 0) * 100
      ) / 100,
    [visibleEntries]
  );

  const visibleExpenseTotal = React.useMemo(
    () =>
      Math.round(
        visibleEntries
          .filter((entry) => entry.type === "expense")
          .reduce((sum, entry) => sum + entry.amount, 0) * 100
      ) / 100,
    [visibleEntries]
  );


  // Tell a caption above the sheet how many rows survived the filters.
  React.useEffect(() => {
    onFilteredCountChange?.(visibleCount);
  }, [onFilteredCountChange, visibleCount]);

  const incomeEntries = React.useMemo(
    () => filteredEntries.filter((e) => e.type === "income"),
    [filteredEntries]
  );

  const expenseEntries = React.useMemo(
    () => filteredEntries.filter((e) => e.type === "expense"),
    [filteredEntries]
  );

  // Phone Slice-Flow activity feed scope: All rows or a single direction.
  const mobileFeedEntries = React.useMemo(
    () =>
      mobileScope === "income"
        ? incomeEntries
        : mobileScope === "expense"
          ? expenseEntries
          : filteredEntries,
    [mobileScope, filteredEntries, incomeEntries, expenseEntries]
  );

  // Phone `<sm` income/expense tabs default to person-grouped cards; `All`
  // stays a flat chronological feed and an active person scope stays flat so
  // the single person's header is never duplicated.
  const mobilePersonGroups = React.useMemo(() => {
    if (mobileScope !== "income" && mobileScope !== "expense") return [];
    return groupEntriesByPerson(mobileFeedEntries, profiles, mobileScope);
  }, [mobileFeedEntries, mobileScope, profiles]);

  const canGroupMobileFeed =
    !isSmUp &&
    !personFilter &&
    (mobileScope === "income" || mobileScope === "expense") &&
    mobileFeedEntries.length > 0;
  const showGroupedMobileFeed =
    canGroupMobileFeed && mobileGroupMode === "person";

  // Desktop (`lg:+`) split columns default to person-grouped bands; an active
  // single-person filter flattens automatically so the person header is never
  // duplicated.
  const desktopByPerson = desktopGroupMode === "person" && !personFilter;

  const isFiltered =
    (!fixedMode && modeFilter !== "all") ||
    Boolean(personFilter) ||
    search.trim().length > 0;

  const displayedIncomeTotal = React.useMemo(
    () =>
      isFiltered
        ? Math.round(
            incomeEntries.reduce((sum, e) => sum + e.amount, 0) * 100
          ) / 100
        : totalIncome,
    [isFiltered, incomeEntries, totalIncome]
  );

  const displayedExpenseTotal = React.useMemo(
    () =>
      isFiltered
        ? Math.round(
            expenseEntries.reduce((sum, e) => sum + e.amount, 0) * 100
          ) / 100
        : totalExpenses,
    [isFiltered, expenseEntries, totalExpenses]
  );

  // With a type filter on, the footer follows the rows it sits under (see
  // `visibleEntries`); with no filter it keeps the true day totals.
  const isTypeFiltered = viewMode === "table" && typeFilter !== "all";
  const tableIncomeTotal = isTypeFiltered
    ? visibleIncomeTotal
    : displayedIncomeTotal;
  const tableExpenseTotal = isTypeFiltered
    ? visibleExpenseTotal
    : displayedExpenseTotal;

  const filteredDayUdhariOrders = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return dayUdhariOrders;
    return dayUdhariOrders.filter(
      (o) =>
        o.customer.toLowerCase().includes(q) ||
        o.productName.toLowerCase().includes(q) ||
        (o.note?.toLowerCase().includes(q) ?? false) ||
        String(o.amount).includes(q)
    );
  }, [dayUdhariOrders, search]);

  const dayUdhariTotal = React.useMemo(
    () =>
      Math.round(
        filteredDayUdhariOrders.reduce((sum, o) => sum + o.amount, 0) * 100
      ) / 100,
    [filteredDayUdhariOrders]
  );

  const dayUdhariGroups = React.useMemo(
    () => groupDayUdhariOrders(filteredDayUdhariOrders),
    [filteredDayUdhariOrders]
  );

  const toggleCreditGroup = (key: string) => {
    setExpandedCreditKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleCreditBranch = (key: string) => {
    setExpandedCreditBranchKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };


  const editor = useLedgerRowEditor({
    entries,
    fixedMode,
    products,
    partyRates,
    allDays,
    allUdhariOrders,
    selectedDate,
    udhariPaymentAttributions,
    onUpdateEntry,
    onOpenShopRates,
  });
  const { startEditing } = editor;

  const handleTableFilterChange = (next: TypeFilter) => {
    setTypeFilter(next);
    if (next === "income" || next === "expense") {
      setTableAddType(next);
    }
  };

  const creditGivenBandNode = (
    <CreditGivenTodayBand
      effectiveModeFilter={effectiveModeFilter}
      filteredDayUdhariOrders={filteredDayUdhariOrders}
      dayUdhariGroups={dayUdhariGroups}
      dayUdhariTotal={dayUdhariTotal}
      expandedCreditKeys={expandedCreditKeys}
      expandedCreditBranchKeys={expandedCreditBranchKeys}
      udhariBillingCycles={udhariBillingCycles}
      onToggleCreditGroup={toggleCreditGroup}
      onToggleCreditBranch={toggleCreditBranch}
      onDeleteUdhariOrder={onDeleteUdhariOrder}
      onOpenCustomerUdhari={onOpenCustomerUdhari}
    />
  );

  return (
    <div
      className={cn(
        "flex flex-col pb-40 sm:pb-6",
        inset && "px-4 sm:px-6"
      )}
    >
      <div className="flex min-w-0 flex-col lg:flex-row lg:items-start lg:gap-4">
        {desktopLeftRail}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-[0_1px_2px_rgba(22,22,20,0.04)] sm:rounded-lg">
        {/* Mobile 1-Tap Column / Table Switcher (<1024px) — 40px touch-friendly height */}
        <div className="flex items-center justify-between gap-2 border-b border-border bg-surface-warm px-3 py-1.5 lg:hidden">
          {isSmUp ? (
            <div
              ref={smTabTrackRef}
              role="tablist"
              aria-label="Mobile ledger view"
              data-thumb-ready={smTabThumb.ready ? "true" : "false"}
              className="motion-segmented-track relative grid w-full grid-cols-3 rounded-lg bg-muted p-0.5 dark:bg-background"
            >
              <SlidingThumb {...smTabThumb} />
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === "split" && mobileColumn === "income"}
                onClick={() => {
                  setMobileColumn("income");
                  if (viewMode !== "split") onViewModeChange("split");
                }}
                className={cn(
                  "num-tabular relative z-10 h-10 rounded-[6px] px-1.5 text-xs whitespace-nowrap transition-[scale,color,background-color,box-shadow] duration-150 ease-[var(--ease-out)] active:scale-[0.98] min-[360px]:px-2 min-[360px]:text-[13px]",
                  viewMode === "split" && mobileColumn === "income"
                    ? "bg-card font-medium text-primary shadow-[0_1px_2px_rgba(22,22,20,0.06)] dark:ring-1 dark:ring-border"
                    : "font-normal text-muted-foreground"
                )}
              >
                Income ({incomeEntries.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === "split" && mobileColumn === "expense"}
                onClick={() => {
                  setMobileColumn("expense");
                  if (viewMode !== "split") onViewModeChange("split");
                }}
                className={cn(
                  "num-tabular relative z-10 h-10 rounded-[6px] px-1.5 text-xs whitespace-nowrap transition-[scale,color,background-color,box-shadow] duration-150 ease-[var(--ease-out)] active:scale-[0.98] min-[360px]:px-2 min-[360px]:text-[13px]",
                  viewMode === "split" && mobileColumn === "expense"
                    ? "bg-card font-medium text-primary shadow-[0_1px_2px_rgba(22,22,20,0.06)] dark:ring-1 dark:ring-border"
                    : "font-normal text-muted-foreground"
                )}
              >
                Expenses ({expenseEntries.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === "table"}
                onClick={() => onViewModeChange("table")}
                className={cn(
                  "relative z-10 h-10 rounded-[6px] px-1.5 text-xs whitespace-nowrap transition-[scale,color,background-color,box-shadow] duration-150 ease-[var(--ease-out)] active:scale-[0.98] min-[360px]:px-2 min-[360px]:text-[13px]",
                  viewMode === "table"
                    ? "bg-card font-medium text-primary shadow-[0_1px_2px_rgba(22,22,20,0.06)] dark:ring-1 dark:ring-border"
                    : "font-normal text-muted-foreground"
                )}
              >
                Table
              </button>
            </div>
          ) : (
            <div
              ref={phoneTabTrackRef}
              role="tablist"
              aria-label="Today's activity view"
              data-thumb-ready={phoneTabThumb.ready ? "true" : "false"}
              className="motion-segmented-track relative grid w-full grid-cols-4 rounded-xl bg-muted p-0.5 dark:bg-background"
            >
              <SlidingThumb {...phoneTabThumb} />
              {(
                [
                  { id: "all", label: "All" },
                  { id: "income", label: "Income" },
                  { id: "expense", label: "Expenses" },
                  { id: "table", label: "Table" },
                ] as const
              ).map((tab) => {
                const active =
                  tab.id === "table"
                    ? viewMode === "table"
                    : viewMode === "split" && mobileScope === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      if (tab.id === "table") {
                        onViewModeChange("table");
                        return;
                      }
                      setMobileScope(tab.id);
                      if (viewMode !== "split") onViewModeChange("split");
                    }}
                    className={cn(
                      "relative z-10 h-10 rounded-[9px] px-1 text-[12px] whitespace-nowrap transition-[scale,background-color,color,box-shadow] duration-150 ease-[var(--ease-out)] active:scale-[0.97] motion-reduce:transition-none",
                      active
                        ? "bg-card font-medium text-primary shadow-[0_1px_2px_rgba(22,22,20,0.06)] dark:ring-1 dark:ring-border"
                        : "font-normal text-muted-foreground"
                    )}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Channel scope cue. The control itself lives in the page title row, so
            a scoped day only needs a quiet reminder of what the rows below are
            — never a second segmented bar on top of the ledger. `All` says
            nothing at all. */}
        {!fixedMode && modeFilter !== "all" && (
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-border bg-card px-4 py-1.5 sm:px-5">
            <span className="num-tabular text-[11px] text-muted-foreground">
              {modeFilter === "cash"
                ? "Pouch only · Cash rows"
                : "UPI only · Online rows"}
            </span>
            <button
              type="button"
              onClick={() => setModeFilter("all")}
              className="inline-flex min-h-6 items-center px-1 text-[11px] font-medium text-primary hover:underline hover:underline-offset-2"
            >
              Show all
            </button>
          </div>
        )}

        {/* Person scope cue from a clicked Pouch Handoff card. */}
        {!fixedMode && personFilter && personFilterName && (
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-border bg-card px-4 py-1.5 sm:px-5">
            <span className="text-[11px] text-muted-foreground">
              {isUnassignedPersonFilter ? (
                "Showing only Direct / Unassigned entries"
              ) : (
                <>Showing only {personFilterName}&apos;s entries</>
              )}
            </span>
            <button
              type="button"
              onClick={() => onClearPersonFilter?.()}
              className="inline-flex min-h-6 items-center px-1 text-[11px] font-medium text-primary hover:underline hover:underline-offset-2"
            >
              Show all
            </button>
          </div>
        )}

        {/* Search clear banner (when searching in Split mode) */}
        {viewMode === "split" && search && (
          <div className="flex items-center justify-between border-b border-border bg-surface-warm px-4 py-2 text-xs sm:px-5">
            <span className="text-muted-foreground">
              Showing entries matching &ldquo;{search}&rdquo;
            </span>
            <button
              type="button"
              onClick={onClearSearch}
              className="font-medium text-primary underline underline-offset-2"
            >
              Clear search
            </button>
          </div>
        )}

        {/* Main Content */}
        {viewMode === "split" ? (
          <>
            {isSmUp ? (
              /* Mobile single-column active tab (sm–<lg, <1024px) */
              <div className="lg:hidden">
                {mobileColumn === "income" ? (
                  <SplitLedgerColumn
                    type="income"
                    columnEntries={incomeEntries}
                    columnTotal={displayedIncomeTotal}
                    hideHeaderOnMobile
                    fixedMode={fixedMode}
                    modeFilter={modeFilter}
                    search={search}
                    personFilter={personFilter}
                    isUnassignedPersonFilter={isUnassignedPersonFilter}
                    desktopByPerson={desktopByPerson}
                    expandedGroups={expandedGroups}
                    onToggleGroup={toggleExpandedGroup}
                    onStartEditing={startEditing}
                    onDeleteEntry={onDeleteEntry}
                    incomeSuggestions={incomeSuggestions}
                    expenseSuggestions={expenseSuggestions}
                    incomeQuickPick={incomeQuickPick}
                    expenseQuickPick={expenseQuickPick}
                    incomeInputRef={incomeInputRef}
                    expenseInputRef={expenseInputRef}
                    products={products}
                    partyRates={partyRates}
                    allDays={allDays}
                    allUdhariOrders={allUdhariOrders}
                    selectedDate={selectedDate}
                    udhariBillingCycles={udhariBillingCycles}
                    pendingUdhariByCustomer={pendingUdhariByCustomer}
                    onAddUdhariOrders={onAddUdhariOrders}
                    onOpenShopRates={onOpenShopRates}
                    onAddEntry={onAddEntry}
                    onAddSplitExpense={onAddSplitExpense}
                    onOpenUdhariDrawer={onOpenUdhariDrawer}
                    onOpenCustomerUdhari={onOpenCustomerUdhari}
                    editor={editor}
                    newEntryIds={newEntryIds}
                  />
                ) : (
                  <SplitLedgerColumn
                    type="expense"
                    columnEntries={expenseEntries}
                    columnTotal={displayedExpenseTotal}
                    hideHeaderOnMobile
                    fixedMode={fixedMode}
                    modeFilter={modeFilter}
                    search={search}
                    personFilter={personFilter}
                    isUnassignedPersonFilter={isUnassignedPersonFilter}
                    desktopByPerson={desktopByPerson}
                    expandedGroups={expandedGroups}
                    onToggleGroup={toggleExpandedGroup}
                    onStartEditing={startEditing}
                    onDeleteEntry={onDeleteEntry}
                    incomeSuggestions={incomeSuggestions}
                    expenseSuggestions={expenseSuggestions}
                    incomeQuickPick={incomeQuickPick}
                    expenseQuickPick={expenseQuickPick}
                    incomeInputRef={incomeInputRef}
                    expenseInputRef={expenseInputRef}
                    products={products}
                    partyRates={partyRates}
                    allDays={allDays}
                    allUdhariOrders={allUdhariOrders}
                    selectedDate={selectedDate}
                    udhariBillingCycles={udhariBillingCycles}
                    pendingUdhariByCustomer={pendingUdhariByCustomer}
                    onAddUdhariOrders={onAddUdhariOrders}
                    onOpenShopRates={onOpenShopRates}
                    onAddEntry={onAddEntry}
                    onAddSplitExpense={onAddSplitExpense}
                    onOpenUdhariDrawer={onOpenUdhariDrawer}
                    onOpenCustomerUdhari={onOpenCustomerUdhari}
                    editor={editor}
                    newEntryIds={newEntryIds}
                  />
                )}
              </div>
            ) : mobileFeedEntries.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-1.5 px-4 py-10 text-center">
                <p className="text-[15px] font-medium text-foreground">
                  {isFiltered
                    ? "No matching entries"
                    : mobileScope === "income"
                      ? "No income yet"
                      : mobileScope === "expense"
                        ? "No expenses yet"
                        : "Nothing logged yet"}
                </p>
                <p className="max-w-[240px] text-[12px] leading-relaxed text-muted-foreground">
                  Tap + Income or + Expense below to add one.
                </p>
              </div>
            ) : (
              <>
                {canGroupMobileFeed && (
                  <div className="flex items-center justify-between gap-2 border-b border-border bg-surface-warm/70 px-4 py-2">
                    <span className="text-[11px] text-muted-foreground">
                      {showGroupedMobileFeed ? "Grouped by person" : "Chronological"}
                    </span>
                    <div
                      role="group"
                      aria-label="Activity grouping"
                      className="inline-flex rounded-lg bg-muted p-0.5 dark:bg-background"
                    >
                      {(
                        [
                          { id: "person", label: "By person" },
                          { id: "flat", label: "Flat" },
                        ] as const
                      ).map((option) => {
                        const active = mobileGroupMode === option.id;
                        return (
                          <button
                            key={option.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => setMobileGroupMode(option.id)}
                            className={cn(
                              "min-h-8 rounded-md px-2.5 text-[12px] transition-colors motion-reduce:transition-none",
                              active
                                ? "bg-card font-medium text-foreground shadow-[0_1px_2px_rgba(22,22,20,0.06)] dark:ring-1 dark:ring-border"
                                : "font-normal text-muted-foreground"
                            )}
                          >
                            {option.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}


                <MobileActivityFeed
                  mobileFeedEntries={mobileFeedEntries}
                  mobilePersonGroups={mobilePersonGroups}
                  showGroupedMobileFeed={showGroupedMobileFeed}
                  mobileScope={mobileScope}
                  fixedMode={fixedMode}
                  mobileExpandedId={mobileExpandedId}
                  onSetMobileExpandedId={setMobileExpandedId}
                  onStartEditing={startEditing}
                  onDeleteEntry={onDeleteEntry}
                  editor={editor}
                  newEntryIds={newEntryIds}
                />
              </>
            )}
            {/* Desktop person grouping toolbar (lg:+) */}
            {!personFilter && (
              <div className="hidden items-center justify-between gap-2 border-b border-border bg-surface-warm/70 px-4 py-1.5 sm:px-5 lg:flex">
                <span className="text-[11px] text-muted-foreground">
                  {desktopByPerson ? "Grouped by person" : "Grouped by party"}
                </span>
                <div
                  role="group"
                  aria-label="Ledger grouping"
                  className="inline-flex rounded-lg bg-muted p-0.5 dark:bg-background"
                >
                  {(
                    [
                      { id: "person", label: "By person" },
                      { id: "flat", label: "By party" },
                    ] as const
                  ).map((option) => {
                    const active = desktopGroupMode === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setDesktopGroupMode(option.id)}
                        className={cn(
                          "min-h-6 rounded-md px-2.5 text-[11px] transition-colors motion-reduce:transition-none",
                          active
                            ? "bg-card font-medium text-foreground shadow-[0_1px_2px_rgba(22,22,20,0.06)] dark:ring-1 dark:ring-border"
                            : "font-normal text-muted-foreground"
                        )}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Desktop 50/50 Rojmel Split (>=1024px) */}
            <div className="hidden lg:grid lg:grid-cols-2 lg:divide-x lg:divide-border">
              <SplitLedgerColumn
                type="income"
                columnEntries={incomeEntries}
                columnTotal={displayedIncomeTotal}
                fixedMode={fixedMode}
                modeFilter={modeFilter}
                search={search}
                personFilter={personFilter}
                isUnassignedPersonFilter={isUnassignedPersonFilter}
                desktopByPerson={desktopByPerson}
                expandedGroups={expandedGroups}
                onToggleGroup={toggleExpandedGroup}
                onStartEditing={startEditing}
                onDeleteEntry={onDeleteEntry}
                incomeSuggestions={incomeSuggestions}
                expenseSuggestions={expenseSuggestions}
                incomeQuickPick={incomeQuickPick}
                expenseQuickPick={expenseQuickPick}
                incomeInputRef={incomeInputRef}
                expenseInputRef={expenseInputRef}
                products={products}
                partyRates={partyRates}
                allDays={allDays}
                allUdhariOrders={allUdhariOrders}
                selectedDate={selectedDate}
                udhariBillingCycles={udhariBillingCycles}
                pendingUdhariByCustomer={pendingUdhariByCustomer}
                onAddUdhariOrders={onAddUdhariOrders}
                onOpenShopRates={onOpenShopRates}
                onAddEntry={onAddEntry}
                onAddSplitExpense={onAddSplitExpense}
                onOpenUdhariDrawer={onOpenUdhariDrawer}
                onOpenCustomerUdhari={onOpenCustomerUdhari}
                editor={editor}
                newEntryIds={newEntryIds}
              />
              <SplitLedgerColumn
                type="expense"
                columnEntries={expenseEntries}
                columnTotal={displayedExpenseTotal}
                fixedMode={fixedMode}
                modeFilter={modeFilter}
                search={search}
                personFilter={personFilter}
                isUnassignedPersonFilter={isUnassignedPersonFilter}
                desktopByPerson={desktopByPerson}
                expandedGroups={expandedGroups}
                onToggleGroup={toggleExpandedGroup}
                onStartEditing={startEditing}
                onDeleteEntry={onDeleteEntry}
                incomeSuggestions={incomeSuggestions}
                expenseSuggestions={expenseSuggestions}
                incomeQuickPick={incomeQuickPick}
                expenseQuickPick={expenseQuickPick}
                incomeInputRef={incomeInputRef}
                expenseInputRef={expenseInputRef}
                products={products}
                partyRates={partyRates}
                allDays={allDays}
                allUdhariOrders={allUdhariOrders}
                selectedDate={selectedDate}
                udhariBillingCycles={udhariBillingCycles}
                pendingUdhariByCustomer={pendingUdhariByCustomer}
                onAddUdhariOrders={onAddUdhariOrders}
                onOpenShopRates={onOpenShopRates}
                onAddEntry={onAddEntry}
                onAddSplitExpense={onAddSplitExpense}
                onOpenUdhariDrawer={onOpenUdhariDrawer}
                onOpenCustomerUdhari={onOpenCustomerUdhari}
                editor={editor}
                newEntryIds={newEntryIds}
              />
            </div>

            {/* Amber-tinted Credit Given Today footer section */}
            {creditGivenBandNode}
          </>
        ) : (
          <LedgerTableView
            visibleEntries={visibleEntries}
            fixedMode={fixedMode}
            modeFilter={modeFilter}
            typeFilter={typeFilter}
            tableAddType={tableAddType}
            tableIncomeTotal={tableIncomeTotal}
            tableExpenseTotal={tableExpenseTotal}
            isFiltered={isFiltered}
            isTypeFiltered={isTypeFiltered}
            filteredCount={filteredCount}
            filteredIncomeCount={filteredIncomeCount}
            filteredExpenseCount={filteredExpenseCount}
            visibleCount={visibleCount}
            effectiveModeFilter={effectiveModeFilter}
            isUnassignedPersonFilter={isUnassignedPersonFilter}
            personFilter={personFilter}
            search={search}
            expandedGroups={expandedGroups}
            tableExpandedId={tableExpandedId}
            onToggleGroup={toggleExpandedGroup}
            onSetTableExpandedId={setTableExpandedId}
            onTableFilterChange={handleTableFilterChange}
            onSetTableAddType={setTableAddType}
            onClearSearch={onClearSearch}
            onStartEditing={startEditing}
            onDeleteEntry={onDeleteEntry}
            incomeSuggestions={incomeSuggestions}
            expenseSuggestions={expenseSuggestions}
            incomeQuickPick={incomeQuickPick}
            expenseQuickPick={expenseQuickPick}
            incomeInputRef={incomeInputRef}
            expenseInputRef={expenseInputRef}
            products={products}
            partyRates={partyRates}
            allDays={allDays}
            allUdhariOrders={allUdhariOrders}
            selectedDate={selectedDate}
            udhariBillingCycles={udhariBillingCycles}
            pendingUdhariByCustomer={pendingUdhariByCustomer}
            onAddUdhariOrders={onAddUdhariOrders}
            onOpenShopRates={onOpenShopRates}
            onAddEntry={onAddEntry}
            onAddSplitExpense={onAddSplitExpense}
            onOpenUdhariDrawer={onOpenUdhariDrawer}
            onOpenCustomerUdhari={onOpenCustomerUdhari}
            editor={editor}
            newEntryIds={newEntryIds}
            creditGivenBand={creditGivenBandNode}
          />
        )}
        </div>
      </div>

      {/* Phone Slice-Flow: dedicated entry sheet + floating 2-button dock,
          pinned above the fixed bottom tab bar (h-14 + safe-area). */}
      {!fixedMode && (
        <MobileCashbookEntrySheet
          open={mobileSheet.open}
          type={mobileSheet.type}
          onOpenChange={(nextOpen) => {
            setMobileSheet((prev) => ({ ...prev, open: nextOpen }));
          }}
          incomeSuggestions={incomeSuggestions}
          expenseSuggestions={expenseSuggestions}
          incomeQuickPick={incomeQuickPick}
          expenseQuickPick={expenseQuickPick}
          products={products}
          partyRates={partyRates}
          allDays={allDays}
          allUdhariOrders={allUdhariOrders}
          partyChannels={partyChannels}
          udhariPartyKeys={udhariPartyKeys}
          udhariBillingCycles={udhariBillingCycles}
          pendingUdhariByCustomer={pendingUdhariByCustomer}
          selectedDate={selectedDate}
          onAddUdhariOrders={onAddUdhariOrders}
          onOpenShopRates={onOpenShopRates}
          onAddEntry={onAddEntry}
          onOpenUdhariDrawer={onOpenUdhariDrawer}
          onOpenCustomerUdhari={onOpenCustomerUdhari}
        />
      )}

      {!isSmUp && !fixedMode && (
        <div className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom,0px)+8px)] z-30 px-4 sm:hidden">
          <div className="chrome-translucent rounded-2xl border border-border bg-card/95 p-1.5 shadow-[0_8px_24px_-8px_rgba(22,22,20,0.2)] backdrop-blur-md dark:shadow-[0_12px_32px_-8px_rgba(0,0,0,0.65)]">
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() =>
                  setMobileSheet((prev) => ({
                    ...prev,
                    open: true,
                    type: "income",
                  }))
                }
                className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-2xl bg-primary px-3 text-[15px] font-medium text-primary-foreground transition-[scale,background-color,color] duration-150 ease-[var(--ease-out)] hover:bg-primary-hover active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 motion-reduce:transition-none"
              >
                <Plus className="size-4" strokeWidth={2} aria-hidden="true" />
                <span>Income</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  setMobileSheet((prev) => ({
                    ...prev,
                    open: true,
                    type: "expense",
                  }))
                }
                className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-2xl border border-border bg-card px-3 text-[15px] font-medium text-foreground shadow-sm transition-[scale,background-color,border-color,color] duration-150 ease-[var(--ease-out)] hover:bg-surface-warm active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25 motion-reduce:transition-none"
              >
                <Plus className="size-4" strokeWidth={2} aria-hidden="true" />
                <span>Expense</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
