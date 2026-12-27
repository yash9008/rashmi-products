import type {
  CashBoxMode,
  CashProfile,
  CustomerChannel,
  LedgerEntry,
  PartyRateMap,
  PaymentMode,
  ProductItem,
  ProductUnit,
  UdhariOrder,
  UdhariPayment,
} from "@/types/ledger";
import type { SyncOperation } from "@/types/sync";

export type AssistantStatus =
  | "saved"
  | "needs_confirmation"
  | "answer"
  | "memory_saved"
  | "error";

export type AssistantPaymentIntentMode = "cash" | "upi" | "udhari" | null;

export type AssistantClientMode = "web" | "android";

export interface AssistantMemory {
  id: string;
  note: string;
  createdAt: string;
}

export interface AssistantEntryRef {
  kind: "ledger_entry" | "udhari_order" | "udhari_payment";
  id: string;
  date: string;
  party: string;
  amount: number;
  mode?: PaymentMode;
  /** For a `udhari_payment` ref: the linked Cashbook income entry id. */
  linkedEntryId?: string;
}

export interface AssistantRecentMessage {
  role: "user" | "assistant";
  text: string;
  entryRefs?: AssistantEntryRef[];
}

export interface AssistantRecentEntry {
  date: string;
  entry: LedgerEntry;
}

export interface AssistantReconciliationSnapshot {
  date: string;
  actualCashCount: number | null;
  openingCashOverride?: number | null;
  cashAdded?: number;
  cashDeposited?: number;
}

/**
 * Lightweight snapshot sent by the client (or assembled server-side). Every
 * field except a handful of collections is optional so partial/demo snapshots
 * stay safe; the engine defaults missing collections to empty arrays.
 */
export interface AssistantStoreSnapshot {
  products?: ProductItem[];
  partyRates?: PartyRateMap;
  partyChannels?: Record<string, CustomerChannel>;
  profiles?: CashProfile[];
  knownIncomeParties?: string[];
  knownExpenseLabels?: string[];
  knownUdhariCustomers?: string[];
  /** Entries from the recent window (client sends ~last 14 days). */
  recentEntries?: AssistantRecentEntry[];
  udhariOrders?: UdhariOrder[];
  udhariPayments?: UdhariPayment[];
  reconciliations?: AssistantReconciliationSnapshot[];
  /** Opening cash carried into today from prior days (computed on the client). */
  todayOpeningCash?: number;
  cashBoxMode?: CashBoxMode;
  memories?: AssistantMemory[];
}

export interface ParsedIntentItem {
  product: string;
  quantity: number;
  unit?: ProductUnit;
  /** One-off negotiated rate for this entry only (never saved implicitly). */
  rateOverride?: number;
}

export interface ParsedExpensePart {
  amount: number | "remainder";
  mode: "cash" | "upi";
  by?: string;
  personalUpi?: boolean;
  directFromPouch?: boolean;
  note?: string;
}

export interface ParsedPatch {
  field:
    | "rate"
    | "quantity"
    | "amount"
    | "mode"
    | "move_to_udhari"
    | "move_to_cash"
    | "by"
    | "undo";
  product?: string;
  value?: number | string;
  partIndex?: number;
  /** Exact ID of an entry/order/payment from today or yesterday's live ledger. */
  targetEntryId?: string;
  /** Party/vendor name when the user names it in a correction. */
  targetParty?: string;
}

/** One customer's Udhari settlement inside a multi-party message. */
export interface ParsedUdhariPaymentItem {
  party: string;
  totalAmount?: number;
  /** Settle the customer's entire pending Udhari balance. */
  settleFull?: boolean;
  /** Product named for a product-wise settlement (e.g. "Ukdiche Modak"). */
  product?: string;
  /** Quantity named for a product-wise settlement (a count, never rupees). */
  quantity?: number;
  paymentMode?: "cash" | "upi" | null;
  /** Resolved open order this payment targets (set by the engine on confirm). */
  orderId?: string;
}

export interface ParsedIntent {
  intent:
    | "cash_sale"
    | "udhari_order"
    | "udhari_payment"
    | "expense"
    | "patch_previous"
    | "query"
    | "save_memory"
    | "chat"
    | "clarify";
  /** 0 = today, -1 = yesterday, etc. */
  dateOffsetDays?: number;
  explicitDate?: string;
  party?: string;
  /** Null / absent whenever the user did not explicitly name a payment mode. */
  paymentMode?: AssistantPaymentIntentMode;
  items?: ParsedIntentItem[];
  deliveryCharge?: number;
  totalAmount?: number;
  /** Udhari payment: settle the customer's entire pending balance. */
  settleFull?: boolean;
  /** Udhari payment: product named in a product-wise settlement. */
  udhariProduct?: string;
  /** Udhari payment: product quantity (a count, never rupees). */
  udhariQuantity?: number;
  /** Udhari payment: 2+ customers settling in one message (one per party). */
  udhariPayments?: ParsedUdhariPaymentItem[];
  expenseParts?: ParsedExpensePart[];
  note?: string;
  patch?: ParsedPatch;
  queryType?:
    | "udhari_balance"
    | "today_summary"
    | "party_rates"
    | "party_summary"
    | "product_sales"
    | "expense_summary";
  queryPeriod?: "day" | "week" | "month";
  queryProduct?: string;
  memoryNote?: string;
  clarifyQuestion?: string;
  /** Conversational reply for the Android `chat` intent. */
  replyText?: string;
}

/**
 * Body sent back when the user confirms/edits a pending draft. It is the
 * original `pendingDraft` plus optional explicit confirmation flags, so the
 * server can re-run the deterministic engine without calling DeepSeek.
 */
export interface AssistantDraftAction extends ParsedIntent {
  confirmedBackdate?: boolean;
  confirmed?: boolean;
}

export type AssistantCardTone = "income" | "expense" | "udhari" | "neutral";

export interface AssistantCardLine {
  label: string;
  detail?: string;
  amount?: number;
  tone?: AssistantCardTone;
}

export type AssistantActionKind =
  | "undo"
  | "move_to_udhari"
  | "move_to_cash"
  | "confirm_cash"
  | "confirm_upi"
  | "confirm_udhari"
  | "confirm_backdate"
  | "update_default_rate";

export interface AssistantCardAction {
  kind: AssistantActionKind;
  label: string;
  payload?: Record<string, unknown>;
}

export interface AssistantCard {
  status: AssistantStatus;
  title: string;
  subtitle?: string;
  date: string;
  party?: string;
  badge?: string;
  lines: AssistantCardLine[];
  totalAmount?: number;
  totalTone?: AssistantCardTone;
  warning?: string;
  actions: AssistantCardAction[];
}

export interface AssistantRateUpdateOffer {
  party: string;
  productId: string;
  productName: string;
  unit: ProductUnit;
  rate: number;
}

export interface AssistantRequest {
  message: string;
  /** Client's IST YYYY-MM-DD. */
  today: string;
  /** Client surface; defaults to "web" on the server. */
  client?: AssistantClientMode;
  operatorProfileId?: string;
  operatorName?: string;
  recentMessages?: AssistantRecentMessage[];
  storeSnapshot: AssistantStoreSnapshot;
  demoMode?: boolean;
  confirmDraft?: AssistantDraftAction;
}

export interface AssistantResponse {
  status: AssistantStatus;
  reply: string;
  ops: SyncOperation[];
  card?: AssistantCard;
  entryRefs?: AssistantEntryRef[];
  pendingDraft?: ParsedIntent;
  memoryAdded?: AssistantMemory;
  rateUpdateOffer?: AssistantRateUpdateOffer;
  errorCode?:
    | "missing_api_key"
    | "timeout"
    | "invalid_response"
    | "http_error"
    | "invalid_request";
}
