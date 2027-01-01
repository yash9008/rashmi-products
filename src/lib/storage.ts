import {
  type EntryType,
  type LedgerEntry,
  type LedgerStore,
  type PouchLeftoverAction,
  type PouchSettlement,
  type PouchShortfallSource,
  type PreOrder,
  type ProductItem,
  type ProductUnit,
  type UdhariOrder,
  type UdhariPayment,
} from "@/types/ledger";
import { normalizePartyChannels } from "@/lib/party-channels";
import { getTodayISO, getYearMonth, shiftDate } from "@/lib/format";
import { normalizePreOrder } from "@/lib/preorders";
import {
  normalizePartyRates,
  sanitizeSaleLineItemsForEntry,
} from "@/lib/party-rates";
import {
  normalizeDeliveryCharge,
  normalizeUdhariBillCutoffs,
  normalizeUdhariBillingCycles,
} from "@/lib/udhari";
import {
  cloneDefaultProfiles,
  normalizeProfiles,
  normalizePouchHandedOver,
  sanitizeEntrySettlementFields,
} from "@/lib/cash-profiles";

export const STORAGE_KEY = "rojmel.ledger.v1";
export const STORAGE_SYNC_KEY = "rojmel.ledger.sync.v1";
export const DEMO_STORAGE_KEY = "rojmel.demo.ledger.v1";
export const DEMO_SESSION_KEY = "rojmel.demo.session.v1";
export const DEFAULT_POUCH_DAILY_TARGET = 0;
export const DEFAULT_POUCH_START_DATE = "2026-12-01";

export interface LedgerSyncMeta {
  dirty: boolean;
  lastAckedUpdatedAt: number;
}

const DEFAULT_SYNC_META: LedgerSyncMeta = {
  dirty: false,
  lastAckedUpdatedAt: 0,
};

export const DEFAULT_INCOME_PARTIES = [
  "Anand Sweets",
  "Suruchi Sweets",
  "Hanuman Corner",
  "Counter",
  "समर्थ",
];

export const DEFAULT_EXPENSE_LABELS = [
  "मजुरी",
  "भाडे",
  "वाटपा",
  "डाल",
  "समर्थ",
];

export const DEFAULT_PRODUCTS: ProductItem[] = [
  {
    id: "puranpoli",
    name: "Puranpoli",
    marathiName: "पुरणपोळी",
    defaultUnit: "pkt",
    allowedUnits: ["pkt", "pc"],
    piecesPerPacket: 2,
  },
  {
    id: "ukdiche-modak",
    name: "Ukdiche Modak",
    marathiName: "उकडीचे मोदक",
    defaultUnit: "pc",
    allowedUnits: ["pc"],
  },
  {
    id: "telpoli",
    name: "Telpoli",
    marathiName: "तेलपोळी",
    defaultUnit: "pkt",
    allowedUnits: ["pkt", "pc"],
    piecesPerPacket: 2,
  },
  {
    id: "theple",
    name: "Theple",
    marathiName: "थेपले",
    defaultUnit: "pkt",
    allowedUnits: ["pkt", "pc"],
    piecesPerPacket: 2,
  },
  {
    id: "shakarpali",
    name: "Shakarpali",
    marathiName: "शंकरपाळी",
    defaultUnit: "kg",
    allowedUnits: ["kg"],
  },
  {
    id: "ladu",
    name: "Ladu",
    marathiName: "लाडू",
    defaultUnit: "pc",
    allowedUnits: ["pc", "kg"],
  },
];

function cloneDefaultProducts(): ProductItem[] {
  return DEFAULT_PRODUCTS.map((p) => ({
    ...p,
    allowedUnits: [...p.allowedUnits],
  }));
}

export function createSampleStore(): LedgerStore {
  const today = getTodayISO();
  const tomorrow = shiftDate(today, 1);
  const dayAfter = shiftDate(today, 2);
  const sampleCreatedAt = `${today}T09:00:00.000Z`;
  const samplePreOrders: PreOrder[] = [
    {
      id: "sample-preorder-anand",
      campaign: "Ganpati Modak",
      deliveryDate: tomorrow,
      deliverySlot: "06:30 AM",
      customer: "Anand Sweets",
      phone: "9820012345",
      channel: "wholesale",
      items: [
        {
          productId: "ukdiche-modak",
          productName: "Ukdiche Modak",
          quantity: 100,
          unit: "pc",
          unitRate: 25,
          amount: 2500,
        },
        {
          productId: "puranpoli",
          productName: "Puranpoli",
          quantity: 10,
          unit: "pkt",
          piecesPerPacket: 2,
          unitRate: 36,
          amount: 360,
        },
      ],
      totalAmount: 2860,
      advanceAmount: 1000,
      advanceMode: "cash",
      advanceDate: today,
      status: "preparing",
      note: "Morning steamed batch for the festival counter",
      createdAt: sampleCreatedAt,
    },
    {
      id: "sample-preorder-suruchi",
      campaign: "Ganpati Modak",
      deliveryDate: tomorrow,
      deliverySlot: "07:30 AM",
      customer: "Suruchi Sweets",
      phone: "9820023456",
      channel: "wholesale",
      items: [
        {
          productId: "ukdiche-modak",
          productName: "Ukdiche Modak",
          quantity: 60,
          unit: "pc",
          unitRate: 25,
          amount: 1500,
        },
        {
          productId: "ladu",
          productName: "Ladu",
          quantity: 5,
          unit: "kg",
          unitRate: 320,
          amount: 1600,
        },
      ],
      totalAmount: 3100,
      advanceAmount: 1500,
      advanceMode: "upi",
      advanceDate: today,
      status: "booked",
      createdAt: sampleCreatedAt,
    },
    {
      id: "sample-preorder-kulkarni",
      campaign: "Ganpati Modak",
      deliveryDate: dayAfter,
      deliverySlot: "09:00 AM",
      customer: "Mrs. Kulkarni",
      phone: "9820034567",
      channel: "direct",
      items: [
        {
          productId: "ukdiche-modak",
          productName: "Ukdiche Modak",
          quantity: 21,
          unit: "pc",
          unitRate: 28,
          amount: 588,
        },
      ],
      deliveryCharge: 40,
      totalAmount: 628,
      advanceAmount: 200,
      advanceMode: "cash",
      advanceDate: today,
      status: "booked",
      note: "Home delivery — Kothrud",
      createdAt: sampleCreatedAt,
    },
    {
      id: "sample-preorder-hanuman",
      campaign: "Ganpati Modak",
      deliveryDate: dayAfter,
      deliverySlot: "06:30 AM",
      customer: "Hanuman Corner",
      phone: "9820045678",
      channel: "wholesale",
      items: [
        {
          productId: "ukdiche-modak",
          productName: "Ukdiche Modak",
          quantity: 80,
          unit: "pc",
          unitRate: 24,
          amount: 1920,
        },
        {
          productId: "puranpoli",
          productName: "Puranpoli",
          quantity: 12,
          unit: "pkt",
          piecesPerPacket: 2,
          unitRate: 35,
          amount: 420,
        },
      ],
      totalAmount: 2340,
      advanceAmount: 2340,
      advanceMode: "upi",
      advanceDate: today,
      status: "ready",
      note: "Fully paid in advance — ready for pickup",
      createdAt: sampleCreatedAt,
    },
  ];
  return {
    version: 1,
    cashBoxMode: "continuous",
    pouchDailyTarget: DEFAULT_POUCH_DAILY_TARGET,
    pouchStartDate: DEFAULT_POUCH_START_DATE,
    pouchSettlements: {},
    knownIncomeParties: [...DEFAULT_INCOME_PARTIES],
    knownExpenseLabels: [...DEFAULT_EXPENSE_LABELS],
    products: cloneDefaultProducts(),
    profiles: cloneDefaultProfiles(),
    udhariOrders: [],
    udhariPayments: [],
    preOrders: samplePreOrders,
    knownUdhariCustomers: [],
    partyRates: {},
    days: {
      "2026-11-28": {
        date: "2026-11-28",
        openingCashOverride: null,
        cashAdded: 0,
        cashDeposited: 0,
        actualCashCount: null,
        entries: [
          {
            id: "sample-in-1",
            type: "income",
            party: "दादा",
            amount: 1080,
            mode: "cash",
            createdAt: "2026-11-28T19:00:00.000Z",
          },
          {
            id: "sample-in-2",
            type: "income",
            party: "समर्थ",
            amount: 200,
            mode: "cash",
            createdAt: "2026-11-28T19:01:00.000Z",
          },
          {
            id: "sample-in-3",
            type: "income",
            party: "Anand Sweets (आनंद)",
            amount: 880,
            mode: "cash",
            createdAt: "2026-11-28T19:02:00.000Z",
          },
          {
            id: "sample-in-4",
            type: "income",
            party: "",
            amount: 3540,
            mode: "cash",
            createdAt: "2026-11-28T19:03:00.000Z",
          },
          {
            id: "sample-in-5",
            type: "income",
            party: "Suruchi Sweets (सुरुची)",
            amount: 675,
            mode: "cash",
            createdAt: "2026-11-28T19:04:00.000Z",
          },
          {
            id: "sample-in-6",
            type: "income",
            party: "",
            amount: 200,
            mode: "cash",
            createdAt: "2026-11-28T19:05:00.000Z",
          },
          {
            id: "sample-out-1",
            type: "expense",
            party: "डाल",
            amount: 240,
            mode: "cash",
            createdAt: "2026-11-28T19:06:00.000Z",
          },
          {
            id: "sample-out-2",
            type: "expense",
            party: "वाटपा",
            amount: 400,
            mode: "cash",
            createdAt: "2026-11-28T19:07:00.000Z",
          },
          {
            id: "sample-out-3",
            type: "expense",
            party: "समर्थ",
            amount: 7500,
            mode: "cash",
            createdAt: "2026-11-28T19:08:00.000Z",
          },
          {
            id: "sample-out-4",
            type: "expense",
            party: "भाडे",
            amount: 1300,
            mode: "cash",
            createdAt: "2026-11-28T19:09:00.000Z",
          },
          {
            id: "sample-out-5",
            type: "expense",
            party: "मजुरी",
            amount: 3000,
            mode: "cash",
            createdAt: "2026-11-28T19:10:00.000Z",
          },
          {
            id: "sample-out-6",
            type: "expense",
            party: "",
            amount: 100,
            mode: "cash",
            createdAt: "2026-11-28T19:11:00.000Z",
          },
          {
            id: "sample-out-7",
            type: "expense",
            party: "",
            amount: 100,
            mode: "cash",
            createdAt: "2026-11-28T19:12:00.000Z",
          },
        ],
      },
    },
  };
}

export function createEmptyStore(): LedgerStore {
  return {
    version: 1,
    cashBoxMode: "continuous",
    pouchDailyTarget: DEFAULT_POUCH_DAILY_TARGET,
    pouchStartDate: DEFAULT_POUCH_START_DATE,
    pouchSettlements: {},
    knownIncomeParties: [...DEFAULT_INCOME_PARTIES],
    knownExpenseLabels: [...DEFAULT_EXPENSE_LABELS],
    products: cloneDefaultProducts(),
    profiles: cloneDefaultProfiles(),
    udhariOrders: [],
    udhariPayments: [],
    preOrders: [],
    knownUdhariCustomers: [],
    partyRates: {},
    days: {},
  };
}

function isValidUnit(value: unknown): value is ProductUnit {
  return value === "pkt" || value === "pc" || value === "kg";
}

function normalizeUnit(value: unknown, fallback: ProductUnit = "pkt"): ProductUnit {
  return isValidUnit(value) ? value : fallback;
}

function normalizeProducts(raw: unknown): ProductItem[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return cloneDefaultProducts();
  }
  const result: ProductItem[] = [];
  const seenIds = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const candidate = item as Partial<ProductItem>;
    const id = typeof candidate.id === "string" ? candidate.id.trim() : "";
    const name = typeof candidate.name === "string" ? candidate.name.trim() : "";
    if (!id || !name || seenIds.has(id)) continue;
    seenIds.add(id);

    const rawAllowed = Array.isArray(candidate.allowedUnits)
      ? candidate.allowedUnits.filter((u): u is ProductUnit => isValidUnit(u))
      : [];
    const allowedUnits: ProductUnit[] =
      rawAllowed.length > 0 ? Array.from(new Set(rawAllowed)) : ["pkt", "pc"];
    const defaultUnit = allowedUnits.includes(
      normalizeUnit(candidate.defaultUnit, allowedUnits[0])
    )
      ? normalizeUnit(candidate.defaultUnit, allowedUnits[0])
      : allowedUnits[0];

    const normalized: ProductItem = {
      id,
      name,
      ...(typeof candidate.marathiName === "string" && candidate.marathiName.trim()
        ? { marathiName: candidate.marathiName.trim() }
        : {}),
      defaultUnit,
      allowedUnits,
      ...(typeof candidate.piecesPerPacket === "number" &&
      Number.isFinite(candidate.piecesPerPacket) &&
      candidate.piecesPerPacket > 0
        ? { piecesPerPacket: Math.round(candidate.piecesPerPacket) }
        : {}),
      ...(typeof candidate.defaultPacketRate === "number" &&
      Number.isFinite(candidate.defaultPacketRate) &&
      candidate.defaultPacketRate >= 0
        ? { defaultPacketRate: candidate.defaultPacketRate }
        : {}),
      ...(typeof candidate.defaultPieceRate === "number" &&
      Number.isFinite(candidate.defaultPieceRate) &&
      candidate.defaultPieceRate >= 0
        ? { defaultPieceRate: candidate.defaultPieceRate }
        : {}),
      ...(typeof candidate.defaultKgRate === "number" &&
      Number.isFinite(candidate.defaultKgRate) &&
      candidate.defaultKgRate >= 0
        ? { defaultKgRate: candidate.defaultKgRate }
        : {}),
      ...(typeof candidate.directPacketRate === "number" &&
      Number.isFinite(candidate.directPacketRate) &&
      candidate.directPacketRate >= 0
        ? { directPacketRate: candidate.directPacketRate }
        : {}),
      ...(typeof candidate.directPieceRate === "number" &&
      Number.isFinite(candidate.directPieceRate) &&
      candidate.directPieceRate >= 0
        ? { directPieceRate: candidate.directPieceRate }
        : {}),
      ...(typeof candidate.directKgRate === "number" &&
      Number.isFinite(candidate.directKgRate) &&
      candidate.directKgRate >= 0
        ? { directKgRate: candidate.directKgRate }
        : {}),
    };
    result.push(normalized);
  }
  if (result.length === 0) return cloneDefaultProducts();

  // Existing stores predate newly seeded products: append only ones missing by
  // id so user-edited products and their order are never overwritten.
  for (const defaultProduct of DEFAULT_PRODUCTS) {
    if (!seenIds.has(defaultProduct.id)) {
      result.push({
        ...defaultProduct,
        allowedUnits: [...defaultProduct.allowedUnits],
      });
    }
  }
  return result;
}

function normalizePreOrders(raw: unknown): PreOrder[] {
  if (!Array.isArray(raw)) return [];
  const result: PreOrder[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const normalized = normalizePreOrder(item);
    if (!normalized || seen.has(normalized.id)) continue;
    seen.add(normalized.id);
    result.push(normalized);
  }
  return result;
}

function normalizeUdhariOrders(raw: unknown): UdhariOrder[] {
  if (!Array.isArray(raw)) return [];
  const result: UdhariOrder[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const o = item as Partial<UdhariOrder>;
    const id = typeof o.id === "string" ? o.id.trim() : "";
    const date = typeof o.date === "string" ? o.date.trim() : "";
    const customer = typeof o.customer === "string" ? o.customer.trim() : "";
    const productName = typeof o.productName === "string" ? o.productName.trim() : "";
    if (!id || !date || !customer || !productName) continue;
    if (typeof o.quantity !== "number" || !Number.isFinite(o.quantity) || o.quantity <= 0) {
      continue;
    }
    if (typeof o.amount !== "number" || !Number.isFinite(o.amount) || o.amount <= 0) {
      continue;
    }
    const unit = normalizeUnit(o.unit, "pkt");
    const unitRate =
      typeof o.unitRate === "number" && Number.isFinite(o.unitRate) && o.unitRate >= 0
        ? o.unitRate
        : 0;
    const deliveryCharge = normalizeDeliveryCharge(o.deliveryCharge);

    result.push({
      id,
      date,
      customer,
      ...(typeof o.productId === "string" && o.productId.trim()
        ? { productId: o.productId.trim() }
        : {}),
      productName,
      quantity: o.quantity,
      unit,
      ...(unit === "pkt" &&
      typeof o.piecesPerPacket === "number" &&
      Number.isFinite(o.piecesPerPacket) &&
      o.piecesPerPacket > 0
        ? { piecesPerPacket: Math.round(o.piecesPerPacket) }
        : {}),
      unitRate,
      ...(deliveryCharge !== undefined ? { deliveryCharge } : {}),
      amount: o.amount,
      ...(typeof o.note === "string" && o.note.trim() ? { note: o.note.trim() } : {}),
      createdAt:
        typeof o.createdAt === "string" && o.createdAt
          ? o.createdAt
          : new Date().toISOString(),
    });
  }
  return result;
}

function normalizeUdhariPayments(raw: unknown): UdhariPayment[] {
  if (!Array.isArray(raw)) return [];
  const result: UdhariPayment[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const p = item as Partial<UdhariPayment>;
    const id = typeof p.id === "string" ? p.id.trim() : "";
    const date = typeof p.date === "string" ? p.date.trim() : "";
    const customer = typeof p.customer === "string" ? p.customer.trim() : "";
    const ledgerEntryId =
      typeof p.ledgerEntryId === "string" ? p.ledgerEntryId.trim() : "";
    if (!id || !date || !customer || !ledgerEntryId) continue;
    if (typeof p.amount !== "number" || !Number.isFinite(p.amount) || p.amount <= 0) {
      continue;
    }

    result.push({
      id,
      date,
      customer,
      amount: p.amount,
      mode: p.mode === "upi" ? "upi" : "cash",
      ...(typeof p.note === "string" && p.note.trim() ? { note: p.note.trim() } : {}),
      ...(typeof p.orderId === "string" && p.orderId.trim()
        ? { orderId: p.orderId.trim() }
        : {}),
      ledgerEntryId,
      createdAt:
        typeof p.createdAt === "string" && p.createdAt
          ? p.createdAt
          : new Date().toISOString(),
    });
  }
  return result;
}

const ACCRUAL_MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * Canonical `accrualMonth` for an expense entry:
 * - only meaningful on `type === "expense"`
 * - must be a valid `YYYY-MM` string
 * - omitted when it equals the entry's own payment month (no adjustment)
 */
export function normalizeAccrualMonth(
  accrualMonth: unknown,
  entryType: EntryType,
  entryDate?: string
): string | undefined {
  if (entryType !== "expense") return undefined;
  if (typeof accrualMonth !== "string") return undefined;
  const trimmed = accrualMonth.trim();
  if (!ACCRUAL_MONTH_PATTERN.test(trimmed)) return undefined;
  if (entryDate && trimmed === getYearMonth(entryDate)) return undefined;
  return trimmed;
}

function normalizeLedgerEntries(raw: unknown, entryDate?: string): LedgerEntry[] {
  if (!Array.isArray(raw)) return [];
  const result: LedgerEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const e = item as Partial<LedgerEntry>;
    if (typeof e.id !== "string" || !e.id) continue;
    if (e.type !== "income" && e.type !== "expense") continue;
    if (typeof e.amount !== "number" || !Number.isFinite(e.amount) || e.amount <= 0) continue;
    const udhariPaymentId =
      typeof e.udhariPaymentId === "string" && e.udhariPaymentId
        ? e.udhariPaymentId
        : undefined;
    const mode = e.mode === "upi" ? "upi" : "cash";
    const handledBy =
      typeof e.handledBy === "string" && e.handledBy.trim()
        ? e.handledBy.trim()
        : undefined;
    const items = sanitizeSaleLineItemsForEntry(e.items, e.type, udhariPaymentId);
    const settlementFields = sanitizeEntrySettlementFields({
      type: e.type,
      mode,
      handledBy,
      changeGiven: e.changeGiven,
      changeGivenMode: e.changeGivenMode,
      changeReimburseMode: e.changeReimburseMode,
      personalUpi: e.personalUpi,
    });
    const accrualMonth = normalizeAccrualMonth(e.accrualMonth, e.type, entryDate);
    result.push({
      id: e.id,
      type: e.type,
      party: typeof e.party === "string" ? e.party : "",
      ...(typeof e.note === "string" && e.note ? { note: e.note } : {}),
      amount: e.amount,
      mode,
      ...(udhariPaymentId ? { udhariPaymentId } : {}),
      ...(items ? { items } : {}),
      ...(handledBy ? { handledBy } : {}),
      ...settlementFields,
      ...(accrualMonth ? { accrualMonth } : {}),
      createdAt:
        typeof e.createdAt === "string" && e.createdAt
          ? e.createdAt
          : new Date().toISOString(),
    });
  }
  return result;
}

function normalizeLeftoverAction(value: unknown): PouchLeftoverAction | undefined {
  return value === "owner" || value === "drawer" || value === "next-pouch"
    ? value
    : undefined;
}

function normalizeShortfallSource(value: unknown): PouchShortfallSource | undefined {
  return value === "drawer" || value === "upi" || value === "owner"
    ? value
    : undefined;
}

export function normalizePouchSettlements(
  raw: unknown
): Record<string, PouchSettlement> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result: Record<string, PouchSettlement> = {};
  for (const [key, item] of Object.entries(raw as Record<string, unknown>)) {
    if (!item || typeof item !== "object") continue;
    const s = item as Partial<PouchSettlement>;
    const yearMonth =
      typeof s.yearMonth === "string" && /^\d{4}-\d{2}$/.test(s.yearMonth.trim())
        ? s.yearMonth.trim()
        : /^\d{4}-\d{2}$/.test(key.trim())
          ? key.trim()
          : "";
    if (!yearMonth) continue;
    const settledDate =
      typeof s.settledDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s.settledDate.trim())
        ? s.settledDate.trim()
        : `${yearMonth}-01`;
    const rentAmount =
      typeof s.rentAmount === "number" && Number.isFinite(s.rentAmount) && s.rentAmount >= 0
        ? Math.round(s.rentAmount * 100) / 100
        : 0;
    const labourAmount =
      typeof s.labourAmount === "number" &&
      Number.isFinite(s.labourAmount) &&
      s.labourAmount >= 0
        ? Math.round(s.labourAmount * 100) / 100
        : 0;
    const otherAmount =
      typeof s.otherAmount === "number" && Number.isFinite(s.otherAmount) && s.otherAmount >= 0
        ? Math.round(s.otherAmount * 100) / 100
        : 0;
    const leftoverAction = normalizeLeftoverAction(s.leftoverAction);
    const shortfallSource = normalizeShortfallSource(s.shortfallSource);
    const note = typeof s.note === "string" && s.note.trim() ? s.note.trim() : undefined;
    result[yearMonth] = {
      yearMonth,
      settledDate,
      rentAmount,
      labourAmount,
      otherAmount,
      ...(leftoverAction ? { leftoverAction } : {}),
      ...(shortfallSource ? { shortfallSource } : {}),
      ...(note ? { note } : {}),
      createdAt:
        typeof s.createdAt === "string" && s.createdAt
          ? s.createdAt
          : new Date().toISOString(),
    };
  }
  return result;
}

export function normalizeStore(raw: unknown): LedgerStore | null {
  if (!raw || typeof raw !== "object") return null;
  const candidate = raw as Partial<LedgerStore>;
  if (candidate.version !== 1 || typeof candidate.days !== "object" || candidate.days === null) {
    return null;
  }

  const normalizedDays: LedgerStore["days"] = {};
  for (const [date, record] of Object.entries(candidate.days)) {
    if (!record || typeof record !== "object") continue;
    normalizedDays[date] = {
      date: record.date ?? date,
      entries: normalizeLedgerEntries(record.entries, date),
      openingCashOverride:
        typeof record.openingCashOverride === "number" &&
        Number.isFinite(record.openingCashOverride) &&
        record.openingCashOverride >= 0
          ? record.openingCashOverride
          : null,
      cashAdded:
        typeof record.cashAdded === "number" &&
        Number.isFinite(record.cashAdded) &&
        record.cashAdded >= 0
          ? record.cashAdded
          : 0,
      ...(record.cashAddedSource === "pocket" || record.cashAddedSource === "bank"
        ? { cashAddedSource: record.cashAddedSource }
        : {}),
      cashDeposited:
        typeof record.cashDeposited === "number" &&
        Number.isFinite(record.cashDeposited) &&
        record.cashDeposited >= 0
          ? record.cashDeposited
          : 0,
      ...(record.cashDepositedTarget === "owner" ||
      record.cashDepositedTarget === "bank" ||
      record.cashDepositedTarget === "reimburse"
        ? { cashDepositedTarget: record.cashDepositedTarget }
        : {}),
      ...(typeof record.pouchSaved === "number" &&
      Number.isFinite(record.pouchSaved) &&
      record.pouchSaved >= 0
        ? { pouchSaved: Math.round(record.pouchSaved * 100) / 100 }
        : {}),
      ...(Object.keys(normalizePouchHandedOver(record.pouchHandedOver)).length > 0
        ? { pouchHandedOver: normalizePouchHandedOver(record.pouchHandedOver) }
        : {}),
      actualCashCount:
        typeof record.actualCashCount === "number" &&
        Number.isFinite(record.actualCashCount) &&
        record.actualCashCount >= 0
          ? record.actualCashCount
          : null,
      note: typeof record.note === "string" ? record.note : undefined,
    };
  }

  const normalizedUpdatedAt =
    typeof candidate.updatedAt === "number" &&
    Number.isFinite(candidate.updatedAt) &&
    candidate.updatedAt > 0
      ? candidate.updatedAt
      : undefined;

  const products = normalizeProducts(candidate.products);
  const udhariOrders = normalizeUdhariOrders(candidate.udhariOrders);
  const udhariPayments = normalizeUdhariPayments(candidate.udhariPayments);
  const preOrders = normalizePreOrders(candidate.preOrders);

  const rawCustomers = Array.isArray(candidate.knownUdhariCustomers)
    ? candidate.knownUdhariCustomers.filter(
        (c): c is string => typeof c === "string" && c.trim().length > 0
      )
    : [];
  const knownUdhariCustomers = Array.from(
    new Set([
      ...rawCustomers.map((c) => c.trim()),
      ...udhariOrders.map((o) => o.customer),
      ...udhariPayments.map((p) => p.customer),
    ])
  );

  const pouchSettlements = normalizePouchSettlements(candidate.pouchSettlements);
  const partyChannels = normalizePartyChannels(candidate.partyChannels);
  const partyRates = normalizePartyRates(candidate.partyRates);
  const udhariBillCutoffs = normalizeUdhariBillCutoffs(candidate.udhariBillCutoffs);
  const udhariBillingCycles = normalizeUdhariBillingCycles(
    candidate.udhariBillingCycles
  );
  const profiles = normalizeProfiles(candidate.profiles);
  const pouchDailyTarget =
    typeof candidate.pouchDailyTarget === "number" &&
    Number.isFinite(candidate.pouchDailyTarget) &&
    candidate.pouchDailyTarget >= 0
      ? Math.round(candidate.pouchDailyTarget * 100) / 100
      : DEFAULT_POUCH_DAILY_TARGET;
  const pouchStartDate =
    typeof candidate.pouchStartDate === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(candidate.pouchStartDate.trim())
      ? candidate.pouchStartDate.trim()
      : DEFAULT_POUCH_START_DATE;

  return {
    version: 1,
    ...(normalizedUpdatedAt !== undefined ? { updatedAt: normalizedUpdatedAt } : {}),
    cashBoxMode:
      candidate.cashBoxMode === "daily-zero" ||
      candidate.cashBoxMode === "continuous" ||
      candidate.cashBoxMode === "monthly-reset"
        ? candidate.cashBoxMode
        : "continuous",
    pouchDailyTarget,
    pouchStartDate,
    pouchSettlements,
    knownIncomeParties: Array.isArray(candidate.knownIncomeParties)
      ? Array.from(new Set([...DEFAULT_INCOME_PARTIES, ...candidate.knownIncomeParties]))
      : [...DEFAULT_INCOME_PARTIES],
    knownExpenseLabels: Array.isArray(candidate.knownExpenseLabels)
      ? Array.from(new Set([...DEFAULT_EXPENSE_LABELS, ...candidate.knownExpenseLabels]))
      : [...DEFAULT_EXPENSE_LABELS],
    products,
    profiles,
    udhariOrders,
    udhariPayments,
    preOrders,
    knownUdhariCustomers,
    // Keep existing stores byte-identical when no override exists.
    ...(Object.keys(partyChannels).length > 0 ? { partyChannels } : {}),
    ...(Object.keys(partyRates).length > 0 ? { partyRates } : {}),
    ...(Object.keys(udhariBillCutoffs).length > 0
      ? { udhariBillCutoffs }
      : {}),
    ...(Object.keys(udhariBillingCycles).length > 0
      ? { udhariBillingCycles }
      : {}),
    days: normalizedDays,
  };
}

export function getStoreFreshness(store: LedgerStore): number {
  if (
    typeof store.updatedAt === "number" &&
    Number.isFinite(store.updatedAt) &&
    store.updatedAt > 0
  ) {
    return store.updatedAt;
  }

  let maxTs = 0;
  for (const day of Object.values(store.days)) {
    for (const entry of day.entries) {
      if (typeof entry.createdAt === "string") {
        const parsed = Date.parse(entry.createdAt);
        if (Number.isFinite(parsed) && parsed > maxTs) {
          maxTs = parsed;
        }
      }
    }
  }
  for (const order of store.udhariOrders ?? []) {
    const parsed = Date.parse(order.createdAt);
    if (Number.isFinite(parsed) && parsed > maxTs) {
      maxTs = parsed;
    }
  }
  for (const payment of store.udhariPayments ?? []) {
    const parsed = Date.parse(payment.createdAt);
    if (Number.isFinite(parsed) && parsed > maxTs) {
      maxTs = parsed;
    }
  }
  for (const preOrder of store.preOrders ?? []) {
    const parsed = Date.parse(preOrder.createdAt);
    if (Number.isFinite(parsed) && parsed > maxTs) {
      maxTs = parsed;
    }
  }
  for (const settlement of Object.values(store.pouchSettlements ?? {})) {
    const parsed = Date.parse(settlement.createdAt);
    if (Number.isFinite(parsed) && parsed > maxTs) {
      maxTs = parsed;
    }
  }
  return maxTs;
}

export function stampStore(store: LedgerStore, minPrevUpdatedAt = 0): LedgerStore {
  const nextTs = Math.max(Date.now(), (store.updatedAt ?? 0) + 1, minPrevUpdatedAt + 1);
  return {
    ...store,
    updatedAt: nextTs,
  };
}

export function readSyncMeta(): LedgerSyncMeta {
  if (typeof window === "undefined") {
    return { ...DEFAULT_SYNC_META };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_SYNC_KEY);
    if (!raw) return { ...DEFAULT_SYNC_META };
    const parsed = JSON.parse(raw) as Partial<LedgerSyncMeta>;
    return {
      dirty: Boolean(parsed?.dirty),
      lastAckedUpdatedAt:
        typeof parsed?.lastAckedUpdatedAt === "number" &&
        Number.isFinite(parsed.lastAckedUpdatedAt) &&
        parsed.lastAckedUpdatedAt >= 0
          ? parsed.lastAckedUpdatedAt
          : 0,
    };
  } catch {
    return { ...DEFAULT_SYNC_META };
  }
}

export function writeSyncMeta(meta: LedgerSyncMeta): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_SYNC_KEY, JSON.stringify(meta));
  } catch {
    // Ignore quota errors cleanly.
  }
}

export function loadLocalStoreRaw(): LedgerStore | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (!saved) return null;
    return normalizeStore(JSON.parse(saved));
  } catch {
    return null;
  }
}

export function loadStore(): LedgerStore {
  if (typeof window === "undefined") {
    return createSampleStore();
  }
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (!saved) {
      const sample = createSampleStore();
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sample));
      return sample;
    }
    const parsed = normalizeStore(JSON.parse(saved));
    return parsed ?? createSampleStore();
  } catch {
    return createSampleStore();
  }
}

export function loadDemoStoreRaw(): LedgerStore | null {
  if (typeof window === "undefined") return null;
  try {
    const saved = window.localStorage.getItem(DEMO_STORAGE_KEY);
    if (!saved) return null;
    return normalizeStore(JSON.parse(saved));
  } catch {
    return null;
  }
}

export function saveDemoStore(store: LedgerStore): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore quota errors cleanly.
  }
}

export function readDemoSessionMarker(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(DEMO_SESSION_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeDemoSessionMarker(active: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (active) {
      window.localStorage.setItem(DEMO_SESSION_KEY, "1");
    } else {
      window.localStorage.removeItem(DEMO_SESSION_KEY);
    }
  } catch {
    // Ignore storage quota issues cleanly.
  }
}

export function saveStore(store: LedgerStore, opts?: { dirty?: boolean }): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    if (opts?.dirty === true) {
      const prev = readSyncMeta();
      writeSyncMeta({
        dirty: true,
        lastAckedUpdatedAt: prev.lastAckedUpdatedAt,
      });
    } else if (opts?.dirty === false) {
      const prev = readSyncMeta();
      writeSyncMeta({
        dirty: false,
        lastAckedUpdatedAt: Math.max(prev.lastAckedUpdatedAt, getStoreFreshness(store)),
      });
    }
  } catch {
    // Ignore quota errors cleanly.
  }
}

export function resolveHydratedStore(
  serverStore: LedgerStore | null,
  localStore: LedgerStore | null,
  syncMeta: LedgerSyncMeta
): { store: LedgerStore; needsServerSync: boolean } {
  if (!serverStore && !localStore) {
    return { store: stampStore(createSampleStore()), needsServerSync: true };
  }
  if (!serverStore && localStore) {
    return { store: localStore, needsServerSync: true };
  }
  if (serverStore && !localStore) {
    return { store: serverStore, needsServerSync: false };
  }

  // Both exist
  const srv = serverStore!;
  const loc = localStore!;
  const serverFresh = getStoreFreshness(srv);
  const localFresh = getStoreFreshness(loc);

  if (localFresh > serverFresh) {
    return { store: loc, needsServerSync: true };
  }
  if (
    syncMeta.dirty &&
    localFresh >= serverFresh &&
    JSON.stringify(loc) !== JSON.stringify(srv)
  ) {
    return { store: loc, needsServerSync: true };
  }
  return { store: srv, needsServerSync: false };
}

export async function fetchServerStore(): Promise<LedgerStore | null> {
  try {
    const res = await fetch("/api/ledger", { cache: "no-store" });
    if (!res.ok) return null;
    const data = (await res.json()) as { store?: unknown };
    return normalizeStore(data?.store);
  } catch {
    return null;
  }
}

export type PersistServerResult =
  | { ok: true; updatedAt?: number }
  | { ok: false; conflict?: boolean; serverStore?: LedgerStore | null };

export async function persistServerStore(
  store: LedgerStore
): Promise<PersistServerResult> {
  try {
    const body = JSON.stringify({ store });
    const res = await fetch("/api/ledger", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body,
      keepalive: body.length < 60_000,
    });
    if (res.status === 409) {
      let serverStore: LedgerStore | null = null;
      try {
        const data = (await res.json()) as { store?: unknown };
        serverStore = normalizeStore(data?.store);
      } catch {
        serverStore = null;
      }
      return { ok: false, conflict: true, serverStore };
    }
    if (!res.ok) {
      return { ok: false };
    }
    let updatedAt: number | undefined;
    try {
      const data = (await res.json()) as { updatedAt?: unknown };
      if (typeof data?.updatedAt === "number" && Number.isFinite(data.updatedAt)) {
        updatedAt = data.updatedAt;
      }
    } catch {
      // Ignore parse failure on 200 OK.
    }
    return { ok: true, updatedAt };
  } catch {
    return { ok: false };
  }
}

export function flushServerStoreOnUnload(store: LedgerStore): void {
  const body = JSON.stringify({ store });
  if (
    typeof navigator !== "undefined" &&
    typeof navigator.sendBeacon === "function" &&
    body.length < 60_000
  ) {
    try {
      const queued = navigator.sendBeacon(
        "/api/ledger",
        new Blob([body], { type: "application/json" })
      );
      if (queued) return;
    } catch {
      // Fall through to keepalive fetch.
    }
  }
  if (typeof fetch === "function") {
    fetch("/api/ledger", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
      keepalive: body.length < 60_000,
    }).catch(() => {});
  }
}
