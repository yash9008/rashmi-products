export type PaymentMode = "cash" | "upi";

/**
 * How a delivery person gets `changeGiven` back after paying a customer's
 * change from their own pocket on a Cash income entry.
 * - `"pouch"` (default): drop `amount + changeGiven` in the pouch, take
 *   `changeGiven` cash back from the pouch (box net = +amount).
 * - `"upi"`: drop the full `amount + changeGiven` in the pouch, get
 *   `changeGiven` back via Business GPay/UPI (box net = +(amount + changeGiven),
 *   UPI = −changeGiven).
 */
export type ChangeReimburseMode = "pouch" | "upi";

export type EntryType = "income" | "expense";

/** Wholesale (`Shop`) business accounts vs Direct (`Counter`) retail buyers. */
export type CustomerChannel = "wholesale" | "direct";

/**
 * How a Udhari customer is billed: `"regular"` (default, ongoing Khata) or
 * `"monthly"` (shop billed month-by-month, with month-scoped WhatsApp bills
 * and collapsible month sections).
 */
export type UdhariBillingCycle = "regular" | "monthly";

export type PreOrderStatus =
  | "booked"
  | "preparing"
  | "ready"
  | "delivered"
  | "cancelled";

export type PreOrderSettlementMode = "cash" | "upi" | "udhari";

export interface PreOrder {
  id: string;
  campaign?: string; // e.g. "Ganpati Modak", "Diwali Faral", "Bulk Catering", "General"
  deliveryDate: string; // YYYY-MM-DD (future dates allowed!)
  deliverySlot?: string; // e.g. "06:30 AM"
  customer: string;
  phone?: string;
  channel?: CustomerChannel;
  items: SaleLineItem[];
  deliveryCharge?: number;
  totalAmount: number;
  advanceAmount: number;
  advanceMode?: PaymentMode;
  advanceDate?: string; // YYYY-MM-DD (clamped <= today when logged)
  advanceLedgerEntryId?: string;
  status: PreOrderStatus;
  deliveredDate?: string; // YYYY-MM-DD (clamped <= today)
  balanceAmount?: number;
  balanceSettlementMode?: PreOrderSettlementMode;
  balanceLedgerEntryId?: string;
  balanceUdhariOrderIds?: string[];
  note?: string;
  handledBy?: string;
  createdAt: string;
}

export type CashBoxMode = "monthly-reset" | "continuous" | "daily-zero";

export type CashAddedSource = "pocket" | "bank";

export type CashDepositedTarget = "owner" | "bank" | "reimburse";

export type PouchLeftoverAction = "owner" | "drawer" | "next-pouch";

export type PouchShortfallSource = "drawer" | "upi" | "owner";

/** Family member / operator profile for cashbook attribution. */
export interface CashProfile {
  id: string;
  name: string;
  color?: string;
}

export interface PouchSettlement {
  yearMonth: string; // YYYY-MM (primary key)
  settledDate: string; // YYYY-MM-DD
  rentAmount: number;
  labourAmount: number;
  otherAmount: number;
  leftoverAction?: PouchLeftoverAction;
  shortfallSource?: PouchShortfallSource;
  note?: string;
  createdAt: string;
}

export type ProductUnit = "pkt" | "pc" | "kg";

export interface ProductItem {
  id: string;
  name: string;
  marathiName?: string;
  defaultUnit: ProductUnit;
  allowedUnits: ProductUnit[];
  piecesPerPacket?: number;
  /** Wholesale (`Shop`) defaults — also the fallback for `Direct` buyers. */
  defaultPacketRate?: number;
  defaultPieceRate?: number;
  defaultKgRate?: number;
  /** Optional `Direct` (Counter / retail) defaults; fall back to `default*Rate`. */
  directPacketRate?: number;
  directPieceRate?: number;
  directKgRate?: number;
}

export interface SaleLineItem {
  productId?: string;
  productName: string;
  quantity: number;
  unit: ProductUnit;
  piecesPerPacket?: number;
  unitRate: number;
  amount: number; // roundMoney(quantity * unitRate)
}

/** Keyed by normalizePartyKey(party) -> productKey (productId or normalized name) -> unit -> rate */
export type PartyRateMap = Record<
  string,
  Record<string, Partial<Record<ProductUnit, number>>>
>;

export interface UdhariOrder {
  id: string;
  date: string; // YYYY-MM-DD
  customer: string;
  productId?: string;
  productName: string;
  quantity: number;
  unit: ProductUnit;
  piecesPerPacket?: number;
  unitRate: number;
  /** Present only when > 0; already included in `amount`. */
  deliveryCharge?: number;
  amount: number;
  note?: string;
  createdAt: string;
}

export interface UdhariPayment {
  id: string;
  date: string; // YYYY-MM-DD
  customer: string;
  amount: number;
  mode: PaymentMode;
  note?: string;
  /** Order this payment explicitly settles; absent = on-account lump sum. */
  orderId?: string;
  ledgerEntryId: string;
  createdAt: string;
}

/**
 * Boundary of the last WhatsApp bill marked as sent for a customer. Events at
 * or before this `(date, createdAt)` position are carried as Previous Balance
 * instead of being re-listed in the next `Current Unpaid` bill.
 */
export interface UdhariBillCutoff {
  date: string; // YYYY-MM-DD of the last included event
  createdAt: string; // createdAt (ISO) of that event
}

export type UdhariTimelineItem =
  | {
      kind: "order";
      order: UdhariOrder;
      runningBalance: number;
      /** Payments allocated to this order, oldest-first. */
      paidToward: number;
      /** order.amount − paidToward; 0 once the order is settled. */
      remaining: number;
    }
  | { kind: "payment"; payment: UdhariPayment; runningBalance: number };

export interface UdhariCustomerSummary {
  customer: string;
  key: string;
  totalBilled: number;
  totalPaid: number;
  balance: number;
  status: "pending" | "paid" | "advance";
  orderCount: number;
  paymentCount: number;
  lastActivityDate: string;
  timeline: UdhariTimelineItem[];
  currentCycleStartIndex: number;
}

export interface LedgerEntry {
  id: string;
  type: EntryType;
  party: string;
  note?: string;
  amount: number;
  mode: PaymentMode;
  udhariPaymentId?: string;
  /** Product line items; only meaningful on `type === "income"` without `udhariPaymentId`. */
  items?: SaleLineItem[];
  /** Profile id of the person who handled this entry. */
  handledBy?: string;
  /**
   * Cash income only (`type === "income" && mode === "cash"`): change the
   * delivery person gave back to the customer from their own pocket. Positive,
   * finite, rounded to 2dp. `shopGave = amount + changeGiven`.
   */
  changeGiven?: number;
  /**
   * How the delivery person paid the change (`"cash" | "upi"`). Present only
   * when `changeGiven > 0`.
   */
  changeGivenMode?: PaymentMode;
  /**
   * How the delivery person gets `changeGiven` back (`"pouch"` default, or
   * `"upi"` via Business GPay/UPI). Present only when `changeGiven > 0`.
   */
  changeReimburseMode?: ChangeReimburseMode;
  /**
   * True only on a UPI expense (`type === "expense" && mode === "upi"`) with a
   * non-empty `handledBy`: the delivery person paid a business UPI expense from
   * their own personal UPI and needs `GPay back ₹X`.
   */
  personalUpi?: boolean;
  /**
   * Expense only (`YYYY-MM`): the month whose P&L this expense counts in when
   * it differs from the month of the day it was paid. Cash still leaves the
   * pouch on the actual payment date. Stored only when valid and cross-month.
   */
  accrualMonth?: string;
  createdAt: string;
}

export interface DayRecord {
  date: string; // YYYY-MM-DD
  entries: LedgerEntry[];
  openingCashOverride: number | null;
  cashAdded: number;
  cashAddedSource?: CashAddedSource;
  cashDeposited: number;
  cashDepositedTarget?: CashDepositedTarget;
  pouchSaved?: number | null;
  /** Per-profile cash pouch handoff checklist (profileId -> handed over). */
  pouchHandedOver?: Record<string, boolean>;
  actualCashCount: number | null;
  note?: string;
}

export interface LedgerStore {
  version: 1;
  updatedAt?: number;
  cashBoxMode: CashBoxMode;
  pouchDailyTarget?: number;
  pouchStartDate?: string;
  pouchSettlements?: Record<string, PouchSettlement>;
  days: Record<string, DayRecord>;
  knownIncomeParties: string[];
  knownExpenseLabels: string[];
  products: ProductItem[];
  udhariOrders: UdhariOrder[];
  udhariPayments: UdhariPayment[];
  preOrders?: PreOrder[];
  knownUdhariCustomers: string[];
  /** Explicit channel overrides keyed by `normalizePartyKey(name)`. */
  partyChannels?: Record<string, CustomerChannel>;
  /** Per-shop saved product rates keyed by `normalizePartyKey(party)`. */
  partyRates?: PartyRateMap;
  /** Last WhatsApp bill sent per customer, keyed by `normalizeCustomerKey(name)`. */
  udhariBillCutoffs?: Record<string, UdhariBillCutoff>;
  /** Per-customer billing cycle keyed by `normalizeCustomerKey(name)` (absent = regular). */
  udhariBillingCycles?: Record<string, UdhariBillingCycle>;
  /** Synced cashbook profiles (seeded with Yash / Rashmi / Vinod when absent). */
  profiles?: CashProfile[];
}

export interface DaySummary {
  date: string;
  openingCash: number;
  openingSource: "manual" | "carried" | "month-reset" | "zero";
  carriedFromDate: string | null;
  carriedFromActualCount: boolean;
  cashAdded: number;
  cashAddedSource: CashAddedSource;
  cashDeposited: number;
  cashDepositedTarget: CashDepositedTarget;
  cashIncome: number;
  upiIncome: number;
  /**
   * Change on Cash income reimbursed via Business GPay/UPI
   * (`getCashBoxChangeOffset`): stays in the cash box, reduces UPI net.
   */
  upiChangeReimbursed: number;
  totalIncome: number;
  cashExpenses: number;
  upiExpenses: number;
  totalExpenses: number;
  operatingNet: number;
  dayNet: number;
  cashDayNet: number;
  upiNet: number;
  closingCash: number;
  effectiveClosingCash: number;
  hasCashShortfall: boolean;
  cashShortfallAmount: number;
  actualCashCount: number | null;
  countVariance: number | null;
  incomeCount: number;
  expenseCount: number;
  cashIncomeCount: number;
  cashExpenseCount: number;
  upiIncomeCount: number;
  upiExpenseCount: number;
  note?: string;
}

export interface GroupedTotal {
  name: string;
  total: number;
  cashTotal: number;
  upiTotal: number;
  count: number;
  sharePercent: number;
  prevMonthTotal?: number;
  deltaAmount?: number;
  deltaPercent?: number | null;
  /** Earned sales view: Udhari orders billed in period for this party. */
  udhariTotal?: number;
  /** Earned expense view: e.g. `"Paid in Jan"` for cross-month accrual items. */
  accrualNote?: string;
}

export interface StatementMoMComparison {
  prevYearMonth: string;
  prevMonthLabel: string;
  isSamePeriodMTD: boolean;
  comparisonRangeLabel: string;
  prevIncome: number;
  prevExpenses: number;
  prevNet: number;
  prevEarnedNet: number;
  incomeDeltaAmount: number;
  incomeDeltaPercent: number | null;
  expenseDeltaAmount: number;
  expenseDeltaPercent: number | null;
  netDeltaAmount: number;
  netDeltaPercent: number | null;
  earnedDeltaAmount: number;
  earnedDeltaPercent: number | null;
}

export interface AccrualExpenseAdjustment {
  id: string;
  paidDate: string;
  party: string;
  amount: number;
  mode: PaymentMode;
  note?: string;
  accrualMonth: string;
}

export interface UdhariCohortLive {
  billed: number;
  stillUnpaidToday: number;
  clearedAfterPeriod: number;
  pendingCustomersToday: number;
  clearedCustomersToday: number;
}

export interface MonthlyStatement {
  mode: "monthly" | "custom";
  cashBoxMode: CashBoxMode;
  yearMonth: string | null;
  startDate: string;
  endDate: string;
  asOfDate: string;
  status: "mtd" | "closed" | "upcoming" | "custom";
  days: DaySummary[];
  recordedDays: DaySummary[];
  activeDaysCount: number;
  totalIncome: number;
  operatingExpenses: number;
  operatingProfit: number;
  totalExpenses: number;
  /** Cash-basis profit: Udhari counts only once its linked income entry lands. */
  netProfit: number;
  profitMarginPercent: number | null;
  /**
   * Accrual-basis income: cash/UPI income minus linked Udhari collections in the
   * period, plus everything billed on Udhari in the period.
   */
  earnedIncome: number;
  /**
   * P&L expenses for the earned view: cash-basis operating expenses, minus
   * expenses paid this month but assigned to another month's P&L, plus
   * expenses paid in other months but assigned to this month's P&L.
   */
  earnedExpenses: number;
  /** Cross-month expenses paid outside this month that count here. */
  accrualExpensesIncluded: number;
  /** In-month expenses assigned to another month's P&L (excluded here). */
  accrualExpensesExcluded: number;
  accrualIncludedItems: AccrualExpenseAdjustment[];
  accrualExcludedItems: AccrualExpenseAdjustment[];
  /** Accrual-basis profit: earnedIncome − earnedExpenses. */
  earnedProfit: number;
  earnedProfitMarginPercent: number | null;
  avgDailyIncome: number;
  bestDay: DaySummary | null;
  cashIncome: number;
  upiIncome: number;
  cashExpenses: number;
  upiExpenses: number;
  totalUpiChangeReimbursed: number;
  cashNet: number;
  upiNet: number;
  openingCash: number;
  totalCashAdded: number;
  totalCashDeposited: number;
  closingCash: number;
  totalCountVariance: number;
  varianceDaysCount: number;
  monthResetAdjustment: number;
  manualOpeningAdjustment: number;
  pocketFloatAdded: number;
  bankWithdrawalAdded: number;
  reimbursedToPocket: number;
  depositedToBank: number;
  ownerDrawTotal: number;
  netPocketReimbursementDue: number;
  hasCashShortfall: boolean;
  udhariBilledThisMonth: number;
  udhariOrderCount: number;
  /** Payments-based collection total; drives the Udhari Pulse display. */
  udhariCollectedThisMonth: number;
  /**
   * Entry-walked collection total: income entries linked to a Udhari payment
   * that actually sit inside this period. This is what `earnedProfit`
   * reverses, so derived displays must use it, not the payments-based total.
   */
  linkedUdhariCollectedThisMonth: number;
  udhariPaymentCount: number;
  /** Pending (positive customer balances) as of the period end date. */
  totalOutstandingUdhari: number;
  /** Pending receivable as of the day before the period starts. */
  udhariOpeningPending: number;
  /** Advances held (negative customer balances) as of the day before the period starts. */
  udhariOpeningAdvance: number;
  /** `roundMoney(udhariOpeningPending - udhariOpeningAdvance)`. */
  udhariOpeningNet: number;
  /** Advances held as of the period end date. */
  udhariClosingAdvance: number;
  /** `roundMoney(totalOutstandingUdhari - udhariClosingAdvance)`. */
  udhariClosingNet: number;
  /** Remaining on orders dated before the period, as of the period end date. */
  udhariStillUnpaidPriorMonths: number;
  /** Remaining on orders dated inside the period, as of the period end date. */
  udhariStillUnpaidInPeriod: number;
  /** Distinct `YYYY-MM` keys of pre-period orders still unpaid at period end, oldest-first. */
  udhariPriorUnpaidMonthKeys: string[];
  /** Live subsequent-realization snapshot for a closed month with Udhari billing. */
  udhariCohortLive: UdhariCohortLive | null;
  incomeByParty: GroupedTotal[];
  expensesByLabel: GroupedTotal[];
  /**
   * Earned sales per party: non-linked Cash + UPI sales plus Udhari orders
   * billed in the period. Row totals always sum to `earnedIncome`.
   */
  salesByParty: GroupedTotal[];
  /**
   * Earned P&L expenses per category (accrual-aligned). Row totals always
   * sum to `earnedExpenses`.
   */
  earnedExpensesByLabel: GroupedTotal[];
  momComparison: StatementMoMComparison | null;
}

export interface AvailableMonthSummary {
  yearMonth: string;
  shortLabel: string;
  fullLabel: string;
  netProfit: number;
  /** Accrual-basis profit (matches the statement `Monthly Profit` hero). */
  earnedProfit?: number;
  totalIncome: number;
  totalExpenses: number;
  activeDaysCount: number;
  hasUdhariActivity: boolean;
}
