import { formatINR, formatShortDate, parseISODate } from "@/lib/format";
import {
  lookupPartyChannelOverride,
  normalizePartyKey,
  resolvePartyChannel,
} from "@/lib/party-channels";
import {
  normalizeProductKey,
  normalizeSaleLineItems,
  sumSaleLineItems,
} from "@/lib/party-rates";
import type {
  CustomerChannel,
  LedgerEntry,
  PaymentMode,
  PreOrder,
  PreOrderSettlementMode,
  PreOrderStatus,
  ProductUnit,
  UdhariOrder,
} from "@/types/ledger";

export const PREORDER_CAMPAIGN_PRESETS = [
  "Ganpati Modak",
  "Diwali Faral",
  "Bulk Catering",
  "General",
] as const;

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const VALID_STATUSES: ReadonlySet<PreOrderStatus> = new Set([
  "booked",
  "preparing",
  "ready",
  "delivered",
  "cancelled",
]);

const VALID_SETTLEMENT_MODES: ReadonlySet<PreOrderSettlementMode> = new Set([
  "cash",
  "upi",
  "udhari",
]);

const VALID_UNITS: ReadonlySet<ProductUnit> = new Set(["pkt", "pc", "kg"]);

const MARATHI_PRODUCT_NAMES: Record<string, string> = {
  puranpoli: "पुरणपोळी",
  "ukdiche modak": "उकडीचे मोदक",
  ukdiche_modak: "उकडीचे मोदक",
  telpoli: "तेलपोळी",
  theple: "थेपले",
  shakarpali: "शंकरपाळी",
  ladu: "लाडू",
};

const MARATHI_MONTHS = [
  "जानेवारी",
  "फेब्रुवारी",
  "मार्च",
  "एप्रिल",
  "मे",
  "जून",
  "जुलै",
  "ऑगस्ट",
  "सप्टेंबर",
  "ऑक्टोबर",
  "नोव्हेंबर",
  "डिसेंबर",
] as const;

function roundMoney(value: number): number {
  return Number.isFinite(value) ? Math.round(value * 100) / 100 : 0;
}

function roundQty(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round(value * 1000) / 1000;
  return Math.abs(rounded) < 1e-9 ? 0 : rounded;
}

function trimOptionalString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function validIsoDate(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return ISO_DATE_PATTERN.test(trimmed) ? trimmed : undefined;
}

function validCustomerChannel(value: unknown): CustomerChannel | undefined {
  return value === "wholesale" || value === "direct" ? value : undefined;
}

function validPaymentMode(value: unknown): PaymentMode | undefined {
  return value === "cash" || value === "upi" ? value : undefined;
}

function normalizeOptionalMoney(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return Math.max(0, roundMoney(value));
}

/**
 * Validate and normalize a pre-order payload. Returns `null` for invalid
 * records (blank customer, empty/invalid items, invalid id/date, non-positive
 * total). Future delivery dates are explicitly allowed.
 */
export function normalizePreOrder(raw: unknown): PreOrder | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const candidate = raw as Partial<PreOrder>;

  const id = trimOptionalString(candidate.id);
  if (!id) return null;

  const customer = trimOptionalString(candidate.customer);
  if (!customer) return null;

  const deliveryDate = validIsoDate(candidate.deliveryDate);
  if (!deliveryDate) return null;

  const items = normalizeSaleLineItems(candidate.items) ?? [];
  if (items.length === 0) return null;

  const deliveryChargeRaw = normalizeOptionalMoney(candidate.deliveryCharge);
  const deliveryCharge =
    deliveryChargeRaw !== undefined && deliveryChargeRaw > 0
      ? deliveryChargeRaw
      : undefined;

  const itemsTotal = sumSaleLineItems(items);
  const computedTotal = roundMoney(itemsTotal + (deliveryCharge ?? 0));
  const rawTotal =
    typeof candidate.totalAmount === "number" &&
    Number.isFinite(candidate.totalAmount)
      ? roundMoney(candidate.totalAmount)
      : computedTotal;
  const totalAmount = rawTotal > 0 ? rawTotal : computedTotal;
  if (!(totalAmount > 0)) return null;

  const rawAdvance =
    typeof candidate.advanceAmount === "number" &&
    Number.isFinite(candidate.advanceAmount)
      ? roundMoney(candidate.advanceAmount)
      : 0;
  const advanceAmount = Math.min(totalAmount, Math.max(0, rawAdvance));

  const status: PreOrderStatus = VALID_STATUSES.has(
    candidate.status as PreOrderStatus
  )
    ? (candidate.status as PreOrderStatus)
    : "booked";

  const advanceMode = validPaymentMode(candidate.advanceMode);
  const balanceSettlementMode = VALID_SETTLEMENT_MODES.has(
    candidate.balanceSettlementMode as PreOrderSettlementMode
  )
    ? (candidate.balanceSettlementMode as PreOrderSettlementMode)
    : undefined;

  const balanceAmountRaw = normalizeOptionalMoney(candidate.balanceAmount);
  const balanceAmount =
    balanceAmountRaw !== undefined
      ? balanceAmountRaw
      : status === "delivered"
        ? roundMoney(Math.max(0, totalAmount - advanceAmount))
        : undefined;

  const udhariOrderIdsRaw = Array.isArray(candidate.balanceUdhariOrderIds)
    ? candidate.balanceUdhariOrderIds
    : [];
  const balanceUdhariOrderIds = Array.from(
    new Set(
      udhariOrderIdsRaw
        .map((idValue) => trimOptionalString(idValue))
        .filter((idValue): idValue is string => Boolean(idValue))
    )
  );

  const campaign = trimOptionalString(candidate.campaign);
  const deliverySlot = trimOptionalString(candidate.deliverySlot);
  const phone = trimOptionalString(candidate.phone);
  const channel = validCustomerChannel(candidate.channel);
  const advanceDate = validIsoDate(candidate.advanceDate);
  const advanceLedgerEntryId = trimOptionalString(
    candidate.advanceLedgerEntryId
  );
  const deliveredDate = validIsoDate(candidate.deliveredDate);
  const balanceLedgerEntryId = trimOptionalString(
    candidate.balanceLedgerEntryId
  );
  const note = trimOptionalString(candidate.note);
  const handledBy = trimOptionalString(candidate.handledBy);
  const createdAt =
    typeof candidate.createdAt === "string" && candidate.createdAt.trim()
      ? candidate.createdAt
      : new Date().toISOString();

  return {
    id,
    ...(campaign ? { campaign } : {}),
    deliveryDate,
    ...(deliverySlot ? { deliverySlot } : {}),
    customer,
    ...(phone ? { phone } : {}),
    ...(channel ? { channel } : {}),
    items,
    ...(deliveryCharge !== undefined ? { deliveryCharge } : {}),
    totalAmount,
    advanceAmount,
    ...(advanceMode && advanceAmount > 0 ? { advanceMode } : {}),
    ...(advanceDate ? { advanceDate } : {}),
    ...(advanceLedgerEntryId ? { advanceLedgerEntryId } : {}),
    status,
    ...(deliveredDate ? { deliveredDate } : {}),
    ...(balanceAmount !== undefined ? { balanceAmount } : {}),
    ...(balanceSettlementMode ? { balanceSettlementMode } : {}),
    ...(balanceLedgerEntryId ? { balanceLedgerEntryId } : {}),
    ...(balanceUdhariOrderIds.length > 0 ? { balanceUdhariOrderIds } : {}),
    ...(note ? { note } : {}),
    ...(handledBy ? { handledBy } : {}),
    createdAt,
  };
}

export function computePreOrderBalance(
  order: Pick<PreOrder, "status" | "totalAmount" | "advanceAmount">
): number {
  if (order.status === "delivered" || order.status === "cancelled") return 0;
  const total = Number.isFinite(order.totalAmount) ? order.totalAmount : 0;
  const advance = Number.isFinite(order.advanceAmount) ? order.advanceAmount : 0;
  return roundMoney(Math.max(0, total - advance));
}

export function resolvePreOrderChannel(
  order: Pick<PreOrder, "customer" | "channel">,
  partyChannels?: Record<string, CustomerChannel> | null,
  udhariPartyKeys?: Iterable<string> | null
): CustomerChannel {
  const key = normalizePartyKey(order.customer);
  const explicitOverride = lookupPartyChannelOverride(partyChannels, key);
  if (explicitOverride === "wholesale" || explicitOverride === "direct") {
    return explicitOverride;
  }
  if (order.channel === "wholesale" || order.channel === "direct") {
    return order.channel;
  }
  return resolvePartyChannel(order.customer, partyChannels, udhariPartyKeys);
}

export interface PreOrderKpis {
  totalBooked: number;
  totalOrders: number;
  shopCount: number;
  directCount: number;
  totalCollected: number;
  totalBalanceDue: number;
  pendingCount: number;
  deliveredCount: number;
}

export function computePreOrderKpis(
  orders: ReadonlyArray<PreOrder>,
  partyChannels?: Record<string, CustomerChannel> | null,
  udhariPartyKeys?: Iterable<string> | null
): PreOrderKpis {
  let totalBooked = 0;
  let totalOrders = 0;
  let shopCount = 0;
  let directCount = 0;
  let totalCollected = 0;
  let totalBalanceDue = 0;
  let pendingCount = 0;
  let deliveredCount = 0;

  for (const order of orders ?? []) {
    if (!order || order.status === "cancelled") continue;
    totalOrders += 1;

    const total = Number.isFinite(order.totalAmount) ? order.totalAmount : 0;
    const advance = Number.isFinite(order.advanceAmount)
      ? Math.min(total, Math.max(0, order.advanceAmount))
      : 0;

    totalBooked = roundMoney(totalBooked + total);

    if (
      resolvePreOrderChannel(order, partyChannels, udhariPartyKeys) ===
      "wholesale"
    ) {
      shopCount += 1;
    } else {
      directCount += 1;
    }

    if (order.status === "delivered") {
      deliveredCount += 1;
      const collectedOnDelivery =
        order.balanceSettlementMode === "udhari"
          ? 0
          : (order.balanceAmount ?? Math.max(0, total - advance));
      totalCollected = roundMoney(
        totalCollected + advance + Math.max(0, collectedOnDelivery)
      );
    } else {
      pendingCount += 1;
      totalCollected = roundMoney(totalCollected + advance);
      totalBalanceDue = roundMoney(totalBalanceDue + computePreOrderBalance(order));
    }
  }

  return {
    totalBooked,
    totalOrders,
    shopCount,
    directCount,
    totalCollected,
    totalBalanceDue,
    pendingCount,
    deliveredCount,
  };
}

export interface KitchenPrepOptions {
  deliveryDate?: string | "all";
  campaign?: string | "all";
  includeDelivered?: boolean;
}

export interface KitchenPrepItem {
  productKey: string;
  productId?: string;
  productName: string;
  unit: ProductUnit;
  totalQty: number;
  orderCount: number;
}

export function aggregateKitchenPrep(
  orders: ReadonlyArray<PreOrder>,
  options: KitchenPrepOptions = {}
): KitchenPrepItem[] {
  const deliveryDate = options.deliveryDate ?? "all";
  const campaign = options.campaign ?? "all";
  const includeDelivered = Boolean(options.includeDelivered);
  const campaignKey =
    campaign === "all" ? null : campaign.trim().toLowerCase();

  type Bucket = {
    productKey: string;
    productId?: string;
    productName: string;
    unit: ProductUnit;
    totalQty: number;
    orderIds: Set<string>;
  };

  const buckets = new Map<string, Bucket>();

  for (let orderIndex = 0; orderIndex < (orders?.length ?? 0); orderIndex += 1) {
    const order = orders[orderIndex];
    if (!order || order.status === "cancelled") continue;
    if (!includeDelivered && order.status === "delivered") continue;
    if (deliveryDate !== "all" && order.deliveryDate !== deliveryDate) continue;

    const orderCampaign = (order.campaign?.trim() || "General").toLowerCase();
    if (campaignKey && orderCampaign !== campaignKey) continue;

    const orderId = order.id || `order-${orderIndex}`;
    for (const item of order.items ?? []) {
      if (!item) continue;
      const productName = item.productName?.trim();
      if (!productName) continue;
      const unit = VALID_UNITS.has(item.unit) ? item.unit : undefined;
      if (!unit) continue;
      const quantity = roundQty(item.quantity);
      if (!(quantity > 0)) continue;

      const productKey = normalizeProductKey(item.productId, productName);
      if (!productKey) continue;

      const key = `${productKey}::${unit}`;
      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = {
          productKey,
          productId: trimOptionalString(item.productId),
          productName,
          unit,
          totalQty: 0,
          orderIds: new Set(),
        };
        buckets.set(key, bucket);
      } else if (!bucket.productId && item.productId?.trim()) {
        bucket.productId = item.productId.trim();
      }
      bucket.totalQty = roundQty(bucket.totalQty + quantity);
      bucket.orderIds.add(orderId);
    }
  }

  return Array.from(buckets.values())
    .map((bucket) => ({
      productKey: bucket.productKey,
      productId: bucket.productId,
      productName: bucket.productName,
      unit: bucket.unit,
      totalQty: roundQty(bucket.totalQty),
      orderCount: bucket.orderIds.size,
    }))
    .sort(
      (a, b) =>
        b.totalQty - a.totalQty ||
        a.productName.localeCompare(b.productName) ||
        a.unit.localeCompare(b.unit)
    );
}

function formatQtyNumber(value: number): string {
  const rounded = roundQty(value);
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

function formatMarathiQty(quantity: number, unit: ProductUnit): string {
  const qty = formatQtyNumber(quantity);
  if (unit === "pkt") return `${qty} पाकीट`;
  if (unit === "kg") return `${qty} किलो`;
  return `${qty} नग`;
}

function formatMarathiDate(dateStr: string): string {
  if (!ISO_DATE_PATTERN.test(dateStr)) return dateStr;
  const dt = parseISODate(dateStr);
  return `${dt.getUTCDate()} ${MARATHI_MONTHS[dt.getUTCMonth()]}`;
}

function marathiProductName(productName: string): string {
  const trimmed = productName.trim();
  if (!trimmed) return productName;
  if (/[\u0900-\u097F]/.test(trimmed)) return trimmed;
  const key = trimmed.toLowerCase();
  const mapped = MARATHI_PRODUCT_NAMES[key];
  return mapped ? `${mapped} (${trimmed})` : trimmed;
}

export function buildMarathiKitchenPrepText(
  prepItems: ReadonlyArray<KitchenPrepItem>,
  dateLabel: string,
  campaignLabel?: string
): string {
  const lines: string[] = [];
  lines.push("रश्मी प्रॉडक्ट्स — उत्पादन यादी");
  lines.push(`तारीख: ${dateLabel}`);
  if (campaignLabel && campaignLabel.trim()) {
    lines.push(`ऑर्डर: ${campaignLabel.trim()}`);
  }
  lines.push("");

  if (!prepItems || prepItems.length === 0) {
    lines.push("सध्या कोणतीही उत्पादन यादी नाही.");
  } else {
    for (const item of prepItems) {
      const orderCue =
        item.orderCount > 0 ? ` (${item.orderCount} ऑर्डर)` : "";
      lines.push(
        `• ${marathiProductName(item.productName)}: ${formatMarathiQty(item.totalQty, item.unit)}${orderCue}`
      );
    }
  }

  lines.push("");
  lines.push("— रश्मी प्रॉडक्ट्स");
  return lines.join("\n");
}

export function buildMarathiPreOrderReceipt(order: PreOrder): string {
  const lines: string[] = [];
  const campaign = order.campaign?.trim();
  const balanceOnBooking = roundMoney(
    Math.max(0, order.totalAmount - order.advanceAmount)
  );
  const deliveredUdhariBalance =
    order.status === "delivered" && order.balanceSettlementMode === "udhari"
      ? (order.balanceAmount ?? balanceOnBooking)
      : 0;

  lines.push(`नमस्कार ${order.customer} जी 🙏`);
  lines.push("");
  lines.push("*रश्मी प्रॉडक्ट्स*");
  if (campaign) lines.push(`*${campaign}*`);

  if (order.status === "cancelled") {
    lines.push("ही आगाऊ ऑर्डर रद्द करण्यात आली आहे.");
  } else if (order.status === "delivered") {
    lines.push("तुमची ऑर्डर पोहोच झाली आहे. खालीलप्रमाणे हिशोब:");
  } else {
    lines.push("तुमच्या आगाऊ ऑर्डरची नोंद झाली आहे. खालीलप्रमाणे तपशील:");
  }
  lines.push("");

  for (const item of order.items ?? []) {
    lines.push(
      `• ${marathiProductName(item.productName)} — ${formatMarathiQty(item.quantity, item.unit)} × ${formatINR(item.unitRate)} = ${formatINR(item.amount)}`
    );
  }

  if (order.deliveryCharge !== undefined && order.deliveryCharge > 0) {
    lines.push(`डिलिव्हरी चार्ज: ${formatINR(order.deliveryCharge)}`);
  }

  lines.push("");
  const deliveryLine = order.status === "delivered" && order.deliveredDate
    ? formatMarathiDate(order.deliveredDate)
    : formatMarathiDate(order.deliveryDate);
  lines.push(
    `डिलिव्हरी: ${deliveryLine}${order.deliverySlot ? ` (${order.deliverySlot})` : ""}`
  );
  lines.push(`एकूण रक्कम: ${formatINR(order.totalAmount)}`);
  lines.push(
    `आगाऊ रक्कम: ${formatINR(order.advanceAmount)}${
      order.advanceAmount > 0
        ? ` (${order.advanceMode === "upi" ? "जीपे/यूपीआय" : "रोख"})`
        : ""
    }`
  );

  if (order.status === "delivered") {
    if (deliveredUdhariBalance > 0) {
      lines.push(
        `बाकी रक्कम: ${formatINR(deliveredUdhariBalance)} (उधारी खात्यात)`
      );
    } else {
      lines.push("बाकी रक्कम: ₹0 — हिशोब पूर्ण ✅");
    }
  } else if (order.status === "cancelled") {
    lines.push(`बाकी रक्कम: ₹0`);
  } else {
    lines.push(
      `बाकी रक्कम: ${formatINR(computePreOrderBalance(order))} (डिलिव्हरीवर)`
    );
  }

  lines.push("");
  lines.push(order.status === "delivered" ? "धन्यवाद! 🙏" : "कृपया तारीख निश्चित करा. धन्यवाद! 🙏");
  lines.push("— रश्मी प्रॉडक्ट्स");
  return lines.join("\n");
}

export interface PlanPreOrderDeliveryParams {
  order: PreOrder;
  settlementMode?: PreOrderSettlementMode;
  deliveredDate: string;
  todayISO?: string;
  handledBy?: string;
  newId?:
    | ((prefix: "entry" | "uord", index: number) => string)
    | string;
  nowISO?: string;
}

export type PreOrderDeliveryPlan =
  | { ok: false; error: string }
  | {
      ok: true;
      order: PreOrder;
      deliveredDate: string;
      balanceAmount: number;
      ledgerEntry?: LedgerEntry;
      udhariOrders?: UdhariOrder[];
    };

/**
 * Pure delivery planner for a pre-order. Money enters the cashbook / Udhari
 * khata only through the returned normal ledger rows; the pre-order itself is
 * never counted in cashbook math.
 */
export function planPreOrderDelivery(
  params: PlanPreOrderDeliveryParams
): PreOrderDeliveryPlan {
  const { order, settlementMode, todayISO, handledBy, newId, nowISO } = params;

  if (!order || typeof order !== "object") {
    return { ok: false, error: "Invalid pre-order" };
  }
  if (order.status === "delivered") {
    return { ok: false, error: "Pre-order is already delivered" };
  }
  if (order.status === "cancelled") {
    return { ok: false, error: "Cancelled pre-order cannot be delivered" };
  }

  const requestedDate =
    validIsoDate(params.deliveredDate) ??
    validIsoDate(todayISO) ??
    new Date().toISOString().slice(0, 10);
  const effectiveDate =
    todayISO && requestedDate > todayISO ? todayISO : requestedDate;
  const now = nowISO ?? new Date().toISOString();

  const balance = roundMoney(
    Math.max(0, order.totalAmount - order.advanceAmount)
  );

  let idCounter = 0;
  const nextId = (prefix: "entry" | "uord"): string => {
    const index = idCounter;
    idCounter += 1;
    if (typeof newId === "function") {
      return newId(prefix, index);
    }
    if (typeof newId === "string" && newId.trim()) {
      return `${newId.trim()}-${prefix}-${index}`;
    }
    return `${prefix}-${Date.now()}-${index}-${Math.random()
      .toString(36)
      .slice(2, 7)}`;
  };

  if (balance <= 0) {
    const deliveredOrder: PreOrder = {
      ...order,
      items: order.items.map((item) => ({ ...item })),
      status: "delivered",
      deliveredDate: effectiveDate,
      balanceAmount: 0,
    };
    delete deliveredOrder.balanceSettlementMode;
    delete deliveredOrder.balanceLedgerEntryId;
    delete deliveredOrder.balanceUdhariOrderIds;
    return {
      ok: true,
      order: deliveredOrder,
      deliveredDate: effectiveDate,
      balanceAmount: 0,
    };
  }

  if (!settlementMode || !VALID_SETTLEMENT_MODES.has(settlementMode)) {
    return { ok: false, error: "Choose how the balance was settled" };
  }

  const balanceNote = `Pre-order balance (Total ${formatINR(
    order.totalAmount
  )} − Adv ${formatINR(order.advanceAmount)})`;

  if (settlementMode === "cash" || settlementMode === "upi") {
    const entryId = nextId("entry");
    const cleanHandledBy = trimOptionalString(handledBy);
    const ledgerEntry: LedgerEntry = {
      id: entryId,
      type: "income",
      party: order.customer,
      note:
        order.advanceAmount > 0
          ? balanceNote
          : `Pre-order delivery · ${order.deliveryDate}`,
      amount: balance,
      mode: settlementMode,
      ...(order.advanceAmount === 0
        ? { items: order.items.map((item) => ({ ...item })) }
        : {}),
      ...(cleanHandledBy ? { handledBy: cleanHandledBy } : {}),
      createdAt: now,
    };
    const deliveredOrder: PreOrder = {
      ...order,
      items: order.items.map((item) => ({ ...item })),
      status: "delivered",
      deliveredDate: effectiveDate,
      balanceAmount: balance,
      balanceSettlementMode: settlementMode,
      balanceLedgerEntryId: entryId,
    };
    delete deliveredOrder.balanceUdhariOrderIds;
    return {
      ok: true,
      order: deliveredOrder,
      deliveredDate: effectiveDate,
      balanceAmount: balance,
      ledgerEntry,
    };
  }

  // settlementMode === "udhari"
  let udhariOrders: UdhariOrder[];
  if (order.advanceAmount === 0) {
    if (!Array.isArray(order.items) || order.items.length === 0) {
      return { ok: false, error: "Pre-order has no items to post to Udhari" };
    }
    const deliveryCharge =
      typeof order.deliveryCharge === "number" &&
      Number.isFinite(order.deliveryCharge) &&
      order.deliveryCharge > 0
        ? roundMoney(order.deliveryCharge)
        : undefined;

    udhariOrders = order.items.map((item, index) => {
      const itemDeliveryCharge = index === 0 ? deliveryCharge : undefined;
      return {
        id: nextId("uord"),
        date: effectiveDate,
        customer: order.customer,
        ...(item.productId ? { productId: item.productId } : {}),
        productName: item.productName,
        quantity: item.quantity,
        unit: item.unit,
        ...(item.unit === "pkt" && item.piecesPerPacket
          ? { piecesPerPacket: item.piecesPerPacket }
          : {}),
        unitRate: item.unitRate,
        ...(itemDeliveryCharge !== undefined
          ? { deliveryCharge: itemDeliveryCharge }
          : {}),
        amount: roundMoney(item.amount + (itemDeliveryCharge ?? 0)),
        createdAt: now,
      };
    });
  } else {
    udhariOrders = [
      {
        id: nextId("uord"),
        date: effectiveDate,
        customer: order.customer,
        productName: balanceNote,
        quantity: 1,
        unit: "pc",
        unitRate: balance,
        amount: balance,
        note: balanceNote,
        createdAt: now,
      },
    ];
  }

  const deliveredOrder: PreOrder = {
    ...order,
    items: order.items.map((item) => ({ ...item })),
    status: "delivered",
    deliveredDate: effectiveDate,
    balanceAmount: balance,
    balanceSettlementMode: "udhari",
    balanceUdhariOrderIds: udhariOrders.map((o) => o.id),
  };
  delete deliveredOrder.balanceLedgerEntryId;

  return {
    ok: true,
    order: deliveredOrder,
    deliveredDate: effectiveDate,
    balanceAmount: balance,
    udhariOrders,
  };
}

/** Compact human date label for UI rows and messages. */
export function formatPreOrderDateLabel(dateStr: string): string {
  return ISO_DATE_PATTERN.test(dateStr) ? formatShortDate(dateStr) : dateStr;
}
