"use client";

import * as React from "react";
import { Columns2, LayoutGrid, List } from "lucide-react";
import { AppSidebar, type AppView } from "@/components/AppSidebar";
import { AssistantView } from "@/components/AssistantView";
import { CashbookPeopleRail } from "@/components/CashbookPeopleRail";
import { CashMetricStrip } from "@/components/CashMetricStrip";
import { DispatchMatrixSheet } from "@/components/DispatchMatrixSheet";
import { Button } from "@/components/ui/button";
import {
  LedgerWorkspace,
  PartyChannelContext,
  type LedgerViewMode,
  type ModeFilter,
} from "@/components/LedgerWorkspace";
import { ToggleGroupItem } from "@/components/ui/toggle-group";
import { SlidingToggleGroup } from "@/components/ui/sliding-segmented";
import { MonthlyStatementView } from "@/components/MonthlyStatementView";
import { OnlineEntrySheet } from "@/components/OnlineEntrySheet";
import { PinGate } from "@/components/PinGate";
import { PouchHandoffStrip } from "@/components/PouchHandoffStrip";
import { PreOrderSheet } from "@/components/PreOrderSheet";
import { PreOrdersView } from "@/components/PreOrdersView";
import {
  FirstVisitProfilePicker,
  ProfileContext,
} from "@/components/Profiles";
import { ReconcileSheet } from "@/components/ReconcileSheet";
import { ShopRatesSheet } from "@/components/ShopRatesSheet";
import { TopBar } from "@/components/TopBar";
import { UdhariOrderSheet } from "@/components/UdhariOrderSheet";
import { UdhariView } from "@/components/UdhariView";
import { Skeleton } from "@/components/ui/skeleton";
import {
  computeAllDaySummaries,
  computeDaySummary,
  computeMonthlyStatement,
  computePeriodStatement,
  createBlankDayRecord,
  listAvailableMonths,
} from "@/lib/accounting";
import {
  formatCompactRangeLabel,
  formatMonthShort,
  getTodayISO,
  getYearMonth,
  shiftDate,
  shiftYearMonth,
} from "@/lib/format";
import {
  createEmptyStore,
  DEFAULT_EXPENSE_LABELS,
  DEFAULT_INCOME_PARTIES,
} from "@/lib/storage";
import { createSyncOp } from "@/lib/sync-client";
import { applySyncOperationToStore } from "@/lib/sync-merge";
import type { AssistantRateUpdateOffer } from "@/lib/assistant/types";
import { findLatestPouchCheckpoint } from "@/lib/pouch-checkpoint";
import { computePriorMonthBagState } from "@/lib/prior-month-bag";
import {
  computeUdhariCustomerSummaries,
  computeUdhariTotals,
  normalizeCustomerKey,
} from "@/lib/udhari";
import { collectUdhariPartyKeys } from "@/lib/party-channels";
import {
  arePartyRatesEqual,
  normalizePartyRates,
  normalizeProductKey,
  setPartyProductRate,
} from "@/lib/party-rates";
import {
  collectUsedProfileIds,
  normalizeProfiles,
  readActiveProfileId,
  resolveProfileName,
} from "@/lib/cash-profiles";
import {
  type CashAddedSource,
  type CashDepositedTarget,
  type LedgerStore,
  type PreOrder,
  type UdhariOrder,
} from "@/types/ledger";
import {
  type SyncBackend,
  type SyncOperation,
  type SyncStatus,
} from "@/types/sync";

import {
  clampToToday,
  type AuthState,
} from "@/hooks/ledger-helpers";
import { useCashbookActions } from "@/hooks/useCashbookActions";
import { useCatalogAndExportActions } from "@/hooks/useCatalogAndExportActions";
import { useLedgerSync } from "@/hooks/useLedgerSync";
import { usePreOrderActions } from "@/hooks/usePreOrderActions";
import { useProfileActions } from "@/hooks/useProfileActions";
import { useUdhariActions } from "@/hooks/useUdhariActions";

export default function DailyCashTallyPage() {
  const [authState, setAuthState] = React.useState<AuthState>("checking");
  const [pinRequired, setPinRequired] = React.useState(false);
  const [demoMode, setDemoMode] = React.useState(false);
  const [syncBackend, setSyncBackend] = React.useState<SyncBackend | null>(null);
  const [syncStatus, setSyncStatus] = React.useState<SyncStatus>("idle");
  const [lastSyncedAt, setLastSyncedAt] = React.useState<number | null>(null);
  const [pendingSyncCount, setPendingSyncCount] = React.useState(0);
  const [hydrated, setHydrated] = React.useState(false);
  // Prerender-safe initial value: the hydration effect loads the real store
  // (sample, local cache, or cloud pull) right after mount.
  const [store, setStore] = React.useState<LedgerStore>(() => createEmptyStore());
  const [activeView, setActiveView] = React.useState<AppView>("assistant");
  const [ledgerViewMode, setLedgerViewMode] =
    React.useState<LedgerViewMode>("split");
  const [selectedDate, setSelectedDate] = React.useState<string>("2026-11-28");
  // The `All | Cash | UPI` scope belongs to the day it was chosen on: switching
  // dates derives back to `all` instead of leaving a stale `Cash` filter hiding
  // the new day's UPI rows. It lives on the page because the filter's control
  // sits in the KPI title row while the ledger card (which used to own it) only
  // mirrors the value. Derived rather than synced through an effect, so a date
  // change never paints a frame with the previous day's filter.
  const [modeFilterByDay, setModeFilterByDay] = React.useState<{
    date?: string;
    filter: ModeFilter;
  }>(() => ({ date: undefined, filter: "all" }));
  const modeFilter: ModeFilter =
    modeFilterByDay.date === selectedDate ? modeFilterByDay.filter : "all";
  if (
    modeFilterByDay.date !== selectedDate &&
    modeFilterByDay.filter !== "all"
  ) {
    // Round-trip guard: landing on any other day discards the stored filter
    // during render (React's adjust-state pattern — no effect, no painted
    // frame), so returning to the filter's original day can never resurrect
    // a stale `Cash` scope that silently hides that day's UPI rows.
    setModeFilterByDay({ date: selectedDate, filter: "all" });
  }
  const handleModeFilterChange = React.useCallback(
    (next: ModeFilter) => {
      setModeFilterByDay({ date: selectedDate, filter: next });
    },
    [selectedDate]
  );
  const [personFilterByDay, setPersonFilterByDay] = React.useState<{
    date?: string;
    profileId?: string | null;
  }>(() => ({ date: undefined, profileId: null }));
  const personFilter =
    personFilterByDay.date === selectedDate
      ? personFilterByDay.profileId ?? null
      : null;
  if (
    personFilterByDay.date !== selectedDate &&
    (personFilterByDay.profileId ?? null) !== null
  ) {
    setPersonFilterByDay({ date: selectedDate, profileId: null });
  }
  const handleSelectPerson = React.useCallback(
    (profileId: string) => {
      setPersonFilterByDay({
        date: selectedDate,
        profileId: personFilter === profileId ? null : profileId,
      });
    },
    [selectedDate, personFilter]
  );
  const handleClearPersonFilter = React.useCallback(() => {
    setPersonFilterByDay({ date: selectedDate, profileId: null });
  }, [selectedDate]);
  const [todayISO, setTodayISO] = React.useState<string>("");
  const [statementMode, setStatementMode] = React.useState<"monthly" | "custom">(
    "monthly"
  );
  const [statementMonth, setStatementMonth] = React.useState<string>("2026-12");
  const [customStart, setCustomStart] = React.useState<string>("2026-11-28");
  const [customEnd, setCustomEnd] = React.useState<string>("2026-11-30");
  const [search, setSearch] = React.useState<string>("");
  const [selectedUdhariCustomer, setSelectedUdhariCustomer] = React.useState<
    string | null
  >(null);
  // Udhari month-cohort filter (`YYYY-MM` or null for All Unpaid / live aging).
  const [udhariMonthFilter, setUdhariMonthFilter] = React.useState<
    string | null
  >(null);
  const [udhariDrawerOpen, setUdhariDrawerOpen] = React.useState(false);
  const [udhariDrawerSession, setUdhariDrawerSession] = React.useState(0);
  const [udhariDrawerCustomer, setUdhariDrawerCustomer] = React.useState<
    string | undefined
  >(undefined);
  const [udhariDrawerDate, setUdhariDrawerDate] = React.useState<string>("");
  // Set while the drawer edits an existing order; null means "add".
  const [editingUdhariOrder, setEditingUdhariOrder] =
    React.useState<UdhariOrder | null>(null);
  const [preOrderDrawerOpen, setPreOrderDrawerOpen] = React.useState(false);
  const [preOrderDrawerSession, setPreOrderDrawerSession] = React.useState(0);
  const [preOrderDrawerCustomer, setPreOrderDrawerCustomer] = React.useState<
    string | undefined
  >(undefined);
  const [editingPreOrder, setEditingPreOrder] =
    React.useState<PreOrder | null>(null);

  const [mobileSidebarOpen, setMobileSidebarOpen] = React.useState(false);
  const [reconcileOpen, setReconcileOpen] = React.useState(false);
  const [dispatchOpen, setDispatchOpen] = React.useState(false);
  const [ratesSheetOpen, setRatesSheetOpen] = React.useState(false);
  const [ratesSheetParty, setRatesSheetParty] = React.useState<
    string | undefined
  >(undefined);
  const [ratesSheetSession, setRatesSheetSession] = React.useState(0);
  const [onlineEntryOpen, setOnlineEntryOpen] = React.useState(false);
  const [onlineEntryTargetDate, setOnlineEntryTargetDate] = React.useState<
    string | null
  >(null);
  // Sheets rendered inside a view own their own open state; they report it up
  // so a global Alt shortcut cannot switch the view behind them.
  const [statementModalOpen, setStatementModalOpen] = React.useState(false);
  const [udhariProductsOpen, setUdhariProductsOpen] = React.useState(false);
  const [reconcileFocus, setReconcileFocus] = React.useState<
    "opening" | "added" | "deposited" | "count" | null
  >(null);

  // Device-local active profile selection (never synced across devices).
  // Read lazily on the client; the first painted workspace frame is the
  // hydrated main view, so there is no server/client markup mismatch.
  const [activeProfileId, setActiveProfileId] = React.useState<string | null>(
    () => readActiveProfileId()
  );
  const profiles = React.useMemo(
    () => normalizeProfiles(store.profiles),
    [store.profiles]
  );
  const effectiveActiveProfileId = React.useMemo(
    () =>
      activeProfileId && profiles.some((profile) => profile.id === activeProfileId)
        ? activeProfileId
        : null,
    [activeProfileId, profiles]
  );
  const activeProfileName = React.useMemo(
    () => resolveProfileName(profiles, effectiveActiveProfileId) ?? null,
    [profiles, effectiveActiveProfileId]
  );
  const usedProfileIds = React.useMemo(
    () => collectUsedProfileIds(store.days),
    [store.days]
  );

  const incomeInputRef = React.useRef<HTMLInputElement>(null);
  const expenseInputRef = React.useRef<HTMLInputElement>(null);
  const modalOpenRef = React.useRef(false);
  // The Alt+2 shortcut lives above the opener in source order, so it reads
  // the latest opener through a ref instead of a stale closure.
  const openOnlineEntryRef = React.useRef<
    ((targetDate?: string) => void) | null
  >(null);

  const {
    storeRef,
    demoModeRef,
    syncOutboxAndPull,
    commitMutation,
    hydrateAndSync,
    handleManualSync,
    handleLockSession,
  } = useLedgerSync({
    store,
    setStore,
    hydrated,
    setHydrated,
    authState,
    setAuthState,
    demoMode,
    setDemoMode,
    setPinRequired,
    setSyncBackend,
    setSyncStatus,
    setPendingSyncCount,
    setLastSyncedAt,
    setTodayISO,
    setSelectedDate,
    setStatementMode,
    setStatementMonth,
    setCustomStart,
    setCustomEnd,
  });

  const {
    profileControls,
    persistProfiles,
    handleSelectProfile,
    handleCreateProfile,
    handleRenameProfile,
    handleDeleteProfile,
  } = useProfileActions({
    storeRef,
    commitMutation,
    profiles,
    effectiveActiveProfileId,
    activeProfileName,
    usedProfileIds,
    setActiveProfileId,
  });

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey) return;
      const key = e.key.toLowerCase();
      // A modal owns the keyboard: Alt+1/3/4 must not yank the view from
      // behind an open sheet, and Alt+i/e must not focus inert inputs. Alt+2 is
      // no exception — opening the entry sheet behind a sheet would steal focus
      // into an invisible form.
      if (modalOpenRef.current) return;
      if (key === "i") {
        e.preventDefault();
        setActiveView("daily");
        requestAnimationFrame(() => incomeInputRef.current?.focus());
      } else if (key === "e") {
        e.preventDefault();
        setActiveView("daily");
        requestAnimationFrame(() => expenseInputRef.current?.focus());
      } else if (key === "1") {
        e.preventDefault();
        setActiveView("daily");
      } else if (key === "2") {
        // The sheet must not open before hydration — an entry saved against
        // the sample store would be discarded on hydration.
        if (!hydrated) return;
        e.preventDefault();
        // Route through the same opener the buttons use, so the entry always
        // files to a resolved day instead of a stale one.
        openOnlineEntryRef.current?.();
      } else if (key === "3") {
        e.preventDefault();
        setActiveView("udhari");
      } else if (key === "4") {
        e.preventDefault();
        setActiveView("statements");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [hydrated]);

  // Track whether any modal is open so the global Alt shortcuts stay out of
  // the way while a sheet owns the screen. The two view-owned sheets (day
  // audit, Udhari products) report their state up, otherwise Alt+1/3/4 would
  // switch the view behind them — and unmount the form with it.
  React.useEffect(() => {
    modalOpenRef.current =
      onlineEntryOpen ||
      reconcileOpen ||
      dispatchOpen ||
      ratesSheetOpen ||
      udhariDrawerOpen ||
      preOrderDrawerOpen ||
      mobileSidebarOpen ||
      statementModalOpen ||
      udhariProductsOpen;
  }, [
    onlineEntryOpen,
    reconcileOpen,
    dispatchOpen,
    ratesSheetOpen,
    udhariDrawerOpen,
    preOrderDrawerOpen,
    mobileSidebarOpen,
    statementModalOpen,
    udhariProductsOpen,
  ]);

  const allSummaries = React.useMemo(
    () => computeAllDaySummaries(store, selectedDate),
    [store, selectedDate]
  );

  const priorMonthBag = React.useMemo(
    () => computePriorMonthBagState(store, selectedDate),
    [store, selectedDate]
  );

  const recordedSummaries = React.useMemo(
    () =>
      Object.values(allSummaries)
        .filter(
          (d) =>
            d.incomeCount > 0 ||
            d.expenseCount > 0 ||
            d.cashAdded > 0 ||
            d.cashDeposited > 0 ||
            d.openingSource === "manual" ||
            d.actualCashCount !== null
        )
        .sort((a, b) => b.date.localeCompare(a.date)),
    [allSummaries]
  );

  // Header summary for the Assistant view always reflects TODAY, even while
  // the Cashbook is parked on another day.
  const todaySummary = React.useMemo(() => {
    if (!todayISO) return null;
    const summary = allSummaries[todayISO] ?? computeDaySummary(todayISO, store);
    return { closingCash: summary.closingCash, dayNet: summary.dayNet };
  }, [allSummaries, todayISO, store]);

  const currentDay = store.days[selectedDate] ?? createBlankDayRecord(selectedDate);
  const currentSummary = allSummaries[selectedDate];
  const pouchCheckpoint = React.useMemo(
    () =>
      findLatestPouchCheckpoint(
        store.days,
        selectedDate,
        currentSummary.closingCash,
        store.cashBoxMode
      ),
    [store.days, selectedDate, currentSummary.closingCash, store.cashBoxMode]
  );

  const udhariSummaries = React.useMemo(
    () =>
      computeUdhariCustomerSummaries(
        store.udhariOrders,
        store.udhariPayments
      ),
    [store.udhariOrders, store.udhariPayments]
  );

  const udhariTotals = React.useMemo(
    () => computeUdhariTotals(udhariSummaries),
    [udhariSummaries]
  );

  const pendingPreOrdersCount = React.useMemo(
    () =>
      (store.preOrders ?? []).filter(
        (order) =>
          order.status !== "delivered" && order.status !== "cancelled"
      ).length,
    [store.preOrders]
  );

  // Money already paid toward the order being edited — the edit may not shrink
  // the amount below it.
  const editingUdhariAllocated = React.useMemo(() => {
    if (!editingUdhariOrder) return 0;
    for (const s of udhariSummaries) {
      for (const item of s.timeline) {
        if (item.kind === "order" && item.order.id === editingUdhariOrder.id) {
          return item.paidToward;
        }
      }
    }
    return 0;
  }, [editingUdhariOrder, udhariSummaries]);

  const pendingUdhariByCustomer = React.useMemo(() => {
    const map: Record<string, { customer: string; balance: number }> = {};
    for (const s of udhariSummaries) {
      if (s.balance > 0) {
        map[normalizeCustomerKey(s.customer)] = {
          customer: s.customer,
          balance: s.balance,
        };
      }
    }
    return map;
  }, [udhariSummaries]);

  // The entry sheet only needs balances for its pending-Udhari advisory.
  const pendingUdhariBalances = React.useMemo(
    () =>
      Object.fromEntries(
        Object.entries(pendingUdhariByCustomer).map(([key, value]) => [
          key,
          value.balance,
        ])
      ),
    [pendingUdhariByCustomer]
  );

  const availableMonths = React.useMemo(
    () => listAvailableMonths(store),
    [store]
  );

  const activeStatement = React.useMemo(
    () =>
      statementMode === "monthly"
        ? computeMonthlyStatement(statementMonth, store, todayISO || selectedDate)
        : computePeriodStatement(
            customStart,
            customEnd,
            store,
            todayISO || selectedDate
          ),
    [statementMode, statementMonth, customStart, customEnd, store, todayISO, selectedDate]
  );

  const statementBadgeLabel =
    statementMode === "monthly"
      ? formatMonthShort(statementMonth)
      : formatCompactRangeLabel(customStart, customEnd);

  // Every statement-period change clears the register's remembered day —
  // otherwise a day picked in November would still be filed after the owner
  // shifts the period to December.
  const handleSelectStatementMonth = (yearMonth: string) => {
    setStatementMode("monthly");
    setStatementMonth(yearMonth);
    setOnlineEntryTargetDate(null);
  };

  const handleShiftStatementMonth = (delta: number) => {
    const baseMonth =
      statementMode === "monthly" ? statementMonth : getYearMonth(customStart);
    setStatementMode("monthly");
    setStatementMonth(shiftYearMonth(baseMonth, delta));
    setOnlineEntryTargetDate(null);
  };

  const handleSelectCustomRange = (startDate: string, endDate: string) => {
    const normalizedStart = startDate <= endDate ? startDate : endDate;
    const normalizedEnd = startDate <= endDate ? endDate : startDate;
    setCustomStart(normalizedStart);
    setCustomEnd(normalizedEnd);
    setStatementMode("custom");
    setOnlineEntryTargetDate(null);
  };

  const dayUdhariOrders = React.useMemo(
    () => store.udhariOrders.filter((o) => o.date === selectedDate),
    [store.udhariOrders, selectedDate]
  );

  // Every Udhari account is a shop account, so those keys resolve `Shop` even
  // before an explicit override exists.
  const udhariPartyKeys = React.useMemo(
    () =>
      collectUdhariPartyKeys({
        udhariOrders: store.udhariOrders,
        udhariPayments: store.udhariPayments,
        knownUdhariCustomers: store.knownUdhariCustomers,
      }),
    [store.udhariOrders, store.udhariPayments, store.knownUdhariCustomers]
  );

  /**
   * One `Shop | Direct` override shared by the Cashbook, the online register,
   * Udhari and Statements.
   *
   * The op carries the WHOLE map on purpose: `update_settings` replaces the
   * stored map, so a one-key payload would silently drop the other overrides.
   * An already-resolved channel writes nothing (no redundant overrides).
   */

  const {
    handleSetPartyChannel,
    handleSavePartyRates,
    handleSaveCatalogDefaults,
    handleAddProduct,
    handleUpdateProduct,
    handleDeleteProduct,
    handleExportStatementCSV,
    handleExportJSON,
    handleImportJSON,
    handleResetSample,
    handleClearAll,
  } = useCatalogAndExportActions({
    store,
    storeRef,
    commitMutation,
    activeStatement,
    todayISO,
    statementMode,
    statementMonth,
    setStatementMode,
    setStatementMonth,
    selectedDate,
    setSelectedDate,
    setSelectedUdhariCustomer,
  });

  const partyChannelControls = React.useMemo(
    () => ({
      partyChannels: store.partyChannels,
      udhariPartyKeys,
      onSetPartyChannel: handleSetPartyChannel,
    }),
    [store.partyChannels, udhariPartyKeys, handleSetPartyChannel]
  );

  /**
   * Final channel map a Udhari order write should persist.
   *
   * The sheet only sends a channel when it was explicitly toggled. A brand-new
   * Khata resolves `Shop` by itself (Udhari customers are wholesale), so the
   * resolver is run WITH the new customer included — otherwise every new
   * customer would write a pointless `wholesale` override. When nothing is
   * explicitly toggled the `base` map is returned untouched, so the caller can
   * compare identity to decide whether a settings write is needed at all.
   */
  const openReconcile = (
    focusTarget: "opening" | "added" | "deposited" | "count" | null = null
  ) => {
    setReconcileFocus(focusTarget);
    setReconcileOpen(true);
  };

  const openShopRates = React.useCallback((party?: string) => {
    setRatesSheetParty(party?.trim() || undefined);
    setRatesSheetSession((prev) => prev + 1);
    setRatesSheetOpen(true);
  }, []);

  /** Atomic save of the complete per-shop rate card. */

  /**
   * Apply SyncOperations produced by the AI assistant through the exact same
   * local-state + outbox path as manual edits. In Demo Mode `commitMutation`
   * writes only the demo store and never touches Supabase or the live outbox.
   */
  const applyAssistantOps = React.useCallback(
    (ops: SyncOperation[]) => {
      if (!ops || ops.length === 0) return;
      commitMutation(
        (prev) => ops.reduce(applySyncOperationToStore, prev),
        ops
      );
    },
    [commitMutation]
  );

  /** Persist a rate the assistant offered to remember as the shop's default. */
  const handleAssistantUpdateDefaultRate = React.useCallback(
    (offer: AssistantRateUpdateOffer) => {
      const current = storeRef.current;
      const productKey = offer.productId || offer.productName;
      if (!productKey.trim()) return;
      const nextPartyRates = normalizePartyRates(
        setPartyProductRate(
          current.partyRates,
          offer.party,
          productKey,
          offer.unit,
          offer.rate
        )
      );
      if (arePartyRatesEqual(nextPartyRates, current.partyRates)) return;
      commitMutation(
        (prev) => ({ ...prev, partyRates: nextPartyRates }),
        [createSyncOp("update_settings", { partyRates: nextPartyRates })]
      );
    },
    [commitMutation]
  );

  const handleAssistantOpenCashbook = React.useCallback(
    (date?: string) => {
      if (date) {
        setSelectedDate(clampToToday(date, todayISO));
      } else if (todayISO) {
        setSelectedDate(todayISO);
      }
      setActiveView("daily");
    },
    [todayISO]
  );

  const handleAssistantOpenUdhari = React.useCallback((customer?: string) => {
    setUdhariMonthFilter(null);
    if (customer?.trim()) {
      setSelectedUdhariCustomer(customer.trim());
    }
    setActiveView("udhari");
  }, []);

  /**
   * Atomic Daily Packet Dispatch save: every cash/UPI shop becomes a normal
   * income `LedgerEntry`, every Udhari shop becomes normal `UdhariOrder`s, and
   * remembered parties/channels/rates land in the same single commit.
   */

  const {
    handleAddEntry,
    handleAddOnlineEntry,
    findEntryDate,
    openOnlineEntry,
    handleSelectOnlineDay,
    handleUpdateEntry,
    handleDeleteEntry,
    updateDayFields,
    updateCurrentDayFields,
    handleTogglePouchHandedOver,
    handleChangeCashBoxMode,
  } = useCashbookActions({
    storeRef,
    commitMutation,
    hydrated,
    activeView,
    activeStatement,
    todayISO,
    selectedDate,
    setSelectedDate,
    effectiveActiveProfileId,
    onlineEntryTargetDate,
    setOnlineEntryTargetDate,
    setOnlineEntryOpen,
    openOnlineEntryRef,
  });

  const openCustomerUdhari = (customer: string) => {
    setUdhariMonthFilter(null);
    setSelectedUdhariCustomer(customer);
    setSearch("");
    setActiveView("udhari");
  };

  const openUdhariDrawer = (
    prefillCustomer?: string,
    dateOverride?: string
  ) => {
    setEditingUdhariOrder(null);
    setUdhariDrawerCustomer(prefillCustomer?.trim() || undefined);
    setUdhariDrawerDate(dateOverride || todayISO || selectedDate);
    setUdhariDrawerSession((prev) => prev + 1);
    setUdhariDrawerOpen(true);
  };

  const openEditUdhariOrder = (order: UdhariOrder) => {
    setEditingUdhariOrder(order);
    setUdhariDrawerSession((prev) => prev + 1);
    setUdhariDrawerOpen(true);
  };


  const {
    handleUpdateUdhariBillCutoff,
    handleSetUdhariBillingCycle,
    handleSaveDispatchMatrix,
    handleAddUdhariOrder,
    handleAddUdhariOrders,
    handleUpdateUdhariOrder,
    handleDeleteUdhariOrder,
    handleRecordUdhariPayment,
    handleDeleteUdhariPayment,
  } = useUdhariActions({
    storeRef,
    commitMutation,
    todayISO,
    activeView,
    openCustomerUdhari,
    selectedDate,
    setSelectedDate,
    effectiveActiveProfileId,
    editingUdhariOrder,
    setEditingUdhariOrder,
    setUdhariDrawerOpen,
    setSelectedUdhariCustomer,
    findEntryDate,
  });

  const openPreOrderDrawer = (prefillCustomer?: string) => {
    setEditingPreOrder(null);
    setPreOrderDrawerCustomer(prefillCustomer?.trim() || undefined);
    setPreOrderDrawerSession((prev) => prev + 1);
    setPreOrderDrawerOpen(true);
  };

  const openEditPreOrder = (order: PreOrder) => {
    setEditingPreOrder(order);
    setPreOrderDrawerSession((prev) => prev + 1);
    setPreOrderDrawerOpen(true);
  };


  const {
    handleAddPreOrder,
    handleUpdatePreOrder,
    handleDeletePreOrder,
    handleCancelPreOrder,
    handleSetPreOrderStatus,
    handleDeliverPreOrder,
  } = usePreOrderActions({
    storeRef,
    commitMutation,
    todayISO,
    selectedDate,
    setSelectedDate,
    effectiveActiveProfileId,
    editingPreOrder,
    setEditingPreOrder,
    setPreOrderDrawerOpen,
    findEntryDate,
  });

  if (authState === "checking") {
    return (
      <div className="flex min-h-screen flex-col gap-4 bg-background p-6">
        <Skeleton className="h-14 w-full rounded-xl" />
        <Skeleton className="h-24 w-full rounded-xl" />
        <div className="grid flex-1 grid-cols-1 gap-4 lg:grid-cols-2">
          <Skeleton className="h-[460px] rounded-xl" />
          <Skeleton className="h-[460px] rounded-xl" />
        </div>
      </div>
    );
  }

  if (authState === "locked" || authState === "misconfigured") {
    return (
      <PinGate
        misconfigured={authState === "misconfigured"}
        onUnlocked={() => {
          setHydrated(false);
          void hydrateAndSync();
        }}
      />
    );
  }

  const ledgerViewToggle = (
    <SlidingToggleGroup
      value={[ledgerViewMode]}
      onValueChange={(vals) => {
        const next = vals[vals.length - 1];
        if (next === "split" || next === "table") setLedgerViewMode(next);
      }}
      spacing={0}
      className="hidden rounded-lg border border-border bg-muted p-0.5 dark:bg-background lg:inline-flex"
      aria-label="Ledger layout view"
    >
      <ToggleGroupItem
        value="split"
        className="h-7 gap-1.5 rounded-[6px] border-0 px-2.5 text-xs font-medium text-muted-foreground transition-[scale,color,background-color,box-shadow] duration-150 ease-[var(--ease-out)] active:scale-[0.97] aria-pressed:bg-card aria-pressed:text-primary aria-pressed:shadow-[0_1px_2px_rgba(22,22,20,0.06)]"
      >
        <Columns2 className="size-3.5" strokeWidth={1.6} />
        <span>Split</span>
      </ToggleGroupItem>
      <ToggleGroupItem
        value="table"
        className="h-7 gap-1.5 rounded-[6px] border-0 px-2.5 text-xs font-medium text-muted-foreground transition-[scale,color,background-color,box-shadow] duration-150 ease-[var(--ease-out)] active:scale-[0.97] aria-pressed:bg-card aria-pressed:text-primary aria-pressed:shadow-[0_1px_2px_rgba(22,22,20,0.06)]"
      >
        <List className="size-3.5" strokeWidth={1.6} />
        <span>Table</span>
      </ToggleGroupItem>
    </SlidingToggleGroup>
  );

  // The payment-mode filter is the ONE owner of the channel scope: it sits in
  // the title row beside the view switcher (and stays visible on phones, where
  // the view switcher collapses into the card's own 3-tab bar). The ledger card
  // only mirrors the value, so a scoped day can never be hidden behind a
  // duplicate control in the table toolbar.
  const ledgerModeFilterToggle = (
    <SlidingToggleGroup
      value={[modeFilter]}
      onValueChange={(vals) => {
        const next = vals[vals.length - 1];
        if (next === "all" || next === "cash" || next === "upi") {
          handleModeFilterChange(next);
        }
      }}
      spacing={0}
      className="rounded-lg border border-border bg-muted p-0.5 dark:bg-background"
      aria-label="Filter by payment mode"
    >
      <ToggleGroupItem
        value="all"
        className="h-7 rounded-[6px] border-0 px-2 text-xs font-medium text-muted-foreground transition-[scale,color,background-color,box-shadow] duration-150 ease-[var(--ease-out)] active:scale-[0.97] aria-pressed:bg-card aria-pressed:text-primary aria-pressed:shadow-[0_1px_2px_rgba(22,22,20,0.06)]"
      >
        All
      </ToggleGroupItem>
      <ToggleGroupItem
        value="cash"
        className="h-7 rounded-[6px] border-0 px-2 text-xs font-medium text-muted-foreground transition-[scale,color,background-color,box-shadow] duration-150 ease-[var(--ease-out)] active:scale-[0.97] aria-pressed:bg-card aria-pressed:text-primary aria-pressed:shadow-[0_1px_2px_rgba(22,22,20,0.06)]"
      >
        Cash
      </ToggleGroupItem>
      <ToggleGroupItem
        value="upi"
        className="h-7 rounded-[6px] border-0 px-2 text-xs font-medium text-muted-foreground transition-[scale,color,background-color,box-shadow] duration-150 ease-[var(--ease-out)] active:scale-[0.97] aria-pressed:bg-card aria-pressed:text-primary aria-pressed:shadow-[0_1px_2px_rgba(22,22,20,0.06)]"
      >
        UPI
      </ToggleGroupItem>
    </SlidingToggleGroup>
  );

  return (
    <ProfileContext.Provider value={profileControls}>
    <PartyChannelContext.Provider value={partyChannelControls}>
      <div className="flex min-h-screen bg-background text-foreground lg:h-screen lg:overflow-hidden print:h-auto print:overflow-visible">
      <AppSidebar
        mobileOpen={mobileSidebarOpen}
        onMobileOpenChange={setMobileSidebarOpen}
        activeView={activeView}
        demoMode={demoMode}
        onChangeView={setActiveView}
        selectedDate={selectedDate}
        todayISO={todayISO}
        onSelectDate={setSelectedDate}
        statementBadgeLabel={statementBadgeLabel}
        totalUdhariPending={udhariTotals.totalPending}
        pendingPreOrdersCount={pendingPreOrdersCount}
        recordedSummaries={recordedSummaries}
        syncStatus={syncStatus}
        syncBackend={syncBackend}
        lastSyncedAt={lastSyncedAt}
        pendingSyncCount={pendingSyncCount}
        pinRequired={pinRequired}
        onManualSync={handleManualSync}
        onLockSession={() => {
          void handleLockSession();
        }}
        onExportJSON={handleExportJSON}
        onImportJSON={handleImportJSON}
        onResetSample={handleResetSample}
        onClearAll={handleClearAll}
        onOpenShopRates={() => openShopRates()}
      />

      <div className="pb-mobile-nav flex min-w-0 flex-1 flex-col lg:h-screen lg:overflow-y-auto print:h-auto print:overflow-visible print:pb-0">
        <TopBar
          activeView={activeView}
          demoMode={demoMode}
          statementIsEmpty={activeStatement.activeDaysCount === 0}
          selectedDate={selectedDate}
          todayISO={todayISO}
          statementMode={statementMode}
          statementMonth={statementMonth}
          customStart={customStart}
          customEnd={customEnd}
          statementStatus={activeStatement.status}
          availableMonths={availableMonths}
          search={search}
          onSearchChange={setSearch}
          hasCashShortfall={currentSummary.hasCashShortfall}
          syncStatus={syncStatus}
          syncBackend={syncBackend}
          pendingSyncCount={pendingSyncCount}
          onManualSync={handleManualSync}
          onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
          onSelectDate={setSelectedDate}
          onShiftDate={(delta) =>
            setSelectedDate((prev) => {
              // The Cashbook may look back, never ahead: a day past today has
              // nothing to show and, once the Online chip is used from there,
              // would file the entry ahead of today.
              const next = shiftDate(prev, delta);
              return todayISO && next > todayISO ? prev : next;
            })
          }
          onOpenReconcile={() => openReconcile(null)}
          onSelectStatementMonth={handleSelectStatementMonth}
          onShiftStatementMonth={handleShiftStatementMonth}
          onSelectCustomRange={handleSelectCustomRange}
          onExportStatementCSV={handleExportStatementCSV}
          onOpenOnlineEntry={() => openOnlineEntry()}
          onOpenNewPreOrder={() => openPreOrderDrawer()}
        />

        {hydrated && !effectiveActiveProfileId && <FirstVisitProfilePicker />}

        {!hydrated ? (
          <main className="flex flex-1 flex-col gap-4 p-6">
            <Skeleton className="h-24 w-full rounded-xl" />
            <div className="grid flex-1 grid-cols-1 gap-4 lg:grid-cols-2">
              <Skeleton className="h-[460px] rounded-xl" />
              <Skeleton className="h-[460px] rounded-xl" />
            </div>
          </main>
        ) : activeView === "assistant" ? (
          <AssistantView
            key={demoMode ? "assistant-demo" : "assistant-live"}
            store={store}
            todayISO={todayISO || selectedDate}
            demoMode={demoMode}
            activeProfileId={effectiveActiveProfileId}
            activeProfileName={activeProfileName}
            todaySummary={todaySummary}
            onApplyOps={applyAssistantOps}
            onUpdateDefaultRate={handleAssistantUpdateDefaultRate}
            onOpenCashbook={handleAssistantOpenCashbook}
            onOpenUdhari={handleAssistantOpenUdhari}
          />
        ) : activeView === "daily" ? (
          <main className="motion-fade-enter flex min-h-0 flex-1 flex-col">
            <CashMetricStrip
              summary={currentSummary}
              todayISO={todayISO}
              cashBoxMode={store.cashBoxMode}
              pouchCheckpoint={pouchCheckpoint}
              priorMonthBag={priorMonthBag}
              onJumpToDate={setSelectedDate}
              onOpenReconcile={(target) => openReconcile(target ?? null)}
              pouchHandoff={
                <PouchHandoffStrip
                  key={selectedDate}
                  profiles={profiles}
                  entries={currentDay.entries}
                  pouchHandedOver={currentDay.pouchHandedOver}
                  activePersonFilter={personFilter}
                  onToggleHandedOver={handleTogglePouchHandedOver}
                  onSelectPerson={handleSelectPerson}
                  isToday={selectedDate === todayISO}
                />
              }
              headerControls={
                <>
                  {ledgerModeFilterToggle}
                  <span
                    aria-hidden="true"
                    className="hidden h-4 w-px bg-border lg:block"
                  />
                  {ledgerViewToggle}
                  <span
                    aria-hidden="true"
                    className="hidden h-4 w-px bg-border lg:block"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setDispatchOpen(true)}
                    aria-label="Open Daily Dispatch Matrix"
                    className="h-8 gap-1.5 px-2.5 text-xs"
                  >
                    <LayoutGrid className="size-3.5" strokeWidth={1.6} />
                    <span>Dispatch</span>
                  </Button>
                </>
              }
            />
            <LedgerWorkspace
              key="daily-cash"
              desktopLeftRail={
                <CashbookPeopleRail
                  key={selectedDate}
                  entries={currentDay.entries}
                  profiles={profiles}
                  pouchHandedOver={currentDay.pouchHandedOver}
                  activePersonFilter={personFilter}
                  onSelectPerson={handleSelectPerson}
                  onClearPersonFilter={handleClearPersonFilter}
                  onToggleHandedOver={handleTogglePouchHandedOver}
                />
              }
              modeFilter={modeFilter}
              onModeFilterChange={handleModeFilterChange}
              viewMode={ledgerViewMode}
              onViewModeChange={setLedgerViewMode}
              entries={currentDay.entries}
              search={search}
              onClearSearch={() => setSearch("")}
              totalIncome={currentSummary.totalIncome}
              totalExpenses={currentSummary.totalExpenses}
              incomeSuggestions={store.knownIncomeParties}
              expenseSuggestions={store.knownExpenseLabels}
              incomeQuickPick={DEFAULT_INCOME_PARTIES.slice(0, 4)}
              expenseQuickPick={DEFAULT_EXPENSE_LABELS.slice(0, 4)}
              dayUdhariOrders={dayUdhariOrders}
              pendingUdhariByCustomer={pendingUdhariByCustomer}
              incomeInputRef={incomeInputRef}
              expenseInputRef={expenseInputRef}
              products={store.products}
              partyRates={store.partyRates}
              allDays={store.days}
              allUdhariOrders={store.udhariOrders}
              udhariPayments={store.udhariPayments}
              selectedDate={selectedDate}
              udhariBillingCycles={store.udhariBillingCycles}
              onAddUdhariOrders={handleAddUdhariOrders}
              onOpenShopRates={openShopRates}
              onAddEntry={handleAddEntry}
              onUpdateEntry={handleUpdateEntry}
              onDeleteEntry={handleDeleteEntry}
              onOpenUdhariDrawer={(cust) => openUdhariDrawer(cust, selectedDate)}
              onDeleteUdhariOrder={handleDeleteUdhariOrder}
              onOpenCustomerUdhari={openCustomerUdhari}
              personFilter={personFilter}
              onClearPersonFilter={handleClearPersonFilter}
            />
          </main>
        ) : activeView === "udhari" ? (
          <main className="motion-fade-enter flex min-h-0 flex-1 flex-col">
            <UdhariView
              store={store}
              selectedDate={selectedDate}
              todayISO={todayISO}
              search={search}
              selectedCustomer={selectedUdhariCustomer}
              onSelectCustomer={setSelectedUdhariCustomer}
              selectedMonthKey={udhariMonthFilter}
              onSelectMonthKey={setUdhariMonthFilter}
              onOpenAddOrder={(cust) =>
                openUdhariDrawer(cust, todayISO || selectedDate)
              }
              onDeleteOrder={handleDeleteUdhariOrder}
              onEditOrder={openEditUdhariOrder}
              onRecordPayment={handleRecordUdhariPayment}
              onDeletePayment={handleDeleteUdhariPayment}
              onAddProduct={handleAddProduct}
              onUpdateProduct={handleUpdateProduct}
              onDeleteProduct={handleDeleteProduct}
              onInspectDate={(date) => {
                setSelectedDate(clampToToday(date, todayISO));
                setActiveView("daily");
              }}
              onModalOpenChange={setUdhariProductsOpen}
              partyChannels={store.partyChannels}
              onSetPartyChannel={handleSetPartyChannel}
              udhariBillCutoffs={store.udhariBillCutoffs}
              onUpdateUdhariBillCutoff={handleUpdateUdhariBillCutoff}
              udhariBillingCycles={store.udhariBillingCycles}
              onSetUdhariBillingCycle={handleSetUdhariBillingCycle}
            />
          </main>
        ) : activeView === "preorders" ? (
          <main className="motion-fade-enter flex min-h-0 flex-1 flex-col">
            <PreOrdersView
              store={store}
              todayISO={todayISO}
              search={search}
              onSearchChange={setSearch}
              onOpenNewPreOrder={() => openPreOrderDrawer()}
              onEditPreOrder={openEditPreOrder}
              onDeletePreOrder={handleDeletePreOrder}
              onCancelPreOrder={handleCancelPreOrder}
              onSetPreOrderStatus={handleSetPreOrderStatus}
              onDeliverPreOrder={handleDeliverPreOrder}
            />
          </main>
        ) : (
          <main className="motion-fade-enter flex-1">
            <MonthlyStatementView
              statement={activeStatement}
              store={store}
              availableMonths={availableMonths}
              todayISO={todayISO}
              onSelectMonth={handleSelectStatementMonth}
              onSelectCustomRange={handleSelectCustomRange}
              onInspectDate={(date) => {
                // A future day would show a Cashbook the clamp then refuses to
                // write to — the entry lands on today and appears to vanish.
                setSelectedDate(clampToToday(date, todayISO));
                setActiveView("daily");
              }}
              onOpenUdhari={(monthKey) => {
                setUdhariMonthFilter(monthKey ?? null);
                setSelectedUdhariCustomer(null);
                setActiveView("udhari");
              }}
              onModalOpenChange={setStatementModalOpen}
              partyChannels={store.partyChannels}
              udhariPartyKeys={udhariPartyKeys}
              onSetPartyChannel={handleSetPartyChannel}
              daysByDate={store.days}
              udhariOrders={store.udhariOrders}
            />
          </main>
        )}
      </div>

      {hydrated ? (
        <OnlineEntrySheet
          open={onlineEntryOpen}
          onOpenChange={setOnlineEntryOpen}
          knownIncomeParties={store.knownIncomeParties}
          knownExpenseLabels={store.knownExpenseLabels}
          partyChannels={store.partyChannels}
          udhariPartyKeys={udhariPartyKeys}
          targetDate={onlineEntryTargetDate ?? undefined}
          pendingUdhariByCustomer={pendingUdhariBalances}
          onOpenUdhariDrawer={openCustomerUdhari}
          onAddEntry={handleAddOnlineEntry}
        />
      ) : null}

      {hydrated ? (
        <DispatchMatrixSheet
          open={dispatchOpen}
          onOpenChange={setDispatchOpen}
          selectedDate={selectedDate}
          todayISO={todayISO}
          store={store}
          onSave={handleSaveDispatchMatrix}
        />
      ) : null}

      <UdhariOrderSheet
        // Remounting on the edit target is what re-initialises the form fields:
        // the sheet seeds its state once and must not chase prop changes.
        key={
          editingUdhariOrder
            ? `edit-${editingUdhariOrder.id}-${udhariDrawerSession}`
            : `add-${udhariDrawerSession}`
        }
        open={udhariDrawerOpen}
        onOpenChange={(next) => {
          setUdhariDrawerOpen(next);
          if (!next) setEditingUdhariOrder(null);
        }}
        defaultDate={udhariDrawerDate || todayISO || selectedDate}
        initialCustomer={udhariDrawerCustomer}
        products={store.products}
        knownUdhariCustomers={store.knownUdhariCustomers}
        knownIncomeParties={store.knownIncomeParties}
        partyChannels={store.partyChannels}
        udhariPartyKeys={udhariPartyKeys}
        partyRates={store.partyRates}
        allDays={store.days}
        allUdhariOrders={store.udhariOrders}
        onAddOrder={handleAddUdhariOrder}
        onAddOrders={handleAddUdhariOrders}
        onOrderSaved={(customer) => {
          if (activeView === "udhari") {
            setSelectedUdhariCustomer(customer);
          }
        }}
        editOrder={editingUdhariOrder}
        onUpdateOrder={handleUpdateUdhariOrder}
        allocatedAmount={editingUdhariAllocated}
      />

      <PreOrderSheet
        key={
          editingPreOrder
            ? `edit-preorder-${editingPreOrder.id}-${preOrderDrawerSession}`
            : `add-preorder-${preOrderDrawerSession}`
        }
        open={preOrderDrawerOpen}
        onOpenChange={(next) => {
          setPreOrderDrawerOpen(next);
          if (!next) setEditingPreOrder(null);
        }}
        todayISO={todayISO || getTodayISO()}
        initialCustomer={preOrderDrawerCustomer}
        products={store.products}
        knownIncomeParties={store.knownIncomeParties}
        knownUdhariCustomers={store.knownUdhariCustomers}
        partyChannels={store.partyChannels}
        udhariPartyKeys={udhariPartyKeys}
        partyRates={store.partyRates}
        allDays={store.days}
        allUdhariOrders={store.udhariOrders}
        editOrder={editingPreOrder}
        onAddPreOrder={handleAddPreOrder}
        onUpdatePreOrder={handleUpdatePreOrder}
        onPreOrderSaved={(customer) => {
          setPreOrderDrawerCustomer(customer);
        }}
      />

      <ShopRatesSheet
        key={`shop-rates-${ratesSheetSession}`}
        open={ratesSheetOpen}
        onOpenChange={setRatesSheetOpen}
        initialParty={ratesSheetParty}
        products={store.products}
        knownIncomeParties={store.knownIncomeParties}
        knownUdhariCustomers={store.knownUdhariCustomers}
        partyRates={store.partyRates}
        partyChannels={store.partyChannels}
        udhariPartyKeys={udhariPartyKeys}
        allDays={store.days}
        allUdhariOrders={store.udhariOrders}
        onSavePartyRates={handleSavePartyRates}
        onSaveCatalogDefaults={handleSaveCatalogDefaults}
        onAddProduct={handleAddProduct}
      />

      <ReconcileSheet
        open={reconcileOpen}
        focusTarget={reconcileFocus}
        onOpenChange={setReconcileOpen}
        summary={currentSummary}
        allSummaries={allSummaries}
        cashBoxMode={store.cashBoxMode}
        onChangeCashBoxMode={handleChangeCashBoxMode}
        onSetOpeningOverride={(openingCashOverride) =>
          updateCurrentDayFields((day) => ({ ...day, openingCashOverride }))
        }
        onSetCashAdded={(cashAdded) =>
          updateCurrentDayFields((day) => ({ ...day, cashAdded }))
        }
        onSetCashAddedSource={(cashAddedSource: CashAddedSource) =>
          updateCurrentDayFields((day) => ({ ...day, cashAddedSource }))
        }
        onSetCashDeposited={(cashDeposited) =>
          updateCurrentDayFields((day) => ({ ...day, cashDeposited }))
        }
        onSetCashDepositedTarget={(cashDepositedTarget: CashDepositedTarget) =>
          updateCurrentDayFields((day) => ({ ...day, cashDepositedTarget }))
        }
        onSetActualCashCountForDate={(date, actualCashCount) =>
          updateDayFields(date, (day) => ({ ...day, actualCashCount }))
        }
        onSetDayNote={(note) =>
          updateCurrentDayFields((day) => ({
            ...day,
            note: note.trim() ? note : undefined,
          }))
        }
      />
      </div>
    </PartyChannelContext.Provider>
    </ProfileContext.Provider>
  );
}
