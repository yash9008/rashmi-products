import { normalizeCustomerKey } from "@/lib/udhari";
import type { UdhariBillCutoff } from "@/types/ledger";

/**
 * Strict `YYYY-MM-DD` local-date parser matching Android's
 * `LocalDate.parse(date, DateTimeFormatter.ISO_LOCAL_DATE)` (rejects
 * malformed shapes, impossible calendar dates such as `2026-13-40`, and
 * non-padded days such as `2026-12-2`).
 */
const ISO_LOCAL_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseIsoLocalDateToDayNumber(value: string): number | null {
  const match = ISO_LOCAL_DATE_PATTERN.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12) return null;
  const isLeapYear =
    (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const daysInMonth = [
    31,
    isLeapYear ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ];
  if (day < 1 || day > daysInMonth[month - 1]) return null;
  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(year, month - 1, day);
  return Math.round(date.getTime() / 86_400_000);
}

export interface UdhariBilledAgoCueInput {
  balance: number;
  isMonthly: boolean;
  cutoff: UdhariBillCutoff | null | undefined;
  todayISO: string;
}

/**
 * Quiet caption shown on Regular Udhari customer cards when a prior bill
 * cutoff exists and the customer still has an unpaid balance.
 *
 * Parity with Android v1.27 `formatUdhariBilledAgoCue`: strictly returns `null`
 * for Monthly accounts, cleared/zero/advance/non-finite balances (`<= 0.01`),
 * and missing, blank, malformed, or future cutoff dates.
 */
export function formatUdhariBilledAgoCue({
  balance,
  isMonthly,
  cutoff,
  todayISO,
}: UdhariBilledAgoCueInput): string | null {
  if (isMonthly) return null;
  if (!Number.isFinite(balance) || balance <= 0.01) return null;
  const rawCutoffDate =
    typeof cutoff?.date === "string" ? cutoff.date.trim() : "";
  if (!rawCutoffDate) return null;
  const cutoffDay = parseIsoLocalDateToDayNumber(rawCutoffDate);
  if (cutoffDay === null) return null;
  const today =
    typeof todayISO === "string" ? todayISO.trim() : "";
  const todayDay = parseIsoLocalDateToDayNumber(today);
  if (todayDay === null) return null;
  const daysAgo = todayDay - cutoffDay;
  if (daysAgo < 0) return null;
  if (daysAgo === 0) return "Billed today";
  if (daysAgo === 1) return "Billed yesterday";
  return `Billed ${daysAgo}d ago`;
}

/**
 * Resolve one customer's bill cutoff with the same `trim().toLowerCase()`
 * normalization Android uses for `udhariBillCutoffs` keys. Handles both
 * normalized maps and raw incoming keys that still carry case/whitespace.
 */
export function lookupUdhariBillCutoff(
  cutoffs: Record<string, UdhariBillCutoff> | null | undefined,
  customer: string
): UdhariBillCutoff | null {
  if (!cutoffs || typeof cutoffs !== "object") return null;
  const key = normalizeCustomerKey(customer);
  if (!key) return null;
  const direct = cutoffs[key];
  if (direct && typeof direct === "object") return direct;
  for (const [rawKey, value] of Object.entries(cutoffs)) {
    if (!value || typeof value !== "object") continue;
    if (normalizeCustomerKey(rawKey) === key) return value;
  }
  return null;
}
