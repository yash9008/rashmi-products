"use client";

import * as React from "react";
import { toast } from "sonner";
import { AppSidebar, type AppView } from "@/components/AppSidebar";
import { CashMetricStrip } from "@/components/CashMetricStrip";
import { LedgerWorkspace } from "@/components/LedgerWorkspace";
import { MonthlyStatementView } from "@/components/MonthlyStatementView";
import { ReconcileSheet } from "@/components/ReconcileSheet";
import { TopBar } from "@/components/TopBar";
import {
  UdhariOrderSheet,
  type UdhariOrderPayload,
} from "@/components/UdhariOrderSheet";
import { UdhariView } from "@/components/UdhariView";
import { Skeleton } from "@/components/ui/skeleton";
import {
  computeAllDaySummaries,
  computeMonthlyStatement,
  computePeriodStatement,
  createBlankDayRecord,
  listAvailableMonths,
} from "@/lib/accounting";
import {
  formatCompactRangeLabel,
  formatMonthShort,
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
  fetchServerStore,
  flushServerStoreOnUnload,
  getStoreFreshness,
  loadLocalStoreRaw,
  normalizeStore,
  persistServerStore,
  readSyncMeta,
  resolveHydratedStore,
  saveStore,
  stampStore,
  STORAGE_KEY,
} from "@/lib/storage";
import {
  computeUdhariCustomerSummaries,
  computeUdhariTotals,
  normalizeCustomerKey,
} from "@/lib/udhari";
import {
  type CashAddedSource,
  type CashBoxMode,
  type CashDepositedTarget,
  type EntryType,
  type LedgerEntry,
  type LedgerStore,
  type PaymentMode,
  type ProductItem,
  type UdhariOrder,
  type UdhariPayment,
} from "@/types/ledger";

const RETRY_DELAYS_MS = [500, 1500, 3000] as const;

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
  const [hydrated, setHydrated] = React.useState(false);
  const [store, setStore] = React.useState<LedgerStore>(() => createSampleStore());
  const [activeView, setActiveView] = React.useState<AppView>("daily");
  const [selectedDate, setSelectedDate] = React.useState<string>("2026-11-28");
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
  const [udhariDrawerOpen, setUdhariDrawerOpen] = React.useState(false);
  const [udhariDrawerSession, setUdhariDrawerSession] = React.useState(0);
  const [udhariDrawerCustomer, setUdhariDrawerCustomer] = React.useState<
    string | undefined
  >(undefined);
  const [udhariDrawerDate, setUdhariDrawerDate] = React.useState<string>("");

  const [mobileSidebarOpen, setMobileSidebarOpen] = React.useState(false);
  const [reconcileOpen, setReconcileOpen] = React.useState(false);
  const [reconcileFocus, setReconcileFocus] = React.useState<
    "opening" | "added" | "deposited" | "count" | null
  >(null);

  const incomeInputRef = React.useRef<HTMLInputElement>(null);
  const expenseInputRef = React.useRef<HTMLInputElement>(null);
  const storeRef = React.useRef<LedgerStore>(store);
  const pendingSaveRef = React.useRef<LedgerStore | null>(null);
  const savingRef = React.useRef(false);
  const retryTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryCountRef = React.useRef(0);

  const enqueueServerSave = React.useCallback((snapshot: LedgerStore) => {
    pendingSaveRef.current = snapshot;
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }

    async function flushQueue() {
      if (savingRef.current) return;
      savingRef.current = true;
      try {
        while (pendingSaveRef.current) {
          const target = pendingSaveRef.current;
          pendingSaveRef.current = null;

          const result = await persistServerStore(target);
          if (result.ok) {
            retryCountRef.current = 0;
            if (!pendingSaveRef.current) {
              saveStore(storeRef.current, { dirty: false });
            }
            continue;
          }

          if (result.conflict && result.serverStore) {
            if (
              getStoreFreshness(result.serverStore) >
              getStoreFreshness(storeRef.current)
            ) {
              storeRef.current = result.serverStore;
              setStore(result.serverStore);
              saveStore(result.serverStore, { dirty: false });
              toast.warning(
                "Synced newer data from another tab or device — please verify your last entry"
              );
            }
            pendingSaveRef.current = null;
            retryCountRef.current = 0;
            break;
          }

          pendingSaveRef.current ??= target;
          if (retryCountRef.current < RETRY_DELAYS_MS.length) {
            const delay = RETRY_DELAYS_MS[retryCountRef.current];
            retryCountRef.current += 1;
            retryTimerRef.current = setTimeout(() => {
              retryTimerRef.current = null;
              if (pendingSaveRef.current) {
                void flushQueue();
              }
            }, delay);
          } else {
            retryCountRef.current = 0;
            toast.error("Saved in browser — couldn't reach local server yet");
          }
          break;
        }
      } finally {
        savingRef.current = false;
      }
    }

    if (!savingRef.current) {
      void flushQueue();
    }
  }, []);

  const applyStoreChange = React.useCallback(
    (updater: (prev: LedgerStore) => LedgerStore) => {
      const current = storeRef.current;
      const next = updater(current);
      if (next === current) return;
      const stamped = stampStore(next, current.updatedAt ?? 0);
      storeRef.current = stamped;
      saveStore(stamped, { dirty: true });
      setStore(stamped);
      void enqueueServerSave(stamped);
    },
    [enqueueServerSave]
  );

  React.useEffect(() => {
    let cancelled = false;

    async function hydrate() {
      const today = getTodayISO();
      const localStore = loadLocalStoreRaw();
      const syncMeta = readSyncMeta();
      const serverStore = await fetchServerStore();
      if (cancelled) return;

      const { store: resolved, needsServerSync } = resolveHydratedStore(
        serverStore,
        localStore,
        syncMeta
      );

      storeRef.current = resolved;
      setTodayISO(today);
      setStore(resolved);
      saveStore(resolved, { dirty: needsServerSync });
      setSelectedDate(today);
      setStatementMode("monthly");
      setStatementMonth(getCurrentYearMonth(today));
      setCustomEnd(today);
      setCustomStart(shiftDate(today, -2));
      setHydrated(true);

      if (needsServerSync) {
        void enqueueServerSave(resolved);
      }
    }

    void hydrate();
    return () => {
      cancelled = true;
    };
  }, [enqueueServerSave]);

  React.useEffect(() => {
    if (!hydrated) return;
    let cancelled = false;

    const flushIfDirty = () => {
      if (
        pendingSaveRef.current ||
        savingRef.current ||
        readSyncMeta().dirty
      ) {
        flushServerStoreOnUnload(storeRef.current);
      }
    };

    const resyncOnActive = async () => {
      const currentToday = getTodayISO();
      setTodayISO((prev) => (prev === currentToday ? prev : currentToday));

      if (pendingSaveRef.current || readSyncMeta().dirty) {
        void enqueueServerSave(pendingSaveRef.current ?? storeRef.current);
        return;
      }

      const serverStore = await fetchServerStore();
      if (cancelled || !serverStore) return;
      if (pendingSaveRef.current || readSyncMeta().dirty) return;
      if (getStoreFreshness(serverStore) > getStoreFreshness(storeRef.current)) {
        storeRef.current = serverStore;
        setStore(serverStore);
        saveStore(serverStore, { dirty: false });
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        flushIfDirty();
      } else if (document.visibilityState === "visible") {
        void resyncOnActive();
      }
    };

    const handleFocusOrOnline = () => {
      void resyncOnActive();
    };

    const handleStorage = (e: StorageEvent) => {
      if (e.key !== STORAGE_KEY || !e.newValue) return;
      try {
        const parsed = normalizeStore(JSON.parse(e.newValue));
        if (
          parsed &&
          getStoreFreshness(parsed) > getStoreFreshness(storeRef.current)
        ) {
          pendingSaveRef.current = null;
          storeRef.current = parsed;
          setStore(parsed);
        }
      } catch {
        // Ignore malformed cross-tab payload.
      }
    };

    window.addEventListener("pagehide", flushIfDirty);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("focus", handleFocusOrOnline);
    window.addEventListener("online", handleFocusOrOnline);
    window.addEventListener("storage", handleStorage);

    return () => {
      cancelled = true;
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      window.removeEventListener("pagehide", flushIfDirty);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("focus", handleFocusOrOnline);
      window.removeEventListener("online", handleFocusOrOnline);
      window.removeEventListener("storage", handleStorage);
    };
  }, [hydrated, enqueueServerSave]);

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey) return;
      const key = e.key.toLowerCase();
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
        e.preventDefault();
        setActiveView("udhari");
      } else if (key === "3") {
        e.preventDefault();
        setActiveView("statements");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const allSummaries = React.useMemo(
    () => computeAllDaySummaries(store, selectedDate),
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

  const currentDay = store.days[selectedDate] ?? createBlankDayRecord(selectedDate);
  const currentSummary = allSummaries[selectedDate];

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

  const handleSelectStatementMonth = (yearMonth: string) => {
    setStatementMode("monthly");
    setStatementMonth(yearMonth);
  };

  const handleShiftStatementMonth = (delta: number) => {
    const baseMonth =
      statementMode === "monthly" ? statementMonth : getYearMonth(customStart);
    setStatementMode("monthly");
    setStatementMonth(shiftYearMonth(baseMonth, delta));
  };

  const handleSelectCustomRange = (startDate: string, endDate: string) => {
    const normalizedStart = startDate <= endDate ? startDate : endDate;
    const normalizedEnd = startDate <= endDate ? endDate : startDate;
    setCustomStart(normalizedStart);
    setCustomEnd(normalizedEnd);
    setStatementMode("custom");
  };

  const dayUdhariOrders = React.useMemo(
    () => store.udhariOrders.filter((o) => o.date === selectedDate),
    [store.udhariOrders, selectedDate]
  );

  const dayUdhariTotal = React.useMemo(
    () => dayUdhariOrders.reduce((sum, o) => sum + o.amount, 0),
    [dayUdhariOrders]
  );

  const openReconcile = (
    focusTarget: "opening" | "added" | "deposited" | "count" | null = null
  ) => {
    setReconcileFocus(focusTarget);
    setReconcileOpen(true);
  };

  const handleAddEntry = ({
    type,
    party,
    note,
    amount,
    mode,
  }: {
    type: EntryType;
    party: string;
    note?: string;
    amount: number;
    mode: PaymentMode;
  }) => {
    const targetDate = selectedDate;
    const newEntry: LedgerEntry = {
      id: `entry-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      type,
      party,
      note,
      amount,
      mode,
      createdAt: new Date().toISOString(),
    };

    applyStoreChange((prev) => {
      const existing = prev.days[targetDate] ?? createBlankDayRecord(targetDate);
      const nextParties =
        type === "income" && party
          ? prependUniqueLabel(prev.knownIncomeParties, party)
          : prev.knownIncomeParties;
      const nextLabels =
        type === "expense" && party
          ? prependUniqueLabel(prev.knownExpenseLabels, party)
          : prev.knownExpenseLabels;

      return {
        ...prev,
        knownIncomeParties: nextParties,
        knownExpenseLabels: nextLabels,
        days: {
          ...prev.days,
          [targetDate]: {
            ...existing,
            entries: [...existing.entries, newEntry],
          },
        },
      };
    });
  };

  const handleUpdateEntry = (
    id: string,
    patch: { party: string; note?: string; amount: number; mode: PaymentMode }
  ) => {
    const targetDate = selectedDate;
    applyStoreChange((prev) => {
      const existing = prev.days[targetDate];
      if (!existing) return prev;
      const target = existing.entries.find((e) => e.id === id);
      if (!target) return prev;

      const isUdhariLinked = Boolean(target.udhariPaymentId);
      const effectiveParty = isUdhariLinked ? target.party : patch.party;

      const nextParties =
        target.type === "income" && effectiveParty
          ? prependUniqueLabel(prev.knownIncomeParties, effectiveParty)
          : prev.knownIncomeParties;
      const nextLabels =
        target.type === "expense" && effectiveParty
          ? prependUniqueLabel(prev.knownExpenseLabels, effectiveParty)
          : prev.knownExpenseLabels;

      const nextPayments = target.udhariPaymentId
        ? prev.udhariPayments.map((p) =>
            p.id === target.udhariPaymentId
              ? {
                  ...p,
                  amount: patch.amount,
                  mode: patch.mode,
                  note: extractUdhariPaymentNote(patch.note),
                }
              : p
          )
        : prev.udhariPayments;

      return {
        ...prev,
        knownIncomeParties: nextParties,
        knownExpenseLabels: nextLabels,
        udhariPayments: nextPayments,
        days: {
          ...prev.days,
          [targetDate]: {
            ...existing,
            entries: existing.entries.map((entry) =>
              entry.id === id
                ? { ...entry, ...patch, party: effectiveParty }
                : entry
            ),
          },
        },
      };
    });
  };

  const handleDeleteEntry = (id: string) => {
    const targetDate = selectedDate;
    const existing = storeRef.current.days[targetDate];
    if (!existing) return;
    const index = existing.entries.findIndex((e) => e.id === id);
    if (index === -1) return;
    const removed = existing.entries[index];
    const linkedPayment = removed.udhariPaymentId
      ? storeRef.current.udhariPayments.find((p) => p.id === removed.udhariPaymentId)
      : undefined;

    applyStoreChange((prev) => {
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
    });

    toast(linkedPayment ? "Udhari payment & cashbook entry removed" : "Entry removed", {
      description:
        removed.party || getDefaultEntryLabel(removed.type, removed.mode),
      action: {
        label: "Undo",
        onClick: () => {
          applyStoreChange((prev) => {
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
          });
        },
      },
    });
  };

  const openCustomerUdhari = (customer: string) => {
    setSelectedUdhariCustomer(customer);
    setSearch("");
    setActiveView("udhari");
  };

  const openUdhariDrawer = (
    prefillCustomer?: string,
    dateOverride?: string
  ) => {
    setUdhariDrawerCustomer(prefillCustomer?.trim() || undefined);
    setUdhariDrawerDate(dateOverride || todayISO || selectedDate);
    setUdhariDrawerSession((prev) => prev + 1);
    setUdhariDrawerOpen(true);
  };

  const handleAddUdhariOrder = (payload: UdhariOrderPayload) => {
    const orderDate = payload.date || selectedDate;
    const newOrder: UdhariOrder = {
      id: `uord-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      date: orderDate,
      customer: payload.customer.trim(),
      ...(payload.productId ? { productId: payload.productId } : {}),
      productName: payload.productName.trim(),
      quantity: payload.quantity,
      unit: payload.unit,
      ...(payload.piecesPerPacket ? { piecesPerPacket: payload.piecesPerPacket } : {}),
      unitRate: payload.unitRate,
      amount: payload.amount,
      ...(payload.note ? { note: payload.note } : {}),
      createdAt: new Date().toISOString(),
    };

    applyStoreChange((prev) => ({
      ...prev,
      knownUdhariCustomers: Array.from(
        new Set([newOrder.customer, ...prev.knownUdhariCustomers])
      ),
      udhariOrders: [...prev.udhariOrders, newOrder],
    }));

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

  const handleDeleteUdhariOrder = (id: string) => {
    const index = storeRef.current.udhariOrders.findIndex((o) => o.id === id);
    if (index === -1) return;
    const removed = storeRef.current.udhariOrders[index];

    applyStoreChange((prev) => ({
      ...prev,
      udhariOrders: prev.udhariOrders.filter((o) => o.id !== id),
    }));

    toast("Udhari order removed", {
      description: `${removed.customer} · ${removed.productName}`,
      action: {
        label: "Undo",
        onClick: () => {
          applyStoreChange((prev) => {
            if (prev.udhariOrders.some((o) => o.id === removed.id)) return prev;
            const nextOrders = [...prev.udhariOrders];
            nextOrders.splice(Math.min(index, nextOrders.length), 0, removed);
            return {
              ...prev,
              udhariOrders: nextOrders,
            };
          });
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
  }: {
    customer: string;
    date: string;
    amount: number;
    mode: PaymentMode;
    note?: string;
  }) => {
    const now = new Date().toISOString();
    const paymentId = `upay-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const ledgerEntryId = `entry-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const cleanCustomer = customer.trim();

    const newPayment: UdhariPayment = {
      id: paymentId,
      date,
      customer: cleanCustomer,
      amount,
      mode,
      ...(note ? { note } : {}),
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
      createdAt: now,
    };

    applyStoreChange((prev) => {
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
    });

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

    applyStoreChange((prev) => {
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
    });

    toast("Udhari payment removed from Khata & Cashbook", {
      description: removedPayment.customer,
      action: {
        label: "Undo",
        onClick: () => {
          applyStoreChange((prev) => {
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
          });
        },
      },
    });
  };

  const handleAddProduct = (product: Omit<ProductItem, "id">) => {
    const slug = product.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    const id = `${slug || "item"}-${Math.random().toString(36).slice(2, 6)}`;
    applyStoreChange((prev) => ({
      ...prev,
      products: [...prev.products, { ...product, id }],
    }));
    toast.success(`Added ${product.name}`);
  };

  const handleUpdateProduct = (id: string, patch: Partial<ProductItem>) => {
    applyStoreChange((prev) => ({
      ...prev,
      products: prev.products.map((p) => (p.id === id ? { ...p, ...patch } : p)),
    }));
  };

  const handleDeleteProduct = (id: string) => {
    if (storeRef.current.products.length <= 1) return;
    const removed = storeRef.current.products.find((p) => p.id === id);
    if (!removed) return;
    applyStoreChange((prev) => ({
      ...prev,
      products: prev.products.filter((p) => p.id !== id),
    }));
    toast(`Removed ${removed.name}`, {
      action: {
        label: "Undo",
        onClick: () => {
          applyStoreChange((prev) =>
            prev.products.some((p) => p.id === removed.id)
              ? prev
              : { ...prev, products: [...prev.products, removed] }
          );
        },
      },
    });
  };

  const updateCurrentDayFields = (
    updater: (
      day: ReturnType<typeof createBlankDayRecord>
    ) => ReturnType<typeof createBlankDayRecord>
  ) => {
    const targetDate = selectedDate;
    applyStoreChange((prev) => {
      const existing = prev.days[targetDate] ?? createBlankDayRecord(targetDate);
      return {
        ...prev,
        days: {
          ...prev.days,
          [targetDate]: updater(existing),
        },
      };
    });
  };

  const handleChangeCashBoxMode = (cashBoxMode: CashBoxMode) => {
    applyStoreChange((prev) => ({ ...prev, cashBoxMode }));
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
      applyStoreChange(() => parsed);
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
    applyStoreChange(() => createSampleStore());
    setSelectedDate("2026-11-28");
    setStatementMode("monthly");
    setStatementMonth("2026-11");
    toast.success("Restored 28 Nov diary sample", {
      action: {
        label: "Undo",
        onClick: () => {
          applyStoreChange(() => prevSnapshot);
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
    applyStoreChange(() => createEmptyStore());
    setSelectedDate(todayISO || getTodayISO());
    toast("Started a fresh empty ledger", {
      action: {
        label: "Undo",
        onClick: () => {
          applyStoreChange(() => prevSnapshot);
          setSelectedDate(prevDate);
        },
      },
    });
  };

  return (
    <div className="flex min-h-screen bg-background text-foreground lg:h-screen lg:overflow-hidden print:h-auto print:overflow-visible">
      <AppSidebar
        mobileOpen={mobileSidebarOpen}
        onMobileOpenChange={setMobileSidebarOpen}
        activeView={activeView}
        onChangeView={setActiveView}
        selectedDate={selectedDate}
        todayISO={todayISO}
        onSelectDate={setSelectedDate}
        statementBadgeLabel={statementBadgeLabel}
        totalUdhariPending={udhariTotals.totalPending}
        recordedSummaries={recordedSummaries}
        onExportJSON={handleExportJSON}
        onImportJSON={handleImportJSON}
        onResetSample={handleResetSample}
        onClearAll={handleClearAll}
      />

      <div className="flex min-w-0 flex-1 flex-col lg:h-screen lg:overflow-y-auto print:h-auto print:overflow-visible">
        <TopBar
          activeView={activeView}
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
          countVariance={currentSummary.countVariance}
          onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
          onSelectDate={setSelectedDate}
          onShiftDate={(delta) => setSelectedDate((prev) => shiftDate(prev, delta))}
          onOpenReconcile={() => openReconcile(null)}
          onSelectStatementMonth={handleSelectStatementMonth}
          onShiftStatementMonth={handleShiftStatementMonth}
          onSelectCustomRange={handleSelectCustomRange}
        />

        {!hydrated ? (
          <main className="flex flex-1 flex-col gap-4 p-6">
            <Skeleton className="h-24 w-full rounded-xl" />
            <div className="grid flex-1 grid-cols-1 gap-4 lg:grid-cols-2">
              <Skeleton className="h-[460px] rounded-xl" />
              <Skeleton className="h-[460px] rounded-xl" />
            </div>
          </main>
        ) : activeView === "daily" ? (
          <main className="flex min-h-0 flex-1 flex-col">
            <CashMetricStrip
              summary={currentSummary}
              todayISO={todayISO}
              cashBoxMode={store.cashBoxMode}
              todayUdhariTotal={dayUdhariTotal}
              todayUdhariCount={dayUdhariOrders.length}
              onOpenUdhari={() => setActiveView("udhari")}
              onOpenReconcile={(target) => openReconcile(target ?? null)}
            />
            <LedgerWorkspace
              entries={currentDay.entries}
              search={search}
              onClearSearch={() => setSearch("")}
              totalIncome={currentSummary.totalIncome}
              totalExpenses={currentSummary.totalExpenses}
              incomeSuggestions={store.knownIncomeParties}
              expenseSuggestions={store.knownExpenseLabels}
              incomeQuickPick={DEFAULT_INCOME_PARTIES.slice(0, 3)}
              expenseQuickPick={DEFAULT_EXPENSE_LABELS.slice(0, 4)}
              dayUdhariOrders={dayUdhariOrders}
              pendingUdhariByCustomer={pendingUdhariByCustomer}
              incomeInputRef={incomeInputRef}
              expenseInputRef={expenseInputRef}
              onAddEntry={handleAddEntry}
              onUpdateEntry={handleUpdateEntry}
              onDeleteEntry={handleDeleteEntry}
              onOpenUdhariDrawer={(cust) => openUdhariDrawer(cust, selectedDate)}
              onDeleteUdhariOrder={handleDeleteUdhariOrder}
              onOpenCustomerUdhari={openCustomerUdhari}
            />
          </main>
        ) : activeView === "udhari" ? (
          <main className="flex min-h-0 flex-1 flex-col">
            <UdhariView
              store={store}
              selectedDate={selectedDate}
              todayISO={todayISO}
              search={search}
              selectedCustomer={selectedUdhariCustomer}
              onSelectCustomer={setSelectedUdhariCustomer}
              onOpenAddOrder={(cust) =>
                openUdhariDrawer(cust, todayISO || selectedDate)
              }
              onDeleteOrder={handleDeleteUdhariOrder}
              onRecordPayment={handleRecordUdhariPayment}
              onDeletePayment={handleDeleteUdhariPayment}
              onAddProduct={handleAddProduct}
              onUpdateProduct={handleUpdateProduct}
              onDeleteProduct={handleDeleteProduct}
              onInspectDate={(date) => {
                setSelectedDate(date);
                setActiveView("daily");
              }}
            />
          </main>
        ) : (
          <main className="flex-1">
            <MonthlyStatementView
              statement={activeStatement}
              availableMonths={availableMonths}
              todayISO={todayISO}
              onSelectMonth={handleSelectStatementMonth}
              onInspectDate={(date) => {
                setSelectedDate(date);
                setActiveView("daily");
              }}
              onOpenUdhari={() => setActiveView("udhari")}
            />
          </main>
        )}
      </div>

      <UdhariOrderSheet
        key={udhariDrawerSession}
        open={udhariDrawerOpen}
        onOpenChange={setUdhariDrawerOpen}
        defaultDate={udhariDrawerDate || todayISO || selectedDate}
        initialCustomer={udhariDrawerCustomer}
        products={store.products}
        knownUdhariCustomers={store.knownUdhariCustomers}
        knownIncomeParties={store.knownIncomeParties}
        allUdhariOrders={store.udhariOrders}
        onAddOrder={handleAddUdhariOrder}
        onOrderSaved={(customer) => {
          if (activeView === "udhari") {
            setSelectedUdhariCustomer(customer);
          }
        }}
      />

      <ReconcileSheet
        open={reconcileOpen}
        focusTarget={reconcileFocus}
        onOpenChange={setReconcileOpen}
        summary={currentSummary}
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
        onSetActualCashCount={(actualCashCount) =>
          updateCurrentDayFields((day) => ({ ...day, actualCashCount }))
        }
        onSetDayNote={(note) =>
          updateCurrentDayFields((day) => ({
            ...day,
            note: note.trim() ? note : undefined,
          }))
        }
      />
    </div>
  );
}
