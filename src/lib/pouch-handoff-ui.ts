import type { PocketPersonSummary } from "@/lib/cash-profiles";
import { formatINR } from "@/lib/format";

/**
 * Presentation-only state helpers for `PouchHandoffStrip`.
 *
 * Kept pure so the date-aware title, the settled-past-day auto-collapse
 * rules, and the per-person card view model can be unit-tested without
 * mounting React.
 */

export type PouchHandoffPerson = Pick<
  PocketPersonSummary,
  "profileId" | "net"
> & { personalUpiOut?: number };

export interface PouchHandoffTotals {
  totalNet: number;
  pendingNet: number;
  cashPeopleCount: number;
  hasAnyCashHandedOver: boolean;
  allCashSettled: boolean;
  totalPersonalUpi: number;
  pendingPersonalUpi: number;
}

export interface PouchHandoffCollapseInput {
  isToday: boolean;
  people: ReadonlyArray<PouchHandoffPerson>;
  handedOver?: Readonly<Record<string, boolean>>;
  activePersonFilter?: string | null;
  /** True when the owner explicitly expanded a collapsed past-day strip. */
  manuallyExpanded?: boolean;
}

function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100 || 0;
}

/**
 * Aggregates per-person cash handoff and personal-UPI figures for the strip
 * header total pill and the collapsed past-day summary.
 */
export function computePouchHandoffTotals(
  people: ReadonlyArray<PouchHandoffPerson>,
  handedOver: Readonly<Record<string, boolean>> = {}
): PouchHandoffTotals {
  let totalNet = 0;
  let pendingNet = 0;
  let cashPeopleCount = 0;
  let settledCashCount = 0;
  let totalPersonalUpi = 0;
  let pendingPersonalUpi = 0;

  for (const person of people) {
    const isHandedOver = handedOver[person.profileId] === true;
    const personalUpi = person.personalUpiOut ?? 0;
    totalNet += person.net;
    totalPersonalUpi += personalUpi;
    if (!isHandedOver) {
      pendingNet += person.net;
      pendingPersonalUpi += personalUpi;
    }
    if (person.net !== 0) {
      cashPeopleCount += 1;
      if (isHandedOver) settledCashCount += 1;
    }
  }

  return {
    totalNet: roundCurrency(totalNet),
    pendingNet: roundCurrency(pendingNet),
    cashPeopleCount,
    hasAnyCashHandedOver: settledCashCount > 0,
    allCashSettled: cashPeopleCount > 0 && settledCashCount === cashPeopleCount,
    totalPersonalUpi: roundCurrency(totalPersonalUpi),
    pendingPersonalUpi: roundCurrency(pendingPersonalUpi),
  };
}

export function pouchHandoffTitle(isToday: boolean): string {
  return isToday
    ? "Cash in Pocket · Today's Pouch Handoff"
    : "Cash in Pocket · Pouch Handoff";
}

/**
 * A person is settled when they have no cash to hand over AND no personal UPI
 * reimbursement pending, or their handoff checkbox is already ticked.
 */
export function isPouchHandoffSettled(
  people: ReadonlyArray<PouchHandoffPerson>,
  handedOver: Readonly<Record<string, boolean>> = {}
): boolean {
  return people.length > 0
    ? people.every(
        (person) =>
          (person.net === 0 && (person.personalUpiOut ?? 0) === 0) ||
          handedOver[person.profileId] === true
      )
    : false;
}

/**
 * Past days collapse to a one-line settled summary once every person with cash
 * movement is settled — unless the owner expanded it by hand or a person
 * filter is active for someone in this strip (the filter chip must stay
 * visible so they can clear it). Today always stays expanded so the evening
 * handoff checklist is immediately actionable.
 */
export function shouldCollapsePouchHandoff({
  isToday,
  people,
  handedOver = {},
  activePersonFilter = null,
  manuallyExpanded = false,
}: PouchHandoffCollapseInput): boolean {
  if (isToday || manuallyExpanded) return false;
  if (
    activePersonFilter &&
    people.some((person) => person.profileId === activePersonFilter)
  ) {
    return false;
  }
  return isPouchHandoffSettled(people, handedOver);
}

export type PouchPersonActionKind = "put" | "take" | "gpay_only" | "even";

export interface PouchPersonCardModel {
  /**
   * Cash actually added to the pouch after removing own change the person
   * takes back from the pouch. `effectiveIn − cashOut === net`, so the
   * breakdown line always adds up to the action amount.
   */
  effectiveIn: number;
  actionKind: PouchPersonActionKind;
  /** Plain-English primary action, e.g. `Put ₹7,252 in pouch`. */
  actionLabel: string;
  /** Unsigned rupee amount carried by `actionLabel`. */
  actionAmount: number;
  /** GPay reimbursement to show as a separate pill (never duplicated). */
  gpayBack: number;
  /** Quiet one-line cash breakdown, or `Own UPI expense` for UPI-only. */
  mathLine: string | null;
  /** Tooltip detail when own change was taken back from the pouch. */
  ownChangeNote: string | null;
}

/**
 * Builds a self-consistent, plain-English view model for one person card.
 *
 * When own change is taken back from the pouch, `cashIn` includes that change
 * and `net` subtracts it. Showing raw `cashIn` next to `net` produced
 * contradictory numbers, so the breakdown uses `effectiveIn` instead.
 */
export function formatPouchPersonCardModel(
  person: PocketPersonSummary
): PouchPersonCardModel {
  const ownChangePouch = person.ownChangePouch ?? 0;
  const personalUpiOut = person.personalUpiOut ?? 0;
  const effectiveIn =
    Math.round(Math.max(0, person.cashIn - ownChangePouch) * 100) / 100;
  const cashOut = roundCurrency(person.cashOut);
  const net = roundCurrency(person.net);

  let actionKind: PouchPersonActionKind;
  let actionAmount: number;
  let actionLabel: string;
  if (net > 0) {
    actionKind = "put";
    actionAmount = net;
    actionLabel = `Put ${formatINR(net)} in pouch`;
  } else if (net < 0) {
    actionKind = "take";
    actionAmount = Math.abs(net);
    actionLabel = `Take ${formatINR(Math.abs(net))} from pouch`;
  } else if (personalUpiOut > 0) {
    actionKind = "gpay_only";
    actionAmount = roundCurrency(personalUpiOut);
    actionLabel = `GPay back ${formatINR(personalUpiOut)}`;
  } else {
    actionKind = "even";
    actionAmount = 0;
    actionLabel = "Settled · ₹0";
  }

  const gpayBack =
    personalUpiOut > 0 && actionKind !== "gpay_only"
      ? roundCurrency(personalUpiOut)
      : 0;

  let mathLine: string | null;
  if (effectiveIn > 0 && cashOut > 0) {
    mathLine = `In ${formatINR(effectiveIn)} · Out ${formatINR(cashOut)}`;
  } else if (effectiveIn > 0) {
    mathLine = `In ${formatINR(effectiveIn)}`;
  } else if (cashOut > 0) {
    mathLine = `Out ${formatINR(cashOut)}`;
  } else if (actionKind === "gpay_only") {
    mathLine = "Own UPI expense";
  } else {
    mathLine = null;
  }

  const ownChangeNote =
    ownChangePouch > 0
      ? `Includes ${formatINR(ownChangePouch)} own change (Collected ${formatINR(person.cashIn)})`
      : null;

  return {
    effectiveIn,
    actionKind,
    actionLabel,
    actionAmount,
    gpayBack,
    mathLine,
    ownChangeNote,
  };
}
