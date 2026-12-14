import type { LedgerEntry } from "@/types/ledger";

export interface LedgerEntryGroup {
  /** Normalized party key, or the entry id for standalone unnamed entries. */
  key: string;
  /** Party label taken from the first entry of the group. */
  displayName: string;
  entries: LedgerEntry[];
  totalAmount: number;
  /** True when the group rolls up more than one underlying entry. */
  isGrouped: boolean;
}

/** Normalized party key used to roll up same-party ledger entries. */
export function normalizeLedgerParty(entry: LedgerEntry): string {
  return entry.party.trim().toLowerCase();
}

/**
 * Party + payment-mode key for a mixed Cash/UPI ledger.
 *
 * A shop that pays ₹500 cash and ₹375 by UPI must stay two rows: a single
 * `Suruchi Sweets (2) +₹875` would hide which part goes into the cash pouch.
 * Blank parties keep returning `""` so unnamed/walk-in rows never merge.
 */
export function normalizeLedgerPartyAndMode(entry: LedgerEntry): string {
  const party = entry.party.trim().toLowerCase();
  return party ? `${party}::${entry.mode}` : "";
}

/**
 * Groups ledger entries by normalized party name while preserving the order of
 * first occurrence and the existing order inside each group.
 *
 * Entries with a blank stored party never merge with each other: each one stays
 * its own single-item group keyed by `entry.id` (the display fallback such as
 * "Walk-in Cash" is presentation only, never persisted).
 *
 * `getGroupKey` lets callers scope the rollup further (e.g. the dual-column
 * Table view groups per entry type). Returning an empty key keeps that entry
 * standalone.
 */
export function groupLedgerEntries(
  entries: LedgerEntry[],
  getGroupKey: (entry: LedgerEntry) => string = normalizeLedgerParty
): LedgerEntryGroup[] {
  const groups: LedgerEntryGroup[] = [];
  const byKey = new Map<string, LedgerEntryGroup>();

  for (const entry of entries) {
    const partyKey = getGroupKey(entry);
    const key = partyKey || entry.id;

    let group = byKey.get(key);
    if (!group) {
      group = {
        key,
        displayName: entry.party.trim(),
        entries: [],
        totalAmount: 0,
        isGrouped: false,
      };
      byKey.set(key, group);
      groups.push(group);
    }

    group.entries.push(entry);
    group.totalAmount =
      Math.round((group.totalAmount + entry.amount) * 100) / 100;
  }

  for (const group of groups) {
    group.isGrouped = group.entries.length > 1;
  }

  return groups;
}
