import { createBlankDayRecord } from "@/lib/accounting";
import type {
  DayRecord,
  LedgerEntry,
  LedgerStore,
  PaymentMode,
} from "@/types/ledger";

/**
 * Pure integer-paise helpers for the Web split-payment single-vendor expense
 * composer. A split is UI-only: it expands into ordinary `LedgerEntry` rows
 * (one standard expense row per payment leg), so the database schema, sync
 * protocol and every existing report stay untouched.
 */

export const MIN_SPLIT_EXPENSE_LEGS = 2;
export const MAX_SPLIT_EXPENSE_LEGS = 3;
export const SPLIT_EXPENSE_MODES: readonly PaymentMode[] = ["cash", "upi"];

export type SplitExpenseErrorCode =
  | "invalid-total"
  | "invalid-leg-count"
  | "empty-leg"
  | "invalid-mode"
  | "invalid-amount"
  | "non-positive-leg"
  | "duplicate-leg"
  | "sum-mismatch"
  | "missing-party";

export interface SplitExpenseIssue {
  code: SplitExpenseErrorCode;
  message: string;
  legIndex?: number;
}

export interface SplitExpenseLegInput {
  mode: PaymentMode | string;
  amount: number | null | undefined;
}

export interface ValidatedSplitLeg {
  mode: PaymentMode;
  amountPaise: number;
  amount: number;
}

export type SplitExpenseValidationResult =
  | {
      ok: true;
      totalPaise: number;
      totalAmount: number;
      legs: ValidatedSplitLeg[];
    }
  | {
      ok: false;
      errors: SplitExpenseIssue[];
    };

export interface SplitRemainderResult {
  status: "invalid-total" | "remaining" | "exact" | "over";
  totalPaise: number | null;
  /** Sum of the entered legs, in signed integer paise. */
  enteredPaise: number;
  /** `total - entered` in signed integer paise (0 for invalid total). */
  remainingPaise: number;
  /** `remainingPaise / 100` (signed rupees). */
  remainingAmount: number;
  /** Positive amount by which entered legs exceed the total. */
  overAllocatedPaise: number;
  overAllocatedAmount: number;
  /** True only when the remaining amount is strictly positive. */
  canAutoFill: boolean;
  /** Exact remainder for the last leg, or `null` when it cannot be filled. */
  autoFillAmount: number | null;
  /** Input-ready remainder string, or `""` when it cannot be filled. */
  autoFillInput: string;
}

export interface SplitExpenseEntryOptions {
  party: string;
  note?: string;
  handledBy?: string | null;
  personalUpi?: boolean;
  accrualMonth?: string;
}

/**
 * Standard expense payload for one leg. Every leg keeps the same `party` (and
 * base note) so vendor/category rollups aggregate exactly like a manual row.
 * No split/batch identifier is stored — the batch id list lives only in the
 * Undo toast closure.
 */
export interface SplitExpenseEntryPayload {
  type: "expense";
  party: string;
  note?: string;
  amount: number;
  mode: PaymentMode;
  handledBy?: string | null;
  personalUpi?: boolean;
  accrualMonth?: string;
}

export type BuildSplitExpenseResult =
  | {
      ok: true;
      totalPaise: number;
      totalAmount: number;
      entries: SplitExpenseEntryPayload[];
    }
  | {
      ok: false;
      errors: SplitExpenseIssue[];
    };

export function amountToPaise(amount: unknown): number | null {
  if (typeof amount !== "number" || !Number.isFinite(amount)) return null;
  const paise = Math.round(amount * 100);
  if (!Number.isSafeInteger(paise)) return null;
  return paise;
}

export function paiseToAmount(paise: number): number {
  return Math.round(paise) / 100;
}

/**
 * Render integer paise as an input-safe decimal string ("1794", "1294.20").
 * Built from integer parts so it never inherits float formatting drift.
 */
export function paiseToInputString(paise: number): string {
  if (!Number.isFinite(paise)) return "";
  const rounded = Math.round(paise);
  if (rounded <= 0) return "";
  const whole = Math.floor(rounded / 100);
  const fraction = rounded % 100;
  if (fraction === 0) return String(whole);
  return `${whole}.${String(fraction).padStart(2, "0")}`;
}

/**
 * Given the total bill and the legs already entered (`0..n-2`), compute the
 * exact remaining amount for the last leg in integer paise. When entered legs
 * exceed the total the remainder is reported as over-allocation and the
 * auto-fill value is clamped to empty — a negative/zero last leg can never be
 * produced here (and is rejected again by the strict validator).
 */
export function computeSplitRemainder(
  totalAmount: number | null | undefined,
  enteredLegAmounts: ReadonlyArray<number | null | undefined>
): SplitRemainderResult {
  const totalPaise = amountToPaise(totalAmount);
  if (totalPaise === null || totalPaise <= 0) {
    return {
      status: "invalid-total",
      totalPaise: null,
      enteredPaise: 0,
      remainingPaise: 0,
      remainingAmount: 0,
      overAllocatedPaise: 0,
      overAllocatedAmount: 0,
      canAutoFill: false,
      autoFillAmount: null,
      autoFillInput: "",
    };
  }

  let enteredPaise = 0;
  for (const amount of enteredLegAmounts) {
    const paise = amountToPaise(amount);
    if (paise !== null) enteredPaise += paise;
  }

  const remainingPaise = totalPaise - enteredPaise;
  const overAllocatedPaise = Math.max(0, -remainingPaise);
  const status =
    remainingPaise < 0
      ? "over"
      : remainingPaise === 0
        ? "exact"
        : "remaining";
  const canAutoFill = remainingPaise > 0;

  return {
    status,
    totalPaise,
    enteredPaise,
    remainingPaise,
    remainingAmount: paiseToAmount(remainingPaise),
    overAllocatedPaise,
    overAllocatedAmount: paiseToAmount(overAllocatedPaise),
    canAutoFill,
    autoFillAmount: canAutoFill ? paiseToAmount(remainingPaise) : null,
    autoFillInput: canAutoFill ? paiseToInputString(remainingPaise) : "",
  };
}

function formatPaiseForMessage(paise: number): string {
  const abs = Math.abs(Math.round(paise));
  const whole = Math.floor(abs / 100);
  const fraction = abs % 100;
  const grouped = whole.toLocaleString("en-IN");
  const body =
    fraction === 0 ? grouped : `${grouped}.${String(fraction).padStart(2, "0")}`;
  return paise < 0 ? `−₹${body}` : `₹${body}`;
}

/**
 * Strict validator for a split expense. Everything is checked in integer
 * paise after a single `Math.round(amount * 100)` conversion per amount.
 */
export function validateSplitExpense(
  totalAmount: number,
  legs: ReadonlyArray<SplitExpenseLegInput>
): SplitExpenseValidationResult {
  const errors: SplitExpenseIssue[] = [];
  const totalPaise = amountToPaise(totalAmount);
  if (totalPaise === null || totalPaise <= 0) {
    errors.push({
      code: "invalid-total",
      message: "Enter a total bill greater than ₹0.",
    });
  }

  if (
    !Array.isArray(legs) ||
    legs.length < MIN_SPLIT_EXPENSE_LEGS ||
    legs.length > MAX_SPLIT_EXPENSE_LEGS
  ) {
    errors.push({
      code: "invalid-leg-count",
      message: `A split expense needs ${MIN_SPLIT_EXPENSE_LEGS} or ${MAX_SPLIT_EXPENSE_LEGS} payment legs.`,
    });
    return { ok: false, errors };
  }

  const parsedLegs: Array<{ mode: PaymentMode; amountPaise: number } | null> = [];
  let allLegsValid = true;

  legs.forEach((leg, index) => {
    const legNumber = index + 1;
    if (!leg || typeof leg !== "object") {
      errors.push({
        code: "invalid-amount",
        message: `Leg ${legNumber}: enter a valid amount.`,
        legIndex: index,
      });
      parsedLegs.push(null);
      allLegsValid = false;
      return;
    }

    if (leg.mode !== "cash" && leg.mode !== "upi") {
      errors.push({
        code: "invalid-mode",
        message: `Leg ${legNumber}: payment mode must be Cash or UPI.`,
        legIndex: index,
      });
      allLegsValid = false;
    }

    if (leg.amount === null || leg.amount === undefined) {
      errors.push({
        code: "empty-leg",
        message: `Leg ${legNumber}: enter an amount.`,
        legIndex: index,
      });
      parsedLegs.push(null);
      allLegsValid = false;
      return;
    }

    const paise = amountToPaise(leg.amount);
    if (paise === null) {
      errors.push({
        code: "invalid-amount",
        message: `Leg ${legNumber}: enter a valid amount.`,
        legIndex: index,
      });
      parsedLegs.push(null);
      allLegsValid = false;
      return;
    }

    if (paise <= 0) {
      errors.push({
        code: "non-positive-leg",
        message: `Leg ${legNumber}: amount must be greater than ₹0.`,
        legIndex: index,
      });
      parsedLegs.push(null);
      allLegsValid = false;
      return;
    }

    if (leg.mode !== "cash" && leg.mode !== "upi") {
      parsedLegs.push(null);
      return;
    }

    parsedLegs.push({ mode: leg.mode, amountPaise: paise });
  });

  const seenLegs = new Map<string, number>();
  parsedLegs.forEach((leg, index) => {
    if (!leg) return;
    const key = `${leg.mode}:${leg.amountPaise}`;
    const firstIndex = seenLegs.get(key);
    if (firstIndex !== undefined) {
      errors.push({
        code: "duplicate-leg",
        message: `Leg ${index + 1}: duplicates leg ${firstIndex + 1} (same mode and amount).`,
        legIndex: index,
      });
    } else {
      seenLegs.set(key, index);
    }
  });

  if (
    totalPaise !== null &&
    totalPaise > 0 &&
    allLegsValid &&
    parsedLegs.length === legs.length
  ) {
    const sumPaise = parsedLegs.reduce(
      (sum, leg) => sum + (leg?.amountPaise ?? 0),
      0
    );
    if (sumPaise !== totalPaise) {
      const diffPaise = totalPaise - sumPaise;
      const direction = diffPaise > 0 ? "short" : "over";
      errors.push({
        code: "sum-mismatch",
        message: `Legs add up to ${formatPaiseForMessage(sumPaise)} — ${direction} by ${formatPaiseForMessage(Math.abs(diffPaise))} (total bill ${formatPaiseForMessage(totalPaise)}).`,
      });
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    totalPaise: totalPaise as number,
    totalAmount: paiseToAmount(totalPaise as number),
    legs: parsedLegs.map((leg) => ({
      mode: leg!.mode,
      amountPaise: leg!.amountPaise,
      amount: paiseToAmount(leg!.amountPaise),
    })),
  };
}

/**
 * Validate and expand a split into standard expense entry payloads. Party is
 * kept identical across every leg; the user's note is preserved as-is on each
 * leg (the row's own Cash/UPI badge already makes each leg clear).
 */
export function buildSplitExpenseEntries(
  totalAmount: number,
  legs: ReadonlyArray<SplitExpenseLegInput>,
  options: SplitExpenseEntryOptions
): BuildSplitExpenseResult {
  const validation = validateSplitExpense(totalAmount, legs);
  const errors: SplitExpenseIssue[] = validation.ok
    ? []
    : [...validation.errors];

  const party =
    typeof options?.party === "string" ? options.party.trim() : "";
  if (!party) {
    errors.push({
      code: "missing-party",
      message: "Enter a label for this expense.",
    });
  }

  if (!validation.ok || errors.length > 0) {
    return { ok: false, errors };
  }

  const note =
    typeof options.note === "string" && options.note.trim()
      ? options.note.trim()
      : undefined;
  const handledBy =
    options.handledBy === null
      ? null
      : typeof options.handledBy === "string" && options.handledBy.trim()
        ? options.handledBy.trim()
        : undefined;
  const accrualMonth =
    typeof options.accrualMonth === "string" && options.accrualMonth.trim()
      ? options.accrualMonth.trim()
      : undefined;

  const entries: SplitExpenseEntryPayload[] = validation.legs.map((leg) => ({
    type: "expense",
    party,
    ...(note ? { note } : {}),
    amount: leg.amount,
    mode: leg.mode,
    ...(handledBy !== undefined ? { handledBy } : {}),
    ...(options.personalUpi === true ? { personalUpi: true } : {}),
    ...(accrualMonth ? { accrualMonth } : {}),
  }));

  return {
    ok: true,
    totalPaise: validation.totalPaise,
    totalAmount: validation.totalAmount,
    entries,
  };
}

function getDayOrDefault(store: LedgerStore, date: string): DayRecord {
  return store.days[date] ?? createBlankDayRecord(date);
}

/**
 * Append every leg of a split batch to one day in a single immutable store
 * update (paired with one sync batch in the caller).
 */
export function appendSplitExpenseEntries(
  store: LedgerStore,
  date: string,
  entries: ReadonlyArray<LedgerEntry>
): LedgerStore {
  if (entries.length === 0) return store;
  const day = getDayOrDefault(store, date);
  return {
    ...store,
    days: {
      ...store.days,
      [date]: {
        ...day,
        entries: [...day.entries, ...entries],
      },
    },
  };
}

/**
 * Atomically remove every id in a split batch from one day. Any pre-existing
 * rows (and their order) are kept untouched; ids not present are ignored.
 */
export function removeSplitExpenseEntries(
  store: LedgerStore,
  date: string,
  entryIds: ReadonlyArray<string>
): LedgerStore {
  if (entryIds.length === 0) return store;
  const day = store.days[date];
  if (!day) return store;
  const idSet = new Set(entryIds);
  const nextEntries = day.entries.filter((entry) => !idSet.has(entry.id));
  if (nextEntries.length === day.entries.length) return store;
  return {
    ...store,
    days: {
      ...store.days,
      [date]: {
        ...day,
        entries: nextEntries,
      },
    },
  };
}
