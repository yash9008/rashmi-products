import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { type SupabaseClient } from "@supabase/supabase-js";
import {
  createEmptyStore,
  getStoreFreshness,
  normalizeAccrualMonth,
  normalizeStore,
} from "@/lib/storage";
import {
  applySyncOperationToStore,
  mergeSyncPullIntoStore,
  storeToSyncRows,
} from "@/lib/sync-merge";
import { getSyncBackend } from "@/lib/server/auth";
import {
  isValidPartyChannels,
  normalizePartyChannels,
} from "@/lib/party-channels";
import {
  isValidPartyRates,
  normalizePartyRates,
  sanitizeSaleLineItemsForEntry,
} from "@/lib/party-rates";
import {
  isValidUdhariBillCutoffs,
  isValidUdhariBillingCycles,
  normalizeDeliveryCharge,
  normalizeUdhariBillCutoffs,
  normalizeUdhariBillingCycles,
} from "@/lib/udhari";
import { normalizePreOrder } from "@/lib/preorders";
import {
  isValidProfiles,
  isValidPouchHandedOver,
  normalizeProfiles,
  normalizePouchHandedOver,
  sanitizeEntrySettlementFields,
} from "@/lib/cash-profiles";
import {
  dbToDayRow,
  dbToEntryRow,
  dbToOrderRow,
  dbToPaymentRow,
  dbToPreOrderRow,
  dbToPouchSettlementRow,
  dbToProductRow,
  dbToSettingsRow,
  getSupabaseAdmin,
  type DbDayReconciliation,
  type DbLedgerEntry,
  type DbLedgerSettings,
  type DbPouchSettlement,
  type DbPreOrder,
  type DbProduct,
  type DbUdhariOrder,
  type DbUdhariPayment,
} from "@/lib/server/supabase";
import { type LedgerStore } from "@/types/ledger";
import {
  type SyncOperation,
  type SyncPullResponse,
  type SyncPushResponse,
  type SyncSettingsRow,
} from "@/types/sync";

let localWriteQueue: Promise<void> = Promise.resolve();

function withLocalWriteLock<T>(task: () => Promise<T>): Promise<T> {
  const run = localWriteQueue.then(task, task);
  localWriteQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

function getLocalLedgerPath(): string {
  const override = process.env.LEDGER_DATA_PATH?.trim();
  if (override) {
    return path.resolve(override);
  }
  return path.join(process.cwd(), "data", "ledger.json");
}

async function readLocalFileStore(): Promise<LedgerStore | null> {
  const ledgerPath = getLocalLedgerPath();
  try {
    const raw = await fs.readFile(/*turbopackIgnore: true*/ ledgerPath, "utf8");
    return normalizeStore(JSON.parse(raw));
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === "ENOENT") {
      return null;
    }
    throw err;
  }
}

async function writeLocalFileStore(store: LedgerStore): Promise<void> {
  const ledgerPath = getLocalLedgerPath();
  await fs.mkdir(/*turbopackIgnore: true*/ path.dirname(ledgerPath), {
    recursive: true,
  });
  const tmpPath = `${ledgerPath}.${process.pid}.${crypto.randomUUID()}.tmp`;
  try {
    await fs.writeFile(
      /*turbopackIgnore: true*/ tmpPath,
      `${JSON.stringify(store, null, 2)}\n`,
      "utf8"
    );
    await fs.rename(/*turbopackIgnore: true*/ tmpPath, ledgerPath);
  } catch (err) {
    await fs.unlink(/*turbopackIgnore: true*/ tmpPath).catch(() => {});
    throw err;
  }
}

function maxIsoCursor(timestamps: Array<string | null | undefined>, fallback: string): string {
  let maxMs = -1;
  for (const ts of timestamps) {
    if (!ts) continue;
    const ms = Date.parse(ts);
    if (Number.isFinite(ms) && ms > maxMs) {
      maxMs = ms;
    }
  }
  return maxMs >= 0 ? new Date(maxMs).toISOString() : fallback;
}

function mapSettingsRow(row: DbLedgerSettings): SyncSettingsRow {
  const mapped = dbToSettingsRow(row);
  const partyChannels = normalizePartyChannels(
    (row as DbLedgerSettings & { party_channels?: unknown }).party_channels
  );
  // Distinguish a pre-migration/null column (preserve the client's rates)
  // from an explicitly stored map, including `{}` (a cleared map must sync).
  const rawPartyRates = (
    row as DbLedgerSettings & { party_rates?: unknown }
  ).party_rates;
  const hasPartyRates = rawPartyRates !== undefined && rawPartyRates !== null;
  const partyRates = normalizePartyRates(rawPartyRates);
  // Distinguish a pre-migration/null column (preserve the client's cutoffs)
  // from an explicitly stored map, including `{}` (a cleared map must sync).
  const rawCutoffs = (
    row as DbLedgerSettings & { udhari_bill_cutoffs?: unknown }
  ).udhari_bill_cutoffs;
  const hasCutoffs = rawCutoffs !== undefined && rawCutoffs !== null;
  const udhariBillCutoffs = normalizeUdhariBillCutoffs(rawCutoffs);
  const rawBillingCycles = (
    row as DbLedgerSettings & { udhari_billing_cycles?: unknown }
  ).udhari_billing_cycles;
  const hasBillingCycles =
    rawBillingCycles !== undefined && rawBillingCycles !== null;
  const udhariBillingCycles = normalizeUdhariBillingCycles(rawBillingCycles);
  // Absent/empty map (pre-migration row) stays `undefined` so the client keeps
  // its own overrides instead of treating the row as an explicit wipe.
  const rawProfiles = (row as DbLedgerSettings & { profiles?: unknown }).profiles;
  const profiles =
    Array.isArray(rawProfiles) && rawProfiles.length > 0
      ? normalizeProfiles(rawProfiles)
      : undefined;
  return {
    ...mapped,
    ...(Object.keys(partyChannels).length > 0 ? { partyChannels } : {}),
    ...(hasPartyRates ? { partyRates } : {}),
    ...(hasCutoffs ? { udhariBillCutoffs } : {}),
    ...(hasBillingCycles ? { udhariBillingCycles } : {}),
    ...(profiles !== undefined ? { profiles } : {}),
  };
}

function isValidOptionalOrderId(value: unknown): boolean {
  return value === undefined || value === null || typeof value === "string";
}

function isValidUnit(value: unknown): boolean {
  return value === "pkt" || value === "pc" || value === "kg";
}

function isValidOptionalNonNegativeNumber(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    (typeof value === "number" && Number.isFinite(value) && value >= 0)
  );
}

function isValidOptionalLinkedPayment(value: unknown): boolean {
  if (value === undefined) return true;
  if (!value || typeof value !== "object") return false;
  return isValidOptionalOrderId((value as { orderId?: unknown }).orderId);
}

function validateOperation(op: unknown): op is SyncOperation {
  if (!op || typeof op !== "object") return false;
  const candidate = op as Partial<SyncOperation>;
  if (
    typeof candidate.kind !== "string" ||
    typeof candidate.opId !== "string" ||
    !candidate.opId.trim() ||
    typeof candidate.clientTs !== "number" ||
    !Number.isFinite(candidate.clientTs) ||
    candidate.clientTs <= 0
  ) {
    return false;
  }

  switch (candidate.kind) {
    case "upsert_entry": {
      const e = candidate.entry;
      return Boolean(
        typeof candidate.date === "string" &&
          candidate.date.trim() &&
          e &&
          typeof e.id === "string" &&
          e.id.trim() &&
          (e.type === "income" || e.type === "expense") &&
          typeof e.amount === "number" &&
          Number.isFinite(e.amount) &&
          e.amount > 0 &&
          (e.mode === "cash" || e.mode === "upi") &&
          (e.items === undefined || Array.isArray(e.items)) &&
          isValidOptionalLinkedPayment(
            (candidate as { linkedUdhariPayment?: unknown })
              .linkedUdhariPayment
          )
      );
    }
    case "delete_entry":
      return Boolean(
        typeof candidate.id === "string" &&
          candidate.id.trim() &&
          typeof candidate.date === "string"
      );
    case "upsert_day_reconciliation":
      return Boolean(
        typeof candidate.date === "string" &&
          candidate.date.trim() &&
          (candidate.openingCashOverride === null ||
            (typeof candidate.openingCashOverride === "number" &&
              Number.isFinite(candidate.openingCashOverride) &&
              candidate.openingCashOverride >= 0)) &&
          typeof candidate.cashAdded === "number" &&
          Number.isFinite(candidate.cashAdded) &&
          candidate.cashAdded >= 0 &&
          typeof candidate.cashDeposited === "number" &&
          Number.isFinite(candidate.cashDeposited) &&
          candidate.cashDeposited >= 0 &&
          (candidate.pouchSaved === undefined ||
            candidate.pouchSaved === null ||
            (typeof candidate.pouchSaved === "number" &&
              Number.isFinite(candidate.pouchSaved) &&
              candidate.pouchSaved >= 0)) &&
          (candidate.actualCashCount === null ||
            (typeof candidate.actualCashCount === "number" &&
              Number.isFinite(candidate.actualCashCount) &&
              candidate.actualCashCount >= 0)) &&
          (candidate.pouchHandedOver === undefined ||
            isValidPouchHandedOver(candidate.pouchHandedOver))
      );
    case "upsert_product": {
      const p = candidate.product;
      return Boolean(
        p &&
          typeof p.id === "string" &&
          p.id.trim() &&
          typeof p.name === "string" &&
          p.name.trim() &&
          isValidUnit(p.defaultUnit) &&
          Array.isArray(p.allowedUnits) &&
          p.allowedUnits.length > 0 &&
          p.allowedUnits.every(isValidUnit) &&
          isValidOptionalNonNegativeNumber(p.defaultKgRate)
      );
    }
    case "delete_product":
      return Boolean(typeof candidate.id === "string" && candidate.id.trim());
    case "upsert_udhari_order": {
      const o = candidate.order;
      return Boolean(
        o &&
          typeof o.id === "string" &&
          o.id.trim() &&
          typeof o.date === "string" &&
          o.date.trim() &&
          typeof o.customer === "string" &&
          o.customer.trim() &&
          typeof o.productName === "string" &&
          o.productName.trim() &&
          typeof o.quantity === "number" &&
          Number.isFinite(o.quantity) &&
          o.quantity > 0 &&
          typeof o.amount === "number" &&
          Number.isFinite(o.amount) &&
          o.amount > 0 &&
          isValidUnit(o.unit) &&
          isValidOptionalNonNegativeNumber(o.deliveryCharge)
      );
    }
    case "delete_udhari_order":
      return Boolean(typeof candidate.id === "string" && candidate.id.trim());
    case "upsert_pre_order":
      return normalizePreOrder(candidate.order) !== null;
    case "delete_pre_order":
      return Boolean(typeof candidate.id === "string" && candidate.id.trim());
    case "upsert_udhari_payment": {
      const p = candidate.payment;
      const e = candidate.linkedEntry;
      return Boolean(
        p &&
          e &&
          typeof p.id === "string" &&
          p.id.trim() &&
          typeof p.date === "string" &&
          p.date.trim() &&
          typeof p.customer === "string" &&
          p.customer.trim() &&
          typeof p.amount === "number" &&
          Number.isFinite(p.amount) &&
          p.amount > 0 &&
          typeof e.id === "string" &&
          e.id.trim() &&
          typeof e.amount === "number" &&
          Number.isFinite(e.amount) &&
          e.amount > 0 &&
          isValidOptionalOrderId(p.orderId)
      );
    }
    case "delete_udhari_payment":
      return Boolean(
        typeof candidate.paymentId === "string" &&
          candidate.paymentId.trim() &&
          Array.isArray(candidate.ledgerEntryIds)
      );
    case "update_settings":
      return (
        (candidate.pouchDailyTarget === undefined ||
          (typeof candidate.pouchDailyTarget === "number" &&
            Number.isFinite(candidate.pouchDailyTarget) &&
            candidate.pouchDailyTarget >= 0)) &&
        (candidate.pouchStartDate === undefined ||
          (typeof candidate.pouchStartDate === "string" &&
            /^\d{4}-\d{2}-\d{2}$/.test(candidate.pouchStartDate.trim()))) &&
        (candidate.partyChannels === undefined ||
          isValidPartyChannels(candidate.partyChannels)) &&
        (candidate.partyRates === undefined ||
          isValidPartyRates(candidate.partyRates)) &&
        (candidate.udhariBillCutoffs === undefined ||
          isValidUdhariBillCutoffs(candidate.udhariBillCutoffs)) &&
        (candidate.udhariBillingCycles === undefined ||
          isValidUdhariBillingCycles(candidate.udhariBillingCycles)) &&
        (candidate.profiles === undefined || isValidProfiles(candidate.profiles))
      );
    case "upsert_pouch_settlement": {
      const s = candidate.settlement;
      return Boolean(
        s &&
          typeof s.yearMonth === "string" &&
          /^\d{4}-\d{2}$/.test(s.yearMonth.trim()) &&
          typeof s.settledDate === "string" &&
          /^\d{4}-\d{2}-\d{2}$/.test(s.settledDate.trim()) &&
          typeof s.rentAmount === "number" &&
          Number.isFinite(s.rentAmount) &&
          s.rentAmount >= 0 &&
          typeof s.labourAmount === "number" &&
          Number.isFinite(s.labourAmount) &&
          s.labourAmount >= 0 &&
          typeof s.otherAmount === "number" &&
          Number.isFinite(s.otherAmount) &&
          s.otherAmount >= 0
      );
    }
    case "delete_pouch_settlement":
      return Boolean(
        typeof candidate.yearMonth === "string" &&
          /^\d{4}-\d{2}$/.test(candidate.yearMonth.trim())
      );
    case "replace_store":
      return normalizeStore(candidate.store) !== null;
    default:
      return false;
  }
}

export class InvalidSyncOperationError extends Error {}

function isMissingSchemaError(
  err: { code?: string | null; message?: string | null } | null | undefined
): boolean {
  if (!err) return false;
  const code = err.code ?? "";
  const msg = (err.message ?? "").toLowerCase();
  return (
    code === "42P01" ||
    code === "42703" ||
    code === "PGRST204" ||
    code === "PGRST205" ||
    msg.includes("does not exist") ||
    msg.includes("schema cache")
  );
}

function isMissingPreOrdersTableError(
  err: { code?: string | null; message?: string | null } | null | undefined
): boolean {
  if (!err) return false;
  const code = err.code ?? "";
  const msg = (err.message ?? "").toLowerCase();
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    (msg.includes("pre_orders") &&
      (msg.includes("does not exist") || msg.includes("schema cache")))
  );
}

const PRE_ORDERS_SCHEMA_HINT =
  "Supabase schema needs update: run supabase/pre-orders-migration.sql to enable Pre-Order cloud sync.";

async function getExistingPreOrderClientTs(
  supabase: SupabaseClient,
  id: string
): Promise<{ exists: boolean; clientUpdatedAt: number }> {
  try {
    return await getExistingClientTs(supabase, "pre_orders", "id", id);
  } catch (err) {
    const msg = err instanceof Error ? err.message.toLowerCase() : "";
    if (
      msg.includes("pre_orders") &&
      (msg.includes("does not exist") || msg.includes("schema cache"))
    ) {
      throw new Error(PRE_ORDERS_SCHEMA_HINT);
    }
    throw err;
  }
}

function sanitizeEntrySettlementDbFields(entry: {
  type: "income" | "expense";
  mode: "cash" | "upi";
  handledBy?: string | null;
  changeGiven?: number | null;
  changeGivenMode?: "cash" | "upi" | null;
  changeReimburseMode?: "pouch" | "upi" | null;
  personalUpi?: boolean | null;
  accrualMonth?: string | null;
  entryDate?: string;
}): {
  change_given: number | null;
  change_given_mode: string | null;
  change_reimburse_mode: string | null;
  personal_upi: boolean | null;
  accrual_month: string | null;
} {
  const fields = sanitizeEntrySettlementFields(entry);
  return {
    change_given: fields.changeGiven ?? null,
    change_given_mode: fields.changeGivenMode ?? null,
    change_reimburse_mode: fields.changeReimburseMode ?? null,
    personal_upi: fields.personalUpi ? true : null,
    accrual_month:
      normalizeAccrualMonth(entry.accrualMonth, entry.type, entry.entryDate) ??
      null,
  };
}

function stripEntryColumns(
  row: Record<string, unknown>,
  columns: string[]
): Record<string, unknown> {
  const next = { ...row };
  for (const column of columns) delete next[column];
  return next;
}

/**
 * True only when the database error names one of the optional columns we sent.
 * Checking the column name keeps an unrelated missing-column error from
 * stripping fields that DO exist on the server.
 */
function isMissingNamedColumnError(
  err: { code?: string | null; message?: string | null } | null | undefined,
  columns: string[]
): boolean {
  if (!err) return false;
  const msg = (err.message ?? "").toLowerCase();
  return columns.some((column) => msg.includes(column.toLowerCase()));
}

function isMissingOrderIdColumnError(
  err: { code?: string | null; message?: string | null } | null | undefined
): boolean {
  if (!err) return false;
  const code = err.code ?? "";
  const msg = (err.message ?? "").toLowerCase();
  return (
    code === "42703" ||
    code === "PGRST204" ||
    code === "PGRST205" ||
    msg.includes("order_id") ||
    msg.includes("schema cache")
  );
}

function isMissingColumnError(
  err: { code?: string | null; message?: string | null } | null | undefined,
  column: string
): boolean {
  if (!err) return false;
  const code = err.code ?? "";
  const msg = (err.message ?? "").toLowerCase();
  return (
    code === "42703" ||
    code === "PGRST204" ||
    code === "PGRST205" ||
    msg.includes(column.toLowerCase()) ||
    msg.includes("schema cache")
  );
}

async function getExistingClientTs(
  supabase: SupabaseClient,
  table: string,
  pkColumn: string,
  pkValue: string
): Promise<{ exists: boolean; clientUpdatedAt: number }> {
  const { data, error } = await supabase
    .from(table)
    .select("client_updated_at")
    .eq(pkColumn, pkValue)
    .maybeSingle();
  if (error) {
    throw new Error(`[supabase] Failed to inspect ${table}: ${error.message}`);
  }
  if (!data) {
    return { exists: false, clientUpdatedAt: 0 };
  }
  const ts = Number((data as { client_updated_at?: unknown }).client_updated_at);
  return { exists: true, clientUpdatedAt: Number.isFinite(ts) ? ts : 0 };
}

async function applySupabaseOperation(
  supabase: SupabaseClient,
  op: SyncOperation,
  deviceId: string,
  serverNowIso: string
): Promise<void> {
  switch (op.kind) {
    case "upsert_entry": {
      const existing = await getExistingClientTs(
        supabase,
        "ledger_entries",
        "id",
        op.entry.id
      );
      if (!existing.exists || existing.clientUpdatedAt <= op.clientTs) {
        // `items === undefined` means an older client that does not know
        // about line items: omit the column so existing items are preserved.
        const incomingItems = Array.isArray(op.entry.items)
          ? sanitizeSaleLineItemsForEntry(
              op.entry.items,
              op.entry.type,
              op.entry.udhariPaymentId
            ) ?? []
          : undefined;
        const entryPayload: Record<string, unknown> = {
          id: op.entry.id,
          date: op.date,
          type: op.entry.type,
          party: op.entry.party ?? "",
          note: op.entry.note ?? null,
          amount: op.entry.amount,
          mode: op.entry.mode,
          udhari_payment_id: op.entry.udhariPaymentId ?? null,
          handled_by: op.entry.handledBy?.trim() || null,
          ...sanitizeEntrySettlementDbFields({
            type: op.entry.type,
            mode: op.entry.mode === "upi" ? "upi" : "cash",
            handledBy: op.entry.handledBy,
            changeGiven: op.entry.changeGiven,
            changeGivenMode: op.entry.changeGivenMode,
            changeReimburseMode: op.entry.changeReimburseMode,
            personalUpi: op.entry.personalUpi,
            accrualMonth: op.entry.accrualMonth,
            entryDate: op.date,
          }),
          ...(incomingItems !== undefined
            ? { items: incomingItems.length > 0 ? incomingItems : null }
            : {}),
          created_at: op.entry.createdAt || serverNowIso,
          updated_at: serverNowIso,
          client_updated_at: op.clientTs,
          deleted_at: null,
          updated_by_device: deviceId,
        };
        let payload = entryPayload;
        let { error } = await supabase
          .from("ledger_entries")
          .upsert(payload, { onConflict: "id" });
        if (error && "items" in payload && isMissingNamedColumnError(error, ["items"])) {
          payload = stripEntryColumns(payload, ["items"]);
          const retry = await supabase
            .from("ledger_entries")
            .upsert(payload, { onConflict: "id" });
          error = retry.error;
        }
        if (
          error &&
          ("change_given" in payload ||
            "change_given_mode" in payload ||
            "change_reimburse_mode" in payload ||
            "personal_upi" in payload) &&
          isMissingNamedColumnError(error, [
            "change_given",
            "change_given_mode",
            "change_reimburse_mode",
            "personal_upi",
          ])
        ) {
          payload = stripEntryColumns(payload, [
            "change_given",
            "change_given_mode",
            "change_reimburse_mode",
            "personal_upi",
          ]);
          const retry = await supabase
            .from("ledger_entries")
            .upsert(payload, { onConflict: "id" });
          error = retry.error;
        }
        if (
          error &&
          "accrual_month" in payload &&
          isMissingNamedColumnError(error, ["accrual_month"])
        ) {
          payload = stripEntryColumns(payload, ["accrual_month"]);
          const retry = await supabase
            .from("ledger_entries")
            .upsert(payload, { onConflict: "id" });
          error = retry.error;
        }
        if (error && "handled_by" in payload && isMissingSchemaError(error)) {
          payload = stripEntryColumns(payload, ["handled_by"]);
          const retry = await supabase
            .from("ledger_entries")
            .upsert(payload, { onConflict: "id" });
          error = retry.error;
        }
        if (error) {
          throw new Error(`[supabase] upsert_entry failed: ${error.message}`);
        }
      }

      if (op.linkedUdhariPayment) {
        const pay = op.linkedUdhariPayment;
        const existingPay = await getExistingClientTs(
          supabase,
          "udhari_payments",
          "id",
          pay.id
        );
        if (!existingPay.exists || existingPay.clientUpdatedAt <= op.clientTs) {
          const payPayload = {
            id: pay.id,
            date: pay.date,
            customer: pay.customer,
            amount: pay.amount,
            mode: pay.mode,
            note: pay.note ?? null,
            order_id: pay.orderId?.trim() || null,
            ledger_entry_id: pay.ledgerEntryId,
            created_at: pay.createdAt || serverNowIso,
            updated_at: serverNowIso,
            client_updated_at: op.clientTs,
            deleted_at: null,
            updated_by_device: deviceId,
          };
          let { error: payError } = await supabase
            .from("udhari_payments")
            .upsert(payPayload, { onConflict: "id" });
          if (payError && isMissingOrderIdColumnError(payError)) {
            const legacyPayPayload = { ...payPayload };
            delete (legacyPayPayload as { order_id?: string | null }).order_id;
            const retry = await supabase
              .from("udhari_payments")
              .upsert(legacyPayPayload, { onConflict: "id" });
            payError = retry.error;
          }
          if (payError) {
            throw new Error(
              `[supabase] upsert_entry linked payment failed: ${payError.message}`
            );
          }
        }
      }
      return;
    }

    case "delete_entry": {
      const existing = await getExistingClientTs(
        supabase,
        "ledger_entries",
        "id",
        op.id
      );
      if (existing.exists && existing.clientUpdatedAt <= op.clientTs) {
        const { error } = await supabase
          .from("ledger_entries")
          .update({
            deleted_at: serverNowIso,
            updated_at: serverNowIso,
            client_updated_at: op.clientTs,
            updated_by_device: deviceId,
          })
          .eq("id", op.id);
        if (error) {
          throw new Error(`[supabase] delete_entry failed: ${error.message}`);
        }
      }

      if (op.linkedUdhariPaymentId) {
        const existingPay = await getExistingClientTs(
          supabase,
          "udhari_payments",
          "id",
          op.linkedUdhariPaymentId
        );
        if (existingPay.exists && existingPay.clientUpdatedAt <= op.clientTs) {
          const { error: payError } = await supabase
            .from("udhari_payments")
            .update({
              deleted_at: serverNowIso,
              updated_at: serverNowIso,
              client_updated_at: op.clientTs,
              updated_by_device: deviceId,
            })
            .eq("id", op.linkedUdhariPaymentId);
          if (payError) {
            throw new Error(
              `[supabase] delete_entry linked payment failed: ${payError.message}`
            );
          }
        }
      }
      return;
    }

    case "upsert_day_reconciliation": {
      const existing = await getExistingClientTs(
        supabase,
        "day_reconciliations",
        "date",
        op.date
      );
      if (!existing.exists || existing.clientUpdatedAt <= op.clientTs) {
        const pouchSaved =
          typeof op.pouchSaved === "number" &&
          Number.isFinite(op.pouchSaved) &&
          op.pouchSaved >= 0
            ? Math.round(op.pouchSaved * 100) / 100
            : null;
        const pouchHandedOver = normalizePouchHandedOver(op.pouchHandedOver);
        const basePayload = {
          date: op.date,
          opening_cash_override: op.openingCashOverride,
          cash_added: op.cashAdded,
          cash_added_source: op.cashAddedSource ?? null,
          cash_deposited: op.cashDeposited,
          cash_deposited_target: op.cashDepositedTarget ?? null,
          actual_cash_count: op.actualCashCount,
          note: op.note?.trim() ? op.note.trim() : null,
          updated_at: serverNowIso,
          client_updated_at: op.clientTs,
          deleted_at: null,
          updated_by_device: deviceId,
        };
        const { error } = await supabase.from("day_reconciliations").upsert(
          {
            ...basePayload,
            pouch_saved: pouchSaved,
            ...(op.pouchHandedOver !== undefined
              ? { pouch_handed_over: pouchHandedOver }
              : {}),
          },
          { onConflict: "date" }
        );
        if (error) {
          if (isMissingSchemaError(error)) {
            if (pouchSaved !== null) {
              throw new Error(
                "Supabase schema needs update: run supabase/schema.sql to enable Pouch cloud sync."
              );
            }
            if (Object.keys(pouchHandedOver).length > 0) {
              throw new Error(
                "Supabase schema needs update: run supabase/schema.sql to enable Pouch Handoff cloud sync."
              );
            }
            const { error: fallbackErr } = await supabase
              .from("day_reconciliations")
              .upsert(basePayload, { onConflict: "date" });
            if (fallbackErr) {
              throw new Error(
                `[supabase] upsert_day_reconciliation failed: ${fallbackErr.message}`
              );
            }
          } else {
            throw new Error(
              `[supabase] upsert_day_reconciliation failed: ${error.message}`
            );
          }
        }
      }
      return;
    }

    case "upsert_product": {
      const existing = await getExistingClientTs(
        supabase,
        "products",
        "id",
        op.product.id
      );
      if (!existing.exists || existing.clientUpdatedAt <= op.clientTs) {
        let productPayload: Record<string, unknown> = {
          id: op.product.id,
          name: op.product.name,
          marathi_name: op.product.marathiName ?? null,
          default_unit: op.product.defaultUnit,
          allowed_units: op.product.allowedUnits,
          pieces_per_packet: op.product.piecesPerPacket ?? null,
          default_packet_rate: op.product.defaultPacketRate ?? null,
          default_piece_rate: op.product.defaultPieceRate ?? null,
          default_kg_rate: op.product.defaultKgRate ?? null,
          direct_packet_rate: op.product.directPacketRate ?? null,
          direct_piece_rate: op.product.directPieceRate ?? null,
          direct_kg_rate: op.product.directKgRate ?? null,
          sort_order: op.sortOrder ?? 0,
          updated_at: serverNowIso,
          client_updated_at: op.clientTs,
          deleted_at: null,
          updated_by_device: deviceId,
        };
        let { error } = await supabase
          .from("products")
          .upsert(productPayload, { onConflict: "id" });
        if (
          error &&
          isMissingNamedColumnError(error, [
            "direct_packet_rate",
            "direct_piece_rate",
            "direct_kg_rate",
          ])
        ) {
          productPayload = stripEntryColumns(productPayload, [
            "direct_packet_rate",
            "direct_piece_rate",
            "direct_kg_rate",
          ]);
          const retry = await supabase
            .from("products")
            .upsert(productPayload, { onConflict: "id" });
          error = retry.error;
        }
        if (error && isMissingColumnError(error, "default_kg_rate")) {
          productPayload = stripEntryColumns(productPayload, [
            "default_kg_rate",
          ]);
          const retry = await supabase
            .from("products")
            .upsert(productPayload, { onConflict: "id" });
          error = retry.error;
        }
        if (error) {
          throw new Error(`[supabase] upsert_product failed: ${error.message}`);
        }
      }
      return;
    }

    case "delete_product": {
      const existing = await getExistingClientTs(
        supabase,
        "products",
        "id",
        op.id
      );
      if (existing.exists && existing.clientUpdatedAt <= op.clientTs) {
        const { error } = await supabase
          .from("products")
          .update({
            deleted_at: serverNowIso,
            updated_at: serverNowIso,
            client_updated_at: op.clientTs,
            updated_by_device: deviceId,
          })
          .eq("id", op.id);
        if (error) {
          throw new Error(`[supabase] delete_product failed: ${error.message}`);
        }
      }
      return;
    }

    case "upsert_udhari_order": {
      const existing = await getExistingClientTs(
        supabase,
        "udhari_orders",
        "id",
        op.order.id
      );
      if (!existing.exists || existing.clientUpdatedAt <= op.clientTs) {
        const orderPayload = {
          id: op.order.id,
          date: op.order.date,
          customer: op.order.customer,
          product_id: op.order.productId ?? null,
          product_name: op.order.productName,
          quantity: op.order.quantity,
          unit: op.order.unit,
          pieces_per_packet:
            op.order.unit !== "pkt" ? null : op.order.piecesPerPacket ?? null,
          unit_rate: op.order.unitRate,
          delivery_charge: normalizeDeliveryCharge(op.order.deliveryCharge) ?? 0,
          amount: op.order.amount,
          note: op.order.note ?? null,
          created_at: op.order.createdAt || serverNowIso,
          updated_at: serverNowIso,
          client_updated_at: op.clientTs,
          deleted_at: null,
          updated_by_device: deviceId,
        };
        let { error } = await supabase
          .from("udhari_orders")
          .upsert(orderPayload, { onConflict: "id" });
        if (error && isMissingColumnError(error, "delivery_charge")) {
          const legacyPayload = { ...orderPayload };
          delete (legacyPayload as { delivery_charge?: number }).delivery_charge;
          const retry = await supabase
            .from("udhari_orders")
            .upsert(legacyPayload, { onConflict: "id" });
          error = retry.error;
        }
        if (error) {
          throw new Error(
            `[supabase] upsert_udhari_order failed: ${error.message}`
          );
        }
      }
      return;
    }

    case "delete_udhari_order": {
      const existing = await getExistingClientTs(
        supabase,
        "udhari_orders",
        "id",
        op.id
      );
      if (existing.exists && existing.clientUpdatedAt <= op.clientTs) {
        const { error } = await supabase
          .from("udhari_orders")
          .update({
            deleted_at: serverNowIso,
            updated_at: serverNowIso,
            client_updated_at: op.clientTs,
            updated_by_device: deviceId,
          })
          .eq("id", op.id);
        if (error) {
          throw new Error(
            `[supabase] delete_udhari_order failed: ${error.message}`
          );
        }
      }
      return;
    }

    case "upsert_pre_order": {
      const normalized = normalizePreOrder(op.order);
      if (!normalized) return;
      const existing = await getExistingPreOrderClientTs(
        supabase,
        normalized.id
      );
      if (!existing.exists || existing.clientUpdatedAt <= op.clientTs) {
        const { error } = await supabase.from("pre_orders").upsert(
          {
            id: normalized.id,
            campaign: normalized.campaign ?? null,
            delivery_date: normalized.deliveryDate,
            delivery_slot: normalized.deliverySlot ?? null,
            customer: normalized.customer,
            phone: normalized.phone ?? null,
            channel: normalized.channel ?? null,
            items: normalized.items,
            delivery_charge: normalized.deliveryCharge ?? 0,
            total_amount: normalized.totalAmount,
            advance_amount: normalized.advanceAmount,
            advance_mode: normalized.advanceMode ?? null,
            advance_date: normalized.advanceDate ?? null,
            advance_ledger_entry_id: normalized.advanceLedgerEntryId ?? null,
            status: normalized.status,
            delivered_date: normalized.deliveredDate ?? null,
            balance_amount: normalized.balanceAmount ?? null,
            balance_settlement_mode: normalized.balanceSettlementMode ?? null,
            balance_ledger_entry_id: normalized.balanceLedgerEntryId ?? null,
            balance_udhari_order_ids: normalized.balanceUdhariOrderIds ?? [],
            note: normalized.note ?? null,
            handled_by: normalized.handledBy?.trim() || null,
            created_at: normalized.createdAt || serverNowIso,
            updated_at: serverNowIso,
            client_updated_at: op.clientTs,
            deleted_at: null,
            updated_by_device: deviceId,
          },
          { onConflict: "id" }
        );
        if (error) {
          if (isMissingPreOrdersTableError(error)) {
            throw new Error(PRE_ORDERS_SCHEMA_HINT);
          }
          throw new Error(`[supabase] upsert_pre_order failed: ${error.message}`);
        }
      }
      return;
    }

    case "delete_pre_order": {
      const existing = await getExistingPreOrderClientTs(supabase, op.id);
      if (existing.exists && existing.clientUpdatedAt <= op.clientTs) {
        const { error } = await supabase
          .from("pre_orders")
          .update({
            deleted_at: serverNowIso,
            updated_at: serverNowIso,
            client_updated_at: op.clientTs,
            updated_by_device: deviceId,
          })
          .eq("id", op.id);
        if (error) {
          if (isMissingPreOrdersTableError(error)) {
            throw new Error(PRE_ORDERS_SCHEMA_HINT);
          }
          throw new Error(`[supabase] delete_pre_order failed: ${error.message}`);
        }
      }
      return;
    }

    case "upsert_udhari_payment": {
      const existingPay = await getExistingClientTs(
        supabase,
        "udhari_payments",
        "id",
        op.payment.id
      );
      if (!existingPay.exists || existingPay.clientUpdatedAt <= op.clientTs) {
        const payPayload = {
          id: op.payment.id,
          date: op.payment.date,
          customer: op.payment.customer,
          amount: op.payment.amount,
          mode: op.payment.mode,
          note: op.payment.note ?? null,
          order_id: op.payment.orderId?.trim() || null,
          ledger_entry_id: op.payment.ledgerEntryId,
          created_at: op.payment.createdAt || serverNowIso,
          updated_at: serverNowIso,
          client_updated_at: op.clientTs,
          deleted_at: null,
          updated_by_device: deviceId,
        };
        let { error: payError } = await supabase
          .from("udhari_payments")
          .upsert(payPayload, { onConflict: "id" });
        if (payError && isMissingOrderIdColumnError(payError)) {
          const legacyPayPayload = { ...payPayload };
          delete (legacyPayPayload as { order_id?: string | null }).order_id;
          const retry = await supabase
            .from("udhari_payments")
            .upsert(legacyPayPayload, { onConflict: "id" });
          payError = retry.error;
        }
        if (payError) {
          throw new Error(
            `[supabase] upsert_udhari_payment failed: ${payError.message}`
          );
        }
      }

      const existingEntry = await getExistingClientTs(
        supabase,
        "ledger_entries",
        "id",
        op.linkedEntry.id
      );
      if (!existingEntry.exists || existingEntry.clientUpdatedAt <= op.clientTs) {
        let linkedEntryPayload: Record<string, unknown> = {
          id: op.linkedEntry.id,
          date: op.payment.date,
          type: op.linkedEntry.type,
          party: op.linkedEntry.party,
          note: op.linkedEntry.note ?? null,
          amount: op.linkedEntry.amount,
          mode: op.linkedEntry.mode,
          udhari_payment_id: op.linkedEntry.udhariPaymentId ?? op.payment.id,
          handled_by: op.linkedEntry.handledBy?.trim() || null,
          ...sanitizeEntrySettlementDbFields({
            type: op.linkedEntry.type,
            mode: op.linkedEntry.mode === "upi" ? "upi" : "cash",
            handledBy: op.linkedEntry.handledBy,
            changeGiven: op.linkedEntry.changeGiven,
            changeGivenMode: op.linkedEntry.changeGivenMode,
            changeReimburseMode: op.linkedEntry.changeReimburseMode,
            personalUpi: op.linkedEntry.personalUpi,
            accrualMonth: op.linkedEntry.accrualMonth,
            entryDate: op.payment.date,
          }),
          created_at: op.linkedEntry.createdAt || serverNowIso,
          updated_at: serverNowIso,
          client_updated_at: op.clientTs,
          deleted_at: null,
          updated_by_device: deviceId,
        };
        let { error: entryError } = await supabase
          .from("ledger_entries")
          .upsert(linkedEntryPayload, { onConflict: "id" });
        if (
          entryError &&
          ("change_given" in linkedEntryPayload ||
            "change_given_mode" in linkedEntryPayload ||
            "change_reimburse_mode" in linkedEntryPayload ||
            "personal_upi" in linkedEntryPayload) &&
          isMissingNamedColumnError(entryError, [
            "change_given",
            "change_given_mode",
            "change_reimburse_mode",
            "personal_upi",
          ])
        ) {
          linkedEntryPayload = stripEntryColumns(linkedEntryPayload, [
            "change_given",
            "change_given_mode",
            "change_reimburse_mode",
            "personal_upi",
          ]);
          const retry = await supabase
            .from("ledger_entries")
            .upsert(linkedEntryPayload, { onConflict: "id" });
          entryError = retry.error;
        }
        if (
          entryError &&
          "accrual_month" in linkedEntryPayload &&
          isMissingNamedColumnError(entryError, ["accrual_month"])
        ) {
          linkedEntryPayload = stripEntryColumns(linkedEntryPayload, [
            "accrual_month",
          ]);
          const retry = await supabase
            .from("ledger_entries")
            .upsert(linkedEntryPayload, { onConflict: "id" });
          entryError = retry.error;
        }
        if (
          entryError &&
          "handled_by" in linkedEntryPayload &&
          isMissingSchemaError(entryError)
        ) {
          linkedEntryPayload = stripEntryColumns(linkedEntryPayload, [
            "handled_by",
          ]);
          const retry = await supabase
            .from("ledger_entries")
            .upsert(linkedEntryPayload, { onConflict: "id" });
          entryError = retry.error;
        }
        if (entryError) {
          throw new Error(
            `[supabase] upsert_udhari_payment linked entry failed: ${entryError.message}`
          );
        }
      }
      return;
    }

    case "delete_udhari_payment": {
      const existingPay = await getExistingClientTs(
        supabase,
        "udhari_payments",
        "id",
        op.paymentId
      );
      if (existingPay.exists && existingPay.clientUpdatedAt <= op.clientTs) {
        const { error: payError } = await supabase
          .from("udhari_payments")
          .update({
            deleted_at: serverNowIso,
            updated_at: serverNowIso,
            client_updated_at: op.clientTs,
            updated_by_device: deviceId,
          })
          .eq("id", op.paymentId);
        if (payError) {
          throw new Error(
            `[supabase] delete_udhari_payment failed: ${payError.message}`
          );
        }
      }

      const { error: byPayIdErr } = await supabase
        .from("ledger_entries")
        .update({
          deleted_at: serverNowIso,
          updated_at: serverNowIso,
          client_updated_at: op.clientTs,
          updated_by_device: deviceId,
        })
        .eq("udhari_payment_id", op.paymentId)
        .lte("client_updated_at", op.clientTs);
      if (byPayIdErr) {
        throw new Error(
          `[supabase] delete_udhari_payment linked entry cleanup failed: ${byPayIdErr.message}`
        );
      }

      if (op.ledgerEntryIds.length > 0) {
        const { error: byIdsErr } = await supabase
          .from("ledger_entries")
          .update({
            deleted_at: serverNowIso,
            updated_at: serverNowIso,
            client_updated_at: op.clientTs,
            updated_by_device: deviceId,
          })
          .in("id", op.ledgerEntryIds)
          .lte("client_updated_at", op.clientTs);
        if (byIdsErr) {
          throw new Error(
            `[supabase] delete_udhari_payment ids cleanup failed: ${byIdsErr.message}`
          );
        }
      }
      return;
    }

    case "update_settings": {
      const { data: existingRow, error: readErr } = await supabase
        .from("ledger_settings")
        .select("*")
        .eq("id", "default")
        .maybeSingle();
      if (readErr) {
        throw new Error(
          `[supabase] update_settings read failed: ${readErr.message}`
        );
      }
      const existing = existingRow as DbLedgerSettings | null;
      const existingTs = existing ? Number(existing.client_updated_at) || 0 : 0;
      if (existing && existingTs > op.clientTs) {
        return;
      }

      const basePayload = {
        id: "default",
        cash_box_mode: op.cashBoxMode ?? existing?.cash_box_mode ?? "continuous",
        known_income_parties:
          op.knownIncomeParties ?? existing?.known_income_parties ?? [],
        known_expense_labels:
          op.knownExpenseLabels ?? existing?.known_expense_labels ?? [],
        known_udhari_customers:
          op.knownUdhariCustomers ?? existing?.known_udhari_customers ?? [],
        updated_at: serverNowIso,
        client_updated_at: op.clientTs,
        updated_by_device: deviceId,
      };
      const nextPouchDailyTarget =
        op.pouchDailyTarget !== undefined
          ? op.pouchDailyTarget
          : existing?.pouch_daily_target;
      const nextPouchStartDate =
        op.pouchStartDate !== undefined
          ? op.pouchStartDate
          : existing?.pouch_start_date;
      // An op that omits `partyChannels` (older Android build) keeps the
      // persisted map untouched — never send a wipe for an absent map.
      const nextPartyChannels =
        op.partyChannels !== undefined
          ? normalizePartyChannels(op.partyChannels)
          : normalizePartyChannels(
              (existing as (DbLedgerSettings & { party_channels?: unknown }) | null)
                ?.party_channels
            );
      // Same omission rule for cutoffs: older clients omit the map and must
      // leave the persisted cutoffs untouched.
      const existingCutoffsRaw = (
        existing as (DbLedgerSettings & { udhari_bill_cutoffs?: unknown }) | null
      )?.udhari_bill_cutoffs;
      const hasExistingCutoffs =
        existingCutoffsRaw !== undefined && existingCutoffsRaw !== null;
      const nextUdhariBillCutoffs =
        op.udhariBillCutoffs !== undefined
          ? normalizeUdhariBillCutoffs(op.udhariBillCutoffs)
          : normalizeUdhariBillCutoffs(existingCutoffsRaw);
      const shouldWriteCutoffs =
        op.udhariBillCutoffs !== undefined ||
        (hasExistingCutoffs && Object.keys(nextUdhariBillCutoffs).length > 0);
      // Same omission rule for partyRates: an op that omits `partyRates`
      // (older Android build) keeps the persisted map untouched.
      const existingPartyRatesRaw = (
        existing as (DbLedgerSettings & { party_rates?: unknown }) | null
      )?.party_rates;
      const hasExistingPartyRates =
        existingPartyRatesRaw !== undefined && existingPartyRatesRaw !== null;
      const nextPartyRates =
        op.partyRates !== undefined
          ? normalizePartyRates(op.partyRates)
          : normalizePartyRates(existingPartyRatesRaw);
      const shouldWritePartyRates =
        op.partyRates !== undefined ||
        (hasExistingPartyRates && Object.keys(nextPartyRates).length > 0);
      // Same omission rule for billing cycles: older clients omit the map and
      // must leave the persisted cycles untouched.
      const existingBillingCyclesRaw = (
        existing as
          | (DbLedgerSettings & { udhari_billing_cycles?: unknown })
          | null
      )?.udhari_billing_cycles;
      const nextBillingCycles =
        op.udhariBillingCycles !== undefined
          ? normalizeUdhariBillingCycles(op.udhariBillingCycles)
          : normalizeUdhariBillingCycles(existingBillingCyclesRaw);
      const shouldWriteBillingCycles =
        op.udhariBillingCycles !== undefined ||
        Object.keys(nextBillingCycles).length > 0;
      const existingProfilesRaw = (
        existing as (DbLedgerSettings & { profiles?: unknown }) | null
      )?.profiles;
      const existingProfiles =
        Array.isArray(existingProfilesRaw) && existingProfilesRaw.length > 0
          ? normalizeProfiles(existingProfilesRaw)
          : undefined;
      const nextProfiles =
        op.profiles !== undefined
          ? normalizeProfiles(op.profiles)
          : existingProfiles;
      const fullPayload = {
        ...basePayload,
        ...(nextPouchDailyTarget !== undefined
          ? { pouch_daily_target: nextPouchDailyTarget }
          : {}),
        ...(nextPouchStartDate !== undefined
          ? { pouch_start_date: nextPouchStartDate }
          : {}),
        ...(op.partyChannels !== undefined ||
        Object.keys(nextPartyChannels).length > 0
          ? { party_channels: nextPartyChannels }
          : {}),
        ...(shouldWritePartyRates ? { party_rates: nextPartyRates } : {}),
        ...(shouldWriteCutoffs
          ? { udhari_bill_cutoffs: nextUdhariBillCutoffs }
          : {}),
        ...(shouldWriteBillingCycles
          ? { udhari_billing_cycles: nextBillingCycles }
          : {}),
        ...(nextProfiles !== undefined ? { profiles: nextProfiles } : {}),
      };
      const { error: writeErr } = await supabase
        .from("ledger_settings")
        .upsert(fullPayload, { onConflict: "id" });
      if (writeErr) {
        if (isMissingSchemaError(writeErr)) {
          // Degrade to the pre-migration column set instead of failing the
          // push: the pouch columns keep their old "needs migration" guard,
          // while a channel-only write is dropped quietly.
          if (
            op.pouchDailyTarget !== undefined ||
            op.pouchStartDate !== undefined
          ) {
            throw new Error(
              "Supabase schema needs update: run supabase/schema.sql to enable Pouch cloud sync."
            );
          }
          const { error: fallbackErr } = await supabase
            .from("ledger_settings")
            .upsert(basePayload, { onConflict: "id" });
          if (fallbackErr) {
            throw new Error(
              `[supabase] update_settings write failed: ${fallbackErr.message}`
            );
          }
          return;
        }
        throw new Error(
          `[supabase] update_settings write failed: ${writeErr.message}`
        );
      }
      return;
    }

    case "upsert_pouch_settlement": {
      const existing = await getExistingClientTs(
        supabase,
        "pouch_settlements",
        "year_month",
        op.settlement.yearMonth
      ).catch((err: unknown) => {
        const msg = err instanceof Error ? err.message.toLowerCase() : "";
        if (msg.includes("does not exist") || msg.includes("schema cache")) {
          throw new Error(
            "Supabase schema needs update: run supabase/schema.sql to enable Pouch cloud sync."
          );
        }
        throw err;
      });
      if (!existing.exists || existing.clientUpdatedAt <= op.clientTs) {
        const { error } = await supabase.from("pouch_settlements").upsert(
          {
            year_month: op.settlement.yearMonth,
            settled_date: op.settlement.settledDate,
            rent_amount: op.settlement.rentAmount,
            labour_amount: op.settlement.labourAmount,
            other_amount: op.settlement.otherAmount,
            leftover_action: op.settlement.leftoverAction ?? null,
            shortfall_source: op.settlement.shortfallSource ?? null,
            note: op.settlement.note?.trim() ? op.settlement.note.trim() : null,
            created_at: op.settlement.createdAt || serverNowIso,
            updated_at: serverNowIso,
            client_updated_at: op.clientTs,
            deleted_at: null,
            updated_by_device: deviceId,
          },
          { onConflict: "year_month" }
        );
        if (error) {
          if (isMissingSchemaError(error)) {
            throw new Error(
              "Supabase schema needs update: run supabase/schema.sql to enable Pouch cloud sync."
            );
          }
          throw new Error(
            `[supabase] upsert_pouch_settlement failed: ${error.message}`
          );
        }
      }
      return;
    }

    case "delete_pouch_settlement": {
      const existing = await getExistingClientTs(
        supabase,
        "pouch_settlements",
        "year_month",
        op.yearMonth
      ).catch((err: unknown) => {
        const msg = err instanceof Error ? err.message.toLowerCase() : "";
        if (msg.includes("does not exist") || msg.includes("schema cache")) {
          throw new Error(
            "Supabase schema needs update: run supabase/schema.sql to enable Pouch cloud sync."
          );
        }
        throw err;
      });
      if (existing.exists && existing.clientUpdatedAt <= op.clientTs) {
        const { error } = await supabase
          .from("pouch_settlements")
          .update({
            deleted_at: serverNowIso,
            updated_at: serverNowIso,
            client_updated_at: op.clientTs,
            updated_by_device: deviceId,
          })
          .eq("year_month", op.yearMonth);
        if (error) {
          throw new Error(
            `[supabase] delete_pouch_settlement failed: ${error.message}`
          );
        }
      }
      return;
    }

    case "replace_store": {
      await replaceStoreInSupabase(
        supabase,
        op.store,
        op.clientTs,
        deviceId,
        serverNowIso
      );
      return;
    }
  }
}

async function replaceStoreInSupabase(
  supabase: SupabaseClient,
  rawStore: LedgerStore,
  clientTs: number,
  deviceId: string,
  serverNowIso: string
): Promise<void> {
  const hasIncomingProfiles =
    Array.isArray(rawStore.profiles) && rawStore.profiles.length > 0;
  const normalized = normalizeStore(rawStore);
  if (!normalized) {
    throw new InvalidSyncOperationError("Invalid store payload");
  }
  const rows = storeToSyncRows(normalized, serverNowIso);

  // Fetch active PKs across tables so removed items receive tombstones
  const [eRes, dRes, pRes, oRes, payRes, psRes, preRes] = await Promise.all([
    supabase.from("ledger_entries").select("id").is("deleted_at", null),
    supabase.from("day_reconciliations").select("date").is("deleted_at", null),
    supabase.from("products").select("id").is("deleted_at", null),
    supabase.from("udhari_orders").select("id").is("deleted_at", null),
    supabase.from("udhari_payments").select("id").is("deleted_at", null),
    supabase.from("pouch_settlements").select("year_month").is("deleted_at", null),
    supabase.from("pre_orders").select("id").is("deleted_at", null),
  ]);

  for (const r of [eRes, dRes, pRes, oRes, payRes]) {
    if (r.error) {
      throw new Error(`[supabase] replace_store scan failed: ${r.error.message}`);
    }
  }
  const hasPouchSettlementsTable = !psRes.error;
  if (psRes.error && !isMissingSchemaError(psRes.error)) {
    throw new Error(
      `[supabase] replace_store scan failed: ${psRes.error.message}`
    );
  }
  const hasPreOrdersTable = !preRes.error;
  if (preRes.error && !isMissingSchemaError(preRes.error)) {
    throw new Error(
      `[supabase] replace_store scan failed: ${preRes.error.message}`
    );
  }

  const incomingEntryIds = new Set(rows.ledgerEntries.map((r) => r.id));
  const incomingDayDates = new Set(rows.dayReconciliations.map((r) => r.date));
  const incomingProductIds = new Set(rows.products.map((r) => r.id));
  const incomingOrderIds = new Set(rows.udhariOrders.map((r) => r.id));
  const incomingPaymentIds = new Set(rows.udhariPayments.map((r) => r.id));
  const incomingSettlementMonths = new Set(
    (rows.pouchSettlements ?? []).map((r) => r.yearMonth)
  );
  const incomingPreOrderIds = new Set(
    (rows.preOrders ?? []).map((r) => r.id)
  );

  const softDeleteIds = async (
    table: string,
    pkCol: string,
    idsToDelete: string[]
  ) => {
    if (idsToDelete.length === 0) return;
    const { error } = await supabase
      .from(table)
      .update({
        deleted_at: serverNowIso,
        updated_at: serverNowIso,
        client_updated_at: clientTs,
        updated_by_device: deviceId,
      })
      .in(pkCol, idsToDelete);
    if (error) {
      throw new Error(
        `[supabase] replace_store tombstone ${table} failed: ${error.message}`
      );
    }
  };

  await Promise.all([
    softDeleteIds(
      "ledger_entries",
      "id",
      (eRes.data ?? [])
        .map((r) => (r as { id: string }).id)
        .filter((id) => !incomingEntryIds.has(id))
    ),
    softDeleteIds(
      "day_reconciliations",
      "date",
      (dRes.data ?? [])
        .map((r) => (r as { date: string }).date)
        .filter((date) => !incomingDayDates.has(date))
    ),
    softDeleteIds(
      "products",
      "id",
      (pRes.data ?? [])
        .map((r) => (r as { id: string }).id)
        .filter((id) => !incomingProductIds.has(id))
    ),
    softDeleteIds(
      "udhari_orders",
      "id",
      (oRes.data ?? [])
        .map((r) => (r as { id: string }).id)
        .filter((id) => !incomingOrderIds.has(id))
    ),
    softDeleteIds(
      "udhari_payments",
      "id",
      (payRes.data ?? [])
        .map((r) => (r as { id: string }).id)
        .filter((id) => !incomingPaymentIds.has(id))
    ),
    ...(hasPouchSettlementsTable
      ? [
          softDeleteIds(
            "pouch_settlements",
            "year_month",
            (psRes.data ?? [])
              .map((r) => (r as { year_month: string }).year_month)
              .filter((ym) => !incomingSettlementMonths.has(ym))
          ),
        ]
      : []),
    ...(hasPreOrdersTable
      ? [
          softDeleteIds(
            "pre_orders",
            "id",
            (preRes.data ?? [])
              .map((r) => (r as { id: string }).id)
              .filter((id) => !incomingPreOrderIds.has(id))
          ),
        ]
      : []),
  ]);

  if (rows.products.length > 0) {
    let productRows: Record<string, unknown>[] = rows.products.map((p) => ({
      id: p.id,
      name: p.name,
      marathi_name: p.marathiName ?? null,
      default_unit: p.defaultUnit,
      allowed_units: p.allowedUnits,
      pieces_per_packet: p.piecesPerPacket ?? null,
      default_packet_rate: p.defaultPacketRate ?? null,
      default_piece_rate: p.defaultPieceRate ?? null,
      default_kg_rate: p.defaultKgRate ?? null,
      direct_packet_rate: p.directPacketRate ?? null,
      direct_piece_rate: p.directPieceRate ?? null,
      direct_kg_rate: p.directKgRate ?? null,
      sort_order: p.sortOrder,
      updated_at: serverNowIso,
      client_updated_at: clientTs,
      deleted_at: null,
      updated_by_device: deviceId,
    }));
    let { error } = await supabase
      .from("products")
      .upsert(productRows, { onConflict: "id" });
    if (
      error &&
      isMissingNamedColumnError(error, [
        "direct_packet_rate",
        "direct_piece_rate",
        "direct_kg_rate",
      ])
    ) {
      productRows = productRows.map((row) =>
        stripEntryColumns(row, [
          "direct_packet_rate",
          "direct_piece_rate",
          "direct_kg_rate",
        ])
      );
      const retry = await supabase
        .from("products")
        .upsert(productRows, { onConflict: "id" });
      error = retry.error;
    }
    if (error && isMissingColumnError(error, "default_kg_rate")) {
      productRows = productRows.map((row) =>
        stripEntryColumns(row, ["default_kg_rate"])
      );
      const retry = await supabase
        .from("products")
        .upsert(productRows, { onConflict: "id" });
      error = retry.error;
    }
    if (error) throw new Error(`[supabase] products upsert failed: ${error.message}`);
  }

  if (rows.dayReconciliations.length > 0) {
    const fullDayRows = rows.dayReconciliations.map((d) => ({
      date: d.date,
      opening_cash_override: d.openingCashOverride,
      cash_added: d.cashAdded,
      cash_added_source: d.cashAddedSource ?? null,
      cash_deposited: d.cashDeposited,
      cash_deposited_target: d.cashDepositedTarget ?? null,
      pouch_saved:
        typeof d.pouchSaved === "number" &&
        Number.isFinite(d.pouchSaved) &&
        d.pouchSaved >= 0
          ? Math.round(d.pouchSaved * 100) / 100
          : null,
      pouch_handed_over: normalizePouchHandedOver(d.pouchHandedOver),
      actual_cash_count: d.actualCashCount,
      note: d.note ?? null,
      updated_at: serverNowIso,
      client_updated_at: clientTs,
      deleted_at: null,
      updated_by_device: deviceId,
    }));
    const { error } = await supabase
      .from("day_reconciliations")
      .upsert(fullDayRows, { onConflict: "date" });
    if (error) {
      if (
        isMissingSchemaError(error) &&
        rows.dayReconciliations.every(
          (d) =>
            (d.pouchSaved === null || d.pouchSaved === undefined) &&
            Object.keys(normalizePouchHandedOver(d.pouchHandedOver)).length === 0
        )
      ) {
        const legacyRows = fullDayRows.map((row) => {
          const rest = { ...row };
          delete (rest as { pouch_saved?: number | null }).pouch_saved;
          delete (rest as { pouch_handed_over?: Record<string, boolean> })
            .pouch_handed_over;
          return rest;
        });
        const { error: legacyErr } = await supabase
          .from("day_reconciliations")
          .upsert(legacyRows, { onConflict: "date" });
        if (legacyErr) {
          throw new Error(
            `[supabase] day_reconciliations upsert failed: ${legacyErr.message}`
          );
        }
      } else {
        throw new Error(
          `[supabase] day_reconciliations upsert failed: ${error.message}`
        );
      }
    }
  }

  if (rows.ledgerEntries.length > 0) {
    const entryRows: Array<Record<string, unknown>> = rows.ledgerEntries.map((e) => ({
      id: e.id,
      date: e.date,
      type: e.type,
      party: e.party,
      note: e.note ?? null,
      amount: e.amount,
      mode: e.mode,
      udhari_payment_id: e.udhariPaymentId ?? null,
      handled_by: e.handledBy?.trim() || null,
      ...sanitizeEntrySettlementDbFields({
        type: e.type,
        mode: e.mode === "upi" ? "upi" : "cash",
        handledBy: e.handledBy,
        changeGiven: e.changeGiven,
        changeGivenMode: e.changeGivenMode,
        changeReimburseMode: e.changeReimburseMode,
        personalUpi: e.personalUpi,
        accrualMonth: e.accrualMonth,
        entryDate: e.date,
      }),
      items:
        sanitizeSaleLineItemsForEntry(e.items, e.type, e.udhariPaymentId) ??
        null,
      created_at: e.createdAt,
      updated_at: serverNowIso,
      client_updated_at: clientTs,
      deleted_at: null,
      updated_by_device: deviceId,
    }));
    let payloadRows = entryRows;
    let { error } = await supabase
      .from("ledger_entries")
      .upsert(payloadRows, { onConflict: "id" });
    if (error && isMissingNamedColumnError(error, ["items"])) {
      payloadRows = payloadRows.map((row) => stripEntryColumns(row, ["items"]));
      const retry = await supabase
        .from("ledger_entries")
        .upsert(payloadRows, { onConflict: "id" });
      error = retry.error;
    }
    if (
      error &&
      payloadRows.some(
        (row) =>
          "change_given" in row ||
          "change_given_mode" in row ||
          "change_reimburse_mode" in row ||
          "personal_upi" in row
      ) &&
      isMissingNamedColumnError(error, [
        "change_given",
        "change_given_mode",
        "change_reimburse_mode",
        "personal_upi",
      ])
    ) {
      payloadRows = payloadRows.map((row) =>
        stripEntryColumns(row, [
          "change_given",
          "change_given_mode",
          "change_reimburse_mode",
          "personal_upi",
        ])
      );
      const retry = await supabase
        .from("ledger_entries")
        .upsert(payloadRows, { onConflict: "id" });
      error = retry.error;
    }
    if (
      error &&
      payloadRows.some((row) => "accrual_month" in row) &&
      isMissingNamedColumnError(error, ["accrual_month"])
    ) {
      payloadRows = payloadRows.map((row) =>
        stripEntryColumns(row, ["accrual_month"])
      );
      const retry = await supabase
        .from("ledger_entries")
        .upsert(payloadRows, { onConflict: "id" });
      error = retry.error;
    }
    if (
      error &&
      payloadRows.some((row) => "handled_by" in row) &&
      isMissingSchemaError(error)
    ) {
      payloadRows = payloadRows.map((row) =>
        stripEntryColumns(row, ["handled_by"])
      );
      const retry = await supabase
        .from("ledger_entries")
        .upsert(payloadRows, { onConflict: "id" });
      error = retry.error;
    }
    if (error) {
      throw new Error(
        `[supabase] ledger_entries upsert failed: ${error.message}`
      );
    }
  }

  if (rows.udhariOrders.length > 0) {
    const orderRows = rows.udhariOrders.map((o) => ({
      id: o.id,
      date: o.date,
      customer: o.customer,
      product_id: o.productId ?? null,
      product_name: o.productName,
      quantity: o.quantity,
      unit: o.unit,
      pieces_per_packet:
        o.unit === "pkt" ? o.piecesPerPacket ?? null : null,
      unit_rate: o.unitRate,
      delivery_charge: normalizeDeliveryCharge(o.deliveryCharge) ?? 0,
      amount: o.amount,
      note: o.note ?? null,
      created_at: o.createdAt,
      updated_at: serverNowIso,
      client_updated_at: clientTs,
      deleted_at: null,
      updated_by_device: deviceId,
    }));
    let { error } = await supabase
      .from("udhari_orders")
      .upsert(orderRows, { onConflict: "id" });
    if (error && isMissingColumnError(error, "delivery_charge")) {
      const legacyRows = orderRows.map((row) => {
        const rest = { ...row };
        delete (rest as { delivery_charge?: number }).delivery_charge;
        return rest;
      });
      const retry = await supabase
        .from("udhari_orders")
        .upsert(legacyRows, { onConflict: "id" });
      error = retry.error;
    }
    if (error) {
      throw new Error(
        `[supabase] udhari_orders upsert failed: ${error.message}`
      );
    }
  }

  if (rows.udhariPayments.length > 0) {
    const paymentRows = rows.udhariPayments.map((p) => ({
      id: p.id,
      date: p.date,
      customer: p.customer,
      amount: p.amount,
      mode: p.mode,
      note: p.note ?? null,
      order_id: p.orderId?.trim() || null,
      ledger_entry_id: p.ledgerEntryId,
      created_at: p.createdAt,
      updated_at: serverNowIso,
      client_updated_at: clientTs,
      deleted_at: null,
      updated_by_device: deviceId,
    }));
    let { error } = await supabase
      .from("udhari_payments")
      .upsert(paymentRows, { onConflict: "id" });
    if (error && isMissingOrderIdColumnError(error)) {
      const legacyPaymentRows = paymentRows.map((row) => {
        const rest = { ...row };
        delete (rest as { order_id?: string | null }).order_id;
        return rest;
      });
      const retry = await supabase
        .from("udhari_payments")
        .upsert(legacyPaymentRows, { onConflict: "id" });
      error = retry.error;
    }
    if (error) {
      throw new Error(
        `[supabase] udhari_payments upsert failed: ${error.message}`
      );
    }
  }

  if ((rows.pouchSettlements ?? []).length > 0) {
    if (!hasPouchSettlementsTable) {
      throw new Error(
        "Supabase schema needs update: run supabase/schema.sql to enable Pouch cloud sync."
      );
    }
    const { error } = await supabase.from("pouch_settlements").upsert(
      (rows.pouchSettlements ?? []).map((s) => ({
        year_month: s.yearMonth,
        settled_date: s.settledDate,
        rent_amount: s.rentAmount,
        labour_amount: s.labourAmount,
        other_amount: s.otherAmount,
        leftover_action: s.leftoverAction ?? null,
        shortfall_source: s.shortfallSource ?? null,
        note: s.note ?? null,
        created_at: s.createdAt,
        updated_at: serverNowIso,
        client_updated_at: clientTs,
        deleted_at: null,
        updated_by_device: deviceId,
      })),
      { onConflict: "year_month" }
    );
    if (error) {
      throw new Error(
        `[supabase] pouch_settlements upsert failed: ${error.message}`
      );
    }
  }

  if ((rows.preOrders ?? []).length > 0) {
    if (!hasPreOrdersTable) {
      throw new Error(PRE_ORDERS_SCHEMA_HINT);
    }
    const { error } = await supabase.from("pre_orders").upsert(
      (rows.preOrders ?? []).map((o) => ({
        id: o.id,
        campaign: o.campaign ?? null,
        delivery_date: o.deliveryDate,
        delivery_slot: o.deliverySlot ?? null,
        customer: o.customer,
        phone: o.phone ?? null,
        channel: o.channel ?? null,
        items: o.items,
        delivery_charge: o.deliveryCharge ?? 0,
        total_amount: o.totalAmount,
        advance_amount: o.advanceAmount,
        advance_mode: o.advanceMode ?? null,
        advance_date: o.advanceDate ?? null,
        advance_ledger_entry_id: o.advanceLedgerEntryId ?? null,
        status: o.status,
        delivered_date: o.deliveredDate ?? null,
        balance_amount: o.balanceAmount ?? null,
        balance_settlement_mode: o.balanceSettlementMode ?? null,
        balance_ledger_entry_id: o.balanceLedgerEntryId ?? null,
        balance_udhari_order_ids: o.balanceUdhariOrderIds ?? [],
        note: o.note ?? null,
        handled_by: o.handledBy?.trim() || null,
        created_at: o.createdAt,
        updated_at: serverNowIso,
        client_updated_at: clientTs,
        deleted_at: null,
        updated_by_device: deviceId,
      })),
      { onConflict: "id" }
    );
    if (error) {
      throw new Error(`[supabase] pre_orders upsert failed: ${error.message}`);
    }
  }

  if (rows.settings) {
    const baseSettings = {
      id: "default",
      cash_box_mode: rows.settings.cashBoxMode,
      known_income_parties: rows.settings.knownIncomeParties,
      known_expense_labels: rows.settings.knownExpenseLabels,
      known_udhari_customers: rows.settings.knownUdhariCustomers,
      updated_at: serverNowIso,
      client_updated_at: clientTs,
      updated_by_device: deviceId,
    };
    // `replace_store` from a client that predates the column (or whose store
    // simply has no overrides) must not wipe existing channel choices.
    let preservedPartyChannels: ReturnType<typeof normalizePartyChannels> | null =
      null;
    if (rows.settings.partyChannels === undefined) {
      const { data: existingSettings, error: settingsReadErr } = await supabase
        .from("ledger_settings")
        .select("party_channels")
        .eq("id", "default")
        .maybeSingle();
      if (!settingsReadErr && existingSettings) {
        preservedPartyChannels = normalizePartyChannels(
          (existingSettings as { party_channels?: unknown }).party_channels
        );
      }
    }
    const incomingPartyChannels =
      rows.settings.partyChannels !== undefined
        ? normalizePartyChannels(rows.settings.partyChannels)
        : preservedPartyChannels;
    // Same preservation rule for per-shop rates: a `replace_store` from a
    // client that omits the map must not wipe the stored rate cards.
    let preservedPartyRates: ReturnType<typeof normalizePartyRates> | null =
      null;
    if (rows.settings.partyRates === undefined) {
      const { data: existingSettings, error: settingsReadErr } = await supabase
        .from("ledger_settings")
        .select("party_rates")
        .eq("id", "default")
        .maybeSingle();
      if (!settingsReadErr && existingSettings) {
        const raw = (existingSettings as { party_rates?: unknown }).party_rates;
        if (raw !== undefined && raw !== null) {
          preservedPartyRates = normalizePartyRates(raw);
        }
      }
    }
    const incomingPartyRates =
      rows.settings.partyRates !== undefined
        ? normalizePartyRates(rows.settings.partyRates)
        : preservedPartyRates;
    // Same preservation rule for cutoffs: a `replace_store` from a client that
    // omits the map must not wipe the stored cutoffs.
    let preservedUdhariBillCutoffs: ReturnType<
      typeof normalizeUdhariBillCutoffs
    > | null = null;
    if (rows.settings.udhariBillCutoffs === undefined) {
      const { data: existingSettings, error: settingsReadErr } = await supabase
        .from("ledger_settings")
        .select("udhari_bill_cutoffs")
        .eq("id", "default")
        .maybeSingle();
      if (!settingsReadErr && existingSettings) {
        const raw = (existingSettings as { udhari_bill_cutoffs?: unknown })
          .udhari_bill_cutoffs;
        if (raw !== undefined && raw !== null) {
          preservedUdhariBillCutoffs = normalizeUdhariBillCutoffs(raw);
        }
      }
    }
    const incomingUdhariBillCutoffs =
      rows.settings.udhariBillCutoffs !== undefined
        ? normalizeUdhariBillCutoffs(rows.settings.udhariBillCutoffs)
        : preservedUdhariBillCutoffs;
    // Same preservation rule for billing cycles: a `replace_store` from a
    // client that omits the map must not wipe stored cycles.
    let preservedUdhariBillingCycles: ReturnType<
      typeof normalizeUdhariBillingCycles
    > | null = null;
    if (rows.settings.udhariBillingCycles === undefined) {
      const { data: existingSettings, error: settingsReadErr } = await supabase
        .from("ledger_settings")
        .select("udhari_billing_cycles")
        .eq("id", "default")
        .maybeSingle();
      if (!settingsReadErr && existingSettings) {
        const raw = (
          existingSettings as { udhari_billing_cycles?: unknown }
        ).udhari_billing_cycles;
        if (raw !== undefined && raw !== null) {
          preservedUdhariBillingCycles = normalizeUdhariBillingCycles(raw);
        }
      }
    }
    const incomingUdhariBillingCycles =
      rows.settings.udhariBillingCycles !== undefined
        ? normalizeUdhariBillingCycles(rows.settings.udhariBillingCycles)
        : preservedUdhariBillingCycles;
    // `normalizeStore` seeds default profiles when the client omitted them;
    // only write profiles back when the incoming store actually carried a list
    // (older clients/backups omit it and must preserve the stored column).
    const incomingProfiles =
      hasIncomingProfiles && rows.settings.profiles !== undefined
        ? normalizeProfiles(rows.settings.profiles)
        : undefined;
    const { error } = await supabase.from("ledger_settings").upsert(
      {
        ...baseSettings,
        pouch_daily_target: rows.settings.pouchDailyTarget ?? 0,
        pouch_start_date: rows.settings.pouchStartDate ?? "2026-12-01",
        ...(incomingPartyChannels !== null
          ? { party_channels: incomingPartyChannels }
          : {}),
        ...(incomingPartyRates !== null
          ? { party_rates: incomingPartyRates }
          : {}),
        ...(incomingUdhariBillCutoffs !== null
          ? { udhari_bill_cutoffs: incomingUdhariBillCutoffs }
          : {}),
        ...(incomingUdhariBillingCycles !== null
          ? { udhari_billing_cycles: incomingUdhariBillingCycles }
          : {}),
        ...(incomingProfiles !== undefined ? { profiles: incomingProfiles } : {}),
      },
      { onConflict: "id" }
    );
    if (error) {
      if (isMissingSchemaError(error)) {
        const { error: legacyErr } = await supabase
          .from("ledger_settings")
          .upsert(baseSettings, { onConflict: "id" });
        if (legacyErr) {
          throw new Error(
            `[supabase] ledger_settings upsert failed: ${legacyErr.message}`
          );
        }
      } else {
        throw new Error(
          `[supabase] ledger_settings upsert failed: ${error.message}`
        );
      }
    }
  }
}

export async function pullSyncChanges(
  since?: string | null
): Promise<SyncPullResponse> {
  const backend = getSyncBackend();
  const cleanSince =
    since && Number.isFinite(Date.parse(since)) ? since : null;

  if (backend === "supabase") {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
      throw new Error("Supabase client unavailable");
    }

    if (!cleanSince) {
      const [eRes, dRes, pRes, oRes, payRes, psRes, preRes, sRes] =
        await Promise.all([
          supabase
            .from("ledger_entries")
            .select("*")
            .is("deleted_at", null)
            .order("created_at", { ascending: true }),
          supabase
            .from("day_reconciliations")
            .select("*")
            .is("deleted_at", null),
          supabase
            .from("products")
            .select("*")
            .is("deleted_at", null)
            .order("sort_order", { ascending: true }),
          supabase
            .from("udhari_orders")
            .select("*")
            .is("deleted_at", null)
            .order("created_at", { ascending: true }),
          supabase
            .from("udhari_payments")
            .select("*")
            .is("deleted_at", null)
            .order("created_at", { ascending: true }),
          supabase
            .from("pouch_settlements")
            .select("*")
            .is("deleted_at", null)
            .order("year_month", { ascending: true }),
          supabase
            .from("pre_orders")
            .select("*")
            .is("deleted_at", null)
            .order("created_at", { ascending: true }),
          supabase
            .from("ledger_settings")
            .select("*")
            .eq("id", "default")
            .maybeSingle(),
        ]);

      for (const res of [eRes, dRes, pRes, oRes, payRes, sRes]) {
        if (res.error) {
          throw new Error(`[supabase] pull(full) failed: ${res.error.message}`);
        }
      }
      if (psRes.error && !isMissingSchemaError(psRes.error)) {
        throw new Error(`[supabase] pull(full) failed: ${psRes.error.message}`);
      }
      if (preRes.error && !isMissingPreOrdersTableError(preRes.error)) {
        throw new Error(`[supabase] pull(full) failed: ${preRes.error.message}`);
      }

      const ledgerEntries = ((eRes.data ?? []) as DbLedgerEntry[]).map(
        dbToEntryRow
      );
      const dayReconciliations = (
        (dRes.data ?? []) as DbDayReconciliation[]
      ).map(dbToDayRow);
      const products = ((pRes.data ?? []) as DbProduct[]).map(dbToProductRow);
      const udhariOrders = ((oRes.data ?? []) as DbUdhariOrder[]).map(
        dbToOrderRow
      );
      const udhariPayments = ((payRes.data ?? []) as DbUdhariPayment[]).map(
        dbToPaymentRow
      );
      const pouchSettlements = psRes.error
        ? []
        : ((psRes.data ?? []) as DbPouchSettlement[]).map(dbToPouchSettlementRow);
      const preOrders = preRes.error
        ? []
        : ((preRes.data ?? []) as DbPreOrder[]).map(dbToPreOrderRow);
      const settings = sRes.data
        ? mapSettingsRow(sRes.data as DbLedgerSettings)
        : null;

      const isEmpty =
        !settings &&
        ledgerEntries.length === 0 &&
        dayReconciliations.length === 0 &&
        products.length === 0 &&
        udhariOrders.length === 0 &&
        udhariPayments.length === 0 &&
        preOrders.length === 0 &&
        pouchSettlements.length === 0;

      const nowIso = new Date().toISOString();
      const cursor = maxIsoCursor(
        [
          settings?.updatedAt,
          ...ledgerEntries.map((r) => r.updatedAt),
          ...dayReconciliations.map((r) => r.updatedAt),
          ...products.map((r) => r.updatedAt),
          ...udhariOrders.map((r) => r.updatedAt),
          ...udhariPayments.map((r) => r.updatedAt),
          ...preOrders.map((r) => r.updatedAt),
          ...pouchSettlements.map((r) => r.updatedAt),
        ],
        nowIso
      );

      return {
        backend: "supabase",
        mode: "full",
        cursor,
        isEmpty,
        changes: {
          ledgerEntries,
          dayReconciliations,
          products,
          udhariOrders,
          udhariPayments,
          preOrders,
          pouchSettlements,
          settings,
        },
      };
    }

    // Incremental delta pull with 1-second overlap to avoid missing concurrent writes
    const overlapSince = new Date(
      Math.max(0, Date.parse(cleanSince) - 1000)
    ).toISOString();

    const [eRes, dRes, pRes, oRes, payRes, psRes, preRes, sRes] =
      await Promise.all([
        supabase
          .from("ledger_entries")
          .select("*")
          .gte("updated_at", overlapSince)
          .order("updated_at", { ascending: true }),
        supabase
          .from("day_reconciliations")
          .select("*")
          .gte("updated_at", overlapSince),
        supabase
          .from("products")
          .select("*")
          .gte("updated_at", overlapSince)
          .order("sort_order", { ascending: true }),
        supabase
          .from("udhari_orders")
          .select("*")
          .gte("updated_at", overlapSince)
          .order("updated_at", { ascending: true }),
        supabase
          .from("udhari_payments")
          .select("*")
          .gte("updated_at", overlapSince)
          .order("updated_at", { ascending: true }),
        supabase
          .from("pouch_settlements")
          .select("*")
          .gte("updated_at", overlapSince)
          .order("year_month", { ascending: true }),
        supabase
          .from("pre_orders")
          .select("*")
          .gte("updated_at", overlapSince)
          .order("updated_at", { ascending: true }),
        supabase
          .from("ledger_settings")
          .select("*")
          .eq("id", "default")
          .gte("updated_at", overlapSince)
          .maybeSingle(),
      ]);

    for (const res of [eRes, dRes, pRes, oRes, payRes, sRes]) {
      if (res.error) {
        throw new Error(`[supabase] pull(delta) failed: ${res.error.message}`);
      }
    }
    if (psRes.error && !isMissingSchemaError(psRes.error)) {
      throw new Error(`[supabase] pull(delta) failed: ${psRes.error.message}`);
    }
    if (preRes.error && !isMissingPreOrdersTableError(preRes.error)) {
      throw new Error(`[supabase] pull(delta) failed: ${preRes.error.message}`);
    }

    const ledgerEntries = ((eRes.data ?? []) as DbLedgerEntry[]).map(
      dbToEntryRow
    );
    const dayReconciliations = ((dRes.data ?? []) as DbDayReconciliation[]).map(
      dbToDayRow
    );
    const products = ((pRes.data ?? []) as DbProduct[]).map(dbToProductRow);
    const udhariOrders = ((oRes.data ?? []) as DbUdhariOrder[]).map(
      dbToOrderRow
    );
    const udhariPayments = ((payRes.data ?? []) as DbUdhariPayment[]).map(
      dbToPaymentRow
    );
    const pouchSettlements = psRes.error
      ? []
      : ((psRes.data ?? []) as DbPouchSettlement[]).map(dbToPouchSettlementRow);
    const preOrders = preRes.error
      ? []
      : ((preRes.data ?? []) as DbPreOrder[]).map(dbToPreOrderRow);
    const settings = sRes.data
      ? mapSettingsRow(sRes.data as DbLedgerSettings)
      : null;

    const cursor = maxIsoCursor(
      [
        settings?.updatedAt,
        ...ledgerEntries.map((r) => r.updatedAt),
        ...dayReconciliations.map((r) => r.updatedAt),
        ...products.map((r) => r.updatedAt),
        ...udhariOrders.map((r) => r.updatedAt),
        ...udhariPayments.map((r) => r.updatedAt),
        ...preOrders.map((r) => r.updatedAt),
        ...pouchSettlements.map((r) => r.updatedAt),
      ],
      cleanSince
    );

    return {
      backend: "supabase",
      mode: "delta",
      cursor,
      changes: {
        ledgerEntries,
        dayReconciliations,
        products,
        udhariOrders,
        udhariPayments,
        preOrders,
        pouchSettlements,
        settings,
      },
    };
  }

  // Local file fallback
  const localStore = await readLocalFileStore();
  const nowIso = new Date().toISOString();
  if (!localStore) {
    return {
      backend: "local",
      mode: "full",
      cursor: nowIso,
      isEmpty: true,
      changes: {
        ledgerEntries: [],
        dayReconciliations: [],
        products: [],
        udhariOrders: [],
        udhariPayments: [],
        preOrders: [],
        pouchSettlements: [],
        settings: null,
      },
    };
  }

  const cursorIso =
    typeof localStore.updatedAt === "number" && localStore.updatedAt > 0
      ? new Date(localStore.updatedAt).toISOString()
      : nowIso;

  return {
    backend: "local",
    mode: "full",
    cursor: cursorIso,
    isEmpty: false,
    changes: storeToSyncRows(localStore, cursorIso),
  };
}

export async function pushSyncOperations(
  operations: unknown[],
  deviceId: string
): Promise<SyncPushResponse> {
  const validOps: SyncOperation[] = [];
  for (const op of operations) {
    if (!validateOperation(op)) {
      throw new InvalidSyncOperationError("Invalid sync operation payload");
    }
    validOps.push(op);
  }

  const cleanDeviceId =
    typeof deviceId === "string" && deviceId.trim()
      ? deviceId.trim().slice(0, 64)
      : "web";

  const backend = getSyncBackend();
  const serverNowIso = new Date().toISOString();

  if (backend === "supabase") {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
      throw new Error("Supabase client unavailable");
    }

    for (const op of validOps) {
      await applySupabaseOperation(supabase, op, cleanDeviceId, serverNowIso);
    }

    return {
      ok: true,
      backend: "supabase",
      appliedCount: validOps.length,
      cursor: serverNowIso,
    };
  }

  // Local file fallback
  return withLocalWriteLock(async () => {
    let store = (await readLocalFileStore()) ?? createEmptyStore();
    for (const op of validOps) {
      store = applySyncOperationToStore(store, op);
    }
    const stamped: LedgerStore = {
      ...store,
      updatedAt: Math.max(Date.now(), getStoreFreshness(store)),
    };
    await writeLocalFileStore(stamped);
    return {
      ok: true,
      backend: "local",
      appliedCount: validOps.length,
      cursor: new Date(stamped.updatedAt ?? Date.now()).toISOString(),
    };
  });
}

export async function readFullStoreFromBackend(): Promise<LedgerStore | null> {
  const backend = getSyncBackend();
  if (backend === "local") {
    return readLocalFileStore();
  }
  const pull = await pullSyncChanges(null);
  if (pull.isEmpty) return null;
  return mergeSyncPullIntoStore(null, pull, []);
}

export async function replaceFullStoreInBackend(
  store: LedgerStore,
  deviceId = "web"
): Promise<
  | { ok: true; updatedAt: number }
  | { ok: false; conflict: true; existing: LedgerStore }
> {
  const backend = getSyncBackend();
  if (backend === "local") {
    return withLocalWriteLock(async () => {
      const existing = await readLocalFileStore();
      if (
        existing &&
        typeof existing.updatedAt === "number" &&
        typeof store.updatedAt === "number" &&
        store.updatedAt < existing.updatedAt
      ) {
        return { ok: false, conflict: true, existing };
      }

      const nextStore: LedgerStore = {
        ...store,
        updatedAt:
          typeof store.updatedAt === "number" && Number.isFinite(store.updatedAt)
            ? store.updatedAt
            : Math.max(Date.now(), getStoreFreshness(store)),
      };
      await writeLocalFileStore(nextStore);
      return { ok: true, updatedAt: nextStore.updatedAt! };
    });
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    throw new Error("Supabase client unavailable");
  }
  const clientTs =
    typeof store.updatedAt === "number" && Number.isFinite(store.updatedAt)
      ? store.updatedAt
      : Math.max(Date.now(), getStoreFreshness(store));
  const serverNowIso = new Date().toISOString();
  await replaceStoreInSupabase(
    supabase,
    store,
    clientTs,
    deviceId,
    serverNowIso
  );
  return { ok: true, updatedAt: clientTs };
}
