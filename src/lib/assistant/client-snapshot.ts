import { computeDaySummary } from "@/lib/accounting";
import { normalizeProfiles } from "@/lib/cash-profiles";
import { shiftDate } from "@/lib/format";
import { normalizePartyKey } from "@/lib/party-channels";
import type {
  AssistantMemory,
  AssistantRecentEntry,
  AssistantReconciliationSnapshot,
  AssistantStoreSnapshot,
} from "@/lib/assistant/types";
import type { LedgerEntry, LedgerStore } from "@/types/ledger";

/** Entries inside this many days (inclusive of today) are always sent. */
export const ASSISTANT_RECENT_WINDOW_DAYS = 30;
/** Hard cap on in-window entries so the request body stays small. */
export const ASSISTANT_MAX_WINDOW_ENTRIES = 160;
/** Most recent older income entries kept per party for habit / rate memory. */
export const ASSISTANT_MAX_OLDER_PER_PARTY = 6;
/** Hard cap across all parties for older income history. */
export const ASSISTANT_MAX_OLDER_TOTAL = 60;
/** Reconciling days kept (last 30 days + latest verified pouch checkpoints). */
export const ASSISTANT_MAX_RECONCILIATIONS = 60;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface BuildAssistantSnapshotOptions {
  /** Client's IST today, YYYY-MM-DD. */
  today: string;
  /** Locally held memories (Demo Mode); live mode merges server memories. */
  memories?: AssistantMemory[];
}

interface DatedEntry {
  date: string;
  entry: LedgerEntry;
  createdAt: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isValidEntry(entry: unknown): entry is LedgerEntry {
  if (!isRecord(entry)) return false;
  if (typeof entry.id !== "string" || !entry.id.trim()) return false;
  if (typeof entry.party !== "string") return false;
  if (typeof entry.amount !== "number" || !Number.isFinite(entry.amount)) {
    return false;
  }
  if (entry.type !== "income" && entry.type !== "expense") return false;
  if (entry.mode !== "cash" && entry.mode !== "upi") return false;
  return true;
}

function compareDatedEntriesDesc(a: DatedEntry, b: DatedEntry): number {
  if (a.date !== b.date) return b.date.localeCompare(a.date);
  if (a.createdAt !== b.createdAt) return b.createdAt.localeCompare(a.createdAt);
  return a.entry.id.localeCompare(b.entry.id);
}

function compareDatedEntriesAsc(a: DatedEntry, b: DatedEntry): number {
  return -compareDatedEntriesDesc(a, b);
}

function collectAllEntries(store: LedgerStore, today: string): DatedEntry[] {
  const days = store?.days ?? {};
  const collected: DatedEntry[] = [];
  for (const [dayKey, day] of Object.entries(days)) {
    if (!isRecord(day) || !Array.isArray(day.entries)) continue;
    const date = typeof day.date === "string" && ISO_DATE_RE.test(day.date)
      ? day.date
      : dayKey;
    if (!ISO_DATE_RE.test(date)) continue;
    // Future-dated rows can never be filed and would confuse today's summary.
    if (date > today) continue;
    for (const entry of day.entries) {
      if (!isValidEntry(entry)) continue;
      collected.push({
        date,
        entry,
        createdAt: typeof entry.createdAt === "string" ? entry.createdAt : "",
      });
    }
  }
  return collected;
}

function collectRecentEntries(
  allEntries: DatedEntry[],
  today: string
): AssistantRecentEntry[] {
  const windowStart = shiftDate(today, -(ASSISTANT_RECENT_WINDOW_DAYS - 1));
  const inWindow: DatedEntry[] = [];
  const olderIncomeByParty = new Map<string, DatedEntry[]>();

  for (const item of allEntries) {
    if (item.date >= windowStart) {
      inWindow.push(item);
      continue;
    }
    // Outside the window we only need income rows: shop payment habit counts
    // cash/UPI sales and latest rate history reads income line items. Expense
    // rows from months ago never affect assistant decisions.
    if (item.entry.type !== "income" || item.entry.udhariPaymentId) continue;
    const key = normalizePartyKey(item.entry.party);
    if (!key) continue;
    const bucket = olderIncomeByParty.get(key);
    if (bucket) bucket.push(item);
    else olderIncomeByParty.set(key, [item]);
  }

  inWindow.sort(compareDatedEntriesDesc);
  const trimmedWindow = inWindow.slice(0, ASSISTANT_MAX_WINDOW_ENTRIES).reverse();

  const olderPicked: DatedEntry[] = [];
  for (const bucket of olderIncomeByParty.values()) {
    bucket.sort(compareDatedEntriesDesc);
    olderPicked.push(...bucket.slice(0, ASSISTANT_MAX_OLDER_PER_PARTY));
  }
  olderPicked.sort(compareDatedEntriesDesc);
  const trimmedOlder = olderPicked
    .slice(0, ASSISTANT_MAX_OLDER_TOTAL)
    .reverse();

  const seen = new Set<string>();
  const combined: DatedEntry[] = [];
  for (const item of [...trimmedOlder, ...trimmedWindow]) {
    if (seen.has(item.entry.id)) continue;
    seen.add(item.entry.id);
    combined.push(item);
  }
  combined.sort(compareDatedEntriesAsc);
  return combined.map(({ date, entry }) => ({ date, entry }));
}

function collectReconciliations(
  store: LedgerStore,
  today: string
): AssistantReconciliationSnapshot[] {
  const days = store?.days ?? {};
  const recentStart = shiftDate(today, -(ASSISTANT_RECENT_WINDOW_DAYS - 1));
  const recentRows: AssistantReconciliationSnapshot[] = [];
  const verifiedRows: AssistantReconciliationSnapshot[] = [];

  for (const [dayKey, day] of Object.entries(days)) {
    if (!isRecord(day)) continue;
    const date = typeof day.date === "string" && ISO_DATE_RE.test(day.date)
      ? day.date
      : dayKey;
    if (!ISO_DATE_RE.test(date) || date > today) continue;

    const actualCashCount =
      typeof day.actualCashCount === "number" &&
      Number.isFinite(day.actualCashCount)
        ? day.actualCashCount
        : null;
    const openingCashOverride =
      typeof day.openingCashOverride === "number" &&
      Number.isFinite(day.openingCashOverride)
        ? day.openingCashOverride
        : null;
    const cashAdded =
      typeof day.cashAdded === "number" && Number.isFinite(day.cashAdded)
        ? day.cashAdded
        : 0;
    const cashDeposited =
      typeof day.cashDeposited === "number" && Number.isFinite(day.cashDeposited)
        ? day.cashDeposited
        : 0;

    const hasReconciliationSignal =
      actualCashCount !== null ||
      openingCashOverride !== null ||
      cashAdded !== 0 ||
      cashDeposited !== 0;
    if (!hasReconciliationSignal) continue;

    const snapshot: AssistantReconciliationSnapshot = {
      date,
      actualCashCount,
      openingCashOverride,
      cashAdded,
      cashDeposited,
    };
    if (date >= recentStart) recentRows.push(snapshot);
    // A verified pouch count older than the window still drives the backdate
    // cutoff, so keep the latest few checkpoints regardless of age.
    if (actualCashCount !== null) verifiedRows.push(snapshot);
  }

  const byDate = new Map<string, AssistantReconciliationSnapshot>();
  recentRows.sort((a, b) => b.date.localeCompare(a.date));
  for (const row of recentRows.slice(0, ASSISTANT_MAX_RECONCILIATIONS)) {
    byDate.set(row.date, row);
  }
  verifiedRows.sort((a, b) => b.date.localeCompare(a.date));
  for (const row of verifiedRows.slice(0, 12)) {
    if (!byDate.has(row.date)) byDate.set(row.date, row);
  }

  const merged = Array.from(byDate.values()).sort((a, b) =>
    a.date.localeCompare(b.date)
  );
  return merged.slice(-ASSISTANT_MAX_RECONCILIATIONS);
}

/**
 * Build the lightweight `AssistantStoreSnapshot` sent with each `/api/assistant`
 * request from the client's full `LedgerStore`.
 *
 * - Recent entries cover the last 30 days (capped) for today's summary,
 *   searches, and latest-rate history.
 * - Up to 6 older income entries per party are carried as history so
 *   `computeShopPaymentHabit` and rate lookups stay accurate without shipping
 *   the whole ledger.
 * - Reconciliations keep recent days plus the latest verified pouch counts.
 */
export function buildAssistantStoreSnapshot(
  store: LedgerStore,
  options: BuildAssistantSnapshotOptions
): AssistantStoreSnapshot {
  const today =
    typeof options?.today === "string" && ISO_DATE_RE.test(options.today)
      ? options.today
      : "";
  const safeStore = store ?? ({} as LedgerStore);
  const allEntries = today ? collectAllEntries(safeStore, today) : [];
  const recentEntries = today ? collectRecentEntries(allEntries, today) : [];
  const reconciliations = today
    ? collectReconciliations(safeStore, today)
    : [];
  const todayOpeningCash = today
    ? computeDaySummary(today, safeStore).openingCash
    : undefined;

  return {
    products: Array.isArray(safeStore.products) ? safeStore.products : [],
    partyRates: safeStore.partyRates ?? {},
    partyChannels: safeStore.partyChannels ?? {},
    profiles: normalizeProfiles(safeStore.profiles),
    knownIncomeParties: Array.isArray(safeStore.knownIncomeParties)
      ? safeStore.knownIncomeParties
      : [],
    knownExpenseLabels: Array.isArray(safeStore.knownExpenseLabels)
      ? safeStore.knownExpenseLabels
      : [],
    knownUdhariCustomers: Array.isArray(safeStore.knownUdhariCustomers)
      ? safeStore.knownUdhariCustomers
      : [],
    recentEntries,
    udhariOrders: Array.isArray(safeStore.udhariOrders)
      ? safeStore.udhariOrders
      : [],
    udhariPayments: Array.isArray(safeStore.udhariPayments)
      ? safeStore.udhariPayments
      : [],
    reconciliations,
    ...(typeof todayOpeningCash === "number" && Number.isFinite(todayOpeningCash)
      ? { todayOpeningCash }
      : {}),
    cashBoxMode: safeStore.cashBoxMode ?? "continuous",
    memories: options?.memories ?? [],
  };
}
