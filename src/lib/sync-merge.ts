import {
  createBlankDayRecord,
} from "@/lib/accounting";
import {
  createEmptyStore,
  DEFAULT_EXPENSE_LABELS,
  DEFAULT_INCOME_PARTIES,
  DEFAULT_POUCH_DAILY_TARGET,
  DEFAULT_POUCH_START_DATE,
  DEFAULT_PRODUCTS,
  getStoreFreshness,
  normalizeAccrualMonth,
  normalizeStore,
} from "@/lib/storage";
import { normalizePartyChannels } from "@/lib/party-channels";
import {
  normalizePartyRates,
  normalizeSaleLineItems,
  sanitizeSaleLineItemsForEntry,
} from "@/lib/party-rates";
import { normalizeProfiles, normalizePouchHandedOver, sanitizeEntrySettlementFields } from "@/lib/cash-profiles";
import {
  normalizeDeliveryCharge,
  normalizeUdhariBillCutoffs,
  normalizeUdhariBillingCycles,
} from "@/lib/udhari";
import { normalizePreOrder } from "@/lib/preorders";
import {
  type DayRecord,
  type LedgerEntry,
  type LedgerStore,
  type PouchSettlement,
  type PreOrder,
  type ProductItem,
  type UdhariOrder,
  type UdhariPayment,
} from "@/types/ledger";
import {
  type SyncDayReconciliationRow,
  type SyncLedgerEntryRow,
  type SyncOperation,
  type SyncPouchSettlementRow,
  type SyncPreOrderRow,
  type SyncProductRow,
  type SyncPullChanges,
  type SyncPullResponse,
  type SyncSettingsRow,
  type SyncUdhariOrderRow,
  type SyncUdhariPaymentRow,
} from "@/types/sync";

function isManualPouchValue(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function dayHasMeaningfulReconciliation(day: DayRecord): boolean {
  return (
    day.openingCashOverride !== null ||
    day.cashAdded !== 0 ||
    day.cashAddedSource !== undefined ||
    day.cashDeposited !== 0 ||
    day.cashDepositedTarget !== undefined ||
    isManualPouchValue(day.pouchSaved) ||
    day.actualCashCount !== null ||
    Object.keys(normalizePouchHandedOver(day.pouchHandedOver)).length > 0 ||
    (typeof day.note === "string" && day.note.trim().length > 0)
  );
}

function dedupeStringsCaseInsensitive(items: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of items) {
    const trimmed = typeof raw === "string" ? raw.trim() : "";
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}

function stripEntryMeta(row: SyncLedgerEntryRow): LedgerEntry {
  const items = sanitizeSaleLineItemsForEntry(
    row.items,
    row.type,
    row.udhariPaymentId
  );
  const settlementFields = sanitizeEntrySettlementFields({
    type: row.type,
    mode: row.mode,
    handledBy: row.handledBy,
    changeGiven: row.changeGiven,
    changeGivenMode: row.changeGivenMode,
    changeReimburseMode: row.changeReimburseMode,
    personalUpi: row.personalUpi,
  });
  const accrualMonth = normalizeAccrualMonth(
    row.accrualMonth,
    row.type,
    row.date
  );
  return {
    id: row.id,
    type: row.type,
    party: row.party,
    ...(row.note ? { note: row.note } : {}),
    amount: row.amount,
    mode: row.mode,
    ...(row.udhariPaymentId ? { udhariPaymentId: row.udhariPaymentId } : {}),
    ...(items ? { items } : {}),
    ...(row.handledBy ? { handledBy: row.handledBy } : {}),
    ...settlementFields,
    ...(accrualMonth ? { accrualMonth } : {}),
    createdAt: row.createdAt,
  };
}

function findExistingEntry(
  days: Record<string, DayRecord>,
  id: string
): LedgerEntry | undefined {
  for (const day of Object.values(days)) {
    const found = day.entries.find((entry) => entry.id === id);
    if (found) return found;
  }
  return undefined;
}

/**
 * Resolve line items for an entry being written to the store:
 * - expense / Udhari-linked entries never carry items
 * - `items === undefined` (older Android client) preserves existing items
 * - an explicit array (including `[]`) replaces/clears items
 */
function resolveEntryItemsForStore(
  incoming: LedgerEntry,
  existing?: LedgerEntry,
  entryDate?: string
): LedgerEntry {
  const cleaned: LedgerEntry = { ...incoming };
  delete cleaned.changeGiven;
  delete cleaned.changeGivenMode;
  delete cleaned.changeReimburseMode;
  delete cleaned.personalUpi;
  delete cleaned.accrualMonth;
  Object.assign(
    cleaned,
    sanitizeEntrySettlementFields({
      type: incoming.type,
      mode: incoming.mode,
      handledBy: incoming.handledBy,
      changeGiven: incoming.changeGiven,
      changeGivenMode: incoming.changeGivenMode,
      changeReimburseMode: incoming.changeReimburseMode,
      personalUpi: incoming.personalUpi,
    })
  );
  const accrualMonth = normalizeAccrualMonth(
    incoming.accrualMonth,
    incoming.type,
    entryDate
  );
  if (accrualMonth) cleaned.accrualMonth = accrualMonth;

  if (incoming.type !== "income" || incoming.udhariPaymentId) {
    if (incoming.items === undefined) return cleaned;
    delete cleaned.items;
    return cleaned;
  }

  delete cleaned.items;

  if (incoming.items === undefined) {
    const preserved = sanitizeSaleLineItemsForEntry(
      existing?.items,
      incoming.type,
      incoming.udhariPaymentId
    );
    if (preserved) cleaned.items = preserved;
    return cleaned;
  }

  const normalized = normalizeSaleLineItems(incoming.items) ?? [];
  if (normalized.length > 0) {
    cleaned.items = normalized;
  }
  return cleaned;
}

function sanitizeOptionalNonNegativeRate(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : undefined;
}

function normalizeProductForStore(product: ProductItem): ProductItem {
  const defaultPacketRate = sanitizeOptionalNonNegativeRate(
    product.defaultPacketRate
  );
  const defaultPieceRate = sanitizeOptionalNonNegativeRate(
    product.defaultPieceRate
  );
  const defaultKgRate = sanitizeOptionalNonNegativeRate(product.defaultKgRate);
  const directPacketRate = sanitizeOptionalNonNegativeRate(
    product.directPacketRate
  );
  const directPieceRate = sanitizeOptionalNonNegativeRate(
    product.directPieceRate
  );
  const directKgRate = sanitizeOptionalNonNegativeRate(product.directKgRate);
  const piecesPerPacket =
    typeof product.piecesPerPacket === "number" &&
    Number.isFinite(product.piecesPerPacket) &&
    product.piecesPerPacket > 0
      ? Math.round(product.piecesPerPacket)
      : undefined;
  return {
    id: product.id,
    name: product.name,
    ...(product.marathiName ? { marathiName: product.marathiName } : {}),
    defaultUnit: product.defaultUnit,
    allowedUnits: [...product.allowedUnits],
    ...(piecesPerPacket !== undefined ? { piecesPerPacket } : {}),
    ...(defaultPacketRate !== undefined ? { defaultPacketRate } : {}),
    ...(defaultPieceRate !== undefined ? { defaultPieceRate } : {}),
    ...(defaultKgRate !== undefined ? { defaultKgRate } : {}),
    ...(directPacketRate !== undefined ? { directPacketRate } : {}),
    ...(directPieceRate !== undefined ? { directPieceRate } : {}),
    ...(directKgRate !== undefined ? { directKgRate } : {}),
  };
}

function stripProductMeta(row: SyncProductRow): ProductItem {
  return normalizeProductForStore(row);
}

function normalizeOrderForStore(order: UdhariOrder): UdhariOrder {
  const next: UdhariOrder = { ...order };
  if (next.unit !== "pkt") delete next.piecesPerPacket;
  const deliveryCharge = normalizeDeliveryCharge(next.deliveryCharge);
  if (deliveryCharge !== undefined) {
    next.deliveryCharge = deliveryCharge;
  } else {
    delete next.deliveryCharge;
  }
  return next;
}

function stripOrderMeta(row: SyncUdhariOrderRow): UdhariOrder {
  return normalizeOrderForStore({
    id: row.id,
    date: row.date,
    customer: row.customer,
    ...(row.productId ? { productId: row.productId } : {}),
    productName: row.productName,
    quantity: row.quantity,
    unit: row.unit,
    ...(row.piecesPerPacket !== undefined
      ? { piecesPerPacket: row.piecesPerPacket }
      : {}),
    unitRate: row.unitRate,
    ...(row.deliveryCharge !== undefined
      ? { deliveryCharge: row.deliveryCharge }
      : {}),
    amount: row.amount,
    ...(row.note ? { note: row.note } : {}),
    createdAt: row.createdAt,
  });
}

function stripPaymentMeta(row: SyncUdhariPaymentRow): UdhariPayment {
  return {
    id: row.id,
    date: row.date,
    customer: row.customer,
    amount: row.amount,
    mode: row.mode,
    ...(row.note ? { note: row.note } : {}),
    ...(typeof row.orderId === "string" && row.orderId.trim()
      ? { orderId: row.orderId.trim() }
      : {}),
    ledgerEntryId: row.ledgerEntryId,
    createdAt: row.createdAt,
  };
}

function stripPreOrderMeta(row: SyncPreOrderRow): PreOrder | null {
  return normalizePreOrder(row);
}

function stripPouchSettlementMeta(row: SyncPouchSettlementRow): PouchSettlement {
  return {
    yearMonth: row.yearMonth,
    settledDate: row.settledDate,
    rentAmount: row.rentAmount,
    labourAmount: row.labourAmount,
    otherAmount: row.otherAmount,
    ...(row.leftoverAction ? { leftoverAction: row.leftoverAction } : {}),
    ...(row.shortfallSource ? { shortfallSource: row.shortfallSource } : {}),
    ...(row.note ? { note: row.note } : {}),
    createdAt: row.createdAt,
  };
}

function cloneDefaultProducts(): ProductItem[] {
  return DEFAULT_PRODUCTS.map((p) => ({
    ...p,
    allowedUnits: [...p.allowedUnits],
  }));
}

function pruneDayIfEmpty(day: DayRecord): DayRecord | null {
  if (day.entries.length > 0 || dayHasMeaningfulReconciliation(day)) {
    return day;
  }
  return null;
}

/**
 * Convert a full LedgerStore snapshot into row-level sync DTOs.
 */
export function storeToSyncRows(
  store: LedgerStore,
  nowIso: string = new Date().toISOString()
): SyncPullChanges {
  const clientUpdatedAt = getStoreFreshness(store) || Date.now();
  const ledgerEntries: SyncLedgerEntryRow[] = [];
  const dayReconciliations: SyncDayReconciliationRow[] = [];

  for (const [dateKey, day] of Object.entries(store.days)) {
    const date = day.date || dateKey;
    for (const entry of day.entries) {
      const accrualMonth = normalizeAccrualMonth(
        entry.accrualMonth,
        entry.type,
        date
      );
      const row: SyncLedgerEntryRow = {
        ...entry,
        date,
        updatedAt: nowIso,
        clientUpdatedAt,
        deletedAt: null,
      };
      if (accrualMonth) row.accrualMonth = accrualMonth;
      else delete row.accrualMonth;
      ledgerEntries.push(row);
    }
    if (dayHasMeaningfulReconciliation(day)) {
      dayReconciliations.push({
        date,
        openingCashOverride: day.openingCashOverride,
        cashAdded: day.cashAdded,
        ...(day.cashAddedSource ? { cashAddedSource: day.cashAddedSource } : {}),
        cashDeposited: day.cashDeposited,
        ...(day.cashDepositedTarget
          ? { cashDepositedTarget: day.cashDepositedTarget }
          : {}),
        pouchSaved: isManualPouchValue(day.pouchSaved)
          ? Math.round(day.pouchSaved * 100) / 100
          : null,
        ...(Object.keys(normalizePouchHandedOver(day.pouchHandedOver)).length > 0
          ? { pouchHandedOver: normalizePouchHandedOver(day.pouchHandedOver) }
          : {}),
        actualCashCount: day.actualCashCount,
        ...(day.note ? { note: day.note } : {}),
        updatedAt: nowIso,
        clientUpdatedAt,
        deletedAt: null,
      });
    }
  }

  const products: SyncProductRow[] = store.products.map((product, index) => ({
    ...product,
    allowedUnits: [...product.allowedUnits],
    sortOrder: index,
    updatedAt: nowIso,
    clientUpdatedAt,
    deletedAt: null,
  }));

  const udhariOrders: SyncUdhariOrderRow[] = store.udhariOrders.map((order) => ({
    ...normalizeOrderForStore(order),
    updatedAt: nowIso,
    clientUpdatedAt,
    deletedAt: null,
  }));

  const udhariPayments: SyncUdhariPaymentRow[] = store.udhariPayments.map(
    (payment) => ({
      ...payment,
      updatedAt: nowIso,
      clientUpdatedAt,
      deletedAt: null,
    })
  );

  const preOrders: SyncPreOrderRow[] = (store.preOrders ?? []).map((order) => {
    const normalized = normalizePreOrder(order) ?? order;
    return {
      ...normalized,
      items: normalized.items.map((item) => ({ ...item })),
      ...(normalized.balanceUdhariOrderIds
        ? { balanceUdhariOrderIds: [...normalized.balanceUdhariOrderIds] }
        : {}),
      updatedAt: nowIso,
      clientUpdatedAt,
      deletedAt: null,
    };
  });

  const pouchSettlements: SyncPouchSettlementRow[] = Object.values(
    store.pouchSettlements ?? {}
  ).map((settlement) => ({
    ...settlement,
    updatedAt: nowIso,
    clientUpdatedAt,
    deletedAt: null,
  }));

  const normalizedPartyRates = normalizePartyRates(store.partyRates);
  const settings: SyncSettingsRow = {
    cashBoxMode: store.cashBoxMode,
    pouchDailyTarget: store.pouchDailyTarget ?? DEFAULT_POUCH_DAILY_TARGET,
    pouchStartDate: store.pouchStartDate ?? DEFAULT_POUCH_START_DATE,
    knownIncomeParties: [...store.knownIncomeParties],
    knownExpenseLabels: [...store.knownExpenseLabels],
    knownUdhariCustomers: [...store.knownUdhariCustomers],
    ...(store.partyChannels && Object.keys(store.partyChannels).length > 0
      ? { partyChannels: { ...store.partyChannels } }
      : {}),
    ...(Object.keys(normalizedPartyRates).length > 0
      ? { partyRates: normalizedPartyRates }
      : {}),
    ...(store.udhariBillCutoffs &&
    Object.keys(store.udhariBillCutoffs).length > 0
      ? { udhariBillCutoffs: { ...store.udhariBillCutoffs } }
      : {}),
    ...(store.udhariBillingCycles &&
    Object.keys(normalizeUdhariBillingCycles(store.udhariBillingCycles)).length > 0
      ? {
          udhariBillingCycles: normalizeUdhariBillingCycles(
            store.udhariBillingCycles
          ),
        }
      : {}),
    profiles: normalizeProfiles(store.profiles).map((profile) => ({ ...profile })),
    updatedAt: nowIso,
    clientUpdatedAt,
  };

  return {
    ledgerEntries,
    dayReconciliations,
    products,
    udhariOrders,
    udhariPayments,
    preOrders,
    pouchSettlements,
    settings,
  };
}

function upsertEntryInDays(
  days: Record<string, DayRecord>,
  date: string,
  entry: LedgerEntry
): Record<string, DayRecord> {
  const nextDays: Record<string, DayRecord> = {};
  for (const [key, day] of Object.entries(days)) {
    const filtered = day.entries.filter((e) => e.id !== entry.id);
    if (key === date) {
      continue;
    }
    const pruned = pruneDayIfEmpty({ ...day, entries: filtered });
    if (pruned) {
      nextDays[key] = pruned;
    }
  }
  const targetDay = days[date] ?? createBlankDayRecord(date);
  const existingIdx = targetDay.entries.findIndex((e) => e.id === entry.id);
  const nextEntries =
    existingIdx >= 0
      ? targetDay.entries.map((e, i) => (i === existingIdx ? entry : e))
      : [...targetDay.entries, entry];
  nextDays[date] = {
    ...targetDay,
    date,
    entries: nextEntries,
  };
  return nextDays;
}

/**
 * Deterministically replay a single SyncOperation onto a LedgerStore.
 */
export function applySyncOperationToStore(
  store: LedgerStore,
  op: SyncOperation
): LedgerStore {
  switch (op.kind) {
    case "replace_store": {
      const hasIncomingProfiles =
        Array.isArray(op.store.profiles) && op.store.profiles.length > 0;
      const hasIncomingPreOrders = Array.isArray(op.store.preOrders);
      const normalized = normalizeStore(op.store);
      if (!normalized) return store;
      return {
        ...normalized,
        // Older backups/snapshots omit `profiles`; never replace the stored
        // custom/renamed list with the seeded defaults.
        ...(!hasIncomingProfiles && store.profiles
          ? { profiles: normalizeProfiles(store.profiles) }
          : {}),
        // Same preservation rule for pre-orders: an older Android backup
        // cannot silently erase the web-only pre-order book.
        ...(!hasIncomingPreOrders && store.preOrders
          ? {
              preOrders: store.preOrders.map((order) => ({
                ...order,
                items: order.items.map((item) => ({ ...item })),
              })),
            }
          : {}),
        updatedAt: Math.max(normalized.updatedAt ?? 0, op.clientTs),
      };
    }

    case "upsert_entry": {
      const existingEntry = findExistingEntry(store.days, op.entry.id);
      const entryToStore = resolveEntryItemsForStore(
        op.entry,
        existingEntry,
        op.date
      );
      const nextDays = upsertEntryInDays(store.days, op.date, entryToStore);
      const nextPayments = op.linkedUdhariPayment
        ? store.udhariPayments.some((p) => p.id === op.linkedUdhariPayment!.id)
          ? store.udhariPayments.map((p) =>
              p.id === op.linkedUdhariPayment!.id ? op.linkedUdhariPayment! : p
            )
          : [...store.udhariPayments, op.linkedUdhariPayment]
        : store.udhariPayments;
      const party = op.entry.party.trim();
      return {
        ...store,
        updatedAt: Math.max(store.updatedAt ?? 0, op.clientTs),
        knownIncomeParties:
          op.entry.type === "income" && party
            ? dedupeStringsCaseInsensitive([...store.knownIncomeParties, party])
            : store.knownIncomeParties,
        knownExpenseLabels:
          op.entry.type === "expense" && party
            ? dedupeStringsCaseInsensitive([...store.knownExpenseLabels, party])
            : store.knownExpenseLabels,
        udhariPayments: nextPayments,
        days: nextDays,
      };
    }

    case "delete_entry": {
      const nextDays: Record<string, DayRecord> = {};
      for (const [dateKey, day] of Object.entries(store.days)) {
        const filtered = day.entries.filter((e) => e.id !== op.id);
        const pruned = pruneDayIfEmpty({ ...day, entries: filtered });
        if (pruned) {
          nextDays[dateKey] = pruned;
        }
      }
      const nextPayments = op.linkedUdhariPaymentId
        ? store.udhariPayments.filter((p) => p.id !== op.linkedUdhariPaymentId)
        : store.udhariPayments;
      return {
        ...store,
        updatedAt: Math.max(store.updatedAt ?? 0, op.clientTs),
        udhariPayments: nextPayments,
        days: nextDays,
      };
    }

    case "upsert_day_reconciliation": {
      const existing = store.days[op.date] ?? createBlankDayRecord(op.date);
      const updated: DayRecord = {
        ...existing,
        date: op.date,
        openingCashOverride: op.openingCashOverride,
        cashAdded: op.cashAdded,
        ...(op.cashAddedSource ? { cashAddedSource: op.cashAddedSource } : {}),
        cashDeposited: op.cashDeposited,
        ...(op.cashDepositedTarget
          ? { cashDepositedTarget: op.cashDepositedTarget }
          : {}),
        ...(isManualPouchValue(op.pouchSaved)
          ? { pouchSaved: Math.round(op.pouchSaved * 100) / 100 }
          : op.pouchSaved === undefined && isManualPouchValue(existing.pouchSaved)
            ? { pouchSaved: existing.pouchSaved }
            : {}),
        actualCashCount: op.actualCashCount,
        ...(op.note !== undefined && op.note.trim()
          ? { note: op.note }
          : {}),
      };
      if (!op.cashAddedSource) delete updated.cashAddedSource;
      if (!op.cashDepositedTarget) delete updated.cashDepositedTarget;
      if (op.pouchSaved === null) delete updated.pouchSaved;
      if (op.pouchHandedOver !== undefined) {
        const normalized = normalizePouchHandedOver(op.pouchHandedOver);
        if (Object.keys(normalized).length > 0) {
          updated.pouchHandedOver = normalized;
        } else {
          delete updated.pouchHandedOver;
        }
      } else if (Object.keys(normalizePouchHandedOver(existing.pouchHandedOver)).length > 0) {
        updated.pouchHandedOver = normalizePouchHandedOver(existing.pouchHandedOver);
      } else {
        delete updated.pouchHandedOver;
      }
      if (!op.note || !op.note.trim()) delete updated.note;

      const nextDays = { ...store.days };
      const pruned = pruneDayIfEmpty(updated);
      if (pruned) {
        nextDays[op.date] = pruned;
      } else {
        delete nextDays[op.date];
      }
      return {
        ...store,
        updatedAt: Math.max(store.updatedAt ?? 0, op.clientTs),
        days: nextDays,
      };
    }

    case "upsert_product": {
      const normalizedProduct = normalizeProductForStore(op.product);
      const exists = store.products.some((p) => p.id === normalizedProduct.id);
      const nextProducts = exists
        ? store.products.map((p) =>
            p.id === normalizedProduct.id ? normalizedProduct : p
          )
        : [...store.products, normalizedProduct];
      return {
        ...store,
        updatedAt: Math.max(store.updatedAt ?? 0, op.clientTs),
        products: nextProducts,
      };
    }

    case "delete_product": {
      const remaining = store.products.filter((p) => p.id !== op.id);
      return {
        ...store,
        updatedAt: Math.max(store.updatedAt ?? 0, op.clientTs),
        products: remaining.length > 0 ? remaining : store.products,
      };
    }

    case "upsert_udhari_order": {
      const normalizedOrder = normalizeOrderForStore(op.order);
      const exists = store.udhariOrders.some((o) => o.id === normalizedOrder.id);
      const nextOrders = exists
        ? store.udhariOrders.map((o) =>
            o.id === normalizedOrder.id ? normalizedOrder : o
          )
        : [...store.udhariOrders, normalizedOrder];
      return {
        ...store,
        updatedAt: Math.max(store.updatedAt ?? 0, op.clientTs),
        knownUdhariCustomers: dedupeStringsCaseInsensitive([
          ...store.knownUdhariCustomers,
          op.order.customer,
        ]),
        udhariOrders: nextOrders,
      };
    }

    case "delete_udhari_order": {
      return {
        ...store,
        updatedAt: Math.max(store.updatedAt ?? 0, op.clientTs),
        udhariOrders: store.udhariOrders.filter((o) => o.id !== op.id),
      };
    }

    case "upsert_pre_order": {
      const normalizedOrder = normalizePreOrder(op.order);
      if (!normalizedOrder) return store;
      const currentPreOrders = store.preOrders ?? [];
      const exists = currentPreOrders.some((o) => o.id === normalizedOrder.id);
      const nextPreOrders = exists
        ? currentPreOrders.map((o) =>
            o.id === normalizedOrder.id ? normalizedOrder : o
          )
        : [...currentPreOrders, normalizedOrder];
      return {
        ...store,
        updatedAt: Math.max(store.updatedAt ?? 0, op.clientTs),
        knownIncomeParties: dedupeStringsCaseInsensitive([
          ...store.knownIncomeParties,
          normalizedOrder.customer,
        ]),
        preOrders: nextPreOrders,
      };
    }

    case "delete_pre_order": {
      return {
        ...store,
        updatedAt: Math.max(store.updatedAt ?? 0, op.clientTs),
        preOrders: (store.preOrders ?? []).filter((o) => o.id !== op.id),
      };
    }

    case "upsert_udhari_payment": {
      const exists = store.udhariPayments.some((p) => p.id === op.payment.id);
      const nextPayments = exists
        ? store.udhariPayments.map((p) =>
            p.id === op.payment.id ? op.payment : p
          )
        : [...store.udhariPayments, op.payment];
      const nextDays = upsertEntryInDays(
        store.days,
        op.payment.date,
        resolveEntryItemsForStore(op.linkedEntry, undefined, op.payment.date)
      );
      return {
        ...store,
        updatedAt: Math.max(store.updatedAt ?? 0, op.clientTs),
        knownUdhariCustomers: dedupeStringsCaseInsensitive([
          ...store.knownUdhariCustomers,
          op.payment.customer,
        ]),
        knownIncomeParties: dedupeStringsCaseInsensitive([
          ...store.knownIncomeParties,
          op.payment.customer,
        ]),
        udhariPayments: nextPayments,
        days: nextDays,
      };
    }

    case "delete_udhari_payment": {
      const entryIdSet = new Set(op.ledgerEntryIds);
      const nextDays: Record<string, DayRecord> = {};
      for (const [dateKey, day] of Object.entries(store.days)) {
        const filtered = day.entries.filter(
          (e) =>
            !entryIdSet.has(e.id) && e.udhariPaymentId !== op.paymentId
        );
        const pruned = pruneDayIfEmpty({ ...day, entries: filtered });
        if (pruned) {
          nextDays[dateKey] = pruned;
        }
      }
      return {
        ...store,
        updatedAt: Math.max(store.updatedAt ?? 0, op.clientTs),
        udhariPayments: store.udhariPayments.filter(
          (p) => p.id !== op.paymentId
        ),
        days: nextDays,
      };
    }

    case "update_settings": {
      return {
        ...store,
        updatedAt: Math.max(store.updatedAt ?? 0, op.clientTs),
        ...(op.cashBoxMode ? { cashBoxMode: op.cashBoxMode } : {}),
        ...(typeof op.pouchDailyTarget === "number" &&
        Number.isFinite(op.pouchDailyTarget) &&
        op.pouchDailyTarget >= 0
          ? { pouchDailyTarget: op.pouchDailyTarget }
          : {}),
        ...(typeof op.pouchStartDate === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(op.pouchStartDate)
          ? { pouchStartDate: op.pouchStartDate }
          : {}),
        ...(op.knownIncomeParties
          ? {
              knownIncomeParties: dedupeStringsCaseInsensitive([
                ...DEFAULT_INCOME_PARTIES,
                ...op.knownIncomeParties,
              ]),
            }
          : {}),
        ...(op.knownExpenseLabels
          ? {
              knownExpenseLabels: dedupeStringsCaseInsensitive([
                ...DEFAULT_EXPENSE_LABELS,
                ...op.knownExpenseLabels,
              ]),
            }
          : {}),
        ...(op.knownUdhariCustomers
          ? {
              knownUdhariCustomers: dedupeStringsCaseInsensitive(
                op.knownUdhariCustomers
              ),
            }
          : {}),
        // Older clients omit `partyChannels` entirely: never wipe the local
        // map in that case (LWW only applies to the fields they do send).
        ...(op.partyChannels
          ? { partyChannels: normalizePartyChannels(op.partyChannels) }
          : {}),
        // Same omission rule for per-shop rate memory: absent means older
        // client, so keep the stored map untouched.
        ...(op.partyRates !== undefined
          ? { partyRates: normalizePartyRates(op.partyRates) }
          : {}),
        ...(op.udhariBillCutoffs !== undefined
          ? { udhariBillCutoffs: normalizeUdhariBillCutoffs(op.udhariBillCutoffs) }
          : {}),
        ...(op.udhariBillingCycles !== undefined
          ? {
              udhariBillingCycles: normalizeUdhariBillingCycles(
                op.udhariBillingCycles
              ),
            }
          : {}),
        ...(op.profiles !== undefined
          ? { profiles: normalizeProfiles(op.profiles) }
          : {}),
      };
    }

    case "upsert_pouch_settlement": {
      return {
        ...store,
        updatedAt: Math.max(store.updatedAt ?? 0, op.clientTs),
        pouchSettlements: {
          ...(store.pouchSettlements ?? {}),
          [op.settlement.yearMonth]: op.settlement,
        },
      };
    }

    case "delete_pouch_settlement": {
      const nextSettlements = { ...(store.pouchSettlements ?? {}) };
      delete nextSettlements[op.yearMonth];
      return {
        ...store,
        updatedAt: Math.max(store.updatedAt ?? 0, op.clientTs),
        pouchSettlements: nextSettlements,
      };
    }
  }
}

interface PendingTouchIndex {
  entryTs: Map<string, number>;
  dayTs: Map<string, number>;
  productTs: Map<string, number>;
  orderTs: Map<string, number>;
  paymentTs: Map<string, number>;
  preOrderTs: Map<string, number>;
  settlementTs: Map<string, number>;
  settingsTs: number;
  hasReplaceStore: boolean;
}

function indexPendingOps(pendingOps: SyncOperation[]): PendingTouchIndex {
  const index: PendingTouchIndex = {
    entryTs: new Map(),
    dayTs: new Map(),
    productTs: new Map(),
    orderTs: new Map(),
    paymentTs: new Map(),
    preOrderTs: new Map(),
    settlementTs: new Map(),
    settingsTs: 0,
    hasReplaceStore: false,
  };

  for (const op of pendingOps) {
    switch (op.kind) {
      case "replace_store":
        index.hasReplaceStore = true;
        index.settingsTs = Math.max(index.settingsTs, op.clientTs);
        break;
      case "upsert_entry":
        index.entryTs.set(
          op.entry.id,
          Math.max(index.entryTs.get(op.entry.id) ?? 0, op.clientTs)
        );
        if (op.linkedUdhariPayment) {
          index.paymentTs.set(
            op.linkedUdhariPayment.id,
            Math.max(
              index.paymentTs.get(op.linkedUdhariPayment.id) ?? 0,
              op.clientTs
            )
          );
        }
        break;
      case "delete_entry":
        index.entryTs.set(
          op.id,
          Math.max(index.entryTs.get(op.id) ?? 0, op.clientTs)
        );
        if (op.linkedUdhariPaymentId) {
          index.paymentTs.set(
            op.linkedUdhariPaymentId,
            Math.max(
              index.paymentTs.get(op.linkedUdhariPaymentId) ?? 0,
              op.clientTs
            )
          );
        }
        break;
      case "upsert_day_reconciliation":
        index.dayTs.set(
          op.date,
          Math.max(index.dayTs.get(op.date) ?? 0, op.clientTs)
        );
        break;
      case "upsert_product":
        index.productTs.set(
          op.product.id,
          Math.max(index.productTs.get(op.product.id) ?? 0, op.clientTs)
        );
        break;
      case "delete_product":
        index.productTs.set(
          op.id,
          Math.max(index.productTs.get(op.id) ?? 0, op.clientTs)
        );
        break;
      case "upsert_udhari_order":
        index.orderTs.set(
          op.order.id,
          Math.max(index.orderTs.get(op.order.id) ?? 0, op.clientTs)
        );
        break;
      case "delete_udhari_order":
        index.orderTs.set(
          op.id,
          Math.max(index.orderTs.get(op.id) ?? 0, op.clientTs)
        );
        break;
      case "upsert_pre_order":
        index.preOrderTs.set(
          op.order.id,
          Math.max(index.preOrderTs.get(op.order.id) ?? 0, op.clientTs)
        );
        break;
      case "delete_pre_order":
        index.preOrderTs.set(
          op.id,
          Math.max(index.preOrderTs.get(op.id) ?? 0, op.clientTs)
        );
        break;
      case "upsert_udhari_payment":
        index.paymentTs.set(
          op.payment.id,
          Math.max(index.paymentTs.get(op.payment.id) ?? 0, op.clientTs)
        );
        index.entryTs.set(
          op.linkedEntry.id,
          Math.max(index.entryTs.get(op.linkedEntry.id) ?? 0, op.clientTs)
        );
        break;
      case "delete_udhari_payment":
        index.paymentTs.set(
          op.paymentId,
          Math.max(index.paymentTs.get(op.paymentId) ?? 0, op.clientTs)
        );
        for (const eid of op.ledgerEntryIds) {
          index.entryTs.set(
            eid,
            Math.max(index.entryTs.get(eid) ?? 0, op.clientTs)
          );
        }
        break;
      case "update_settings":
        index.settingsTs = Math.max(index.settingsTs, op.clientTs);
        break;
      case "upsert_pouch_settlement":
        index.settlementTs.set(
          op.settlement.yearMonth,
          Math.max(index.settlementTs.get(op.settlement.yearMonth) ?? 0, op.clientTs)
        );
        break;
      case "delete_pouch_settlement":
        index.settlementTs.set(
          op.yearMonth,
          Math.max(index.settlementTs.get(op.yearMonth) ?? 0, op.clientTs)
        );
        break;
    }
  }

  return index;
}

function buildStoreFromFullChanges(changes: SyncPullChanges): LedgerStore {
  const days: Record<string, DayRecord> = {};

  for (const recon of changes.dayReconciliations) {
    if (recon.deletedAt !== null) continue;
    days[recon.date] = {
      date: recon.date,
      entries: [],
      openingCashOverride: recon.openingCashOverride,
      cashAdded: recon.cashAdded,
      ...(recon.cashAddedSource
        ? { cashAddedSource: recon.cashAddedSource }
        : {}),
      cashDeposited: recon.cashDeposited,
      ...(recon.cashDepositedTarget
        ? { cashDepositedTarget: recon.cashDepositedTarget }
        : {}),
      ...(isManualPouchValue(recon.pouchSaved)
        ? { pouchSaved: Math.round(recon.pouchSaved * 100) / 100 }
        : {}),
      ...(Object.keys(normalizePouchHandedOver(recon.pouchHandedOver)).length > 0
        ? { pouchHandedOver: normalizePouchHandedOver(recon.pouchHandedOver) }
        : {}),
      actualCashCount: recon.actualCashCount,
      ...(recon.note ? { note: recon.note } : {}),
    };
  }

  const activeEntries = changes.ledgerEntries
    .filter((row) => row.deletedAt === null)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  for (const row of activeEntries) {
    const day = days[row.date] ?? createBlankDayRecord(row.date);
    day.entries.push(stripEntryMeta(row));
    days[row.date] = day;
  }

  const activeProducts = changes.products
    .filter((row) => row.deletedAt === null)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map(stripProductMeta);

  const activeOrders = changes.udhariOrders
    .filter((row) => row.deletedAt === null)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map(stripOrderMeta);

  const activePayments = changes.udhariPayments
    .filter((row) => row.deletedAt === null)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map(stripPaymentMeta);

  const activePreOrders = (changes.preOrders ?? [])
    .filter((row) => row.deletedAt === null)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map(stripPreOrderMeta)
    .filter((order): order is PreOrder => order !== null);

  const activeSettlements: Record<string, PouchSettlement> = {};
  for (const row of changes.pouchSettlements ?? []) {
    if (row.deletedAt !== null) continue;
    activeSettlements[row.yearMonth] = stripPouchSettlementMeta(row);
  }

  const derivedIncomeParties = [
    ...activeEntries
      .filter((e) => e.type === "income" && e.party.trim().length > 0)
      .map((e) => e.party.trim()),
    ...activePreOrders.map((o) => o.customer),
  ];
  const derivedExpenseLabels = activeEntries
    .filter((e) => e.type === "expense" && e.party.trim().length > 0)
    .map((e) => e.party.trim());
  const derivedCustomers = [
    ...activeOrders.map((o) => o.customer),
    ...activePayments.map((p) => p.customer),
  ];

  const settings = changes.settings;
  const partyChannels = normalizePartyChannels(settings?.partyChannels);
  const partyRates = normalizePartyRates(settings?.partyRates);
  const udhariBillCutoffs = normalizeUdhariBillCutoffs(
    settings?.udhariBillCutoffs
  );
  const udhariBillingCycles = normalizeUdhariBillingCycles(
    settings?.udhariBillingCycles
  );
  const maxClientTs = Math.max(
    settings?.clientUpdatedAt ?? 0,
    ...changes.ledgerEntries.map((r) => r.clientUpdatedAt),
    ...changes.dayReconciliations.map((r) => r.clientUpdatedAt),
    ...changes.products.map((r) => r.clientUpdatedAt),
    ...changes.udhariOrders.map((r) => r.clientUpdatedAt),
    ...changes.udhariPayments.map((r) => r.clientUpdatedAt),
    ...(changes.preOrders ?? []).map((r) => r.clientUpdatedAt),
    ...(changes.pouchSettlements ?? []).map((r) => r.clientUpdatedAt),
    0
  );

  return {
    version: 1,
    ...(maxClientTs > 0 ? { updatedAt: maxClientTs } : {}),
    cashBoxMode: settings?.cashBoxMode ?? "continuous",
    pouchDailyTarget: settings?.pouchDailyTarget ?? DEFAULT_POUCH_DAILY_TARGET,
    pouchStartDate: settings?.pouchStartDate ?? DEFAULT_POUCH_START_DATE,
    pouchSettlements: activeSettlements,
    knownIncomeParties: dedupeStringsCaseInsensitive([
      ...DEFAULT_INCOME_PARTIES,
      ...(settings?.knownIncomeParties ?? []),
      ...derivedIncomeParties,
    ]),
    knownExpenseLabels: dedupeStringsCaseInsensitive([
      ...DEFAULT_EXPENSE_LABELS,
      ...(settings?.knownExpenseLabels ?? []),
      ...derivedExpenseLabels,
    ]),
    products:
      activeProducts.length > 0 ? activeProducts : cloneDefaultProducts(),
    profiles: normalizeProfiles(settings?.profiles),
    udhariOrders: activeOrders,
    udhariPayments: activePayments,
    preOrders: activePreOrders,
    knownUdhariCustomers: dedupeStringsCaseInsensitive([
      ...(settings?.knownUdhariCustomers ?? []),
      ...derivedCustomers,
    ]),
    ...(Object.keys(partyChannels).length > 0 ? { partyChannels } : {}),
    ...(Object.keys(partyRates).length > 0 ? { partyRates } : {}),
    ...(Object.keys(udhariBillCutoffs).length > 0
      ? { udhariBillCutoffs }
      : {}),
    ...(Object.keys(udhariBillingCycles).length > 0
      ? { udhariBillingCycles }
      : {}),
    days,
  };
}

/**
 * Merge a full or incremental sync pull into the client's local store,
 * preserving and replaying any unsynced local outbox operations on top.
 */
export function mergeSyncPullIntoStore(
  currentStore: LedgerStore | null,
  pull: SyncPullResponse,
  pendingOps: SyncOperation[]
): LedgerStore {
  const pendingIndex = indexPendingOps(pendingOps);
  let baseStore: LedgerStore;

  if (pull.mode === "full" || !currentStore) {
    baseStore = buildStoreFromFullChanges(pull.changes);
    // A pre-migration server / older snapshot omits `preOrders` entirely:
    // keep the local book instead of wiping it to `[]`.
    if (pull.changes.preOrders === undefined && currentStore) {
      baseStore = {
        ...baseStore,
        preOrders: (currentStore.preOrders ?? []).map((order) => ({
          ...order,
          items: order.items.map((item) => ({ ...item })),
        })),
      };
    }
  } else {
    const next: LedgerStore = {
      ...currentStore,
      days: { ...currentStore.days },
      products: [...currentStore.products],
      udhariOrders: [...currentStore.udhariOrders],
      udhariPayments: [...currentStore.udhariPayments],
      preOrders: [...(currentStore.preOrders ?? [])],
      pouchSettlements: { ...(currentStore.pouchSettlements ?? {}) },
      knownIncomeParties: [...currentStore.knownIncomeParties],
      knownExpenseLabels: [...currentStore.knownExpenseLabels],
      knownUdhariCustomers: [...currentStore.knownUdhariCustomers],
      ...(currentStore.partyChannels
        ? { partyChannels: { ...currentStore.partyChannels } }
        : {}),
      ...(currentStore.partyRates
        ? { partyRates: normalizePartyRates(currentStore.partyRates) }
        : {}),
      ...(currentStore.udhariBillCutoffs
        ? { udhariBillCutoffs: { ...currentStore.udhariBillCutoffs } }
        : {}),
      ...(currentStore.udhariBillingCycles
        ? {
            udhariBillingCycles: {
              ...currentStore.udhariBillingCycles,
            },
          }
        : {}),
      profiles: normalizeProfiles(currentStore.profiles).map((profile) => ({
        ...profile,
      })),
    };

    if (!pendingIndex.hasReplaceStore) {
      let maxTs = next.updatedAt ?? 0;

      // 1. Apply day reconciliations
      for (const recon of pull.changes.dayReconciliations) {
        maxTs = Math.max(maxTs, recon.clientUpdatedAt);
        const pendingTs = pendingIndex.dayTs.get(recon.date) ?? 0;
        if (pendingTs > recon.clientUpdatedAt) continue;

        const existing = next.days[recon.date];
        if (recon.deletedAt !== null) {
          if (existing) {
            const resetDay: DayRecord = {
              date: recon.date,
              entries: [...existing.entries],
              openingCashOverride: null,
              cashAdded: 0,
              cashDeposited: 0,
              actualCashCount: null,
            };
            const pruned = pruneDayIfEmpty(resetDay);
            if (pruned) {
              next.days[recon.date] = pruned;
            } else {
              delete next.days[recon.date];
            }
          }
        } else {
          const updated: DayRecord = {
            date: recon.date,
            entries: existing ? [...existing.entries] : [],
            openingCashOverride: recon.openingCashOverride,
            cashAdded: recon.cashAdded,
            ...(recon.cashAddedSource
              ? { cashAddedSource: recon.cashAddedSource }
              : {}),
            cashDeposited: recon.cashDeposited,
            ...(recon.cashDepositedTarget
              ? { cashDepositedTarget: recon.cashDepositedTarget }
              : {}),
            ...(isManualPouchValue(recon.pouchSaved)
              ? { pouchSaved: Math.round(recon.pouchSaved * 100) / 100 }
              : {}),
            ...(recon.pouchHandedOver !== undefined
              ? Object.keys(normalizePouchHandedOver(recon.pouchHandedOver)).length > 0
                ? { pouchHandedOver: normalizePouchHandedOver(recon.pouchHandedOver) }
                : {}
              : existing && Object.keys(normalizePouchHandedOver(existing.pouchHandedOver)).length > 0
                ? { pouchHandedOver: normalizePouchHandedOver(existing.pouchHandedOver) }
                : {}),
            actualCashCount: recon.actualCashCount,
            ...(recon.note ? { note: recon.note } : {}),
          };
          const pruned = pruneDayIfEmpty(updated);
          if (pruned) {
            next.days[recon.date] = pruned;
          } else {
            delete next.days[recon.date];
          }
        }
      }

      // 2. Apply ledger entries
      for (const row of pull.changes.ledgerEntries) {
        maxTs = Math.max(maxTs, row.clientUpdatedAt);
        const pendingTs = pendingIndex.entryTs.get(row.id) ?? 0;
        if (pendingTs > row.clientUpdatedAt) continue;

        if (row.deletedAt !== null) {
          for (const [dateKey, day] of Object.entries(next.days)) {
            if (!day.entries.some((e) => e.id === row.id)) continue;
            const filtered = day.entries.filter((e) => e.id !== row.id);
            const pruned = pruneDayIfEmpty({ ...day, entries: filtered });
            if (pruned) {
              next.days[dateKey] = pruned;
            } else {
              delete next.days[dateKey];
            }
          }
        } else {
          next.days = upsertEntryInDays(
            next.days,
            row.date,
            stripEntryMeta(row)
          );
          const day = next.days[row.date];
          if (day) {
            day.entries.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
          }
        }
      }

      // 3. Apply products
      for (const row of pull.changes.products) {
        maxTs = Math.max(maxTs, row.clientUpdatedAt);
        const pendingTs = pendingIndex.productTs.get(row.id) ?? 0;
        if (pendingTs > row.clientUpdatedAt) continue;

        if (row.deletedAt !== null) {
          const remaining = next.products.filter((p) => p.id !== row.id);
          if (remaining.length > 0) {
            next.products = remaining;
          }
        } else {
          const stripped = stripProductMeta(row);
          const idx = next.products.findIndex((p) => p.id === row.id);
          if (idx >= 0) {
            next.products = next.products.map((p, i) =>
              i === idx ? stripped : p
            );
          } else {
            next.products = [...next.products, stripped];
          }
        }
      }

      // 4. Apply udhari orders
      for (const row of pull.changes.udhariOrders) {
        maxTs = Math.max(maxTs, row.clientUpdatedAt);
        const pendingTs = pendingIndex.orderTs.get(row.id) ?? 0;
        if (pendingTs > row.clientUpdatedAt) continue;

        if (row.deletedAt !== null) {
          next.udhariOrders = next.udhariOrders.filter((o) => o.id !== row.id);
        } else {
          const stripped = stripOrderMeta(row);
          const exists = next.udhariOrders.some((o) => o.id === row.id);
          next.udhariOrders = exists
            ? next.udhariOrders.map((o) => (o.id === row.id ? stripped : o))
            : [...next.udhariOrders, stripped];
        }
      }
      next.udhariOrders.sort((a, b) => a.createdAt.localeCompare(b.createdAt));

      // 5. Apply udhari payments
      for (const row of pull.changes.udhariPayments) {
        maxTs = Math.max(maxTs, row.clientUpdatedAt);
        const pendingTs = pendingIndex.paymentTs.get(row.id) ?? 0;
        if (pendingTs > row.clientUpdatedAt) continue;

        if (row.deletedAt !== null) {
          next.udhariPayments = next.udhariPayments.filter(
            (p) => p.id !== row.id
          );
        } else {
          const stripped = stripPaymentMeta(row);
          const exists = next.udhariPayments.some((p) => p.id === row.id);
          next.udhariPayments = exists
            ? next.udhariPayments.map((p) => (p.id === row.id ? stripped : p))
            : [...next.udhariPayments, stripped];
        }
      }
      next.udhariPayments.sort((a, b) =>
        a.createdAt.localeCompare(b.createdAt)
      );

      // 5b. Apply pre-orders (absent field = older server, keep local)
      for (const row of pull.changes.preOrders ?? []) {
        maxTs = Math.max(maxTs, row.clientUpdatedAt);
        const pendingTs = pendingIndex.preOrderTs.get(row.id) ?? 0;
        if (pendingTs > row.clientUpdatedAt) continue;

        const currentPreOrders = next.preOrders ?? [];
        if (row.deletedAt !== null) {
          next.preOrders = currentPreOrders.filter((o) => o.id !== row.id);
        } else {
          const stripped = stripPreOrderMeta(row);
          if (!stripped) continue;
          const exists = currentPreOrders.some((o) => o.id === row.id);
          next.preOrders = exists
            ? currentPreOrders.map((o) => (o.id === row.id ? stripped : o))
            : [...currentPreOrders, stripped];
        }
      }
      next.preOrders = (next.preOrders ?? []).sort((a, b) =>
        a.createdAt.localeCompare(b.createdAt)
      );

      // 6. Apply pouch settlements
      for (const row of pull.changes.pouchSettlements ?? []) {
        maxTs = Math.max(maxTs, row.clientUpdatedAt);
        const pendingTs = pendingIndex.settlementTs.get(row.yearMonth) ?? 0;
        if (pendingTs > row.clientUpdatedAt) continue;

        const nextMap = { ...(next.pouchSettlements ?? {}) };
        if (row.deletedAt !== null) {
          delete nextMap[row.yearMonth];
        } else {
          nextMap[row.yearMonth] = stripPouchSettlementMeta(row);
        }
        next.pouchSettlements = nextMap;
      }

      // 7. Apply settings
      if (
        pull.changes.settings &&
        pendingIndex.settingsTs <= pull.changes.settings.clientUpdatedAt
      ) {
        maxTs = Math.max(maxTs, pull.changes.settings.clientUpdatedAt);
        next.cashBoxMode = pull.changes.settings.cashBoxMode;
        if (typeof pull.changes.settings.pouchDailyTarget === "number") {
          next.pouchDailyTarget = pull.changes.settings.pouchDailyTarget;
        }
        if (pull.changes.settings.pouchStartDate) {
          next.pouchStartDate = pull.changes.settings.pouchStartDate;
        }
        next.knownIncomeParties = dedupeStringsCaseInsensitive([
          ...DEFAULT_INCOME_PARTIES,
          ...pull.changes.settings.knownIncomeParties,
          ...next.knownIncomeParties,
        ]);
        next.knownExpenseLabels = dedupeStringsCaseInsensitive([
          ...DEFAULT_EXPENSE_LABELS,
          ...pull.changes.settings.knownExpenseLabels,
          ...next.knownExpenseLabels,
        ]);
        next.knownUdhariCustomers = dedupeStringsCaseInsensitive([
          ...pull.changes.settings.knownUdhariCustomers,
          ...next.knownUdhariCustomers,
        ]);
        // Settings row is LWW as a whole; an absent map (pre-migration row or
        // older client) must leave the local overrides intact.
        if (pull.changes.settings.partyChannels !== undefined) {
          next.partyChannels = normalizePartyChannels(
            pull.changes.settings.partyChannels
          );
        }
        if (pull.changes.settings.partyRates !== undefined) {
          next.partyRates = normalizePartyRates(
            pull.changes.settings.partyRates
          );
        }
        if (pull.changes.settings.udhariBillCutoffs !== undefined) {
          next.udhariBillCutoffs = normalizeUdhariBillCutoffs(
            pull.changes.settings.udhariBillCutoffs
          );
        }
        if (pull.changes.settings.udhariBillingCycles !== undefined) {
          next.udhariBillingCycles = normalizeUdhariBillingCycles(
            pull.changes.settings.udhariBillingCycles
          );
        }
        if (pull.changes.settings.profiles !== undefined) {
          next.profiles = normalizeProfiles(pull.changes.settings.profiles);
        }
      }

      if (maxTs > 0) {
        next.updatedAt = maxTs;
      }
    }

    baseStore = next;
  }

  // Replay pending local outbox operations on top so local offline edits are never lost.
  let merged = baseStore;
  for (const op of pendingOps) {
    merged = applySyncOperationToStore(merged, op);
  }

  // Ensure known lists include all active rows
  const allEntries = Object.values(merged.days).flatMap((d) => d.entries);
  merged = {
    ...merged,
    knownIncomeParties: dedupeStringsCaseInsensitive([
      ...DEFAULT_INCOME_PARTIES,
      ...merged.knownIncomeParties,
      ...allEntries
        .filter((e) => e.type === "income" && e.party.trim())
        .map((e) => e.party),
      ...(merged.preOrders ?? []).map((o) => o.customer),
    ]),
    knownExpenseLabels: dedupeStringsCaseInsensitive([
      ...DEFAULT_EXPENSE_LABELS,
      ...merged.knownExpenseLabels,
      ...allEntries
        .filter((e) => e.type === "expense" && e.party.trim())
        .map((e) => e.party),
    ]),
    knownUdhariCustomers: dedupeStringsCaseInsensitive([
      ...merged.knownUdhariCustomers,
      ...merged.udhariOrders.map((o) => o.customer),
      ...merged.udhariPayments.map((p) => p.customer),
    ]),
  };

  return normalizeStore(merged) ?? createEmptyStore();
}

/**
 * Append an operation to the local outbox, safely coalescing consecutive
 * day reconciliation edits for the same date or consecutive settings edits.
 */
export function coalesceOutbox(
  ops: SyncOperation[],
  nextOp: SyncOperation
): SyncOperation[] {
  if (nextOp.kind === "replace_store") {
    return [nextOp];
  }

  if (ops.length === 0) {
    return [nextOp];
  }

  const last = ops[ops.length - 1];

  if (
    nextOp.kind === "upsert_day_reconciliation" &&
    last.kind === "upsert_day_reconciliation" &&
    last.date === nextOp.date
  ) {
    return [...ops.slice(0, -1), nextOp];
  }

  if (nextOp.kind === "update_settings" && last.kind === "update_settings") {
    // Cutoffs are whole-map LWW: `nextOp` wins wholesale even when it clears
    // the map to `{}`, so a cleared cutoff is never resurrected by merging.
    const coalescedCutoffs =
      nextOp.udhariBillCutoffs !== undefined
        ? nextOp.udhariBillCutoffs
        : last.udhariBillCutoffs;
    // Billing cycles are whole-map LWW like cutoffs so flipping Monthly -> Regular
    // (clearing the map to `{}`) is never resurrected by outbox coalescing.
    const coalescedBillingCycles =
      nextOp.udhariBillingCycles !== undefined
        ? normalizeUdhariBillingCycles(nextOp.udhariBillingCycles)
        : last.udhariBillingCycles !== undefined
          ? normalizeUdhariBillingCycles(last.udhariBillingCycles)
          : undefined;
    const coalescedPartyRates =
      nextOp.partyRates !== undefined
        ? normalizePartyRates(nextOp.partyRates)
        : last.partyRates !== undefined
          ? normalizePartyRates(last.partyRates)
          : undefined;
    return [
      ...ops.slice(0, -1),
      {
        kind: "update_settings",
        opId: nextOp.opId,
        clientTs: nextOp.clientTs,
        cashBoxMode: nextOp.cashBoxMode ?? last.cashBoxMode,
        pouchDailyTarget: nextOp.pouchDailyTarget ?? last.pouchDailyTarget,
        pouchStartDate: nextOp.pouchStartDate ?? last.pouchStartDate,
        knownIncomeParties:
          nextOp.knownIncomeParties ?? last.knownIncomeParties,
        knownExpenseLabels:
          nextOp.knownExpenseLabels ?? last.knownExpenseLabels,
        knownUdhariCustomers:
          nextOp.knownUdhariCustomers ?? last.knownUdhariCustomers,
        // Per-key union so rapid offline toggles never drop an earlier flip;
        // `nextOp` wins wherever both touched the same party.
        ...(last.partyChannels || nextOp.partyChannels
          ? {
              partyChannels: {
                ...(last.partyChannels ?? {}),
                ...(nextOp.partyChannels ?? {}),
              },
            }
          : {}),
        ...(coalescedPartyRates !== undefined
          ? { partyRates: coalescedPartyRates }
          : {}),
        ...(coalescedCutoffs !== undefined
          ? { udhariBillCutoffs: coalescedCutoffs }
          : {}),
        ...(coalescedBillingCycles !== undefined
          ? { udhariBillingCycles: coalescedBillingCycles }
          : {}),
        ...(nextOp.profiles !== undefined || last.profiles !== undefined
          ? { profiles: nextOp.profiles ?? last.profiles }
          : {}),
      },
    ];
  }

  if (
    nextOp.kind === "upsert_pouch_settlement" &&
    last.kind === "upsert_pouch_settlement" &&
    last.settlement.yearMonth === nextOp.settlement.yearMonth
  ) {
    return [...ops.slice(0, -1), nextOp];
  }

  if (nextOp.kind === "upsert_pre_order") {
    if (
      (last.kind === "upsert_pre_order" &&
        last.order.id === nextOp.order.id) ||
      (last.kind === "delete_pre_order" && last.id === nextOp.order.id)
    ) {
      return [...ops.slice(0, -1), nextOp];
    }
  }

  if (nextOp.kind === "delete_pre_order") {
    if (
      (last.kind === "upsert_pre_order" &&
        last.order.id === nextOp.id) ||
      (last.kind === "delete_pre_order" && last.id === nextOp.id)
    ) {
      return [...ops.slice(0, -1), nextOp];
    }
  }

  return [...ops, nextOp];
}
