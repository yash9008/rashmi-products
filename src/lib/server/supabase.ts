import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  type CashAddedSource,
  type CashBoxMode,
  type CashDepositedTarget,
  type PouchLeftoverAction,
  type PouchShortfallSource,
  type ProductUnit,
} from "@/types/ledger";
import { normalizePouchHandedOver, sanitizeEntrySettlementFields } from "@/lib/cash-profiles";
import { normalizeAccrualMonth } from "@/lib/storage";
import {
  normalizeSaleLineItems,
  sanitizeSaleLineItemsForEntry,
} from "@/lib/party-rates";
import {
  type SyncDayReconciliationRow,
  type SyncLedgerEntryRow,
  type SyncPouchSettlementRow,
  type SyncPreOrderRow,
  type SyncProductRow,
  type SyncSettingsRow,
  type SyncUdhariOrderRow,
  type SyncUdhariPaymentRow,
} from "@/types/sync";

let cachedClient: SupabaseClient | null = null;
let cachedKey = "";

export function getSupabaseAdmin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !serviceRoleKey) return null;

  const cacheKey = `${url}::${serviceRoleKey}`;
  if (cachedClient && cachedKey === cacheKey) {
    return cachedClient;
  }

  cachedClient = createClient(url, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
  cachedKey = cacheKey;
  return cachedClient;
}

function toFiniteNumber(value: unknown, fallback = 0): number {
  const num = typeof value === "number" ? value : Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function toNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const num = typeof value === "number" ? value : Number(value);
  return Number.isFinite(num) ? num : null;
}

function toOptionalNumber(value: unknown): number | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  const num = typeof value === "number" ? value : Number(value);
  return Number.isFinite(num) ? num : undefined;
}

function toOptionalString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export interface DbLedgerEntry {
  id: string;
  date: string;
  type: "income" | "expense";
  party: string;
  note: string | null;
  amount: number | string;
  mode: "cash" | "upi";
  udhari_payment_id: string | null;
  items?: unknown;
  handled_by?: string | null;
  change_given?: number | string | null;
  change_given_mode?: string | null;
  change_reimburse_mode?: string | null;
  personal_upi?: boolean | null;
  accrual_month?: string | null;
  created_at: string;
  updated_at: string;
  client_updated_at: number | string;
  deleted_at: string | null;
  updated_by_device?: string | null;
}

export interface DbDayReconciliation {
  date: string;
  opening_cash_override: number | string | null;
  cash_added: number | string;
  cash_added_source: string | null;
  cash_deposited: number | string;
  cash_deposited_target: string | null;
  pouch_saved?: number | string | null;
  pouch_handed_over?: unknown;
  actual_cash_count: number | string | null;
  note: string | null;
  updated_at: string;
  client_updated_at: number | string;
  deleted_at: string | null;
  updated_by_device?: string | null;
}

export interface DbProduct {
  id: string;
  name: string;
  marathi_name: string | null;
  default_unit: string;
  allowed_units: string[] | null;
  pieces_per_packet: number | null;
  default_packet_rate: number | string | null;
  default_piece_rate: number | string | null;
  default_kg_rate?: number | string | null;
  direct_packet_rate?: number | string | null;
  direct_piece_rate?: number | string | null;
  direct_kg_rate?: number | string | null;
  sort_order: number | null;
  updated_at: string;
  client_updated_at: number | string;
  deleted_at: string | null;
  updated_by_device?: string | null;
}

export interface DbUdhariOrder {
  id: string;
  date: string;
  customer: string;
  product_id: string | null;
  product_name: string;
  quantity: number | string;
  unit: string;
  pieces_per_packet: number | null;
  unit_rate: number | string;
  delivery_charge?: number | string | null;
  amount: number | string;
  note: string | null;
  created_at: string;
  updated_at: string;
  client_updated_at: number | string;
  deleted_at: string | null;
  updated_by_device?: string | null;
}

export interface DbUdhariPayment {
  id: string;
  date: string;
  customer: string;
  amount: number | string;
  mode: string;
  note: string | null;
  order_id?: string | null;
  ledger_entry_id: string;
  created_at: string;
  updated_at: string;
  client_updated_at: number | string;
  deleted_at: string | null;
  updated_by_device?: string | null;
}

export interface DbPreOrder {
  id: string;
  campaign: string | null;
  delivery_date: string;
  delivery_slot: string | null;
  customer: string;
  phone: string | null;
  channel: string | null;
  items: unknown;
  delivery_charge: number | string | null;
  total_amount: number | string;
  advance_amount: number | string;
  advance_mode: string | null;
  advance_date: string | null;
  advance_ledger_entry_id: string | null;
  status: string;
  delivered_date: string | null;
  balance_amount: number | string | null;
  balance_settlement_mode: string | null;
  balance_ledger_entry_id: string | null;
  balance_udhari_order_ids?: unknown;
  note: string | null;
  handled_by?: string | null;
  created_at: string;
  updated_at: string;
  client_updated_at: number | string;
  deleted_at: string | null;
  updated_by_device?: string | null;
}

export interface DbLedgerSettings {
  id: string;
  cash_box_mode: string;
  pouch_daily_target?: number | string | null;
  pouch_start_date?: string | null;
  known_income_parties: string[] | null;
  known_expense_labels: string[] | null;
  known_udhari_customers: string[] | null;
  party_channels?: unknown;
  party_rates?: unknown;
  udhari_bill_cutoffs?: unknown;
  udhari_billing_cycles?: unknown;
  profiles?: unknown;
  updated_at: string;
  client_updated_at: number | string;
  updated_by_device?: string | null;
}

export interface DbPouchSettlement {
  year_month: string;
  settled_date: string;
  rent_amount: number | string;
  labour_amount: number | string;
  other_amount: number | string;
  leftover_action: string | null;
  shortfall_source: string | null;
  note: string | null;
  created_at: string;
  updated_at: string;
  client_updated_at: number | string;
  deleted_at: string | null;
  updated_by_device?: string | null;
}

export function dbToEntryRow(row: DbLedgerEntry): SyncLedgerEntryRow {
  const note = toOptionalString(row.note);
  const type = row.type === "expense" ? "expense" : "income";
  const udhariPaymentId = toOptionalString(row.udhari_payment_id);
  const handledBy = toOptionalString(row.handled_by);
  const mode: "cash" | "upi" = row.mode === "upi" ? "upi" : "cash";
  const items = sanitizeSaleLineItemsForEntry(
    row.items,
    type,
    udhariPaymentId
  );
  const changeGivenMode: "cash" | "upi" | undefined =
    row.change_given_mode === "cash" || row.change_given_mode === "upi"
      ? row.change_given_mode
      : undefined;
  const changeReimburseMode: "pouch" | "upi" | undefined =
    row.change_reimburse_mode === "pouch" ||
    row.change_reimburse_mode === "upi"
      ? row.change_reimburse_mode
      : undefined;
  const settlementFields = sanitizeEntrySettlementFields({
    type,
    mode,
    handledBy,
    changeGiven: toOptionalNumber(row.change_given),
    changeGivenMode,
    changeReimburseMode,
    personalUpi: row.personal_upi === true,
  });
  const accrualMonth = normalizeAccrualMonth(
    row.accrual_month,
    type,
    row.date
  );
  return {
    id: row.id,
    date: row.date,
    type,
    party: row.party ?? "",
    ...(note !== undefined ? { note } : {}),
    amount: toFiniteNumber(row.amount, 0),
    mode,
    ...(udhariPaymentId !== undefined ? { udhariPaymentId } : {}),
    ...(items !== undefined ? { items } : {}),
    ...(handledBy !== undefined ? { handledBy } : {}),
    ...settlementFields,
    ...(accrualMonth !== undefined ? { accrualMonth } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    clientUpdatedAt: toFiniteNumber(row.client_updated_at, 0),
    deletedAt: row.deleted_at ?? null,
  };
}

export function dbToDayRow(
  row: DbDayReconciliation
): SyncDayReconciliationRow {
  const cashAddedSource: CashAddedSource | undefined =
    row.cash_added_source === "pocket" || row.cash_added_source === "bank"
      ? row.cash_added_source
      : undefined;
  const cashDepositedTarget: CashDepositedTarget | undefined =
    row.cash_deposited_target === "owner" ||
    row.cash_deposited_target === "bank" ||
    row.cash_deposited_target === "reimburse"
      ? row.cash_deposited_target
      : undefined;
  const note = toOptionalString(row.note);
  const pouchSaved = toNullableNumber(row.pouch_saved);
  // Distinguish a pre-migration column (undefined/null — preserve client state)
  // from an explicitly empty `{}` map (the last handoff was cleared).
  const hasPouchHandedOver =
    row.pouch_handed_over !== undefined && row.pouch_handed_over !== null;
  const pouchHandedOver = normalizePouchHandedOver(row.pouch_handed_over);

  return {
    date: row.date,
    openingCashOverride: toNullableNumber(row.opening_cash_override),
    cashAdded: toFiniteNumber(row.cash_added, 0),
    ...(cashAddedSource !== undefined ? { cashAddedSource } : {}),
    cashDeposited: toFiniteNumber(row.cash_deposited, 0),
    ...(cashDepositedTarget !== undefined ? { cashDepositedTarget } : {}),
    pouchSaved: pouchSaved !== null && pouchSaved >= 0 ? pouchSaved : null,
    ...(hasPouchHandedOver ? { pouchHandedOver } : {}),
    actualCashCount: toNullableNumber(row.actual_cash_count),
    ...(note !== undefined ? { note } : {}),
    updatedAt: row.updated_at,
    clientUpdatedAt: toFiniteNumber(row.client_updated_at, 0),
    deletedAt: row.deleted_at ?? null,
  };
}

function toProductUnit(value: unknown): ProductUnit | null {
  return value === "pkt" || value === "pc" || value === "kg" ? value : null;
}

export function dbToProductRow(row: DbProduct): SyncProductRow {
  const marathiName = toOptionalString(row.marathi_name);
  const allowedUnits = Array.isArray(row.allowed_units)
    ? row.allowed_units
        .map((u) => toProductUnit(u))
        .filter((u): u is ProductUnit => u !== null)
    : [];
  const normalizedAllowed: ProductUnit[] =
    allowedUnits.length > 0 ? Array.from(new Set(allowedUnits)) : ["pkt", "pc"];
  const mappedDefaultUnit = toProductUnit(row.default_unit);
  const defaultUnit: ProductUnit =
    mappedDefaultUnit && normalizedAllowed.includes(mappedDefaultUnit)
      ? mappedDefaultUnit
      : normalizedAllowed[0];
  const piecesPerPacket = toOptionalNumber(row.pieces_per_packet);
  const defaultPacketRate = toOptionalNumber(row.default_packet_rate);
  const defaultPieceRate = toOptionalNumber(row.default_piece_rate);
  const defaultKgRate = toOptionalNumber(row.default_kg_rate);
  const directPacketRate = toOptionalNumber(row.direct_packet_rate);
  const directPieceRate = toOptionalNumber(row.direct_piece_rate);
  const directKgRate = toOptionalNumber(row.direct_kg_rate);

  return {
    id: row.id,
    name: row.name,
    ...(marathiName !== undefined ? { marathiName } : {}),
    defaultUnit,
    allowedUnits: normalizedAllowed,
    ...(piecesPerPacket !== undefined && piecesPerPacket > 0
      ? { piecesPerPacket: Math.round(piecesPerPacket) }
      : {}),
    ...(defaultPacketRate !== undefined && defaultPacketRate >= 0
      ? { defaultPacketRate }
      : {}),
    ...(defaultPieceRate !== undefined && defaultPieceRate >= 0
      ? { defaultPieceRate }
      : {}),
    ...(defaultKgRate !== undefined && defaultKgRate >= 0
      ? { defaultKgRate }
      : {}),
    ...(directPacketRate !== undefined && directPacketRate >= 0
      ? { directPacketRate }
      : {}),
    ...(directPieceRate !== undefined && directPieceRate >= 0
      ? { directPieceRate }
      : {}),
    ...(directKgRate !== undefined && directKgRate >= 0
      ? { directKgRate }
      : {}),
    sortOrder: toFiniteNumber(row.sort_order, 0),
    updatedAt: row.updated_at,
    clientUpdatedAt: toFiniteNumber(row.client_updated_at, 0),
    deletedAt: row.deleted_at ?? null,
  };
}

export function dbToOrderRow(row: DbUdhariOrder): SyncUdhariOrderRow {
  const productId = toOptionalString(row.product_id);
  const piecesPerPacket = toOptionalNumber(row.pieces_per_packet);
  const note = toOptionalString(row.note);
  const mappedUnit = toProductUnit(row.unit) ?? "pkt";
  const rawDeliveryCharge = toOptionalNumber(row.delivery_charge);
  const deliveryCharge =
    rawDeliveryCharge !== undefined && rawDeliveryCharge > 0
      ? Math.round(rawDeliveryCharge * 100) / 100
      : undefined;
  return {
    id: row.id,
    date: row.date,
    customer: row.customer,
    ...(productId !== undefined ? { productId } : {}),
    productName: row.product_name,
    quantity: toFiniteNumber(row.quantity, 0),
    unit: mappedUnit,
    ...(mappedUnit === "pkt" &&
    piecesPerPacket !== undefined &&
    piecesPerPacket > 0
      ? { piecesPerPacket: Math.round(piecesPerPacket) }
      : {}),
    unitRate: toFiniteNumber(row.unit_rate, 0),
    ...(deliveryCharge !== undefined && deliveryCharge > 0
      ? { deliveryCharge }
      : {}),
    amount: toFiniteNumber(row.amount, 0),
    ...(note !== undefined ? { note } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    clientUpdatedAt: toFiniteNumber(row.client_updated_at, 0),
    deletedAt: row.deleted_at ?? null,
  };
}

export function dbToPaymentRow(row: DbUdhariPayment): SyncUdhariPaymentRow {
  const note = toOptionalString(row.note);
  const orderId = toOptionalString(row.order_id);
  return {
    id: row.id,
    date: row.date,
    customer: row.customer,
    amount: toFiniteNumber(row.amount, 0),
    mode: row.mode === "upi" ? "upi" : "cash",
    ...(note !== undefined ? { note } : {}),
    ...(orderId !== undefined ? { orderId } : {}),
    ledgerEntryId: row.ledger_entry_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    clientUpdatedAt: toFiniteNumber(row.client_updated_at, 0),
    deletedAt: row.deleted_at ?? null,
  };
}

export function dbToSettingsRow(row: DbLedgerSettings): SyncSettingsRow {
  const cashBoxMode: CashBoxMode =
    row.cash_box_mode === "daily-zero" ||
    row.cash_box_mode === "continuous" ||
    row.cash_box_mode === "monthly-reset"
      ? row.cash_box_mode
      : "continuous";
  const pouchDailyTarget = toOptionalNumber(row.pouch_daily_target);
  const pouchStartDate = toOptionalString(row.pouch_start_date);
  return {
    cashBoxMode,
    ...(pouchDailyTarget !== undefined && pouchDailyTarget >= 0
      ? { pouchDailyTarget }
      : {}),
    ...(pouchStartDate && /^\d{4}-\d{2}-\d{2}$/.test(pouchStartDate)
      ? { pouchStartDate }
      : {}),
    knownIncomeParties: Array.isArray(row.known_income_parties)
      ? row.known_income_parties
      : [],
    knownExpenseLabels: Array.isArray(row.known_expense_labels)
      ? row.known_expense_labels
      : [],
    knownUdhariCustomers: Array.isArray(row.known_udhari_customers)
      ? row.known_udhari_customers
      : [],
    updatedAt: row.updated_at,
    clientUpdatedAt: toFiniteNumber(row.client_updated_at, 0),
  };
}

export function dbToPreOrderRow(row: DbPreOrder): SyncPreOrderRow {
  const campaign = toOptionalString(row.campaign);
  const deliverySlot = toOptionalString(row.delivery_slot);
  const phone = toOptionalString(row.phone);
  const channel =
    row.channel === "wholesale" || row.channel === "direct"
      ? row.channel
      : undefined;
  const items = normalizeSaleLineItems(row.items) ?? [];
  const deliveryCharge = toOptionalNumber(row.delivery_charge);
  const advanceMode =
    row.advance_mode === "cash" || row.advance_mode === "upi"
      ? row.advance_mode
      : undefined;
  const advanceDate = toOptionalString(row.advance_date);
  const advanceLedgerEntryId = toOptionalString(row.advance_ledger_entry_id);
  const status =
    row.status === "booked" ||
    row.status === "preparing" ||
    row.status === "ready" ||
    row.status === "delivered" ||
    row.status === "cancelled"
      ? row.status
      : "booked";
  const deliveredDate = toOptionalString(row.delivered_date);
  const balanceAmount = toNullableNumber(row.balance_amount);
  const balanceSettlementMode =
    row.balance_settlement_mode === "cash" ||
    row.balance_settlement_mode === "upi" ||
    row.balance_settlement_mode === "udhari"
      ? row.balance_settlement_mode
      : undefined;
  const balanceLedgerEntryId = toOptionalString(row.balance_ledger_entry_id);
  const balanceUdhariOrderIds = Array.isArray(row.balance_udhari_order_ids)
    ? row.balance_udhari_order_ids
        .map((id) => toOptionalString(id))
        .filter((id): id is string => id !== undefined)
    : [];
  const note = toOptionalString(row.note);
  const handledBy = toOptionalString(row.handled_by);

  return {
    id: row.id,
    ...(campaign !== undefined ? { campaign } : {}),
    deliveryDate: row.delivery_date,
    ...(deliverySlot !== undefined ? { deliverySlot } : {}),
    customer: row.customer,
    ...(phone !== undefined ? { phone } : {}),
    ...(channel !== undefined ? { channel } : {}),
    items,
    ...(deliveryCharge !== undefined && deliveryCharge > 0
      ? { deliveryCharge }
      : {}),
    totalAmount: toFiniteNumber(row.total_amount, 0),
    advanceAmount: toFiniteNumber(row.advance_amount, 0),
    ...(advanceMode !== undefined ? { advanceMode } : {}),
    ...(advanceDate !== undefined ? { advanceDate } : {}),
    ...(advanceLedgerEntryId !== undefined ? { advanceLedgerEntryId } : {}),
    status,
    ...(deliveredDate !== undefined ? { deliveredDate } : {}),
    ...(balanceAmount !== null && balanceAmount >= 0
      ? { balanceAmount }
      : {}),
    ...(balanceSettlementMode !== undefined
      ? { balanceSettlementMode }
      : {}),
    ...(balanceLedgerEntryId !== undefined ? { balanceLedgerEntryId } : {}),
    ...(balanceUdhariOrderIds.length > 0 ? { balanceUdhariOrderIds } : {}),
    ...(note !== undefined ? { note } : {}),
    ...(handledBy !== undefined ? { handledBy } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    clientUpdatedAt: toFiniteNumber(row.client_updated_at, 0),
    deletedAt: row.deleted_at ?? null,
  };
}

export function dbToPouchSettlementRow(
  row: DbPouchSettlement
): SyncPouchSettlementRow {
  const leftoverAction: PouchLeftoverAction | undefined =
    row.leftover_action === "owner" ||
    row.leftover_action === "drawer" ||
    row.leftover_action === "next-pouch"
      ? row.leftover_action
      : undefined;
  const shortfallSource: PouchShortfallSource | undefined =
    row.shortfall_source === "drawer" ||
    row.shortfall_source === "upi" ||
    row.shortfall_source === "owner"
      ? row.shortfall_source
      : undefined;
  const note = toOptionalString(row.note);
  return {
    yearMonth: row.year_month,
    settledDate: row.settled_date,
    rentAmount: toFiniteNumber(row.rent_amount, 0),
    labourAmount: toFiniteNumber(row.labour_amount, 0),
    otherAmount: toFiniteNumber(row.other_amount, 0),
    ...(leftoverAction !== undefined ? { leftoverAction } : {}),
    ...(shortfallSource !== undefined ? { shortfallSource } : {}),
    ...(note !== undefined ? { note } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    clientUpdatedAt: toFiniteNumber(row.client_updated_at, 0),
    deletedAt: row.deleted_at ?? null,
  };
}
