import { formatINR, formatShortDate } from "@/lib/format";
import {
  collectUdhariPartyKeys,
  isSyntheticWalkInParty,
  normalizePartyKey,
  resolvePartyChannel,
} from "@/lib/party-channels";
import {
  formatSaleLineItemSummary,
  normalizeSaleLineItems,
  sumSaleLineItems,
} from "@/lib/party-rates";
import { DEFAULT_INCOME_PARTIES } from "@/lib/storage";
import type {
  LedgerEntry,
  LedgerStore,
  ProductItem,
  ProductUnit,
  SaleLineItem,
  UdhariOrder,
} from "@/types/ledger";

/**
 * Pure helpers for the Daily Packet Dispatch Matrix.
 *
 * Every saved shop writes only the existing ledger shapes — normal
 * Cashbook income `LedgerEntry` rows and normal `UdhariOrder` rows — so
 * there is zero schema or sync-wire change.
 */

export type DispatchSettlement = "cash" | "upi" | "udhari";

export interface DispatchCellInput {
  quantity: number;
  unitRate: number;
}

export interface DispatchRowInput {
  key: string;
  shopName: string;
  settlement: DispatchSettlement;
  /** Keyed by `product.id`. */
  cells: Record<string, DispatchCellInput>;
}

export interface DispatchAlreadyLoggedToday {
  cashTotal: number;
  upiTotal: number;
  udhariTotal: number;
  total: number;
}

export interface DispatchShop {
  key: string;
  shopName: string;
  lastActivityDate: string;
  defaultSettlement: DispatchSettlement;
  alreadyLoggedToday: DispatchAlreadyLoggedToday;
}

export interface DispatchRowTotals {
  key: string;
  shopName: string;
  settlement: DispatchSettlement;
  items: SaleLineItem[];
  rowTotal: number;
  missingRateProductIds: string[];
  /** True when any cell holds an effective positive quantity. */
  active: boolean;
}

export interface DispatchProductTotals {
  productId: string;
  productName: string;
  unit: ProductUnit;
  totalQty: number;
  totalAmount: number;
}

export interface DispatchMatrixTotals {
  rows: DispatchRowTotals[];
  products: DispatchProductTotals[];
  grandTotal: number;
  cashTotal: number;
  upiTotal: number;
  udhariTotal: number;
  activeShopCount: number;
  hasMissingRates: boolean;
}

export interface BuildDispatchCommitPlanParams {
  targetDate: string;
  todayISO?: string | null;
  rows: DispatchRowInput[];
  products: ProductItem[];
  activeProfileId?: string;
  nowISO?: string;
  idFactory?: (prefix: "entry" | "uord", index: number) => string;
}

export type DispatchCommitPlan =
  | { ok: false; error: string }
  | {
      ok: true;
      entryDate: string;
      entriesToCreate: LedgerEntry[];
      udhariOrdersToCreate: UdhariOrder[];
      rateUpdates: Array<{ shopName: string; items: SaleLineItem[] }>;
      wholesaleShopNames: string[];
      grandTotal: number;
      activeShopCount: number;
    };

function toPaiseValue(amount: number): number {
  return Number.isFinite(amount) ? Math.round(amount * 100) : 0;
}

function fromPaise(paise: number): number {
  return paise / 100;
}

function roundToPaise(value: number): number {
  return Math.round(value * 100) / 100;
}

function normalizeQuantity(quantity: number, unit: ProductUnit): number {
  if (typeof quantity !== "number" || !Number.isFinite(quantity) || quantity <= 0) {
    return 0;
  }
  if (unit === "kg") {
    const rounded = Math.round(quantity * 1000) / 1000;
    return Math.abs(rounded) < 1e-9 ? 0 : rounded;
  }
  return Math.round(quantity);
}

function computeLineAmountPaise(quantity: number, unitRatePaise: number): number {
  const qtyMilli = Math.round(quantity * 1000);
  return Math.round((qtyMilli * unitRatePaise) / 1000);
}

function cleanDisplayName(name: string): string {
  return name.trim().replace(/\s+/g, " ");
}

function displayNameScore(name: string): number {
  let score = 0;
  const letters = name.replace(/[^\p{L}]/gu, "");
  if (letters && letters === letters.toLowerCase() && letters !== letters.toUpperCase()) {
    score -= 2;
  }
  if (letters && letters === letters.toUpperCase() && letters !== letters.toLowerCase()) {
    score -= 1;
  }
  if (/[A-Z]/.test(name)) score += 1;
  if (/[\u0900-\u097F]/.test(name)) score += 1;
  return score;
}

function isExcludedDispatchParty(name: string): boolean {
  const cleaned = cleanDisplayName(name);
  if (!cleaned) return true;
  if (isSyntheticWalkInParty(cleaned)) return true;
  return normalizePartyKey(cleaned) === "counter";
}

function activityDateOfDay(
  dateKey: string,
  day: LedgerStore["days"][string] | undefined
): string {
  if (day && typeof day.date === "string" && day.date) return day.date;
  return dateKey;
}

/**
 * Collect wholesale (`Shop`) parties for the dispatch matrix.
 *
 * Sources: pre-seeded wholesale defaults (`DEFAULT_INCOME_PARTIES`), remembered
 * Cashbook parties, remembered Udhari customers, income entries and Udhari
 * orders. Synthetic walk-ins, `Counter` and blank names are excluded; names are
 * de-duplicated case-insensitively via `normalizePartyKey`.
 */
export function collectDispatchShops(
  store: LedgerStore,
  targetDate: string
): DispatchShop[] {
  const udhariKeys = collectUdhariPartyKeys({
    udhariOrders: store.udhariOrders,
    udhariPayments: store.udhariPayments,
    knownUdhariCustomers: store.knownUdhariCustomers,
  });

  const candidateNames = new Map<string, string>();
  const addCandidate = (raw: unknown) => {
    if (typeof raw !== "string") return;
    const cleaned = cleanDisplayName(raw);
    if (!cleaned) return;
    const key = normalizePartyKey(cleaned);
    if (!key) return;
    const existing = candidateNames.get(key);
    if (!existing) {
      candidateNames.set(key, cleaned);
      return;
    }
    if (displayNameScore(cleaned) > displayNameScore(existing)) {
      candidateNames.set(key, cleaned);
    }
  };

  for (const name of DEFAULT_INCOME_PARTIES) addCandidate(name);
  for (const name of store.knownIncomeParties ?? []) addCandidate(name);
  for (const name of store.knownUdhariCustomers ?? []) addCandidate(name);
  for (const day of Object.values(store.days ?? {})) {
    if (!day || !Array.isArray(day.entries)) continue;
    for (const entry of day.entries) {
      if (!entry || entry.type !== "income") continue;
      addCandidate(entry.party);
    }
  }
  for (const order of store.udhariOrders ?? []) {
    if (!order) continue;
    addCandidate(order.customer);
  }

  type Bucket = {
    key: string;
    shopName: string;
    cashTotalPaise: number;
    upiTotalPaise: number;
    udhariTotalPaise: number;
    lastCashIncomeDate: string;
    lastUdhariDate: string;
  };

  const buckets = new Map<string, Bucket>();
  for (const [key, shopName] of candidateNames) {
    buckets.set(key, {
      key,
      shopName,
      cashTotalPaise: 0,
      upiTotalPaise: 0,
      udhariTotalPaise: 0,
      lastCashIncomeDate: "",
      lastUdhariDate: "",
    });
  }

  for (const [dateKey, day] of Object.entries(store.days ?? {})) {
    if (!day || !Array.isArray(day.entries)) continue;
    const date = activityDateOfDay(dateKey, day);
    for (const entry of day.entries) {
      if (!entry || entry.type !== "income") continue;
      // Udhari payment collections are settlements, not packet dispatches.
      if (typeof entry.udhariPaymentId === "string" && entry.udhariPaymentId.trim()) {
        continue;
      }
      const key = normalizePartyKey(entry.party ?? "");
      const bucket = buckets.get(key);
      if (!bucket) continue;
      const amountPaise = toPaiseValue(entry.amount);
      if (date === targetDate) {
        if (entry.mode === "cash") bucket.cashTotalPaise += amountPaise;
        else if (entry.mode === "upi") bucket.upiTotalPaise += amountPaise;
      }
      if (date > bucket.lastCashIncomeDate) {
        bucket.lastCashIncomeDate = date;
      }
    }
  }

  for (const order of store.udhariOrders ?? []) {
    if (!order) continue;
    const key = normalizePartyKey(order.customer ?? "");
    const bucket = buckets.get(key);
    if (!bucket) continue;
    if (order.date === targetDate) {
      bucket.udhariTotalPaise += toPaiseValue(order.amount);
    }
    if (order.date > bucket.lastUdhariDate) {
      bucket.lastUdhariDate = order.date;
    }
  }

  const shops: DispatchShop[] = [];
  for (const bucket of buckets.values()) {
    if (isExcludedDispatchParty(bucket.shopName)) continue;
    if (
      resolvePartyChannel(bucket.shopName, store.partyChannels, udhariKeys) !==
      "wholesale"
    ) {
      continue;
    }

    const cashTotal = fromPaise(bucket.cashTotalPaise);
    const upiTotal = fromPaise(bucket.upiTotalPaise);
    const udhariTotal = fromPaise(bucket.udhariTotalPaise);
    const total = fromPaise(
      bucket.cashTotalPaise + bucket.upiTotalPaise + bucket.udhariTotalPaise
    );

    const lastActivityDate =
      bucket.lastUdhariDate > bucket.lastCashIncomeDate
        ? bucket.lastUdhariDate
        : bucket.lastCashIncomeDate;

    const hasUdhariActivity = Boolean(bucket.lastUdhariDate);
    const hasCashUpiActivity = Boolean(bucket.lastCashIncomeDate);
    const defaultSettlement: DispatchSettlement =
      hasUdhariActivity &&
      (!hasCashUpiActivity || bucket.lastUdhariDate > bucket.lastCashIncomeDate)
        ? "udhari"
        : "cash";

    shops.push({
      key: bucket.key,
      shopName: bucket.shopName,
      lastActivityDate,
      defaultSettlement,
      alreadyLoggedToday: {
        cashTotal,
        upiTotal,
        udhariTotal,
        total,
      },
    });
  }

  shops.sort((a, b) => {
    if (a.lastActivityDate !== b.lastActivityDate) {
      return b.lastActivityDate.localeCompare(a.lastActivityDate);
    }
    return a.shopName.localeCompare(b.shopName);
  });

  return shops;
}

function buildRowItemsForProduct(
  row: DispatchRowInput,
  product: ProductItem
): { item: SaleLineItem | null; quantity: number; missingRate: boolean } {
  const cell = row.cells?.[product.id];
  if (!cell) return { item: null, quantity: 0, missingRate: false };

  const quantity = normalizeQuantity(cell.quantity, product.defaultUnit);
  if (!(quantity > 0)) return { item: null, quantity: 0, missingRate: false };

  const rawRate = cell.unitRate;
  const rateIsPositive =
    typeof rawRate === "number" && Number.isFinite(rawRate) && rawRate > 0;
  const unitRate = rateIsPositive ? roundToPaise(rawRate) : 0;
  if (!rateIsPositive || !(unitRate > 0)) {
    return { item: null, quantity, missingRate: true };
  }

  const amount = fromPaise(computeLineAmountPaise(quantity, toPaiseValue(unitRate)));
  const rawItem: SaleLineItem = {
    productId: product.id,
    productName: product.name,
    quantity,
    unit: product.defaultUnit,
    ...(product.defaultUnit === "pkt" &&
    typeof product.piecesPerPacket === "number" &&
    Number.isFinite(product.piecesPerPacket) &&
    product.piecesPerPacket > 0
      ? { piecesPerPacket: Math.round(product.piecesPerPacket) }
      : {}),
    unitRate,
    amount,
  };
  const normalized = normalizeSaleLineItems([rawItem]);
  const item = normalized && normalized.length > 0 ? normalized[0] : null;
  return { item, quantity, missingRate: false };
}

function rowHasAnyQuantity(
  row: DispatchRowInput,
  products: ProductItem[]
): boolean {
  for (const product of products) {
    const cell = row.cells?.[product.id];
    if (!cell) continue;
    if (normalizeQuantity(cell.quantity, product.defaultUnit) > 0) {
      return true;
    }
  }
  return false;
}

/**
 * Compute row totals, product column totals and settlement splits with
 * integer paise / milli-quantity arithmetic (matching `normalizeSaleLineItems`).
 */
export function computeDispatchMatrixTotals(
  rows: DispatchRowInput[],
  products: ProductItem[]
): DispatchMatrixTotals {
  const safeRows = Array.isArray(rows) ? rows : [];
  const safeProducts = Array.isArray(products) ? products : [];

  const rowTotals: DispatchRowTotals[] = [];
  let grandPaise = 0;
  let cashPaise = 0;
  let upiPaise = 0;
  let udhariPaise = 0;
  let activeShopCount = 0;
  let hasMissingRates = false;

  const productQtyMilli = new Map<string, number>();
  const productAmountPaise = new Map<string, number>();
  for (const product of safeProducts) {
    productQtyMilli.set(product.id, 0);
    productAmountPaise.set(product.id, 0);
  }

  for (const row of safeRows) {
    if (!row) continue;
    const items: SaleLineItem[] = [];
    const missingRateProductIds: string[] = [];
    let anyQuantity = false;

    for (const product of safeProducts) {
      const built = buildRowItemsForProduct(row, product);
      if (built.quantity > 0) anyQuantity = true;
      if (built.missingRate) missingRateProductIds.push(product.id);
      if (built.item) {
        items.push(built.item);
        const itemPaise = toPaiseValue(built.item.amount);
        productAmountPaise.set(
          product.id,
          (productAmountPaise.get(product.id) ?? 0) + itemPaise
        );
      }
      if (built.quantity > 0) {
        productQtyMilli.set(
          product.id,
          (productQtyMilli.get(product.id) ?? 0) +
            Math.round(built.quantity * 1000)
        );
      }
    }

    const rowTotal = sumSaleLineItems(items);
    const rowPaise = toPaiseValue(rowTotal);
    const active = items.length > 0 || anyQuantity;
    if (active) {
      activeShopCount += 1;
      grandPaise += rowPaise;
      if (row.settlement === "cash") cashPaise += rowPaise;
      else if (row.settlement === "upi") upiPaise += rowPaise;
      else if (row.settlement === "udhari") udhariPaise += rowPaise;
    }
    if (missingRateProductIds.length > 0) hasMissingRates = true;

    rowTotals.push({
      key: row.key,
      shopName: row.shopName,
      settlement: row.settlement,
      items,
      rowTotal,
      missingRateProductIds,
      active,
    });
  }

  const productTotals: DispatchProductTotals[] = safeProducts.map((product) => ({
    productId: product.id,
    productName: product.name,
    unit: product.defaultUnit,
    totalQty: (productQtyMilli.get(product.id) ?? 0) / 1000,
    totalAmount: fromPaise(productAmountPaise.get(product.id) ?? 0),
  }));

  return {
    rows: rowTotals,
    products: productTotals,
    grandTotal: fromPaise(grandPaise),
    cashTotal: fromPaise(cashPaise),
    upiTotal: fromPaise(upiPaise),
    udhariTotal: fromPaise(udhariPaise),
    activeShopCount,
    hasMissingRates,
  };
}

function defaultIdFactory(prefix: "entry" | "uord", index: number): string {
  return `${prefix}-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Turn matrix rows into normal ledger rows + Udhari orders. Pure: no store
 * mutation, no sync ops — the caller commits the returned plan atomically.
 */
export function buildDispatchCommitPlan(
  params: BuildDispatchCommitPlanParams
): DispatchCommitPlan {
  const {
    targetDate,
    todayISO,
    rows,
    products,
    activeProfileId,
    nowISO,
    idFactory,
  } = params;

  const entryDate = todayISO && targetDate > todayISO ? todayISO : targetDate;
  const safeRows = Array.isArray(rows) ? rows : [];
  const safeProducts = Array.isArray(products) ? products : [];

  const activeRows = safeRows.filter((row) => {
    if (!row) return false;
    if (!row.shopName || !row.shopName.trim()) return false;
    return rowHasAnyQuantity(row, safeProducts);
  });

  if (activeRows.length === 0) {
    return { ok: false, error: "Add a quantity for at least one shop" };
  }

  const totals = computeDispatchMatrixTotals(activeRows, safeProducts);
  if (totals.hasMissingRates) {
    return { ok: false, error: "Set a rate for every item with a quantity" };
  }
  if (totals.activeShopCount === 0) {
    return { ok: false, error: "Add a quantity for at least one shop" };
  }

  const makeId = idFactory ?? defaultIdFactory;
  const now = nowISO ?? new Date().toISOString();
  const handledBy = activeProfileId?.trim() || undefined;

  const entriesToCreate: LedgerEntry[] = [];
  const udhariOrdersToCreate: UdhariOrder[] = [];
  const rateUpdates: Array<{ shopName: string; items: SaleLineItem[] }> = [];
  const wholesaleShopNames: string[] = [];
  const seenShopKeys = new Set<string>();

  let entryIndex = 0;
  let udhariIndex = 0;

  for (const row of activeRows) {
    const shopName = row.shopName.trim();
    const key = normalizePartyKey(shopName);
    if (key && !seenShopKeys.has(key)) {
      seenShopKeys.add(key);
      wholesaleShopNames.push(shopName);
    }

    const rowTotals = computeDispatchMatrixTotals([row], safeProducts).rows[0];
    if (!rowTotals || rowTotals.items.length === 0) continue;
    const items = rowTotals.items;
    const amount = sumSaleLineItems(items);

    rateUpdates.push({ shopName, items });

    if (row.settlement === "udhari") {
      for (const item of items) {
        const order: UdhariOrder = {
          id: makeId("uord", udhariIndex),
          date: entryDate,
          customer: shopName,
          ...(item.productId ? { productId: item.productId } : {}),
          productName: item.productName,
          quantity: item.quantity,
          unit: item.unit,
          ...(item.unit === "pkt" &&
          typeof item.piecesPerPacket === "number" &&
          item.piecesPerPacket > 0
            ? { piecesPerPacket: item.piecesPerPacket }
            : {}),
          unitRate: item.unitRate,
          amount: item.amount,
          createdAt: now,
        };
        udhariOrdersToCreate.push(order);
        udhariIndex += 1;
      }
    } else {
      const entry: LedgerEntry = {
        id: makeId("entry", entryIndex),
        type: "income",
        party: shopName,
        amount,
        mode: row.settlement,
        items,
        ...(handledBy ? { handledBy } : {}),
        createdAt: now,
      };
      entriesToCreate.push(entry);
      entryIndex += 1;
    }
  }

  return {
    ok: true,
    entryDate,
    entriesToCreate,
    udhariOrdersToCreate,
    rateUpdates,
    wholesaleShopNames,
    grandTotal: totals.grandTotal,
    activeShopCount: activeRows.length,
  };
}

function formatQuantityWithUnit(quantity: number, unit: ProductUnit): string {
  const rounded = Math.round(quantity * 1000) / 1000;
  if (unit === "pkt") return `${rounded} pkt`;
  if (unit === "pc") return `${rounded} ${rounded === 1 ? "pc" : "pcs"}`;
  return `${rounded} kg`;
}

function settlementLabel(settlement: DispatchSettlement): string {
  if (settlement === "cash") return "Cash";
  if (settlement === "upi") return "UPI";
  return "Udhari";
}

/** Clean plain-text kitchen / WhatsApp packing list. */
export function formatDispatchPackingList(params: {
  targetDate: string;
  rows: DispatchRowInput[];
  products: ProductItem[];
}): string {
  const { targetDate, rows, products } = params;
  const totals = computeDispatchMatrixTotals(rows, products);
  const lines: string[] = [];

  lines.push(`Daily Dispatch · ${formatShortDate(targetDate)}`);
  lines.push("");
  lines.push("Total to pack");

  const packProducts = totals.products.filter((p) => p.totalQty > 0);
  if (packProducts.length === 0) {
    lines.push("- Nothing to pack");
  } else {
    for (const col of packProducts) {
      lines.push(
        `- ${col.productName}: ${formatQuantityWithUnit(col.totalQty, col.unit)}`
      );
    }
  }

  lines.push("");
  lines.push("Shops");

  const activeRows = totals.rows.filter((row) => row.active);
  if (activeRows.length === 0) {
    lines.push("- No shops");
  } else {
    for (const row of activeRows) {
      const summary = formatSaleLineItemSummary(row.items);
      const name = row.shopName.trim() || "Unnamed shop";
      const detail = summary ? `${summary} · ` : "";
      lines.push(
        `- ${name} (${settlementLabel(row.settlement)}): ${detail}${formatINR(row.rowTotal)}`
      );
    }
  }

  lines.push("");
  lines.push(`Grand total: ${formatINR(totals.grandTotal)}`);
  lines.push(
    `Cash ${formatINR(totals.cashTotal)} · UPI ${formatINR(totals.upiTotal)} · Udhari ${formatINR(totals.udhariTotal)}`
  );

  return lines.join("\n");
}
