import type { PocketPersonSummary } from "@/lib/cash-profiles";

/**
 * Presentation-only state helpers for `PouchHandoffStrip`.
 *
 * Kept pure so the date-aware title and the settled-past-day auto-collapse
 * rules can be unit-tested without mounting React.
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
