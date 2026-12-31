import { formatINR, parseISODate } from "@/lib/format";
import {
  type ProductItem,
  type ProductUnit,
  type UdhariBillCutoff,
  type UdhariCustomerSummary,
  type UdhariOrder,
  type UdhariPayment,
  type UdhariTimelineItem,
} from "@/types/ledger";

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Positive delivery charges are rounded to paise; 0/invalid/absent become `undefined`. */
export function normalizeDeliveryCharge(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  const rounded = roundMoney(value);
  return rounded > 0 ? rounded : undefined;
}

/** Full billed total of an order: quantity × rate + optional delivery charge. */
export function computeUdhariOrderAmount(
  quantity: number,
  unitRate: number,
  deliveryCharge?: number
): number {
  const q = Number.isFinite(quantity) ? quantity : 0;
  const r = Number.isFinite(unitRate) ? unitRate : 0;
  const d = normalizeDeliveryCharge(deliveryCharge) ?? 0;
  return roundMoney(q * r + d);
}

export function normalizeCustomerKey(name: string): string {
  return name.trim().toLowerCase();
}

export function formatOrderQtyLabel(
  order: Pick<UdhariOrder, "quantity" | "unit" | "piecesPerPacket">
): string {
  if (order.unit === "kg") {
    return `${order.quantity} kg`;
  }
  if (order.unit === "pkt") {
    const qtyLabel = `${order.quantity} pkt`;
    if (order.piecesPerPacket && order.piecesPerPacket > 1) {
      return `${qtyLabel} (${order.quantity * order.piecesPerPacket} pcs)`;
    }
    return qtyLabel;
  }
  return order.quantity === 1 ? "1 pc" : `${order.quantity} pcs`;
}

export type UdhariTimelineOrderItem = Extract<
  UdhariTimelineItem,
  { kind: "order" }
>;
export type UdhariTimelinePaymentItem = Extract<
  UdhariTimelineItem,
  { kind: "payment" }
>;

export interface UdhariOrderGroup {
  kind: "order-group";
  date: string;
  items: UdhariTimelineOrderItem[];
  totalAmount: number;
  totalPaidToward: number;
  totalRemaining: number;
  runningBalance: number;
}

export type UdhariGroupedTimelineEntry =
  | UdhariOrderGroup
  | { kind: "payment"; item: UdhariTimelinePaymentItem };

/**
 * Collapse consecutive same-day orders into one visual day group while keeping
 * the exact chronological order of payments. A payment never crosses an order
 * group: even a same-date payment splits the group so running balances and
 * `Settled` dividers stay exact.
 */
export function groupUdhariTimeline(
  timeline: UdhariTimelineItem[]
): UdhariGroupedTimelineEntry[] {
  const grouped: UdhariGroupedTimelineEntry[] = [];
  let current: UdhariOrderGroup | null = null;

  for (const entry of timeline) {
    if (entry.kind === "payment") {
      current = null;
      grouped.push({ kind: "payment", item: entry });
      continue;
    }

    if (current && current.date === entry.order.date) {
      current.items.push(entry);
      current.totalAmount = roundMoney(current.totalAmount + entry.order.amount);
      current.totalPaidToward = roundMoney(
        current.totalPaidToward + entry.paidToward
      );
      current.totalRemaining = roundMoney(
        current.totalRemaining + entry.remaining
      );
      current.runningBalance = entry.runningBalance;
      continue;
    }

    current = {
      kind: "order-group",
      date: entry.order.date,
      items: [entry],
      totalAmount: roundMoney(entry.order.amount),
      totalPaidToward: roundMoney(entry.paidToward),
      totalRemaining: roundMoney(entry.remaining),
      runningBalance: entry.runningBalance,
    };
    grouped.push(current);
  }

  return grouped;
}

export interface UdhariOrderAllocation {
  paidToward: number;
  remaining: number;
}

/**
 * Two-pass allocation of a customer's payments onto their orders.
 *
 * Pass 1 applies each payment tagged with `orderId` directly to that order
 * (an overpayment spills its overflow, and a payment pointing at a missing or
 * deleted order falls in full, into the shared oldest-first pool). Pass 2
 * drains that pool across all orders oldest-first. An untouched order stays
 * unpaid until money reaches it, and a targeted payment never double-allocates
 * an order already settled by another targeted payment.
 *
 * Only the per-order split is derived here; customer totals (billed, paid,
 * balance) are still computed from the events and are untouched by this.
 */
export function allocatePaymentsOldestFirst(
  events: ReadonlyArray<
    | { kind: "order"; order: UdhariOrder }
    | { kind: "payment"; payment: UdhariPayment }
  >
): Map<string, UdhariOrderAllocation> {
  const allocations = new Map<string, UdhariOrderAllocation>();
  const ordered: Array<{ orderId: string } & UdhariOrderAllocation> = [];
  const orderById = new Map<string, { orderId: string } & UdhariOrderAllocation>();

  for (const ev of events) {
    if (ev.kind !== "order") continue;
    const entry = {
      orderId: ev.order.id,
      paidToward: 0,
      remaining: roundMoney(ev.order.amount),
    };
    ordered.push(entry);
    orderById.set(entry.orderId, entry);
  }

  let fifoPool = 0;

  // Pass 1 — targeted payments settle the order they point at; overflow and
  // untargeted/dangling payments feed the FIFO pool.
  for (const ev of events) {
    if (ev.kind !== "payment") continue;
    const amount = roundMoney(ev.payment.amount);
    const rawOrderId =
      typeof ev.payment.orderId === "string" ? ev.payment.orderId.trim() : "";
    const target = rawOrderId ? orderById.get(rawOrderId) : undefined;
    if (target && target.remaining > 0) {
      const applied = Math.min(target.remaining, amount);
      target.paidToward = roundMoney(target.paidToward + applied);
      target.remaining = roundMoney(target.remaining - applied);
      fifoPool = roundMoney(fifoPool + roundMoney(amount - applied));
    } else {
      fifoPool = roundMoney(fifoPool + amount);
    }
  }

  // Pass 2 — oldest-first fallback for whatever remains in the pool.
  for (const entry of ordered) {
    if (fifoPool <= 0) break;
    if (entry.remaining <= 0) continue;
    const applied = Math.min(entry.remaining, fifoPool);
    entry.paidToward = roundMoney(entry.paidToward + applied);
    entry.remaining = roundMoney(entry.remaining - applied);
    fifoPool = roundMoney(fifoPool - applied);
  }

  for (const entry of ordered) {
    allocations.set(entry.orderId, {
      paidToward: entry.paidToward,
      remaining: entry.remaining,
    });
  }

  return allocations;
}

/**
 * An order can be shrunk only down to the money already allocated to it:
 * anything lower would leave a payment pointing at credit that never existed.
 */
export function canEditOrderToAmount(
  paidToward: number,
  newAmount: number
): boolean {
  if (!Number.isFinite(newAmount)) return false;
  return roundMoney(newAmount) >= roundMoney(paidToward);
}

/**
 * What renaming an order's customer is allowed to do. Payments are stored per
 * customer name, so moving one order away from a customer that has payments
 * would strand those payments as advance credit under the old name — and make
 * the moved order look unpaid. Only a customer whose whole Khata is this single
 * order can be renamed, and then its payments travel with it.
 */
export type CustomerRenamePlan =
  | { kind: "noop" }
  | { kind: "moveOrder" }
  | { kind: "moveOrderAndPayments"; paymentsToMove: UdhariPayment[] }
  | { kind: "reject" };

export function planCustomerRename(
  orders: UdhariOrder[],
  payments: UdhariPayment[],
  orderId: string,
  newCustomer: string
): CustomerRenamePlan {
  const order = orders.find((o) => o.id === orderId);
  if (!order) return { kind: "noop" };

  const oldKey = normalizeCustomerKey(order.customer);
  const newKey = normalizeCustomerKey(newCustomer);
  if (!oldKey || !newKey || oldKey === newKey) return { kind: "noop" };

  const customerPayments = payments.filter(
    (p) => normalizeCustomerKey(p.customer) === oldKey
  );
  if (customerPayments.length === 0) return { kind: "moveOrder" };

  const customerOrders = orders.filter(
    (o) => normalizeCustomerKey(o.customer) === oldKey
  );
  if (customerOrders.length === 1) {
    return { kind: "moveOrderAndPayments", paymentsToMove: customerPayments };
  }

  return { kind: "reject" };
}

export function computeUdhariCustomerSummaries(
  orders: UdhariOrder[],
  payments: UdhariPayment[],
  asOfDate?: string
): UdhariCustomerSummary[] {
  type GroupBucket = {
    customer: string;
    key: string;
    events: Array<
      | { kind: "order"; date: string; createdAt: string; order: UdhariOrder }
      | { kind: "payment"; date: string; createdAt: string; payment: UdhariPayment }
    >;
    orderCount: number;
    paymentCount: number;
    lastActivityDate: string;
  };

  const groups = new Map<string, GroupBucket>();

  const getOrCreateBucket = (rawName: string, date: string): GroupBucket => {
    const trimmed = rawName.trim();
    const key = normalizeCustomerKey(trimmed);
    const existing = groups.get(key);
    if (existing) {
      if (date > existing.lastActivityDate) {
        existing.lastActivityDate = date;
      }
      return existing;
    }
    const created: GroupBucket = {
      customer: trimmed,
      key,
      events: [],
      orderCount: 0,
      paymentCount: 0,
      lastActivityDate: date,
    };
    groups.set(key, created);
    return created;
  };

  for (const order of orders) {
    if (asOfDate && order.date > asOfDate) continue;
    const bucket = getOrCreateBucket(order.customer, order.date);
    bucket.orderCount += 1;
    bucket.events.push({
      kind: "order",
      date: order.date,
      createdAt: order.createdAt,
      order,
    });
  }

  for (const payment of payments) {
    if (asOfDate && payment.date > asOfDate) continue;
    const bucket = getOrCreateBucket(payment.customer, payment.date);
    bucket.paymentCount += 1;
    bucket.events.push({
      kind: "payment",
      date: payment.date,
      createdAt: payment.createdAt,
      payment,
    });
  }

  const summaries: UdhariCustomerSummary[] = [];

  for (const bucket of groups.values()) {
    bucket.events.sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      if (a.createdAt !== b.createdAt) return a.createdAt.localeCompare(b.createdAt);
      if (a.kind !== b.kind) return a.kind === "order" ? -1 : 1;
      return 0;
    });

    let totalBilled = 0;
    let totalPaid = 0;
    let runningBalance = 0;
    const timeline: UdhariTimelineItem[] = [];
    const allocations = allocatePaymentsOldestFirst(bucket.events);

    for (const ev of bucket.events) {
      if (ev.kind === "order") {
        totalBilled = roundMoney(totalBilled + ev.order.amount);
        runningBalance = roundMoney(runningBalance + ev.order.amount);
        const allocation = allocations.get(ev.order.id);
        timeline.push({
          kind: "order",
          order: ev.order,
          runningBalance,
          paidToward: allocation?.paidToward ?? 0,
          remaining: allocation?.remaining ?? roundMoney(ev.order.amount),
        });
      } else {
        totalPaid = roundMoney(totalPaid + ev.payment.amount);
        runningBalance = roundMoney(runningBalance - ev.payment.amount);
        timeline.push({
          kind: "payment",
          payment: ev.payment,
          runningBalance,
        });
      }
    }

    const balance = roundMoney(totalBilled - totalPaid);
    const status: UdhariCustomerSummary["status"] =
      balance > 0 ? "pending" : balance < 0 ? "advance" : "paid";

    let currentCycleStartIndex = 0;
    if (balance > 0) {
      let lastZeroIdx = -1;
      for (let i = 0; i < timeline.length; i += 1) {
        if (timeline[i].runningBalance <= 0) {
          lastZeroIdx = i;
        }
      }
      if (lastZeroIdx >= 0 && lastZeroIdx + 1 < timeline.length) {
        currentCycleStartIndex = lastZeroIdx + 1;
      }
    }

    summaries.push({
      customer: bucket.customer,
      key: bucket.key,
      totalBilled,
      totalPaid,
      balance,
      status,
      orderCount: bucket.orderCount,
      paymentCount: bucket.paymentCount,
      lastActivityDate: bucket.lastActivityDate,
      timeline,
      currentCycleStartIndex,
    });
  }

  const rank = { pending: 0, advance: 1, paid: 2 } as const;

  summaries.sort((a, b) => {
    if (rank[a.status] !== rank[b.status]) {
      return rank[a.status] - rank[b.status];
    }
    if (a.status === "pending") {
      return b.balance - a.balance || b.lastActivityDate.localeCompare(a.lastActivityDate);
    }
    return (
      b.lastActivityDate.localeCompare(a.lastActivityDate) ||
      a.customer.localeCompare(b.customer)
    );
  });

  return summaries;
}

export function computeUdhariTotals(summaries: UdhariCustomerSummary[]) {
  let totalPending = 0;
  let totalBilled = 0;
  let totalPaid = 0;
  let totalAdvance = 0;
  let pendingCustomerCount = 0;
  let paidCustomerCount = 0;
  let advanceCustomerCount = 0;
  let settledCustomerCount = 0;

  for (const s of summaries) {
    totalBilled = roundMoney(totalBilled + s.totalBilled);
    totalPaid = roundMoney(totalPaid + s.totalPaid);
    if (s.balance > 0) {
      totalPending = roundMoney(totalPending + s.balance);
      pendingCustomerCount += 1;
    } else if (s.balance < 0) {
      totalAdvance = roundMoney(totalAdvance + Math.abs(s.balance));
      paidCustomerCount += 1;
      advanceCustomerCount += 1;
    } else {
      paidCustomerCount += 1;
      settledCustomerCount += 1;
    }
  }

  return {
    totalPending,
    totalBilled,
    totalPaid,
    totalAdvance,
    pendingCustomerCount,
    paidCustomerCount,
    advanceCustomerCount,
    settledCustomerCount,
  };
}

export function getRememberedUnitRate(
  orders: UdhariOrder[],
  products: ProductItem[],
  customer: string,
  productId: string | undefined,
  unit: ProductUnit
): number | null {
  if (!productId) return null;

  const customerKey = normalizeCustomerKey(customer);
  if (customerKey) {
    for (let i = orders.length - 1; i >= 0; i -= 1) {
      const o = orders[i];
      if (
        normalizeCustomerKey(o.customer) === customerKey &&
        o.productId === productId &&
        o.unit === unit &&
        o.unitRate > 0
      ) {
        return o.unitRate;
      }
    }
  }

  for (let i = orders.length - 1; i >= 0; i -= 1) {
    const o = orders[i];
    if (o.productId === productId && o.unit === unit && o.unitRate > 0) {
      return o.unitRate;
    }
  }

  const product = products.find((p) => p.id === productId);
  if (!product) return null;
  if (unit === "pkt" && typeof product.defaultPacketRate === "number" && product.defaultPacketRate > 0) {
    return product.defaultPacketRate;
  }
  if (unit === "pc" && typeof product.defaultPieceRate === "number" && product.defaultPieceRate > 0) {
    return product.defaultPieceRate;
  }
  if (unit === "kg" && typeof product.defaultKgRate === "number" && product.defaultKgRate > 0) {
    return product.defaultKgRate;
  }

  return null;
}

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function normalizeUdhariBillCutoffs(
  raw: unknown
): Record<string, UdhariBillCutoff> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result: Record<string, UdhariBillCutoff> = {};
  for (const [rawKey, rawValue] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof rawKey !== "string") continue;
    const key = normalizeCustomerKey(rawKey);
    if (!key) continue;
    if (!rawValue || typeof rawValue !== "object" || Array.isArray(rawValue)) {
      continue;
    }
    const candidate = rawValue as Partial<UdhariBillCutoff>;
    const date = typeof candidate.date === "string" ? candidate.date.trim() : "";
    const createdAt =
      typeof candidate.createdAt === "string" ? candidate.createdAt.trim() : "";
    if (!ISO_DATE_PATTERN.test(date) || !createdAt) continue;
    result[key] = { date, createdAt };
  }
  return result;
}

/**
 * Strict shape check for an incoming sync payload: a plain object whose keys
 * are non-empty strings and whose values carry a `YYYY-MM-DD` date plus a
 * non-empty `createdAt`. An empty object is valid (it means "no cutoffs").
 */
export function isValidUdhariBillCutoffs(raw: unknown): boolean {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  for (const [rawKey, rawValue] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof rawKey !== "string" || rawKey.trim().length === 0) return false;
    if (!rawValue || typeof rawValue !== "object" || Array.isArray(rawValue)) {
      return false;
    }
    const candidate = rawValue as Partial<UdhariBillCutoff>;
    if (
      typeof candidate.date !== "string" ||
      !ISO_DATE_PATTERN.test(candidate.date)
    ) {
      return false;
    }
    if (
      typeof candidate.createdAt !== "string" ||
      candidate.createdAt.trim().length === 0
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Carry a customer's bill cutoff across a Khata rename. Returns the complete
 * next map, or `undefined` when there is nothing to move (no cutoff under the
 * old key, or the normalized keys match).
 */
export function moveUdhariBillCutoff(
  cutoffs: Record<string, UdhariBillCutoff> | null | undefined,
  oldCustomer: string,
  newCustomer: string
): Record<string, UdhariBillCutoff> | undefined {
  const current = normalizeUdhariBillCutoffs(cutoffs);
  const oldKey = normalizeCustomerKey(oldCustomer);
  const newKey = normalizeCustomerKey(newCustomer);
  if (!oldKey || !newKey || oldKey === newKey) return undefined;
  if (!(oldKey in current)) return undefined;

  const { [oldKey]: oldCutoff, ...rest } = current;
  // A cutoff already saved for the target name always wins over the old one.
  if (newKey in rest) return rest;
  return { ...rest, [newKey]: oldCutoff };
}

/** Last timeline event expressed as a `(date, createdAt)` cutoff position. */
export function getLatestTimelineCutoff(
  summary: UdhariCustomerSummary
): UdhariBillCutoff | null {
  const last = summary.timeline[summary.timeline.length - 1];
  if (!last) return null;
  if (last.kind === "order") {
    return { date: last.order.date, createdAt: last.order.createdAt };
  }
  return { date: last.payment.date, createdAt: last.payment.createdAt };
}

/**
 * Manual date cutoff covers every event on that day regardless of its
 * `createdAt` timestamp, by sorting after any real ISO timestamp.
 */
export function createManualDateCutoff(date: string): UdhariBillCutoff {
  return { date, createdAt: "9999-12-31T23:59:59.999Z" };
}

function isTimelineItemAtOrBeforeCutoff(
  item: UdhariTimelineItem,
  cutoff: UdhariBillCutoff
): boolean {
  const date = item.kind === "order" ? item.order.date : item.payment.date;
  const createdAt =
    item.kind === "order" ? item.order.createdAt : item.payment.createdAt;
  if (date < cutoff.date) return true;
  if (date > cutoff.date) return false;
  return createdAt <= cutoff.createdAt;
}

export interface UdhariBillCutoffBoundary {
  isActive: boolean;
  startIndex: number;
  previousBalance: number;
  cutoffDate: string | null;
}

/**
 * Resolve where a "bill sent till" cutoff splits the customer's timeline.
 *
 * A cutoff is inactive once it has been superseded: the account is settled,
 * a later cycle already starts after it (balance touched `<= 0` at/after the
 * cutoff), or there is nothing carried into the previous balance.
 */
export function resolveBillCutoffBoundary(
  summary: UdhariCustomerSummary,
  cutoff?: UdhariBillCutoff | null
): UdhariBillCutoffBoundary {
  if (!cutoff) {
    return {
      isActive: false,
      startIndex: summary.currentCycleStartIndex,
      previousBalance: 0,
      cutoffDate: null,
    };
  }

  let cutoffStartIndex = summary.timeline.length;
  for (let i = 0; i < summary.timeline.length; i += 1) {
    if (!isTimelineItemAtOrBeforeCutoff(summary.timeline[i], cutoff)) {
      cutoffStartIndex = i;
      break;
    }
  }

  const previousBalance =
    cutoffStartIndex > 0
      ? summary.timeline[cutoffStartIndex - 1].runningBalance
      : 0;

  const isActive =
    summary.status !== "paid" &&
    summary.balance !== 0 &&
    cutoffStartIndex > 0 &&
    cutoffStartIndex > summary.currentCycleStartIndex &&
    previousBalance !== 0;

  return {
    isActive,
    startIndex: cutoffStartIndex,
    previousBalance,
    cutoffDate: cutoff.date,
  };
}

const MARATHI_SHORT_MONTHS = [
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

function formatMarathiShortDate(dateStr: string): string {
  const dt = parseISODate(dateStr);
  return `${dt.getUTCDate()} ${MARATHI_SHORT_MONTHS[dt.getUTCMonth()]}`;
}

export function buildCustomerWhatsAppBill(
  summary: UdhariCustomerSummary,
  scope: "since-cutoff" | "cycle" | "all",
  cutoff?: UdhariBillCutoff | null
): string {
  const requestedBoundary =
    scope === "since-cutoff" ? resolveBillCutoffBoundary(summary, cutoff) : null;
  const activeBoundary =
    requestedBoundary && requestedBoundary.isActive ? requestedBoundary : null;
  const effectiveScope: "since-cutoff" | "cycle" | "all" =
    scope === "since-cutoff" && !activeBoundary ? "cycle" : scope;

  const items = activeBoundary
    ? summary.timeline.slice(activeBoundary.startIndex)
    : effectiveScope === "cycle"
      ? summary.timeline.slice(summary.currentCycleStartIndex)
      : summary.timeline;

  const lines: string[] = [];
  lines.push(`नमस्कार ${summary.customer} जी 🙏`);
  lines.push("तुमचा उधारीचा हिशोब खाली दिला आहे, कृपया पाहून घ्या.");
  lines.push("");
  lines.push("*राश्मी प्रोडक्ट्स*");
  lines.push("");

  let scopeBilled = 0;
  let scopePaid = 0;

  if (activeBoundary) {
    const cutoffDate = activeBoundary.cutoffDate
      ? formatMarathiShortDate(activeBoundary.cutoffDate)
      : "";
    if (activeBoundary.previousBalance < 0) {
      lines.push(
        `${cutoffDate}पर्यंतची आगाऊ जमा: −${formatINR(
          Math.abs(activeBoundary.previousBalance)
        )}`
      );
    } else {
      lines.push(
        `${cutoffDate}पर्यंतची बाकी: ${formatINR(
          activeBoundary.previousBalance
        )}`
      );
    }
    if (items.length === 0) {
      lines.push(`${cutoffDate}नंतर नवीन बिल नाही.`);
    } else {
      lines.push(`${cutoffDate}नंतरची नवीन बिले:`);
    }
  }

  for (const entry of groupUdhariTimeline(items)) {
    if (entry.kind === "order-group") {
      for (const item of entry.items) {
        const o = item.order;
        scopeBilled = roundMoney(scopeBilled + o.amount);
        const qtyDetail =
          o.unit === "kg"
            ? `${o.quantity} किलो`
            : o.unit === "pkt"
              ? o.piecesPerPacket && o.piecesPerPacket > 1
                ? `${o.quantity} पाकीट (${o.quantity * o.piecesPerPacket} नग)`
                : `${o.quantity} पाकीट`
              : `${o.quantity} नग`;
        const rateDetail = o.unitRate > 0 ? ` × ${formatINR(o.unitRate)}` : "";
        const delivery = normalizeDeliveryCharge(o.deliveryCharge);
        const deliveryDetail =
          delivery !== undefined ? ` + डिलिव्हरी ${formatINR(delivery)}` : "";
        const detail = `${qtyDetail}${rateDetail}${deliveryDetail} = ${formatINR(o.amount)}`;

        if (entry.items.length === 1) {
          lines.push(
            `• ${formatMarathiShortDate(o.date)} — ${o.productName}, ${detail}`
          );
        } else {
          if (item === entry.items[0]) {
            lines.push(
              `• ${formatMarathiShortDate(entry.date)} — एकूण ${formatINR(entry.totalAmount)}`
            );
          }
          lines.push(`   - ${o.productName}: ${detail}`);
        }
      }
    } else {
      const p = entry.item.payment;
      scopePaid = roundMoney(scopePaid + p.amount);
      const modeLabel = p.mode === "upi" ? "जीपे/यूपीआय" : "रोख";
      const noteLabel = p.note ? ` — ${p.note}` : "";
      lines.push(
        `• ${formatMarathiShortDate(p.date)} — ${formatINR(p.amount)} मिळाले (${modeLabel})${noteLabel}`
      );
    }
  }

  lines.push("");
  if (activeBoundary) {
    if (scopeBilled > 0) {
      lines.push(`नवीन बिल: ${formatINR(scopeBilled)}`);
    }
    if (scopePaid > 0) {
      lines.push(`जमा: ${formatINR(scopePaid)}`);
    }
  } else {
    lines.push(`एकूण बिल: ${formatINR(scopeBilled)}`);
    if (scopePaid > 0) {
      lines.push(`जमा: ${formatINR(scopePaid)}`);
    }
    if (effectiveScope === "cycle" && summary.currentCycleStartIndex > 0) {
      const prior = summary.timeline[summary.currentCycleStartIndex - 1];
      if (prior && prior.runningBalance < 0) {
        lines.push(
          `यापूर्वीची आगाऊ जमा: −${formatINR(Math.abs(prior.runningBalance))}`
        );
      }
    }
  }

  if (summary.balance > 0) {
    lines.push(
      activeBoundary
        ? `*एकूण बाकी: ${formatINR(summary.balance)}*`
        : `*बाकी रक्कम: ${formatINR(summary.balance)}*`
    );
  } else if (summary.balance < 0) {
    lines.push(
      `*तुमची ${formatINR(Math.abs(summary.balance))} आगाऊ रक्कम जमा आहे.*`
    );
  } else {
    lines.push("*हिशोब पूर्ण झाला ✅ काही बाकी नाही.*");
  }

  lines.push("");
  if (summary.balance > 0) {
    lines.push("कृपया रक्कम भरून द्या आणि कळवा. धन्यवाद! 🙏");
  } else {
    lines.push("धन्यवाद! 🙏");
  }
  lines.push("— राश्मी प्रोडक्ट्स");

  return lines.join("\n");
}

export function buildWhatsAppShareUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
