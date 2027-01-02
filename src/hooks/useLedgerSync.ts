"use client";

import * as React from "react";
import { toast } from "sonner";
import {
  POLL_INTERVAL_MS,
  RETRY_DELAYS_MS,
  type AuthState,
} from "@/hooks/ledger-helpers";
import {
  getCurrentYearMonth,
  getTodayISO,
  shiftDate,
} from "@/lib/format";
import {
  createEmptyStore,
  createSampleStore,
  loadDemoStoreRaw,
  loadLocalStoreRaw,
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
import { mergeSyncPullIntoStore } from "@/lib/sync-merge";
import type { LedgerStore } from "@/types/ledger";
import type { SyncBackend, SyncOperation, SyncStatus } from "@/types/sync";

export interface UseLedgerSyncParams {
  store: LedgerStore;
  setStore: React.Dispatch<React.SetStateAction<LedgerStore>>;
  hydrated: boolean;
  setHydrated: React.Dispatch<React.SetStateAction<boolean>>;
  authState: AuthState;
  setAuthState: React.Dispatch<React.SetStateAction<AuthState>>;
  demoMode: boolean;
  setDemoMode: React.Dispatch<React.SetStateAction<boolean>>;
  setPinRequired: React.Dispatch<React.SetStateAction<boolean>>;
  setSyncBackend: React.Dispatch<React.SetStateAction<SyncBackend | null>>;
  setSyncStatus: React.Dispatch<React.SetStateAction<SyncStatus>>;
  setPendingSyncCount: React.Dispatch<React.SetStateAction<number>>;
  setLastSyncedAt: React.Dispatch<React.SetStateAction<number | null>>;
  setTodayISO: React.Dispatch<React.SetStateAction<string>>;
  setSelectedDate: React.Dispatch<React.SetStateAction<string>>;
  setStatementMode: React.Dispatch<React.SetStateAction<"monthly" | "custom">>;
  setStatementMonth: React.Dispatch<React.SetStateAction<string>>;
  setCustomStart: React.Dispatch<React.SetStateAction<string>>;
  setCustomEnd: React.Dispatch<React.SetStateAction<string>>;
}

export function useLedgerSync({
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
}: UseLedgerSyncParams) {
  const storeRef = React.useRef<LedgerStore>(store);
  const deviceIdRef = React.useRef<string>("web");
  const demoModeRef = React.useRef(false);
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
    [
      setAuthState,
      setLastSyncedAt,
      setPendingSyncCount,
      setStore,
      setSyncBackend,
      setSyncStatus,
    ]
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
    [setPendingSyncCount, setStore, syncOutboxAndPull]
  );

  const initializeWorkspaceDates = React.useCallback(
    (today: string) => {
      setTodayISO(today);
      setSelectedDate(today);
      setStatementMode("monthly");
      setStatementMonth(getCurrentYearMonth(today));
      setCustomEnd(today);
      setCustomStart(shiftDate(today, -2));
    },
    [
      setCustomEnd,
      setCustomStart,
      setSelectedDate,
      setStatementMode,
      setStatementMonth,
      setTodayISO,
    ]
  );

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
  }, [
    initializeWorkspaceDates,
    setAuthState,
    setDemoMode,
    setHydrated,
    setLastSyncedAt,
    setPendingSyncCount,
    setPinRequired,
    setStore,
    setSyncBackend,
    setSyncStatus,
  ]);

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
  }, [
    hydrated,
    authState,
    demoMode,
    setSelectedDate,
    setStore,
    setTodayISO,
    syncOutboxAndPull,
  ]);

  const handleManualSync = React.useCallback(() => {
    if (demoModeRef.current) return;
    void syncOutboxAndPull({ pullAfter: true, manual: true });
  }, [syncOutboxAndPull]);

  const handleLockSession = React.useCallback(async () => {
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
    setAuthState("locked");
  }, [setAuthState, setDemoMode, syncOutboxAndPull]);

  return {
    storeRef,
    demoModeRef,
    syncOutboxAndPull,
    commitMutation,
    initializeWorkspaceDates,
    hydrateAndSync,
    handleManualSync,
    handleLockSession,
  };
}
