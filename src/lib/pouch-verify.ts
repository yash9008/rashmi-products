import type { PouchCheckpoint } from "@/lib/pouch-checkpoint";
import type { CashBoxMode, DaySummary } from "@/types/ledger";

export type PouchCutoff = "prior" | "today";

export interface PouchCutoffTargets {
  priorDate: string | null;
  priorExpectedCash: number | null;
  priorExistingCount: number | null;
  todayDate: string;
  todayExpectedCash: number;
  todayExistingCount: number | null;
  hasTodayCashActivity: boolean;
  showCutoffToggle: boolean;
  defaultCutoff: "prior" | "today";
}

export interface PouchCountEvaluation {
  /** Day the parsed count would be saved against. */
  targetDate: string;
  /** Book closing cash for `targetDate`. */
  expectedCash: number;
  /** Parsed count rounded to 2dp (never -0). */
  parsed: number;
  /** `parsed - expectedCash` rounded to 2dp (never -0). */
  variance: number;
  /**
   * True when counting against today's closing cash exactly matches the prior
   * day's book closing instead (classic "counted before today's cash" mistake).
   */
  matchesPriorInstead: boolean;
  /** Non-zero variances must never silently auto-save on blur/close. */
  requiresExplicitConfirm: boolean;
}

export interface EvaluatePouchCountInputArgs {
  rawInput: string;
  cutoff: PouchCutoff;
  targets: PouchCutoffTargets;
}

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Two-decimal money rounding that never returns `-0`. */
function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function normalizeCount(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return null;
  }
  return roundMoney(value);
}

function isValidIsoDate(value: string): boolean {
  const match = ISO_DATE_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ms = Date.UTC(year, month - 1, day);
  if (!Number.isFinite(ms)) return false;
  const check = new Date(ms);
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

function sameYearMonth(a: string, b: string): boolean {
  return a.slice(0, 7) === b.slice(0, 7);
}

/**
 * UTC-safe calendar previous day (`YYYY-MM-DD`).
 * Returns null for malformed dates or dates `Date.UTC` would roll over.
 */
export function previousIsoDate(isoDate: string): string | null {
  if (!isValidIsoDate(isoDate)) return null;
  const [year, month, day] = isoDate.split("-").map(Number);
  const ms = Date.UTC(year, month - 1, day);
  const prev = new Date(ms - 86_400_000);
  const prevYear = String(prev.getUTCFullYear()).padStart(4, "0");
  const prevMonth = String(prev.getUTCMonth() + 1).padStart(2, "0");
  const prevDay = String(prev.getUTCDate()).padStart(2, "0");
  return `${prevYear}-${prevMonth}-${prevDay}`;
}

/**
 * Resolve which day's book closing cash the pouch count could refer to.
 *
 * When the owner counts the accumulated pouch *before* adding today's cash,
 * the figure matches the prior day's book closing. We expose that prior
 * target only when the cash box actually carried forward from it — never
 * leaking yesterday across a monthly reset, and never across a fresh ₹0 day.
 */
export function resolvePouchCutoffTargets(
  summary: DaySummary,
  allSummaries: Record<string, DaySummary>,
  cashBoxMode: CashBoxMode
): PouchCutoffTargets {
  const todayDate = summary.date;
  const todayExpectedCash = roundMoney(summary.closingCash);
  const todayExistingCount = normalizeCount(summary.actualCashCount);

  let priorDate: string | null = null;

  if (cashBoxMode !== "daily-zero") {
    const monthGuardAllows = (candidate: string) =>
      cashBoxMode === "continuous" || sameYearMonth(candidate, summary.date);

    if (summary.openingSource === "carried" && summary.carriedFromDate) {
      const candidate = summary.carriedFromDate;
      if (isValidIsoDate(candidate) && monthGuardAllows(candidate)) {
        priorDate = candidate;
      }
    } else if (
      summary.openingSource !== "zero" &&
      summary.openingSource !== "month-reset" &&
      summary.openingCash > 0
    ) {
      const candidate = previousIsoDate(summary.date);
      if (candidate !== null && monthGuardAllows(candidate)) {
        priorDate = candidate;
      }
    }
  }

  const priorSummary = priorDate ? allSummaries[priorDate] : undefined;
  // Must use the prior day's book `closingCash` (not `effectiveClosingCash`) so
  // it lines up with accounting.ts's `countVariance = actualCashCount - closingCash`.
  const priorExpectedCash = priorDate
    ? roundMoney(priorSummary?.closingCash ?? summary.openingCash)
    : null;
  const priorExistingCount = priorDate
    ? normalizeCount(priorSummary?.actualCashCount)
    : null;

  const hasTodayCashActivity =
    summary.cashIncome > 0 ||
    summary.cashExpenses > 0 ||
    summary.cashAdded > 0 ||
    summary.cashDeposited > 0 ||
    summary.closingCash !== summary.openingCash;

  return {
    priorDate,
    priorExpectedCash,
    priorExistingCount,
    todayDate,
    todayExpectedCash,
    todayExistingCount,
    hasTodayCashActivity,
    showCutoffToggle: priorDate !== null && hasTodayCashActivity,
    defaultCutoff: "today",
  };
}

/**
 * Parse and evaluate a typed pouch count against the selected cutoff target.
 * Returns null for blank, negative, or non-numeric input.
 */
export function evaluatePouchCountInput({
  rawInput,
  cutoff,
  targets,
}: EvaluatePouchCountInputArgs): PouchCountEvaluation | null {
  const trimmed = rawInput.trim();
  if (trimmed === "") return null;
  const numeric = Number(trimmed);
  if (!Number.isFinite(numeric) || numeric < 0) return null;
  const parsed = roundMoney(numeric);

  const usePrior =
    cutoff === "prior" &&
    targets.priorDate !== null &&
    targets.priorExpectedCash !== null;
  const targetDate = usePrior ? targets.priorDate! : targets.todayDate;
  const expectedCash = roundMoney(
    usePrior ? targets.priorExpectedCash! : targets.todayExpectedCash
  );

  const variance = roundMoney(parsed - expectedCash);
  const matchesPriorInstead =
    cutoff === "today" &&
    targets.priorDate !== null &&
    targets.priorExpectedCash !== null &&
    variance !== 0 &&
    roundMoney(parsed - targets.priorExpectedCash) === 0;

  return {
    targetDate,
    expectedCash,
    parsed,
    variance,
    matchesPriorInstead,
    requiresExplicitConfirm: variance !== 0,
  };
}

/** True once the pouch has gone `thresholdDays` (default 10) without a count. */
export function isPouchVerificationDue(
  checkpoint: PouchCheckpoint | null,
  thresholdDays = 10
): boolean {
  return checkpoint !== null && checkpoint.daysSince >= thresholdDays;
}
