import { buildAssistantChatMessages } from "@/lib/assistant/prompt";
import type {
  AssistantRecentMessage,
  ParsedExpensePart,
  ParsedIntent,
  ParsedIntentItem,
  ParsedPatch,
  ParsedUdhariPaymentItem,
} from "@/lib/assistant/types";
import type { ProductUnit } from "@/types/ledger";

const DEEPSEEK_ENDPOINT = "https://api.deepseek.com/chat/completions";
const OPENROUTER_ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";
const DEFAULT_OPENROUTER_MODEL = "deepseek/deepseek-v4.1-flash-1214";
const ALLOWED_INTENTS = new Set<ParsedIntent["intent"]>([
  "cash_sale",
  "udhari_order",
  "udhari_payment",
  "expense",
  "patch_previous",
  "query",
  "save_memory",
  "chat",
  "clarify",
]);
const ALLOWED_PATCH_FIELDS = new Set<ParsedPatch["field"]>([
  "rate",
  "quantity",
  "amount",
  "mode",
  "move_to_udhari",
  "move_to_cash",
  "by",
  "undo",
]);
const ALLOWED_QUERY_TYPES = new Set<NonNullable<ParsedIntent["queryType"]>>([
  "udhari_balance",
  "today_summary",
  "party_rates",
  "party_summary",
  "product_sales",
  "expense_summary",
]);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function cleanString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function finiteNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value.replace(/[₹,\s]/g, ""));
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function normalizeUnit(value: unknown): ProductUnit | undefined {
  return value === "pkt" || value === "pc" || value === "kg" ? value : undefined;
}

function normalizeItems(raw: unknown): ParsedIntentItem[] {
  if (!Array.isArray(raw)) return [];
  const items: ParsedIntentItem[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    const product = cleanString(entry.product) ?? cleanString(entry.productName);
    if (!product) continue;
    const quantity = finiteNumber(entry.quantity);
    if (quantity === undefined || quantity <= 0) continue;
    const unit = normalizeUnit(entry.unit);
    const rateOverride = finiteNumber(entry.rateOverride);
    items.push({
      product,
      quantity,
      ...(unit ? { unit } : {}),
      ...(rateOverride !== undefined && rateOverride > 0
        ? { rateOverride: Math.round(rateOverride * 100) / 100 }
        : {}),
    });
  }
  return items;
}

function normalizeExpenseParts(raw: unknown): ParsedExpensePart[] {
  if (!Array.isArray(raw)) return [];
  const parts: ParsedExpensePart[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    const mode =
      entry.mode === "cash" || entry.mode === "upi" ? entry.mode : null;
    if (!mode) continue;
    let amount: number | "remainder" | null = null;
    if (
      typeof entry.amount === "string" &&
      entry.amount.trim().toLowerCase() === "remainder"
    ) {
      amount = "remainder";
    } else {
      const num = finiteNumber(entry.amount);
      if (num !== undefined && num > 0) {
        amount = Math.round(num * 100) / 100;
      }
    }
    if (amount === null) continue;
    const by = cleanString(entry.by);
    const note = cleanString(entry.note);
    parts.push({
      amount,
      mode,
      ...(by ? { by } : {}),
      ...(entry.personalUpi === true ? { personalUpi: true } : {}),
      ...(entry.directFromPouch === true ? { directFromPouch: true } : {}),
      ...(note ? { note } : {}),
    });
  }
  return parts;
}

function normalizeUdhariPayments(raw: unknown): ParsedUdhariPaymentItem[] {
  if (!Array.isArray(raw)) return [];
  const items: ParsedUdhariPaymentItem[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    const party = cleanString(entry.party);
    if (!party) continue;
    const totalAmount = finiteNumber(entry.totalAmount);
    const product =
      cleanString(entry.product) ?? cleanString(entry.udhariProduct);
    const quantity =
      finiteNumber(entry.quantity) ?? finiteNumber(entry.udhariQuantity);
    const orderId = cleanString(entry.orderId);
    const paymentMode =
      entry.paymentMode === "cash" || entry.paymentMode === "upi"
        ? entry.paymentMode
        : null;
    items.push({
      party,
      ...(totalAmount !== undefined && totalAmount > 0
        ? { totalAmount: Math.round(totalAmount * 100) / 100 }
        : {}),
      ...(entry.settleFull === true ? { settleFull: true } : {}),
      ...(product ? { product } : {}),
      ...(quantity !== undefined && quantity > 0 ? { quantity } : {}),
      paymentMode,
      ...(orderId ? { orderId } : {}),
    });
  }
  return items;
}

function normalizePatch(raw: unknown): ParsedPatch | undefined {
  if (!isRecord(raw)) return undefined;
  const field = raw.field;
  if (typeof field !== "string" || !ALLOWED_PATCH_FIELDS.has(field as ParsedPatch["field"])) {
    return undefined;
  }
  const product = cleanString(raw.product);
  const targetEntryId = cleanString(raw.targetEntryId);
  const targetParty = cleanString(raw.targetParty);
  const partIndex = finiteNumber(raw.partIndex);
  let value: number | string | undefined;
  if (typeof raw.value === "number" && Number.isFinite(raw.value)) {
    value = raw.value;
  } else if (typeof raw.value === "string" && raw.value.trim().length > 0) {
    value = raw.value.trim();
  }
  return {
    field: field as ParsedPatch["field"],
    ...(product ? { product } : {}),
    ...(targetEntryId ? { targetEntryId } : {}),
    ...(targetParty ? { targetParty } : {}),
    ...(value !== undefined ? { value } : {}),
    ...(partIndex !== undefined && Number.isFinite(partIndex)
      ? { partIndex: Math.trunc(partIndex) }
      : {}),
  };
}

/**
 * Validate + coerce the JSON returned by DeepSeek into a clean ParsedIntent.
 * Returns null when the payload is not a recognizable intent object.
 */
export function normalizeParsedIntent(raw: unknown): ParsedIntent | null {
  if (!isRecord(raw)) return null;
  const intent = raw.intent;
  if (typeof intent !== "string" || !ALLOWED_INTENTS.has(intent as ParsedIntent["intent"])) {
    return null;
  }

  const parsed: ParsedIntent = {
    intent: intent as ParsedIntent["intent"],
    paymentMode:
      raw.paymentMode === "cash" ||
      raw.paymentMode === "upi" ||
      raw.paymentMode === "udhari"
        ? raw.paymentMode
        : null,
  };

  const dateOffsetDays = finiteNumber(raw.dateOffsetDays);
  if (dateOffsetDays !== undefined) {
    parsed.dateOffsetDays = Math.trunc(dateOffsetDays);
  }
  const explicitDate = cleanString(raw.explicitDate);
  if (explicitDate && ISO_DATE_RE.test(explicitDate)) {
    parsed.explicitDate = explicitDate;
  }
  const party = cleanString(raw.party);
  if (party) parsed.party = party;

  const items = normalizeItems(raw.items);
  if (items.length > 0) parsed.items = items;

  const deliveryCharge = finiteNumber(raw.deliveryCharge);
  if (deliveryCharge !== undefined && deliveryCharge > 0) {
    parsed.deliveryCharge = Math.round(deliveryCharge * 100) / 100;
  }

  const totalAmount = finiteNumber(raw.totalAmount);
  if (totalAmount !== undefined && totalAmount > 0) {
    parsed.totalAmount = Math.round(totalAmount * 100) / 100;
  }

  if (raw.settleFull === true) parsed.settleFull = true;
  const udhariProduct = cleanString(raw.udhariProduct);
  if (udhariProduct) parsed.udhariProduct = udhariProduct;
  const udhariQuantity = finiteNumber(raw.udhariQuantity);
  if (udhariQuantity !== undefined && udhariQuantity > 0) {
    parsed.udhariQuantity = udhariQuantity;
  }
  const udhariPayments = normalizeUdhariPayments(raw.udhariPayments);
  if (udhariPayments.length > 0) parsed.udhariPayments = udhariPayments;

  const expenseParts = normalizeExpenseParts(raw.expenseParts);
  if (expenseParts.length > 0) parsed.expenseParts = expenseParts;

  const note = cleanString(raw.note);
  if (note) parsed.note = note;

  const patch = normalizePatch(raw.patch);
  if (patch) parsed.patch = patch;

  if (typeof raw.queryType === "string" && ALLOWED_QUERY_TYPES.has(raw.queryType as NonNullable<ParsedIntent["queryType"]>)) {
    parsed.queryType = raw.queryType as ParsedIntent["queryType"];
  }
  if (
    raw.queryPeriod === "day" ||
    raw.queryPeriod === "week" ||
    raw.queryPeriod === "month"
  ) {
    parsed.queryPeriod = raw.queryPeriod;
  }
  const queryProduct = cleanString(raw.queryProduct);
  if (queryProduct) parsed.queryProduct = queryProduct;

  const memoryNote = cleanString(raw.memoryNote);
  if (memoryNote) parsed.memoryNote = memoryNote;

  const clarifyQuestion = cleanString(raw.clarifyQuestion);
  if (clarifyQuestion) parsed.clarifyQuestion = clarifyQuestion;

  const replyText = cleanString(raw.replyText);
  if (replyText) parsed.replyText = replyText;

  return parsed;
}

export type DeepSeekErrorCode =
  | "missing_api_key"
  | "timeout"
  | "invalid_response"
  | "http_error";

export type DeepSeekParseOutcome =
  | { ok: true; parsed: ParsedIntent }
  | { ok: false; code: DeepSeekErrorCode; error: string };

function stripJsonFences(text: string): string {
  const trimmed = text.trim();
  if (!trimmed.startsWith("```")) return trimmed;
  return trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
}

export interface DeepSeekParseInput {
  message: string;
  systemPrompt: string;
  recentMessages?: AssistantRecentMessage[];
}

/**
 * Parse a free-form bookkeeping message into a ParsedIntent via DeepSeek.
 * Never throws: returns a typed outcome so the route can show a friendly card.
 */
export async function parseAssistantMessage(
  input: DeepSeekParseInput
): Promise<DeepSeekParseOutcome> {
  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim();
  const deepSeekKey = process.env.DEEPSEEK_API_KEY?.trim();
  const useOpenRouter = Boolean(openRouterKey);
  const apiKey = openRouterKey || deepSeekKey;

  if (!apiKey) {
    return {
      ok: false,
      code: "missing_api_key",
      error: "OPENROUTER_API_KEY or DEEPSEEK_API_KEY is not configured yet",
    };
  }

  const endpoint = useOpenRouter ? OPENROUTER_ENDPOINT : DEEPSEEK_ENDPOINT;
  const model =
    process.env.ASSISTANT_MODEL?.trim() ||
    (useOpenRouter ? DEFAULT_OPENROUTER_MODEL : "deepseek-chat");

  const chatMessages = buildAssistantChatMessages({
    message: input.message,
    recentMessages: input.recentMessages,
  });

  const headers: Record<string, string> = {
    "content-type": "application/json",
    authorization: `Bearer ${apiKey}`,
  };
  if (useOpenRouter) {
    headers["HTTP-Referer"] = "https://rashmi-products.vercel.app";
    headers["X-Title"] = "Rashmi Products Assistant";
  }

  const payload: Record<string, unknown> = {
    model,
    response_format: { type: "json_object" },
    temperature: 0.1,
    max_tokens: 1500,
    messages: [
      { role: "system", content: input.systemPrompt },
      ...chatMessages,
    ],
  };
  if (useOpenRouter) {
    payload.provider = { sort: "latency" };
    payload.reasoning = { effort: "low" };
  }

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers,
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify(payload),
    });
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    if (name === "TimeoutError" || name === "AbortError") {
      return {
        ok: false,
        code: "timeout",
        error: "DeepSeek took too long to respond — please try again.",
      };
    }
    return {
      ok: false,
      code: "http_error",
      error: "Could not reach DeepSeek — check the connection and try again.",
    };
  }

  if (!response.ok) {
    // Drain body without surfacing provider internals to the user.
    await response.text().catch(() => "");
    return {
      ok: false,
      code: "http_error",
      error: `DeepSeek request failed (${response.status}). Please try again.`,
    };
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    return {
      ok: false,
      code: "invalid_response",
      error: "DeepSeek returned an unreadable response.",
    };
  }

  let rawContent: unknown;
  if (isRecord(data) && Array.isArray(data.choices)) {
    const first = data.choices[0];
    if (isRecord(first) && isRecord(first.message)) {
      rawContent = first.message.content;
    }
  }
  if (typeof rawContent !== "string" || rawContent.trim().length === 0) {
    return {
      ok: false,
      code: "invalid_response",
      error: "DeepSeek returned an empty response.",
    };
  }

  let decoded: unknown;
  try {
    decoded = JSON.parse(stripJsonFences(rawContent));
  } catch {
    return {
      ok: false,
      code: "invalid_response",
      error: "DeepSeek returned malformed JSON.",
    };
  }

  const parsed = normalizeParsedIntent(decoded);
  if (!parsed) {
    return {
      ok: false,
      code: "invalid_response",
      error: "DeepSeek returned an unsupported intent.",
    };
  }

  return { ok: true, parsed };
}
