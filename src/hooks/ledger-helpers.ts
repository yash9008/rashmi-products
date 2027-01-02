import type { SyncOperation } from "@/types/sync";
import type { LedgerStore } from "@/types/ledger";

export const RETRY_DELAYS_MS = [500, 1500, 3000] as const;
export const POLL_INTERVAL_MS = 30_000;

export type AuthState = "checking" | "locked" | "misconfigured" | "unlocked";

export type CommitMutationFn = (
  updater: (prev: LedgerStore) => LedgerStore,
  ops: SyncOperation[],
  opts?: { debounceMs?: number }
) => void;

export function clampToToday(date: string, today?: string | null): string {
  return today && date > today ? today : date;
}

export function roundMoney(value: number): number {
  return Number.isFinite(value) ? Math.round(value * 100) / 100 : 0;
}

export function prependUniqueLabel(list: string[], value: string): string[] {
  const trimmed = value.trim();
  if (!trimmed) return list;
  const lower = trimmed.toLowerCase();
  if (list.some((item) => item.trim().toLowerCase() === lower)) {
    return list;
  }
  return [trimmed, ...list];
}

export function extractUdhariPaymentNote(entryNote?: string): string | undefined {
  if (!entryNote) return undefined;
  const trimmed = entryNote.trim();
  if (!trimmed || trimmed === "Udhari payment") return undefined;
  if (trimmed.startsWith("Udhari · ")) {
    return trimmed.slice("Udhari · ".length).trim() || undefined;
  }
  return trimmed;
}
