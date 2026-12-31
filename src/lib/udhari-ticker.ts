/**
 * Pure derivation for the desktop (`lg:`+) Udhari Receivables Ticker Bar.
 *
 * Keeps the recovery percentage and status-pill wording out of JSX so the
 * edge cases (zero billed with advance held, overpayment above billed, and
 * fractional paise) are unit-tested without a browser.
 */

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
