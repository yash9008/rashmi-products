import { parseISODate } from "@/lib/format";
import {
  normalizeCustomerKey,
  normalizeUdhariBillCutoffs,
  normalizeUdhariBillingCycles,
  resolveBillCutoffBoundary,
  resolveUdhariBillingCycle,
  type UdhariBillScope,
} from "@/lib/udhari";
import type {
  UdhariBillCutoff,
  UdhariBillingCycle,
  UdhariCustomerSummary,
} from "@/types/ledger";

/**
 * One Regular customer due on a 1st / 15th billing run.
 * `cutoff` is the customer's last "Bill sent till" position (or `null` if never billed).
 */
export interface BillingDayCustomer {
  key: string;
  customer: string;
  balance: number;
  orderCount: number;
  lastBilledDate: string | null;
  lastBilledAt: string | null;
  lastActivityDate: string;
  cutoff: UdhariBillCutoff | null;
  summary: UdhariCustomerSummary;
}

export interface BillingDayQueueInput {
  summaries: UdhariCustomerSummary[];
  udhariBillCutoffs?: Record<string, UdhariBillCutoff> | null;
  udhariBillingCycles?: Record<string, UdhariBillingCycle> | null;
}

/**
 * Read one customer's cutoff from a cutoff map without mutating it.
 * Lookups normalize keys so callers can pass either a customer name or a key.
 */
export function getCustomerBillCutoff(
  cutoffs: Record<string, UdhariBillCutoff> | null | undefined,
  customerOrKey: string
): UdhariBillCutoff | null {
  const key = normalizeCustomerKey(customerOrKey);
  if (!key) return null;
  const normalized = normalizeUdhariBillCutoffs(cutoffs);
  return normalized[key] ?? null;
}

/**
 * Pure copy-on-write cutoff map update. Passing `null` removes only that
 * customer's key; every other customer's cutoff is preserved verbatim.
 */
export function setCustomerBillCutoff(
  cutoffs: Record<string, UdhariBillCutoff> | null | undefined,
  customerOrKey: string,
  nextCutoff: UdhariBillCutoff | null
): Record<string, UdhariBillCutoff> {
  const key = normalizeCustomerKey(customerOrKey);
  const next: Record<string, UdhariBillCutoff> = {
    ...normalizeUdhariBillCutoffs(cutoffs),
  };
  if (!key) return next;
  if (nextCutoff) {
    next[key] = { ...nextCutoff };
  } else {
    delete next[key];
  }
  return next;
}

/**
 * Pure undo helper: restore the exact prior cutoff timestamp when one existed,
 * or delete the key when the customer had no cutoff before this session.
 * Never touches any other customer's cutoff.
 */
export function restoreCustomerBillCutoff(
  cutoffs: Record<string, UdhariBillCutoff> | null | undefined,
  customerOrKey: string,
  previousCutoff: UdhariBillCutoff | null
): Record<string, UdhariBillCutoff> {
  return setCustomerBillCutoff(cutoffs, customerOrKey, previousCutoff);
}

/** Exact `(date, createdAt)` equality for two real cutoff positions. */
export function isSameBillCutoff(
  a: UdhariBillCutoff | null | undefined,
  b: UdhariBillCutoff | null | undefined
): boolean {
  if (!a || !b) return false;
  return a.date === b.date && a.createdAt === b.createdAt;
}

/**
 * Guard for session Undo: only restore when the customer's current normalized
 * cutoff is still exactly the cutoff this session wrote. A newer cutoff from
 * the Customer Statement or synced from Android must never be overwritten.
 */
export function canRestoreCustomerBillCutoff(
  cutoffs: Record<string, UdhariBillCutoff> | null | undefined,
  customerOrKey: string,
  expectedCutoff: UdhariBillCutoff
): boolean {
  const current = getCustomerBillCutoff(cutoffs, customerOrKey);
  return isSameBillCutoff(current, expectedCutoff);
}

/**
 * Keep the displayed row order stable for the lifetime of one open sheet.
 * Rows present when the sheet opened stay in that exact order; any brand-new
 * due row that appears mid-session appends in fresh queue order.
 */
export function orderBillingDayQueue(
  queue: BillingDayCustomer[],
  sessionOrder: readonly string[] | null | undefined
): BillingDayCustomer[] {
  if (!sessionOrder || sessionOrder.length === 0) return queue;
  const byKey = new Map(queue.map((row) => [row.key, row]));
  const ordered: BillingDayCustomer[] = [];
  for (const key of sessionOrder) {
    const row = byKey.get(key);
    if (!row) continue;
    ordered.push(row);
    byKey.delete(key);
  }
  for (const row of queue) {
    if (byKey.has(row.key)) ordered.push(row);
  }
  return ordered;
}

function compareBillingDayCustomers(
  a: BillingDayCustomer,
  b: BillingDayCustomer
): number {
  const aNeverBilled = a.cutoff === null;
  const bNeverBilled = b.cutoff === null;
  // Never-billed customers surface first, ahead of any previously billed one.
  if (aNeverBilled !== bNeverBilled) return aNeverBilled ? -1 : 1;

  if (a.cutoff && b.cutoff && a.cutoff.date !== b.cutoff.date) {
    // Oldest-billed first.
    return a.cutoff.date.localeCompare(b.cutoff.date);
  }
  // Tie-break: highest pending balance first.
  if (b.balance !== a.balance) return b.balance - a.balance;
  if (a.cutoff && b.cutoff && a.cutoff.createdAt !== b.cutoff.createdAt) {
    return a.cutoff.createdAt.localeCompare(b.cutoff.createdAt);
  }
  return a.customer.localeCompare(b.customer);
}

/**
 * Build the ordered Billing Day queue:
 * - only Regular billing-cycle customers (Monthly accounts stay in Quick Monthly Dispatch)
 * - only customers with a strictly positive pending balance (settled ₹0 and advances excluded)
 * - never-billed first, then oldest-billed, tie-breaking by highest pending balance.
 */
export function buildBillingDayQueue({
  summaries,
  udhariBillCutoffs,
  udhariBillingCycles,
}: BillingDayQueueInput): BillingDayCustomer[] {
  const cutoffs = normalizeUdhariBillCutoffs(udhariBillCutoffs);
  const cycles = normalizeUdhariBillingCycles(udhariBillingCycles);
  const queue: BillingDayCustomer[] = [];

  for (const summary of summaries) {
    if (!Number.isFinite(summary.balance) || summary.balance <= 0) continue;
    if (resolveUdhariBillingCycle(summary.customer, cycles) === "monthly") {
      continue;
    }
    const cutoff = cutoffs[summary.key] ?? null;
    queue.push({
      key: summary.key,
      customer: summary.customer,
      balance: summary.balance,
      orderCount: summary.orderCount,
      lastBilledDate: cutoff?.date ?? null,
      lastBilledAt: cutoff?.createdAt ?? null,
      lastActivityDate: summary.lastActivityDate,
      cutoff,
      summary,
    });
  }

  queue.sort(compareBillingDayCustomers);
  return queue;
}

/**
 * Default WhatsApp bill scope for a Regular customer during a billing run:
 * carry-forward since the last cutoff when it is active, otherwise the current
 * unpaid cycle, otherwise the full running history.
 */
export function resolveBillingDayBillScope(
  summary: UdhariCustomerSummary,
  cutoff?: UdhariBillCutoff | null
): UdhariBillScope {
  if (resolveBillCutoffBoundary(summary, cutoff).isActive) {
    return "since-cutoff";
  }
  if (summary.currentCycleStartIndex > 0) return "cycle";
  return "all";
}

/** Short age label for the last-billed cutoff date relative to `todayISO`. */
export function formatLastBilledAge(
  lastBilledDate: string | null,
  todayISO: string
): string {
  if (!lastBilledDate) return "Never billed";
  const today = parseISODate(todayISO);
  const billed = parseISODate(lastBilledDate);
  const diffDays = Math.round(
    (today.getTime() - billed.getTime()) / (24 * 60 * 60 * 1000)
  );
  if (!Number.isFinite(diffDays) || diffDays <= 0) return "Billed today";
  if (diffDays === 1) return "Billed yesterday";
  return `Billed ${diffDays}d ago`;
}
