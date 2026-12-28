import { connection } from "next/server";
import {
  getClientIp,
  getRequestSession,
  isPinRequired,
  isProductionPinMisconfigured,
  NO_STORE_HEADERS,
} from "@/lib/server/auth";
import {
  listAssistantMemories,
  saveAssistantMemory,
} from "@/lib/server/assistant-memories";
import { runAndroidAssistantAgent } from "@/lib/assistant/agent";
import {
  normalizeParsedIntent,
  parseAssistantMessage,
} from "@/lib/assistant/deepseek";
import { evaluateParsedIntent } from "@/lib/assistant/engine";
import { buildAssistantSystemPrompt } from "@/lib/assistant/prompt";
import type {
  AssistantClientMode,
  AssistantDraftAction,
  AssistantEntryRef,
  AssistantMemory,
  AssistantRecentMessage,
  AssistantResponse,
  AssistantStoreSnapshot,
  ParsedIntent,
} from "@/lib/assistant/types";
import type {
  CashBoxMode,
  CashProfile,
  CustomerChannel,
  PartyRateMap,
  ProductItem,
  UdhariOrder,
  UdhariPayment,
} from "@/types/ledger";

const MAX_MESSAGE_LENGTH = 2000;
const DAILY_ASSISTANT_LIMIT = 200;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

interface DailyLimitEntry {
  day: string;
  count: number;
}

const dailyLimits = new Map<string, DailyLimitEntry>();

function getIstDateParts(now = new Date()): { today: string; dayKey: string } {
  // IST = UTC + 5:30, no DST.
  const ist = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  const year = ist.getUTCFullYear();
  const month = String(ist.getUTCMonth() + 1).padStart(2, "0");
  const day = String(ist.getUTCDate()).padStart(2, "0");
  const today = `${year}-${month}-${day}`;
  return { today, dayKey: today };
}

function checkAndConsumeDailyLimit(key: string): boolean {
  const { dayKey } = getIstDateParts();
  const existing = dailyLimits.get(key);
  if (!existing || existing.day !== dayKey) {
    dailyLimits.set(key, { day: dayKey, count: 1 });
    return true;
  }
  if (existing.count >= DAILY_ASSISTANT_LIMIT) return false;
  existing.count += 1;
  return true;
}

type AssistantAuthResult =
  | { ok: true; deviceLabel: string | null; demo: boolean }
  | { ok: false; response: Response };

async function requireAssistantAuth(request: Request): Promise<AssistantAuthResult> {
  if (isProductionPinMisconfigured()) {
    return {
      ok: false,
      response: Response.json(
        { error: "APP_PIN must be configured in production" },
        { status: 503, headers: NO_STORE_HEADERS }
      ),
    };
  }
  if (!isPinRequired()) {
    return { ok: true, deviceLabel: "Local", demo: false };
  }
  const session = await getRequestSession(request);
  if (!session.authenticated) {
    return {
      ok: false,
      response: Response.json(
        { error: "PIN authentication required" },
        { status: 401, headers: NO_STORE_HEADERS }
      ),
    };
  }
  return { ok: true, deviceLabel: session.deviceLabel, demo: session.demo };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function sanitizeSnapshot(raw: unknown): AssistantStoreSnapshot {
  if (!isRecord(raw)) return {};
  const cashBoxMode: CashBoxMode | undefined =
    raw.cashBoxMode === "monthly-reset" ||
    raw.cashBoxMode === "continuous" ||
    raw.cashBoxMode === "daily-zero"
      ? raw.cashBoxMode
      : undefined;
  return {
    products: Array.isArray(raw.products)
      ? (raw.products as ProductItem[])
      : [],
    partyRates: isRecord(raw.partyRates)
      ? (raw.partyRates as PartyRateMap)
      : {},
    partyChannels: isRecord(raw.partyChannels)
      ? (raw.partyChannels as Record<string, CustomerChannel>)
      : {},
    profiles: Array.isArray(raw.profiles)
      ? (raw.profiles as CashProfile[])
      : [],
    knownIncomeParties: stringArray(raw.knownIncomeParties),
    knownExpenseLabels: stringArray(raw.knownExpenseLabels),
    knownUdhariCustomers: stringArray(raw.knownUdhariCustomers),
    recentEntries: Array.isArray(raw.recentEntries)
      ? (raw.recentEntries as AssistantStoreSnapshot["recentEntries"])
      : [],
    udhariOrders: Array.isArray(raw.udhariOrders)
      ? (raw.udhariOrders as UdhariOrder[])
      : [],
    udhariPayments: Array.isArray(raw.udhariPayments)
      ? (raw.udhariPayments as UdhariPayment[])
      : [],
    reconciliations: Array.isArray(raw.reconciliations)
      ? (raw.reconciliations as AssistantStoreSnapshot["reconciliations"])
      : [],
    ...(typeof raw.todayOpeningCash === "number" &&
    Number.isFinite(raw.todayOpeningCash)
      ? { todayOpeningCash: raw.todayOpeningCash }
      : {}),
    ...(cashBoxMode ? { cashBoxMode } : {}),
    memories: Array.isArray(raw.memories)
      ? (raw.memories as AssistantMemory[])
      : [],
  };
}

function sanitizeRecentMessages(raw: unknown): AssistantRecentMessage[] {
  if (!Array.isArray(raw)) return [];
  const messages: AssistantRecentMessage[] = [];
  for (const item of raw.slice(-30)) {
    if (!isRecord(item)) continue;
    const role = item.role === "assistant" ? "assistant" : item.role === "user" ? "user" : null;
    if (!role) continue;
    const text = typeof item.text === "string" ? item.text.trim() : "";
    if (!text) continue;
    const entryRefs: AssistantEntryRef[] = [];
    if (Array.isArray(item.entryRefs)) {
      for (const ref of item.entryRefs) {
        if (!isRecord(ref)) continue;
        if (
          (ref.kind === "ledger_entry" ||
            ref.kind === "udhari_order" ||
            ref.kind === "udhari_payment") &&
          typeof ref.id === "string" &&
          typeof ref.date === "string" &&
          typeof ref.party === "string" &&
          typeof ref.amount === "number" &&
          Number.isFinite(ref.amount)
        ) {
          entryRefs.push({
            kind: ref.kind,
            id: ref.id,
            date: ref.date,
            party: ref.party,
            amount: ref.amount,
            ...(ref.mode === "cash" || ref.mode === "upi"
              ? { mode: ref.mode }
              : {}),
            ...(typeof ref.linkedEntryId === "string"
              ? { linkedEntryId: ref.linkedEntryId }
              : {}),
          });
        }
      }
    }
    messages.push({
      role,
      text,
      ...(entryRefs.length > 0 ? { entryRefs } : {}),
    });
  }
  return messages;
}

function errorResponse(
  reply: string,
  today: string,
  title: string,
  warning: string,
  errorCode: NonNullable<AssistantResponse["errorCode"]>,
  status: AssistantResponse["status"]
): AssistantResponse {
  return {
    status,
    reply,
    ops: [],
    errorCode,
    card: {
      status,
      title,
      subtitle: reply,
      date: today,
      lines: [],
      warning,
      actions: [],
    },
  };
}

function mergeMemories(
  clientMemories: AssistantMemory[] | undefined,
  serverMemories: AssistantMemory[]
): AssistantMemory[] {
  const seen = new Set<string>();
  const merged: AssistantMemory[] = [];
  for (const memory of [...(clientMemories ?? []), ...serverMemories]) {
    if (!memory || typeof memory.id !== "string" || typeof memory.note !== "string") {
      continue;
    }
    const key = memory.id || memory.note;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(memory);
  }
  return merged;
}

function normalizeConfirmDraft(raw: Record<string, unknown>): AssistantDraftAction | null {
  const normalized = normalizeParsedIntent(raw);
  if (!normalized) return null;
  const draft: AssistantDraftAction = normalized;
  if (raw.confirmedBackdate === true) draft.confirmedBackdate = true;
  if (raw.confirmed === true) draft.confirmed = true;
  return draft;
}

export async function POST(request: Request) {
  await connection();
  const auth = await requireAssistantAuth(request);
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { error: "Invalid JSON body" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  if (!isRecord(body)) {
    return Response.json(
      { error: "Invalid assistant request" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  let today: string;
  if (body.today === undefined || body.today === null || body.today === "") {
    today = getIstDateParts().today;
  } else if (typeof body.today === "string" && ISO_DATE_RE.test(body.today)) {
    today = body.today;
  } else {
    return Response.json(
      { error: "today must be YYYY-MM-DD" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const snapshot = sanitizeSnapshot(body.storeSnapshot);
  const recentMessages = sanitizeRecentMessages(body.recentMessages);
  const operatorProfileId =
    typeof body.operatorProfileId === "string" && body.operatorProfileId.trim()
      ? body.operatorProfileId.trim()
      : undefined;
  const operatorName =
    typeof body.operatorName === "string" && body.operatorName.trim()
      ? body.operatorName.trim()
      : undefined;
  // A demo session can never be escalated to live memory writes via the body.
  const demoMode = auth.demo === true || body.demoMode === true;

  // ---- Confirmed draft path: skip DeepSeek completely, <50ms deterministic ----
  const confirmRaw = body.confirmDraft;
  if (confirmRaw !== undefined && confirmRaw !== null) {
    if (!isRecord(confirmRaw)) {
      return Response.json(
        { error: "confirmDraft must be an object" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    const draft = normalizeConfirmDraft(confirmRaw);
    if (!draft) {
      return Response.json(
        { error: "Invalid confirmDraft intent" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    const response = evaluateParsedIntent(draft, {
      today,
      snapshot,
      ...(operatorProfileId ? { operatorProfileId } : {}),
      ...(operatorName ? { operatorName } : {}),
      recentMessages,
      confirmedBackdate: draft.confirmedBackdate === true || draft.confirmed === true,
    });
    return Response.json(response, { status: 200, headers: NO_STORE_HEADERS });
  }

  // ---- New message path: rate limit + DeepSeek parse + deterministic save ----
  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!message) {
    return Response.json(
      { error: "message must be a non-empty string" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  if (message.length > MAX_MESSAGE_LENGTH) {
    return Response.json(
      { error: `message too long (max ${MAX_MESSAGE_LENGTH} chars)` },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const limitKey = `${getClientIp(request)}::${auth.deviceLabel ?? "anon"}`;
  if (!checkAndConsumeDailyLimit(limitKey)) {
    const limited = errorResponse(
      "Daily assistant limit reached (200 messages/day). Kal dobara try karein — confirm buttons still work.",
      today,
      "Daily limit reached",
      "200 assistant messages per day per session",
      "invalid_request",
      "error"
    );
    return Response.json(limited, { status: 429, headers: NO_STORE_HEADERS });
  }

  // In demo mode the server memory store is never touched (no live read).
  const serverMemories = demoMode
    ? []
    : await listAssistantMemories({ demoMode: false });
  const snapshotWithMemories: AssistantStoreSnapshot = {
    ...snapshot,
    memories: mergeMemories(snapshot.memories, serverMemories),
  };

  const client: AssistantClientMode = body.client === "android" ? "android" : "web";

  if (client === "android") {
    const response = await runAndroidAssistantAgent({
      message,
      today,
      snapshot: snapshotWithMemories,
      recentMessages,
      ...(operatorProfileId ? { operatorProfileId } : {}),
      ...(operatorName ? { operatorName } : {}),
      demoMode,
      ...(demoMode
        ? {}
        : {
            persistMemory: (note: string) =>
              saveAssistantMemory(note, { demoMode: false }),
          }),
    });
    return Response.json(response, { status: 200, headers: NO_STORE_HEADERS });
  }

  const systemPrompt = buildAssistantSystemPrompt(snapshotWithMemories, today, client);
  const parsedOutcome = await parseAssistantMessage({
    message,
    systemPrompt,
    recentMessages,
  });

  if (!parsedOutcome.ok) {
    if (parsedOutcome.code === "missing_api_key") {
      const setup = errorResponse(
        "DEEPSEEK_API_KEY is not configured yet. Add it to .env.local and restart the server to use the AI assistant.",
        today,
        "AI assistant setup needed",
        "DEEPSEEK_API_KEY is not configured yet",
        "missing_api_key",
        "error"
      );
      return Response.json(setup, { status: 200, headers: NO_STORE_HEADERS });
    }
    const failure = errorResponse(
      parsedOutcome.error,
      today,
      "Assistant could not parse that",
      parsedOutcome.error,
      parsedOutcome.code,
      "error"
    );
    return Response.json(failure, { status: 200, headers: NO_STORE_HEADERS });
  }

  const parsedIntent: ParsedIntent = parsedOutcome.parsed;
  let response = evaluateParsedIntent(parsedIntent, {
    today,
    snapshot: snapshotWithMemories,
    ...(operatorProfileId ? { operatorProfileId } : {}),
    ...(operatorName ? { operatorName } : {}),
    recentMessages,
  });

  if (response.status === "memory_saved" && response.memoryAdded) {
    if (!demoMode) {
      const persisted = await saveAssistantMemory(response.memoryAdded.note, {
        demoMode: false,
      });
      if (persisted) {
        response = { ...response, memoryAdded: persisted };
      }
    }
    // Demo / local backend: keep the in-memory note so the client can store it locally.
  }

  return Response.json(response, { status: 200, headers: NO_STORE_HEADERS });
}
