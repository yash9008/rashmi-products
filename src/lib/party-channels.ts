import type { CustomerChannel } from "@/types/ledger";

/**
 * Wholesale (`Shop`) vs Direct (`Counter`/retail) party classification.
 *
 * Pure, dependency-light helpers shared by storage, sync and the Statements
 * layer. Nothing here touches accounting math: a channel is a label derived
 * from a party *name*, never a money field.
 */

/** Canonical map key for a party name (autocomplete entries, overrides, lookups). */
export function normalizePartyKey(name: string): string {
  return name.trim().toLowerCase();
}

/**
 * Unnamed entries are stored with `party: ""` and surfaced as Walk-in
 * Cash / Walk-in UPI by `getDefaultEntryLabel`. Those labels are synthetic:
 * they can never be a business account, so they are locked to `direct`.
 */
const SYNTHETIC_WALK_IN_PARTY_KEYS: ReadonlySet<string> = new Set([
  "walk-in cash",
  "walk-in upi",
]);

export function isSyntheticWalkInParty(name: string): boolean {
  return SYNTHETIC_WALK_IN_PARTY_KEYS.has(normalizePartyKey(name));
}

/**
 * Pre-seeded wholesale (shop) parties. Applied only when `partyChannels`
 * carries no explicit override for the normalized key.
 *
 * `समर्थ` is deliberately absent: it is a separate supplier account (see the
 * hand-written cashbook), not `Hotel Samarth`, and must resolve `direct`.
 */
export const WHOLESALE_DEFAULT_PARTY_NAMES = [
  "Anand Sweets (आनंद)",
  "Anand Sweets",
  "आनंद",
  "Hanuman Corner",
  "Suruchi Sweets (सुरुची)",
  "Suruchi Sweets",
  "सुरुची",
  "Mai",
  "Tatke",
  "Carnival",
  "Hotel Samarth",
  "Yojak Bhide",
] as const;

export const WHOLESALE_DEFAULT_PARTY_KEYS: ReadonlySet<string> = new Set(
  WHOLESALE_DEFAULT_PARTY_NAMES.map((name) => normalizePartyKey(name))
);

export const CHANNEL_LABELS: Record<CustomerChannel, string> = {
  wholesale: "Shop",
  direct: "Direct",
};

export interface UdhariPartySources {
  udhariOrders?: ReadonlyArray<{ customer: string }>;
  udhariPayments?: ReadonlyArray<{ customer: string }>;
  knownUdhariCustomers?: ReadonlyArray<string>;
}

/**
 * Normalized keys for every Udhari business account (orders + payments +
 * remembered customers). Udhari credit buyers are shop accounts by default.
 */
export function collectUdhariPartyKeys(
  sources: UdhariPartySources
): Set<string> {
  const keys = new Set<string>();
  const add = (name: unknown) => {
    if (typeof name !== "string") return;
    const key = normalizePartyKey(name);
    if (key) keys.add(key);
  };
  for (const order of sources.udhariOrders ?? []) add(order.customer);
  for (const payment of sources.udhariPayments ?? []) add(payment.customer);
  for (const customer of sources.knownUdhariCustomers ?? []) add(customer);
  return keys;
}

function includesKey(
  keys: Iterable<string> | null | undefined,
  key: string
): boolean {
  if (!keys) return false;
  for (const candidate of keys) {
    if (normalizePartyKey(candidate) === key) return true;
  }
  return false;
}

/**
 * Case/whitespace-insensitive lookup in an explicit `partyChannels` map.
 * O(1) when keys are already normalized (standard store state), with a safe
 * scan fallback for callers passing unnormalized maps (matches Android).
 */
export function lookupPartyChannelOverride(
  partyChannels: Record<string, CustomerChannel> | null | undefined,
  normalizedKey: string
): CustomerChannel | undefined {
  if (!normalizedKey || !partyChannels) return undefined;
  const direct = partyChannels[normalizedKey];
  if (direct === "wholesale" || direct === "direct") return direct;
  for (const [rawKey, rawValue] of Object.entries(partyChannels)) {
    if (
      (rawValue === "wholesale" || rawValue === "direct") &&
      normalizePartyKey(rawKey) === normalizedKey
    ) {
      return rawValue;
    }
  }
  return undefined;
}

/**
 * Resolve one party name to its channel.
 *
 * Precedence (first match wins):
 * 1. synthetic Walk-in Cash / Walk-in UPI → `direct`, locked even against an
 *    injected `partyChannels` override;
 * 2. explicit `partyChannels[key]` → that value (beats every default);
 * 3. pre-seeded wholesale default OR any Udhari customer → `wholesale`;
 * 4. otherwise → `direct`.
 */
export function resolvePartyChannel(
  name: string,
  partyChannels?: Record<string, CustomerChannel> | null,
  udhariPartyKeys?: Iterable<string> | null
): CustomerChannel {
  if (isSyntheticWalkInParty(name)) return "direct";

  const key = normalizePartyKey(name);
  const explicit = lookupPartyChannelOverride(partyChannels, key);

  if (explicit === "wholesale" || explicit === "direct") return explicit;
  if (!key) return "direct";
  if (WHOLESALE_DEFAULT_PARTY_KEYS.has(key)) return "wholesale";
  if (includesKey(udhariPartyKeys, key)) return "wholesale";
  return "direct";
}

/**
 * Drop invalid entries and canonicalize keys. Used by storage hydration, sync
 * merge and the server validator's helpers so every layer agrees on shape.
 */
export function normalizePartyChannels(
  raw: unknown
): Record<string, CustomerChannel> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result: Record<string, CustomerChannel> = {};
  for (const [rawKey, rawValue] of Object.entries(raw as Record<string, unknown>)) {
    if (rawValue !== "wholesale" && rawValue !== "direct") continue;
    const key = typeof rawKey === "string" ? normalizePartyKey(rawKey) : "";
    if (!key) continue;
    result[key] = rawValue;
  }
  return result;
}

/**
 * Carry an explicit channel override from one party name to another.
 *
 * Used when a Udhari Khata is renamed: without this the old key keeps a stale
 * override (still applied to any future party of that name) while the renamed
 * customer silently falls back to its Udhari `wholesale` default. Keys are
 * normalized, so a case/space-only rename is the same party and collapses to
 * the one existing key.
 *
 * Returns `undefined` when there is nothing to move (the caller must write
 * nothing), otherwise the COMPLETE next map — never a partial one, because
 * `update_settings` replaces the stored map wholesale.
 */
export function movePartyChannelOverride(
  partyChannels: Record<string, CustomerChannel> | null | undefined,
  oldName: string,
  newName: string
): Record<string, CustomerChannel> | undefined {
  const current = normalizePartyChannels(partyChannels);
  const oldKey = normalizePartyKey(oldName);
  const newKey = normalizePartyKey(newName);

  // Same normalized key = the same party: a case/space-only rename leaves one
  // key in place, so there is nothing to move and nothing to duplicate.
  if (!oldKey || !newKey || oldKey === newKey) return undefined;
  if (!(oldKey in current)) return undefined;

  const { [oldKey]: oldChannel, ...rest } = current;
  // A channel already saved for the new name always wins over the old one.
  if (newKey in rest) return rest;
  return { ...rest, [newKey]: oldChannel };
}

/**
 * Strict shape check for an incoming sync payload: a plain object whose keys
 * are non-empty strings and whose values are exactly `"wholesale" | "direct"`.
 * An empty object is valid (it means "no overrides").
 */
export function isValidPartyChannels(raw: unknown): boolean {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  for (const [rawKey, rawValue] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof rawKey !== "string" || rawKey.trim().length === 0) return false;
    if (rawValue !== "wholesale" && rawValue !== "direct") return false;
  }
  return true;
}

/**
 * Exact integer paise for a rupee amount. All ledger money is 2-decimal, so
 * channel totals are summed in paise: `wholesale + direct === total` holds
 * exactly, with no floating-point drift.
 */
export function toPaise(amount: number): number {
  return Number.isFinite(amount) ? Math.round(amount * 100) : 0;
}
