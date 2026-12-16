const inrFormatter = new Intl.NumberFormat("en-IN", {
  maximumFractionDigits: 2,
});

/**
 * Format a numeric amount as Indian Rupees with en-IN grouping and true minus sign.
 */
export function formatINR(
  amount: number,
  opts?: { signed?: boolean }
): string {
  const rounded = Math.round(amount * 100) / 100;
  const abs = Math.abs(rounded);
  const formatted = inrFormatter.format(abs);
  if (rounded < 0) {
    return `−₹${formatted}`;
  }
  if (opts?.signed && rounded > 0) {
    return `+₹${formatted}`;
  }
  return `₹${formatted}`;
}

/**
 * Parse a YYYY-MM-DD string into a UTC Date at noon to avoid timezone shifts.
 */
export function parseISODate(dateStr: string): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1, 12, 0, 0));
}

export function toISODate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getTodayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function shiftDate(dateStr: string, deltaDays: number): string {
  const dt = parseISODate(dateStr);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return toISODate(dt);
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export const FULL_MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

export function formatDisplayDate(dateStr: string): string {
  const dt = parseISODate(dateStr);
  const wd = WEEKDAYS[dt.getUTCDay()];
  const day = dt.getUTCDate();
  const mon = MONTHS[dt.getUTCMonth()];
  const year = dt.getUTCFullYear();
  return `${wd}, ${day} ${mon} ${year}`;
}

export function formatShortDate(dateStr: string): string {
  const dt = parseISODate(dateStr);
  return `${dt.getUTCDate()} ${MONTHS[dt.getUTCMonth()]}`;
}

export function formatWeekdayShort(dateStr: string): string {
  const dt = parseISODate(dateStr);
  return `${WEEKDAYS[dt.getUTCDay()]}, ${dt.getUTCDate()} ${MONTHS[dt.getUTCMonth()]}`;
}

export function formatSidebarDayParts(dateStr: string): {
  day: number;
  weekday: string;
} {
  const dt = parseISODate(dateStr);
  return {
    day: dt.getUTCDate(),
    weekday: WEEKDAYS[dt.getUTCDay()],
  };
}

export function groupSidebarDaysByMonth<T extends { date: string }>(
  days: T[],
  referenceDateISO?: string
): Array<{ yearMonth: string; label: string; days: T[] }> {
  if (days.length === 0) return [];
  const referenceYear = (
    referenceDateISO ||
    days[0]?.date ||
    ""
  ).slice(0, 4);
  const groups: Array<{ yearMonth: string; label: string; days: T[] }> = [];
  for (const item of days) {
    const yearMonth = getYearMonth(item.date);
    const lastGroup = groups[groups.length - 1];
    if (lastGroup && lastGroup.yearMonth === yearMonth) {
      lastGroup.days.push(item);
      continue;
    }
    const { year, month } = parseYearMonthParts(yearMonth);
    const monthName = FULL_MONTHS[month - 1];
    const groupYear = yearMonth.slice(0, 4);
    const label =
      groupYear === referenceYear ? monthName : `${monthName} ${year}`;
    groups.push({ yearMonth, label, days: [item] });
  }
  return groups;
}

export function getDateRange(startDate: string, endDate: string): string[] {
  if (!startDate || !endDate || startDate > endDate) return [];
  const dates: string[] = [];
  let cursor = startDate;
  let guard = 0;
  while (cursor <= endDate && guard < 3660) {
    dates.push(cursor);
    cursor = shiftDate(cursor, 1);
    guard += 1;
  }
  return dates;
}

function parseYearMonthParts(yearMonth: string): { year: number; month: number } {
  const [yStr, mStr] = yearMonth.split("-");
  const year = Number(yStr) || 2026;
  const rawMonth = Number(mStr) || 1;
  const month = Math.min(12, Math.max(1, rawMonth));
  return { year, month };
}

export function getYearMonth(dateISO: string): string {
  return dateISO.slice(0, 7);
}

export function getCurrentYearMonth(todayISO?: string): string {
  return (todayISO || getTodayISO()).slice(0, 7);
}

export function shiftYearMonth(yearMonth: string, deltaMonths: number): string {
  const { year, month } = parseYearMonthParts(yearMonth);
  const dt = new Date(Date.UTC(year, month - 1 + deltaMonths, 1, 12, 0, 0));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

export function getMonthDateBounds(yearMonth: string): {
  startDate: string;
  endDate: string;
  daysInMonth: number;
} {
  const { year, month } = parseYearMonthParts(yearMonth);
  const daysInMonth = new Date(Date.UTC(year, month, 0, 12, 0, 0)).getUTCDate();
  const mm = String(month).padStart(2, "0");
  const dd = String(daysInMonth).padStart(2, "0");
  return {
    startDate: `${year}-${mm}-01`,
    endDate: `${year}-${mm}-${dd}`,
    daysInMonth,
  };
}

export function formatMonthYear(yearMonth: string): string {
  const { year, month } = parseYearMonthParts(yearMonth);
  return `${FULL_MONTHS[month - 1]} ${year}`;
}

export function formatMonthShort(yearMonth: string): string {
  const { year, month } = parseYearMonthParts(yearMonth);
  return `${MONTHS[month - 1]} ${year}`;
}

export function formatMonthNameShort(yearMonth: string): string {
  const { month } = parseYearMonthParts(yearMonth);
  return MONTHS[month - 1];
}

export function formatCompactRangeLabel(startDate: string, endDate: string): string {
  const normalizedStart = startDate <= endDate ? startDate : endDate;
  const normalizedEnd = startDate <= endDate ? endDate : startDate;
  if (normalizedStart === normalizedEnd) {
    return formatShortDate(normalizedStart);
  }
  if (getYearMonth(normalizedStart) === getYearMonth(normalizedEnd)) {
    const startDay = parseInt(normalizedStart.slice(8, 10), 10);
    return `${startDay}–${formatShortDate(normalizedEnd)}`;
  }
  return `${formatShortDate(normalizedStart)}–${formatShortDate(normalizedEnd)}`;
}

export function getDefaultEntryLabel(
  type: "income" | "expense",
  mode: "cash" | "upi"
): string {
  if (type === "income") {
    return mode === "upi" ? "Walk-in UPI" : "Walk-in Cash";
  }
  return mode === "upi" ? "Unnamed UPI Expense" : "Unnamed Expense";
}
