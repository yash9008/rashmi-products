import { computePouchHandoff, profileInitial } from "@/lib/cash-profiles";
import type { PocketPersonSummary } from "@/lib/cash-profiles";
import { formatINR } from "@/lib/format";
import { UNASSIGNED_PERSON_KEY } from "@/lib/person-groups";
import {
  computePouchHandoffTotals,
  formatPouchPersonCardModel,
} from "@/lib/pouch-handoff-ui";
import type {
  PouchHandoffTotals,
  PouchPersonCardModel,
} from "@/lib/pouch-handoff-ui";
import type { CashProfile, LedgerEntry } from "@/types/ledger";

/**
 * Presentation-only model for the desktop People & Pouch rail beside the
 * *rojmel* columns. Pure and paise-safe — never touches ledger accounting
 * math, sync, or storage.
 */

export type PeopleRailRowKind = "profile" | "legacy" | "unassigned";

export interface PeopleRailRow {
  /** Stable React key + filter key: profile id, legacy id, or `__unassigned__`. */
  key: string;
  /** Known profile id, or `null` for legacy/unassigned buckets. */
  profileId: string | null;
  kind: PeopleRailRowKind;
  label: string;
  /** Monogram character for the row avatar. */
  initial: string;
  entryCount: number;
  incomeTotal: number;
  expenseTotal: number;
  /** Day net `incomeTotal − expenseTotal` (signed, paise-safe). */
  net: number;
  /** Present only when the person has cash / personal-UPI pouch activity. */
  pouchPerson?: PocketPersonSummary;
  /** Formatted card view model accompanying `pouchPerson`. */
  pouchCard?: PouchPersonCardModel;
  /** Quiet sub-line cue: pouch math, `UPI only`, or `Direct`. */
  pouchCue: string | null;
  /** True when the pouch handoff checkbox is ticked (never for unassigned). */
  handedOver: boolean;
}

export interface PeopleRailModel {
  rows: PeopleRailRow[];
  /** Pouch summaries the header total badge is computed from. */
  pouchPeople: PocketPersonSummary[];
  totals: PouchHandoffTotals;
  allCount: number;
  allIncomeTotal: number;
  allExpenseTotal: number;
  allNet: number;
}

function normalizeHandledBy(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * One predicate shared by the ledger filter and the People & Pouch rail.
 *
 * - `null` / `undefined`: every entry matches.
 * - `UNASSIGNED_PERSON_KEY`: only entries with missing/blank `handledBy`.
 * - any other key: entries whose trimmed `handledBy` equals that key.
 */
export function matchesPersonFilter(
  entry: LedgerEntry,
  personFilter: string | null | undefined
): boolean {
  if (personFilter == null) return true;
  const handledBy = normalizeHandledBy(entry.handledBy) ?? "";
  if (personFilter === UNASSIGNED_PERSON_KEY) return handledBy.length === 0;
  return handledBy === personFilter;
}

function pouchCueFor(
  entryList: ReadonlyArray<LedgerEntry>,
  pouchCard: PouchPersonCardModel | undefined
): string | null {
  if (pouchCard) {
    if (pouchCard.mathLine) return pouchCard.mathLine;
    if (pouchCard.actionKind === "gpay_only") return "Own UPI expense";
    if (pouchCard.actionKind === "put") {
      return `Put ${formatINR(pouchCard.actionAmount)} in pouch`;
    }
    if (pouchCard.actionKind === "take") {
      return `Take ${formatINR(pouchCard.actionAmount)} from pouch`;
    }
    return "Pouch net ₹0";
  }
  if (entryList.length > 0 && entryList.every((entry) => entry.mode === "upi")) {
    return "UPI only";
  }
  return "Direct";
}

interface RailBucket {
  key: string;
  handledBy?: string;
  entryList: LedgerEntry[];
  incomePaise: number;
  expensePaise: number;
}

/**
 * Builds the People & Pouch rail model for one day's entries.
 *
 * Every person with entries appears — including UPI-only people with zero
 * physical cash movement — plus a single unassigned bucket when any entry has
 * missing/blank `handledBy`. Order: known profiles (in `profiles` order),
 * legacy ids (first appearance), then unassigned.
 */
export function buildPeopleRailModel(
  entries: ReadonlyArray<LedgerEntry>,
  profiles: ReadonlyArray<CashProfile>,
  pouchHandedOver: Readonly<Record<string, boolean>> | undefined = undefined
): PeopleRailModel {
  const handedOverMap = pouchHandedOver ?? {};

  const profileById = new Map<string, CashProfile>();
  for (const profile of profiles) {
    const id = profile.id?.trim();
    if (id && !profileById.has(id)) {
      profileById.set(id, profile);
    }
  }

  const buckets = new Map<string, RailBucket>();
  const order: Array<{ key: string; handledBy?: string }> = [];

  let allIncomePaise = 0;
  let allExpensePaise = 0;

  for (const entry of entries) {
    const handledBy = normalizeHandledBy(entry.handledBy);
    const key = handledBy ?? UNASSIGNED_PERSON_KEY;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        key,
        handledBy,
        entryList: [],
        incomePaise: 0,
        expensePaise: 0,
      };
      buckets.set(key, bucket);
      order.push({ key, handledBy });
    }
    bucket.entryList.push(entry);
    const amount = Number.isFinite(entry.amount) ? entry.amount : 0;
    const paise = Math.round(amount * 100);
    if (entry.type === "income") {
      bucket.incomePaise += paise;
      allIncomePaise += paise;
    } else {
      bucket.expensePaise += paise;
      allExpensePaise += paise;
    }
  }

  const pouchPeople = computePouchHandoff(entries, profiles);
  const pouchById = new Map<string, PocketPersonSummary>();
  for (const person of pouchPeople) {
    pouchById.set(person.profileId, person);
  }

  const buildRow = (bucket: RailBucket): PeopleRailRow => {
    const key = bucket.key;
    const isUnassigned = key === UNASSIGNED_PERSON_KEY;
    const profile = isUnassigned ? undefined : profileById.get(key);
    const kind: PeopleRailRowKind = isUnassigned
      ? "unassigned"
      : profile
        ? "profile"
        : "legacy";
    const label = isUnassigned
      ? "Unassigned"
      : (profile?.name ?? bucket.handledBy ?? key);
    const pouchPerson = isUnassigned ? undefined : pouchById.get(key);
    const pouchCard = pouchPerson
      ? formatPouchPersonCardModel(pouchPerson)
      : undefined;
    const incomeTotal = bucket.incomePaise / 100;
    const expenseTotal = bucket.expensePaise / 100;
    return {
      key,
      profileId: profile ? key : null,
      kind,
      label,
      initial: profileInitial(label),
      entryCount: bucket.entryList.length,
      incomeTotal,
      expenseTotal,
      net: Math.round(bucket.incomePaise - bucket.expensePaise) / 100,
      ...(pouchPerson ? { pouchPerson } : {}),
      ...(pouchCard ? { pouchCard } : {}),
      pouchCue: pouchCueFor(bucket.entryList, pouchCard),
      handedOver: !isUnassigned && handedOverMap[key] === true,
    };
  };

  const rows: PeopleRailRow[] = [];
  const emitted = new Set<string>();

  // 1. Known profiles in `profiles` order.
  for (const profile of profiles) {
    const id = profile.id?.trim();
    if (!id || emitted.has(id)) continue;
    const bucket = buckets.get(id);
    if (!bucket || bucket.entryList.length === 0) continue;
    emitted.add(id);
    rows.push(buildRow(bucket));
  }

  // 2. Unknown / legacy handledBy ids in first-appearance order.
  for (const { key, handledBy } of order) {
    if (!handledBy || emitted.has(key)) continue;
    const bucket = buckets.get(key);
    if (!bucket || bucket.entryList.length === 0) continue;
    emitted.add(key);
    rows.push(buildRow(bucket));
  }

  // 3. Unassigned bucket last.
  const unassigned = buckets.get(UNASSIGNED_PERSON_KEY);
  if (unassigned && unassigned.entryList.length > 0) {
    rows.push(buildRow(unassigned));
  }

  const totals = computePouchHandoffTotals(pouchPeople, handedOverMap);

  return {
    rows,
    pouchPeople,
    totals,
    allCount: entries.length,
    allIncomeTotal: allIncomePaise / 100,
    allExpenseTotal: allExpensePaise / 100,
    allNet: Math.round(allIncomePaise - allExpensePaise) / 100,
  };
}
