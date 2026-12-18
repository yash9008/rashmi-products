import {
  collectUdhariPartyKeys,
  resolvePartyChannel,
} from "@/lib/party-channels";
import { normalizeProductKey } from "@/lib/party-rates";
import {
  type LedgerStore,
  type ProductItem,
  type ProductUnit,
} from "@/types/ledger";

/**
 * Pure product-sales derivations for Monthly Statements. Read-only: takes a
 * store snapshot and returns aggregates without mutating anything and without
 * touching Cashbook cash math.
 */

export type ProductScopeFilter = "all" | "cash" | "upi";
export type ProductChannelFilter = "all" | "wholesale" | "direct";

export interface ProductSalesRow {
  productKey: string;
  productId?: string;
  productName: string;
  marathiName?: string;
  pktQty: number;
  pktPieces: number;
  pcQty: number;
  kgQty: number;
  totalPieces: number;
  quantityLabel: string;
  cashUpiRevenue: number;
  udhariRevenue: number;
  totalRevenue: number;
  sharePercent: number;
  entryCount: number;
}

export interface ProductSalesBreakdown {
  rows: ProductSalesRow[];
  trackedSalesAmount: number;
  totalEligibleSales: number;
  untrackedSalesAmount: number;
  coveragePercent: number | null;
  scope: ProductScopeFilter;
  channelFilter: ProductChannelFilter;
  startDate: string;
  endDate: string;
}

export interface ComputeProductSalesBreakdownArgs {
  store: LedgerStore;
  startDate: string;
  endDate: string;
  scope?: ProductScopeFilter;
  channelFilter?: ProductChannelFilter;
}

interface RowBucket {
  productKey: string;
  productId?: string;
  productName: string;
  marathiName?: string;
  pktQty: number;
  pktPieces: number;
  pcQty: number;
  kgQty: number;
  cashUpiRevenuePaise: number;
  udhariRevenuePaise: number;
  entryCount: number;
  sourceIds: Set<string>;
}

function toPaise(amount: number): number {
  return Number.isFinite(amount) ? Math.round(amount * 100) : 0;
}

function roundQty(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round(value * 1000) / 1000;
  return Math.abs(rounded) < 1e-9 ? 0 : rounded;
}

function isValidUnit(value: unknown): value is ProductUnit {
  return value === "pkt" || value === "pc" || value === "kg";
}

function multiplyToPaise(quantity: number, unitRate: number): number {
  if (
    !Number.isFinite(quantity) ||
    !Number.isFinite(unitRate) ||
    quantity <= 0 ||
    unitRate <= 0
  ) {
    return 0;
  }
  const qtyMilli = Math.round(quantity * 1000);
  const ratePaise = Math.round(unitRate * 100);
  return Math.round((qtyMilli * ratePaise) / 1000);
}

function resolveCatalogProduct(
  store: LedgerStore,
  productId?: string,
  productName?: string
): ProductItem | undefined {
  const id = typeof productId === "string" ? productId.trim().toLowerCase() : "";
  const name =
    typeof productName === "string" ? productName.trim().toLowerCase() : "";
  const products = Array.isArray(store.products) ? store.products : [];
  if (id) {
    const byId = products.find(
      (p) => p && p.id.trim().toLowerCase() === id
    );
    if (byId) return byId;
  }
  if (name) {
    const byName = products.find(
      (p) => p && p.name.trim().toLowerCase() === name
    );
    if (byName) return byName;
  }
  return undefined;
}

function addContribution(
  buckets: Map<string, RowBucket>,
  store: LedgerStore,
  source: {
    productId?: string;
    productName: string;
    quantity: number;
    unit: ProductUnit;
    piecesPerPacket?: number;
    revenuePaise: number;
    kind: "cashUpi" | "udhari";
    sourceId?: string;
  }
): void {
  if (!source || !isValidUnit(source.unit)) return;
  const rawName =
    typeof source.productName === "string" ? source.productName.trim() : "";
  if (!rawName) return;
  if (
    typeof source.quantity !== "number" ||
    !Number.isFinite(source.quantity) ||
    source.quantity <= 0
  ) {
    return;
  }
  if (!Number.isFinite(source.revenuePaise)) return;

  const catalog = resolveCatalogProduct(
    store,
    source.productId,
    source.productName
  );
  const productKey = catalog
    ? normalizeProductKey(catalog.id, catalog.name)
    : normalizeProductKey(source.productId, rawName);
  if (!productKey) return;

  let bucket = buckets.get(productKey);
  if (!bucket) {
    const productId =
      catalog?.id ?? (source.productId?.trim() || undefined);
    bucket = {
      productKey,
      ...(productId ? { productId } : {}),
      productName: catalog?.name ?? rawName,
      ...(catalog?.marathiName ? { marathiName: catalog.marathiName } : {}),
      pktQty: 0,
      pktPieces: 0,
      pcQty: 0,
      kgQty: 0,
      cashUpiRevenuePaise: 0,
      udhariRevenuePaise: 0,
      entryCount: 0,
      sourceIds: new Set(),
    };
    buckets.set(productKey, bucket);
  }

  if (source.unit === "pkt") {
    const piecesPerPacket =
      typeof source.piecesPerPacket === "number" &&
      Number.isFinite(source.piecesPerPacket) &&
      source.piecesPerPacket > 0
        ? source.piecesPerPacket
        : (catalog?.piecesPerPacket ?? 0);
    bucket.pktQty += source.quantity;
    bucket.pktPieces += source.quantity * piecesPerPacket;
  } else if (source.unit === "pc") {
    bucket.pcQty += source.quantity;
  } else {
    bucket.kgQty += source.quantity;
  }

  if (source.kind === "udhari") {
    bucket.udhariRevenuePaise += source.revenuePaise;
  } else {
    bucket.cashUpiRevenuePaise += source.revenuePaise;
  }
  if (source.sourceId) {
    if (!bucket.sourceIds.has(source.sourceId)) {
      bucket.sourceIds.add(source.sourceId);
      bucket.entryCount += 1;
    }
  } else {
    bucket.entryCount += 1;
  }
}

function buildQuantityLabel(qty: {
  pktQty: number;
  pktPieces: number;
  pcQty: number;
  kgQty: number;
  totalPieces: number;
}): string {
  const fmt = (value: number) => String(roundQty(value));
  const { pktQty, pktPieces, pcQty, kgQty, totalPieces } = qty;
  const hasPkt = pktQty > 0;
  const hasPc = pcQty > 0;
  const segments: string[] = [];

  if (hasPkt && hasPc) {
    segments.push(`${fmt(pktQty)} pkt + ${fmt(pcQty)} pcs`);
  } else if (hasPkt) {
    segments.push(`${fmt(pktQty)} pkt`);
  } else if (hasPc) {
    segments.push(`${fmt(pcQty)} pcs`);
  }
  if (kgQty > 0) {
    segments.push(`${fmt(kgQty)} kg`);
  }

  let label = segments.join(" + ");
  if (hasPkt && hasPc) {
    label += ` (${fmt(totalPieces)} pcs)`;
  } else if (hasPkt && pktPieces > 0) {
    label += ` (${fmt(pktPieces)} pcs)`;
  }
  return label;
}

export function computeProductSalesBreakdown({
  store,
  startDate,
  endDate,
  scope = "all",
  channelFilter = "all",
}: ComputeProductSalesBreakdownArgs): ProductSalesBreakdown {
  const buckets = new Map<string, RowBucket>();

  const udhariPartyKeys = collectUdhariPartyKeys({
    udhariOrders: store.udhariOrders,
    udhariPayments: store.udhariPayments,
    knownUdhariCustomers: store.knownUdhariCustomers,
  });

  const matchesChannel = (party: string): boolean => {
    if (channelFilter === "all") return true;
    return (
      resolvePartyChannel(party, store.partyChannels, udhariPartyKeys) ===
      channelFilter
    );
  };

  let totalEligiblePaise = 0;
  let trackedPaise = 0;

  // 1. Cashbook income entries (non-Udhari-linked only)
  for (const [dateKey, day] of Object.entries(store.days ?? {})) {
    if (!day || !Array.isArray(day.entries)) continue;
    const date = day.date || dateKey;
    if (date < startDate || date > endDate) continue;

    for (const entry of day.entries) {
      if (!entry || entry.type !== "income" || entry.udhariPaymentId) continue;
      if (scope === "cash" && entry.mode !== "cash") continue;
      if (scope === "upi" && entry.mode !== "upi") continue;
      if (!matchesChannel(entry.party)) continue;

      const entryPaise = toPaise(entry.amount);
      totalEligiblePaise += entryPaise;

      if (!Array.isArray(entry.items) || entry.items.length === 0) continue;

      trackedPaise += entryPaise;
      for (const item of entry.items) {
        if (!item) continue;
        addContribution(buckets, store, {
          productId: item.productId,
          productName: item.productName,
          quantity: item.quantity,
          unit: item.unit,
          piecesPerPacket: item.piecesPerPacket,
          revenuePaise: toPaise(item.amount),
          kind: "cashUpi",
          sourceId: `entry:${entry.id}`,
        });
      }
    }
  }

  // 2. Udhari orders only contribute in the All scope (credit, not Cash/UPI)
  if (scope === "all") {
    for (const order of store.udhariOrders ?? []) {
      if (!order) continue;
      if (order.date < startDate || order.date > endDate) continue;
      if (!matchesChannel(order.customer)) continue;
      if (!isValidUnit(order.unit)) continue;

      const subtotalPaise = multiplyToPaise(order.quantity, order.unitRate);
      totalEligiblePaise += subtotalPaise;
      trackedPaise += subtotalPaise;

      addContribution(buckets, store, {
        productId: order.productId,
        productName: order.productName,
        quantity: order.quantity,
        unit: order.unit,
        piecesPerPacket: order.piecesPerPacket,
        revenuePaise: subtotalPaise,
        kind: "udhari",
        sourceId: `order:${order.id}`,
      });
    }
  }

  const totalProductRevenuePaise = Array.from(buckets.values()).reduce(
    (sum, bucket) =>
      sum + bucket.cashUpiRevenuePaise + bucket.udhariRevenuePaise,
    0
  );

  const rows: ProductSalesRow[] = Array.from(buckets.values()).map((bucket) => {
    const pktQty = roundQty(bucket.pktQty);
    const pktPieces = roundQty(bucket.pktPieces);
    const pcQty = roundQty(bucket.pcQty);
    const kgQty = roundQty(bucket.kgQty);
    const totalPieces = roundQty(pktPieces + pcQty);
    const rowRevenuePaise =
      bucket.cashUpiRevenuePaise + bucket.udhariRevenuePaise;

    return {
      productKey: bucket.productKey,
      ...(bucket.productId ? { productId: bucket.productId } : {}),
      productName: bucket.productName,
      ...(bucket.marathiName ? { marathiName: bucket.marathiName } : {}),
      pktQty,
      pktPieces,
      pcQty,
      kgQty,
      totalPieces,
      quantityLabel: buildQuantityLabel({
        pktQty,
        pktPieces,
        pcQty,
        kgQty,
        totalPieces,
      }),
      cashUpiRevenue: bucket.cashUpiRevenuePaise / 100,
      udhariRevenue: bucket.udhariRevenuePaise / 100,
      totalRevenue: rowRevenuePaise / 100,
      sharePercent:
        totalProductRevenuePaise > 0
          ? Math.round(
              (rowRevenuePaise / totalProductRevenuePaise) * 1000
            ) / 10
          : 0,
      entryCount: bucket.entryCount,
    };
  });

  rows.sort(
    (a, b) =>
      b.totalRevenue - a.totalRevenue ||
      a.productName.localeCompare(b.productName)
  );

  const trackedSalesAmount = trackedPaise / 100;
  const totalEligibleSales = totalEligiblePaise / 100;
  const untrackedSalesAmount =
    Math.max(0, totalEligiblePaise - trackedPaise) / 100;
  const coveragePercent =
    totalEligiblePaise > 0
      ? Math.min(
          100,
          Math.max(
            0,
            Math.round((trackedPaise / totalEligiblePaise) * 1000) / 10
          )
        )
      : null;

  return {
    rows,
    trackedSalesAmount,
    totalEligibleSales,
    untrackedSalesAmount,
    coveragePercent,
    scope,
    channelFilter,
    startDate,
    endDate,
  };
}
