/**
 * Pure helpers for the Cash Income "Customer gave (₹)" change-given flow.
 *
 * The operator enters how much the customer handed over; the change handed
 * back is derived from the bill total. No accounting or persistence lives
 * here — saved entries still store the exact same `changeGiven` fields.
 */

const DEFAULT_QUICK_CHIPS = [100, 200, 500] as const;

/**
 * Derive the change owed back to the customer from what they handed over.
 * Returns `undefined` when either input is invalid, the bill is negative, or
 * the customer did not hand over more than the bill (never zero/negative).
 */
export function computeChangeFromReceived(
  billAmount: number,
  customerGave: number
): number | undefined {
  if (!Number.isFinite(billAmount) || !Number.isFinite(customerGave)) {
    return undefined;
  }
  if (billAmount < 0) return undefined;
  if (customerGave <= billAmount) return undefined;
  const diff = Math.round((customerGave - billAmount) * 100) / 100;
  if (!Number.isFinite(diff) || diff <= 0) return undefined;
  return diff;
}

/**
 * 2–3 intuitive Indian currency round-up amounts strictly greater than the
 * bill, sorted ascending and deduplicated. Used as 1-tap chips beside the
 * "Customer gave (₹)" input.
 */
export function getCustomerGaveQuickChips(billAmount: number): number[] {
  if (!Number.isFinite(billAmount) || billAmount <= 0) {
    return [...DEFAULT_QUICK_CHIPS];
  }

  const billPaise = Math.round(billAmount * 100);
  if (!Number.isFinite(billPaise) || billPaise <= 0) {
    return [...DEFAULT_QUICK_CHIPS];
  }
  const roundedBill = billPaise / 100;

  const nextMultiple = (step: number): number => {
    const stepPaise = Math.round(step * 100);
    const multiplier = Math.floor(billPaise / stepPaise) + 1;
    return (multiplier * stepPaise) / 100;
  };

  const isMultipleOf500 = billPaise % 50000 === 0;
  const isMultipleOf100 = billPaise % 10000 === 0;

  const values = new Set<number>();
  // Next clean hundred (e.g. 288 -> 300, 620 -> 700). Exact ₹500 multiples
  // step straight to the next note instead (500 -> 1000, never 600).
  if (!isMultipleOf500) {
    values.add(nextMultiple(100));
  }
  // Next clean ₹500 note/amount (288 -> 500, 620 -> 1000, 4750 -> 5000).
  values.add(nextMultiple(500));
  // Above ₹1000, also offer the next clean thousand (1150 -> 2000).
  if (roundedBill >= 1000) {
    values.add(nextMultiple(1000));
  }
  // If the note and hundred rounded to the same value (e.g. 490 -> 500 only),
  // add one further clean round-up so there is still a meaningful choice.
  if (values.size < 2 && !isMultipleOf100) {
    values.add(nextMultiple(1000));
    if (values.size < 2) values.add(nextMultiple(2000));
  }

  return Array.from(values)
    .filter((value) => Number.isFinite(value) && value > roundedBill)
    .sort((a, b) => a - b)
    .slice(0, 3);
}
