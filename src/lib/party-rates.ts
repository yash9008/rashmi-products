import { normalizePartyKey } from "@/lib/party-channels";
import {
  type CustomerChannel,
  type DayRecord,
  type EntryType,
  type PartyRateMap,
  type ProductItem,
  type ProductUnit,
  type SaleLineItem,
  type UdhariOrder,
} from "@/types/ledger";

/**
 * Pure helpers for Cashbook product line items and per-shop rate memory.
 *
 * Nothing here mutates the store or touches cash/accounting math.
 */

function isValidUnit(value: unknown): value is ProductUnit {
  return value === "pkt" || value === "pc" || value === "kg";
}

function roundToPaise(value: number): number {
  return Math.round(value * 100) / 100;
}

function normalizeProductRateKey(value: string): string {
  return value.trim().toLowerCase();
}

/** Prefer trimmed lowercase `productId`, fallback trimmed lowercase `productName`. */
export function normalizeProductKey(
  productId?: string,
  productName?: string
): string {
  const id = typeof productId === "string" ? productId.trim().toLowerCase() : "";
  if (id) return id;
  return typeof productName === "string" ? productName.trim().toLowerCase() : "";
}

function productKeyCandidates(product: ProductItem): string[] {
  const candidates = [
    normalizeProductKey(product.id, product.name),
    normalizeProductKey(undefined, product.name),
    normalizeProductKey(product.id, undefined),
  ];
  return Array.from(new Set(candidates.filter((key) => key.length > 0)));
}

function roundQuantity(quantity: number, unit: ProductUnit): number {
  if (unit === "kg") {
    const rounded = Math.round(quantity * 1000) / 1000;
    return Math.abs(rounded) < 1e-9 ? 0 : rounded;
  }
  return Math.round(quantity);
}

function computeLineAmount(
  quantity: number,
  unitRatePaise: number
): number {
  // `quantity` is rounded to at most 3 decimals (kg) or is an integer count.
  const qtyMilli = Math.round(quantity * 1000);
  const amountPaise = Math.round((qtyMilli * unitRatePaise) / 1000);
  return amountPaise / 100;
}

/**
 * Validate and normalize raw `items` payload.
 *
 * - `undefined`/`null`/non-array -> `undefined`
 * - explicit `[]` -> `[]` (important as a sync-clearing signal)
 * - invalid entries (`quantity <= 0`, `unitRate < 0`, non-finite, empty
 *   productName, invalid unit) are dropped.
 */
export function normalizeSaleLineItems(
  raw: unknown
): SaleLineItem[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw)) return undefined;
  if (raw.length === 0) return [];

  const result: SaleLineItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const candidate = entry as Partial<SaleLineItem>;

    const productName =
      typeof candidate.productName === "string"
        ? candidate.productName.trim()
        : "";
    if (!productName) continue;

    if (!isValidUnit(candidate.unit)) continue;
    const unit = candidate.unit;

    if (
      typeof candidate.quantity !== "number" ||
      !Number.isFinite(candidate.quantity) ||
      candidate.quantity <= 0
    ) {
      continue;
    }
    if (
      typeof candidate.unitRate !== "number" ||
      !Number.isFinite(candidate.unitRate) ||
      candidate.unitRate < 0
    ) {
      continue;
    }

    const quantity = roundQuantity(candidate.quantity, unit);
    if (!(quantity > 0)) continue;

    const unitRate = roundToPaise(candidate.unitRate);
    if (!Number.isFinite(unitRate) || unitRate < 0) continue;
    const amount = computeLineAmount(quantity, Math.round(unitRate * 100));

    const productId =
      typeof candidate.productId === "string"
        ? candidate.productId.trim()
        : "";
    const roundedPieces =
      unit === "pkt" &&
      typeof candidate.piecesPerPacket === "number" &&
      Number.isFinite(candidate.piecesPerPacket) &&
      candidate.piecesPerPacket > 0
        ? Math.round(candidate.piecesPerPacket)
        : undefined;

    result.push({
      ...(productId ? { productId } : {}),
      productName,
      quantity,
      unit,
      ...(roundedPieces !== undefined && roundedPieces > 0
        ? { piecesPerPacket: roundedPieces }
        : {}),
      unitRate,
      amount,
    });
  }
  return result;
}

/**
 * Line items are only meaningful on Cashbook income entries without a linked
 * Udhari payment. Empty arrays are omitted when persisted in `LedgerStore`.
 */
export function sanitizeSaleLineItemsForEntry(
  items: unknown,
  entryType: EntryType,
  udhariPaymentId?: string
): SaleLineItem[] | undefined {
  if (entryType !== "income") return undefined;
  if (typeof udhariPaymentId === "string" && udhariPaymentId.trim().length > 0) {
    return undefined;
  }
  const normalized = normalizeSaleLineItems(items);
  if (!normalized || normalized.length === 0) return undefined;
  return normalized;
}

/** Sanitize nested `partyKey -> productKey -> unit -> positive finite rate`. */
export function normalizePartyRates(raw: unknown): PartyRateMap {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result: PartyRateMap = {};
  for (const [rawPartyKey, rawProducts] of Object.entries(
    raw as Record<string, unknown>
  )) {
    const partyKey =
      typeof rawPartyKey === "string" ? normalizePartyKey(rawPartyKey) : "";
    if (!partyKey) continue;
    if (
      !rawProducts ||
      typeof rawProducts !== "object" ||
      Array.isArray(rawProducts)
    ) {
      continue;
    }

    const products: Record<string, Partial<Record<ProductUnit, number>>> = {};
    for (const [rawProductKey, rawUnits] of Object.entries(
      rawProducts as Record<string, unknown>
    )) {
      const productKey = normalizeProductRateKey(rawProductKey);
      if (!productKey) continue;
      if (!rawUnits || typeof rawUnits !== "object" || Array.isArray(rawUnits)) {
        continue;
      }

      const units: Partial<Record<ProductUnit, number>> = {};
      for (const [rawUnit, rawRate] of Object.entries(
        rawUnits as Record<string, unknown>
      )) {
        if (!isValidUnit(rawUnit)) continue;
        if (typeof rawRate !== "number" || !Number.isFinite(rawRate)) continue;
        const rate = roundToPaise(rawRate);
        if (!Number.isFinite(rate) || rate <= 0) continue;
        units[rawUnit] = rate;
      }
      if (Object.keys(units).length > 0) {
        products[productKey] = units;
      }
    }
    if (Object.keys(products).length > 0) {
      result[partyKey] = products;
    }
  }
  return result;
}

/** Strict shape check for incoming sync payloads. An empty object is valid. */
export function isValidPartyRates(raw: unknown): boolean {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  for (const [rawPartyKey, rawProducts] of Object.entries(
    raw as Record<string, unknown>
  )) {
    if (typeof rawPartyKey !== "string" || rawPartyKey.trim().length === 0) {
      return false;
    }
    if (
      !rawProducts ||
      typeof rawProducts !== "object" ||
      Array.isArray(rawProducts)
    ) {
      return false;
    }
    for (const [rawProductKey, rawUnits] of Object.entries(
      rawProducts as Record<string, unknown>
    )) {
      if (
        typeof rawProductKey !== "string" ||
        rawProductKey.trim().length === 0
      ) {
        return false;
      }
      if (!rawUnits || typeof rawUnits !== "object" || Array.isArray(rawUnits)) {
        return false;
      }
      for (const [rawUnit, rawRate] of Object.entries(
        rawUnits as Record<string, unknown>
      )) {
        if (!isValidUnit(rawUnit)) return false;
        if (
          typeof rawRate !== "number" ||
          !Number.isFinite(rawRate) ||
          rawRate <= 0
        ) {
          return false;
        }
      }
    }
  }
  return true;
}

export type PartyRateSource = "saved" | "history" | "default" | "none";

export interface ResolvePartyProductRateArgs {
  party: string;
  product: ProductItem;
  unit: ProductUnit;
  /** Party's resolved channel; omitted defaults to `"wholesale"` (Shop). */
  channel?: CustomerChannel;
  partyRates?: PartyRateMap | null;
  days?: Record<string, DayRecord> | null;
  udhariOrders?: ReadonlyArray<UdhariOrder> | null;
}

export interface ResolvedPartyProductRate {
  rate: number | undefined;
  source: PartyRateSource;
}

function isPositiveRate(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/** Wholesale (`Shop`) catalog default for a unit. */
function getShopDefaultRate(
  product: ProductItem,
  unit: ProductUnit
): number | undefined {
  const value =
    unit === "pkt"
      ? product.defaultPacketRate
      : unit === "pc"
        ? product.defaultPieceRate
        : product.defaultKgRate;
  return isPositiveRate(value) ? value : undefined;
}

/** Direct (Counter / retail) catalog default for a unit, if configured. */
function getDirectDefaultRate(
  product: ProductItem,
  unit: ProductUnit
): number | undefined {
  const value =
    unit === "pkt"
      ? product.directPacketRate
      : unit === "pc"
        ? product.directPieceRate
        : product.directKgRate;
  return isPositiveRate(value) ? value : undefined;
}

function isNewerHistory(
  candidate: { date: string; createdAt: string },
  current: { date: string; createdAt: string } | null
): boolean {
  if (!current) return true;
  if (candidate.date !== current.date) return candidate.date > current.date;
  return candidate.createdAt > current.createdAt;
}

/**
 * Resolve the rate for `(party, product, unit)`.
 *
 * Precedence:
 * 1. saved `partyRates` (always wins — VIP / per-shop overrides)
 * 2. `Counter` on the `direct` channel with a configured `direct*Rate`:
 *    return that direct default before reading stale Counter history, so the
 *    generic counter buyer never slips back to an old wholesale price
 * 3. most recent historical rate from Cashbook line items / Udhari orders
 *    (tie-break by `(date, createdAt)` descending)
 * 4. product catalog default — `direct*Rate` then `default*Rate` for `direct`
 *    buyers; `default*Rate` for `wholesale` (or omitted channel)
 * 5. `undefined` (`source: "none"`)
 */
export function resolvePartyProductRate(
  args: ResolvePartyProductRateArgs
): ResolvedPartyProductRate {
  const {
    party,
    product,
    unit,
    channel = "wholesale",
    partyRates,
    days,
    udhariOrders,
  } = args;
  if (!isValidUnit(unit)) {
    return { rate: undefined, source: "none" };
  }

  const partyKey = normalizePartyKey(party);
  const candidates = productKeyCandidates(product);
  const candidateSet = new Set(candidates);

  // 1. Saved per-shop rate card
  if (partyKey && partyRates) {
    const normalized = normalizePartyRates(partyRates);
    const savedProducts = normalized[partyKey];
    if (savedProducts) {
      for (const candidateKey of candidates) {
        const saved = savedProducts[candidateKey]?.[unit];
        if (typeof saved === "number" && Number.isFinite(saved) && saved > 0) {
          return { rate: roundToPaise(saved), source: "saved" };
        }
      }
    }
  }

  // 2. Generic Counter buyer on the Direct channel: a configured Direct
  //    default beats stale Counter history from the wholesale era.
  if (partyKey === "counter" && channel === "direct") {
    const directRate = getDirectDefaultRate(product, unit);
    if (directRate !== undefined) {
      return { rate: roundToPaise(directRate), source: "default" };
    }
  }

  // 3. Most recent historical rate across Cashbook line items + Udhari orders
  if (partyKey) {
    let best: { date: string; createdAt: string; rate: number } | null = null;

    if (days) {
      for (const [dateKey, day] of Object.entries(days)) {
        if (!day || !Array.isArray(day.entries)) continue;
        const date = day.date || dateKey;
        for (const entry of day.entries) {
          if (!entry || entry.type !== "income" || entry.udhariPaymentId) {
            continue;
          }
          if (normalizePartyKey(entry.party) !== partyKey) continue;
          if (!Array.isArray(entry.items)) continue;
          const createdAt = entry.createdAt ?? "";
          for (const item of entry.items) {
            if (!item || item.unit !== unit) continue;
            if (
              typeof item.unitRate !== "number" ||
              !Number.isFinite(item.unitRate) ||
              item.unitRate <= 0
            ) {
              continue;
            }
            const itemKey = normalizeProductKey(
              item.productId,
              item.productName
            );
            if (!candidateSet.has(itemKey)) continue;
            const position = { date, createdAt };
            if (isNewerHistory(position, best)) {
              best = { ...position, rate: roundToPaise(item.unitRate) };
            }
          }
        }
      }
    }

    if (udhariOrders) {
      for (const order of udhariOrders) {
        if (!order) continue;
        if (normalizePartyKey(order.customer) !== partyKey) continue;
        if (order.unit !== unit) continue;
        if (
          typeof order.unitRate !== "number" ||
          !Number.isFinite(order.unitRate) ||
          order.unitRate <= 0
        ) {
          continue;
        }
        const orderKey = normalizeProductKey(
          order.productId,
          order.productName
        );
        if (!candidateSet.has(orderKey)) continue;
        const position = {
          date: order.date ?? "",
          createdAt: order.createdAt ?? "",
        };
        if (isNewerHistory(position, best)) {
          best = { ...position, rate: roundToPaise(order.unitRate) };
        }
      }
    }

    if (best) {
      return { rate: best.rate, source: "history" };
    }
  }

  // 4. Catalog default: Direct buyers prefer their tier, then fall back to
  //    the Shop default; Shop buyers use the Shop default only.
  if (channel === "direct") {
    const directRate = getDirectDefaultRate(product, unit);
    if (directRate !== undefined) {
      return { rate: roundToPaise(directRate), source: "default" };
    }
  }
  const defaultRate = getShopDefaultRate(product, unit);
  if (defaultRate !== undefined) {
    return { rate: roundToPaise(defaultRate), source: "default" };
  }

  // 5. No rate known
  return { rate: undefined, source: "none" };
}

function applyRateToMap(
  current: PartyRateMap,
  party: string,
  productKey: string,
  unit: ProductUnit,
  rate: number | undefined
): PartyRateMap {
  const partyKey = normalizePartyKey(party);
  const pKey = normalizeProductRateKey(productKey);
  if (!partyKey || !pKey || !isValidUnit(unit)) return current;

  const existingParty = current[partyKey];
  const shouldDelete =
    rate === undefined ||
    typeof rate !== "number" ||
    !Number.isFinite(rate) ||
    roundToPaise(rate) <= 0;

  const next: PartyRateMap = { ...current };

  if (shouldDelete) {
    if (!existingParty || !existingParty[pKey]) return current;
    const existingProduct = existingParty[pKey];
    const restUnits = { ...existingProduct };
    delete restUnits[unit];
    const nextProducts = { ...existingParty };
    if (Object.keys(restUnits).length > 0) {
      nextProducts[pKey] = restUnits;
    } else {
      delete nextProducts[pKey];
    }
    if (Object.keys(nextProducts).length > 0) {
      next[partyKey] = nextProducts;
    } else {
      delete next[partyKey];
    }
    return next;
  }

  const rounded = roundToPaise(rate);
  const nextParty = { ...(existingParty ?? {}) };
  const nextProduct = { ...(nextParty[pKey] ?? {}) };
  nextProduct[unit] = rounded;
  nextParty[pKey] = nextProduct;
  next[partyKey] = nextParty;
  return next;
}

/**
 * Immutably set (or delete when `rate === undefined || rate <= 0`) a rate for
 * `(party, productKey, unit)`, pruning empty inner objects.
 */
export function setPartyProductRate(
  partyRates: PartyRateMap | undefined,
  party: string,
  productKey: string,
  unit: ProductUnit,
  rate: number | undefined
): PartyRateMap {
  const current = normalizePartyRates(partyRates);
  return applyRateToMap(current, party, productKey, unit, rate);
}

/** Update saved rates for every item with a positive `unitRate`. */
export function setPartyRatesForItems(
  partyRates: PartyRateMap | undefined,
  party: string,
  items: SaleLineItem[]
): PartyRateMap {
  let next = normalizePartyRates(partyRates);
  const partyKey = normalizePartyKey(party);
  if (!partyKey || !Array.isArray(items)) return next;
  for (const item of items) {
    if (!item) continue;
    if (
      typeof item.unitRate !== "number" ||
      !Number.isFinite(item.unitRate) ||
      item.unitRate <= 0
    ) {
      continue;
    }
    const productKey = normalizeProductKey(item.productId, item.productName);
    if (!productKey) continue;
    next = applyRateToMap(next, party, productKey, item.unit, item.unitRate);
  }
  return next;
}

/**
 * Carry saved rates from `oldParty` to `newParty` on rename. Existing rates
 * on the target key win on per-product/unit conflict.
 */
export function renamePartyRatesKey(
  partyRates: PartyRateMap | undefined,
  oldParty: string,
  newParty: string
): PartyRateMap {
  const current = normalizePartyRates(partyRates);
  const oldKey = normalizePartyKey(oldParty);
  const newKey = normalizePartyKey(newParty);
  if (!oldKey || !newKey || oldKey === newKey) return current;

  const oldRates = current[oldKey];
  if (!oldRates) return current;

  const next: PartyRateMap = { ...current };
  delete next[oldKey];

  const targetRates = next[newKey] ?? {};
  const merged: Record<string, Partial<Record<ProductUnit, number>>> = {
    ...targetRates,
  };
  for (const [productKey, units] of Object.entries(oldRates)) {
    const targetUnits = merged[productKey] ?? {};
    merged[productKey] = { ...units, ...targetUnits };
  }
  next[newKey] = merged;
  return normalizePartyRates(next);
}

/** Canonical deep equality for two normalized party-rate maps. */
export function arePartyRatesEqual(
  a: PartyRateMap | undefined,
  b: PartyRateMap | undefined
): boolean {
  const canonical = (raw: PartyRateMap | undefined): string => {
    const map = normalizePartyRates(raw);
    const out: Record<string, Record<string, Record<string, number>>> = {};
    for (const partyKey of Object.keys(map).sort()) {
      const products = map[partyKey];
      const pOut: Record<string, Record<string, number>> = {};
      for (const productKey of Object.keys(products).sort()) {
        const units = products[productKey];
        const uOut: Record<string, number> = {};
        for (const unit of Object.keys(units).sort()) {
          const rate = units[unit as ProductUnit];
          if (typeof rate === "number" && Number.isFinite(rate)) {
            uOut[unit] = rate;
          }
        }
        if (Object.keys(uOut).length > 0) pOut[productKey] = uOut;
      }
      if (Object.keys(pOut).length > 0) out[partyKey] = pOut;
    }
    return JSON.stringify(out);
  };
  return canonical(a) === canonical(b);
}

/** Paise-safe sum of line item amounts. */
export function sumSaleLineItems(items: SaleLineItem[] | undefined): number {
  if (!Array.isArray(items)) return 0;
  let totalPaise = 0;
  for (const item of items) {
    if (!item) continue;
    const amount =
      typeof item.amount === "number" && Number.isFinite(item.amount)
        ? item.amount
        : typeof item.quantity === "number" &&
            typeof item.unitRate === "number" &&
            Number.isFinite(item.quantity) &&
            Number.isFinite(item.unitRate)
          ? item.quantity * item.unitRate
          : 0;
    totalPaise += Math.round(amount * 100);
  }
  return totalPaise / 100;
}

function formatQuantityNumber(value: number): string {
  if (!Number.isFinite(value)) return "0";
  return String(Math.round(value * 1000) / 1000);
}

function formatItemQuantity(item: SaleLineItem): string {
  const qty = formatQuantityNumber(item.quantity);
  if (item.unit === "pkt") return `${qty} pkt`;
  if (item.unit === "pc") return `${qty} ${item.quantity === 1 ? "pc" : "pcs"}`;
  return `${qty} kg`;
}

/** Compact readable summary, e.g. `"10 pkt Puranpoli · 5 pkt Telpoli"`. */
export function formatSaleLineItemSummary(
  items: SaleLineItem[] | undefined
): string {
  if (!Array.isArray(items) || items.length === 0) return "";
  return items
    .map((item) => `${formatItemQuantity(item)} ${item.productName}`)
    .join(" · ");
}
