import {
  extractOrderBranch,
  getCustomerLastDayOrders,
  resolveCustomerBranches,
} from "@/lib/udhari";
import type {
  DayRecord,
  ProductItem,
  ProductUnit,
  SaleLineItem,
  UdhariOrder,
} from "@/types/ledger";

/**
 * Pure UI helpers for the phone Slice-Flow cashbook (summary monograms,
 * product steppers, round-off totals). Nothing here touches accounting or
 * persistence — amounts are derived exactly like the desktop composer.
 */

export function parseNumericInput(raw: string): number | null {
  const trimmed = raw.replace(/,/g, "").trim();
  if (!trimmed) return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

export function roundDraftQuantity(
  quantity: number,
  unit: ProductUnit
): number {
  if (unit === "kg") {
    const rounded = Math.round(quantity * 1000) / 1000;
    return Math.abs(rounded) < 1e-9 ? 0 : rounded;
  }
  return Math.round(quantity);
}

/** Paise-safe line amount matching `normalizeSaleLineItems`. */
export function computeDraftLineAmount(
  quantity: number,
  unitRate: number
): number {
  const qtyMilli = Math.round(quantity * 1000);
  const ratePaise = Math.round(unitRate * 100);
  if (
    !Number.isFinite(qtyMilli) ||
    !Number.isFinite(ratePaise) ||
    qtyMilli <= 0 ||
    ratePaise < 0
  ) {
    return 0;
  }
  return Math.round((qtyMilli * ratePaise) / 1000) / 100;
}

export function findProductForItem(
  item: SaleLineItem,
  products: ProductItem[]
): ProductItem | undefined {
  const id = item.productId?.trim().toLowerCase();
  if (id) {
    const byId = products.find((p) => p.id.trim().toLowerCase() === id);
    if (byId) return byId;
  }
  const name = item.productName.trim().toLowerCase();
  if (!name) return undefined;
  return products.find((p) => p.name.trim().toLowerCase() === name);
}

export function findLastSaleItemsForParty(
  party: string,
  allDays?: Record<string, DayRecord>,
  allUdhariOrders?: UdhariOrder[]
): SaleLineItem[] {
  const key = party.trim().toLowerCase();
  if (!key) return [];
  let bestTs = "";
  let bestItems: SaleLineItem[] = [];
  for (const day of Object.values(allDays ?? {})) {
    for (const entry of day.entries) {
      if (entry.type !== "income" || !entry.items?.length) continue;
      if (entry.party.trim().toLowerCase() !== key) continue;
      const timePart = entry.createdAt?.slice(11) ?? "00:00:00.000Z";
      const ts = `${day.date}T${timePart}`;
      if (ts >= bestTs) {
        bestTs = ts;
        bestItems = entry.items;
      }
    }
  }
  for (const order of allUdhariOrders ?? []) {
    if (order.customer.trim().toLowerCase() !== key) continue;
    const timePart = order.createdAt?.slice(11) ?? "00:00:00.000Z";
    const ts = `${order.date}T${timePart}`;
    if (ts >= bestTs) {
      bestTs = ts;
      bestItems = [
        {
          productId: order.productId,
          productName: order.productName,
          quantity: order.quantity,
          unit: order.unit,
          ...(order.piecesPerPacket
            ? { piecesPerPacket: order.piecesPerPacket }
            : {}),
          unitRate: order.unitRate,
          amount: computeDraftLineAmount(order.quantity, order.unitRate),
        },
      ];
    }
  }
  return bestItems;
}

/**
 * Branch-aware "Repeat last" for Udhari: the last day's orders for `party`
 * matching `branch` first, falling back to that day's orders for the whole
 * party when the branch has no history yet. Returns `[]` when the customer
 * has no recorded Udhari day.
 */
export function findLastUdhariDaySaleItems(
  party: string,
  branch: string | null | undefined,
  allUdhariOrders?: UdhariOrder[]
): SaleLineItem[] {
  if (!party.trim() || !allUdhariOrders || allUdhariOrders.length === 0) {
    return [];
  }
  const lastDay = getCustomerLastDayOrders(allUdhariOrders, party);
  if (lastDay.length === 0) return [];
  let chosen = lastDay;
  if (branch) {
    const branches = resolveCustomerBranches(party);
    const matching = lastDay.filter(
      (order) => extractOrderBranch(order.note, branches).branch === branch
    );
    if (matching.length > 0) chosen = matching;
  }
  return chosen.map((order) => ({
    productId: order.productId,
    productName: order.productName,
    quantity: order.quantity,
    unit: order.unit,
    ...(order.piecesPerPacket
      ? { piecesPerPacket: order.piecesPerPacket }
      : {}),
    unitRate: order.unitRate,
    amount: computeDraftLineAmount(order.quantity, order.unitRate),
  }));
}

/**
 * Two-letter (or two-code-point) avatar monogram for a party label.
 *
 * Multi-word names use the first letter of the first two words (`Anand Sweets`
 * -> `AS`, `आनंद स्वीट्स` -> `आस`). Single words use their first two letters
 * (`Counter` -> `CO`). Empty/whitespace names fall back to `?` so the avatar
 * never collapses to an empty circle.
 */
export function partyMonogram(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const firstCodePoint = (word: string) => Array.from(word)[0] ?? "";
  if (words.length >= 2) {
    const mono = `${firstCodePoint(words[0])}${firstCodePoint(words[1])}`;
    return mono ? mono.toLocaleUpperCase() : "?";
  }
  const mono = Array.from(words[0]).slice(0, 2).join("");
  return mono ? mono.toLocaleUpperCase() : "?";
}

const MAX_DRAFT_QUANTITY = 9999;

/**
 * Step a product quantity by `delta`, rounding for the unit and clamping at a
 * non-negative floor (`0`). `kg` keeps up to 3 decimals (0.1 + 0.2 -> 0.3);
 * packet/piece counts stay whole integers.
 */
export function stepDraftQuantity(
  current: number,
  delta: number,
  unit: ProductUnit
): number {
  const safeCurrent =
    Number.isFinite(current) && current > 0 ? current : 0;
  if (!Number.isFinite(delta)) {
    return roundDraftQuantity(safeCurrent, unit);
  }
  if (unit === "kg") {
    const next = Math.min(
      MAX_DRAFT_QUANTITY,
      Math.max(0, safeCurrent + delta)
    );
    return Math.round(next * 1000) / 1000;
  }
  const next = Math.min(
    MAX_DRAFT_QUANTITY,
    Math.max(0, Math.round(safeCurrent + delta))
  );
  return next;
}

export function formatDraftQuantity(qty: number, unit: ProductUnit): string {
  if (!Number.isFinite(qty) || qty <= 0) return "0";
  if (unit === "kg") {
    const rounded = Math.round(qty * 1000) / 1000;
    return String(rounded);
  }
  return String(Math.round(qty));
}

function roundToPaise(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Resolve the final entry total from the auto-summed items total and an
 * optional manual round-off override. Blank, invalid, non-positive, or
 * equal-to-auto overrides fall back to the auto sum.
 */
export function resolveEntryTotal(
  itemsTotal: number,
  overrideRaw: string | null
): { total: number; isOverride: boolean } {
  const auto =
    Number.isFinite(itemsTotal) && itemsTotal > 0
      ? roundToPaise(itemsTotal)
      : 0;
  if (overrideRaw === null || overrideRaw === undefined) {
    return { total: auto, isOverride: false };
  }
  const parsed = parseNumericInput(overrideRaw);
  if (parsed === null || parsed <= 0) {
    return { total: auto, isOverride: false };
  }
  const override = roundToPaise(parsed);
  if (override < 0.01 || Math.abs(override - auto) < 0.005) {
    return { total: auto, isOverride: false };
  }
  return { total: override, isOverride: true };
}

export function filterPartySuggestions(
  query: string,
  suggestions: string[],
  limit = 6
): string[] {
  const q = query.trim().toLowerCase();
  if (!q) return suggestions.slice(0, limit);
  return suggestions
    .filter((s) => s.toLowerCase().includes(q))
    .slice(0, limit);
}
