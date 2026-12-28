import { normalizeParsedIntent } from "@/lib/assistant/deepseek";
import {
  evaluateParsedIntent,
  resolveParty,
  resolveProduct,
  type EvaluateContext,
} from "@/lib/assistant/engine";
import { formatINR, shiftDate } from "@/lib/format";
import { normalizePartyKey } from "@/lib/party-channels";
import { computeUdhariCustomerSummaries } from "@/lib/udhari";
import type {
  AssistantCard,
  AssistantCardLine,
  AssistantEntryRef,
  AssistantMemory,
  AssistantRateUpdateOffer,
  AssistantRecentMessage,
  AssistantResponse,
  AssistantStatus,
  AssistantStoreSnapshot,
  ParsedIntent,
} from "@/lib/assistant/types";
import type {
  ProductItem,
  ProductUnit,
  UdhariOrder,
} from "@/types/ledger";
import type { SyncOperation } from "@/types/sync";

/* ------------------------------ Definitions ------------------------------ */

export interface AssistantToolDefinition {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export const ASSISTANT_TOOLS: AssistantToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "query_entries",
      description:
        "Search the live ledger (income & expense entries, Udhari orders, Udhari payments) for a date range. Returns exact paise-safe totals by type and mode plus itemized rows. Use for any question about entries by date, payment mode, entry type, party, product, or person.",
      parameters: {
        type: "object",
        properties: {
          dateFrom: {
            type: "string",
            description: "Start date YYYY-MM-DD (optional; usually use dateOffsetDays/period instead).",
          },
          dateTo: {
            type: "string",
            description: "End date YYYY-MM-DD (optional).",
          },
          dateOffsetDays: {
            type: "integer",
            description:
              "Shift TODAY: 0 = today, -1 = yesterday (kal), -2 = day before (parva). Default 0.",
          },
          period: {
            type: "string",
            enum: ["day", "week", "month"],
            description:
              "day (default, single anchor date), week (last 7 days ending at anchor), month (month-to-date through anchor).",
          },
          paymentMode: {
            type: "string",
            enum: ["cash", "upi", "udhari", "all"],
            description: "Filter by payment mode. Default all.",
          },
          entryType: {
            type: "string",
            enum: ["income", "expense", "udhari_order", "udhari_payment", "all"],
            description: "Filter by row kind. Default all.",
          },
          party: {
            type: "string",
            description: "Customer, shop, or vendor name.",
          },
          product: {
            type: "string",
            description: "Product name (filters entries/orders containing that product).",
          },
          handledBy: {
            type: "string",
            description: "Person/profile name or id who handled the entry.",
          },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_day_summary",
      description:
        "Deterministic summary from the accounting engine: whole-shop day cash/UPI summary (with pouch closing cash / todayOpeningCash), a party summary, product sales, or expense summary. Returns exact card lines, totals, and reply.",
      parameters: {
        type: "object",
        properties: {
          dateOffsetDays: {
            type: "integer",
            description: "0 = today (default), -1 = yesterday, etc.",
          },
          explicitDate: {
            type: "string",
            description: "YYYY-MM-DD only when the user names a specific calendar date.",
          },
          period: {
            type: "string",
            enum: ["day", "week", "month"],
            description: "Query window. Default day.",
          },
          party: {
            type: "string",
            description: "Customer/shop/vendor when asking about a specific party.",
          },
          product: {
            type: "string",
            description: "Product name when asking about a specific product's sales.",
          },
          focus: {
            type: "string",
            enum: ["day", "party", "product", "expense"],
            description:
              "day = whole-shop cash/UPI summary; party = party summary; product = product sales; expense = expense summary.",
          },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_udhari_balance",
      description:
        "Exact pending Udhari balances from the deterministic engine. Pass party for one customer (also returns their open orders: product, quantity, unit, remaining amount, date); omit party for all pending customers.",
      parameters: {
        type: "object",
        properties: {
          party: {
            type: "string",
            description: "Customer name (optional).",
          },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_party_rates",
      description:
        "Look up saved/default/last-used rates for a party (or catalog default rates when no party is given).",
      parameters: {
        type: "object",
        properties: {
          party: {
            type: "string",
            description: "Customer/shop name (optional).",
          },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "add_product",
      description:
        "Add a new product to the catalog. Use ONLY when the user asks to add a new product. If the product already exists, returns it with alreadyExists: true and does not duplicate it.",
      parameters: {
        type: "object",
        properties: {
          name: {
            type: "string",
            description: "Product name to add (required).",
          },
          marathiName: {
            type: "string",
            description: "Marathi name, if known.",
          },
          defaultUnit: {
            type: "string",
            enum: ["pkt", "pc", "kg"],
            description: "Default selling unit. Defaults to pc.",
          },
          allowedUnits: {
            type: "array",
            items: { type: "string", enum: ["pkt", "pc", "kg"] },
            description: "Units this product can be sold in.",
          },
          defaultRate: {
            type: "number",
            description:
              "Default rate per defaultUnit in rupees — include only when the user stated it.",
          },
        },
        required: ["name"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "log_sale",
      description:
        "Log a Cash/UPI sale (intent cash_sale) or a Udhari credit order (intent udhari_order). The deterministic engine resolves products, saved/default rates, totals, payment mode habit, and backdate guards.",
      parameters: {
        type: "object",
        properties: {
          intent: {
            type: "string",
            enum: ["cash_sale", "udhari_order"],
            description:
              "cash_sale for a Cash/UPI sale; udhari_order for a credit (Udhari) order.",
          },
          party: { type: "string", description: "Customer/shop name." },
          items: {
            type: "array",
            items: {
              type: "object",
              properties: {
                product: { type: "string", description: "Product name as spoken." },
                quantity: { type: "number", description: "Quantity (copy the user's number)." },
                unit: { type: "string", enum: ["pkt", "pc", "kg"] },
                rateOverride: {
                  type: "number",
                  description: "One-off rate ONLY when the user explicitly stated it.",
                },
              },
              required: ["product", "quantity"],
            },
          },
          paymentMode: {
            type: "string",
            enum: ["cash", "upi", "udhari"],
            description:
              "Include ONLY when the user explicitly said Cash, UPI, or Udhari; otherwise omit or pass null.",
          },
          dateOffsetDays: {
            type: "integer",
            description: "0 = today (default), -1 = yesterday, etc.",
          },
          explicitDate: {
            type: "string",
            description: "YYYY-MM-DD only when the user names a specific date.",
          },
          deliveryCharge: { type: "number" },
          totalAmount: {
            type: "number",
            description: "Explicit rupee total only when spoken.",
          },
          note: { type: "string" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "log_udhari_payment",
      description:
        "Record an Udhari payment/settlement from a customer. The engine resolves pending balance, FIFO order allocation, and asks to confirm Cash/UPI when needed.",
      parameters: {
        type: "object",
        properties: {
          party: { type: "string", description: "Customer name." },
          totalAmount: {
            type: "number",
            description:
              "Explicit rupee amount received — only when spoken. Never estimate or compute a balance.",
          },
          settleFull: {
            type: "boolean",
            description: "True when the customer settled ALL their pending Udhari.",
          },
          udhariProduct: {
            type: "string",
            description: "Product name for a product-wise settlement.",
          },
          udhariQuantity: {
            type: "number",
            description:
              "Product COUNT for a product-wise settlement (never rupees).",
          },
          paymentMode: {
            type: "string",
            enum: ["cash", "upi"],
            description:
              "Include ONLY when the user explicitly said Cash or UPI; otherwise omit or pass null.",
          },
          udhariPayments: {
            type: "array",
            description: "Use ONLY when 2+ customers settle Udhari in one message.",
            items: {
              type: "object",
              properties: {
                party: { type: "string" },
                totalAmount: { type: "number" },
                settleFull: { type: "boolean" },
                product: { type: "string" },
                quantity: { type: "number" },
                paymentMode: { type: "string", enum: ["cash", "upi"] },
              },
            },
          },
          dateOffsetDays: { type: "integer" },
          explicitDate: { type: "string" },
          note: { type: "string" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "log_expense",
      description:
        "Log a business expense (single Cash/UPI payment or split parts). For baki/remaining parts use the literal string \"remainder\"; never compute remainders yourself.",
      parameters: {
        type: "object",
        properties: {
          party: { type: "string", description: "Vendor/label name." },
          totalAmount: {
            type: "number",
            description: "Total bill amount when stated or needed for a remainder split.",
          },
          paymentMode: {
            type: "string",
            enum: ["cash", "upi"],
            description:
              "Include ONLY when the user explicitly said Cash or UPI; otherwise omit or pass null.",
          },
          expenseParts: {
            type: "array",
            items: {
              type: "object",
              properties: {
                amount: {
                  type: ["number", "string"],
                  description:
                    "Rupee amount, or the literal string \"remainder\" for the baki/remaining part.",
                },
                mode: { type: "string", enum: ["cash", "upi"] },
                by: {
                  type: "string",
                  description: "Person who paid, if named.",
                },
                personalUpi: {
                  type: "boolean",
                  description: "True when paid from a person's own GPay/UPI.",
                },
                directFromPouch: {
                  type: "boolean",
                  description: "True when paid directly from the cash box/pouch.",
                },
                note: { type: "string" },
              },
              required: ["amount", "mode"],
            },
          },
          dateOffsetDays: { type: "integer" },
          explicitDate: { type: "string" },
          note: { type: "string" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "patch_entry",
      description:
        "Correct an existing recent entry/order/payment (rate, quantity, amount, mode, move to udhari/cash, person attribution, or undo). Do NOT use after the user just undid an entry and is re-logging a corrected value — use log_sale/log_expense/log_udhari_payment for that.",
      parameters: {
        type: "object",
        properties: {
          patch: {
            type: "object",
            properties: {
              field: {
                type: "string",
                enum: [
                  "rate",
                  "quantity",
                  "amount",
                  "mode",
                  "move_to_udhari",
                  "move_to_cash",
                  "by",
                  "undo",
                ],
              },
              product: {
                type: "string",
                description: "Product name when the entry has multiple products.",
              },
              value: {
                type: ["number", "string"],
                description:
                  "New value (number, or string like \"cash\"/\"upi\"/person name).",
              },
              partIndex: {
                type: "integer",
                description: "Zero-based split part index when editing one expense row.",
              },
              targetEntryId: {
                type: "string",
                description: "Exact entry/order/payment id from recent ledger context.",
              },
              targetParty: {
                type: "string",
                description: "Party/vendor named in the correction.",
              },
            },
            required: ["field"],
          },
          party: { type: "string" },
          dateOffsetDays: { type: "integer" },
          explicitDate: { type: "string" },
        },
        required: ["patch"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "save_memory",
      description:
        "Save a lasting preference or fact the user explicitly asks you to remember. NEVER use for products or transactions.",
      parameters: {
        type: "object",
        properties: {
          note: {
            type: "string",
            description: "The preference/fact to remember.",
          },
        },
        required: ["note"],
      },
    },
  },
];

/* --------------------------------- State --------------------------------- */

export interface CreateAssistantToolStateInput {
  today: string;
  snapshot: AssistantStoreSnapshot;
  demoMode?: boolean;
  operatorProfileId?: string;
  operatorName?: string;
  recentMessages?: AssistantRecentMessage[];
  persistMemory?: (note: string) => Promise<AssistantMemory | null>;
  now?: () => Date;
  idFactory?: (prefix: string) => string;
}

export interface AssistantToolState {
  today: string;
  /** Request-scoped working snapshot; mutations chain across tool calls. */
  snapshot: AssistantStoreSnapshot;
  demoMode: boolean;
  operatorProfileId?: string;
  operatorName?: string;
  recentMessages?: AssistantRecentMessage[];
  persistMemory?: (note: string) => Promise<AssistantMemory | null>;
  now?: () => Date;
  idFactory?: (prefix: string) => string;
  ops: SyncOperation[];
  entryRefs: AssistantEntryRef[];
  lastCard?: AssistantCard;
  lastStatus?: AssistantStatus;
  pendingDraft?: ParsedIntent;
  rateUpdateOffer?: AssistantRateUpdateOffer;
  memoryAdded?: AssistantMemory;
  hasWriteTool: boolean;
  hasReadTool: boolean;
  lastWriteResponse?: AssistantResponse;
  lastToolReply?: string;
  localIdCounter: number;
}

/**
 * Shallow-clone every collection the tools can touch so tool side effects
 * never mutate the caller's snapshot.
 */
export function cloneAssistantSnapshot(
  snapshot: AssistantStoreSnapshot
): AssistantStoreSnapshot {
  const src = snapshot ?? {};
  return {
    ...src,
    products: (src.products ?? []).map((product) => ({
      ...product,
      allowedUnits: [...(product.allowedUnits ?? [])],
    })),
    partyRates: src.partyRates ? { ...src.partyRates } : {},
    partyChannels: src.partyChannels ? { ...src.partyChannels } : {},
    profiles: (src.profiles ?? []).map((profile) => ({ ...profile })),
    knownIncomeParties: [...(src.knownIncomeParties ?? [])],
    knownExpenseLabels: [...(src.knownExpenseLabels ?? [])],
    knownUdhariCustomers: [...(src.knownUdhariCustomers ?? [])],
    recentEntries: (src.recentEntries ?? []).map((item) => ({
      date: item.date,
      entry: {
        ...item.entry,
        ...(Array.isArray(item.entry?.items)
          ? { items: item.entry.items.map((line) => ({ ...line })) }
          : {}),
      },
    })),
    udhariOrders: (src.udhariOrders ?? []).map((order) => ({ ...order })),
    udhariPayments: (src.udhariPayments ?? []).map((payment) => ({ ...payment })),
    reconciliations: (src.reconciliations ?? []).map((item) => ({ ...item })),
    memories: (src.memories ?? []).map((memory) => ({ ...memory })),
  };
}

export function createAssistantToolState(
  input: CreateAssistantToolStateInput
): AssistantToolState {
  return {
    today: input.today,
    snapshot: cloneAssistantSnapshot(input.snapshot),
    demoMode: input.demoMode === true,
    ...(input.operatorProfileId
      ? { operatorProfileId: input.operatorProfileId }
      : {}),
    ...(input.operatorName ? { operatorName: input.operatorName } : {}),
    ...(input.recentMessages ? { recentMessages: input.recentMessages } : {}),
    ...(input.persistMemory ? { persistMemory: input.persistMemory } : {}),
    ...(input.now ? { now: input.now } : {}),
    ...(input.idFactory ? { idFactory: input.idFactory } : {}),
    ops: [],
    entryRefs: [],
    hasWriteTool: false,
    hasReadTool: false,
    localIdCounter: 0,
  };
}

/* -------------------------------- Helpers -------------------------------- */

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function cleanString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function toFiniteNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value.replace(/[₹,\s]/g, ""));
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ms = Date.UTC(year, month - 1, day);
  const check = new Date(ms);
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

function toProductUnit(value: unknown): ProductUnit | undefined {
  return value === "pkt" || value === "pc" || value === "kg" ? value : undefined;
}

function roundToPaise(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function paiseToRupees(paise: number): number {
  const value = paise / 100;
  return Object.is(value, -0) ? 0 : value;
}

function nowMsOf(state: AssistantToolState): number {
  const ms = state.now ? state.now().getTime() : Date.now();
  return Number.isFinite(ms) && ms > 0 ? ms : 1;
}

function nextIdOf(state: AssistantToolState, prefix: string): string {
  if (state.idFactory) return state.idFactory(prefix);
  state.localIdCounter += 1;
  const uuid =
    typeof globalThis.crypto?.randomUUID === "function"
      ? globalThis.crypto.randomUUID().slice(0, 8)
      : `${nowMsOf(state).toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  return `${prefix}-${uuid}-${state.localIdCounter}`;
}

function buildEvalContext(state: AssistantToolState): EvaluateContext {
  return {
    today: state.today,
    snapshot: state.snapshot,
    ...(state.operatorProfileId
      ? { operatorProfileId: state.operatorProfileId }
      : {}),
    ...(state.operatorName ? { operatorName: state.operatorName } : {}),
    ...(state.recentMessages ? { recentMessages: state.recentMessages } : {}),
    ...(state.now ? { now: state.now } : {}),
    ...(state.idFactory ? { idFactory: state.idFactory } : {}),
  };
}

function profileNameFor(
  id: string | undefined,
  snapshot: AssistantStoreSnapshot
): string | undefined {
  if (!id) return undefined;
  const profile = (snapshot.profiles ?? []).find((item) => item.id === id);
  return profile ? profile.name : id;
}

/* ------------------------- Working snapshot updates ----------------------- */

function applyOpsToWorkingSnapshot(
  snapshot: AssistantStoreSnapshot,
  ops: SyncOperation[]
): void {
  for (const op of ops) {
    if (!op) continue;
    switch (op.kind) {
      case "upsert_product": {
        const products = [...(snapshot.products ?? [])];
        const index = products.findIndex((item) => item.id === op.product.id);
        if (index >= 0) products[index] = op.product;
        else products.push(op.product);
        snapshot.products = products;
        break;
      }
      case "upsert_entry": {
        const entries = [...(snapshot.recentEntries ?? [])];
        const index = entries.findIndex(
          (item) => item?.entry?.id === op.entry.id
        );
        const next = { date: op.date, entry: op.entry };
        if (index >= 0) entries[index] = next;
        else entries.push(next);
        snapshot.recentEntries = entries;
        break;
      }
      case "delete_entry": {
        snapshot.recentEntries = (snapshot.recentEntries ?? []).filter(
          (item) => item?.entry?.id !== op.id
        );
        break;
      }
      case "upsert_udhari_order": {
        const orders = [...(snapshot.udhariOrders ?? [])];
        const index = orders.findIndex((item) => item.id === op.order.id);
        if (index >= 0) orders[index] = op.order;
        else orders.push(op.order);
        snapshot.udhariOrders = orders;
        break;
      }
      case "delete_udhari_order": {
        snapshot.udhariOrders = (snapshot.udhariOrders ?? []).filter(
          (item) => item.id !== op.id
        );
        break;
      }
      case "upsert_udhari_payment": {
        const payments = [...(snapshot.udhariPayments ?? [])];
        const index = payments.findIndex((item) => item.id === op.payment.id);
        if (index >= 0) payments[index] = op.payment;
        else payments.push(op.payment);
        snapshot.udhariPayments = payments;
        const entries = [...(snapshot.recentEntries ?? [])];
        const entryIndex = entries.findIndex(
          (item) => item?.entry?.id === op.linkedEntry.id
        );
        const nextEntry = { date: op.payment.date, entry: op.linkedEntry };
        if (entryIndex >= 0) entries[entryIndex] = nextEntry;
        else entries.push(nextEntry);
        snapshot.recentEntries = entries;
        break;
      }
      case "delete_udhari_payment": {
        snapshot.udhariPayments = (snapshot.udhariPayments ?? []).filter(
          (item) => item.id !== op.paymentId
        );
        const entryIds = new Set(op.ledgerEntryIds ?? []);
        snapshot.recentEntries = (snapshot.recentEntries ?? []).filter(
          (item) => {
            const entry = item?.entry;
            if (!entry) return false;
            if (entry.id === op.paymentId) return false;
            if (entry.udhariPaymentId === op.paymentId) return false;
            if (entryIds.has(entry.id)) return false;
            return true;
          }
        );
        break;
      }
      default:
        break;
    }
  }
}

/* ------------------------------ query_entries ----------------------------- */

const MAX_QUERY_ROWS = 30;

type QueryRowKind = "income" | "expense" | "udhari_order" | "udhari_payment";
type QueryRowMode = "cash" | "upi" | "udhari";

interface QueryRowItem {
  productName: string;
  quantity: number;
  unit: string;
  unitRate: number;
  amount: number;
}

interface QueryRow {
  id: string;
  date: string;
  kind: QueryRowKind;
  party: string;
  amount: number;
  mode: QueryRowMode;
  items?: QueryRowItem[];
  handledBy?: string;
  note?: string;
}

interface DatedQueryRow {
  row: QueryRow;
  amountPaise: number;
  createdAt: string;
}

function resolveQueryEntriesDateRange(
  args: Record<string, unknown>,
  today: string
): { dateFrom: string; dateTo: string } {
  const offsetRaw = toFiniteNumber(args.dateOffsetDays);
  const offset = offsetRaw !== undefined ? Math.trunc(offsetRaw) : 0;
  const anchor = isValidIsoDate(today) ? shiftDate(today, offset) : today;
  const period =
    args.period === "week" || args.period === "month" ? args.period : "day";
  const explicitFromRaw = cleanString(args.dateFrom);
  const explicitToRaw = cleanString(args.dateTo);
  const explicitFrom =
    explicitFromRaw && isValidIsoDate(explicitFromRaw)
      ? explicitFromRaw
      : undefined;
  const explicitTo =
    explicitToRaw && isValidIsoDate(explicitToRaw) ? explicitToRaw : undefined;

  let dateFrom: string;
  let dateTo: string;

  if (explicitFrom && explicitTo) {
    dateFrom = explicitFrom;
    dateTo = explicitTo;
  } else if (explicitFrom) {
    dateFrom = explicitFrom;
    dateTo = explicitFrom < anchor ? anchor : explicitFrom;
  } else if (explicitTo) {
    dateFrom = explicitTo;
    dateTo = explicitTo;
  } else if (period === "week") {
    dateFrom = shiftDate(anchor, -6);
    dateTo = anchor;
  } else if (period === "month") {
    dateFrom = `${anchor.slice(0, 7)}-01`;
    dateTo = anchor;
  } else {
    dateFrom = anchor;
    dateTo = anchor;
  }

  if (dateFrom > dateTo) {
    const tmp = dateFrom;
    dateFrom = dateTo;
    dateTo = tmp;
  }
  return { dateFrom, dateTo };
}

async function toolQueryEntries(
  state: AssistantToolState,
  args: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const snapshot = state.snapshot;
  const { dateFrom, dateTo } = resolveQueryEntriesDateRange(args, state.today);

  const paymentModeArg = args.paymentMode;
  const paymentModeFilter: QueryRowMode | "all" =
    paymentModeArg === "cash" ||
    paymentModeArg === "upi" ||
    paymentModeArg === "udhari"
      ? paymentModeArg
      : "all";

  const entryTypeArg = args.entryType;
  const entryTypeFilter: QueryRowKind | "all" =
    entryTypeArg === "income" ||
    entryTypeArg === "expense" ||
    entryTypeArg === "udhari_order" ||
    entryTypeArg === "udhari_payment"
      ? entryTypeArg
      : "all";

  // Party filter: resolveParty + case-insensitive substring fallback.
  const partyRaw = cleanString(args.party);
  const partyResolved = partyRaw ? resolveParty(partyRaw, snapshot) : null;
  const partyRawLower = partyRaw?.toLowerCase();
  const partyResolvedLower = partyResolved?.toLowerCase();
  const partyMatches = (party: string): boolean => {
    if (!partyRawLower) return true;
    const lower = party.trim().toLowerCase();
    if (!lower) return false;
    if (partyResolvedLower && lower === partyResolvedLower) return true;
    if (lower === partyRawLower) return true;
    if (lower.includes(partyRawLower)) return true;
    if (partyResolvedLower && lower.includes(partyResolvedLower)) return true;
    if (partyRawLower.length >= 3 && partyRawLower.includes(lower)) return true;
    if (
      partyResolvedLower &&
      partyResolvedLower.length >= 3 &&
      partyResolvedLower.includes(lower)
    ) {
      return true;
    }
    return false;
  };

  // Product filter: resolveProduct + substring fallback.
  const products = snapshot.products ?? [];
  const productRaw = cleanString(args.product);
  const productTarget = productRaw ? resolveProduct(productRaw, products) : null;
  const productRawLower = productRaw?.toLowerCase();
  const productMatchesLine = (
    productId: string | undefined,
    productName: string | undefined
  ): boolean => {
    if (!productRawLower) return true;
    const nameLower = (productName ?? "").trim().toLowerCase();
    const idLower = (productId ?? "").trim().toLowerCase();
    if (productTarget) {
      const targetIdLower = productTarget.id.trim().toLowerCase();
      const targetNameLower = productTarget.name.trim().toLowerCase();
      if (idLower && (idLower === targetIdLower || idLower === targetNameLower)) {
        return true;
      }
      if (nameLower && nameLower === targetNameLower) return true;
      if (productName) {
        const resolvedLine = resolveProduct(productName, products);
        if (resolvedLine && resolvedLine.id === productTarget.id) return true;
      }
    }
    if (nameLower) {
      if (nameLower.length >= 2 && nameLower.includes(productRawLower)) {
        return true;
      }
      if (nameLower.length >= 3 && productRawLower.includes(nameLower)) {
        return true;
      }
    }
    if (idLower) {
      if (idLower === productRawLower) return true;
      if (
        productRawLower.length >= 3 &&
        idLower.includes(productRawLower)
      ) {
        return true;
      }
    }
    return false;
  };

  // handledBy filter: match profile id or name.
  const handledByRaw = cleanString(args.handledBy)?.toLowerCase();
  const profiles = snapshot.profiles ?? [];
  const handledIds = new Set<string>();
  if (handledByRaw) {
    for (const profile of profiles) {
      if (
        profile.id.trim().toLowerCase() === handledByRaw ||
        profile.name.trim().toLowerCase() === handledByRaw
      ) {
        handledIds.add(profile.id.trim().toLowerCase());
      }
    }
    handledIds.add(handledByRaw);
  }
  const handledMatches = (handledBy: string | undefined): boolean => {
    if (!handledByRaw) return true;
    if (!handledBy) return false;
    const lower = handledBy.trim().toLowerCase();
    if (handledIds.has(lower)) return true;
    const profile = profiles.find(
      (item) => item.id.trim().toLowerCase() === lower
    );
    if (profile && profile.name.trim().toLowerCase() === handledByRaw) {
      return true;
    }
    return false;
  };

  const payments = snapshot.udhariPayments ?? [];
  const paymentIds = new Set<string>();
  const paymentLedgerIds = new Set<string>();
  for (const payment of payments) {
    if (!payment) continue;
    if (typeof payment.id === "string") paymentIds.add(payment.id);
    if (typeof payment.ledgerEntryId === "string") {
      paymentLedgerIds.add(payment.ledgerEntryId);
    }
  }

  const datedRows: DatedQueryRow[] = [];

  for (const item of snapshot.recentEntries ?? []) {
    if (!item || !item.entry) continue;
    const entry = item.entry;
    if (typeof entry.id !== "string" || !entry.id.trim()) continue;
    const date = isValidIsoDate(item.date)
      ? item.date
      : typeof entry.createdAt === "string" &&
          isValidIsoDate(entry.createdAt.slice(0, 10))
        ? entry.createdAt.slice(0, 10)
        : "";
    if (!date || date < dateFrom || date > dateTo) continue;
    // Linked Udhari-payment ledger rows are represented by `udhariPayments`
    // below (when present) so they are never double-counted.
    if (
      entry.udhariPaymentId &&
      (paymentIds.has(entry.udhariPaymentId) || paymentLedgerIds.has(entry.id))
    ) {
      continue;
    }
    const kind: QueryRowKind = entry.type === "expense" ? "expense" : "income";
    const mode: QueryRowMode = entry.mode === "upi" ? "upi" : "cash";
    if (paymentModeFilter !== "all" && mode !== paymentModeFilter) continue;
    if (entryTypeFilter !== "all" && kind !== entryTypeFilter) continue;
    const party =
      (typeof entry.party === "string" ? entry.party.trim() : "") || "Walk-in";
    if (!partyMatches(party)) continue;
    if (productRawLower) {
      const lines = Array.isArray(entry.items) ? entry.items : [];
      if (
        !lines.some(
          (line) => line && productMatchesLine(line.productId, line.productName)
        )
      ) {
        continue;
      }
    }
    if (!handledMatches(entry.handledBy)) continue;

    const amountValue =
      typeof entry.amount === "number" && Number.isFinite(entry.amount)
        ? entry.amount
        : 0;
    const amountPaise = Math.round(amountValue * 100);
    const mappedItems =
      Array.isArray(entry.items) && entry.items.length > 0
        ? entry.items
            .filter((line) => line && typeof line.productName === "string")
            .map((line) => ({
              productName: line.productName,
              quantity: line.quantity,
              unit: line.unit,
              unitRate: line.unitRate,
              amount: line.amount,
            }))
        : undefined;
    const row: QueryRow = {
      id: entry.id,
      date,
      kind,
      party,
      amount: paiseToRupees(amountPaise),
      mode,
      ...(mappedItems && mappedItems.length > 0 ? { items: mappedItems } : {}),
      ...(entry.handledBy
        ? { handledBy: profileNameFor(entry.handledBy, snapshot) }
        : {}),
      ...(typeof entry.note === "string" && entry.note.trim()
        ? { note: entry.note.trim() }
        : {}),
    };
    datedRows.push({
      row,
      amountPaise,
      createdAt: typeof entry.createdAt === "string" ? entry.createdAt : "",
    });
  }

  for (const order of snapshot.udhariOrders ?? []) {
    if (!order) continue;
    const date = isValidIsoDate(order.date) ? order.date : "";
    if (!date || date < dateFrom || date > dateTo) continue;
    if (paymentModeFilter !== "all" && paymentModeFilter !== "udhari") continue;
    if (entryTypeFilter !== "all" && entryTypeFilter !== "udhari_order") {
      continue;
    }
    const party =
      (typeof order.customer === "string" ? order.customer.trim() : "") ||
      "Walk-in";
    if (!partyMatches(party)) continue;
    if (productRawLower && !productMatchesLine(order.productId, order.productName)) {
      continue;
    }
    if (handledByRaw) continue;
    const amountValue =
      typeof order.amount === "number" && Number.isFinite(order.amount)
        ? order.amount
        : 0;
    const amountPaise = Math.round(amountValue * 100);
    datedRows.push({
      row: {
        id: order.id,
        date,
        kind: "udhari_order",
        party,
        amount: paiseToRupees(amountPaise),
        mode: "udhari",
        items: [
          {
            productName: order.productName,
            quantity: order.quantity,
            unit: order.unit,
            unitRate: order.unitRate,
            amount: order.amount,
          },
        ],
        ...(typeof order.note === "string" && order.note.trim()
          ? { note: order.note.trim() }
          : {}),
      },
      amountPaise,
      createdAt: typeof order.createdAt === "string" ? order.createdAt : "",
    });
  }

  for (const payment of payments) {
    if (!payment) continue;
    const date = isValidIsoDate(payment.date) ? payment.date : "";
    if (!date || date < dateFrom || date > dateTo) continue;
    const mode: QueryRowMode = payment.mode === "upi" ? "upi" : "cash";
    if (paymentModeFilter !== "all" && mode !== paymentModeFilter) continue;
    if (entryTypeFilter !== "all" && entryTypeFilter !== "udhari_payment") {
      continue;
    }
    const party =
      (typeof payment.customer === "string" ? payment.customer.trim() : "") ||
      "Walk-in";
    if (!partyMatches(party)) continue;
    if (productRawLower) continue;
    const linkedEntry = (snapshot.recentEntries ?? []).find(
      (item) =>
        item?.entry &&
        (item.entry.udhariPaymentId === payment.id ||
          item.entry.id === payment.ledgerEntryId)
    )?.entry;
    if (!handledMatches(linkedEntry?.handledBy)) continue;
    const amountValue =
      typeof payment.amount === "number" && Number.isFinite(payment.amount)
        ? payment.amount
        : 0;
    const amountPaise = Math.round(amountValue * 100);
    const handledByDisplay = profileNameFor(linkedEntry?.handledBy, snapshot);
    datedRows.push({
      row: {
        id: payment.id,
        date,
        kind: "udhari_payment",
        party,
        amount: paiseToRupees(amountPaise),
        mode,
        ...(handledByDisplay ? { handledBy: handledByDisplay } : {}),
        ...(typeof payment.note === "string" && payment.note.trim()
          ? { note: payment.note.trim() }
          : {}),
      },
      amountPaise,
      createdAt:
        typeof payment.createdAt === "string" ? payment.createdAt : "",
    });
  }

  datedRows.sort((a, b) => {
    if (a.row.date !== b.row.date) return a.row.date < b.row.date ? 1 : -1;
    if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
    if (a.row.id === b.row.id) return 0;
    return a.row.id < b.row.id ? 1 : -1;
  });

  const byTypePaise = {
    income: 0,
    expense: 0,
    udhariOrders: 0,
    udhariPayments: 0,
  };
  const byModePaise = { cash: 0, upi: 0, udhari: 0 };
  let totalPaise = 0;

  for (const dated of datedRows) {
    totalPaise += dated.amountPaise;
    if (dated.row.kind === "income") byTypePaise.income += dated.amountPaise;
    else if (dated.row.kind === "expense") {
      byTypePaise.expense += dated.amountPaise;
    } else if (dated.row.kind === "udhari_order") {
      byTypePaise.udhariOrders += dated.amountPaise;
    } else {
      byTypePaise.udhariPayments += dated.amountPaise;
    }
    byModePaise[dated.row.mode] += dated.amountPaise;
  }

  const truncated = datedRows.length > MAX_QUERY_ROWS;
  const entries = datedRows.slice(0, MAX_QUERY_ROWS).map((item) => item.row);
  const totalAmount = paiseToRupees(totalPaise);
  state.lastToolReply = `Found ${datedRows.length} matching ${
    datedRows.length === 1 ? "entry" : "entries"
  } totaling ${formatINR(totalAmount)} (${dateFrom}${
    dateFrom === dateTo ? "" : ` to ${dateTo}`
  }).`;

  return {
    dateFrom,
    dateTo,
    count: datedRows.length,
    totalAmount,
    byType: {
      income: paiseToRupees(byTypePaise.income),
      expense: paiseToRupees(byTypePaise.expense),
      udhariOrders: paiseToRupees(byTypePaise.udhariOrders),
      udhariPayments: paiseToRupees(byTypePaise.udhariPayments),
    },
    byMode: {
      cash: paiseToRupees(byModePaise.cash),
      upi: paiseToRupees(byModePaise.upi),
      udhari: paiseToRupees(byModePaise.udhari),
    },
    truncated,
    entries,
  };
}

/* ------------------------------ Read tools ------------------------------- */

async function toolGetDaySummary(
  state: AssistantToolState,
  args: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const offsetRaw = toFiniteNumber(args.dateOffsetDays);
  const dateOffsetDays =
    offsetRaw !== undefined ? Math.trunc(offsetRaw) : undefined;
  const explicitDateRaw = cleanString(args.explicitDate);
  const explicitDate =
    explicitDateRaw && isValidIsoDate(explicitDateRaw)
      ? explicitDateRaw
      : undefined;
  const period =
    args.period === "week" || args.period === "month" || args.period === "day"
      ? args.period
      : "day";
  const party = cleanString(args.party);
  const product = cleanString(args.product);
  const focus =
    args.focus === "day" ||
    args.focus === "party" ||
    args.focus === "product" ||
    args.focus === "expense"
      ? args.focus
      : undefined;

  let queryType: NonNullable<ParsedIntent["queryType"]>;
  if (focus === "party") queryType = "party_summary";
  else if (focus === "product") queryType = "product_sales";
  else if (focus === "expense") queryType = "expense_summary";
  else if (product && !party) queryType = "product_sales";
  else queryType = "today_summary";

  const parsed: ParsedIntent = {
    intent: "query",
    paymentMode: null,
    queryType,
    queryPeriod: period,
    ...(dateOffsetDays !== undefined ? { dateOffsetDays } : {}),
    ...(explicitDate ? { explicitDate } : {}),
    ...(party ? { party } : {}),
    ...(product ? { queryProduct: product } : {}),
  };
  const res = evaluateParsedIntent(parsed, buildEvalContext(state));
  state.lastToolReply = res.reply;
  const card = res.card;

  return {
    ok: true,
    queryType,
    date: card?.date ?? explicitDate ?? state.today,
    reply: res.reply,
    ...(card?.title ? { title: card.title } : {}),
    ...(card?.subtitle ? { subtitle: card.subtitle } : {}),
    ...(card?.party ? { party: card.party } : {}),
    ...(card?.badge ? { badge: card.badge } : {}),
    lines: card?.lines ?? [],
    ...(typeof card?.totalAmount === "number"
      ? { totalAmount: card.totalAmount }
      : {}),
    ...(card?.totalTone ? { totalTone: card.totalTone } : {}),
    ...(card?.warning ? { warning: card.warning } : {}),
  };
}

interface OpenOrderSummary {
  orderId: string;
  product: string;
  quantity: number;
  unit: ProductUnit;
  remaining: number;
  date: string;
}

function openOrdersForParty(
  state: AssistantToolState,
  party: string
): OpenOrderSummary[] {
  const summaries = computeUdhariCustomerSummaries(
    state.snapshot.udhariOrders ?? [],
    state.snapshot.udhariPayments ?? [],
    state.today
  );
  const key = normalizePartyKey(party);
  const summary = summaries.find((item) => item.key === key);
  if (!summary) return [];
  const orders: OpenOrderSummary[] = [];
  for (const item of summary.timeline) {
    if (item.kind !== "order") continue;
    if (!(item.remaining > 0)) continue;
    orders.push({
      orderId: item.order.id,
      product: item.order.productName,
      quantity: item.order.quantity,
      unit: item.order.unit,
      remaining: roundToPaise(item.remaining),
      date: item.order.date,
    });
  }
  return orders;
}

async function toolGetUdhariBalance(
  state: AssistantToolState,
  args: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const rawParty = cleanString(args.party);
  const parsed: ParsedIntent = {
    intent: "query",
    paymentMode: null,
    queryType: "udhari_balance",
    ...(rawParty ? { party: rawParty } : {}),
  };
  const res = evaluateParsedIntent(parsed, buildEvalContext(state));
  state.lastToolReply = res.reply;

  const resolvedParty = rawParty
    ? (resolveParty(rawParty, state.snapshot) ?? rawParty.trim())
    : undefined;
  const openOrders = resolvedParty
    ? openOrdersForParty(state, resolvedParty)
    : undefined;
  const card = res.card;

  return {
    ok: true,
    reply: res.reply,
    ...(card?.title ? { title: card.title } : {}),
    ...(card?.party || resolvedParty
      ? { party: card?.party ?? resolvedParty }
      : {}),
    lines: card?.lines ?? [],
    ...(typeof card?.totalAmount === "number"
      ? { totalAmount: card.totalAmount }
      : {}),
    ...(card?.warning ? { warning: card.warning } : {}),
    ...(openOrders ? { openOrders } : {}),
  };
}

async function toolGetPartyRates(
  state: AssistantToolState,
  args: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const rawParty = cleanString(args.party);
  const parsed: ParsedIntent = {
    intent: "query",
    paymentMode: null,
    queryType: "party_rates",
    ...(rawParty ? { party: rawParty } : {}),
  };
  const res = evaluateParsedIntent(parsed, buildEvalContext(state));
  state.lastToolReply = res.reply;
  const card = res.card;

  return {
    ok: true,
    reply: res.reply,
    ...(card?.title ? { title: card.title } : {}),
    ...(card?.subtitle ? { subtitle: card.subtitle } : {}),
    ...(card?.party ? { party: card.party } : {}),
    lines: card?.lines ?? [],
  };
}

/* ------------------------------ Write tools ------------------------------ */

function applyWriteToolResponse(
  state: AssistantToolState,
  res: AssistantResponse
): void {
  state.lastWriteResponse = res;
  state.lastStatus = res.status;
  state.lastToolReply = res.reply;
  if (res.ops.length > 0) {
    state.ops.push(...res.ops);
    applyOpsToWorkingSnapshot(state.snapshot, res.ops);
  }
  if (res.entryRefs && res.entryRefs.length > 0) {
    state.entryRefs.push(...res.entryRefs);
  }
  if (res.rateUpdateOffer) {
    state.rateUpdateOffer = res.rateUpdateOffer;
  }
  if (res.status === "needs_confirmation" && res.pendingDraft) {
    state.pendingDraft = res.pendingDraft;
    if (res.card) state.lastCard = res.card;
  } else if (res.status === "saved" || res.status === "memory_saved") {
    state.pendingDraft = undefined;
    if (res.card) state.lastCard = res.card;
  } else if (res.card) {
    state.lastCard = res.card;
  }
}

function writeToolResult(res: AssistantResponse): Record<string, unknown> {
  return {
    ok: res.status !== "error",
    status: res.status,
    reply: res.reply,
    saved: res.status === "saved",
    ...(res.card ? { card: res.card } : {}),
    ...(res.pendingDraft ? { pendingDraft: res.pendingDraft } : {}),
    ...(res.entryRefs && res.entryRefs.length > 0
      ? { entryRefs: res.entryRefs }
      : {}),
    ...(res.rateUpdateOffer ? { rateUpdateOffer: res.rateUpdateOffer } : {}),
    ...(res.memoryAdded ? { memory: res.memoryAdded } : {}),
    ...(res.errorCode ? { errorCode: res.errorCode } : {}),
  };
}

function buildUniqueProductId(
  name: string,
  existingProducts: ProductItem[],
  state: AssistantToolState
): string {
  const slug = name
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  let base = slug;
  if (!base) {
    const shortId =
      typeof globalThis.crypto?.randomUUID === "function"
        ? globalThis.crypto.randomUUID().slice(0, 6)
        : Math.random().toString(36).slice(2, 8);
    base = `prod-${shortId}`;
  }
  const taken = new Set(
    existingProducts.map((product) => product.id.trim().toLowerCase())
  );
  let candidate = base;
  let suffix = 2;
  while (taken.has(candidate.toLowerCase())) {
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
  // Touch the id generator so injected deterministic id factories still work
  // as expected when a fallback id is needed.
  if (!slug && state.idFactory) {
    const generated = state.idFactory("prod");
    const normalized = generated
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    if (normalized && !taken.has(normalized)) return normalized;
  }
  return candidate;
}

async function toolAddProduct(
  state: AssistantToolState,
  args: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const name = cleanString(args.name);
  if (!name) {
    return { ok: false, error: "Product name is required." };
  }
  const existingProducts = state.snapshot.products ?? [];
  const existing = resolveProduct(name, existingProducts);
  if (existing) {
    state.lastToolReply = `${existing.name} is already in the product catalog.`;
    return { ok: true, alreadyExists: true, product: existing };
  }

  const marathiName = cleanString(args.marathiName);
  const defaultUnit = toProductUnit(args.defaultUnit) ?? "pc";
  const allowedUnits: ProductUnit[] = [];
  if (Array.isArray(args.allowedUnits)) {
    for (const raw of args.allowedUnits) {
      const unit = toProductUnit(raw);
      if (unit && !allowedUnits.includes(unit)) allowedUnits.push(unit);
    }
  }
  if (allowedUnits.length === 0) {
    allowedUnits.push(defaultUnit);
  } else if (!allowedUnits.includes(defaultUnit)) {
    allowedUnits.unshift(defaultUnit);
  }

  const rateRaw = toFiniteNumber(args.defaultRate);
  const defaultRate =
    rateRaw !== undefined && rateRaw > 0 ? roundToPaise(rateRaw) : undefined;

  const id = buildUniqueProductId(name, existingProducts, state);
  const product: ProductItem = {
    id,
    name,
    ...(marathiName ? { marathiName } : {}),
    defaultUnit,
    allowedUnits,
    ...(defaultRate !== undefined
      ? defaultUnit === "pkt"
        ? { defaultPacketRate: defaultRate }
        : defaultUnit === "pc"
          ? { defaultPieceRate: defaultRate }
          : { defaultKgRate: defaultRate }
      : {}),
  };

  const op: SyncOperation = {
    kind: "upsert_product",
    opId: nextIdOf(state, "aop"),
    clientTs: nowMsOf(state),
    product,
    sortOrder: existingProducts.length,
  };
  state.ops.push(op);
  applyOpsToWorkingSnapshot(state.snapshot, [op]);

  const replyText = `Added ${product.name} to the product catalog.`;
  state.lastToolReply = replyText;

  // Keep an existing pending confirmation card intact if one is waiting.
  if (!state.pendingDraft) {
    const line: AssistantCardLine = {
      label: `${product.name}${
        product.marathiName ? ` (${product.marathiName})` : ""
      }`,
      detail: `Default unit ${defaultUnit}${
        defaultRate !== undefined
          ? ` · ${formatINR(defaultRate)}/${defaultUnit}`
          : ""
      }`,
      ...(defaultRate !== undefined ? { amount: defaultRate } : {}),
      tone: "neutral",
    };
    const card: AssistantCard = {
      status: "saved",
      title: "Product added",
      subtitle: `${product.name} · ${defaultUnit}${
        defaultRate !== undefined
          ? ` · ${formatINR(defaultRate)}/${defaultUnit}`
          : ""
      }`,
      date: state.today,
      badge: "Product",
      lines: [line],
      actions: [],
    };
    state.lastStatus = "saved";
    state.lastCard = card;
    state.lastWriteResponse = {
      status: "saved",
      reply: replyText,
      ops: [op],
      card,
    };
  }

  return { ok: true, alreadyExists: false, product };
}

async function toolLogSale(
  state: AssistantToolState,
  args: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const intent = args.intent === "udhari_order" ? "udhari_order" : "cash_sale";
  const parsed = normalizeParsedIntent({
    intent,
    paymentMode: args.paymentMode ?? null,
    dateOffsetDays: args.dateOffsetDays,
    explicitDate: args.explicitDate,
    party: args.party,
    items: args.items,
    deliveryCharge: args.deliveryCharge,
    totalAmount: args.totalAmount,
    note: args.note,
  });
  if (!parsed) {
    return {
      ok: false,
      error: "Invalid log_sale arguments. Provide party and items.",
    };
  }
  const res = evaluateParsedIntent(parsed, buildEvalContext(state));
  applyWriteToolResponse(state, res);
  return writeToolResult(res);
}

async function toolLogUdhariPayment(
  state: AssistantToolState,
  args: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const parsed = normalizeParsedIntent({
    intent: "udhari_payment",
    paymentMode: args.paymentMode ?? null,
    party: args.party,
    totalAmount: args.totalAmount,
    settleFull: args.settleFull,
    udhariProduct: args.udhariProduct,
    udhariQuantity: args.udhariQuantity,
    udhariPayments: args.udhariPayments,
    dateOffsetDays: args.dateOffsetDays,
    explicitDate: args.explicitDate,
    note: args.note,
  });
  if (!parsed) {
    return {
      ok: false,
      error: "Invalid log_udhari_payment arguments.",
    };
  }
  const res = evaluateParsedIntent(parsed, buildEvalContext(state));
  applyWriteToolResponse(state, res);
  return writeToolResult(res);
}

async function toolLogExpense(
  state: AssistantToolState,
  args: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const parsed = normalizeParsedIntent({
    intent: "expense",
    paymentMode: args.paymentMode ?? null,
    party: args.party,
    totalAmount: args.totalAmount,
    expenseParts: args.expenseParts,
    dateOffsetDays: args.dateOffsetDays,
    explicitDate: args.explicitDate,
    note: args.note,
  });
  if (!parsed) {
    return { ok: false, error: "Invalid log_expense arguments." };
  }
  const res = evaluateParsedIntent(parsed, buildEvalContext(state));
  applyWriteToolResponse(state, res);
  return writeToolResult(res);
}

async function toolPatchEntry(
  state: AssistantToolState,
  args: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const parsed = normalizeParsedIntent({
    intent: "patch_previous",
    paymentMode: null,
    patch: args.patch,
    party: args.party,
    dateOffsetDays: args.dateOffsetDays,
    explicitDate: args.explicitDate,
  });
  if (!parsed || !parsed.patch) {
    return {
      ok: false,
      error: "Invalid patch_entry arguments. Provide patch.field.",
    };
  }
  const res = evaluateParsedIntent(parsed, buildEvalContext(state));
  applyWriteToolResponse(state, res);
  return writeToolResult(res);
}

async function toolSaveMemory(
  state: AssistantToolState,
  args: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const note = cleanString(args.note);
  if (!note) {
    return { ok: false, error: "Memory note is required." };
  }
  const res = evaluateParsedIntent(
    { intent: "save_memory", paymentMode: null, memoryNote: note },
    buildEvalContext(state)
  );
  let memory = res.memoryAdded;
  if (!state.demoMode && memory && state.persistMemory) {
    try {
      const persisted = await state.persistMemory(memory.note);
      if (persisted) memory = persisted;
    } catch {
      // Keep the local memory note if server persistence fails.
    }
  }
  state.memoryAdded = memory;
  state.lastStatus = res.status;
  state.lastToolReply = res.reply;
  state.lastWriteResponse = {
    ...res,
    ...(memory ? { memoryAdded: memory } : {}),
  };
  if (res.card) state.lastCard = res.card;
  return {
    ok: true,
    status: res.status,
    reply: res.reply,
    ...(memory ? { memory } : {}),
  };
}

/* ------------------------------- Executor -------------------------------- */

export async function executeAssistantTool(
  state: AssistantToolState,
  name: string,
  args: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const safeArgs = isRecord(args) ? args : {};
  try {
    switch (name) {
      case "query_entries":
        state.hasReadTool = true;
        return await toolQueryEntries(state, safeArgs);
      case "get_day_summary":
        state.hasReadTool = true;
        return await toolGetDaySummary(state, safeArgs);
      case "get_udhari_balance":
        state.hasReadTool = true;
        return await toolGetUdhariBalance(state, safeArgs);
      case "get_party_rates":
        state.hasReadTool = true;
        return await toolGetPartyRates(state, safeArgs);
      case "add_product":
        state.hasWriteTool = true;
        return await toolAddProduct(state, safeArgs);
      case "log_sale":
        state.hasWriteTool = true;
        return await toolLogSale(state, safeArgs);
      case "log_udhari_payment":
        state.hasWriteTool = true;
        return await toolLogUdhariPayment(state, safeArgs);
      case "log_expense":
        state.hasWriteTool = true;
        return await toolLogExpense(state, safeArgs);
      case "patch_entry":
        state.hasWriteTool = true;
        return await toolPatchEntry(state, safeArgs);
      case "save_memory":
        state.hasWriteTool = true;
        return await toolSaveMemory(state, safeArgs);
      default:
        return { ok: false, error: `Unknown tool: ${name}` };
    }
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Tool execution failed.";
    return { ok: false, error: `Tool ${name} failed: ${message}` };
  }
}

/** Re-exported for callers that need to reason about Udhari orders. */
export type { UdhariOrder };
