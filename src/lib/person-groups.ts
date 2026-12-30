import { profileInitial } from "@/lib/cash-profiles";
import type { CashProfile, EntryType, LedgerEntry } from "@/types/ledger";

/**
 * Presentation-only grouping of one day's income/expense rows by the person
 * who handled them (`entry.handledBy`). Pure and paise-safe — never touches
 * ledger accounting math, sync, or storage.
 */

export const UNASSIGNED_PERSON_KEY = "__unassigned__";

export interface PersonEntryGroup {
  /** Stable React key: profile id, legacy handledBy id, or `__unassigned__`. */
  key: string;
  /** Known profile id, or `null` for legacy/unassigned buckets. */
  profileId: string | null;
  label: string;
  /** Quiet cue for unassigned buckets (`Direct` / `Unassigned`). */
  subtitle?: string;
  /** Monogram character for the group header avatar. */
  initial: string;
  /** Paise-safe sum of the group's entry amounts. */
  totalAmount: number;
  count: number;
  entries: LedgerEntry[];
}

function normalizeHandledBy(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function unassignedCopy(
  entries: ReadonlyArray<LedgerEntry>,
  entryType: EntryType
): { label: string; subtitle: string } {
  if (entryType === "expense") {
    return { label: "From Box / Pouch", subtitle: "Direct" };
  }
  const allUpi = entries.every((entry) => entry.mode === "upi");
  const allCash = entries.every((entry) => entry.mode === "cash");
  if (allUpi) return { label: "Direct / UPI", subtitle: "Unassigned" };
  if (allCash) return { label: "Direct / Box", subtitle: "Unassigned" };
  return { label: "Direct / Unassigned", subtitle: "Unassigned" };
}

export function groupEntriesByPerson(
  entries: ReadonlyArray<LedgerEntry>,
  profiles: ReadonlyArray<CashProfile>,
  entryType: EntryType
): PersonEntryGroup[] {
  if (entries.length === 0) return [];

  const profileById = new Map<string, CashProfile>();
  for (const profile of profiles) {
    const id = profile.id?.trim();
    if (id && !profileById.has(id)) {
      profileById.set(id, profile);
    }
  }

  const buckets = new Map<
    string,
    { entries: LedgerEntry[]; amountPaise: number }
  >();
  const order: Array<{ key: string; handledBy?: string }> = [];

  for (const entry of entries) {
    const handledBy = normalizeHandledBy(entry.handledBy);
    const key = handledBy ?? UNASSIGNED_PERSON_KEY;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { entries: [], amountPaise: 0 };
      buckets.set(key, bucket);
      order.push({ key, handledBy });
    }
    bucket.entries.push(entry);
    const amount = Number.isFinite(entry.amount) ? entry.amount : 0;
    bucket.amountPaise += Math.round(amount * 100);
  }

  const buildGroup = (
    key: string,
    entryList: LedgerEntry[],
    amountPaise: number,
    handledBy: string | undefined
  ): PersonEntryGroup => {
    if (handledBy) {
      const profile = profileById.get(handledBy);
      const label = profile ? profile.name : handledBy;
      return {
        key,
        profileId: profile ? profile.id : null,
        label,
        initial: profileInitial(label),
        totalAmount: Math.round(amountPaise) / 100,
        count: entryList.length,
        entries: entryList,
      };
    }
    const { label, subtitle } = unassignedCopy(entryList, entryType);
    return {
      key: UNASSIGNED_PERSON_KEY,
      profileId: null,
      label,
      subtitle,
      initial: profileInitial(label),
      totalAmount: Math.round(amountPaise) / 100,
      count: entryList.length,
      entries: entryList,
    };
  };

  const groups: PersonEntryGroup[] = [];
  const emitted = new Set<string>();

  // 1. Known profiles, in the order `profiles` lists them.
  for (const profile of profiles) {
    const id = profile.id?.trim();
    if (!id || emitted.has(id)) continue;
    const bucket = buckets.get(id);
    if (!bucket || bucket.entries.length === 0) continue;
    emitted.add(id);
    groups.push(buildGroup(id, bucket.entries, bucket.amountPaise, id));
  }

  // 2. Unknown / legacy handledBy ids, in order of first appearance.
  for (const { key, handledBy } of order) {
    if (!handledBy || emitted.has(key)) continue;
    const bucket = buckets.get(key);
    if (!bucket || bucket.entries.length === 0) continue;
    emitted.add(key);
    groups.push(buildGroup(key, bucket.entries, bucket.amountPaise, handledBy));
  }

  // 3. Unassigned bucket last.
  const unassigned = buckets.get(UNASSIGNED_PERSON_KEY);
  if (unassigned && unassigned.entries.length > 0) {
    groups.push(
      buildGroup(
        UNASSIGNED_PERSON_KEY,
        unassigned.entries,
        unassigned.amountPaise,
        undefined
      )
    );
  }

  return groups;
}
