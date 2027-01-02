"use client";

import * as React from "react";
import { isSyntheticWalkInParty } from "@/lib/party-channels";
import { normalizeCustomerKey, resolveUdhariBillingCycle } from "@/lib/udhari";
import type {
  ChangeReimburseMode,
  CustomerChannel,
  DayRecord,
  EntryType,
  LedgerEntry,
  PartyRateMap,
  PaymentMode,
  ProductItem,
  SaleLineItem,
  UdhariBillingCycle,
  UdhariOrder,
  UdhariPayment,
} from "@/types/ledger";
import type { UdhariOrderPayload } from "@/components/UdhariOrderSheet";
import type { SplitExpenseEntryPayload } from "@/lib/split-expense";

export type LedgerViewMode = "split" | "table";
export type MobileColumnTab = "income" | "expense";
/** `All | Cash | UPI` channel scope for the mixed daily ledger. */
export type ModeFilter = "all" | PaymentMode;
export type TypeFilter = "all" | EntryType;

/** Income payment modes: Cash, UPI, or native Udhari (credit order). */
export type IncomeMode = PaymentMode | "udhari";

export interface EntryAddPayload {
  type: EntryType;
  party: string;
  note?: string;
  amount: number;
  mode: PaymentMode;
  /** Income only: the `Shop | Direct` channel chosen in the composer. */
  channel?: CustomerChannel;
  /** Profile id, or `null` for an explicit Pouch / Unassigned entry. */
  handledBy?: string | null;
  /** Cash income only: change given to the customer from own pocket. */
  changeGiven?: number;
  /** How the delivery person paid the change back: cash or UPI. */
  changeGivenMode?: PaymentMode;
  /** How the delivery person gets changeGiven back: pouch or GPay. */
  changeReimburseMode?: ChangeReimburseMode;
  /** True when the handler paid a UPI expense from personal UPI. */
  personalUpi?: boolean;
  /** Expense only: `YYYY-MM` P&L month when it differs from the paid month. */
  accrualMonth?: string;
  /** Income only: product line items entered in the inline strip. */
  items?: SaleLineItem[];
}

export interface EntryUpdatePayload {
  party: string;
  note?: string;
  amount: number;
  mode: PaymentMode;
  /** `null` / omitted clears the attribution (Pouch / Unassigned). */
  handledBy?: string | null;
  /** Cash income only: omitted clears any previous value. */
  changeGiven?: number;
  /** How the delivery person paid the change back: cash or UPI. */
  changeGivenMode?: PaymentMode;
  /** How the delivery person gets changeGiven back: pouch or GPay. */
  changeReimburseMode?: ChangeReimburseMode;
  /** True when the handler paid a UPI expense from personal UPI; omitted clears. */
  personalUpi?: boolean;
  /** Expense only: `YYYY-MM` P&L month; omitted / same month clears. */
  accrualMonth?: string;
  /** Income only (non-Udhari): explicit `[]` clears existing items. */
  items?: SaleLineItem[];
}

export interface LedgerWorkspaceProps {
  entries: LedgerEntry[];
  fixedMode?: PaymentMode;
  /**
   * The active `All | Cash | UPI` scope. Owned by the host so the filter's
   * control can live in the page title row; `fixedMode` still wins when a
   * single-channel ledger is mounted.
   */
  modeFilter?: ModeFilter;
  onModeFilterChange?: (next: ModeFilter) => void;
  /**
   * Adds the page gutter (`px-4 sm:px-6`) around the sheet. A host that already
   * owns that gutter — the online register's page — opts out, so its caption,
   * chips and the ledger all share one left edge.
   */
  inset?: boolean;
  viewMode: LedgerViewMode;
  onViewModeChange: (mode: LedgerViewMode) => void;
  search: string;
  onClearSearch: () => void;
  /** Reports how many rows the active filters leave visible, so a caption above
   * the sheet can never claim more rows than the sheet shows. */
  onFilteredCountChange?: (count: number) => void;
  totalIncome: number;
  totalExpenses: number;
  incomeSuggestions: string[];
  expenseSuggestions: string[];
  incomeQuickPick: string[];
  expenseQuickPick: string[];
  dayUdhariOrders: UdhariOrder[];
  pendingUdhariByCustomer?: Record<string, { customer: string; balance: number }>;
  incomeInputRef: React.RefObject<HTMLInputElement | null>;
  expenseInputRef: React.RefObject<HTMLInputElement | null>;
  /** Product catalog for income line items (inline strip + edit mode). */
  products?: ProductItem[];
  partyRates?: PartyRateMap;
  allDays?: Record<string, DayRecord>;
  allUdhariOrders?: UdhariOrder[];
  /** All Udhari payments — used to derive settled-month cues on Cashbook rows. */
  udhariPayments?: UdhariPayment[];
  /** The Cashbook date currently open — dates native Udhari orders. */
  selectedDate: string;
  udhariBillingCycles?: Record<string, UdhariBillingCycle>;
  /** Native Udhari logging from Add Income (never touches the Cash Box). */
  onAddUdhariOrders?: (payloads: UdhariOrderPayload[]) => void;
  onOpenShopRates?: (party?: string) => void;
  onAddEntry: (payload: EntryAddPayload) => void;
  /** Expense-only split helper: standard expense rows written as one batch. */
  onAddSplitExpense?: (entries: SplitExpenseEntryPayload[]) => boolean;
  onUpdateEntry: (id: string, patch: EntryUpdatePayload) => void;
  onDeleteEntry: (id: string) => void;
  onOpenUdhariDrawer: (prefillCustomer?: string) => void;
  onDeleteUdhariOrder: (id: string) => void;
  onOpenCustomerUdhari: (customer: string) => void;
  /** Daily Cashbook-only person scope (clicked from the pouch handoff strip). */
  personFilter?: string | null;
  onClearPersonFilter?: () => void;
  /** Desktop-only (`lg:+`) People & Pouch rail rendered left of the ledger. */
  desktopLeftRail?: React.ReactNode;
}

/**
 * True from the `sm` breakpoint up. The composer only fits the long
 * placeholders ("Party / Shop", "Expense label") once the bar has room; on a
 * phone they were cut mid-word with no ellipsis, and a placeholder cannot be
 * shortened in CSS, so the width is read here.
 */
const SM_QUERY = "(min-width: 640px)";

function subscribeSm(onChange: () => void) {
  const mql = window.matchMedia(SM_QUERY);
  mql.addEventListener("change", onChange);
  return () => mql.removeEventListener("change", onChange);
}

const getSmSnapshot = () => window.matchMedia(SM_QUERY).matches;
const getServerSmSnapshot = () => false;

export function useIsSmUp() {
  return React.useSyncExternalStore(
    subscribeSm,
    getSmSnapshot,
    getServerSmSnapshot
  );
}

/**
 * Long composer placeholders need a wide bar: they fit from `sm` up to `lg`,
 * but between `lg` and `xl` the desktop icon rail squeezes the party input, so
 * the concise `Party` / `Label` hints are used there instead.
 */
const LONG_PLACEHOLDER_QUERY =
  "(min-width: 640px) and (max-width: 1023px), (min-width: 1280px)";

function subscribeLongPlaceholder(onChange: () => void) {
  const mql = window.matchMedia(LONG_PLACEHOLDER_QUERY);
  mql.addEventListener("change", onChange);
  return () => mql.removeEventListener("change", onChange);
}

const getLongPlaceholderSnapshot = () =>
  window.matchMedia(LONG_PLACEHOLDER_QUERY).matches;
const getServerLongPlaceholderSnapshot = () => false;

export function useCanShowLongPlaceholder() {
  return React.useSyncExternalStore(
    subscribeLongPlaceholder,
    getLongPlaceholderSnapshot,
    getServerLongPlaceholderSnapshot
  );
}

export function isMonthlyUdhariCustomer(
  name: string,
  cycles?: Record<string, UdhariBillingCycle> | null
): boolean {
  const key = normalizeCustomerKey(name);
  if (!key) return false;
  if (key === "yojak bhide" || key === "yojak bhidhe") return true;
  return resolveUdhariBillingCycle(name, cycles) === "monthly";
}

/** True when a row is a real party name whose channel can be flipped. */
export function isChannelTaggableParty(name: string): boolean {
  return name.trim().length > 0 && !isSyntheticWalkInParty(name);
}
