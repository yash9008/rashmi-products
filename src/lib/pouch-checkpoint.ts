import type { CashBoxMode, DayRecord } from "@/types/ledger";

/**
 * The most recent physical pouch count at or before the day being viewed.
 *
 * The owner counts and rubber-bands the entire pouch roughly every 10 days.
 * From the next day the recorded count becomes the carried opening cash, so
 * the Cashbook can show how much new loose cash has accumulated since that
 * verified bundle.
 */
export interface PouchCheckpoint {
  /** YYYY-MM-DD of the most recent verified count. */
  verifiedDate: string;
  /** `actualCashCount` recorded on `verifiedDate` (2dp). */
  verifiedAmount: number;
  /** `currentClosingCash - verifiedAmount` in exact paise (2dp, never -0). */
  newCashSince: number;
  /** Calendar days from `verifiedDate` to `upToDate` (>= 0). */
  daysSince: number;
  /** True when the checkpoint was recorded on `upToDate` itself. */
  isSameDay: boolean;
}

type PouchDayLike = Pick<DayRecord, "date" | "actualCashCount">;

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Two-decimal money rounding that never returns `-0`. */
function roundMoney(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/** UTC midnight timestamp for a YYYY-MM-DD string, or null if malformed. */
function utcMidnight(date: string): number | null {
  const match = ISO_DATE_RE.exec(date);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ms = Date.UTC(year, month - 1, day);
  if (!Number.isFinite(ms)) return null;
  // Reject impossible dates that Date.UTC would silently roll over.
  const check = new Date(ms);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return ms;
}

function calendarDaysBetween(fromDate: string, toDate: string): number {
  const from = utcMidnight(fromDate);
  const to = utcMidnight(toDate);
  if (from === null || to === null) return 0;
  return Math.max(0, Math.round((to - from) / 86_400_000));
}

/**
 * Find the latest verified pouch count that still applies to `upToDate`.
 *
 * - `monthly-reset`: checkpoints from an earlier month are ignored because the
 *   cash box resets to ₹0 on the 1st of every month.
 * - `daily-zero`: the box starts fresh every morning, so only a count recorded
 *   on `upToDate` itself applies.
 * - `continuous`: any checkpoint at or before `upToDate` carries forward.
 */
export function findLatestPouchCheckpoint(
  days: Record<string, PouchDayLike>,
  upToDate: string,
  currentClosingCash: number,
  cashBoxMode: CashBoxMode
): PouchCheckpoint | null {
  if (!upToDate || utcMidnight(upToDate) === null) return null;
  const targetMonth = upToDate.slice(0, 7);

  let latestDate: string | null = null;
  let latestAmount = 0;

  for (const day of Object.values(days)) {
    if (!day || typeof day.date !== "string") continue;
    const date = day.date;
    if (date > upToDate) continue;
    if (utcMidnight(date) === null) continue;

    const count = day.actualCashCount;
    if (
      typeof count !== "number" ||
      !Number.isFinite(count) ||
      count < 0
    ) {
      continue;
    }

    if (
      cashBoxMode === "monthly-reset" &&
      date.slice(0, 7) !== targetMonth
    ) {
      continue;
    }
    if (cashBoxMode === "daily-zero" && date !== upToDate) {
      continue;
    }

    if (latestDate === null || date > latestDate) {
      latestDate = date;
      latestAmount = roundMoney(count);
    }
  }

  if (latestDate === null) return null;

  const closing = Number.isFinite(currentClosingCash) ? currentClosingCash : 0;
  const newCashSince = roundMoney(closing - latestAmount);

  return {
    verifiedDate: latestDate,
    verifiedAmount: latestAmount,
    newCashSince,
    daysSince: calendarDaysBetween(latestDate, upToDate),
    isSameDay: latestDate === upToDate,
  };
}
