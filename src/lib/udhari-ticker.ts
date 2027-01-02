/**
 * Pure derivation for the desktop (`lg:`+) Udhari Receivables Ticker Bar.
 *
 * Keeps the recovery percentage and status-pill wording out of JSX so the
 * edge cases (zero billed with advance held, overpayment above billed, and
 * fractional paise) are unit-tested without a browser.
 */

import { formatINR, formatMonthNameShort } from "@/lib/format";
import type {
  UdhariMonthCohort,
  UdhariMonthCohortSummary,
} from "@/lib/udhari";

export interface UdhariTickerInput {
  totalBilled: number;
  totalPaid: number;
  totalAdvance: number;
  pendingCustomerCount: number;
  settledCustomerCount: number;
  advanceCustomerCount: number;
  orderCount: number;
  paymentCount: number;
}

export type UdhariTickerTone = "udhari" | "income";

export interface UdhariTickerPill {
  label: string;
  tone: UdhariTickerTone;
}

export interface UdhariTickerMeta {
  /** Clamped 0..100 share of billed totals collected, or null when nothing was billed. */
  recoveryPercent: number | null;
  /** `63.8% recovery`, `100% collected`, or null when nothing was billed. */
  recoveryLabel: string | null;
  /** `X due` while customers owe, `All settled` once orders exist and nobody owes, else null. */
  statusPill: UdhariTickerPill | null;
}

function roundOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

export function computeUdhariTickerMeta({
  totalBilled,
  totalPaid,
  pendingCustomerCount,
  orderCount,
}: UdhariTickerInput): UdhariTickerMeta {
  let recoveryPercent: number | null = null;
  if (Number.isFinite(totalBilled) && totalBilled > 0) {
    const paid = Number.isFinite(totalPaid) ? totalPaid : 0;
    const raw = (paid / totalBilled) * 100;
    if (Number.isFinite(raw)) {
      recoveryPercent = roundOneDecimal(Math.min(100, Math.max(0, raw)));
    }
  }

  const recoveryLabel =
    recoveryPercent === null
      ? null
      : recoveryPercent >= 100
        ? "100% collected"
        : `${recoveryPercent}% recovery`;

  const statusPill: UdhariTickerPill | null =
    pendingCustomerCount > 0
      ? { label: `${pendingCustomerCount} due`, tone: "udhari" }
      : orderCount > 0
        ? { label: "All settled", tone: "income" }
        : null;

  return { recoveryPercent, recoveryLabel, statusPill };
}

export interface UdhariTickerCellModel {
  label: string;
  amount: number;
  sublabel: string;
  tone: "udhari" | "income" | "muted" | "neutral";
}

export interface UdhariTickerModel {
  mode: "all" | "month";
  heroLabel: string;
  heroAmount: number;
  statusPill: UdhariTickerPill | null;
  cells: [UdhariTickerCellModel, UdhariTickerCellModel];
  advancesHeld: number;
  advancesLabel: string | null;
}

export interface UdhariTickerModelInput {
  cohorts: UdhariMonthCohortSummary;
  selectedMonthKey: string | null;
  currentYearMonth: string;
  totalPending: number;
  totalAdvance: number;
  pendingCustomerCount: number;
  advanceCustomerCount: number;
  orderCount: number;
}

/**
 * Live aging / month-cohort model for the tablet + desktop Receivables Ticker.
 * Lifetime cumulative Billed/Collected are intentionally gone: in All Unpaid
 * the bar shows `Prior months` + `New in {Month}` (never a misleading
 * `Recd` subtraction), and with a month selected it shows that month's
 * `Billed` + `Cleared (Z%)`.
 */
export function buildUdhariTickerModel({
  cohorts,
  selectedMonthKey,
  currentYearMonth,
  totalPending,
  totalAdvance,
  pendingCustomerCount,
  advanceCustomerCount,
  orderCount,
}: UdhariTickerModelInput): UdhariTickerModel {
  const safeAdvance =
    Number.isFinite(totalAdvance) && totalAdvance > 0 ? totalAdvance : 0;
  const advancesHeld = safeAdvance;
  const advancesLabel =
    safeAdvance > 0
      ? `Advances held ${formatINR(safeAdvance)}${
          advanceCustomerCount > 0 ? ` (${advanceCustomerCount})` : ""
        }`
      : null;

  const selectedMonth: UdhariMonthCohort | undefined = selectedMonthKey
    ? cohorts.months.find((month) => month.yearMonth === selectedMonthKey)
    : undefined;

  if (selectedMonth) {
    const billedLabel = `${selectedMonth.orderCount} ${
      selectedMonth.orderCount === 1 ? "order" : "orders"
    }`;
    return {
      mode: "month",
      heroLabel: `${selectedMonth.label} Unpaid`,
      heroAmount: selectedMonth.unpaid,
      statusPill:
        selectedMonth.pendingCustomerCount > 0
          ? {
              label: `${selectedMonth.pendingCustomerCount} due`,
              tone: "udhari",
            }
          : selectedMonth.billed > 0
            ? { label: "All cleared", tone: "income" }
            : null,
      cells: [
        {
          label: "Billed",
          amount: selectedMonth.billed,
          sublabel: billedLabel,
          tone: "muted",
        },
        {
          label: `Cleared (${selectedMonth.clearedPercent}%)`,
          amount: selectedMonth.cleared,
          sublabel: `${selectedMonth.clearedCustomerCount} cleared · ${selectedMonth.pendingCustomerCount} pending`,
          tone: "income",
        },
      ],
      advancesHeld,
      advancesLabel,
    };
  }

  const currentShort = formatMonthNameShort(currentYearMonth);
  const priorMonthCount = cohorts.priorMonthLabels.length;
  const priorSublabel =
    priorMonthCount === 0
      ? "Nothing older"
      : priorMonthCount === 1
        ? `${formatMonthNameShort(cohorts.priorMonthLabels[0])} still unpaid`
        : `${priorMonthCount} months still unpaid`;
  return {
    mode: "all",
    heroLabel: "Pending Udhari",
    heroAmount: totalPending,
    statusPill:
      pendingCustomerCount > 0
        ? { label: `${pendingCustomerCount} due`, tone: "udhari" }
        : orderCount > 0
          ? { label: "All settled", tone: "income" }
          : null,
    cells: [
      {
        label: "Prior months",
        amount: cohorts.priorMonthsUnpaid,
        sublabel: priorSublabel,
        tone: cohorts.priorMonthsUnpaid > 0 ? "udhari" : "muted",
      },
      {
        label: `New in ${currentShort}`,
        amount: cohorts.currentMonthUnpaid,
        sublabel: `Billed ${formatINR(cohorts.currentMonthBilled)} in ${currentShort}`,
        // Neutral on purpose: amber stays reserved for chase-first balances
        // (Pending Udhari hero + Prior months), so fresh credit reads quieter.
        tone: cohorts.currentMonthUnpaid > 0 ? "neutral" : "muted",
      },
    ],
    advancesHeld,
    advancesLabel,
  };
}
