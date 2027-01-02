"use client";

import * as React from "react";
import { toast } from "sonner";
import type { AppView } from "@/components/AppSidebar";
import {
  clampToToday,
  extractUdhariPaymentNote,
  prependUniqueLabel,
  type CommitMutationFn,
} from "@/hooks/ledger-helpers";
import { createBlankDayRecord } from "@/lib/accounting";
import {
  normalizePouchHandedOver,
  sanitizeEntrySettlementFields,
} from "@/lib/cash-profiles";
import {
  formatINR,
  formatShortDate,
  getDefaultEntryLabel,
} from "@/lib/format";
import {
  collectUdhariPartyKeys,
  normalizePartyKey,
  resolvePartyChannel,
} from "@/lib/party-channels";
import {
  arePartyRatesEqual,
  sanitizeSaleLineItemsForEntry,
  setPartyRatesForItems,
} from "@/lib/party-rates";
import { normalizeAccrualMonth } from "@/lib/storage";
import {
  appendSplitExpenseEntries,
  removeSplitExpenseEntries,
  type SplitExpenseEntryPayload,
} from "@/lib/split-expense";
import { createSyncOp } from "@/lib/sync-client";
import type {
  CashBoxMode,
  ChangeReimburseMode,
  CustomerChannel,
  EntryType,
  LedgerEntry,
  LedgerStore,
  MonthlyStatement,
  PartyRateMap,
  PaymentMode,
  SaleLineItem,
} from "@/types/ledger";
import type { SyncOperation } from "@/types/sync";

export interface UseCashbookActionsParams {
  storeRef: React.RefObject<LedgerStore>;
  commitMutation: CommitMutationFn;
  hydrated: boolean;
  activeView: AppView;
  activeStatement: MonthlyStatement;
  todayISO: string;
  selectedDate: string;
  setSelectedDate: React.Dispatch<React.SetStateAction<string>>;
  effectiveActiveProfileId: string | null;
  onlineEntryTargetDate: string | null;
  setOnlineEntryTargetDate: React.Dispatch<React.SetStateAction<string | null>>;
  setOnlineEntryOpen: React.Dispatch<React.SetStateAction<boolean>>;
  openOnlineEntryRef: React.RefObject<((targetDate?: string) => void) | null>;
}

export function useCashbookActions({
  storeRef,
  commitMutation,
  todayISO,
  selectedDate,
  effectiveActiveProfileId,
  hydrated,
  activeView,
  activeStatement,
  onlineEntryTargetDate,
  setOnlineEntryTargetDate,
  setOnlineEntryOpen,
  openOnlineEntryRef,
}: UseCashbookActionsParams) {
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

  /**
   * Split-payment single-vendor expense: expands the validated legs into
   * ordinary expense `LedgerEntry` rows written in ONE local mutation and ONE
   * sync batch (no schema/sync-merge fields). The toast's Undo atomically
   * removes only this batch's ids.
   */
  const addSplitExpense = (payloads: SplitExpenseEntryPayload[]): boolean => {
    if (!hydrated || payloads.length < 2) return false;
    const label = payloads[0]?.party?.trim();
    if (!label) return false;
    const allPayloadsValid = payloads.every((payload) => {
      const paise =
        typeof payload.amount === "number" && Number.isFinite(payload.amount)
          ? Math.round(payload.amount * 100)
          : Number.NaN;
      return (
        payload.type === "expense" &&
        payload.party?.trim() === label &&
        (payload.mode === "cash" || payload.mode === "upi") &&
        Number.isFinite(paise) &&
        paise > 0
      );
    });
    if (!allPayloadsValid) return false;

    const entryDate = clampToToday(selectedDate, todayISO);
    const now = new Date().toISOString();
    const newEntries: LedgerEntry[] = payloads.map((payload, index) => {
      const entryHandledBy =
        payload.handledBy === null
          ? undefined
          : payload.handledBy?.trim() || effectiveActiveProfileId || undefined;
      const legMode: PaymentMode = payload.mode === "upi" ? "upi" : "cash";
      const settlementFields = sanitizeEntrySettlementFields({
        type: "expense",
        mode: legMode,
        handledBy: entryHandledBy,
        personalUpi: payload.personalUpi,
      });
      const normalizedAccrualMonth = normalizeAccrualMonth(
        payload.accrualMonth,
        "expense",
        entryDate
      );
      return {
        id: `entry-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 7)}`,
        type: "expense",
        party: label,
        ...(payload.note ? { note: payload.note } : {}),
        amount: payload.amount,
        mode: payload.mode,
        ...(entryHandledBy ? { handledBy: entryHandledBy } : {}),
        ...settlementFields,
        ...(normalizedAccrualMonth
          ? { accrualMonth: normalizedAccrualMonth }
          : {}),
        createdAt: now,
      };
    });

    const current = storeRef.current;
    const nextLabels = label
      ? prependUniqueLabel(current.knownExpenseLabels, label)
      : current.knownExpenseLabels;
    const ops: SyncOperation[] = newEntries.map((entry) =>
      createSyncOp("upsert_entry", { date: entryDate, entry })
    );
    if (nextLabels !== current.knownExpenseLabels) {
      ops.push(createSyncOp("update_settings", { knownExpenseLabels: nextLabels }));
    }

    commitMutation((prev) => {
      const appended = appendSplitExpenseEntries(prev, entryDate, newEntries);
      return label
        ? {
            ...appended,
            knownExpenseLabels: prependUniqueLabel(
              prev.knownExpenseLabels,
              label
            ),
          }
        : appended;
    }, ops);

    const entryIds = newEntries.map((entry) => entry.id);
    const totalPaise = newEntries.reduce(
      (sum, entry) => sum + Math.round(entry.amount * 100),
      0
    );
    toast.success("Split expense added", {
      description: `${label || "Expense"} · ${formatINR(totalPaise / 100)} · ${newEntries.length} legs`,
      action: {
        label: "Undo",
        onClick: () => {
          commitMutation(
            (prev) => removeSplitExpenseEntries(prev, entryDate, entryIds),
            entryIds.map((id) =>
              createSyncOp("delete_entry", { id, date: entryDate })
            )
          );
        },
      },
    });
    return true;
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
    [storeRef]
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
      setOnlineEntryOpen,
      setOnlineEntryTargetDate,
      todayISO,
    ]
  );

  const handleSelectOnlineDay = React.useCallback(
    (date: string) => {
      setOnlineEntryTargetDate(date);
    },
    [setOnlineEntryTargetDate]
  );

  React.useEffect(() => {
    openOnlineEntryRef.current = openOnlineEntry;
  }, [openOnlineEntry, openOnlineEntryRef]);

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

  return {
    handleAddEntry,
    addSplitExpense,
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
  };
}
