import { getClientIp } from "@/lib/server/auth";

export const DAILY_LIVE_ASSISTANT_LIMIT = 200;
export const DAILY_DEMO_ASSISTANT_LIMIT = 30;
const MAX_TRACKED_LIMIT_KEYS = 2000;

interface DailyLimitEntry {
  day: string;
  count: number;
}

const dailyLimits = new Map<string, DailyLimitEntry>();

/** Current IST date parts (`YYYY-MM-DD`, UTC+5:30 with no DST). */
export function getIstDateParts(now = new Date()): {
  today: string;
  dayKey: string;
} {
  const ist = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  const year = ist.getUTCFullYear();
  const month = String(ist.getUTCMonth() + 1).padStart(2, "0");
  const day = String(ist.getUTCDate()).padStart(2, "0");
  const today = `${year}-${month}-${day}`;
  return { today, dayKey: today };
}

/** Strict calendar validation for `YYYY-MM-DD` (rejects e.g. `2026-02-31`). */
export function isValidIsoCalendarDate(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

/**
 * Derive the daily rate-limit bucket key strictly from client IP and session
 * mode (`live` vs `demo`). Deliberately excludes user-supplied `deviceLabel`
 * so a caller cannot bypass the daily quota by rotating `deviceLabel` in
 * `POST /api/auth/pin`.
 */
export function buildAssistantRateLimitKey(
  request: Request,
  demo: boolean
): string {
  return `${getClientIp(request)}::${demo ? "demo" : "live"}`;
}

export function checkAndConsumeAssistantDailyLimit(
  key: string,
  opts?: { demo?: boolean; now?: Date }
): { allowed: boolean; limit: number } {
  const { dayKey } = getIstDateParts(opts?.now);
  const limit = opts?.demo
    ? DAILY_DEMO_ASSISTANT_LIMIT
    : DAILY_LIVE_ASSISTANT_LIMIT;

  // Prune stale days when the in-memory table grows large to bound memory.
  if (dailyLimits.size >= MAX_TRACKED_LIMIT_KEYS) {
    for (const [k, entry] of dailyLimits) {
      if (entry.day !== dayKey) dailyLimits.delete(k);
    }
    if (dailyLimits.size >= MAX_TRACKED_LIMIT_KEYS) {
      const oldestKey = dailyLimits.keys().next().value;
      if (oldestKey !== undefined) dailyLimits.delete(oldestKey);
    }
  }

  const existing = dailyLimits.get(key);
  if (!existing || existing.day !== dayKey) {
    dailyLimits.set(key, { day: dayKey, count: 1 });
    return { allowed: true, limit };
  }
  if (existing.count >= limit) {
    return { allowed: false, limit };
  }
  existing.count += 1;
  return { allowed: true, limit };
}

export function resetAssistantDailyLimitsForTest(): void {
  dailyLimits.clear();
}
