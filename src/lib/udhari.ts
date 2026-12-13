import { formatINR, formatShortDate } from "@/lib/format";
import {
  type ProductItem,
  type ProductUnit,
  type UdhariCustomerSummary,
  type UdhariOrder,
  type UdhariPayment,
  type UdhariTimelineItem,
} from "@/types/ledger";

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export function normalizeCustomerKey(name: string): string {
  return name.trim().toLowerCase();
}

export function formatOrderQtyLabel(
  order: Pick<UdhariOrder, "quantity" | "unit" | "piecesPerPacket">
): string {
  if (order.unit === "pkt") {
    const qtyLabel = `${order.quantity} pkt`;
    if (order.piecesPerPacket && order.piecesPerPacket > 1) {
      return `${qtyLabel} (${order.quantity * order.piecesPerPacket} pcs)`;
    }
    return qtyLabel;
  }
  return order.quantity === 1 ? "1 pc" : `${order.quantity} pcs`;
}

export interface UdhariOrderAllocation {
  paidToward: number;
  remaining: number;
}

/**
 * Oldest-first allocation of a customer's payments onto their orders.
 *
 * Payments stay customer-level (no orderId link is stored), so the split is
 * derived: a payment joins a pool that drains the oldest unpaid order first,
 * and an order arriving later is paid from whatever pool is left — which is
 * exactly how an advance settles the next delivery. The pool is drained on
 * both event kinds, so the order of events cannot strand a payment.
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
  const queue: Array<{ orderId: string } & UdhariOrderAllocation> = [];
  let pool = 0;

  const drain = () => {
    for (const entry of queue) {
      if (pool <= 0) break;
      if (entry.remaining <= 0) continue;
      const applied = Math.min(entry.remaining, pool);
      entry.paidToward = roundMoney(entry.paidToward + applied);
      entry.remaining = roundMoney(entry.remaining - applied);
      pool = roundMoney(pool - applied);
    }
  };

  for (const ev of events) {
    if (ev.kind === "payment") {
      pool = roundMoney(pool + ev.payment.amount);
      drain();
      continue;
    }
    queue.push({
      orderId: ev.order.id,
      paidToward: 0,
      remaining: roundMoney(ev.order.amount),
    });
    drain();
  }

  for (const entry of queue) {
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

  return null;
}

export function buildCustomerWhatsAppBill(
  summary: UdhariCustomerSummary,
  scope: "cycle" | "all"
): string {
  const items =
    scope === "cycle"
      ? summary.timeline.slice(summary.currentCycleStartIndex)
      : summary.timeline;

  const lines: string[] = [];
  lines.push("*RASHMI PRODUCTS — उधारी हिशोब*");
  lines.push(`Customer: ${summary.customer}`);
  lines.push("");

  let scopeBilled = 0;
  let scopePaid = 0;

  for (const item of items) {
    if (item.kind === "order") {
      const o = item.order;
      scopeBilled = roundMoney(scopeBilled + o.amount);
      const qtyDetail =
        o.unit === "pkt" && o.piecesPerPacket && o.piecesPerPacket > 1
          ? `${o.quantity} pkt (${o.quantity * o.piecesPerPacket} pcs)`
          : `${o.quantity} ${o.unit}`;
      const rateDetail = o.unitRate > 0 ? ` × ${formatINR(o.unitRate)}` : "";
      lines.push(
        `• ${formatShortDate(o.date)}: ${qtyDetail} ${o.productName}${rateDetail} = ${formatINR(o.amount)}`
      );
    } else {
      const p = item.payment;
      scopePaid = roundMoney(scopePaid + p.amount);
      const modeLabel = p.mode === "upi" ? "GPay/UPI" : "Cash";
      const noteLabel = p.note ? ` — ${p.note}` : "";
      lines.push(
        `✓ ${formatShortDate(p.date)}: Paid ${formatINR(p.amount)} (${modeLabel})${noteLabel}`
      );
    }
  }

  lines.push("");
  lines.push(`Total Billed: ${formatINR(scopeBilled)}`);
  if (scopePaid > 0) {
    lines.push(`Paid: ${formatINR(scopePaid)}`);
  }
  if (scope === "cycle" && summary.currentCycleStartIndex > 0) {
    const prior = summary.timeline[summary.currentCycleStartIndex - 1];
    if (prior && prior.runningBalance < 0) {
      lines.push(
        `Prior Advance Credit: −${formatINR(Math.abs(prior.runningBalance))}`
      );
    }
  }

  if (summary.balance > 0) {
    lines.push(`*Balance Due: ${formatINR(summary.balance)}*`);
  } else if (summary.balance < 0) {
    lines.push(`*Advance Credit: ${formatINR(Math.abs(summary.balance))}*`);
  } else {
    lines.push("*Status: Fully Paid ✅*");
  }

  return lines.join("\n");
}

export function buildWhatsAppShareUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
