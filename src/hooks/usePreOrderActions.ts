"use client";

import * as React from "react";
import { toast } from "sonner";
import type { PreOrderPayload } from "@/components/PreOrderSheet";
import {
  clampToToday,
  prependUniqueLabel,
  roundMoney,
  type CommitMutationFn,
} from "@/hooks/ledger-helpers";
import { createBlankDayRecord } from "@/lib/accounting";
import {
  formatINR,
  formatShortDate,
  getTodayISO,
} from "@/lib/format";
import {
  collectUdhariPartyKeys,
  normalizePartyKey,
  resolvePartyChannel,
} from "@/lib/party-channels";
import {
  arePartyRatesEqual,
  normalizeSaleLineItems,
  setPartyRatesForItems,
} from "@/lib/party-rates";
import { normalizePreOrder, planPreOrderDelivery } from "@/lib/preorders";
import { createSyncOp } from "@/lib/sync-client";
import type {
  CustomerChannel,
  LedgerEntry,
  LedgerStore,
  PartyRateMap,
  PaymentMode,
  PreOrder,
  PreOrderSettlementMode,
  PreOrderStatus,
  UdhariOrder,
} from "@/types/ledger";
import type { SyncOperation } from "@/types/sync";

export interface UsePreOrderActionsParams {
  storeRef: React.RefObject<LedgerStore>;
  commitMutation: CommitMutationFn;
  todayISO: string;
  selectedDate: string;
  setSelectedDate: React.Dispatch<React.SetStateAction<string>>;
  effectiveActiveProfileId: string | null;
  editingPreOrder: PreOrder | null;
  setEditingPreOrder: React.Dispatch<React.SetStateAction<PreOrder | null>>;
  setPreOrderDrawerOpen: React.Dispatch<React.SetStateAction<boolean>>;
  findEntryDate: (id: string) => string | undefined;
}

export function usePreOrderActions({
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
}: UsePreOrderActionsParams) {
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

  return {
    handleAddPreOrder,
    handleUpdatePreOrder,
    handleDeletePreOrder,
    handleCancelPreOrder,
    handleSetPreOrderStatus,
    handleDeliverPreOrder,
  };
}
