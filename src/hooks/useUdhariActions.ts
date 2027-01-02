"use client";

import * as React from "react";
import { toast } from "sonner";
import type { AppView } from "@/components/AppSidebar";
import type { DispatchRowInput } from "@/lib/dispatch-matrix";
import type { UdhariOrderPayload } from "@/components/UdhariOrderSheet";
import {
  prependUniqueLabel,
  roundMoney,
  type CommitMutationFn,
} from "@/hooks/ledger-helpers";
import { createBlankDayRecord } from "@/lib/accounting";
import { buildDispatchCommitPlan } from "@/lib/dispatch-matrix";
import {
  formatINR,
  formatShortDate,
} from "@/lib/format";
import {
  collectUdhariPartyKeys,
  movePartyChannelOverride,
  normalizePartyKey,
  resolvePartyChannel,
} from "@/lib/party-channels";
import {
  arePartyRatesEqual,
  normalizeProductKey,
  renamePartyRatesKey,
  setPartyProductRate,
  setPartyRatesForItems,
} from "@/lib/party-rates";
import { createSyncOp } from "@/lib/sync-client";
import {
  canEditOrderToAmount,
  computeUdhariCustomerSummaries,
  moveUdhariBillCutoff,
  moveUdhariBillingCycle,
  normalizeCustomerKey,
  normalizeDeliveryCharge,
  planCustomerRename,
  resolveCustomerBranches,
  resolveUdhariBillingCycle,
} from "@/lib/udhari";
import type {
  CustomerChannel,
  LedgerEntry,
  LedgerStore,
  PartyRateMap,
  PaymentMode,
  UdhariBillCutoff,
  UdhariBillingCycle,
  UdhariOrder,
  UdhariPayment,
} from "@/types/ledger";
import type { SyncOperation } from "@/types/sync";

export interface UseUdhariActionsParams {
  storeRef: React.RefObject<LedgerStore>;
  commitMutation: CommitMutationFn;
  todayISO: string;
  activeView: AppView;
  openCustomerUdhari: (customer: string) => void;
  selectedDate: string;
  setSelectedDate: React.Dispatch<React.SetStateAction<string>>;
  effectiveActiveProfileId: string | null;
  editingUdhariOrder: UdhariOrder | null;
  setEditingUdhariOrder: React.Dispatch<React.SetStateAction<UdhariOrder | null>>;
  setUdhariDrawerOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setSelectedUdhariCustomer: React.Dispatch<React.SetStateAction<string | null>>;
  findEntryDate: (id: string) => string | undefined;
}

export function useUdhariActions({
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
}: UseUdhariActionsParams) {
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

  return {
    handleUpdateUdhariBillCutoff,
    handleSetUdhariBillingCycle,
    handleSaveDispatchMatrix,
    handleAddUdhariOrder,
    handleAddUdhariOrders,
    handleUpdateUdhariOrder,
    handleDeleteUdhariOrder,
    handleRecordUdhariPayment,
    handleDeleteUdhariPayment,
  };
}
