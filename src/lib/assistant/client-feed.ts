import { formatShortDate, shiftDate } from "@/lib/format";
import type {
  AssistantCard,
  AssistantCardAction,
  AssistantCardLine,
  AssistantEntryRef,
  AssistantRateUpdateOffer,
  AssistantRecentMessage,
  AssistantStatus,
  ParsedIntent,
} from "@/lib/assistant/types";

export const ASSISTANT_FEED_MAX_MESSAGES = 60;
export const ASSISTANT_RECENT_MESSAGE_LIMIT = 8;
export const ASSISTANT_FEED_STORAGE_KEY = "rashmi-assistant-feed-v1";
export const ASSISTANT_FEED_DEMO_STORAGE_KEY = "rashmi-assistant-feed-demo-v1";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const VALID_STATUSES = new Set<AssistantStatus>([
  "saved",
  "needs_confirmation",
  "answer",
  "memory_saved",
  "error",
]);
const VALID_ACTION_KINDS = new Set<AssistantCardAction["kind"]>([
  "undo",
  "move_to_udhari",
  "move_to_cash",
  "confirm_cash",
  "confirm_upi",
  "confirm_udhari",
  "confirm_backdate",
  "update_default_rate",
]);
const VALID_TONES = new Set(["income", "expense", "udhari", "neutral"]);

export interface AssistantFeedMessageState {
  undone?: boolean;
  confirmed?: boolean;
  rateUpdated?: boolean;
  moved?: "udhari" | "cash";
}

/**
 * One visual chat bubble persisted in the single continuous feed. Only the
 * assistant's `text` + `entryRefs` ever travel back to `/api/assistant` as
 * recent context; `card` and `state` drive the receipt UI.
 */
export interface AssistantFeedMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  createdAt: string;
  /** IST YYYY-MM-DD the message was created on (drives dividers + history). */
  date: string;
  card?: AssistantCard;
  entryRefs?: AssistantEntryRef[];
  pendingDraft?: ParsedIntent;
  rateUpdateOffer?: AssistantRateUpdateOffer;
  state?: AssistantFeedMessageState;
}

export function getAssistantFeedStorageKey(demoMode: boolean): string {
  return demoMode
    ? ASSISTANT_FEED_DEMO_STORAGE_KEY
    : ASSISTANT_FEED_STORAGE_KEY;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function sanitizeEntryRefs(raw: unknown): AssistantEntryRef[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const refs: AssistantEntryRef[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    if (
      item.kind !== "ledger_entry" &&
      item.kind !== "udhari_order" &&
      item.kind !== "udhari_payment"
    ) {
      continue;
    }
    if (
      typeof item.id !== "string" ||
      typeof item.date !== "string" ||
      typeof item.party !== "string" ||
      typeof item.amount !== "number" ||
      !Number.isFinite(item.amount)
    ) {
      continue;
    }
    refs.push({
      kind: item.kind,
      id: item.id,
      date: item.date,
      party: item.party,
      amount: item.amount,
      ...(item.mode === "cash" || item.mode === "upi"
        ? { mode: item.mode }
        : {}),
      ...(typeof item.linkedEntryId === "string"
        ? { linkedEntryId: item.linkedEntryId }
        : {}),
    });
  }
  return refs.length > 0 ? refs : undefined;
}

function sanitizeCardLines(raw: unknown): AssistantCardLine[] {
  if (!Array.isArray(raw)) return [];
  const lines: AssistantCardLine[] = [];
  for (const item of raw) {
    if (!isRecord(item) || typeof item.label !== "string") continue;
    const tone =
      typeof item.tone === "string" && VALID_TONES.has(item.tone)
        ? (item.tone as AssistantCardLine["tone"])
        : undefined;
    lines.push({
      label: item.label,
      ...(typeof item.detail === "string" ? { detail: item.detail } : {}),
      ...(typeof item.amount === "number" && Number.isFinite(item.amount)
        ? { amount: item.amount }
        : {}),
      ...(tone ? { tone } : {}),
    });
  }
  return lines;
}

function sanitizeCardActions(raw: unknown): AssistantCardAction[] {
  if (!Array.isArray(raw)) return [];
  const actions: AssistantCardAction[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    if (
      typeof item.kind !== "string" ||
      !VALID_ACTION_KINDS.has(item.kind as AssistantCardAction["kind"])
    ) {
      continue;
    }
    actions.push({
      kind: item.kind as AssistantCardAction["kind"],
      label:
        typeof item.label === "string" && item.label.trim()
          ? item.label
          : item.kind,
      ...(isRecord(item.payload) ? { payload: item.payload } : {}),
    });
  }
  return actions;
}

function sanitizeCard(raw: unknown): AssistantCard | undefined {
  if (!isRecord(raw)) return undefined;
  if (
    typeof raw.status !== "string" ||
    !VALID_STATUSES.has(raw.status as AssistantStatus)
  ) {
    return undefined;
  }
  if (typeof raw.title !== "string" || typeof raw.date !== "string") {
    return undefined;
  }
  const totalTone =
    typeof raw.totalTone === "string" && VALID_TONES.has(raw.totalTone)
      ? (raw.totalTone as AssistantCard["totalTone"])
      : undefined;
  return {
    status: raw.status as AssistantStatus,
    title: raw.title,
    ...(typeof raw.subtitle === "string" ? { subtitle: raw.subtitle } : {}),
    date: raw.date,
    ...(typeof raw.party === "string" ? { party: raw.party } : {}),
    ...(typeof raw.badge === "string" ? { badge: raw.badge } : {}),
    lines: sanitizeCardLines(raw.lines),
    ...(typeof raw.totalAmount === "number" &&
    Number.isFinite(raw.totalAmount)
      ? { totalAmount: raw.totalAmount }
      : {}),
    ...(totalTone ? { totalTone } : {}),
    ...(typeof raw.warning === "string" ? { warning: raw.warning } : {}),
    actions: sanitizeCardActions(raw.actions),
  };
}

function sanitizeRateOffer(raw: unknown): AssistantRateUpdateOffer | undefined {
  if (!isRecord(raw)) return undefined;
  if (
    typeof raw.party !== "string" ||
    typeof raw.productId !== "string" ||
    typeof raw.productName !== "string" ||
    (raw.unit !== "pkt" && raw.unit !== "pc" && raw.unit !== "kg") ||
    typeof raw.rate !== "number" ||
    !Number.isFinite(raw.rate) ||
    raw.rate <= 0
  ) {
    return undefined;
  }
  return {
    party: raw.party,
    productId: raw.productId,
    productName: raw.productName,
    unit: raw.unit,
    rate: raw.rate,
  };
}

function sanitizeState(raw: unknown): AssistantFeedMessageState | undefined {
  if (!isRecord(raw)) return undefined;
  const state: AssistantFeedMessageState = {};
  if (raw.undone === true) state.undone = true;
  if (raw.confirmed === true) state.confirmed = true;
  if (raw.rateUpdated === true) state.rateUpdated = true;
  if (raw.moved === "udhari" || raw.moved === "cash") state.moved = raw.moved;
  return Object.keys(state).length > 0 ? state : undefined;
}

function sanitizePendingDraft(raw: unknown): ParsedIntent | undefined {
  if (!isRecord(raw) || typeof raw.intent !== "string") return undefined;
  return raw as unknown as ParsedIntent;
}

export function sanitizeAssistantFeedMessage(
  raw: unknown
): AssistantFeedMessage | null {
  if (!isRecord(raw)) return null;
  if (raw.role !== "user" && raw.role !== "assistant") return null;
  if (typeof raw.id !== "string" || !raw.id.trim()) return null;
  if (typeof raw.text !== "string") return null;
  if (typeof raw.date !== "string" || !ISO_DATE_RE.test(raw.date)) return null;

  const card = sanitizeCard(raw.card);
  // A message with neither text nor a card is unusable in the feed.
  if (!raw.text.trim() && !card) return null;

  const entryRefs = sanitizeEntryRefs(raw.entryRefs);
  const pendingDraft = sanitizePendingDraft(raw.pendingDraft);
  const rateUpdateOffer = sanitizeRateOffer(raw.rateUpdateOffer);
  const state = sanitizeState(raw.state);

  return {
    id: raw.id,
    role: raw.role,
    text: raw.text,
    createdAt:
      typeof raw.createdAt === "string" && raw.createdAt
        ? raw.createdAt
        : `${raw.date}T00:00:00.000Z`,
    date: raw.date,
    ...(card ? { card } : {}),
    ...(entryRefs ? { entryRefs } : {}),
    ...(pendingDraft ? { pendingDraft } : {}),
    ...(rateUpdateOffer ? { rateUpdateOffer } : {}),
    ...(state ? { state } : {}),
  };
}

type ReadableStorage = Pick<Storage, "getItem">;
type WritableStorage = Pick<Storage, "setItem">;

function defaultStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readAssistantFeed(
  demoMode: boolean,
  storage?: ReadableStorage
): AssistantFeedMessage[] {
  const target = storage ?? defaultStorage();
  if (!target) return [];
  try {
    const raw = target.getItem(getAssistantFeedStorageKey(demoMode));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const clean: AssistantFeedMessage[] = [];
    for (const item of parsed) {
      const message = sanitizeAssistantFeedMessage(item);
      if (message) clean.push(message);
    }
    return clean.slice(-ASSISTANT_FEED_MAX_MESSAGES);
  } catch {
    return [];
  }
}

export function writeAssistantFeed(
  demoMode: boolean,
  messages: AssistantFeedMessage[],
  storage?: WritableStorage
): void {
  const target = storage ?? defaultStorage();
  if (!target) return;
  try {
    target.setItem(
      getAssistantFeedStorageKey(demoMode),
      JSON.stringify(messages.slice(-ASSISTANT_FEED_MAX_MESSAGES))
    );
  } catch {
    // Ignore storage quota / private-mode failures cleanly.
  }
}

export function appendAssistantFeedMessage(
  messages: AssistantFeedMessage[],
  message: AssistantFeedMessage
): AssistantFeedMessage[] {
  return [...messages, message].slice(-ASSISTANT_FEED_MAX_MESSAGES);
}

export function updateAssistantFeedMessage(
  messages: AssistantFeedMessage[],
  id: string,
  updater: (message: AssistantFeedMessage) => AssistantFeedMessage
): AssistantFeedMessage[] {
  let changed = false;
  const next = messages.map((message) => {
    if (message.id !== id) return message;
    changed = true;
    return updater(message);
  });
  return changed ? next.slice(-ASSISTANT_FEED_MAX_MESSAGES) : messages;
}

/**
 * Only the last 8 messages created today are sent as `recentMessages`, keeping
 * `/api/assistant` latency low and stopping yesterday's conversation from
 * confusing a follow-up correction.
 */
export function buildRecentMessagesForAssistant(
  messages: AssistantFeedMessage[],
  todayISO: string
): AssistantRecentMessage[] {
  if (!todayISO) return [];
  return messages
    .filter((message) => message.date === todayISO && message.text.trim())
    .slice(-ASSISTANT_RECENT_MESSAGE_LIMIT)
    .map((message) => ({
      role: message.role,
      text: message.text.trim(),
      ...(message.entryRefs && message.entryRefs.length > 0
        ? { entryRefs: message.entryRefs }
        : {}),
    }));
}

export function formatFeedDateDivider(
  date: string,
  todayISO: string
): string {
  const short = formatShortDate(date);
  if (todayISO && date === todayISO) return `Today · ${short}`;
  if (todayISO && date === shiftDate(todayISO, -1)) {
    return `Yesterday · ${short}`;
  }
  return short;
}
