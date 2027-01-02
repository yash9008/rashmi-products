import {
  formatINR,
  formatMonthNameShort,
  getYearMonth,
  parseISODate,
} from "@/lib/format";
import {
  type ProductItem,
  type ProductUnit,
  type UdhariBillCutoff,
  type UdhariBillingCycle,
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

/**
 * Per-customer delivery branches stored inside the existing `UdhariOrder.note`
 * field (branch prefix `·` remainder), so no schema or sync change is needed.
 * Other customers have no branches and stay completely uncluttered.
 */
const YOJAK_BHIDE_BRANCHES: readonly string[] = [
  "Maruti Mandir",
  "Gokhale Naka",
  "Congress Bhavan",
];

export const DEFAULT_CUSTOMER_BRANCHES: Record<string, readonly string[]> = {
  "yojak bhide": YOJAK_BHIDE_BRANCHES,
  "yojak bhidhe": YOJAK_BHIDE_BRANCHES,
};

/** Configured branches for a customer in canonical order; `[]` when none. */
export function resolveCustomerBranches(customer: string): readonly string[] {
  const key = normalizeCustomerKey(customer);
  if (!key) return [];
  return DEFAULT_CUSTOMER_BRANCHES[key] ?? [];
}

/**
 * Canonical display name for a branch-configured customer. Known spelling
 * variants of Yojak Bhide collapse to `"Yojak Bhide"`; every other name is
 * returned trimmed and untouched.
 */
export function canonicalizeBranchCustomerName(name: string): string {
  const key = normalizeCustomerKey(name);
  if (key === "yojak bhide" || key === "yojak bhidhe") return "Yojak Bhide";
  return name.trim();
}

/**
 * Split a stored order note into its canonical branch label and the remaining
 * free-text note. Matches the whole note (`"Maruti Mandir"`) or a leading
 * `<branch> · `, `<branch> - `, or `<branch>: ` prefix case-insensitively.
 */
export function extractOrderBranch(
  note: string | undefined,
  branches: readonly string[]
): { branch: string | null; restNote: string } {
  const trimmed = (note ?? "").trim();
  if (!trimmed || branches.length === 0) {
    return { branch: null, restNote: trimmed };
  }
  const lower = trimmed.toLowerCase();
  const sorted = [...branches].sort((a, b) => b.length - a.length);
  for (const branch of sorted) {
    const bLower = branch.trim().toLowerCase();
    if (!bLower) continue;
    if (lower === bLower) {
      return { branch, restNote: "" };
    }
    for (const sep of [" · ", " - ", ": "]) {
      if (lower.startsWith(bLower + sep)) {
        return {
          branch,
          restNote: trimmed.slice(bLower.length + sep.length).trim(),
        };
      }
    }
  }
  return { branch: null, restNote: trimmed };
}

/**
 * Compose a branch label and an optional free-text note into the single
 * `UdhariOrder.note` string: `"<branch> · <restNote>"`, or whichever one is
 * present, or `undefined` when both are empty.
 */
export function composeOrderNoteWithBranch(
  branch: string | null | undefined,
  restNote: string | undefined
): string | undefined {
  const b = (branch ?? "").trim();
  const r = (restNote ?? "").trim();
  if (b && r) return `${b} · ${r}`;
  if (b) return b;
  if (r) return r;
  return undefined;
}

/**
 * All orders for `customer` on their latest order date, sorted by `createdAt`
 * ascending — the last delivery run, ready to repeat item-for-item.
 */
export function getCustomerLastDayOrders(
  orders: ReadonlyArray<UdhariOrder>,
  customer: string
): UdhariOrder[] {
  const key = normalizeCustomerKey(customer);
  if (!key) return [];
  let latestDate = "";
  for (const order of orders) {
    if (normalizeCustomerKey(order.customer) !== key) continue;
    if (!latestDate || order.date > latestDate) latestDate = order.date;
  }
  if (!latestDate) return [];
  return orders
    .filter(
      (order) =>
        normalizeCustomerKey(order.customer) === key &&
        order.date === latestDate
    )
    .sort((a, b) => (a.createdAt ?? "").localeCompare(b.createdAt ?? ""));
}

/**
 * Total billed amount per canonical branch for one customer on one date.
 * Branch labels come from the order note via `extractOrderBranch`; branches
 * with no orders (or a ₹0 total) on `date` are omitted.
 */
export function getLoggedBranchTotalsForDate(
  orders: ReadonlyArray<UdhariOrder>,
  customer: string,
  date: string
): Record<string, number> {
  const totals: Record<string, number> = {};
  const customerKey = normalizeCustomerKey(customer);
  const branches = resolveCustomerBranches(customer);
  if (!customerKey || !date || branches.length === 0) return totals;
  const canonicalCustomer = canonicalizeBranchCustomerName(customer);
  for (const order of orders) {
    if (order.date !== date) continue;
    if (canonicalizeBranchCustomerName(order.customer) !== canonicalCustomer) {
      continue;
    }
    const { branch } = extractOrderBranch(order.note, branches);
    if (!branch) continue;
    const amount = Number.isFinite(order.amount) ? order.amount : 0;
    totals[branch] = roundMoney((totals[branch] ?? 0) + amount);
  }
  const result: Record<string, number> = {};
  for (const [branch, total] of Object.entries(totals)) {
    if (total > 0) result[branch] = total;
  }
  return result;
}

/**
 * Next branch still unlogged in `loggedTotals`, searching forward from
 * `currentBranch` and wrapping around; falls back to the first unlogged
 * branch, then `branches[0] ?? null` when every branch is already logged.
 */
export function pickNextUnloggedBranch(
  branches: readonly string[],
  loggedTotals: Record<string, number>,
  currentBranch?: string | null
): string | null {
  if (branches.length === 0) return null;
  const isUnlogged = (branch: string) =>
    !((loggedTotals[branch] ?? 0) > 0);
  const currentIndex = currentBranch ? branches.indexOf(currentBranch) : -1;
  if (currentIndex >= 0) {
    for (let offset = 1; offset <= branches.length; offset += 1) {
      const candidate = branches[(currentIndex + offset) % branches.length];
      if (isUnlogged(candidate)) return candidate;
    }
    return branches[0];
  }
  for (const branch of branches) {
    if (isUnlogged(branch)) return branch;
  }
  return branches[0] ?? null;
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

function formatCompactQtyLabel(quantity: number, unit: ProductUnit): string {
  const qty = Math.round(quantity * 1000) / 1000;
  if (unit === "kg") return `${qty} kg`;
  if (unit === "pkt") return `${qty} pkt`;
  return qty === 1 ? "1 pc" : `${qty} pcs`;
}

/**
 * Compact single-order label for expanded rows: `10 pkt Puranpoli`,
 * `5 pcs Modak`, `1 kg Shakarpali` — no `(20 pcs)` parenthetical noise.
 * Amount-only (zero quantity) orders fall back to the product name alone.
 */
export function formatCompactOrderItemLabel(
  order: Pick<UdhariOrder, "quantity" | "unit" | "productName">
): string {
  const name = (order.productName ?? "").trim();
  const qty = Number.isFinite(order.quantity) ? order.quantity : 0;
  if (qty <= 0) return name || "Item";
  const qtyLabel = formatCompactQtyLabel(qty, order.unit);
  return name ? `${qtyLabel} ${name}` : qtyLabel;
}

function buildCompactItemSummary(orders: readonly UdhariOrder[]): string {
  type ItemBucket = {
    productName: string;
    unit: ProductUnit;
    quantity: number;
    hasQuantity: boolean;
  };
  const buckets = new Map<string, ItemBucket>();
  let totalDelivery = 0;

  for (const order of orders) {
    const name = (order.productName ?? "").trim();
    const unit: ProductUnit =
      order.unit === "kg" || order.unit === "pc" ? order.unit : "pkt";
    const rawQty = Number.isFinite(order.quantity) ? order.quantity : 0;
    const key = `${unit}::${name}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        productName: name || "Item",
        unit,
        quantity: 0,
        hasQuantity: false,
      };
      buckets.set(key, bucket);
    }
    if (rawQty > 0) {
      bucket.quantity = Math.round((bucket.quantity + rawQty) * 1000) / 1000;
      bucket.hasQuantity = true;
    }
    const delivery = normalizeDeliveryCharge(order.deliveryCharge);
    if (delivery !== undefined) {
      totalDelivery = roundMoney(totalDelivery + delivery);
    }
  }

  const parts: string[] = [];
  for (const bucket of buckets.values()) {
    if (!bucket.hasQuantity || bucket.quantity <= 0) {
      parts.push(bucket.productName);
    } else {
      parts.push(
        `${formatCompactQtyLabel(bucket.quantity, bucket.unit)} ${bucket.productName}`
      );
    }
  }
  if (totalDelivery > 0) {
    parts.push(`+${formatINR(totalDelivery)} delivery`);
  }
  return parts.join(" · ");
}

export interface UdhariDayBranchGroup {
  branch: string | null;
  label: string;
  totalAmount: number;
  itemSummary: string;
  orders: UdhariOrder[];
}

export interface UdhariDayCustomerGroup {
  customerKey: string;
  customer: string;
  totalAmount: number;
  orders: UdhariOrder[];
  itemSummary: string;
  hasBranches: boolean;
  branches: UdhariDayBranchGroup[];
}

/**
 * Collapse a day's Udhari orders into one row per canonical customer, in
 * first-seen order. Orders for a branch-configured customer are split into
 * canonical branch buckets (with a trailing `General` bucket for untagged
 * orders); every bucket carries its own rounded total and combined summary.
 */
export function groupDayUdhariOrders(
  orders: readonly UdhariOrder[]
): UdhariDayCustomerGroup[] {
  const buckets = new Map<
    string,
    { customerKey: string; customer: string; orders: UdhariOrder[] }
  >();

  for (const order of orders) {
    const customer = canonicalizeBranchCustomerName(order.customer ?? "");
    const customerKey = normalizeCustomerKey(customer);
    let bucket = buckets.get(customerKey);
    if (!bucket) {
      bucket = { customerKey, customer, orders: [] };
      buckets.set(customerKey, bucket);
    }
    bucket.orders.push(order);
  }

  const sumAmounts = (list: readonly UdhariOrder[]) =>
    list.reduce(
      (sum, o) => roundMoney(sum + (Number.isFinite(o.amount) ? o.amount : 0)),
      0
    );

  const groups: UdhariDayCustomerGroup[] = [];
  for (const bucket of buckets.values()) {
    const configuredBranches = resolveCustomerBranches(bucket.customer);
    const tagged = bucket.orders.map((order) => ({
      order,
      branch: extractOrderBranch(order.note, configuredBranches).branch,
    }));
    const hasBranches =
      configuredBranches.length > 0 &&
      tagged.some((entry) => entry.branch !== null);

    const branches: UdhariDayBranchGroup[] = [];
    if (hasBranches) {
      for (const branch of configuredBranches) {
        const branchOrders = tagged
          .filter((entry) => entry.branch === branch)
          .map((entry) => entry.order);
        if (branchOrders.length === 0) continue;
        branches.push({
          branch,
          label: branch,
          totalAmount: sumAmounts(branchOrders),
          itemSummary: buildCompactItemSummary(branchOrders),
          orders: branchOrders,
        });
      }
      const generalOrders = tagged
        .filter((entry) => entry.branch === null)
        .map((entry) => entry.order);
      if (generalOrders.length > 0) {
        branches.push({
          branch: null,
          label: "General",
          totalAmount: sumAmounts(generalOrders),
          itemSummary: buildCompactItemSummary(generalOrders),
          orders: generalOrders,
        });
      }
    }

    groups.push({
      customerKey: bucket.customerKey,
      customer: bucket.customer,
      totalAmount: sumAmounts(bucket.orders),
      orders: bucket.orders,
      itemSummary: buildCompactItemSummary(bucket.orders),
      hasBranches,
      branches,
    });
  }

  return groups;
}

export interface RecurringUdhariQuickPickOptions {
  udhariOrders?: UdhariOrder[];
  udhariBillingCycles?: Record<string, UdhariBillingCycle>;
  excludeNames?: string[];
  limit?: number;
}

function formatSeededCustomerName(rawKey: string): string {
  const trimmed = rawKey.trim();
  if (!trimmed) return "";
  const canonical = canonicalizeBranchCustomerName(trimmed);
  // Keys stored by `normalizeCustomerKey` lose casing; restore readable Title
  // Case for plain lowercase ASCII names while leaving mixed/Devanagari alone.
  if (canonical !== canonical.toLowerCase()) return canonical;
  return canonical
    .split(/\s+/)
    .map((word) => {
      const chars = Array.from(word);
      if (chars.length === 0) return word;
      return `${chars[0].toLocaleUpperCase()}${chars.slice(1).join("")}`;
    })
    .join(" ");
}

/**
 * Recurring Udhari customers offered as `● <Shop> Udhari` quick picks in Add
 * Income: derived from actual Udhari orders plus monthly-billed customers and
 * a standing `Yojak Bhide` seed, never duplicating a Cash quick-pick shop.
 */
export function getRecurringUdhariQuickPicks(
  options: RecurringUdhariQuickPickOptions = {}
): string[] {
  const {
    udhariOrders = [],
    udhariBillingCycles,
    excludeNames = [],
  } = options;
  const rawLimit = options.limit;
  const limit =
    typeof rawLimit === "number" && Number.isFinite(rawLimit)
      ? Math.max(0, Math.floor(rawLimit))
      : 5;
  if (limit === 0) return [];

  const excludedKeys = new Set<string>();
  for (const name of excludeNames) {
    const rawKey = normalizeCustomerKey(name);
    if (rawKey) excludedKeys.add(rawKey);
    const canonicalKey = normalizeCustomerKey(
      canonicalizeBranchCustomerName(name)
    );
    if (canonicalKey) excludedKeys.add(canonicalKey);
  }

  type Candidate = {
    key: string;
    customer: string;
    orderCount: number;
    lastDate: string;
    lastCreatedAt: string;
    hasOrders: boolean;
  };
  const candidates = new Map<string, Candidate>();

  for (const order of udhariOrders) {
    const customer = canonicalizeBranchCustomerName(order.customer ?? "");
    const key = normalizeCustomerKey(customer);
    if (!key) continue;
    const date = typeof order.date === "string" ? order.date : "";
    const createdAt =
      typeof order.createdAt === "string" ? order.createdAt : "";
    const existing = candidates.get(key);
    if (!existing) {
      candidates.set(key, {
        key,
        customer,
        orderCount: 1,
        lastDate: date,
        lastCreatedAt: createdAt,
        hasOrders: true,
      });
      continue;
    }
    existing.orderCount += 1;
    if (!existing.customer && customer) existing.customer = customer;
    if (
      date > existing.lastDate ||
      (date === existing.lastDate && createdAt > existing.lastCreatedAt)
    ) {
      existing.lastDate = date;
      existing.lastCreatedAt = createdAt;
    }
  }

  const seedCustomer = (rawName: string, forceCanonical = false) => {
    const display = forceCanonical
      ? canonicalizeBranchCustomerName(rawName)
      : formatSeededCustomerName(rawName);
    const key = normalizeCustomerKey(display);
    if (!key || candidates.has(key)) return;
    candidates.set(key, {
      key,
      customer: display,
      orderCount: 0,
      lastDate: "",
      lastCreatedAt: "",
      hasOrders: false,
    });
  };

  if (udhariBillingCycles) {
    for (const [rawKey, cycle] of Object.entries(udhariBillingCycles)) {
      if (cycle !== "monthly") continue;
      seedCustomer(rawKey);
    }
  }
  seedCustomer("Yojak Bhide", true);

  const list = Array.from(candidates.values()).filter(
    (candidate) => !excludedKeys.has(candidate.key)
  );

  list.sort((a, b) => {
    if (a.hasOrders !== b.hasOrders) return a.hasOrders ? -1 : 1;
    if (a.hasOrders && b.hasOrders) {
      if (a.lastDate !== b.lastDate) {
        return b.lastDate.localeCompare(a.lastDate);
      }
      if (a.orderCount !== b.orderCount) {
        return b.orderCount - a.orderCount;
      }
      return a.customer.localeCompare(b.customer);
    }
    return a.customer.localeCompare(b.customer);
  });

  return list.slice(0, limit).map((candidate) => candidate.customer);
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

export interface UdhariMonthGroup {
  /** `YYYY-MM` bucket key. */
  monthKey: string;
  entries: UdhariGroupedTimelineEntry[];
  /** Distinct order dates in this month (day-card count). */
  orderDaysCount: number;
  /** Sum of order amounts dated in this month. */
  totalBilled: number;
  /** Sum of payments received in this month. */
  totalPaid: number;
  /** Sum of FIFO-allocated remaining balance on this month's orders. */
  totalRemaining: number;
  /** True when the month has billed orders and every one is settled. */
  isFullySettled: boolean;
}

/**
 * Bucket a grouped timeline into chronological month sections. `totalRemaining`
 * uses the per-order FIFO allocation already on each entry, so a payment in a
 * later month that settles an earlier month marks that earlier month fully
 * settled (never double-counting the payment across months).
 */
export function groupUdhariTimelineByMonth(
  grouped: UdhariGroupedTimelineEntry[]
): UdhariMonthGroup[] {
  const buckets: UdhariMonthGroup[] = [];
  const byKey = new Map<string, UdhariMonthGroup>();
  const orderDatesByKey = new Map<string, Set<string>>();

  for (const entry of grouped) {
    const date =
      entry.kind === "order-group" ? entry.date : entry.item.payment.date;
    const monthKey = date.slice(0, 7);
    let bucket = byKey.get(monthKey);
    if (!bucket) {
      bucket = {
        monthKey,
        entries: [],
        orderDaysCount: 0,
        totalBilled: 0,
        totalPaid: 0,
        totalRemaining: 0,
        isFullySettled: false,
      };
      byKey.set(monthKey, bucket);
      buckets.push(bucket);
      orderDatesByKey.set(monthKey, new Set());
    }
    bucket.entries.push(entry);
    if (entry.kind === "order-group") {
      bucket.totalBilled = roundMoney(bucket.totalBilled + entry.totalAmount);
      bucket.totalRemaining = roundMoney(
        bucket.totalRemaining + entry.totalRemaining
      );
      orderDatesByKey.get(monthKey)!.add(entry.date);
    } else {
      bucket.totalPaid = roundMoney(
        bucket.totalPaid + entry.item.payment.amount
      );
    }
  }

  for (const bucket of buckets) {
    bucket.orderDaysCount =
      orderDatesByKey.get(bucket.monthKey)?.size ?? 0;
    bucket.isFullySettled =
      bucket.totalBilled > 0 && bucket.totalRemaining <= 0;
  }

  return buckets;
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

export interface UdhariPaymentMonthAttribution {
  paymentId: string;
  /** Chronological oldest-first months settled by this payment (`amount > 0`). */
  months: Array<{ yearMonth: string; amount: number }>;
  /** Unallocated excess remaining on this payment once every order is settled. */
  advanceAmount: number;
}

/**
 * Live, read-only month attribution for each Udhari payment, derived with the
 * exact same two-pass (targeted `orderId` → chronological FIFO) semantics as
 * `allocatePaymentsOldestFirst`. Money is tracked in integer paise so for every
 * order the attributed sum matches `paidToward`, and for every payment
 * `sum(months) + advanceAmount` equals its rounded amount exactly.
 */
export function computeUdhariPaymentMonthAttributions(
  orders: UdhariOrder[],
  payments: UdhariPayment[]
): Map<string, UdhariPaymentMonthAttribution> {
  type CustomerEvent =
    | { kind: "order"; date: string; createdAt: string; order: UdhariOrder }
    | {
        kind: "payment";
        date: string;
        createdAt: string;
        payment: UdhariPayment;
      };
  type OrderState = {
    orderId: string;
    yearMonth: string;
    remainingPaise: number;
  };

  const eventsByCustomer = new Map<string, CustomerEvent[]>();
  const pushEvent = (customer: string, event: CustomerEvent) => {
    const key = normalizeCustomerKey(customer ?? "");
    const list = eventsByCustomer.get(key);
    if (list) list.push(event);
    else eventsByCustomer.set(key, [event]);
  };

  for (const order of orders) {
    pushEvent(order.customer, {
      kind: "order",
      date: order.date,
      createdAt: order.createdAt,
      order,
    });
  }
  for (const payment of payments) {
    pushEvent(payment.customer, {
      kind: "payment",
      date: payment.date,
      createdAt: payment.createdAt,
      payment,
    });
  }

  const paymentMonths = new Map<string, Map<string, number>>();
  const paymentAdvancePaise = new Map<string, number>();
  const ensurePayment = (paymentId: string) => {
    if (!paymentMonths.has(paymentId)) {
      paymentMonths.set(paymentId, new Map());
    }
  };
  const addMonthPaise = (
    paymentId: string,
    yearMonth: string,
    amountPaise: number
  ) => {
    if (amountPaise <= 0) return;
    const months = paymentMonths.get(paymentId)!;
    months.set(yearMonth, (months.get(yearMonth) ?? 0) + amountPaise);
  };

  for (const events of eventsByCustomer.values()) {
    // Same chronological order as `computeUdhariCustomerSummaries`:
    // (date, createdAt, orders-before-payments), stable for ties.
    events.sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      if (a.createdAt !== b.createdAt) {
        return a.createdAt.localeCompare(b.createdAt);
      }
      if (a.kind !== b.kind) return a.kind === "order" ? -1 : 1;
      return 0;
    });

    const ordered: OrderState[] = [];
    const orderById = new Map<string, OrderState>();
    for (const event of events) {
      if (event.kind !== "order") continue;
      const state: OrderState = {
        orderId: event.order.id,
        yearMonth:
          typeof event.order.date === "string"
            ? event.order.date.slice(0, 7)
            : "",
        remainingPaise: toPaise(event.order.amount),
      };
      ordered.push(state);
      orderById.set(state.orderId, state);
    }

    // Pass 1 — targeted payments settle their order; leftovers and untargeted
    // or dangling payments join the FIFO queue in chronological order.
    const fifoQueue: Array<{ paymentId: string; remainingPaise: number }> = [];
    for (const event of events) {
      if (event.kind !== "payment") continue;
      const payment = event.payment;
      ensurePayment(payment.id);
      let remainingPaise = toPaise(payment.amount);
      const rawOrderId =
        typeof payment.orderId === "string" ? payment.orderId.trim() : "";
      const target = rawOrderId ? orderById.get(rawOrderId) : undefined;
      if (target && target.remainingPaise > 0) {
        const appliedPaise = Math.min(target.remainingPaise, remainingPaise);
        if (appliedPaise > 0) {
          target.remainingPaise -= appliedPaise;
          remainingPaise -= appliedPaise;
          addMonthPaise(payment.id, target.yearMonth, appliedPaise);
        }
      }
      if (remainingPaise > 0) {
        fifoQueue.push({ paymentId: payment.id, remainingPaise });
      }
    }

    // Pass 2 — drain the queue oldest-first; whatever survives is advance.
    for (const item of fifoQueue) {
      let remainingPaise = item.remainingPaise;
      for (const order of ordered) {
        if (remainingPaise <= 0) break;
        if (order.remainingPaise <= 0) continue;
        const appliedPaise = Math.min(order.remainingPaise, remainingPaise);
        if (appliedPaise <= 0) continue;
        order.remainingPaise -= appliedPaise;
        remainingPaise -= appliedPaise;
        addMonthPaise(item.paymentId, order.yearMonth, appliedPaise);
      }
      if (remainingPaise > 0) {
        paymentAdvancePaise.set(
          item.paymentId,
          (paymentAdvancePaise.get(item.paymentId) ?? 0) + remainingPaise
        );
      }
    }
  }

  const result = new Map<string, UdhariPaymentMonthAttribution>();
  for (const [paymentId, monthsMap] of paymentMonths) {
    const months = Array.from(monthsMap.entries())
      .filter(([, paise]) => paise > 0)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([yearMonth, paise]) => ({
        yearMonth,
        amount: paise / 100,
      }));
    result.set(paymentId, {
      paymentId,
      months,
      advanceAmount: (paymentAdvancePaise.get(paymentId) ?? 0) / 100,
    });
  }
  return result;
}

export interface UdhariPaymentCashbookCue {
  label: string;
  isPriorMonth: boolean;
  extraNote?: string;
}

/**
 * Cashbook row cue replacing boilerplate `"Udhari payment"` text with the
 * settled month(s) and any user note. Returns `null` when the payment has no
 * live attribution so the caller can fall back to the stored note.
 */
export function formatUdhariPaymentCashbookCue(
  attribution: UdhariPaymentMonthAttribution | undefined,
  entryDate: string,
  rawNote?: string
): UdhariPaymentCashbookCue | null {
  if (!attribution) return null;

  const trimmedNote = (rawNote ?? "").trim();
  let extraNote: string | undefined;
  if (trimmedNote && trimmedNote.toLowerCase() !== "udhari payment") {
    if (trimmedNote.toLowerCase().startsWith("udhari · ")) {
      extraNote =
        trimmedNote.slice("Udhari · ".length).trim() || undefined;
    } else {
      extraNote = trimmedNote;
    }
  }

  const months = attribution.months.filter((month) => month.amount > 0);
  const shortNames = months.map((month) =>
    formatMonthNameShort(month.yearMonth)
  );
  const hasYearCollision = new Set(shortNames).size < shortNames.length;
  const monthLabels = months.map((month, index) =>
    hasYearCollision
      ? `${shortNames[index]} '${month.yearMonth.slice(2, 4)}`
      : shortNames[index]
  );

  const hasAdvance = attribution.advanceAmount > 0;
  const advanceClause = hasAdvance
    ? ` · ${formatINR(attribution.advanceAmount)} advance`
    : "";

  let label: string;
  if (monthLabels.length === 0) {
    label = "Udhari advance";
  } else if (monthLabels.length === 1) {
    label = hasAdvance
      ? `For ${monthLabels[0]}${advanceClause}`
      : `For ${monthLabels[0]} Udhari`;
  } else if (monthLabels.length === 2) {
    label = hasAdvance
      ? `For ${monthLabels[0]} & ${monthLabels[1]}${advanceClause}`
      : `For ${monthLabels[0]} & ${monthLabels[1]} Udhari`;
  } else if (monthLabels.length === 3) {
    label = hasAdvance
      ? `For ${monthLabels[0]}, ${monthLabels[1]} & ${monthLabels[2]}${advanceClause}`
      : `For ${monthLabels[0]}, ${monthLabels[1]} & ${monthLabels[2]} Udhari`;
  } else {
    label = `For ${monthLabels[0]}–${monthLabels[monthLabels.length - 1]} Udhari (${monthLabels.length} mos)${advanceClause}`;
  }

  const entryYearMonth = getYearMonth(entryDate);
  const isPriorMonth = months.some(
    (month) => month.yearMonth < entryYearMonth
  );

  return { label, isPriorMonth, extraNote };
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

function toPaise(value: number): number {
  return Math.round((Number.isFinite(value) ? value : 0) * 100);
}

export interface UdhariCustomerMonthEntry {
  yearMonth: string;
  billed: number;
  cleared: number;
  unpaid: number;
  orderCount: number;
}

export interface UdhariCustomerCohort {
  customerKey: string;
  months: UdhariCustomerMonthEntry[];
  byMonth: Record<string, UdhariCustomerMonthEntry>;
  priorUnpaid: number;
  currentMonthUnpaid: number;
}

export interface UdhariMonthCohort {
  yearMonth: string;
  label: string;
  shortMonth: string;
  billed: number;
  cleared: number;
  unpaid: number;
  clearedPercent: number;
  pendingCustomerCount: number;
  clearedCustomerCount: number;
  orderCount: number;
  isPrior: boolean;
  isCurrent: boolean;
}

export interface UdhariMonthCohortSummary {
  months: UdhariMonthCohort[];
  byCustomer: Record<string, UdhariCustomerCohort>;
  priorMonthsUnpaid: number;
  priorMonthsCustomerCount: number;
  /** Distinct `YYYY-MM` prior months that still have unpaid orders, oldest-first. */
  priorMonthLabels: string[];
  currentMonthUnpaid: number;
  currentMonthBilled: number;
  currentMonthCustomerCount: number;
  visiblePillMonths: UdhariMonthCohort[];
}

/**
 * Month-by-month Udhari cohorts derived from the existing per-customer
 * summaries (each order item already carries hybrid order-linked + FIFO
 * `paidToward` and `remaining`). Per customer, per month and globally,
 * `billed − cleared === unpaid` holds exactly in paise.
 */
export function computeUdhariMonthCohorts(
  summaries: UdhariCustomerSummary[],
  currentYearMonth: string,
  selectedMonthKey?: string | null
): UdhariMonthCohortSummary {
  type PaiseBucket = {
    billedPaise: number;
    clearedPaise: number;
    orderCount: number;
  };
  type MonthAgg = {
    yearMonth: string;
    billedPaise: number;
    clearedPaise: number;
    unpaidPaise: number;
    pendingCustomers: number;
    clearedCustomers: number;
    orderCount: number;
  };

  const byCustomer: Record<string, UdhariCustomerCohort> = {};
  const monthAggs = new Map<string, MonthAgg>();

  for (const summary of summaries) {
    const customerMonths = new Map<string, PaiseBucket>();
    for (const item of summary.timeline) {
      if (item.kind !== "order") continue;
      const yearMonth = item.order.date.slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(yearMonth)) continue;
      let bucket = customerMonths.get(yearMonth);
      if (!bucket) {
        bucket = { billedPaise: 0, clearedPaise: 0, orderCount: 0 };
        customerMonths.set(yearMonth, bucket);
      }
      bucket.billedPaise += toPaise(item.order.amount);
      bucket.clearedPaise += toPaise(item.paidToward);
      bucket.orderCount += 1;
    }

    const months: UdhariCustomerMonthEntry[] = [];
    const byMonth: Record<string, UdhariCustomerMonthEntry> = {};
    let priorUnpaidPaise = 0;
    let currentUnpaidPaise = 0;

    for (const [yearMonth, bucket] of Array.from(customerMonths.entries()).sort(
      ([a], [b]) => a.localeCompare(b)
    )) {
      // Per-order allocation guarantees paidToward + remaining === amount, so
      // deriving unpaid from the paise difference keeps the invariant exact.
      const unpaidPaise = bucket.billedPaise - bucket.clearedPaise;
      const entry: UdhariCustomerMonthEntry = {
        yearMonth,
        billed: bucket.billedPaise / 100,
        cleared: bucket.clearedPaise / 100,
        unpaid: unpaidPaise / 100,
        orderCount: bucket.orderCount,
      };
      months.push(entry);
      byMonth[yearMonth] = entry;

      if (yearMonth < currentYearMonth) {
        priorUnpaidPaise += unpaidPaise;
      } else if (yearMonth === currentYearMonth) {
        currentUnpaidPaise += unpaidPaise;
      }

      let agg = monthAggs.get(yearMonth);
      if (!agg) {
        agg = {
          yearMonth,
          billedPaise: 0,
          clearedPaise: 0,
          unpaidPaise: 0,
          pendingCustomers: 0,
          clearedCustomers: 0,
          orderCount: 0,
        };
        monthAggs.set(yearMonth, agg);
      }
      agg.billedPaise += bucket.billedPaise;
      agg.clearedPaise += bucket.clearedPaise;
      agg.unpaidPaise += unpaidPaise;
      agg.orderCount += bucket.orderCount;
      if (unpaidPaise > 0) {
        agg.pendingCustomers += 1;
      } else if (bucket.billedPaise > 0) {
        agg.clearedCustomers += 1;
      }
    }

    byCustomer[summary.key] = {
      customerKey: summary.key,
      months,
      byMonth,
      priorUnpaid: priorUnpaidPaise / 100,
      currentMonthUnpaid: currentUnpaidPaise / 100,
    };
  }

  const months: UdhariMonthCohort[] = Array.from(monthAggs.values())
    .sort((a, b) => a.yearMonth.localeCompare(b.yearMonth))
    .map((agg) => {
      const billed = agg.billedPaise / 100;
      const cleared = agg.clearedPaise / 100;
      const unpaid = agg.unpaidPaise / 100;
      const clearedPercent =
        billed > 0
          ? Math.min(100, Math.max(0, Math.round((cleared / billed) * 100)))
          : 0;
      return {
        yearMonth: agg.yearMonth,
        label: formatUdhariMonthLabel(agg.yearMonth),
        shortMonth: formatMonthNameShort(agg.yearMonth),
        billed,
        cleared,
        unpaid,
        clearedPercent,
        pendingCustomerCount: agg.pendingCustomers,
        clearedCustomerCount: agg.clearedCustomers,
        orderCount: agg.orderCount,
        isPrior: agg.yearMonth < currentYearMonth,
        isCurrent: agg.yearMonth === currentYearMonth,
      };
    });

  let priorMonthsUnpaid = 0;
  const priorMonthLabels: string[] = [];
  let currentMonthUnpaid = 0;
  let currentMonthBilled = 0;
  for (const month of months) {
    if (month.isPrior) {
      priorMonthsUnpaid = roundMoney(priorMonthsUnpaid + month.unpaid);
      if (month.unpaid > 0) priorMonthLabels.push(month.yearMonth);
    } else if (month.isCurrent) {
      currentMonthUnpaid = month.unpaid;
      currentMonthBilled = month.billed;
    }
  }

  const priorMonthsCustomerCount = Object.values(byCustomer).filter(
    (cohort) => cohort.priorUnpaid > 0
  ).length;
  // Live aging head-count for the current month: customers still owing any
  // part of what was billed this month.
  const currentMonthCustomerCount = Object.values(byCustomer).filter(
    (cohort) => cohort.currentMonthUnpaid > 0
  ).length;

  const visibleKeys = new Set<string>();
  for (const month of months) {
    if (month.unpaid > 0) visibleKeys.add(month.yearMonth);
  }
  if (months.some((month) => month.yearMonth === currentYearMonth)) {
    visibleKeys.add(currentYearMonth);
  }
  if (
    selectedMonthKey &&
    months.some((month) => month.yearMonth === selectedMonthKey)
  ) {
    visibleKeys.add(selectedMonthKey);
  }
  const visiblePillMonths = months.filter((month) =>
    visibleKeys.has(month.yearMonth)
  );

  return {
    months,
    byCustomer,
    priorMonthsUnpaid,
    priorMonthsCustomerCount,
    priorMonthLabels,
    currentMonthUnpaid,
    currentMonthBilled,
    currentMonthCustomerCount,
    visiblePillMonths,
  };
}

export type UdhariCustomerViewTab = "pending" | "cleared";

export interface UdhariCustomerViewOptions {
  monthKey: string | null;
  tab: UdhariCustomerViewTab;
  search: string;
}

export interface UdhariCustomerViewResult {
  items: UdhariCustomerSummary[];
  pendingCount: number;
  clearedCount: number;
  isCrossTabSearch: boolean;
}

/**
 * Filter + sort customers for the active month scope and `Pending | Cleared`
 * tab. A non-empty search scans BOTH tabs within the active scope (by
 * customer name or ordered product name), returning matches from the active
 * tab first and setting `isCrossTabSearch` when the opposite tab also matched.
 */
export function filterUdhariCustomersForView(
  summaries: UdhariCustomerSummary[],
  cohorts: UdhariMonthCohortSummary,
  { monthKey, tab, search }: UdhariCustomerViewOptions
): UdhariCustomerViewResult {
  type ScopedCustomer = {
    summary: UdhariCustomerSummary;
    monthUnpaid: number;
    pending: boolean;
  };

  const scoped: ScopedCustomer[] = [];
  if (monthKey) {
    for (const summary of summaries) {
      const entry = cohorts.byCustomer[summary.key]?.byMonth[monthKey];
      if (!entry || entry.billed <= 0) continue;
      scoped.push({
        summary,
        monthUnpaid: entry.unpaid,
        pending: entry.unpaid > 0,
      });
    }
  } else {
    for (const summary of summaries) {
      scoped.push({
        summary,
        monthUnpaid: summary.balance,
        pending: summary.balance > 0,
      });
    }
  }

  const pendingCount = scoped.filter((entry) => entry.pending).length;
  const clearedCount = scoped.length - pendingCount;

  const sortByRecent = (a: ScopedCustomer, b: ScopedCustomer) =>
    b.summary.lastActivityDate.localeCompare(a.summary.lastActivityDate) ||
    a.summary.customer.localeCompare(b.summary.customer);

  const sortPending = (a: ScopedCustomer, b: ScopedCustomer) =>
    toPaise(b.monthUnpaid) - toPaise(a.monthUnpaid) || sortByRecent(a, b);

  const sortCleared = (a: ScopedCustomer, b: ScopedCustomer) =>
    sortByRecent(a, b);

  const inTab = (entry: ScopedCustomer, targetTab: UdhariCustomerViewTab) =>
    targetTab === "pending" ? entry.pending : !entry.pending;

  const query = search.trim().toLowerCase();
  if (!query) {
    const items = scoped
      .filter((entry) => inTab(entry, tab))
      .sort(tab === "pending" ? sortPending : sortCleared)
      .map((entry) => entry.summary);
    return { items, pendingCount, clearedCount, isCrossTabSearch: false };
  }

  const matchesQuery = (entry: ScopedCustomer) => {
    if (entry.summary.customer.toLowerCase().includes(query)) return true;
    return entry.summary.timeline.some((item) => {
      if (item.kind !== "order") return false;
      if (monthKey && item.order.date.slice(0, 7) !== monthKey) return false;
      return item.order.productName.toLowerCase().includes(query);
    });
  };

  const matched = scoped.filter(matchesQuery);
  const activeMatches = matched
    .filter((entry) => inTab(entry, tab))
    .sort(tab === "pending" ? sortPending : sortCleared);
  const otherTab: UdhariCustomerViewTab =
    tab === "pending" ? "cleared" : "pending";
  const otherMatches = matched
    .filter((entry) => inTab(entry, otherTab))
    .sort(otherTab === "pending" ? sortPending : sortCleared);

  return {
    items: [...activeMatches, ...otherMatches].map((entry) => entry.summary),
    pendingCount,
    clearedCount,
    isCrossTabSearch: otherMatches.length > 0,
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

/** Sanitize a `customerKey -> billingCycle` map (absent/invalid = omitted). */
export function normalizeUdhariBillingCycles(
  raw: unknown
): Record<string, UdhariBillingCycle> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result: Record<string, UdhariBillingCycle> = {};
  for (const [rawKey, rawValue] of Object.entries(
    raw as Record<string, unknown>
  )) {
    if (rawValue !== "regular" && rawValue !== "monthly") continue;
    const key =
      typeof rawKey === "string" ? normalizeCustomerKey(rawKey) : "";
    if (!key) continue;
    result[key] = rawValue;
  }
  return result;
}

/** Strict shape check for an incoming sync payload. `{}` is valid. */
export function isValidUdhariBillingCycles(raw: unknown): boolean {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  for (const [rawKey, rawValue] of Object.entries(
    raw as Record<string, unknown>
  )) {
    if (typeof rawKey !== "string" || rawKey.trim().length === 0) return false;
    if (rawValue !== "regular" && rawValue !== "monthly") return false;
  }
  return true;
}

/** Resolve one customer's billing cycle; defaults to `"regular"`. */
export function resolveUdhariBillingCycle(
  customer: string,
  map?: Record<string, UdhariBillingCycle> | null
): UdhariBillingCycle {
  const key = normalizeCustomerKey(customer);
  if (!key || !map) return "regular";
  const value = map[key];
  return value === "monthly" || value === "regular" ? value : "regular";
}

/**
 * Carry a customer's billing cycle across a Khata rename. Returns the complete
 * next map, or `undefined` when there is nothing to move.
 */
export function moveUdhariBillingCycle(
  cycles: Record<string, UdhariBillingCycle> | null | undefined,
  oldCustomer: string,
  newCustomer: string
): Record<string, UdhariBillingCycle> | undefined {
  const current = normalizeUdhariBillingCycles(cycles);
  const oldKey = normalizeCustomerKey(oldCustomer);
  const newKey = normalizeCustomerKey(newCustomer);
  if (!oldKey || !newKey || oldKey === newKey) return undefined;
  if (!(oldKey in current)) return undefined;
  const { [oldKey]: oldCycle, ...rest } = current;
  if (newKey in rest) return rest;
  return { ...rest, [newKey]: oldCycle };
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

const ENGLISH_SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export type UdhariBillScope = "since-cutoff" | "cycle" | "all" | "month";

function getTimelineItemDate(item: UdhariTimelineItem): string {
  return item.kind === "order" ? item.order.date : item.payment.date;
}

/** Distinct `YYYY-MM` keys present in the customer's timeline, newest first. */
export function listCustomerBillingMonths(
  summary: UdhariCustomerSummary
): string[] {
  const months = new Set<string>();
  for (const item of summary.timeline) {
    const date = getTimelineItemDate(item);
    if (/^\d{4}-\d{2}/.test(date)) months.add(date.slice(0, 7));
  }
  return Array.from(months).sort((a, b) => b.localeCompare(a));
}

/**
 * Default month for a monthly-billed WhatsApp bill: the most recent month
 * that still has unpaid orders, else the latest month in the timeline.
 */
export function pickDefaultCustomerBillingMonth(
  summary: UdhariCustomerSummary
): string | null {
  const months = listCustomerBillingMonths(summary);
  if (months.length === 0) return null;
  for (const monthKey of months) {
    const prefix = `${monthKey}-`;
    const hasUnpaid = summary.timeline.some(
      (item) =>
        item.kind === "order" &&
        getTimelineItemDate(item).startsWith(prefix) &&
        item.remaining > 0
    );
    if (hasUnpaid) return monthKey;
  }
  return months[0];
}

/** `2027-01` → `Jan 2027` (English chrome label for month pickers). */
export function formatUdhariMonthLabel(monthKey: string): string {
  const [year, month] = monthKey.split("-");
  const index = Number(month) - 1;
  if (!year || !Number.isInteger(index) || index < 0 || index > 11) {
    return monthKey;
  }
  return `${ENGLISH_SHORT_MONTHS[index]} ${year}`;
}

/** `2027-01` → `जानेवारी 2027` (Marathi bill header). */
function formatMarathiMonthYear(monthKey: string): string {
  const [year, month] = monthKey.split("-");
  const index = Number(month) - 1;
  if (!year || !Number.isInteger(index) || index < 0 || index > 11) {
    return monthKey;
  }
  return `${MARATHI_SHORT_MONTHS[index]} ${year}`;
}

function buildUdhariBillEventLines(
  items: UdhariTimelineItem[],
  customerBranches: readonly string[] = []
): {
  lines: string[];
  billed: number;
  paid: number;
} {
  const lines: string[] = [];
  let billed = 0;
  let paid = 0;

  for (const entry of groupUdhariTimeline(items)) {
    if (entry.kind === "order-group") {
      for (const item of entry.items) {
        const o = item.order;
        billed = roundMoney(billed + o.amount);
        const branch = extractOrderBranch(o.note, customerBranches).branch;
        const productLabel = branch ? `${o.productName} (${branch})` : o.productName;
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
            `• ${formatMarathiShortDate(o.date)} — ${productLabel}, ${detail}`
          );
        } else {
          if (item === entry.items[0]) {
            lines.push(
              `• ${formatMarathiShortDate(entry.date)} — एकूण ${formatINR(entry.totalAmount)}`
            );
          }
          lines.push(`   - ${productLabel}: ${detail}`);
        }
      }
    } else {
      const p = entry.item.payment;
      paid = roundMoney(paid + p.amount);
      const modeLabel = p.mode === "upi" ? "जीपे/यूपीआय" : "रोख";
      const trimmedNote = p.note?.trim();
      const noteLabel = trimmedNote ? ` — ${trimmedNote}` : "";
      lines.push(
        `• ${formatMarathiShortDate(p.date)} — ${formatINR(p.amount)} मिळाले (${modeLabel})${noteLabel}`
      );
    }
  }

  return { lines, billed, paid };
}

function buildMonthScopedBill(
  summary: UdhariCustomerSummary,
  monthKey: string
): string {
  const monthPrefix = `${monthKey}-`;
  const monthStart = `${monthKey}-01`;
  const beforeMonth = summary.timeline.filter(
    (item) => getTimelineItemDate(item) < monthStart
  );
  const inMonth = summary.timeline.filter((item) =>
    getTimelineItemDate(item).startsWith(monthPrefix)
  );
  const previousBalance =
    beforeMonth.length > 0
      ? beforeMonth[beforeMonth.length - 1].runningBalance
      : 0;

  let monthBilled = 0;
  let monthPaid = 0;
  for (const item of inMonth) {
    if (item.kind === "order") {
      monthBilled = roundMoney(monthBilled + item.order.amount);
    } else {
      monthPaid = roundMoney(monthPaid + item.payment.amount);
    }
  }
  const monthEndBalance = roundMoney(
    previousBalance + monthBilled - monthPaid
  );

  const lines: string[] = [];
  lines.push(`नमस्कार ${summary.customer} जी 🙏`);
  lines.push("तुमचा उधारीचा हिशोब खाली दिला आहे, कृपया पाहून घ्या.");
  lines.push("");
  lines.push("*राश्मी प्रोडक्ट्स*");
  lines.push(`*${formatMarathiMonthYear(monthKey)} चे बिल*`);
  lines.push("");

  if (previousBalance !== 0) {
    if (previousBalance < 0) {
      lines.push(
        `मागील आगाऊ जमा: −${formatINR(Math.abs(previousBalance))}`
      );
    } else {
      lines.push(`मागील बाकी: ${formatINR(previousBalance)}`);
    }
  }

  const customerBranches = resolveCustomerBranches(summary.customer);
  const eventLines = buildUdhariBillEventLines(inMonth, customerBranches);
  lines.push(...eventLines.lines);

  lines.push("");
  const branchSubtotals = new Map<string, number>();
  for (const item of inMonth) {
    if (item.kind !== "order") continue;
    const branch = extractOrderBranch(item.order.note, customerBranches).branch;
    if (!branch) continue;
    branchSubtotals.set(
      branch,
      roundMoney((branchSubtotals.get(branch) ?? 0) + item.order.amount)
    );
  }
  const branchSummaryParts = customerBranches
    .filter((branch) => (branchSubtotals.get(branch) ?? 0) > 0)
    .map((branch) => `${branch} ${formatINR(branchSubtotals.get(branch) ?? 0)}`);
  if (branchSummaryParts.length > 0) {
    lines.push(`शाखानिहाय: ${branchSummaryParts.join(" · ")}`);
  }
  lines.push(`या महिन्याचे बिल: ${formatINR(monthBilled)}`);
  if (monthPaid > 0) {
    lines.push(`या महिन्यात जमा: ${formatINR(monthPaid)}`);
  }

  if (monthEndBalance > 0) {
    lines.push(`*एकूण बाकी: ${formatINR(monthEndBalance)}*`);
  } else if (monthEndBalance < 0) {
    lines.push(
      `*तुमची ${formatINR(Math.abs(monthEndBalance))} आगाऊ रक्कम जमा आहे.*`
    );
  } else {
    lines.push("*हिशोब पूर्ण झाला ✅ काही बाकी नाही.*");
  }

  lines.push("");
  if (monthEndBalance > 0) {
    lines.push("कृपया रक्कम भरून द्या आणि कळवा. धन्यवाद! 🙏");
  } else {
    lines.push("धन्यवाद! 🙏");
  }
  lines.push("— राश्मी प्रोडक्ट्स");

  return lines.join("\n");
}

export function buildCustomerWhatsAppBill(
  summary: UdhariCustomerSummary,
  scope: UdhariBillScope,
  cutoff?: UdhariBillCutoff | null,
  monthKey?: string
): string {
  if (scope === "month") {
    const months = listCustomerBillingMonths(summary);
    if (months.length > 0) {
      const resolvedMonth =
        typeof monthKey === "string" && months.includes(monthKey)
          ? monthKey
          : months[0];
      return buildMonthScopedBill(summary, resolvedMonth);
    }
    // No dated events at all — fall back to the current-cycle wording.
    return buildCustomerWhatsAppBill(summary, "cycle", cutoff);
  }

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

  const eventLines = buildUdhariBillEventLines(
    items,
    resolveCustomerBranches(summary.customer)
  );
  scopeBilled = eventLines.billed;
  scopePaid = eventLines.paid;
  lines.push(...eventLines.lines);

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
