import { resolvePreOrderChannel } from "@/lib/preorders";
import type { CustomerChannel, PreOrder } from "@/types/ledger";

/**
 * Pure presentation model for the desktop (`lg:`+) Pre-Orders
 * "Delivery Schedule" rail. Everything is derived from the existing pre-order
 * records in paise-safe arithmetic — never touches ledger accounting, sync, or
 * storage.
 */

export type ScheduleRailSelection =
  | { kind: "all_active" }
  | { kind: "overdue" }
  | { kind: "date"; date: string }
  | { kind: "campaign"; campaignKey: string; label: string }
  | { kind: "delivered" }
  | { kind: "cancelled" };

export interface ScheduleRailDateRow {
  date: string;
  count: number;
  readyCount: number;
  balanceDue: number;
}

export interface ScheduleRailCampaignRow {
  campaignKey: string;
  label: string;
  count: number;
  balanceDue: number;
}

export interface PreOrdersScheduleRail {
  activeCount: number;
  /** Paise-safe sum of `totalAmount` across active orders only. */
  activeBookedTotal: number;
  activeBalanceDue: number;
  overdueCount: number;
  overdueBalanceDue: number;
  dueTodayCount: number;
  upcomingDates: ScheduleRailDateRow[];
  campaigns: ScheduleRailCampaignRow[];
  deliveredCount: number;
  cancelledCount: number;
}

function toPaise(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.round(value * 100)
    : 0;
}

function fromPaise(paise: number): number {
  return paise / 100;
}

function orderBalancePaise(
  order: Pick<PreOrder, "totalAmount" | "advanceAmount">
): number {
  return Math.max(0, toPaise(order.totalAmount) - toPaise(order.advanceAmount));
}

export function isActivePreOrder(
  order: Pick<PreOrder, "status">
): boolean {
  return order.status !== "delivered" && order.status !== "cancelled";
}

export interface ActivePreOrderChannelCounts {
  shopCount: number;
  directCount: number;
}

/**
 * Counts active (not delivered / not cancelled) orders per channel using the
 * same resolver as `computePreOrderKpis`, so the desktop Pending Delivery hero
 * never mixes delivered orders into its shop/direct split.
 */
export function countActivePreOrdersByChannel(
  orders: ReadonlyArray<PreOrder> | null | undefined,
  partyChannels?: Record<string, CustomerChannel> | null,
  udhariPartyKeys?: Iterable<string> | null
): ActivePreOrderChannelCounts {
  let shopCount = 0;
  let directCount = 0;
  for (const order of orders ?? []) {
    if (!order || !isActivePreOrder(order)) continue;
    if (
      resolvePreOrderChannel(order, partyChannels, udhariPartyKeys) ===
      "wholesale"
    ) {
      shopCount += 1;
    } else {
      directCount += 1;
    }
  }
  return { shopCount, directCount };
}

/** Case-insensitive, trim-safe campaign key (`General` when blank). */
export function preOrderCampaignKey(
  order: Pick<PreOrder, "campaign">
): string {
  const trimmed = order.campaign?.trim();
  return (trimmed && trimmed.length > 0 ? trimmed : "General").toLowerCase();
}

/** First-seen trimmed campaign label (`General` when blank). */
function preOrderCampaignLabel(
  order: Pick<PreOrder, "campaign">
): string {
  const trimmed = order.campaign?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : "General";
}

export function buildPreOrdersScheduleRail(
  orders: ReadonlyArray<PreOrder> | null | undefined,
  todayISO: string
): PreOrdersScheduleRail {
  let activeCount = 0;
  let activeBookedPaise = 0;
  let activeBalancePaise = 0;
  let overdueCount = 0;
  let overdueBalancePaise = 0;
  let dueTodayCount = 0;
  let deliveredCount = 0;
  let cancelledCount = 0;

  const dateBuckets = new Map<
    string,
    { count: number; readyCount: number; balancePaise: number }
  >();
  const campaignBuckets = new Map<
    string,
    { label: string; count: number; balancePaise: number }
  >();

  for (const order of orders ?? []) {
    if (!order) continue;

    if (order.status === "delivered") {
      deliveredCount += 1;
      continue;
    }
    if (order.status === "cancelled") {
      cancelledCount += 1;
      continue;
    }

    const balancePaise = orderBalancePaise(order);
    activeCount += 1;
    activeBookedPaise += toPaise(order.totalAmount);
    activeBalancePaise += balancePaise;

    const isOverdue =
      Boolean(todayISO) && order.deliveryDate < todayISO;
    if (isOverdue) {
      overdueCount += 1;
      overdueBalancePaise += balancePaise;
    }
    if (todayISO && order.deliveryDate === todayISO) {
      dueTodayCount += 1;
    }

    if (!todayISO || order.deliveryDate >= todayISO) {
      const dateBucket = dateBuckets.get(order.deliveryDate);
      if (dateBucket) {
        dateBucket.count += 1;
        dateBucket.balancePaise += balancePaise;
        if (order.status === "ready") dateBucket.readyCount += 1;
      } else {
        dateBuckets.set(order.deliveryDate, {
          count: 1,
          readyCount: order.status === "ready" ? 1 : 0,
          balancePaise,
        });
      }
    }

    const campaignKey = preOrderCampaignKey(order);
    const campaignBucket = campaignBuckets.get(campaignKey);
    if (campaignBucket) {
      campaignBucket.count += 1;
      campaignBucket.balancePaise += balancePaise;
    } else {
      campaignBuckets.set(campaignKey, {
        label: preOrderCampaignLabel(order),
        count: 1,
        balancePaise,
      });
    }
  }

  const upcomingDates: ScheduleRailDateRow[] = Array.from(dateBuckets.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, bucket]) => ({
      date,
      count: bucket.count,
      readyCount: bucket.readyCount,
      balanceDue: fromPaise(bucket.balancePaise),
    }));

  const campaigns: ScheduleRailCampaignRow[] = Array.from(
    campaignBuckets.entries()
  )
    .map(([campaignKey, bucket]) => ({
      campaignKey,
      label: bucket.label,
      count: bucket.count,
      balanceDue: fromPaise(bucket.balancePaise),
    }))
    .sort(
      (a, b) =>
        a.label.localeCompare(b.label) ||
        a.campaignKey.localeCompare(b.campaignKey)
    );

  return {
    activeCount,
    activeBookedTotal: fromPaise(activeBookedPaise),
    activeBalanceDue: fromPaise(activeBalancePaise),
    overdueCount,
    overdueBalanceDue: fromPaise(overdueBalancePaise),
    dueTodayCount,
    upcomingDates,
    campaigns,
    deliveredCount,
    cancelledCount,
  };
}

/**
 * Single predicate shared by the desktop queue and the Delivery Schedule rail
 * so row counts and filtered results can never drift.
 */
export function matchesScheduleSelection(
  order: PreOrder,
  selection: ScheduleRailSelection,
  todayISO: string
): boolean {
  if (!order) return false;
  switch (selection.kind) {
    case "all_active":
      return isActivePreOrder(order);
    case "overdue":
      return (
        isActivePreOrder(order) &&
        Boolean(todayISO) &&
        order.deliveryDate < todayISO
      );
    case "date":
      return (
        isActivePreOrder(order) && order.deliveryDate === selection.date
      );
    case "campaign":
      return (
        isActivePreOrder(order) &&
        preOrderCampaignKey(order) ===
          selection.campaignKey.trim().toLowerCase()
      );
    case "delivered":
      return order.status === "delivered";
    case "cancelled":
      return order.status === "cancelled";
  }
}
