import {
  ASSISTANT_TOOLS,
  createAssistantToolState,
  executeAssistantTool,
  type AssistantToolState,
} from "@/lib/assistant/tools";
import {
  buildAssistantChatMessages,
  loadAssistantSoul,
} from "@/lib/assistant/prompt";
import { formatINR } from "@/lib/format";
import type {
  AssistantMemory,
  AssistantRecentMessage,
  AssistantResponse,
  AssistantStoreSnapshot,
} from "@/lib/assistant/types";
import type { ProductItem } from "@/types/ledger";

const OPENROUTER_ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";
const DEEPSEEK_ENDPOINT = "https://api.deepseek.com/chat/completions";
const DEFAULT_OPENROUTER_MODEL = "deepseek/deepseek-v4.1-flash-1214";

export const AGENT_MAX_STEPS = 4;
export const AGENT_TOTAL_BUDGET_MS = 32_000;
export const AGENT_CALL_TIMEOUT_MS = 18_000;

const FAST_PATH_WRITE_TOOLS = new Set([
  "log_sale",
  "log_expense",
  "log_udhari_payment",
  "patch_entry",
]);

const MISSING_KEY_REPLY =
  "DEEPSEEK_API_KEY is not configured yet. Add it to .env.local and restart the server to use the AI assistant.";

/* ----------------------------- Model protocol ---------------------------- */

export interface AgentToolCallDef {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
}

export interface AgentModelMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: AgentToolCallDef[];
  tool_call_id?: string;
  name?: string;
}

export interface AgentModelToolCall {
  id: string;
  name: string;
  arguments: string;
}

export type AgentModelErrorCode =
  | "missing_api_key"
  | "timeout"
  | "invalid_response"
  | "http_error";

export interface AgentModelCallRequest {
  step: number;
  messages: AgentModelMessage[];
  tools: typeof ASSISTANT_TOOLS;
  temperature: number;
  maxTokens: number;
  timeoutMs: number;
}

export interface AgentModelCallResult {
  content: string;
  toolCalls: AgentModelToolCall[];
  errorCode?: AgentModelErrorCode;
  error?: string;
}

export type AgentCallModel = (
  request: AgentModelCallRequest
) => Promise<AgentModelCallResult>;

export interface AndroidAssistantAgentInput {
  message: string;
  today: string;
  snapshot: AssistantStoreSnapshot;
  recentMessages?: AssistantRecentMessage[];
  operatorProfileId?: string;
  operatorName?: string;
  demoMode?: boolean;
  persistMemory?: (note: string) => Promise<AssistantMemory | null>;
  /** Injectable model caller for deterministic tests. */
  callModel?: AgentCallModel;
  now?: () => Date;
  idFactory?: (prefix: string) => string;
  /** Injectable wall clock for budget tests. */
  wallClock?: () => number;
}

/* ------------------------------ System prompt ----------------------------- */

function formatProductLine(product: ProductItem): string {
  const units = product.allowedUnits ?? [product.defaultUnit];
  const parts = [
    `default ${product.defaultUnit}`,
    `allowed ${units.join("/")}`,
  ];
  const rate =
    product.defaultUnit === "pkt"
      ? product.defaultPacketRate
      : product.defaultUnit === "pc"
        ? product.defaultPieceRate
        : product.defaultKgRate;
  if (typeof rate === "number" && Number.isFinite(rate) && rate > 0) {
    parts.push(`rate ${formatINR(rate)}/${product.defaultUnit}`);
  }
  return `- ${product.name}${
    product.marathiName ? ` (${product.marathiName})` : ""
  }: ${parts.join("; ")}`;
}

const ANDROID_AGENT_RULES = `TOOL-CALLING RULES (never break these):
1. NEVER invent or estimate numbers. For ANY question about ledger data (today's/yesterday's sales, UPI or Cash entries, Udhari balances, party totals, product sales, expenses, party rates), ALWAYS call the appropriate read tool first (query_entries, get_day_summary, get_udhari_balance, get_party_rates) and use only the exact numbers it returns. You may call several tools in one turn.
2. NEVER substitute an unknown product with a different catalog product. If the user asks to add a new product, call add_product (NEVER save_memory). If they mention a product that is not in PRODUCTS without asking to add it, do not log it against another product — ask naturally whether they want to add it to the catalog (and with what unit/rate).
3. For write operations, call the matching write tool:
   - log_sale for Cash/UPI sales (intent "cash_sale") and Udhari credit orders (intent "udhari_order")
   - log_udhari_payment for Udhari settlements/collections
   - log_expense for expenses (splits, baki/remainder)
   - patch_entry for correcting an existing entry (rate, quantity, amount, mode, move to udhari/cash, by, undo)
   - add_product for adding a catalog product
   - save_memory ONLY for a lasting preference/fact the user explicitly asks you to remember (never products or transactions)
   Pass paymentMode: null (or omit it) unless the user explicitly said Cash, UPI/GPay/PhonePe, or Udhari/Khata. Never compute totals, line amounts, subtotals, or remainders yourself — copy spoken quantities/amounts; use the literal string "remainder" for baki/remaining expense parts. add_product with defaultRate and a later log_sale in the same turn is allowed and chains automatically.
4. If the user just undid an entry (chat history contains "[Undone: ...]") and corrects it ("change it to 3500", "make it UPI", "it was 550 not 450"), call log_sale / log_expense / log_udhari_payment (NOT patch_entry) so a fresh corrected entry is logged.
5. Default to plain English, 1–3 concise human lines. Match Marathi/Hindi only when the user writes or speaks in Marathi/Hindi. No filler, no apologies, no robotic error walls.
6. Dates: use dateOffsetDays relative to TODAY (0 = today, -1 = yesterday/kal, -2 = parva). Use explicitDate only for a date the user actually names (YYYY-MM-DD). Never use a future date.
7. Party names: use the exact known spelling when clear. "Samartha"/"समर्थ" is the expense vendor; "Hotel Samarth" is a wholesale shop for sales. "anand" -> Anand Sweets; "suruchi" -> Suruchi Sweets; "hanuman"/"dada" -> Hanuman Corner.
8. When a write tool returns status "needs_confirmation" with card actions, do NOT retry or invent a different answer — reply briefly and let the app show the confirmation card. When a tool returns an error, "Unknown product", or a missing detail, explain briefly and ask one natural question.
9. After a write tool succeeds, tell the user briefly what was saved using the tool's exact numbers/reply. When you answer a ledger question from read tools, state the exact numbers and include all matching items the user asked for.`;

/**
 * Lean system prompt for the Android tool-calling agent.
 */
export function buildAndroidAgentSystemPrompt(
  snapshot: AssistantStoreSnapshot,
  today: string
): string {
  const products = snapshot.products ?? [];
  const catalog =
    products.length > 0
      ? products.map(formatProductLine).join("\n")
      : "(no products in catalog yet)";
  const incomeParties = snapshot.knownIncomeParties ?? [];
  const expenseLabels = snapshot.knownExpenseLabels ?? [];
  const udhariCustomers = snapshot.knownUdhariCustomers ?? [];
  const memories = (snapshot.memories ?? []).slice(-12);

  const sections: string[] = [
    loadAssistantSoul(),
    `You are the Rashmi Products (राश्मी प्रोडक्ट्स) AI cashbook assistant running on Android. You have tools to read the live ledger and to log products, sales, Udhari orders/payments, expenses, corrections, and memories. The deterministic engine behind every write tool does ALL money math and saves entries.`,
    `TODAY (IST): ${today}`,
    `PRODUCTS:\n${catalog}`,
    `KNOWN INCOME PARTIES: ${
      incomeParties.length > 0
        ? incomeParties.join(", ")
        : "Anand Sweets, Suruchi Sweets, Hanuman Corner, Hotel Samarth, Counter, Mai, Tatke, Carnival"
    }`,
    `KNOWN EXPENSE LABELS / VENDORS: ${
      expenseLabels.length > 0
        ? expenseLabels.join(", ")
        : "मजुरी, भाडे, वाटपा, डाल, समर्थ"
    }. "Samartha"/"समर्थ" is the expense vendor; "Hotel Samarth" is a wholesale shop for sales.`,
    `KNOWN UDHARI CUSTOMERS: ${
      udhariCustomers.length > 0 ? udhariCustomers.join(", ") : "(none yet)"
    }`,
    memories.length > 0
      ? `SAVED MEMORY NOTES (preferences the owner asked you to remember):\n${memories
          .map((memory) => `- ${memory.note}`)
          .join("\n")}`
      : "",
    ANDROID_AGENT_RULES,
  ];
  return sections.filter((section) => section.length > 0).join("\n\n");
}

/* ------------------------------ Default model ----------------------------- */

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

async function defaultAgentCallModel(
  req: AgentModelCallRequest
): Promise<AgentModelCallResult> {
  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim();
  const deepSeekKey = process.env.DEEPSEEK_API_KEY?.trim();
  const useOpenRouter = Boolean(openRouterKey);
  const apiKey = openRouterKey || deepSeekKey;

  if (!apiKey) {
    return {
      content: "",
      toolCalls: [],
      errorCode: "missing_api_key",
      error: MISSING_KEY_REPLY,
    };
  }

  const endpoint = useOpenRouter ? OPENROUTER_ENDPOINT : DEEPSEEK_ENDPOINT;
  const model =
    process.env.ASSISTANT_MODEL?.trim() ||
    (useOpenRouter ? DEFAULT_OPENROUTER_MODEL : "deepseek-chat");

  const headers: Record<string, string> = {
    "content-type": "application/json",
    authorization: `Bearer ${apiKey}`,
  };
  if (useOpenRouter) {
    headers["HTTP-Referer"] = "https://rashmi-products.vercel.app";
    headers["X-Title"] = "Rashmi Products Assistant";
  }

  // Tool calling mode: NO response_format json_object.
  const payload: Record<string, unknown> = {
    model,
    temperature: req.temperature,
    max_tokens: req.maxTokens,
    tools: req.tools,
    tool_choice: "auto",
    messages: req.messages,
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
      signal: AbortSignal.timeout(req.timeoutMs),
      body: JSON.stringify(payload),
    });
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    if (name === "TimeoutError" || name === "AbortError") {
      return {
        content: "",
        toolCalls: [],
        errorCode: "timeout",
        error: "DeepSeek took too long to respond — please try again.",
      };
    }
    return {
      content: "",
      toolCalls: [],
      errorCode: "http_error",
      error: "Could not reach DeepSeek — check the connection and try again.",
    };
  }

  if (!response.ok) {
    await response.text().catch(() => "");
    return {
      content: "",
      toolCalls: [],
      errorCode: "http_error",
      error: `DeepSeek request failed (${response.status}). Please try again.`,
    };
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    return {
      content: "",
      toolCalls: [],
      errorCode: "invalid_response",
      error: "DeepSeek returned an unreadable response.",
    };
  }

  let message: Record<string, unknown> | null = null;
  if (isRecord(data) && Array.isArray(data.choices)) {
    const first = data.choices[0];
    if (isRecord(first) && isRecord(first.message)) message = first.message;
  }
  if (!message) {
    return {
      content: "",
      toolCalls: [],
      errorCode: "invalid_response",
      error: "DeepSeek returned an empty response.",
    };
  }

  const content =
    typeof message.content === "string" ? message.content.trim() : "";
  const rawToolCalls = Array.isArray(message.tool_calls)
    ? message.tool_calls
    : [];
  const toolCalls: AgentModelToolCall[] = [];
  for (const rawCall of rawToolCalls) {
    if (!isRecord(rawCall)) continue;
    const fn = isRecord(rawCall.function) ? rawCall.function : null;
    if (!fn) continue;
    const name = typeof fn.name === "string" ? fn.name.trim() : "";
    if (!name) continue;
    const rawArgs = fn.arguments;
    const args =
      typeof rawArgs === "string"
        ? rawArgs
        : rawArgs !== undefined
          ? JSON.stringify(rawArgs)
          : "{}";
    const id =
      typeof rawCall.id === "string" && rawCall.id.trim()
        ? rawCall.id.trim()
        : `call_${toolCalls.length + 1}`;
    toolCalls.push({ id, name, arguments: args });
  }

  if (!content && toolCalls.length === 0) {
    return {
      content: "",
      toolCalls: [],
      errorCode: "invalid_response",
      error: "DeepSeek returned an empty response.",
    };
  }

  return { content, toolCalls };
}

/* --------------------------------- Helpers -------------------------------- */

function parseToolArguments(raw: unknown): Record<string, unknown> {
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return {};
    try {
      const parsed: unknown = JSON.parse(trimmed);
      return isRecord(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return isRecord(raw) ? raw : {};
}

function buildAgentErrorResponse(
  today: string,
  code: AgentModelErrorCode,
  error: string
): AssistantResponse {
  const reply = code === "missing_api_key" ? MISSING_KEY_REPLY : error;
  const title =
    code === "missing_api_key"
      ? "AI assistant setup needed"
      : "Assistant error";
  return {
    status: "error",
    reply,
    ops: [],
    errorCode: code,
    card: {
      status: "error",
      title,
      subtitle: reply,
      date: today,
      lines: [],
      warning: reply,
      actions: [],
    },
  };
}

/* ---------------------------------- Agent --------------------------------- */

export async function runAndroidAssistantAgent(
  input: AndroidAssistantAgentInput
): Promise<AssistantResponse> {
  const callModel = input.callModel ?? defaultAgentCallModel;
  const wallClock = input.wallClock ?? (() => Date.now());

  const state: AssistantToolState = createAssistantToolState({
    today: input.today,
    snapshot: input.snapshot,
    demoMode: input.demoMode === true,
    ...(input.operatorProfileId
      ? { operatorProfileId: input.operatorProfileId }
      : {}),
    ...(input.operatorName ? { operatorName: input.operatorName } : {}),
    ...(input.recentMessages ? { recentMessages: input.recentMessages } : {}),
    ...(input.persistMemory ? { persistMemory: input.persistMemory } : {}),
    ...(input.now ? { now: input.now } : {}),
    ...(input.idFactory ? { idFactory: input.idFactory } : {}),
  });

  const systemPrompt = buildAndroidAgentSystemPrompt(
    state.snapshot,
    input.today
  );
  const history = buildAssistantChatMessages({
    message: input.message,
    recentMessages: input.recentMessages,
  });
  const messages: AgentModelMessage[] = [
    { role: "system", content: systemPrompt },
    ...history.map(
      (item): AgentModelMessage => ({
        role: item.role,
        content: item.content,
      })
    ),
  ];

  const startedAt = wallClock();
  let finalText = "";
  let lastAssistantText = "";
  let failure: { code: AgentModelErrorCode; error: string } | null = null;

  for (let step = 0; step < AGENT_MAX_STEPS; step += 1) {
    const remaining = AGENT_TOTAL_BUDGET_MS - (wallClock() - startedAt);
    if (remaining <= 500) {
      failure = {
        code: "timeout",
        error: "Assistant took too long — please try again.",
      };
      break;
    }

    let result: AgentModelCallResult;
    try {
      result = await callModel({
        step,
        messages,
        tools: ASSISTANT_TOOLS,
        temperature: 0.2,
        maxTokens: 1500,
        timeoutMs: Math.max(
          1000,
          Math.min(AGENT_CALL_TIMEOUT_MS, remaining)
        ),
      });
    } catch {
      failure = {
        code: "http_error",
        error: "Could not reach the assistant — please try again.",
      };
      break;
    }

    if (result.errorCode) {
      failure = {
        code: result.errorCode,
        error: result.error || "Assistant request failed.",
      };
      break;
    }

    const content = (result.content ?? "").trim();
    const toolCalls = Array.isArray(result.toolCalls) ? result.toolCalls : [];
    if (content) lastAssistantText = content;

    if (toolCalls.length === 0) {
      finalText = content;
      break;
    }

    messages.push({
      role: "assistant",
      content: content || null,
      tool_calls: toolCalls.map((tc) => ({
        id: tc.id,
        type: "function",
        function: {
          name: tc.name,
          arguments: tc.arguments ?? "{}",
        },
      })),
    });

    const stepToolNames: string[] = [];
    for (const tc of toolCalls) {
      stepToolNames.push(tc.name);
      const args = parseToolArguments(tc.arguments);
      const toolResult = await executeAssistantTool(state, tc.name, args);
      messages.push({
        role: "tool",
        tool_call_id: tc.id,
        content: JSON.stringify(toolResult),
      });
    }

    // Fast path: step 1 single write tool that saved or has an actionable
    // confirmation card -> deterministic response in 1 LLM call.
    if (
      step === 0 &&
      toolCalls.length === 1 &&
      FAST_PATH_WRITE_TOOLS.has(stepToolNames[0]) &&
      state.lastWriteResponse
    ) {
      const lw = state.lastWriteResponse;
      if (
        lw.status === "saved" ||
        (lw.status === "needs_confirmation" &&
          (lw.card?.actions.length ?? 0) > 0)
      ) {
        return {
          ...lw,
          ops: [...state.ops],
          ...(state.entryRefs.length > 0
            ? { entryRefs: [...state.entryRefs] }
            : {}),
        };
      }
    }
  }

  const ops = [...state.ops];
  const lastCard = state.lastCard;
  const lastWriteResponse = state.lastWriteResponse;
  const lastToolReply = state.lastToolReply ?? "";
  const actionablePending = Boolean(
    state.pendingDraft && lastCard && lastCard.actions.length > 0
  );

  if (
    failure &&
    !finalText &&
    !lastAssistantText &&
    ops.length === 0 &&
    !state.memoryAdded &&
    !actionablePending
  ) {
    return buildAgentErrorResponse(input.today, failure.code, failure.error);
  }

  if (actionablePending && state.pendingDraft && lastCard) {
    return {
      status: "needs_confirmation",
      reply:
        finalText ||
        lastAssistantText ||
        lastCard.subtitle ||
        lastWriteResponse?.reply ||
        lastCard.title ||
        "Please confirm.",
      ops,
      card: lastCard,
      pendingDraft: state.pendingDraft,
      ...(state.entryRefs.length > 0
        ? { entryRefs: [...state.entryRefs] }
        : {}),
      ...(state.rateUpdateOffer
        ? { rateUpdateOffer: state.rateUpdateOffer }
        : {}),
    };
  }

  if (ops.length > 0) {
    return {
      status: "saved",
      reply:
        finalText ||
        lastWriteResponse?.reply ||
        lastAssistantText ||
        lastCard?.subtitle ||
        lastCard?.title ||
        "Saved.",
      ops,
      ...(lastCard ? { card: lastCard } : {}),
      ...(state.entryRefs.length > 0
        ? { entryRefs: [...state.entryRefs] }
        : {}),
      ...(state.rateUpdateOffer
        ? { rateUpdateOffer: state.rateUpdateOffer }
        : {}),
    };
  }

  if (state.memoryAdded) {
    return {
      status: "memory_saved",
      reply:
        finalText ||
        lastWriteResponse?.reply ||
        `Saved to memory: ${state.memoryAdded.note}`,
      ops,
      ...(lastCard ? { card: lastCard } : {}),
      memoryAdded: state.memoryAdded,
    };
  }

  const answerReply =
    finalText ||
    lastAssistantText ||
    lastToolReply ||
    lastWriteResponse?.reply ||
    lastCard?.subtitle ||
    "Done.";

  return {
    status: "answer",
    reply: answerReply,
    ops: [],
  };
}
