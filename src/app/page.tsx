"use client";

import * as React from "react";
import { Columns2, LayoutGrid, List } from "lucide-react";
import { toast } from "sonner";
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
import { PreOrderSheet, type PreOrderPayload } from "@/components/PreOrderSheet";
import { PreOrdersView } from "@/components/PreOrdersView";
import {
  FirstVisitProfilePicker,
  ProfileContext,
  type ProfileControls,
} from "@/components/Profiles";
import { ReconcileSheet } from "@/components/ReconcileSheet";
import {
  ShopRatesSheet,
  type CatalogDefaultUpdate,
} from "@/components/ShopRatesSheet";
import { TopBar } from "@/components/TopBar";
import {
  UdhariOrderSheet,
  type UdhariOrderPayload,
} from "@/components/UdhariOrderSheet";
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
  formatINR,
  formatMonthShort,
  formatMonthYear,
  formatShortDate,
  getCurrentYearMonth,
  getDefaultEntryLabel,
  getTodayISO,
  getYearMonth,
  shiftDate,
  shiftYearMonth,
} from "@/lib/format";
import {
  createEmptyStore,
  createSampleStore,
  DEFAULT_EXPENSE_LABELS,
  DEFAULT_INCOME_PARTIES,
  loadDemoStoreRaw,
  loadLocalStoreRaw,
  normalizeAccrualMonth,
  normalizeStore,
  readDemoSessionMarker,
  saveDemoStore,
  saveStore,
  stampStore,
  STORAGE_KEY,
  writeDemoSessionMarker,
} from "@/lib/storage";
import {
  createSyncOp,
  enqueueOutboxOps,
  fetchAuthSession,
  flushOutboxOnUnload,
  getOrCreateDeviceId,
  logoutSession,
  pullSyncDelta,
  pushOutboxBatch,
  readClientSyncMeta,
  readOutbox,
  writeClientSyncMeta,
  writeOutbox,
} from "@/lib/sync-client";
import {
  applySyncOperationToStore,
  mergeSyncPullIntoStore,
} from "@/lib/sync-merge";
import type { AssistantRateUpdateOffer } from "@/lib/assistant/types";
import { findLatestPouchCheckpoint } from "@/lib/pouch-checkpoint";
import { computePriorMonthBagState } from "@/lib/prior-month-bag";
import {
  canEditOrderToAmount,
  computeUdhariCustomerSummaries,
  computeUdhariTotals,
  moveUdhariBillCutoff,
  moveUdhariBillingCycle,
  normalizeCustomerKey,
  normalizeDeliveryCharge,
  planCustomerRename,
  resolveCustomerBranches,
  resolveUdhariBillingCycle,
} from "@/lib/udhari";
import { normalizePreOrder, planPreOrderDelivery } from "@/lib/preorders";
import {
  CHANNEL_LABELS,
  collectUdhariPartyKeys,
  movePartyChannelOverride,
  normalizePartyKey,
  resolvePartyChannel,
} from "@/lib/party-channels";
import {
  buildDispatchCommitPlan,
  type DispatchRowInput,
} from "@/lib/dispatch-matrix";
import {
  arePartyRatesEqual,
  normalizePartyRates,
  normalizeProductKey,
  normalizeSaleLineItems,
  renamePartyRatesKey,
  sanitizeSaleLineItemsForEntry,
  setPartyProductRate,
  setPartyRatesForItems,
} from "@/lib/party-rates";
import {
  collectUsedProfileIds,
  createProfile,
  normalizeProfiles,
  normalizePouchHandedOver,
  readActiveProfileId,
  resolveProfileName,
  sanitizeEntrySettlementFields,
  writeActiveProfileId,
} from "@/lib/cash-profiles";
import {
  type CashAddedSource,
  type CashBoxMode,
  type CashDepositedTarget,
  type CashProfile,
  type ChangeReimburseMode,
  type CustomerChannel,
  type EntryType,
  type LedgerEntry,
  type LedgerStore,
  type PartyRateMap,
  type PaymentMode,
  type PreOrder,
  type PreOrderSettlementMode,
  type ProductItem,
  type SaleLineItem,
  type UdhariBillCutoff,
  type UdhariBillingCycle,
  type UdhariOrder,
  type UdhariPayment,
} from "@/types/ledger";
import {
  type SyncBackend,
  type SyncOperation,
  type SyncStatus,
} from "@/types/sync";

const RETRY_DELAYS_MS = [500, 1500, 3000] as const;
const POLL_INTERVAL_MS = 30_000;

type AuthState = "checking" | "locked" | "misconfigured" | "unlocked";

/** Entries may never be filed into the future — a future row would be counted
 *  by a statement whose letterhead says "as of today". */
function clampToToday(date: string, today?: string | null): string {
  return today && date > today ? today : date;
}

function roundMoney(value: number): number {
  return Number.isFinite(value) ? Math.round(value * 100) / 100 : 0;
}

function prependUniqueLabel(list: string[], value: string): string[] {
  const trimmed = value.trim();
  if (!trimmed) return list;
  const lower = trimmed.toLowerCase();
  if (list.some((item) => item.trim().toLowerCase() === lower)) {
    return list;
  }
  return [trimmed, ...list];
}

function extractUdhariPaymentNote(entryNote?: string): string | undefined {
  if (!entryNote) return undefined;
  const trimmed = entryNote.trim();
  if (!trimmed || trimmed === "Udhari payment") return undefined;
  if (trimmed.startsWith("Udhari · ")) {
    return trimmed.slice("Udhari · ".length).trim() || undefined;
  }
  return trimmed;
}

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
  const storeRef = React.useRef<LedgerStore>(store);
  const deviceIdRef = React.useRef<string>("web");
  const demoModeRef = React.useRef(false);
  const modalOpenRef = React.useRef(false);
  const syncInFlightRef = React.useRef(false);
  const resyncRequestedRef = React.useRef(false);
  const debounceTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const retryTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryCountRef = React.useRef(0);
  const syncFnRef = React.useRef<
    ((opts?: { pullAfter?: boolean; manual?: boolean }) => Promise<void>) | null
  >(null);
  // The Alt+2 shortcut lives above the opener in source order, so it reads
  // the latest opener through a ref instead of a stale closure.
  const openOnlineEntryRef = React.useRef<
    ((targetDate?: string) => void) | null
  >(null);

  const syncOutboxAndPull = React.useCallback(
    async (opts?: { pullAfter?: boolean; manual?: boolean }) => {
      // Demo mode is a browser-only sample sandbox: never read or write the
      // real outbox or talk to live sync routes.
      if (demoModeRef.current) return;
      if (syncInFlightRef.current) {
        resyncRequestedRef.current = true;
        return;
      }

      syncInFlightRef.current = true;
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      setSyncStatus("syncing");

      let keepRetrying = false;
      let shouldPull = Boolean(opts?.pullAfter);
      let isManual = Boolean(opts?.manual);

      try {
        while (true) {
          resyncRequestedRef.current = false;
          const deviceId = deviceIdRef.current || getOrCreateDeviceId();
          deviceIdRef.current = deviceId;

          // 1. Push any queued local operations
          const currentOutbox = readOutbox();
          if (currentOutbox.length > 0) {
            const pushRes = await pushOutboxBatch(currentOutbox, deviceId);
            if (!pushRes.ok) {
              if (pushRes.unauthorized) {
                writeClientSyncMeta({ wasAuthenticated: false });
                setAuthState("locked");
                setSyncStatus("error");
                return;
              }
              if (pushRes.status && pushRes.status >= 400 && pushRes.status < 500) {
                setSyncStatus("error");
                toast.error(pushRes.error || "Sync rejected by server");
                return;
              }
              setSyncStatus("offline");
              keepRetrying = true;
              if (isManual) {
                toast.error("Offline — changes saved in browser and queued to sync");
              }
              return;
            }

            const pushedIds = new Set(currentOutbox.map((op) => op.opId));
            const latestOutbox = readOutbox();
            const remaining = latestOutbox.filter((op) => !pushedIds.has(op.opId));
            writeOutbox(remaining);
            setPendingSyncCount(remaining.length);
            retryCountRef.current = 0;

            const nowMs = Date.now();
            setLastSyncedAt(nowMs);
            setSyncBackend(pushRes.data.backend);
            writeClientSyncMeta({
              lastSyncedAt: nowMs,
              backend: pushRes.data.backend,
            });
            saveStore(storeRef.current, { dirty: remaining.length > 0 });
          }

          // 2. Pull remote updates if requested
          if (shouldPull) {
            const meta = readClientSyncMeta();
            const pullRes = await pullSyncDelta(meta.cursor);
            if (!pullRes.ok) {
              if (pullRes.unauthorized) {
                writeClientSyncMeta({ wasAuthenticated: false });
                setAuthState("locked");
                setSyncStatus("error");
                return;
              }
              setSyncStatus(readOutbox().length > 0 ? "offline" : "error");
              if (isManual) {
                toast.error("Could not reach server to refresh");
              }
              return;
            }

            const { data } = pullRes;
            const hasChanges =
              data.mode === "full" ||
              data.changes.ledgerEntries.length > 0 ||
              data.changes.dayReconciliations.length > 0 ||
              data.changes.products.length > 0 ||
              data.changes.udhariOrders.length > 0 ||
              data.changes.udhariPayments.length > 0 ||
              (data.changes.preOrders?.length ?? 0) > 0 ||
              data.changes.settings !== null;

            if (hasChanges) {
              const pendingAfterPush = readOutbox();
              const merged = mergeSyncPullIntoStore(
                storeRef.current,
                data,
                pendingAfterPush
              );
              storeRef.current = merged;
              setStore(merged);
              saveStore(merged, { dirty: pendingAfterPush.length > 0 });
            }

            const nowMs = Date.now();
            setLastSyncedAt(nowMs);
            setSyncBackend(data.backend);
            writeClientSyncMeta({
              cursor: data.cursor,
              lastSyncedAt: nowMs,
              backend: data.backend,
              wasAuthenticated: true,
            });
          }

          if (resyncRequestedRef.current || readOutbox().length > 0) {
            shouldPull = false;
            isManual = false;
            continue;
          }
          break;
        }

        const remainingCount = readOutbox().length;
        setPendingSyncCount(remainingCount);
        setSyncStatus(remainingCount > 0 ? "offline" : "synced");
        if (isManual && remainingCount === 0) {
          toast.success("Ledger synced");
        }
      } finally {
        syncInFlightRef.current = false;
        if (keepRetrying) {
          if (retryCountRef.current < RETRY_DELAYS_MS.length) {
            const delay = RETRY_DELAYS_MS[retryCountRef.current];
            retryCountRef.current += 1;
            retryTimerRef.current = setTimeout(() => {
              retryTimerRef.current = null;
              if (readOutbox().length > 0) {
                void syncFnRef.current?.({ pullAfter: true });
              }
            }, delay);
          } else {
            retryCountRef.current = 0;
          }
        }
      }
    },
    []
  );

  React.useEffect(() => {
    syncFnRef.current = syncOutboxAndPull;
  }, [syncOutboxAndPull]);

  const commitMutation = React.useCallback(
    (
      updater: (prev: LedgerStore) => LedgerStore,
      ops: SyncOperation[],
      opts?: { debounceMs?: number }
    ) => {
      const current = storeRef.current;
      const next = updater(current);
      if (next === current) return;

      const maxOpTs = ops.reduce(
        (max, op) => Math.max(max, op.clientTs),
        current.updatedAt ?? 0
      );
      const stamped = stampStore(next, maxOpTs - 1);
      storeRef.current = stamped;

      if (demoModeRef.current) {
        // Persist only inside the demo namespace; never queue to the live
        // outbox and never touch the real ledger snapshot.
        saveDemoStore(stamped);
        setStore(stamped);
        return;
      }

      saveStore(stamped, { dirty: true });
      setStore(stamped);

      const nextOutbox = enqueueOutboxOps(ops);
      setPendingSyncCount(nextOutbox.length);

      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }

      const debounceMs = opts?.debounceMs ?? 0;
      if (debounceMs > 0) {
        debounceTimerRef.current = setTimeout(() => {
          debounceTimerRef.current = null;
          void syncOutboxAndPull({ pullAfter: false });
        }, debounceMs);
      } else {
        void syncOutboxAndPull({ pullAfter: false });
      }
    },
    [syncOutboxAndPull]
  );

  const persistProfiles = React.useCallback(
    (nextProfiles: CashProfile[]) => {
      const normalized = normalizeProfiles(nextProfiles);
      commitMutation(
        (prev) => ({ ...prev, profiles: normalized }),
        [createSyncOp("update_settings", { profiles: normalized })]
      );
      return normalized;
    },
    [commitMutation]
  );

  const handleSelectProfile = React.useCallback((profileId: string) => {
    const current = normalizeProfiles(storeRef.current.profiles);
    if (!current.some((profile) => profile.id === profileId)) return;
    setActiveProfileId(profileId);
    writeActiveProfileId(profileId);
  }, []);

  const handleCreateProfile = React.useCallback(
    (name: string, opts?: { select?: boolean }): CashProfile | null => {
      const current = normalizeProfiles(storeRef.current.profiles);
      if (!name.trim()) {
        toast.error("Enter a profile name");
        return null;
      }
      const created = createProfile(name, current);
      if (!created) {
        toast.error("A profile with that name already exists");
        return null;
      }
      persistProfiles([...current, created]);
      if (opts?.select) {
        setActiveProfileId(created.id);
        writeActiveProfileId(created.id);
      }
      toast.success(`Profile added · ${created.name}`);
      return created;
    },
    [persistProfiles]
  );

  const handleRenameProfile = React.useCallback(
    (profileId: string, name: string): boolean => {
      const current = normalizeProfiles(storeRef.current.profiles);
      const trimmed = name.trim();
      if (!trimmed) {
        toast.error("Enter a profile name");
        return false;
      }
      if (!current.some((profile) => profile.id === profileId)) return false;
      if (
        current.some(
          (profile) =>
            profile.id !== profileId &&
            profile.name.trim().toLowerCase() === trimmed.toLowerCase()
        )
      ) {
        toast.error("A profile with that name already exists");
        return false;
      }
      const target = current.find((profile) => profile.id === profileId);
      if (target && target.name === trimmed) return true;
      persistProfiles(
        current.map((profile) =>
          profile.id === profileId ? { ...profile, name: trimmed } : profile
        )
      );
      return true;
    },
    [persistProfiles]
  );

  const handleDeleteProfile = React.useCallback(
    (profileId: string) => {
      const current = normalizeProfiles(storeRef.current.profiles);
      if (current.length <= 1) return;
      const inUse = collectUsedProfileIds(storeRef.current.days).has(profileId);
      if (inUse) {
        toast.error("Profile is in use by tagged entries — rename it instead");
        return;
      }
      const removed = current.find((profile) => profile.id === profileId);
      if (!removed) return;
      const next = current.filter((profile) => profile.id !== profileId);
      persistProfiles(next);
      if (effectiveActiveProfileId === profileId && next.length > 0) {
        setActiveProfileId(next[0].id);
        writeActiveProfileId(next[0].id);
      }
      toast(`Removed ${removed.name}`);
    },
    [effectiveActiveProfileId, persistProfiles]
  );

  const profileControls = React.useMemo<ProfileControls>(
    () => ({
      profiles,
      activeProfileId: effectiveActiveProfileId,
      activeProfileName,
      usedProfileIds,
      onSelectProfile: handleSelectProfile,
      onCreateProfile: handleCreateProfile,
      onRenameProfile: handleRenameProfile,
      onDeleteProfile: handleDeleteProfile,
    }),
    [
      profiles,
      effectiveActiveProfileId,
      activeProfileName,
      usedProfileIds,
      handleSelectProfile,
      handleCreateProfile,
      handleRenameProfile,
      handleDeleteProfile,
    ]
  );

  const initializeWorkspaceDates = React.useCallback((today: string) => {
    setTodayISO(today);
    setSelectedDate(today);
    setStatementMode("monthly");
    setStatementMonth(getCurrentYearMonth(today));
    setCustomEnd(today);
    setCustomStart(shiftDate(today, -2));
  }, []);

  const hydrateAndSync = React.useCallback(async () => {
    deviceIdRef.current = getOrCreateDeviceId();
    const today = getTodayISO();

    const activateDemoWorkspace = () => {
      const savedDemo = loadDemoStoreRaw();
      const demoStore = savedDemo ?? stampStore(createSampleStore());
      if (!savedDemo) saveDemoStore(demoStore);
      demoModeRef.current = true;
      setDemoMode(true);
      writeDemoSessionMarker(true);
      storeRef.current = demoStore;
      setStore(demoStore);
      setPinRequired(true);
      setSyncBackend("local");
      setSyncStatus("idle");
      setPendingSyncCount(0);
      setLastSyncedAt(null);
      setAuthState("unlocked");
      initializeWorkspaceDates(today);
      setHydrated(true);
    };

    const session = await fetchAuthSession();

    // Server unreachable — allow offline access only if device previously
    // authenticated (or local mode). A remembered demo session stays in its
    // own sandbox and never falls back to the live offline cache.
    if (!session) {
      if (readDemoSessionMarker()) {
        activateDemoWorkspace();
        return;
      }
      const localStore = loadLocalStoreRaw();
      const clientMeta = readClientSyncMeta();
      const outbox = readOutbox();
      setPendingSyncCount(outbox.length);
      setLastSyncedAt(clientMeta.lastSyncedAt);
      if (
        (clientMeta.wasAuthenticated || clientMeta.backend === "local") &&
        localStore
      ) {
        storeRef.current = localStore;
        setStore(localStore);
        setSyncBackend(clientMeta.backend);
        setSyncStatus("offline");
        setAuthState("unlocked");
        initializeWorkspaceDates(today);
        setHydrated(true);
        return;
      }
      setSyncStatus("offline");
      setAuthState("locked");
      return;
    }

    // Demo PIN session: isolated browser sample store, no live sync at all.
    if (session.demo) {
      activateDemoWorkspace();
      return;
    }

    demoModeRef.current = false;
    setDemoMode(false);
    writeDemoSessionMarker(false);

    const localStore = loadLocalStoreRaw();
    const clientMeta = readClientSyncMeta();
    const outbox = readOutbox();
    setPendingSyncCount(outbox.length);
    setLastSyncedAt(clientMeta.lastSyncedAt);

    setPinRequired(session.pinRequired);
    setSyncBackend(session.backend);

    if (session.misconfigured) {
      setAuthState("misconfigured");
      return;
    }

    if (session.pinRequired && !session.authenticated) {
      setAuthState("locked");
      return;
    }

    // Authenticated (or PIN not required in local mode)
    setAuthState("unlocked");
    const backendChanged =
      clientMeta.backend !== null && clientMeta.backend !== session.backend;
    let effectiveCursor = backendChanged ? null : clientMeta.cursor;
    writeClientSyncMeta({
      wasAuthenticated: true,
      backend: session.backend,
      ...(backendChanged ? { cursor: null } : {}),
    });

    // Push any pending outbox items before pulling
    let pushFailedOffline = false;
    if (outbox.length > 0) {
      const pushRes = await pushOutboxBatch(outbox, deviceIdRef.current);
      if (pushRes.ok) {
        const pushedIds = new Set(outbox.map((op) => op.opId));
        const remaining = readOutbox().filter((op) => !pushedIds.has(op.opId));
        writeOutbox(remaining);
        setPendingSyncCount(remaining.length);
      } else if (pushRes.unauthorized) {
        writeClientSyncMeta({ wasAuthenticated: false });
        setAuthState("locked");
        return;
      } else {
        pushFailedOffline = true;
      }
    }

    const pullRes = await pullSyncDelta(effectiveCursor);
    if (!pullRes.ok && pullRes.unauthorized) {
      writeClientSyncMeta({ wasAuthenticated: false });
      setAuthState("locked");
      return;
    }

    if (pullRes.ok) {
      const pullData = pullRes.data;
      const pendingNow = readOutbox();

      // If local store existed before full-pull cursor, verify empty state carefully
      let resolved: LedgerStore;
      if (pullData.isEmpty && pendingNow.length === 0) {
        if (pullData.backend === "local") {
          const initialLocal =
            localStore ?? stampStore(createSampleStore());
          resolved = initialLocal;
          const seedOp = createSyncOp("replace_store", { store: initialLocal });
          const seedRes = await pushOutboxBatch([seedOp], deviceIdRef.current);
          if (seedRes.ok) {
            effectiveCursor = seedRes.data.cursor;
          }
        } else {
          // Brand-new empty Supabase DB: start clean rather than seeding fake 28 Nov sample
          resolved = createEmptyStore();
        }
      } else {
        resolved = mergeSyncPullIntoStore(localStore, pullData, pendingNow);
        effectiveCursor = pullData.cursor;
      }

      storeRef.current = resolved;
      setStore(resolved);
      saveStore(resolved, { dirty: pendingNow.length > 0 });
      const nowMs = Date.now();
      setLastSyncedAt(nowMs);
      setPendingSyncCount(pendingNow.length);
      setSyncStatus(
        pushFailedOffline || pendingNow.length > 0 ? "offline" : "synced"
      );
      writeClientSyncMeta({
        cursor: effectiveCursor,
        lastSyncedAt: nowMs,
        backend: pullData.backend,
        wasAuthenticated: true,
      });
    } else if (localStore) {
      storeRef.current = localStore;
      setStore(localStore);
      setSyncStatus("offline");
    } else {
      const empty = createEmptyStore();
      storeRef.current = empty;
      setStore(empty);
      setSyncStatus("offline");
    }

    initializeWorkspaceDates(today);
    setHydrated(true);
  }, [initializeWorkspaceDates]);

  React.useEffect(() => {
    const timer = setTimeout(() => {
      void hydrateAndSync();
    }, 0);
    return () => clearTimeout(timer);
  }, [hydrateAndSync]);

  React.useEffect(() => {
    if (!hydrated || authState !== "unlocked" || demoMode) return;

    const flushIfPending = () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      const pending = readOutbox();
      if (pending.length > 0) {
        flushOutboxOnUnload(pending, deviceIdRef.current);
      }
    };

    const resyncOnActive = () => {
      const currentToday = getTodayISO();
      setTodayISO((prev) => {
        if (prev && prev !== currentToday) {
          setSelectedDate(currentToday);
        }
        return prev === currentToday ? prev : currentToday;
      });
      void syncOutboxAndPull({ pullAfter: true });
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        flushIfPending();
      } else if (document.visibilityState === "visible") {
        resyncOnActive();
      }
    };

    const handleStorage = (e: StorageEvent) => {
      if (e.key !== STORAGE_KEY || !e.newValue) return;
      try {
        const parsed = normalizeStore(JSON.parse(e.newValue));
        if (parsed && (parsed.updatedAt ?? 0) > (storeRef.current.updatedAt ?? 0)) {
          storeRef.current = parsed;
          setStore(parsed);
        }
      } catch {
        // Ignore malformed cross-tab payload.
      }
    };

    const pollTimer = setInterval(() => {
      if (
        document.visibilityState === "visible" &&
        (typeof navigator === "undefined" || navigator.onLine)
      ) {
        void syncOutboxAndPull({ pullAfter: true });
      }
    }, POLL_INTERVAL_MS);

    window.addEventListener("pagehide", flushIfPending);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("focus", resyncOnActive);
    window.addEventListener("online", resyncOnActive);
    window.addEventListener("storage", handleStorage);

    return () => {
      clearInterval(pollTimer);
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      window.removeEventListener("pagehide", flushIfPending);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("focus", resyncOnActive);
      window.removeEventListener("online", resyncOnActive);
      window.removeEventListener("storage", handleStorage);
    };
  }, [hydrated, authState, demoMode, syncOutboxAndPull]);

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
  const handleSetPartyChannel = React.useCallback(
    (party: string, channel: CustomerChannel) => {
      const key = normalizePartyKey(party);
      if (!key) return;
      const current = storeRef.current;
      if (
        resolvePartyChannel(
          party,
          current.partyChannels,
          collectUdhariPartyKeys(current)
        ) === channel
      ) {
        return;
      }
      const partyChannels = {
        ...(current.partyChannels ?? {}),
        [key]: channel,
      };
      commitMutation(
        (prev) => ({ ...prev, partyChannels }),
        [createSyncOp("update_settings", { partyChannels })]
      );
      toast.success(`${party.trim()} · ${CHANNEL_LABELS[channel]}`, {
        description:
          channel === "wholesale"
            ? "Counted as a shop account in every split."
            : "Counted as a direct buyer in every split.",
      });
    },
    [commitMutation]
  );

  /**
   * Persist a customer's "Bill sent till" cutoff (or clear it with `null`).
   * `update_settings` replaces the stored map wholesale, so the op always
   * carries the complete next map — `{}` when the last cutoff is cleared.
   */
  const handleUpdateUdhariBillCutoff = React.useCallback(
    (customer: string, cutoff: UdhariBillCutoff | null) => {
      const key = normalizeCustomerKey(customer);
      if (!key) return;
      const nextCutoffs: Record<string, UdhariBillCutoff> = {
        ...(storeRef.current.udhariBillCutoffs ?? {}),
      };
      if (cutoff) {
        nextCutoffs[key] = cutoff;
      } else {
        delete nextCutoffs[key];
      }
      commitMutation(
        (prev) => ({ ...prev, udhariBillCutoffs: nextCutoffs }),
        [createSyncOp("update_settings", { udhariBillCutoffs: nextCutoffs })]
      );
    },
    [commitMutation]
  );

  /**
   * Persist a customer's billing cycle (`regular` ↔ `monthly`). The op carries
   * the complete next map; toggling back to `regular` writes the explicit
   * value (never deletes the key) so offline outbox coalescing can never
   * resurrect an earlier `monthly` flip.
   */
  const handleSetUdhariBillingCycle = React.useCallback(
    (customer: string, cycle: UdhariBillingCycle) => {
      const key = normalizeCustomerKey(customer);
      if (!key) return;
      const current = storeRef.current;
      if (
        resolveUdhariBillingCycle(customer, current.udhariBillingCycles) ===
        cycle
      ) {
        return;
      }
      const udhariBillingCycles: Record<string, UdhariBillingCycle> = {
        ...(current.udhariBillingCycles ?? {}),
        [key]: cycle,
      };
      commitMutation(
        (prev) => ({ ...prev, udhariBillingCycles }),
        [createSyncOp("update_settings", { udhariBillingCycles })]
      );
      toast.success(
        `${customer.trim()} · ${cycle === "monthly" ? "Monthly billing" : "Regular billing"}`,
        {
          description:
            cycle === "monthly"
              ? "WhatsApp bills default to month-by-month and Khata groups by month."
              : "Back to the regular running Khata bill.",
        }
      );
    },
    [commitMutation]
  );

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
  const withUdhariChannel = (
    customer: string,
    channel: CustomerChannel | undefined,
    base: Record<string, CustomerChannel> | undefined
  ): Record<string, CustomerChannel> | undefined => {
    if (!channel || !customer.trim()) return base;
    const current = storeRef.current;
    const keys = collectUdhariPartyKeys(current);
    keys.add(normalizePartyKey(customer));
    if (resolvePartyChannel(customer, base, keys) === channel) return base;
    return {
      ...(base ?? {}),
      [normalizePartyKey(customer)]: channel,
    };
  };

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
  const handleSavePartyRates = React.useCallback(
    (nextPartyRates: PartyRateMap) => {
      const current = storeRef.current;
      const normalized = normalizePartyRates(nextPartyRates);
      if (arePartyRatesEqual(normalized, current.partyRates)) return;
      commitMutation(
        (prev) => ({ ...prev, partyRates: normalized }),
        [createSyncOp("update_settings", { partyRates: normalized })]
      );
    },
    [commitMutation]
  );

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
  const handleSaveDispatchMatrix = React.useCallback(
    ({
      targetDate,
      rows,
    }: {
      targetDate: string;
      rows: DispatchRowInput[];
    }): boolean => {
      const current = storeRef.current;
      const nowISO = new Date().toISOString();
      const plan = buildDispatchCommitPlan({
        targetDate,
        todayISO: todayISO || null,
        rows,
        products: current.products,
        activeProfileId: effectiveActiveProfileId ?? undefined,
        nowISO,
      });
      if (!plan.ok) {
        toast.error(plan.error);
        return false;
      }

      const nextKnownIncome = plan.wholesaleShopNames.reduce(
        (list, name) => prependUniqueLabel(list, name),
        current.knownIncomeParties
      );

      const udhariShopNames: string[] = [];
      const seenUdhariKeys = new Set<string>();
      for (const order of plan.udhariOrdersToCreate) {
        const key = normalizePartyKey(order.customer);
        if (!key || seenUdhariKeys.has(key)) continue;
        seenUdhariKeys.add(key);
        udhariShopNames.push(order.customer.trim());
      }
      const nextKnownUdhari = udhariShopNames.reduce(
        (list, name) => prependUniqueLabel(list, name),
        current.knownUdhariCustomers
      );

      // Add explicit wholesale overrides only for shops that would otherwise
      // resolve `direct`; shops saved on Udhari become wholesale by themselves.
      const channelKeys = collectUdhariPartyKeys(current);
      for (const name of udhariShopNames) {
        channelKeys.add(normalizePartyKey(name));
      }
      const channelUpdates: Record<string, CustomerChannel> = {};
      for (const name of plan.wholesaleShopNames) {
        if (
          resolvePartyChannel(name, current.partyChannels, channelKeys) !==
          "wholesale"
        ) {
          channelUpdates[normalizePartyKey(name)] = "wholesale";
        }
      }
      const channelsChanged = Object.keys(channelUpdates).length > 0;
      const nextChannels = channelsChanged
        ? { ...(current.partyChannels ?? {}), ...channelUpdates }
        : current.partyChannels;

      let nextPartyRates = current.partyRates;
      for (const update of plan.rateUpdates) {
        nextPartyRates = setPartyRatesForItems(
          nextPartyRates,
          update.shopName,
          update.items
        );
      }
      const partyRatesChanged = !arePartyRatesEqual(
        nextPartyRates,
        current.partyRates
      );
      const partyRatesPatch =
        partyRatesChanged && nextPartyRates
          ? { partyRates: nextPartyRates }
          : {};

      const ops: SyncOperation[] = [];
      for (const entry of plan.entriesToCreate) {
        ops.push(
          createSyncOp("upsert_entry", { date: plan.entryDate, entry })
        );
      }
      for (const order of plan.udhariOrdersToCreate) {
        ops.push(createSyncOp("upsert_udhari_order", { order }));
      }
      const settingsPatch: {
        knownIncomeParties?: string[];
        knownUdhariCustomers?: string[];
        partyChannels?: Record<string, CustomerChannel>;
        partyRates?: PartyRateMap;
      } = {
        ...(nextKnownIncome !== current.knownIncomeParties
          ? { knownIncomeParties: nextKnownIncome }
          : {}),
        ...(nextKnownUdhari !== current.knownUdhariCustomers
          ? { knownUdhariCustomers: nextKnownUdhari }
          : {}),
        ...(channelsChanged ? { partyChannels: nextChannels } : {}),
        ...partyRatesPatch,
      };
      if (Object.keys(settingsPatch).length > 0) {
        ops.push(createSyncOp("update_settings", settingsPatch));
      }

      commitMutation((prev) => {
        const existingDay =
          prev.days[plan.entryDate] ?? createBlankDayRecord(plan.entryDate);
        return {
          ...prev,
          knownIncomeParties: nextKnownIncome,
          knownUdhariCustomers: nextKnownUdhari,
          ...(channelsChanged ? { partyChannels: nextChannels } : {}),
          ...partyRatesPatch,
          udhariOrders:
            plan.udhariOrdersToCreate.length > 0
              ? [...prev.udhariOrders, ...plan.udhariOrdersToCreate]
              : prev.udhariOrders,
          days:
            plan.entriesToCreate.length > 0
              ? {
                  ...prev.days,
                  [plan.entryDate]: {
                    ...existingDay,
                    entries: [...existingDay.entries, ...plan.entriesToCreate],
                  },
                }
              : prev.days,
        };
      }, ops);

      const entryIds = new Set(plan.entriesToCreate.map((entry) => entry.id));
      const orderIds = new Set(
        plan.udhariOrdersToCreate.map((order) => order.id)
      );

      toast.success(
        `Saved ${plan.activeShopCount} ${plan.activeShopCount === 1 ? "shop" : "shops"} · ${formatINR(plan.grandTotal)}`,
        {
          action: {
            label: "Undo",
            onClick: () => {
              const undoOps: SyncOperation[] = [
                ...plan.entriesToCreate.map((entry) =>
                  createSyncOp("delete_entry", {
                    id: entry.id,
                    date: plan.entryDate,
                  })
                ),
                ...plan.udhariOrdersToCreate.map((order) =>
                  createSyncOp("delete_udhari_order", { id: order.id })
                ),
              ];
              if (undoOps.length === 0) return;
              commitMutation((prev) => {
                const day = prev.days[plan.entryDate];
                const nextEntries = day
                  ? day.entries.filter((entry) => !entryIds.has(entry.id))
                  : [];
                const entriesChanged = Boolean(
                  day && nextEntries.length !== day.entries.length
                );
                const nextOrders =
                  orderIds.size > 0
                    ? prev.udhariOrders.filter(
                        (order) => !orderIds.has(order.id)
                      )
                    : prev.udhariOrders;
                const ordersChanged =
                  nextOrders.length !== prev.udhariOrders.length;
                if (!entriesChanged && !ordersChanged) return prev;
                return {
                  ...prev,
                  udhariOrders: nextOrders,
                  ...(entriesChanged && day
                    ? {
                        days: {
                          ...prev.days,
                          [plan.entryDate]: {
                            ...day,
                            entries: nextEntries,
                          },
                        },
                      }
                    : {}),
                };
              }, undoOps);
              toast.success("Dispatch removed");
            },
          },
        }
      );
      return true;
    },
    [commitMutation, effectiveActiveProfileId, todayISO]
  );

  /** Batch update of catalog default rates from the Shop Rates drawer. */
  const handleSaveCatalogDefaults = React.useCallback(
    (updates: CatalogDefaultUpdate[]) => {
      if (updates.length === 0) return;
      const current = storeRef.current;
      const updateMap = new Map<string, ProductItem>();
      const ops: SyncOperation[] = [];
      for (const { id, patch } of updates) {
        const sortOrder = current.products.findIndex((p) => p.id === id);
        if (sortOrder === -1) continue;
        const merged: ProductItem = { ...current.products[sortOrder], ...patch };
        if ("defaultPacketRate" in patch && patch.defaultPacketRate === undefined) {
          delete merged.defaultPacketRate;
        }
        if ("defaultPieceRate" in patch && patch.defaultPieceRate === undefined) {
          delete merged.defaultPieceRate;
        }
        if ("defaultKgRate" in patch && patch.defaultKgRate === undefined) {
          delete merged.defaultKgRate;
        }
        if (
          "directPacketRate" in patch &&
          patch.directPacketRate === undefined
        ) {
          delete merged.directPacketRate;
        }
        if (
          "directPieceRate" in patch &&
          patch.directPieceRate === undefined
        ) {
          delete merged.directPieceRate;
        }
        if ("directKgRate" in patch && patch.directKgRate === undefined) {
          delete merged.directKgRate;
        }
        updateMap.set(id, merged);
        ops.push(
          createSyncOp("upsert_product", { product: merged, sortOrder })
        );
      }
      if (ops.length === 0) return;
      commitMutation(
        (prev) => ({
          ...prev,
          products: prev.products.map((p) => updateMap.get(p.id) ?? p),
        }),
        ops
      );
    },
    [commitMutation]
  );

  const handleAddEntry = ({
    type,
    party,
    note,
    amount,
    mode,
    targetDate,
    channel,
    handledBy,
    changeGiven,
    changeGivenMode,
    changeReimburseMode,
    personalUpi,
    accrualMonth,
    items,
  }: {
    type: EntryType;
    party: string;
    note?: string;
    amount: number;
    mode: PaymentMode;
    /** Income only: the `Shop | Direct` channel picked in the composer. */
    channel?: CustomerChannel;
    /**
     * Profile id attribution override; `undefined` defaults to the device's
     * active profile, while explicit `null` means Pouch / Unassigned.
     */
    handledBy?: string | null;
    /** Overrides the ledger's own selected day — used by the online register. */
    targetDate?: string;
    /** Cash income only: change given to the customer from own pocket. */
    changeGiven?: number;
    /** How the delivery person paid the change back: cash or UPI. */
    changeGivenMode?: PaymentMode;
    /** How the delivery person gets changeGiven back: from pouch or via GPay. */
    changeReimburseMode?: ChangeReimburseMode;
    /** True when the handler paid a UPI expense from their personal UPI. */
    personalUpi?: boolean;
    /** Expense only: `YYYY-MM` P&L month when it differs from the paid month. */
    accrualMonth?: string;
    /** Income only: product line items entered in the inline strip. */
    items?: SaleLineItem[];
  }) => {
    const entryDate = clampToToday(targetDate ?? selectedDate, todayISO);
    const entryHandledBy =
      handledBy === null
        ? undefined
        : handledBy?.trim() || effectiveActiveProfileId || undefined;
    const settlementFields = sanitizeEntrySettlementFields({
      type,
      mode: mode === "upi" ? "upi" : "cash",
      handledBy: entryHandledBy,
      changeGiven,
      changeGivenMode,
      changeReimburseMode,
      personalUpi,
    });
    const normalizedAccrualMonth = normalizeAccrualMonth(
      accrualMonth,
      type,
      entryDate
    );
    const sanitizedItems = sanitizeSaleLineItemsForEntry(items, type, undefined);
    const newEntry: LedgerEntry = {
      id: `entry-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      type,
      party,
      note,
      amount,
      mode,
      ...(sanitizedItems && sanitizedItems.length > 0
        ? { items: sanitizedItems }
        : {}),
      ...(entryHandledBy ? { handledBy: entryHandledBy } : {}),
      ...settlementFields,
      ...(normalizedAccrualMonth
        ? { accrualMonth: normalizedAccrualMonth }
        : {}),
      createdAt: new Date().toISOString(),
    };

    const current = storeRef.current;
    const nextParties =
      type === "income" && party
        ? prependUniqueLabel(current.knownIncomeParties, party)
        : current.knownIncomeParties;
    const nextLabels =
      type === "expense" && party
        ? prependUniqueLabel(current.knownExpenseLabels, party)
        : current.knownExpenseLabels;

    // An income entry carries the channel chosen in the composer. It becomes an
    // override only when it disagrees with the party's current resolution — a
    // repeat shop entry then writes no settings at all.
    let nextChannels = current.partyChannels;
    if (type === "income" && channel && party.trim()) {
      const resolved = resolvePartyChannel(
        party,
        current.partyChannels,
        collectUdhariPartyKeys(current)
      );
      if (resolved !== channel) {
        nextChannels = {
          ...(current.partyChannels ?? {}),
          [normalizePartyKey(party)]: channel,
        };
      }
    }

    const currentPartyRates = current.partyRates;
    const nextPartyRates =
      type === "income" &&
      party.trim() &&
      sanitizedItems &&
      sanitizedItems.length > 0
        ? setPartyRatesForItems(currentPartyRates, party, sanitizedItems)
        : currentPartyRates;
    const partyRatesChanged = !arePartyRatesEqual(
      nextPartyRates,
      currentPartyRates
    );
    const partyRatesPatch =
      partyRatesChanged && nextPartyRates
        ? { partyRates: nextPartyRates }
        : {};

    const ops: SyncOperation[] = [
      createSyncOp("upsert_entry", { date: entryDate, entry: newEntry }),
    ];
    const settingsPatch: {
      knownIncomeParties?: string[];
      knownExpenseLabels?: string[];
      partyChannels?: Record<string, CustomerChannel>;
      partyRates?: PartyRateMap;
    } = {
      ...(nextParties !== current.knownIncomeParties
        ? { knownIncomeParties: nextParties }
        : {}),
      ...(nextLabels !== current.knownExpenseLabels
        ? { knownExpenseLabels: nextLabels }
        : {}),
      ...(nextChannels !== current.partyChannels
        ? { partyChannels: nextChannels }
        : {}),
      ...partyRatesPatch,
    };
    if (Object.keys(settingsPatch).length > 0) {
      ops.push(createSyncOp("update_settings", settingsPatch));
    }

    commitMutation((prev) => {
      const existing = prev.days[entryDate] ?? createBlankDayRecord(entryDate);
      return {
        ...prev,
        knownIncomeParties:
          type === "income" && party
            ? prependUniqueLabel(prev.knownIncomeParties, party)
            : prev.knownIncomeParties,
        knownExpenseLabels:
          type === "expense" && party
            ? prependUniqueLabel(prev.knownExpenseLabels, party)
            : prev.knownExpenseLabels,
        ...(nextChannels !== current.partyChannels
          ? { partyChannels: nextChannels }
          : {}),
        ...partyRatesPatch,
        days: {
          ...prev.days,
          [entryDate]: {
            ...existing,
            entries: [...existing.entries, newEntry],
          },
        },
      };
    }, ops);
  };

  // The online-entry sheet writes through the SAME mutation path as the
  // ledger entry bar — only the payment mode and the target day differ.
  // The target day is the register's selected day, so an entry added from a
  // past month lands on that day instead of silently filing to today.
  const handleAddOnlineEntry = ({
    type,
    party,
    note,
    amount,
    targetDate,
    channel,
    handledBy,
    personalUpi,
    accrualMonth,
  }: {
    type: EntryType;
    party: string;
    note?: string;
    amount: number;
    channel?: CustomerChannel;
    /** Profile id, or `null` for an explicit Unassigned entry. */
    handledBy?: string | null;
    /** True when this UPI expense was paid from the handler's personal UPI. */
    personalUpi?: boolean;
    /** Expense only: `YYYY-MM` P&L month when it differs from the paid month. */
    accrualMonth?: string;
    targetDate?: string;
  }) => {
    // Before hydration the store is still the sample diary — an entry saved
    // in that window would be discarded the moment the real store lands.
    if (!hydrated) return;

    // Never file ahead of today. The statement letterhead is "as of today" but
    // its day rows cover the whole period bounds, so an entry parked on a
    // future day would be counted by a figure that claims to be today's.
    const requestedDate = targetDate ?? onlineEntryTargetDate ?? selectedDate;
    const entryDate =
      todayISO && requestedDate > todayISO ? todayISO : requestedDate;
    handleAddEntry({
      type,
      party,
      note,
      amount,
      mode: "upi",
      targetDate: entryDate,
      channel,
      handledBy,
      ...(personalUpi ? { personalUpi } : {}),
      ...(accrualMonth ? { accrualMonth } : {}),
    });
    // Follow the committed day: a date picked in the sheet must move the
    // register strip too, not just the entry.
    handleSelectOnlineDay(entryDate);
    toast.success(
      type === "expense" ? "Online expense added" : "Online income added",
      {
        description: `${party.trim() || getDefaultEntryLabel(type, "upi")} · ${formatShortDate(entryDate)}`,
      }
    );
  };

  // Entries are unique across the store, so an entry id resolves to the day
  // that holds it. This lets the online register edit and delete rows that
  // live on a day other than the Cashbook's selected one.
  const findEntryDate = React.useCallback(
    (entryId: string): string | undefined => {
      for (const [date, record] of Object.entries(storeRef.current.days)) {
        if (record.entries.some((entry) => entry.id === entryId)) return date;
      }
      return undefined;
    },
    []
  );

  // Opening the online-entry sheet always records where the entry will file,
  // so an entry added from a past month's register lands on that day.
  // The day is ALWAYS resolved — an explicit target wins, then the register's
  // current day (reported up through onResolveDay), then the ledger's selected
  // day — so no stale day from another month can survive.
  // A resolved day is then clamped to today: the statement range is the whole
  // period, so a future day would be counted by an "as of today" statement.
  // On the Statements tab the fallback also stays inside the period on screen
  // (today if it falls in that period, else the period's first day) — a period
  // change nulls the remembered day, and falling back to the Cashbook's last
  // day would file into a month that is not on screen.
  // Before hydration the store is still the sample diary, so the sheet stays
  // shut — an entry saved in that window would be discarded on hydration.
  const openOnlineEntry = React.useCallback(
    (targetDate?: string) => {
      if (!hydrated) return;
      const clamp = (date: string) => clampToToday(date, todayISO);
      const inStatementPeriod = (date: string) =>
        date >= activeStatement.startDate && date <= activeStatement.endDate;

      let resolvedDate: string;
      if (targetDate) {
        resolvedDate = clamp(targetDate);
      } else if (activeView === "statements") {
        resolvedDate = clamp(
          onlineEntryTargetDate && inStatementPeriod(onlineEntryTargetDate)
            ? onlineEntryTargetDate
            : todayISO && inStatementPeriod(todayISO)
              ? todayISO
              : activeStatement.startDate
        );
      } else {
        // From the Cashbook the day being filed to is the one on screen, so a
        // day left behind in another month cannot pull the entry.
        resolvedDate = clamp(selectedDate);
      }

      setOnlineEntryTargetDate(resolvedDate);
      setOnlineEntryOpen(true);
    },
    [
      activeStatement,
      activeView,
      hydrated,
      onlineEntryTargetDate,
      selectedDate,
      todayISO,
    ]
  );

  const handleSelectOnlineDay = React.useCallback((date: string) => {
    setOnlineEntryTargetDate(date);
  }, []);

  React.useEffect(() => {
    openOnlineEntryRef.current = openOnlineEntry;
  }, [openOnlineEntry]);

  const handleUpdateEntry = (
    id: string,
    patch: {
      party: string;
      note?: string;
      amount: number;
      mode: PaymentMode;
      /** `null` / omitted clears attribution (Pouch / Unassigned). */
      handledBy?: string | null;
      /** Cash income only: change given from own pocket; omit to clear. */
      changeGiven?: number;
      /** How the delivery person paid the change back: cash or UPI. */
      changeGivenMode?: PaymentMode;
      /** How the delivery person gets changeGiven back: from pouch or via GPay. */
      changeReimburseMode?: ChangeReimburseMode;
      /** True when the handler paid a UPI expense from personal UPI; omit to clear. */
      personalUpi?: boolean;
      /** Expense only: `YYYY-MM` P&L month; omit / same month clears. */
      accrualMonth?: string;
      items?: SaleLineItem[];
    }
  ) => {
    const targetDate = findEntryDate(id) ?? selectedDate;
    const current = storeRef.current;
    const existingDay = current.days[targetDate];
    if (!existingDay) return;
    const target = existingDay.entries.find((e) => e.id === id);
    if (!target) return;

    const isUdhariLinked = Boolean(target.udhariPaymentId);
    const effectiveParty = isUdhariLinked ? target.party : patch.party;
    const updatedEntry: LedgerEntry = {
      ...target,
      party: effectiveParty,
      amount: patch.amount,
      mode: patch.mode,
    };
    if (patch.note) updatedEntry.note = patch.note;
    else delete updatedEntry.note;
    if (patch.handledBy) updatedEntry.handledBy = patch.handledBy;
    else delete updatedEntry.handledBy;

    // Delivery-person settlement fields are replaced wholesale on edit: an
    // omitted value deletes the field so sync writes null and never resurrects
    // a stale value.
    const settlementFields = sanitizeEntrySettlementFields({
      type: target.type,
      mode: updatedEntry.mode === "upi" ? "upi" : "cash",
      handledBy: updatedEntry.handledBy,
      changeGiven: patch.changeGiven,
      changeGivenMode: patch.changeGivenMode,
      changeReimburseMode: patch.changeReimburseMode,
      personalUpi: patch.personalUpi,
    });
    delete updatedEntry.changeGiven;
    delete updatedEntry.changeGivenMode;
    delete updatedEntry.changeReimburseMode;
    delete updatedEntry.personalUpi;
    Object.assign(updatedEntry, settlementFields);

    // Accrual month is replaced wholesale on edit too: omitted / same-month
    // clears the field so sync writes null and never resurrects it.
    const normalizedAccrualMonth = normalizeAccrualMonth(
      patch.accrualMonth,
      target.type,
      targetDate
    );
    delete updatedEntry.accrualMonth;
    if (normalizedAccrualMonth) {
      updatedEntry.accrualMonth = normalizedAccrualMonth;
    }

    // Line items: non-Udhari income only. An explicit array (including `[]`)
    // replaces/clears; the local store omits empty items while the sync op
    // carries `items: []` so the server clears the nullable column.
    let sanitizedItems: SaleLineItem[] | undefined;
    let syncEntryOverride: LedgerEntry | undefined;
    if (
      patch.items !== undefined &&
      target.type === "income" &&
      !isUdhariLinked
    ) {
      sanitizedItems = sanitizeSaleLineItemsForEntry(
        patch.items,
        target.type,
        target.udhariPaymentId
      );
      if (sanitizedItems && sanitizedItems.length > 0) {
        updatedEntry.items = sanitizedItems;
      } else {
        delete updatedEntry.items;
        if (target.items && target.items.length > 0) {
          syncEntryOverride = { ...updatedEntry, items: [] };
        }
      }
    }

    const linkedPayment = target.udhariPaymentId
      ? current.udhariPayments.find((p) => p.id === target.udhariPaymentId)
      : undefined;
    const updatedLinkedPayment = linkedPayment
      ? {
          ...linkedPayment,
          amount: patch.amount,
          mode: patch.mode,
          note: extractUdhariPaymentNote(patch.note),
          // Preserve the order link when editing a linked Cashbook row.
          ...(linkedPayment.orderId ? { orderId: linkedPayment.orderId } : {}),
        }
      : undefined;

    const nextParties =
      target.type === "income" && effectiveParty
        ? prependUniqueLabel(current.knownIncomeParties, effectiveParty)
        : current.knownIncomeParties;
    const nextLabels =
      target.type === "expense" && effectiveParty
        ? prependUniqueLabel(current.knownExpenseLabels, effectiveParty)
        : current.knownExpenseLabels;

    const currentPartyRates = current.partyRates;
    const nextPartyRates =
      target.type === "income" &&
      !isUdhariLinked &&
      effectiveParty.trim() &&
      sanitizedItems &&
      sanitizedItems.length > 0
        ? setPartyRatesForItems(
            currentPartyRates,
            effectiveParty,
            sanitizedItems
          )
        : currentPartyRates;
    const partyRatesChanged = !arePartyRatesEqual(
      nextPartyRates,
      currentPartyRates
    );
    const partyRatesPatch =
      partyRatesChanged && nextPartyRates
        ? { partyRates: nextPartyRates }
        : {};

    const ops: SyncOperation[] = [
      createSyncOp("upsert_entry", {
        date: targetDate,
        entry: syncEntryOverride ?? updatedEntry,
        ...(updatedLinkedPayment
          ? { linkedUdhariPayment: updatedLinkedPayment }
          : {}),
      }),
    ];
    const settingsPatch: {
      knownIncomeParties?: string[];
      knownExpenseLabels?: string[];
      partyRates?: PartyRateMap;
    } = {
      ...(nextParties !== current.knownIncomeParties
        ? { knownIncomeParties: nextParties }
        : {}),
      ...(nextLabels !== current.knownExpenseLabels
        ? { knownExpenseLabels: nextLabels }
        : {}),
      ...partyRatesPatch,
    };
    if (Object.keys(settingsPatch).length > 0) {
      ops.push(createSyncOp("update_settings", settingsPatch));
    }

    commitMutation((prev) => {
      const existing = prev.days[targetDate];
      if (!existing) return prev;
      return {
        ...prev,
        knownIncomeParties:
          target.type === "income" && effectiveParty
            ? prependUniqueLabel(prev.knownIncomeParties, effectiveParty)
            : prev.knownIncomeParties,
        knownExpenseLabels:
          target.type === "expense" && effectiveParty
            ? prependUniqueLabel(prev.knownExpenseLabels, effectiveParty)
            : prev.knownExpenseLabels,
        ...partyRatesPatch,
        udhariPayments: updatedLinkedPayment
          ? prev.udhariPayments.map((p) =>
              p.id === updatedLinkedPayment.id ? updatedLinkedPayment : p
            )
          : prev.udhariPayments,
        days: {
          ...prev.days,
          [targetDate]: {
            ...existing,
            entries: existing.entries.map((entry) =>
              entry.id === id ? updatedEntry : entry
            ),
          },
        },
      };
    }, ops);
  };

  const handleDeleteEntry = (id: string) => {
    const targetDate = findEntryDate(id) ?? selectedDate;
    const existing = storeRef.current.days[targetDate];
    if (!existing) return;
    const index = existing.entries.findIndex((e) => e.id === id);
    if (index === -1) return;
    const removed = existing.entries[index];
    const linkedPayment = removed.udhariPaymentId
      ? storeRef.current.udhariPayments.find((p) => p.id === removed.udhariPaymentId)
      : undefined;

    commitMutation(
      (prev) => {
        const day = prev.days[targetDate];
        if (!day) return prev;
        return {
          ...prev,
          udhariPayments: linkedPayment
            ? prev.udhariPayments.filter((p) => p.id !== linkedPayment.id)
            : prev.udhariPayments,
          days: {
            ...prev.days,
            [targetDate]: {
              ...day,
              entries: day.entries.filter((e) => e.id !== id),
            },
          },
        };
      },
      [
        createSyncOp("delete_entry", {
          id,
          date: targetDate,
          ...(linkedPayment ? { linkedUdhariPaymentId: linkedPayment.id } : {}),
        }),
      ]
    );

    // The unified Cashbook shows both Cash and UPI rows, so every linked
    // entry — whatever its mode — is found in the same ledger.
    toast(linkedPayment ? "Udhari payment & Cashbook entry removed" : "Entry removed", {
      description:
        removed.party || getDefaultEntryLabel(removed.type, removed.mode),
      action: {
        label: "Undo",
        onClick: () => {
          commitMutation(
            (prev) => {
              const day = prev.days[targetDate] ?? createBlankDayRecord(targetDate);
              const nextEntries = day.entries.some((e) => e.id === removed.id)
                ? day.entries
                : (() => {
                    const copy = [...day.entries];
                    copy.splice(Math.min(index, copy.length), 0, removed);
                    return copy;
                  })();
              const nextPayments =
                linkedPayment &&
                !prev.udhariPayments.some((p) => p.id === linkedPayment.id)
                  ? [...prev.udhariPayments, linkedPayment]
                  : prev.udhariPayments;
              return {
                ...prev,
                udhariPayments: nextPayments,
                days: {
                  ...prev.days,
                  [targetDate]: {
                    ...day,
                    entries: nextEntries,
                  },
                },
              };
            },
            [
              createSyncOp("upsert_entry", {
                date: targetDate,
                entry: removed,
                ...(linkedPayment ? { linkedUdhariPayment: linkedPayment } : {}),
              }),
            ]
          );
        },
      },
    });
  };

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

  const handleAddUdhariOrder = (payload: UdhariOrderPayload) => {
    const orderDate = payload.date || selectedDate;
    const normalizedDelivery = normalizeDeliveryCharge(payload.deliveryCharge);
    const newOrder: UdhariOrder = {
      id: `uord-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      date: orderDate,
      customer: payload.customer.trim(),
      ...(payload.productId ? { productId: payload.productId } : {}),
      productName: payload.productName.trim(),
      quantity: payload.quantity,
      unit: payload.unit,
      ...(payload.unit === "pkt" && payload.piecesPerPacket
        ? { piecesPerPacket: payload.piecesPerPacket }
        : {}),
      unitRate: payload.unitRate,
      ...(normalizedDelivery !== undefined
        ? { deliveryCharge: normalizedDelivery }
        : {}),
      amount: payload.amount,
      ...(payload.note ? { note: payload.note } : {}),
      createdAt: new Date().toISOString(),
    };

    const nextCustomers = prependUniqueLabel(
      storeRef.current.knownUdhariCustomers,
      newOrder.customer
    );
    const channelPatch = withUdhariChannel(
      newOrder.customer,
      payload.channel,
      storeRef.current.partyChannels
    );
    const currentPartyRates = storeRef.current.partyRates;
    const orderProductKey = normalizeProductKey(
      newOrder.productId,
      newOrder.productName
    );
    const nextPartyRates =
      orderProductKey && newOrder.customer && newOrder.unitRate > 0
        ? setPartyProductRate(
            currentPartyRates,
            newOrder.customer,
            orderProductKey,
            newOrder.unit,
            newOrder.unitRate
          )
        : currentPartyRates;
    const partyRatesChanged = !arePartyRatesEqual(
      nextPartyRates,
      currentPartyRates
    );
    const partyRatesPatch =
      partyRatesChanged && nextPartyRates
        ? { partyRates: nextPartyRates }
        : {};
    // First monthly branch order without an explicit cycle defaults to monthly;
    // an explicit `regular` choice is never overwritten.
    const billingKey = normalizeCustomerKey(newOrder.customer);
    const shouldAutoMonthly =
      Boolean(billingKey) &&
      storeRef.current.udhariBillingCycles?.[billingKey] === undefined &&
      resolveCustomerBranches(newOrder.customer).length > 0;
    const nextBillingCycles = shouldAutoMonthly
      ? {
          ...(storeRef.current.udhariBillingCycles ?? {}),
          [billingKey]: "monthly" as const,
        }
      : storeRef.current.udhariBillingCycles;
    const ops: SyncOperation[] = [
      createSyncOp("upsert_udhari_order", { order: newOrder }),
    ];
    const settingsPatch: {
      knownUdhariCustomers?: string[];
      partyChannels?: Record<string, CustomerChannel>;
      partyRates?: PartyRateMap;
      udhariBillingCycles?: Record<string, UdhariBillingCycle>;
    } = {
      ...(nextCustomers !== storeRef.current.knownUdhariCustomers
        ? { knownUdhariCustomers: nextCustomers }
        : {}),
      ...(channelPatch !== storeRef.current.partyChannels
        ? { partyChannels: channelPatch }
        : {}),
      ...partyRatesPatch,
      ...(shouldAutoMonthly
        ? { udhariBillingCycles: nextBillingCycles }
        : {}),
    };
    if (Object.keys(settingsPatch).length > 0) {
      ops.push(createSyncOp("update_settings", settingsPatch));
    }

    commitMutation(
      (prev) => ({
        ...prev,
        knownUdhariCustomers: prependUniqueLabel(
          prev.knownUdhariCustomers,
          newOrder.customer
        ),
        ...(channelPatch !== storeRef.current.partyChannels
          ? { partyChannels: channelPatch }
          : {}),
        ...partyRatesPatch,
        ...(shouldAutoMonthly
          ? { udhariBillingCycles: nextBillingCycles }
          : {}),
        udhariOrders: [...prev.udhariOrders, newOrder],
      }),
      ops
    );

    toast.success(`Added Udhari for ${newOrder.customer}`, {
      description: `${newOrder.quantity} ${newOrder.unit} ${newOrder.productName}`,
      action:
        activeView === "daily"
          ? {
              label: "View Khata",
              onClick: () => openCustomerUdhari(newOrder.customer),
            }
          : undefined,
    });
  };

  const handleAddUdhariOrders = (payloads: UdhariOrderPayload[]) => {
    if (payloads.length === 0) return;
    const current = storeRef.current;
    const baseTs = Date.now();
    const newOrders: UdhariOrder[] = payloads.map((payload, idx) => {
      const normalizedDelivery = normalizeDeliveryCharge(payload.deliveryCharge);
      return {
        id: `uord-${baseTs + idx}-${Math.random().toString(36).slice(2, 7)}`,
        date: payload.date || selectedDate,
        customer: payload.customer.trim(),
        ...(payload.productId ? { productId: payload.productId } : {}),
        productName: payload.productName.trim(),
        quantity: payload.quantity,
        unit: payload.unit,
        ...(payload.unit === "pkt" && payload.piecesPerPacket
          ? { piecesPerPacket: payload.piecesPerPacket }
          : {}),
        unitRate: payload.unitRate,
        ...(normalizedDelivery !== undefined
          ? { deliveryCharge: normalizedDelivery }
          : {}),
        amount: payload.amount,
        ...(payload.note ? { note: payload.note } : {}),
        createdAt: new Date(baseTs + idx).toISOString(),
      };
    });

    let nextCustomers = current.knownUdhariCustomers;
    let nextChannels = current.partyChannels;
    let nextBillingCycles = current.udhariBillingCycles;
    for (let i = 0; i < newOrders.length; i += 1) {
      const order = newOrders[i];
      nextCustomers = prependUniqueLabel(nextCustomers, order.customer);
      nextChannels = withUdhariChannel(
        order.customer,
        payloads[i].channel,
        nextChannels
      );
      // First order for a branch-configured customer (e.g. Yojak Bhide)
      // defaults to monthly billing; an explicit cycle is never overwritten.
      const billingKey = normalizeCustomerKey(order.customer);
      if (
        billingKey &&
        (nextBillingCycles ?? {})[billingKey] === undefined &&
        resolveCustomerBranches(order.customer).length > 0
      ) {
        nextBillingCycles = {
          ...(nextBillingCycles ?? {}),
          [billingKey]: "monthly",
        };
      }
    }
    const billingCyclesChanged =
      nextBillingCycles !== current.udhariBillingCycles;

    const currentPartyRates = current.partyRates;
    let nextPartyRates = currentPartyRates;
    for (const order of newOrders) {
      const productKey = normalizeProductKey(order.productId, order.productName);
      if (productKey && order.customer && order.unitRate > 0) {
        nextPartyRates = setPartyProductRate(
          nextPartyRates,
          order.customer,
          productKey,
          order.unit,
          order.unitRate
        );
      }
    }
    const partyRatesChanged = !arePartyRatesEqual(
      nextPartyRates,
      currentPartyRates
    );
    const partyRatesPatch =
      partyRatesChanged && nextPartyRates
        ? { partyRates: nextPartyRates }
        : {};

    const ops: SyncOperation[] = newOrders.map((order) =>
      createSyncOp("upsert_udhari_order", { order })
    );
    const settingsPatch: {
      knownUdhariCustomers?: string[];
      partyChannels?: Record<string, CustomerChannel>;
      partyRates?: PartyRateMap;
      udhariBillingCycles?: Record<string, UdhariBillingCycle>;
    } = {
      ...(nextCustomers !== current.knownUdhariCustomers
        ? { knownUdhariCustomers: nextCustomers }
        : {}),
      ...(nextChannels !== current.partyChannels
        ? { partyChannels: nextChannels }
        : {}),
      ...partyRatesPatch,
      ...(billingCyclesChanged && nextBillingCycles
        ? { udhariBillingCycles: nextBillingCycles }
        : {}),
    };
    if (Object.keys(settingsPatch).length > 0) {
      ops.push(createSyncOp("update_settings", settingsPatch));
    }

    commitMutation(
      (prev) => ({
        ...prev,
        knownUdhariCustomers: nextCustomers,
        ...(nextChannels !== current.partyChannels
          ? { partyChannels: nextChannels }
          : {}),
        ...partyRatesPatch,
        ...(billingCyclesChanged && nextBillingCycles
          ? { udhariBillingCycles: nextBillingCycles }
          : {}),
        udhariOrders: [...prev.udhariOrders, ...newOrders],
      }),
      ops
    );

    const customerName = newOrders[0].customer;
    const total = roundMoney(
      newOrders.reduce((sum, order) => sum + order.amount, 0)
    );
    const viewKhataAction =
      activeView === "daily"
        ? {
            label: "View Khata",
            onClick: () => openCustomerUdhari(customerName),
          }
        : undefined;

    if (newOrders.length === 1) {
      const only = newOrders[0];
      toast.success(`Added Udhari for ${only.customer}`, {
        description: `${only.quantity} ${only.unit} ${only.productName}`,
        action: viewKhataAction,
      });
    } else {
      toast.success(
        `Added ${newOrders.length} Udhari items for ${customerName} (${formatINR(total)})`,
        {
          description: newOrders.map((order) => order.productName).join(", "),
          action: viewKhataAction,
        }
      );
    }
  };

  const handleUpdateUdhariOrder = (
    id: string,
    payload: UdhariOrderPayload
  ): boolean => {
    const existing = storeRef.current.udhariOrders.find((o) => o.id === id);
    if (!existing) return false;

    const normalizedDelivery = normalizeDeliveryCharge(payload.deliveryCharge);
    const updated: UdhariOrder = {
      // Identity and provenance survive an edit: the id and createdAt are kept,
      // so the order stays the same row. A date edit does re-sort the timeline
      // (it is ordered by date first), so oldest-first allocation follows the
      // new date — which is why the amount floor is checked against live state.
      id: existing.id,
      date: payload.date || existing.date,
      customer: payload.customer.trim(),
      ...(payload.productId ? { productId: payload.productId } : {}),
      productName: payload.productName.trim(),
      quantity: payload.quantity,
      unit: payload.unit,
      ...(payload.unit === "pkt" && payload.piecesPerPacket
        ? { piecesPerPacket: payload.piecesPerPacket }
        : {}),
      unitRate: payload.unitRate,
      ...(normalizedDelivery !== undefined
        ? { deliveryCharge: normalizedDelivery }
        : {}),
      amount: payload.amount,
      ...(payload.note ? { note: payload.note } : {}),
      createdAt: existing.createdAt,
    };

    // Authoritative money floor: the sheet checks the allocatedAmount prop as
    // early UX, but the live allocation is what must hold. Recompute it from the
    // current store so a stale prop can never shrink an order below what has
    // already been paid toward it.
    const liveSummaries = computeUdhariCustomerSummaries(
      storeRef.current.udhariOrders,
      storeRef.current.udhariPayments
    );
    let livePaidToward = 0;
    for (const summary of liveSummaries) {
      for (const item of summary.timeline) {
        if (item.kind === "order" && item.order.id === id) {
          livePaidToward = item.paidToward;
        }
      }
    }
    if (!canEditOrderToAmount(livePaidToward, updated.amount)) {
      toast.error(
        `Already paid ${formatINR(livePaidToward)} toward this order — amount can't be below that.`
      );
      return false;
    }

    // Payments are keyed by customer name. Moving an order to a different name
    // while that name still holds payments would leave the money behind as
    // advance credit — so the plan decides: move the order, move the whole
    // Khata with it, or refuse.
    const renamePlan = planCustomerRename(
      storeRef.current.udhariOrders,
      storeRef.current.udhariPayments,
      id,
      updated.customer
    );
    if (renamePlan.kind === "reject") {
      toast.error(
        "This customer has payments recorded, so this order can't be moved to another name. Edit the amount/products instead, or delete and re-add the order under the correct customer."
      );
      return false;
    }

    // The settlement history already sits in the Cashbook under the old party
    // label: it is money that actually moved, so those entries stay untouched.
    const movedPayments: Array<{
      payment: UdhariPayment;
      linkedEntry: LedgerEntry;
    }> = [];
    if (renamePlan.kind === "moveOrderAndPayments") {
      for (const payment of renamePlan.paymentsToMove) {
        let linkedEntry: LedgerEntry | null = null;
        for (const record of Object.values(storeRef.current.days)) {
          const found = record.entries.find(
            (e) =>
              e.id === payment.ledgerEntryId ||
              e.udhariPaymentId === payment.id
          );
          if (found) {
            linkedEntry = found;
            break;
          }
        }
        if (!linkedEntry) {
          // The server needs the linked row to apply the move; renaming the
          // payment locally without it would wedge the sync outbox.
          toast.error(
            `Can't move the ${formatShortDate(payment.date)} payment — its Cashbook entry is missing.`
          );
          return false;
        }
        movedPayments.push({
          payment: { ...payment, customer: updated.customer },
          linkedEntry,
        });
      }
    }

    const movedPaymentById = new Map(
      movedPayments.map((m) => [m.payment.id, m.payment])
    );

    const nextCustomers = prependUniqueLabel(
      storeRef.current.knownUdhariCustomers,
      updated.customer
    );
    // A rename must carry the Khata's explicit channel with it: otherwise the
    // old key keeps a stale override (still applied to any future party of that
    // name) while the renamed customer silently reverts to the Udhari
    // `wholesale` default.
    const currentChannels = storeRef.current.partyChannels;
    const movedChannels = movePartyChannelOverride(
      currentChannels,
      existing.customer,
      updated.customer
    );
    const nextChannels = withUdhariChannel(
      updated.customer,
      payload.channel,
      movedChannels ?? currentChannels
    );
    const channelsChanged = nextChannels !== currentChannels;
    // The "Bill sent till" cutoff moves with the Khata, just like its channel.
    const currentCutoffs = storeRef.current.udhariBillCutoffs;
    const movedCutoffs = moveUdhariBillCutoff(
      currentCutoffs,
      existing.customer,
      updated.customer
    );
    const cutoffsChanged = movedCutoffs !== undefined;
    const nextCutoffs = movedCutoffs ?? currentCutoffs;
    // The billing cycle moves with the Khata too.
    const currentBillingCycles = storeRef.current.udhariBillingCycles;
    const movedBillingCycles = moveUdhariBillingCycle(
      currentBillingCycles,
      existing.customer,
      updated.customer
    );
    const billingCyclesChanged = movedBillingCycles !== undefined;
    const nextBillingCycles = movedBillingCycles ?? currentBillingCycles;
    // Per-shop rates follow a Khata rename, and the edited order's rate is
    // remembered for the (possibly new) customer name.
    const currentPartyRates = storeRef.current.partyRates;
    const movedRates = renamePartyRatesKey(
      currentPartyRates,
      existing.customer,
      updated.customer
    );
    let nextPartyRates = arePartyRatesEqual(movedRates, currentPartyRates)
      ? currentPartyRates
      : movedRates;
    const updatedProductKey = normalizeProductKey(
      updated.productId,
      updated.productName
    );
    if (
      updatedProductKey &&
      updated.customer &&
      updated.unitRate > 0
    ) {
      nextPartyRates = setPartyProductRate(
        nextPartyRates,
        updated.customer,
        updatedProductKey,
        updated.unit,
        updated.unitRate
      );
    }
    const partyRatesChanged = !arePartyRatesEqual(
      nextPartyRates,
      currentPartyRates
    );
    const partyRatesPatch =
      partyRatesChanged && nextPartyRates
        ? { partyRates: nextPartyRates }
        : {};
    const ops: SyncOperation[] = [
      createSyncOp("upsert_udhari_order", { order: updated }),
    ];
    for (const moved of movedPayments) {
      ops.push(
        createSyncOp("upsert_udhari_payment", {
          payment: moved.payment,
          linkedEntry: moved.linkedEntry,
        })
      );
    }
    const settingsPatch: {
      knownUdhariCustomers?: string[];
      partyChannels?: Record<string, CustomerChannel>;
      udhariBillCutoffs?: Record<string, UdhariBillCutoff>;
      udhariBillingCycles?: Record<string, UdhariBillingCycle>;
      partyRates?: PartyRateMap;
    } = {
      ...(nextCustomers !== storeRef.current.knownUdhariCustomers
        ? { knownUdhariCustomers: nextCustomers }
        : {}),
      ...(channelsChanged ? { partyChannels: nextChannels } : {}),
      ...(cutoffsChanged ? { udhariBillCutoffs: nextCutoffs } : {}),
      ...(billingCyclesChanged
        ? { udhariBillingCycles: nextBillingCycles }
        : {}),
      ...partyRatesPatch,
    };
    if (Object.keys(settingsPatch).length > 0) {
      ops.push(createSyncOp("update_settings", settingsPatch));
    }

    commitMutation(
      (prev) => ({
        ...prev,
        knownUdhariCustomers: prependUniqueLabel(
          prev.knownUdhariCustomers,
          updated.customer
        ),
        ...(channelsChanged ? { partyChannels: nextChannels } : {}),
        ...(cutoffsChanged ? { udhariBillCutoffs: nextCutoffs } : {}),
        ...(billingCyclesChanged
          ? { udhariBillingCycles: nextBillingCycles }
          : {}),
        ...partyRatesPatch,
        udhariOrders: prev.udhariOrders.map((o) => (o.id === id ? updated : o)),
        udhariPayments:
          movedPaymentById.size > 0
            ? prev.udhariPayments.map(
                (p) => movedPaymentById.get(p.id) ?? p
              )
            : prev.udhariPayments,
      }),
      ops
    );

    setEditingUdhariOrder(null);
    setUdhariDrawerOpen(false);
    toast.success("Order updated", {
      description:
        movedPaymentById.size > 0
          ? `${updated.customer} · ${updated.productName} · ${movedPaymentById.size} payment${movedPaymentById.size === 1 ? "" : "s"} moved`
          : `${updated.customer} · ${updated.productName}`,
    });
    return true;
  };

  const handleDeleteUdhariOrder = (id: string) => {
    const index = storeRef.current.udhariOrders.findIndex((o) => o.id === id);
    if (index === -1) return;
    const removed = storeRef.current.udhariOrders[index];

    commitMutation(
      (prev) => ({
        ...prev,
        udhariOrders: prev.udhariOrders.filter((o) => o.id !== id),
      }),
      [createSyncOp("delete_udhari_order", { id })]
    );

    toast("Udhari order removed", {
      description: `${removed.customer} · ${removed.productName}`,
      action: {
        label: "Undo",
        onClick: () => {
          commitMutation(
            (prev) => {
              if (prev.udhariOrders.some((o) => o.id === removed.id)) return prev;
              const nextOrders = [...prev.udhariOrders];
              nextOrders.splice(Math.min(index, nextOrders.length), 0, removed);
              return {
                ...prev,
                udhariOrders: nextOrders,
              };
            },
            [createSyncOp("upsert_udhari_order", { order: removed })]
          );
        },
      },
    });
  };

  const handleRecordUdhariPayment = ({
    customer,
    date,
    amount,
    mode,
    note,
    orderId,
  }: {
    customer: string;
    date: string;
    amount: number;
    mode: PaymentMode;
    note?: string;
    orderId?: string;
  }) => {
    const now = new Date().toISOString();
    const paymentId = `upay-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const ledgerEntryId = `entry-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const cleanCustomer = customer.trim();
    const cleanOrderId = typeof orderId === "string" ? orderId.trim() : "";

    const newPayment: UdhariPayment = {
      id: paymentId,
      date,
      customer: cleanCustomer,
      amount,
      mode,
      ...(note ? { note } : {}),
      ...(cleanOrderId ? { orderId: cleanOrderId } : {}),
      ledgerEntryId,
      createdAt: now,
    };

    const linkedEntry: LedgerEntry = {
      id: ledgerEntryId,
      type: "income",
      party: cleanCustomer,
      note: note ? `Udhari · ${note}` : "Udhari payment",
      amount,
      mode,
      udhariPaymentId: paymentId,
      ...(effectiveActiveProfileId
        ? { handledBy: effectiveActiveProfileId }
        : {}),
      createdAt: now,
    };

    commitMutation(
      (prev) => {
        const day = prev.days[date] ?? createBlankDayRecord(date);
        return {
          ...prev,
          knownUdhariCustomers: prependUniqueLabel(
            prev.knownUdhariCustomers,
            cleanCustomer
          ),
          knownIncomeParties: prependUniqueLabel(
            prev.knownIncomeParties,
            cleanCustomer
          ),
          udhariPayments: [...prev.udhariPayments, newPayment],
          days: {
            ...prev.days,
            [date]: {
              ...day,
              entries: [...day.entries, linkedEntry],
            },
          },
        };
      },
      [
        createSyncOp("upsert_udhari_payment", {
          payment: newPayment,
          linkedEntry,
        }),
      ]
    );

    // The unified Cashbook files both Cash and UPI settlements, so the toast
    // names the one ledger that always shows the row (UPI rows carry their
    // own badge there).
    toast.success(
      `Payment recorded & added to ${formatShortDate(date)} Cashbook`
    );
  };

  const handleDeleteUdhariPayment = (paymentId: string) => {
    const index = storeRef.current.udhariPayments.findIndex((p) => p.id === paymentId);
    if (index === -1) return;
    const removedPayment = storeRef.current.udhariPayments[index];

    const matchedEntries: Array<{
      date: string;
      entryIndex: number;
      entry: LedgerEntry;
    }> = [];
    for (const [dateKey, record] of Object.entries(storeRef.current.days)) {
      record.entries.forEach((entry, idx) => {
        if (
          entry.id === removedPayment.ledgerEntryId ||
          entry.udhariPaymentId === paymentId
        ) {
          matchedEntries.push({ date: dateKey, entryIndex: idx, entry });
        }
      });
    }

    const ledgerEntryIds = Array.from(
      new Set([
        removedPayment.ledgerEntryId,
        ...matchedEntries.map((m) => m.entry.id),
      ])
    );

    commitMutation(
      (prev) => {
        const nextDays = { ...prev.days };
        for (const match of matchedEntries) {
          const day = nextDays[match.date];
          if (!day) continue;
          nextDays[match.date] = {
            ...day,
            entries: day.entries.filter(
              (e) =>
                e.id !== removedPayment.ledgerEntryId &&
                e.udhariPaymentId !== paymentId
            ),
          };
        }
        return {
          ...prev,
          udhariPayments: prev.udhariPayments.filter((p) => p.id !== paymentId),
          days: nextDays,
        };
      },
      [
        createSyncOp("delete_udhari_payment", {
          paymentId,
          ledgerEntryIds,
        }),
      ]
    );

    // The unified Cashbook shows both Cash and UPI rows, exactly as the
    // settlement toast claims — no mode-based destination needed.
    toast(`Udhari payment removed from Khata & Cashbook`, {
      description: removedPayment.customer,
      action: {
        label: "Undo",
        onClick: () => {
          const undoOps: SyncOperation[] = [];
          if (matchedEntries.length > 0) {
            undoOps.push(
              createSyncOp("upsert_udhari_payment", {
                payment: removedPayment,
                linkedEntry: matchedEntries[0].entry,
              })
            );
            for (const extra of matchedEntries.slice(1)) {
              undoOps.push(
                createSyncOp("upsert_entry", {
                  date: extra.date,
                  entry: extra.entry,
                })
              );
            }
          }

          commitMutation((prev) => {
            const nextPayments = prev.udhariPayments.some(
              (p) => p.id === removedPayment.id
            )
              ? prev.udhariPayments
              : (() => {
                  const copy = [...prev.udhariPayments];
                  copy.splice(Math.min(index, copy.length), 0, removedPayment);
                  return copy;
                })();

            const nextDays = { ...prev.days };
            for (const match of matchedEntries) {
              const day = nextDays[match.date] ?? createBlankDayRecord(match.date);
              if (!day.entries.some((e) => e.id === match.entry.id)) {
                const copy = [...day.entries];
                copy.splice(
                  Math.min(Math.max(0, match.entryIndex), copy.length),
                  0,
                  match.entry
                );
                nextDays[match.date] = {
                  ...day,
                  entries: copy,
                };
              }
            }

            return {
              ...prev,
              udhariPayments: nextPayments,
              days: nextDays,
            };
          }, undoOps);
        },
      },
    });
  };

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

  const handleAddPreOrder = (payload: PreOrderPayload) => {
    const current = storeRef.current;
    const nowISO = new Date().toISOString();
    const customer = payload.customer.trim();
    const items = normalizeSaleLineItems(payload.items) ?? [];
    const totalAmount = roundMoney(payload.totalAmount);
    if (!customer || items.length === 0 || !(totalAmount > 0)) {
      toast.error("Could not save pre-order — check customer and items");
      return;
    }

    const advanceAmount = Math.min(
      totalAmount,
      Math.max(0, roundMoney(payload.advanceAmount))
    );
    const advanceMode: PaymentMode =
      payload.advanceMode === "upi" ? "upi" : "cash";
    const advanceDate =
      advanceAmount > 0
        ? clampToToday(
            payload.advanceDate || todayISO || selectedDate,
            todayISO
          )
        : undefined;
    const advanceLedgerEntryId =
      advanceAmount > 0
        ? `entry-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
        : undefined;
    const advanceEntry: LedgerEntry | undefined =
      advanceAmount > 0 && advanceDate && advanceLedgerEntryId
        ? {
            id: advanceLedgerEntryId,
            type: "income",
            party: customer,
            note: `Pre-order advance · ${payload.campaign || "General"} · ${formatShortDate(payload.deliveryDate)}`,
            amount: advanceAmount,
            mode: advanceMode,
            ...(advanceAmount >= totalAmount ? { items } : {}),
            ...(effectiveActiveProfileId
              ? { handledBy: effectiveActiveProfileId }
              : {}),
            createdAt: nowISO,
          }
        : undefined;

    const newOrder = normalizePreOrder({
      id: `preorder-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      campaign: payload.campaign,
      deliveryDate: payload.deliveryDate,
      deliverySlot: payload.deliverySlot,
      customer,
      phone: payload.phone,
      channel: payload.channel,
      items,
      deliveryCharge: payload.deliveryCharge,
      totalAmount,
      advanceAmount,
      advanceMode: advanceAmount > 0 ? advanceMode : undefined,
      advanceDate,
      advanceLedgerEntryId,
      status: "booked",
      note: payload.note,
      handledBy: effectiveActiveProfileId ?? undefined,
      createdAt: nowISO,
    });
    if (!newOrder) {
      toast.error("Could not save pre-order — check the details");
      return;
    }

    const nextKnownIncome = prependUniqueLabel(
      current.knownIncomeParties,
      customer
    );
    const nextPartyRates = setPartyRatesForItems(
      current.partyRates,
      customer,
      newOrder.items
    );
    const partyRatesChanged = !arePartyRatesEqual(
      nextPartyRates,
      current.partyRates
    );
    const partyRatesPatch =
      partyRatesChanged && nextPartyRates
        ? { partyRates: nextPartyRates }
        : {};
    let nextChannels = current.partyChannels;
    if (payload.channel && customer) {
      const resolved = resolvePartyChannel(
        customer,
        current.partyChannels,
        collectUdhariPartyKeys(current)
      );
      if (resolved !== payload.channel) {
        nextChannels = {
          ...(current.partyChannels ?? {}),
          [normalizePartyKey(customer)]: payload.channel,
        };
      }
    }
    const channelsChanged = nextChannels !== current.partyChannels;

    const ops: SyncOperation[] = [
      createSyncOp("upsert_pre_order", { order: newOrder }),
    ];
    if (advanceEntry && advanceDate) {
      ops.push(
        createSyncOp("upsert_entry", { date: advanceDate, entry: advanceEntry })
      );
    }
    const settingsPatch: {
      knownIncomeParties?: string[];
      partyChannels?: Record<string, CustomerChannel>;
      partyRates?: PartyRateMap;
    } = {
      ...(nextKnownIncome !== current.knownIncomeParties
        ? { knownIncomeParties: nextKnownIncome }
        : {}),
      ...(channelsChanged ? { partyChannels: nextChannels } : {}),
      ...partyRatesPatch,
    };
    if (Object.keys(settingsPatch).length > 0) {
      ops.push(createSyncOp("update_settings", settingsPatch));
    }

    commitMutation((prev) => {
      let nextDays = prev.days;
      if (advanceEntry && advanceDate) {
        const day =
          nextDays[advanceDate] ?? createBlankDayRecord(advanceDate);
        nextDays = {
          ...nextDays,
          [advanceDate]: {
            ...day,
            entries: [...day.entries, advanceEntry],
          },
        };
      }
      return {
        ...prev,
        knownIncomeParties: prependUniqueLabel(
          prev.knownIncomeParties,
          customer
        ),
        ...(channelsChanged ? { partyChannels: nextChannels } : {}),
        ...partyRatesPatch,
        preOrders: [...(prev.preOrders ?? []), newOrder],
        days: nextDays,
      };
    }, ops);

    toast.success(`Pre-order booked · ${customer}`, {
      description: `${formatINR(newOrder.totalAmount)} · ${formatShortDate(newOrder.deliveryDate)}${
        advanceAmount > 0
          ? ` · ${formatINR(advanceAmount)} advance logged`
          : ""
      }`,
    });
  };

  const handleUpdatePreOrder = (
    id: string,
    payload: PreOrderPayload
  ): boolean => {
    const current = storeRef.current;
    const existing = (current.preOrders ?? []).find((o) => o.id === id);
    if (!existing) return false;
    if (existing.status === "delivered" || existing.status === "cancelled") {
      toast.error("Delivered or cancelled pre-orders can't be edited");
      return false;
    }

    const customer = payload.customer.trim();
    const items = normalizeSaleLineItems(payload.items) ?? [];
    const totalAmount = roundMoney(payload.totalAmount);
    if (!customer || items.length === 0 || !(totalAmount > 0)) {
      toast.error("Check customer, items and order total");
      return false;
    }

    const nowISO = new Date().toISOString();
    const nextCampaign = payload.campaign.trim() || "General";
    let advanceAmount = roundMoney(payload.advanceAmount);
    let advanceMode: PaymentMode | undefined =
      payload.advanceMode === "upi" ? "upi" : "cash";
    let advanceDate: string | undefined = payload.advanceDate
      ? clampToToday(payload.advanceDate, todayISO)
      : clampToToday(todayISO || selectedDate, todayISO);
    let advanceLedgerEntryId = existing.advanceLedgerEntryId;
    let newAdvanceEntry: LedgerEntry | undefined;
    let newAdvanceEntryDate: string | undefined;
    let updatedAdvanceEntry: LedgerEntry | undefined;
    let updatedAdvanceEntryDate: string | undefined;

    if (existing.advanceLedgerEntryId) {
      // Locked: the advance is already a Cashbook row — never re-log it.
      advanceAmount = existing.advanceAmount;
      advanceMode = existing.advanceMode ?? "cash";
      advanceDate = existing.advanceDate ?? advanceDate;
      advanceLedgerEntryId = existing.advanceLedgerEntryId;
      if (totalAmount < advanceAmount) {
        toast.error(
          `Order total can't be below the synced advance of ${formatINR(advanceAmount)}`
        );
        return false;
      }
      const entryDate = findEntryDate(existing.advanceLedgerEntryId);
      const day = entryDate ? current.days[entryDate] : undefined;
      const linkedEntry = day?.entries.find(
        (entry) => entry.id === existing.advanceLedgerEntryId
      );
      if (entryDate && linkedEntry) {
        const nextItems =
          totalAmount === advanceAmount ? items : undefined;
        const partyChanged = customer !== existing.customer;
        const hadItems = Boolean(linkedEntry.items && linkedEntry.items.length > 0);
        const itemsChanged =
          hadItems || nextItems !== undefined;
        if (partyChanged || itemsChanged) {
          const patched: LedgerEntry = {
            ...linkedEntry,
            party: customer,
          };
          if (nextItems) {
            patched.items = nextItems;
          } else {
            delete patched.items;
          }
          updatedAdvanceEntry = patched;
          updatedAdvanceEntryDate = entryDate;
        }
      }
    } else if (advanceAmount > 0) {
      if (advanceAmount > totalAmount) {
        toast.error("Advance cannot exceed the order total");
        return false;
      }
      const entryDate = clampToToday(
        advanceDate || todayISO || selectedDate,
        todayISO
      );
      const entryId = `entry-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      newAdvanceEntry = {
        id: entryId,
        type: "income",
        party: customer,
        note: `Pre-order advance · ${nextCampaign} · ${formatShortDate(payload.deliveryDate)}`,
        amount: advanceAmount,
        mode: advanceMode,
        ...(advanceAmount >= totalAmount ? { items } : {}),
        ...(effectiveActiveProfileId
          ? { handledBy: effectiveActiveProfileId }
          : {}),
        createdAt: nowISO,
      };
      newAdvanceEntryDate = entryDate;
      advanceLedgerEntryId = entryId;
      advanceDate = entryDate;
    } else {
      advanceAmount = 0;
      advanceMode = undefined;
      advanceDate = undefined;
      advanceLedgerEntryId = undefined;
    }

    const updated = normalizePreOrder({
      ...existing,
      campaign: payload.campaign,
      deliveryDate: payload.deliveryDate,
      deliverySlot: payload.deliverySlot,
      customer,
      phone: payload.phone,
      channel: payload.channel,
      items,
      deliveryCharge: payload.deliveryCharge,
      totalAmount,
      advanceAmount,
      advanceMode,
      advanceDate,
      advanceLedgerEntryId,
      note: payload.note,
    });
    if (!updated) {
      toast.error("Could not save pre-order — check the details");
      return false;
    }

    const nextKnownIncome = prependUniqueLabel(
      current.knownIncomeParties,
      customer
    );
    const nextPartyRates = setPartyRatesForItems(
      current.partyRates,
      customer,
      updated.items
    );
    const partyRatesChanged = !arePartyRatesEqual(
      nextPartyRates,
      current.partyRates
    );
    const partyRatesPatch =
      partyRatesChanged && nextPartyRates
        ? { partyRates: nextPartyRates }
        : {};
    let nextChannels = current.partyChannels;
    if (payload.channel && customer) {
      const resolved = resolvePartyChannel(
        customer,
        current.partyChannels,
        collectUdhariPartyKeys(current)
      );
      if (resolved !== payload.channel) {
        nextChannels = {
          ...(current.partyChannels ?? {}),
          [normalizePartyKey(customer)]: payload.channel,
        };
      }
    }
    const channelsChanged = nextChannels !== current.partyChannels;

    const ops: SyncOperation[] = [
      createSyncOp("upsert_pre_order", { order: updated }),
    ];
    if (newAdvanceEntry && newAdvanceEntryDate) {
      ops.push(
        createSyncOp("upsert_entry", {
          date: newAdvanceEntryDate,
          entry: newAdvanceEntry,
        })
      );
    }
    if (updatedAdvanceEntry && updatedAdvanceEntryDate) {
      ops.push(
        createSyncOp("upsert_entry", {
          date: updatedAdvanceEntryDate,
          entry: updatedAdvanceEntry,
        })
      );
    }
    const settingsPatch: {
      knownIncomeParties?: string[];
      partyChannels?: Record<string, CustomerChannel>;
      partyRates?: PartyRateMap;
    } = {
      ...(nextKnownIncome !== current.knownIncomeParties
        ? { knownIncomeParties: nextKnownIncome }
        : {}),
      ...(channelsChanged ? { partyChannels: nextChannels } : {}),
      ...partyRatesPatch,
    };
    if (Object.keys(settingsPatch).length > 0) {
      ops.push(createSyncOp("update_settings", settingsPatch));
    }

    commitMutation((prev) => {
      let nextDays = prev.days;
      if (newAdvanceEntry && newAdvanceEntryDate) {
        const day =
          nextDays[newAdvanceEntryDate] ??
          createBlankDayRecord(newAdvanceEntryDate);
        nextDays = {
          ...nextDays,
          [newAdvanceEntryDate]: {
            ...day,
            entries: [...day.entries, newAdvanceEntry],
          },
        };
      }
      if (updatedAdvanceEntry && updatedAdvanceEntryDate) {
        const day = nextDays[updatedAdvanceEntryDate];
        if (day) {
          nextDays = {
            ...nextDays,
            [updatedAdvanceEntryDate]: {
              ...day,
              entries: day.entries.map((entry) =>
                entry.id === updatedAdvanceEntry.id
                  ? updatedAdvanceEntry
                  : entry
              ),
            },
          };
        }
      }
      return {
        ...prev,
        knownIncomeParties: prependUniqueLabel(
          prev.knownIncomeParties,
          customer
        ),
        ...(channelsChanged ? { partyChannels: nextChannels } : {}),
        ...partyRatesPatch,
        preOrders: (prev.preOrders ?? []).map((order) =>
          order.id === id ? updated : order
        ),
        days: nextDays,
      };
    }, ops);

    setEditingPreOrder(null);
    setPreOrderDrawerOpen(false);
    toast.success("Pre-order updated", {
      description: `${customer} · ${formatShortDate(updated.deliveryDate)}`,
    });
    return true;
  };

  const handleDeletePreOrder = (id: string) => {
    const current = storeRef.current;
    const existing = (current.preOrders ?? []).find((o) => o.id === id);
    if (!existing) return;
    const index = (current.preOrders ?? []).findIndex((o) => o.id === id);

    commitMutation(
      (prev) => ({
        ...prev,
        preOrders: (prev.preOrders ?? []).filter((o) => o.id !== id),
      }),
      [createSyncOp("delete_pre_order", { id })]
    );

    toast("Pre-order removed", {
      description: `${existing.customer} · Cashbook & Udhari entries kept`,
      action: {
        label: "Undo",
        onClick: () => {
          commitMutation(
            (prev) => {
              if ((prev.preOrders ?? []).some((o) => o.id === existing.id)) {
                return prev;
              }
              const nextOrders = [...(prev.preOrders ?? [])];
              nextOrders.splice(
                Math.min(index, nextOrders.length),
                0,
                existing
              );
              return { ...prev, preOrders: nextOrders };
            },
            [createSyncOp("upsert_pre_order", { order: existing })]
          );
        },
      },
    });
  };

  const handleCancelPreOrder = (id: string) => {
    const existing = (storeRef.current.preOrders ?? []).find(
      (o) => o.id === id
    );
    if (!existing || existing.status === "cancelled") return;
    if (existing.status === "delivered") {
      toast.error("Delivered pre-orders can't be cancelled");
      return;
    }
    const updated: PreOrder = { ...existing, status: "cancelled" };
    commitMutation(
      (prev) => ({
        ...prev,
        preOrders: (prev.preOrders ?? []).map((o) =>
          o.id === id ? updated : o
        ),
      }),
      [createSyncOp("upsert_pre_order", { order: updated })]
    );
    toast(`Pre-order cancelled · ${existing.customer}`, {
      description: "Advance already logged in the Cashbook stays untouched.",
    });
  };

  const handleSetPreOrderStatus = (
    id: string,
    status: "booked" | "preparing" | "ready"
  ) => {
    const existing = (storeRef.current.preOrders ?? []).find(
      (o) => o.id === id
    );
    if (
      !existing ||
      existing.status === "delivered" ||
      existing.status === "cancelled" ||
      existing.status === status
    ) {
      return;
    }
    const updated: PreOrder = { ...existing, status };
    commitMutation(
      (prev) => ({
        ...prev,
        preOrders: (prev.preOrders ?? []).map((o) =>
          o.id === id ? updated : o
        ),
      }),
      [createSyncOp("upsert_pre_order", { order: updated })]
    );
  };

  const handleDeliverPreOrder = (
    order: PreOrder,
    settlementMode: PreOrderSettlementMode
  ) => {
    const current = storeRef.current;
    const liveOrder =
      (current.preOrders ?? []).find((o) => o.id === order.id) ?? order;
    const today = todayISO || getTodayISO();
    const plan = planPreOrderDelivery({
      order: liveOrder,
      settlementMode,
      deliveredDate: today,
      todayISO: today,
      handledBy: effectiveActiveProfileId ?? undefined,
    });
    if (!plan.ok) {
      toast.error(plan.error);
      return;
    }

    const ops: SyncOperation[] = [
      createSyncOp("upsert_pre_order", { order: plan.order }),
    ];
    if (plan.ledgerEntry) {
      ops.push(
        createSyncOp("upsert_entry", {
          date: plan.deliveredDate,
          entry: plan.ledgerEntry,
        })
      );
    }
    if (plan.udhariOrders) {
      for (const udhariOrder of plan.udhariOrders) {
        ops.push(
          createSyncOp("upsert_udhari_order", { order: udhariOrder })
        );
      }
    }
    const nextKnownIncome = prependUniqueLabel(
      current.knownIncomeParties,
      plan.order.customer
    );
    const nextKnownUdhari =
      plan.udhariOrders && plan.udhariOrders.length > 0
        ? prependUniqueLabel(
            current.knownUdhariCustomers,
            plan.order.customer
          )
        : current.knownUdhariCustomers;
    const settingsPatch: {
      knownIncomeParties?: string[];
      knownUdhariCustomers?: string[];
    } = {
      ...(nextKnownIncome !== current.knownIncomeParties
        ? { knownIncomeParties: nextKnownIncome }
        : {}),
      ...(nextKnownUdhari !== current.knownUdhariCustomers
        ? { knownUdhariCustomers: nextKnownUdhari }
        : {}),
    };
    if (Object.keys(settingsPatch).length > 0) {
      ops.push(createSyncOp("update_settings", settingsPatch));
    }

    commitMutation((prev) => {
      let nextDays = prev.days;
      if (plan.ledgerEntry) {
        const day =
          nextDays[plan.deliveredDate] ??
          createBlankDayRecord(plan.deliveredDate);
        nextDays = {
          ...nextDays,
          [plan.deliveredDate]: {
            ...day,
            entries: [...day.entries, plan.ledgerEntry],
          },
        };
      }
      return {
        ...prev,
        knownIncomeParties: prependUniqueLabel(
          prev.knownIncomeParties,
          plan.order.customer
        ),
        ...(nextKnownUdhari !== current.knownUdhariCustomers
          ? {
              knownUdhariCustomers: prependUniqueLabel(
                prev.knownUdhariCustomers,
                plan.order.customer
              ),
            }
          : {}),
        preOrders: (prev.preOrders ?? []).map((o) =>
          o.id === plan.order.id ? plan.order : o
        ),
        udhariOrders:
          plan.udhariOrders && plan.udhariOrders.length > 0
            ? [...prev.udhariOrders, ...plan.udhariOrders]
            : prev.udhariOrders,
        days: nextDays,
      };
    }, ops);

    const description =
      plan.balanceAmount <= 0
        ? "Fully paid in advance — no Cashbook entry created"
        : plan.ledgerEntry
          ? `${formatINR(plan.balanceAmount)} added to Cashbook (${
              settlementMode === "upi" ? "UPI" : "Cash"
            })`
          : `${formatINR(plan.balanceAmount)} added to Udhari Khata`;
    toast.success(`${plan.order.customer} delivered`, { description });
  };

  const handleAddProduct = (product: Omit<ProductItem, "id">) => {
    const slug = product.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    const id = `${slug || "item"}-${Math.random().toString(36).slice(2, 6)}`;
    const newProduct: ProductItem = { ...product, id };
    const sortOrder = storeRef.current.products.length;

    commitMutation(
      (prev) => ({
        ...prev,
        products: [...prev.products, newProduct],
      }),
      [createSyncOp("upsert_product", { product: newProduct, sortOrder })]
    );
    toast.success(`Added ${product.name}`);
  };

  const handleUpdateProduct = (id: string, patch: Partial<ProductItem>) => {
    const index = storeRef.current.products.findIndex((p) => p.id === id);
    if (index === -1) return;
    const updatedProduct: ProductItem = {
      ...storeRef.current.products[index],
      ...patch,
    };

    commitMutation(
      (prev) => ({
        ...prev,
        products: prev.products.map((p) => (p.id === id ? updatedProduct : p)),
      }),
      [
        createSyncOp("upsert_product", {
          product: updatedProduct,
          sortOrder: index,
        }),
      ]
    );
  };

  const handleDeleteProduct = (id: string) => {
    if (storeRef.current.products.length <= 1) return;
    const index = storeRef.current.products.findIndex((p) => p.id === id);
    if (index === -1) return;
    const removed = storeRef.current.products[index];

    commitMutation(
      (prev) => ({
        ...prev,
        products: prev.products.filter((p) => p.id !== id),
      }),
      [createSyncOp("delete_product", { id })]
    );

    toast(`Removed ${removed.name}`, {
      action: {
        label: "Undo",
        onClick: () => {
          commitMutation(
            (prev) =>
              prev.products.some((p) => p.id === removed.id)
                ? prev
                : { ...prev, products: [...prev.products, removed] },
            [
              createSyncOp("upsert_product", {
                product: removed,
                sortOrder: index,
              }),
            ]
          );
        },
      },
    });
  };

  const updateDayFields = (
    targetDate: string,
    updater: (
      day: ReturnType<typeof createBlankDayRecord>
    ) => ReturnType<typeof createBlankDayRecord>,
    opts?: { debounceMs?: number }
  ) => {
    const existing =
      storeRef.current.days[targetDate] ?? createBlankDayRecord(targetDate);
    const updatedDay = updater(existing);

    commitMutation(
      (prev) => {
        const currentDayRecord =
          prev.days[targetDate] ?? createBlankDayRecord(targetDate);
        return {
          ...prev,
          days: {
            ...prev.days,
            [targetDate]: updater(currentDayRecord),
          },
        };
      },
      [
        createSyncOp("upsert_day_reconciliation", {
          date: targetDate,
          openingCashOverride: updatedDay.openingCashOverride,
          cashAdded: updatedDay.cashAdded,
          cashAddedSource: updatedDay.cashAddedSource,
          cashDeposited: updatedDay.cashDeposited,
          cashDepositedTarget: updatedDay.cashDepositedTarget,
          pouchHandedOver: normalizePouchHandedOver(updatedDay.pouchHandedOver),
          actualCashCount: updatedDay.actualCashCount,
          note: updatedDay.note,
        }),
      ],
      { debounceMs: opts?.debounceMs ?? 250 }
    );
  };

  const updateCurrentDayFields = (
    updater: (
      day: ReturnType<typeof createBlankDayRecord>
    ) => ReturnType<typeof createBlankDayRecord>,
    opts?: { debounceMs?: number }
  ) => updateDayFields(selectedDate, updater, opts);

  const handleTogglePouchHandedOver = (profileId: string) => {
    updateCurrentDayFields((day) => {
      const current = { ...normalizePouchHandedOver(day.pouchHandedOver) };
      if (current[profileId]) {
        delete current[profileId];
      } else {
        current[profileId] = true;
      }
      const next = Object.keys(current).length > 0 ? current : undefined;
      return { ...day, pouchHandedOver: next };
    });
  };

  const handleChangeCashBoxMode = (cashBoxMode: CashBoxMode) => {
    commitMutation(
      (prev) => ({ ...prev, cashBoxMode }),
      [createSyncOp("update_settings", { cashBoxMode })]
    );
  };

  const handleExportStatementCSV = () => {
    const statement = activeStatement;
    const cell = (value: string | number) => {
      const text = String(value);
      return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const row = (values: Array<string | number>) => values.map(cell).join(",");

    const statusLabel =
      statement.status === "mtd"
        ? "Month to Date"
        : statement.status === "closed"
          ? "Closed Month"
          : statement.status === "upcoming"
            ? "Upcoming"
            : "Custom Range";
    const periodLabel =
      statement.mode === "monthly" && statement.yearMonth
        ? formatMonthYear(statement.yearMonth)
        : `${formatShortDate(statement.startDate)} – ${formatShortDate(statement.endDate)}`;
    const periodSlug =
      statement.mode === "monthly" && statement.yearMonth
        ? statement.yearMonth
        : `${statement.startDate}_${statement.endDate}`;

    const lines: string[] = [];
    lines.push(row(["Rashmi Products — Statement Export"]));
    lines.push("");
    lines.push(row(["Period"]));
    lines.push(row(["Statement", periodLabel]));
    lines.push(row(["Status", statusLabel]));
    lines.push(row(["Range", `${statement.startDate} to ${statement.endDate}`]));
    lines.push(row(["As of", statement.asOfDate]));
    lines.push(row(["Active days", statement.activeDaysCount]));
    lines.push("");
    lines.push(row(["Summary"]));
    lines.push(row(["Total inflow", statement.totalIncome]));
    lines.push(row(["Cash inflow", statement.cashIncome]));
    lines.push(row(["UPI inflow", statement.upiIncome]));
    lines.push(row(["Total outflow", statement.totalExpenses]));
    lines.push(row(["Cash outflow", statement.cashExpenses]));
    lines.push(row(["UPI outflow", statement.upiExpenses]));
    lines.push(row(["P&L expenses (earned)", statement.earnedExpenses]));
    if (statement.accrualExpensesIncluded > 0) {
      lines.push(
        row([
          "Expenses counted from other months",
          statement.accrualExpensesIncluded,
        ])
      );
    }
    if (statement.accrualExpensesExcluded > 0) {
      lines.push(
        row([
          "Expenses excluded (paid for another month)",
          statement.accrualExpensesExcluded,
        ])
      );
    }
    lines.push(row(["Net profit", statement.netProfit]));
    lines.push(
      row([
        "Profit margin %",
        statement.profitMarginPercent !== null
          ? statement.profitMarginPercent.toFixed(1)
          : "",
      ])
    );
    if (
      statement.udhariBilledThisMonth > 0 ||
      statement.linkedUdhariCollectedThisMonth > 0 ||
      statement.earnedExpenses !== statement.totalExpenses
    ) {
      lines.push(
        row(["Earned profit (P&L / incl. Udhari)", statement.earnedProfit])
      );
      if (statement.earnedProfitMarginPercent !== null) {
        lines.push(
          row([
            "Earned profit margin %",
            statement.earnedProfitMarginPercent.toFixed(1),
          ])
        );
      }
    }
    for (const item of statement.accrualIncludedItems) {
      lines.push(
        row([
          `Included in P&L: ${item.party} (paid ${item.paidDate})`,
          item.amount,
        ])
      );
    }
    for (const item of statement.accrualExcludedItems) {
      lines.push(
        row([
          `Excluded from P&L: ${item.party} (paid ${item.paidDate}, for ${item.accrualMonth})`,
          item.amount,
        ])
      );
    }
    lines.push("");
    lines.push(row(["Cash Reconciliation (Physical Drawer)"]));
    lines.push(row(["Opening cash", statement.openingCash]));
    lines.push(row(["+ Cash income", statement.cashIncome]));
    lines.push(row(["− Cash expenses", statement.cashExpenses]));
    lines.push(row(["+ Change via GPay", statement.totalUpiChangeReimbursed]));
    lines.push(row(["+ Cash added", statement.totalCashAdded]));
    lines.push(row(["− Deposited to Bank / Safe", statement.depositedToBank]));
    lines.push(row(["− Owner Draw", statement.ownerDrawTotal]));
    lines.push(row(["− Reimbursed to Pocket", statement.reimbursedToPocket]));
    lines.push(row(["± Count variance", statement.totalCountVariance]));
    lines.push(row(["Closing cash in hand", statement.closingCash]));
    lines.push(row(["Bank / UPI net", statement.upiNet]));
    lines.push("");
    lines.push(row(["Daily Statement"]));
    lines.push(
      row([
        "Date",
        "Cash In",
        "Cash Out",
        "Cash Net",
        "UPI In",
        "UPI Out",
        "UPI Net",
        "Total In",
        "Total Out",
        "Day Net",
        "Opening Cash",
        "Closing Cash",
        "Count Variance",
      ])
    );

    const recordedDayRows = statement.days.filter(
      (day) =>
        day.incomeCount > 0 ||
        day.expenseCount > 0 ||
        day.cashAdded > 0 ||
        day.cashDeposited > 0 ||
        day.openingSource === "manual" ||
        day.actualCashCount !== null
    );

    for (const day of recordedDayRows) {
      lines.push(
        row([
          day.date,
          day.cashIncome,
          day.cashExpenses,
          day.cashDayNet,
          day.upiIncome,
          day.upiExpenses,
          day.upiNet,
          day.totalIncome,
          day.totalExpenses,
          day.dayNet,
          day.openingCash,
          day.effectiveClosingCash,
          day.countVariance ?? "",
        ])
      );
    }

    lines.push(
      row([
        "TOTAL",
        statement.cashIncome,
        statement.cashExpenses,
        statement.cashNet,
        statement.upiIncome,
        statement.upiExpenses,
        statement.upiNet,
        statement.totalIncome,
        statement.totalExpenses,
        statement.netProfit,
        "",
        statement.closingCash,
        statement.totalCountVariance,
      ])
    );

    const blob = new Blob([`\uFEFF${lines.join("\r\n")}`], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `rashmi-statement-${periodSlug}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${periodLabel} statement CSV (all channels)`);
  };

  const handleExportJSON = () => {
    const blob = new Blob([JSON.stringify(store, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `rashmi-products-cash-tally-${todayISO || "export"}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Downloaded ledger JSON backup");
  };

  const handleImportJSON = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = normalizeStore(JSON.parse(text));
      if (!parsed) {
        toast.error("Invalid backup file format");
        return;
      }
      commitMutation(
        () => parsed,
        [createSyncOp("replace_store", { store: parsed })]
      );
      toast.success("Restored ledger from backup");
    } catch {
      toast.error("Could not read JSON backup file");
    }
  };

  const handleResetSample = () => {
    const prevSnapshot = storeRef.current;
    const prevDate = selectedDate;
    const prevMode = statementMode;
    const prevMonth = statementMonth;
    const sample = createSampleStore();

    commitMutation(
      () => sample,
      [createSyncOp("replace_store", { store: sample })]
    );
    setSelectedDate("2026-11-28");
    setStatementMode("monthly");
    setStatementMonth("2026-11");
    toast.success("Restored 28 Nov diary sample", {
      action: {
        label: "Undo",
        onClick: () => {
          commitMutation(
            () => prevSnapshot,
            [createSyncOp("replace_store", { store: prevSnapshot })]
          );
          setSelectedDate(prevDate);
          setStatementMode(prevMode);
          setStatementMonth(prevMonth);
        },
      },
    });
  };

  const handleClearAll = () => {
    const prevSnapshot = storeRef.current;
    const prevDate = selectedDate;
    const empty = createEmptyStore();

    commitMutation(
      () => empty,
      [createSyncOp("replace_store", { store: empty })]
    );
    setSelectedDate(todayISO || getTodayISO());
    toast("Started a fresh empty ledger", {
      action: {
        label: "Undo",
        onClick: () => {
          commitMutation(
            () => prevSnapshot,
            [createSyncOp("replace_store", { store: prevSnapshot })]
          );
          setSelectedDate(prevDate);
        },
      },
    });
  };

  const handleManualSync = () => {
    if (demoModeRef.current) return;
    void syncOutboxAndPull({ pullAfter: true, manual: true });
  };

  const handleLockSession = async () => {
    if (demoModeRef.current) {
      demoModeRef.current = false;
      setDemoMode(false);
      writeDemoSessionMarker(false);
    } else {
      if (readOutbox().length > 0) {
        await syncOutboxAndPull({ pullAfter: false });
      }
      writeClientSyncMeta({ wasAuthenticated: false });
    }
    await logoutSession();
    setHydrated(false);
    setAuthState("locked");
  };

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
