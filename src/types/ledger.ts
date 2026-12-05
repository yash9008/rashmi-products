export type PaymentMode = "cash" | "upi";

export type EntryType = "income" | "expense";

export type CashBoxMode = "monthly-reset" | "continuous" | "daily-zero";

export type CashAddedSource = "pocket" | "bank";

export type CashDepositedTarget = "owner" | "bank" | "reimburse";

export type PouchLeftoverAction = "owner" | "drawer" | "next-pouch";

export type PouchShortfallSource = "drawer" | "upi" | "owner";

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

export interface PouchDayStatus {
  yearMonth: string;
  dailyTarget: number;
  startDate: string;
  isEligibleDate: boolean;
  monthTarget: number;
  rolledInFromPrevMonth: number;
  savedBeforeDate: number;
  savedToday: number;
  isManualOverride: boolean;
  autoSweepAmount: number;
  availableCashBeforePouch: number;
  savedThroughDate: number;
  savedTotalThisMonth: number;
  targetToDate: number;
  dueToday: number;
  remainingDueToday: number;
  isMonthSettled: boolean;
  settlement: PouchSettlement | null;
}

export interface PendingPouchSettlement {
  yearMonth: string;
  savedTotal: number;
  rolledInFromPrevMonth: number;
  monthTarget: number;
}

export type ProductUnit = "pkt" | "pc";

export interface ProductItem {
  id: string;
  name: string;
  marathiName?: string;
  defaultUnit: ProductUnit;
  allowedUnits: ProductUnit[];
  piecesPerPacket?: number;
  defaultPacketRate?: number;
  defaultPieceRate?: number;
}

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
  ledgerEntryId: string;
  createdAt: string;
}

export type UdhariTimelineItem =
  | { kind: "order"; order: UdhariOrder; runningBalance: number }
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
  knownUdhariCustomers: string[];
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
  totalIncome: number;
  cashExpenses: number;
  upiExpenses: number;
  totalExpenses: number;
  operatingNet: number;
  pouchSaved: number;
  pouchAutoAmount: number;
  isPouchManual: boolean;
  availableCashBeforePouch: number;
  pouchReserveApplied: number;
  pouchDrawerAdjustment: number;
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
}

export interface StatementMoMComparison {
  prevYearMonth: string;
  prevMonthLabel: string;
  isSamePeriodMTD: boolean;
  comparisonRangeLabel: string;
  prevIncome: number;
  prevExpenses: number;
  prevNet: number;
  incomeDeltaAmount: number;
  incomeDeltaPercent: number | null;
  expenseDeltaAmount: number;
  expenseDeltaPercent: number | null;
  netDeltaAmount: number;
  netDeltaPercent: number | null;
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
  netProfit: number;
  pouchDailyTarget: number;
  pouchAccruedReserve: number;
  pouchActualRent: number;
  pouchActualLabour: number;
  pouchActualOther: number;
  pouchActualTotal: number;
  pouchExpenseApplied: number;
  pouchIsSettled: boolean;
  pouchSettlement: PouchSettlement | null;
  totalPouchSaved: number;
  pouchRolledIn: number;
  pouchMonthTarget: number;
  pouchDrawerAdjustment: number;
  profitMarginPercent: number | null;
  avgDailyIncome: number;
  bestDay: DaySummary | null;
  cashIncome: number;
  upiIncome: number;
  cashExpenses: number;
  upiExpenses: number;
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
  netPocketReimbursementDue: number;
  hasCashShortfall: boolean;
  udhariBilledThisMonth: number;
  udhariOrderCount: number;
  udhariCollectedThisMonth: number;
  udhariPaymentCount: number;
  totalOutstandingUdhari: number;
  incomeByParty: GroupedTotal[];
  expensesByLabel: GroupedTotal[];
  momComparison: StatementMoMComparison | null;
}

export interface AvailableMonthSummary {
  yearMonth: string;
  shortLabel: string;
  fullLabel: string;
  netProfit: number;
  totalIncome: number;
  totalExpenses: number;
  activeDaysCount: number;
  hasUdhariActivity: boolean;
}
