import type {
  CashProfile,
  DayRecord,
  EntryType,
  LedgerEntry,
  PaymentMode,
} from "@/types/ledger";

/**
 * Cashbook profiles & per-profile cash-in-pocket helpers.
 *
 * Pure, dependency-light and strictly presentation/attribution level: nothing
 * here touches ledger accounting math (closing cash, P&L, statements). The
 * pouch handoff checklist is a handoff aid, never a second deduction.
 */

export const ACTIVE_PROFILE_STORAGE_KEY = "rojmel.activeProfile.v1";
/** Plain alias so device-local readers can resolve `activeProfileId` directly. */
const ACTIVE_PROFILE_ALIAS_KEY = "activeProfileId";

export const DEFAULT_CASH_PROFILES: ReadonlyArray<CashProfile> = [
  { id: "yash", name: "Yash" },
  { id: "rashmi", name: "Rashmi" },
  { id: "vinod", name: "Vinod" },
];

export function cloneDefaultProfiles(): CashProfile[] {
  return DEFAULT_CASH_PROFILES.map((profile) => ({ ...profile }));
}

function normalizeProfileColor(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Validate/normalize a profiles list. An absent or empty list seeds the
 * built-in defaults so existing stores stay backward compatible.
 */
export function normalizeProfiles(raw: unknown): CashProfile[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return cloneDefaultProfiles();
  }
  const result: CashProfile[] = [];
  const seenIds = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const candidate = item as Partial<CashProfile>;
    const id = typeof candidate.id === "string" ? candidate.id.trim() : "";
    const name =
      typeof candidate.name === "string" ? candidate.name.trim() : "";
    if (!id || !name || seenIds.has(id)) continue;
    seenIds.add(id);
    const color = normalizeProfileColor(candidate.color);
    result.push({ id, name, ...(color ? { color } : {}) });
  }
  return result.length > 0 ? result : cloneDefaultProfiles();
}

/** Strict shape check for incoming sync payloads. */
export function isValidProfiles(raw: unknown): boolean {
  if (!Array.isArray(raw) || raw.length === 0) return false;
  const seenIds = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return false;
    const candidate = item as Partial<CashProfile>;
    if (typeof candidate.id !== "string" || !candidate.id.trim()) return false;
    if (typeof candidate.name !== "string" || !candidate.name.trim()) {
      return false;
    }
    if (
      candidate.color !== undefined &&
      candidate.color !== null &&
      typeof candidate.color !== "string"
    ) {
      return false;
    }
    if (seenIds.has(candidate.id.trim())) return false;
    seenIds.add(candidate.id.trim());
  }
  return true;
}

function makeProfileSlug(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/**
 * Build a new profile from a display name. Returns `null` for a blank name or
 * a duplicate (case-insensitive) of an existing profile name.
 */
export function createProfile(
  name: string,
  existing: ReadonlyArray<CashProfile>
): CashProfile | null {
  const cleanName = name.trim();
  if (!cleanName) return null;
  const lower = cleanName.toLowerCase();
  if (existing.some((profile) => profile.name.trim().toLowerCase() === lower)) {
    return null;
  }
  const base = makeProfileSlug(cleanName) || "profile";
  const usedIds = new Set(existing.map((profile) => profile.id));
  let id = base;
  if (usedIds.has(id)) {
    let suffix = 2;
    while (usedIds.has(`${base}-${suffix}`)) suffix += 1;
    id = `${base}-${suffix}`;
  }
  return { id, name: cleanName };
}

export function normalizePouchHandedOver(
  raw: unknown
): Record<string, boolean> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result: Record<string, boolean> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const id = typeof key === "string" ? key.trim() : "";
    if (!id) continue;
    if (value === true) result[id] = true;
  }
  return result;
}

export function isValidPouchHandedOver(raw: unknown): boolean {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof key !== "string" || key.trim().length === 0) return false;
    if (typeof value !== "boolean") return false;
  }
  return true;
}

export interface PocketPersonSummary {
  profileId: string;
  name: string;
  cashIn: number;
  cashOut: number;
  net: number;
}

/**
 * Per-profile cash pocket math for one day.
 *
 * Strictly `mode === "cash"` entries tagged with `handledBy`: UPI entries may
 * carry attribution for filtering, but never enter pocket math. Untagged
 * historical rows are excluded and remain clean.
 */
export function computePouchHandoff(
  entries: ReadonlyArray<LedgerEntry>,
  profiles: ReadonlyArray<CashProfile>
): PocketPersonSummary[] {
  const buckets = new Map<string, { cashInPaise: number; cashOutPaise: number }>();
  for (const entry of entries) {
    if (entry.mode !== "cash") continue;
    const id = typeof entry.handledBy === "string" ? entry.handledBy.trim() : "";
    if (!id) continue;
    const amount = Number.isFinite(entry.amount) ? entry.amount : 0;
    const paise = Math.round(amount * 100);
    if (paise <= 0) continue;
    const bucket = buckets.get(id) ?? { cashInPaise: 0, cashOutPaise: 0 };
    if (entry.type === "income") bucket.cashInPaise += paise;
    else bucket.cashOutPaise += paise;
    buckets.set(id, bucket);
  }

  const result: PocketPersonSummary[] = [];
  const seen = new Set<string>();
  const pushIfPresent = (profileId: string, name: string) => {
    if (seen.has(profileId)) return;
    const bucket = buckets.get(profileId);
    if (!bucket) return;
    if (bucket.cashInPaise <= 0 && bucket.cashOutPaise <= 0) return;
    seen.add(profileId);
    const cashIn = bucket.cashInPaise / 100;
    const cashOut = bucket.cashOutPaise / 100;
    result.push({
      profileId,
      name,
      cashIn,
      cashOut,
      net: Math.round((bucket.cashInPaise - bucket.cashOutPaise)) / 100,
    });
  };

  for (const profile of profiles) {
    pushIfPresent(profile.id, profile.name);
  }
  // Unknown/legacy tags (e.g. a device whose profile list has not synced yet)
  // still render with their id so no tagged cash silently disappears.
  for (const id of buckets.keys()) {
    pushIfPresent(id, id);
  }
  return result;
}

export function resolveProfileName(
  profiles: ReadonlyArray<CashProfile>,
  profileId?: string | null
): string | undefined {
  if (!profileId) return undefined;
  return profiles.find((profile) => profile.id === profileId)?.name;
}

/**
 * Resolve the per-entry attribution override.
 *
 * `undefined` means "no explicit choice yet" and follows the device's active
 * profile. `null` is an explicit Pouch / Unassigned selection and must stay
 * `null` even when an active profile exists. Anything else is the chosen
 * profile id, trimmed (blank becomes `null`).
 */
export function resolveEffectiveHandledBy(
  override: string | null | undefined,
  activeProfileId: string | null
): string | null {
  if (override === undefined) {
    const active = activeProfileId?.trim() ?? "";
    return active || null;
  }
  if (override === null) return null;
  const trimmed = override.trim();
  return trimmed || null;
}

export interface UnassignedHandledByCopy {
  shortLabel: string;
  triggerLabel: string;
  touchTriggerLabel: string;
  menuLabel: string;
  menuHint?: string;
}

/**
 * Presentation copy for the "no profile" option in `ByProfilePill`.
 *
 * Cash entries with no profile are paid straight from / into the box pouch
 * (skipping the pocket handoff), while UPI entries are simply unassigned.
 */
export function getUnassignedHandledByCopy(
  mode?: PaymentMode,
  entryType?: EntryType
): UnassignedHandledByCopy {
  if (mode === "cash") {
    return {
      shortLabel: "Pouch",
      triggerLabel:
        entryType === "expense"
          ? "From: Pouch"
          : entryType === "income"
            ? "To: Pouch"
            : "By: Pouch",
      touchTriggerLabel:
        entryType === "expense"
          ? "From Pouch"
          : entryType === "income"
            ? "To Pouch"
            : "By Pouch",
      menuLabel:
        entryType === "expense"
          ? "Pouch (Paid from box)"
          : entryType === "income"
            ? "Pouch (Direct to box)"
            : "Pouch (Direct from box)",
      menuHint: "Skips pocket handoff",
    };
  }
  return {
    shortLabel: "Unassigned",
    triggerLabel: "By: Unassigned",
    touchTriggerLabel: "By Person",
    menuLabel: "Unassigned",
    menuHint: undefined,
  };
}

export function collectUsedProfileIds(days: Record<string, DayRecord>): Set<string> {
  const used = new Set<string>();
  for (const day of Object.values(days)) {
    for (const entry of day.entries) {
      if (entry.handledBy && entry.handledBy.trim()) {
        used.add(entry.handledBy.trim());
      }
    }
  }
  return used;
}

export function profileInitial(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "?";
  const first = Array.from(trimmed)[0] ?? "?";
  return first.toUpperCase();
}

/* ----------------------- Device-local active profile ---------------------- */

export function readActiveProfileId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw =
      window.localStorage.getItem(ACTIVE_PROFILE_STORAGE_KEY) ??
      window.localStorage.getItem(ACTIVE_PROFILE_ALIAS_KEY);
    if (!raw) return null;
    const trimmed = raw.trim();
    return trimmed.length > 0 ? trimmed : null;
  } catch {
    return null;
  }
}

export function writeActiveProfileId(profileId: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(ACTIVE_PROFILE_STORAGE_KEY, profileId);
    window.localStorage.setItem(ACTIVE_PROFILE_ALIAS_KEY, profileId);
  } catch {
    // Ignore quota/storage errors cleanly.
  }
}

export function clearActiveProfileId(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(ACTIVE_PROFILE_STORAGE_KEY);
    window.localStorage.removeItem(ACTIVE_PROFILE_ALIAS_KEY);
  } catch {
    // Ignore storage errors cleanly.
  }
}
