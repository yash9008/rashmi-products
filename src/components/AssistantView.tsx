"use client";

import * as React from "react";
import {
  Bookmark,
  ChevronRight,
  Loader2,
  MessageSquareText,
  Mic,
  SendHorizontal,
  Square,
  Trash2,
  WifiOff,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { AssistantReceiptCard } from "@/components/AssistantReceiptCard";
import { CurrencyAmount } from "@/components/CurrencyAmount";
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  appendAssistantFeedMessage,
  buildRecentMessagesForAssistant,
  formatFeedDateDivider,
  readAssistantFeed,
  updateAssistantFeedMessage,
  writeAssistantFeed,
  type AssistantFeedMessage,
} from "@/lib/assistant/client-feed";
import {
  buildConfirmDraftForAction,
  buildUndoOpsForEntryRefs,
  rateOfferFromAction,
} from "@/lib/assistant/client-ops";
import { buildAssistantStoreSnapshot } from "@/lib/assistant/client-snapshot";
import { formatShortDate, getTodayISO } from "@/lib/format";
import type {
  AssistantCardAction,
  AssistantMemory,
  AssistantRateUpdateOffer,
  AssistantRecentMessage,
  AssistantRequest,
  AssistantResponse,
} from "@/lib/assistant/types";
import type { LedgerStore } from "@/types/ledger";
import type { SyncOperation } from "@/types/sync";

interface AssistantViewProps {
  store: LedgerStore;
  todayISO: string;
  demoMode: boolean;
  activeProfileId?: string | null;
  activeProfileName?: string | null;
  todaySummary: { closingCash: number; dayNet: number } | null;
  onApplyOps: (ops: SyncOperation[]) => void;
  onUpdateDefaultRate: (offer: AssistantRateUpdateOffer) => void;
  onOpenCashbook: (date?: string) => void;
  onOpenUdhari: (customer?: string) => void;
}

const DEMO_MEMORIES_KEY = "rashmi-assistant-memories-demo-v1";
const QUICK_STARTS = [
  { label: "Anand Sweets", prefill: "Anand Sweets " },
  { label: "Suruchi Sweets", prefill: "Suruchi Sweets " },
  { label: "Add Expense", prefill: "Add expense " },
  { label: "Today's Total", send: "Today's Total" },
] as const;

function newFeedId(prefix: string): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function readDemoMemories(): AssistantMemory[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(DEMO_MEMORIES_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const memories: AssistantMemory[] = [];
    for (const item of parsed) {
      if (
        item &&
        typeof item === "object" &&
        typeof (item as AssistantMemory).id === "string" &&
        typeof (item as AssistantMemory).note === "string"
      ) {
        memories.push({
          id: (item as AssistantMemory).id,
          note: (item as AssistantMemory).note,
          createdAt:
            typeof (item as AssistantMemory).createdAt === "string"
              ? (item as AssistantMemory).createdAt
              : new Date().toISOString(),
        });
      }
    }
    return memories;
  } catch {
    return [];
  }
}

function writeDemoMemories(memories: AssistantMemory[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(DEMO_MEMORIES_KEY, JSON.stringify(memories));
  } catch {
    // Ignore storage quota failures.
  }
}

function formatMemoryDate(createdAt: string): string {
  const datePart = createdAt.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) return "";
  try {
    return formatShortDate(datePart);
  } catch {
    return "";
  }
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}
interface SpeechRecognitionErrorEventLike {
  error?: string;
}
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}
type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const speechWindow = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition ?? null;
}

export function AssistantView({
  store,
  todayISO,
  demoMode,
  activeProfileId,
  activeProfileName,
  todaySummary,
  onApplyOps,
  onUpdateDefaultRate,
  onOpenCashbook,
  onOpenUdhari,
}: AssistantViewProps) {
  const [messages, setMessages] = React.useState<AssistantFeedMessage[]>(() =>
    readAssistantFeed(demoMode)
  );
  const [sending, setSending] = React.useState(false);
  const [busy, setBusy] = React.useState<{
    messageId: string;
    kind: AssistantCardAction["kind"];
  } | null>(null);
  const [input, setInput] = React.useState("");
  const [online, setOnline] = React.useState(() =>
    typeof navigator === "undefined" ? true : navigator.onLine
  );
  const [voiceSupported] = React.useState(() =>
    Boolean(getSpeechRecognitionCtor())
  );
  const [listening, setListening] = React.useState(false);
  const [clearArmed, setClearArmed] = React.useState(false);

  const [memoriesOpen, setMemoriesOpen] = React.useState(false);
  const [memories, setMemories] = React.useState<AssistantMemory[]>([]);
  const [memoriesLoading, setMemoriesLoading] = React.useState(false);
  const [memoriesError, setMemoriesError] = React.useState<string | null>(null);
  const [deletingMemoryId, setDeletingMemoryId] = React.useState<string | null>(
    null
  );
  const [demoMemories, setDemoMemories] = React.useState<AssistantMemory[]>(() =>
    readDemoMemories()
  );

  const messagesRef = React.useRef<AssistantFeedMessage[]>(messages);
  const [initialMessageIds] = React.useState<Set<string>>(
    () => new Set(messages.map((m) => m.id))
  );
  const sendingRef = React.useRef(false);
  const busyMessageIdRef = React.useRef<string | null>(null);
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);
  const endRef = React.useRef<HTMLDivElement>(null);
  const firstScrollRef = React.useRef(true);
  const clearTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const recognitionRef = React.useRef<SpeechRecognitionLike | null>(null);
  const voicePrefixRef = React.useRef("");
  const voiceFinalRef = React.useRef("");
  const voiceLangRef = React.useRef("mr-IN");

  const effectiveToday = todayISO || getTodayISO();

  const resizeTextarea = React.useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const next = Math.min(Math.max(el.scrollHeight, 44), 160);
    el.style.height = `${next}px`;
  }, []);

  React.useEffect(() => {
    resizeTextarea();
  }, [input, resizeTextarea]);

  const applyFeed = React.useCallback(
    (
      updater: (prev: AssistantFeedMessage[]) => AssistantFeedMessage[]
    ) => {
      const next = updater(messagesRef.current);
      messagesRef.current = next;
      setMessages(next);
      writeAssistantFeed(demoMode, next);
    },
    [demoMode]
  );

  // Track online/offline so the composer can block sends with a calm notice.
  // The initial value is read lazily; listeners only push later transitions.
  React.useEffect(() => {
    const update = () => {
      setOnline(navigator.onLine);
    };
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  // Keep the conversation pinned to the latest message.
  React.useEffect(() => {
    const node = endRef.current;
    if (!node) return;
    node.scrollIntoView({
      block: "end",
      behavior: firstScrollRef.current ? "auto" : "smooth",
    });
    firstScrollRef.current = false;
  }, [messages, sending]);

  React.useEffect(() => {
    return () => {
      if (clearTimerRef.current) clearTimeout(clearTimerRef.current);
      const recognition = recognitionRef.current;
      recognitionRef.current = null;
      if (recognition) {
        try {
          recognition.abort();
        } catch {
          // Ignore abort failures on teardown.
        }
      }
    };
  }, []);

  const addDemoMemory = React.useCallback((memory: AssistantMemory) => {
    const existing = readDemoMemories();
    const next = [...existing.filter((item) => item.id !== memory.id), memory];
    writeDemoMemories(next);
    setDemoMemories(next);
  }, []);

  const appendAssistantError = React.useCallback(
    (text: string) => {
      const nowIso = new Date().toISOString();
      const message: AssistantFeedMessage = {
        id: newFeedId("a"),
        role: "assistant",
        text,
        createdAt: nowIso,
        date: effectiveToday,
        card: {
          status: "error",
          title: "Assistant unavailable",
          subtitle: text,
          date: effectiveToday,
          lines: [],
          actions: [],
        },
      };
      applyFeed((prev) => appendAssistantFeedMessage(prev, message));
    },
    [applyFeed, effectiveToday]
  );

  const handleSend = React.useCallback(
    async (rawText?: string) => {
      const text = (rawText ?? input).trim();
      if (!text || sendingRef.current) return;
      if (typeof navigator !== "undefined" && !navigator.onLine) return;

      const today = effectiveToday;
      // History must be the messages BEFORE this new user message.
      const recentMessages = buildRecentMessagesForAssistant(
        messagesRef.current,
        today
      );

      if (rawText === undefined) {
        setInput("");
        requestAnimationFrame(resizeTextarea);
      }

      sendingRef.current = true;
      setSending(true);

      const userMessage: AssistantFeedMessage = {
        id: newFeedId("u"),
        role: "user",
        text,
        createdAt: new Date().toISOString(),
        date: today,
      };
      applyFeed((prev) => appendAssistantFeedMessage(prev, userMessage));

      try {
        const body: AssistantRequest = {
          message: text,
          today,
          client: "web",
          ...(activeProfileId ? { operatorProfileId: activeProfileId } : {}),
          ...(activeProfileName ? { operatorName: activeProfileName } : {}),
          recentMessages,
          storeSnapshot: buildAssistantStoreSnapshot(store, {
            today,
            memories: demoMode ? demoMemories : undefined,
          }),
          demoMode,
        };
        const res = await fetch("/api/assistant", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as {
            error?: string;
          };
          appendAssistantError(
            data.error || `Assistant request failed (${res.status}).`
          );
          return;
        }
        const data = (await res.json()) as AssistantResponse;
        if (data.ops && data.ops.length > 0) onApplyOps(data.ops);
        if (data.memoryAdded && demoMode) addDemoMemory(data.memoryAdded);

        const assistantMessage: AssistantFeedMessage = {
          id: newFeedId("a"),
          role: "assistant",
          text: data.reply || data.card?.title || "Done.",
          createdAt: new Date().toISOString(),
          date: today,
          ...(data.card ? { card: data.card } : {}),
          ...(data.entryRefs && data.entryRefs.length > 0
            ? { entryRefs: data.entryRefs }
            : {}),
          ...(data.pendingDraft ? { pendingDraft: data.pendingDraft } : {}),
          ...(data.rateUpdateOffer
            ? { rateUpdateOffer: data.rateUpdateOffer }
            : {}),
        };
        applyFeed((prev) => appendAssistantFeedMessage(prev, assistantMessage));
      } catch {
        appendAssistantError(
          "Could not reach the assistant. Check your connection and try again."
        );
      } finally {
        sendingRef.current = false;
        setSending(false);
        requestAnimationFrame(() => textareaRef.current?.focus());
      }
    },
    [
      input,
      effectiveToday,
      activeProfileId,
      activeProfileName,
      store,
      demoMode,
      demoMemories,
      onApplyOps,
      applyFeed,
      addDemoMemory,
      appendAssistantError,
      resizeTextarea,
    ]
  );

  const handleCardAction = React.useCallback(
    async (message: AssistantFeedMessage, action: AssistantCardAction) => {
      if (busyMessageIdRef.current) return;
      if (message.state?.undone) return;

      if (action.kind === "undo") {
        const refs = message.entryRefs ?? [];
        if (refs.length === 0) return;
        const ops = buildUndoOpsForEntryRefs(refs);
        if (ops.length > 0) onApplyOps(ops);
        applyFeed((prev) =>
          updateAssistantFeedMessage(prev, message.id, (current) => ({
            ...current,
            text: `Removed ${refs.length} ${refs.length === 1 ? "entry" : "entries"}.`,
            entryRefs: [],
            pendingDraft: undefined,
            state: { ...current.state, undone: true },
            card: current.card
              ? { ...current.card, badge: "Undone", actions: [] }
              : current.card,
          }))
        );
        toast("Entry undone — removed from ledger");
        return;
      }

      if (action.kind === "update_default_rate") {
        const offer = message.rateUpdateOffer ?? rateOfferFromAction(action);
        if (!offer) return;
        onUpdateDefaultRate(offer);
        applyFeed((prev) =>
          updateAssistantFeedMessage(prev, message.id, (current) => ({
            ...current,
            state: { ...current.state, rateUpdated: true },
            card: current.card
              ? {
                  ...current.card,
                  actions: current.card.actions.filter(
                    (item) => item.kind !== "update_default_rate"
                  ),
                }
              : current.card,
          }))
        );
        toast.success("Default rate updated");
        return;
      }

      const draft = buildConfirmDraftForAction(action, message.pendingDraft);
      if (!draft) {
        toast.error("Nothing to confirm");
        return;
      }

      busyMessageIdRef.current = message.id;
      setBusy({ messageId: message.id, kind: action.kind });
      try {
        const today = effectiveToday;
        const refs = message.entryRefs ?? [];
        const recentMessages: AssistantRecentMessage[] =
          draft.intent === "patch_previous" && refs.length > 0
            ? [
                {
                  role: "assistant",
                  text: message.card?.title || "Previous entry",
                  entryRefs: refs,
                },
              ]
            : buildRecentMessagesForAssistant(messagesRef.current, today);

        const body: AssistantRequest = {
          message: "",
          today,
          client: "web",
          ...(activeProfileId ? { operatorProfileId: activeProfileId } : {}),
          ...(activeProfileName ? { operatorName: activeProfileName } : {}),
          recentMessages,
          storeSnapshot: buildAssistantStoreSnapshot(store, {
            today,
            memories: demoMode ? demoMemories : undefined,
          }),
          demoMode,
          confirmDraft: draft,
        };
        const res = await fetch("/api/assistant", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as {
            error?: string;
          };
          toast.error(data.error || `Could not update (${res.status})`);
          return;
        }
        const data = (await res.json()) as AssistantResponse;
        if (data.ops && data.ops.length > 0) onApplyOps(data.ops);
        if (data.memoryAdded && demoMode) addDemoMemory(data.memoryAdded);

        applyFeed((prev) =>
          updateAssistantFeedMessage(prev, message.id, (current) => {
            const nextCard = data.card ?? current.card;
            const nextEntryRefs =
              data.entryRefs ??
              (data.status === "saved" ? [] : current.entryRefs);
            return {
              ...current,
              text: data.reply || current.text,
              ...(nextCard ? { card: nextCard } : {}),
              entryRefs: nextEntryRefs,
              pendingDraft: data.pendingDraft,
              rateUpdateOffer: data.rateUpdateOffer,
              state: {
                ...current.state,
                ...(data.status === "saved" ? { confirmed: true } : {}),
                ...(action.kind === "move_to_udhari" &&
                data.status === "saved"
                  ? { moved: "udhari" as const }
                  : {}),
                ...(action.kind === "move_to_cash" && data.status === "saved"
                  ? { moved: "cash" as const }
                  : {}),
              },
            };
          })
        );
      } catch {
        toast.error("Could not reach the assistant. Try again.");
      } finally {
        busyMessageIdRef.current = null;
        setBusy(null);
      }
    },
    [
      effectiveToday,
      activeProfileId,
      activeProfileName,
      store,
      demoMode,
      demoMemories,
      onApplyOps,
      applyFeed,
      addDemoMemory,
      onUpdateDefaultRate,
    ]
  );

  const loadMemories = React.useCallback(async () => {
    setMemoriesLoading(true);
    setMemoriesError(null);
    try {
      const res = await fetch("/api/assistant/memories", { cache: "no-store" });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || "Could not load memories");
      }
      const data = (await res.json()) as { memories?: AssistantMemory[] };
      setMemories(Array.isArray(data.memories) ? data.memories : []);
    } catch (err) {
      setMemoriesError(
        err instanceof Error ? err.message : "Could not load memories"
      );
    } finally {
      setMemoriesLoading(false);
    }
  }, []);

  const handleMemoriesOpenChange = (open: boolean) => {
    setMemoriesOpen(open);
    if (!open) return;
    if (demoMode) {
      setMemories(readDemoMemories());
      setMemoriesError(null);
      setMemoriesLoading(false);
      return;
    }
    void loadMemories();
  };

  const handleDeleteMemory = async (id: string) => {
    if (deletingMemoryId) return;
    if (demoMode) {
      const next = readDemoMemories().filter((memory) => memory.id !== id);
      writeDemoMemories(next);
      setDemoMemories(next);
      setMemories(next);
      return;
    }
    setDeletingMemoryId(id);
    try {
      const res = await fetch(
        `/api/assistant/memories?id=${encodeURIComponent(id)}`,
        { method: "DELETE" }
      );
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || "Could not delete memory");
      }
      setMemories((prev) => prev.filter((memory) => memory.id !== id));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete memory");
    } finally {
      setDeletingMemoryId(null);
    }
  };

  const handleClearFeed = () => {
    if (!clearArmed) {
      setClearArmed(true);
      if (clearTimerRef.current) clearTimeout(clearTimerRef.current);
      clearTimerRef.current = setTimeout(() => setClearArmed(false), 3500);
      return;
    }
    if (clearTimerRef.current) {
      clearTimeout(clearTimerRef.current);
      clearTimerRef.current = null;
    }
    setClearArmed(false);
    messagesRef.current = [];
    setMessages([]);
    writeAssistantFeed(demoMode, []);
    toast("Chat view cleared — ledger entries untouched");
  };

  const stopListening = React.useCallback(() => {
    const recognition = recognitionRef.current;
    recognitionRef.current = null;
    setListening(false);
    if (recognition) {
      try {
        recognition.stop();
      } catch {
        try {
          recognition.abort();
        } catch {
          // Ignore.
        }
      }
    }
  }, []);

  const startListening = React.useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;
    try {
      const recognition = new Ctor();
      recognitionRef.current = recognition;
      voiceLangRef.current = "mr-IN";
      voicePrefixRef.current = input.trim() ? `${input.trimEnd()} ` : "";
      voiceFinalRef.current = "";
      recognition.lang = "mr-IN";
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.onresult = (event) => {
        let interim = "";
        let finalAdd = "";
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const result = event.results[i];
          const transcript = result?.[0]?.transcript ?? "";
          if (result?.isFinal) finalAdd += transcript;
          else interim += transcript;
        }
        if (finalAdd) {
          const spacer =
            voiceFinalRef.current && !voiceFinalRef.current.endsWith(" ")
              ? " "
              : "";
          voiceFinalRef.current = `${voiceFinalRef.current}${spacer}${finalAdd}`;
        }
        const composed =
          `${voicePrefixRef.current}${voiceFinalRef.current}${
            interim
              ? `${voiceFinalRef.current ? " " : ""}${interim}`
              : ""
          }`.replace(/\s+/g, " ");
        setInput(composed);
      };
      recognition.onerror = (event) => {
        if (
          event.error === "language-not-supported" &&
          voiceLangRef.current === "mr-IN"
        ) {
          voiceLangRef.current = "hi-IN";
          try {
            recognition.lang = "hi-IN";
            recognition.start();
            return;
          } catch {
            // Fall through to stop.
          }
        }
        if (
          event.error === "not-allowed" ||
          event.error === "service-not-allowed"
        ) {
          toast.error("Microphone permission is needed for voice input");
        }
        setListening(false);
      };
      recognition.onend = () => {
        if (recognitionRef.current === recognition) {
          recognitionRef.current = null;
        }
        setListening(false);
        requestAnimationFrame(() => textareaRef.current?.focus());
      };
      recognition.start();
      setListening(true);
    } catch {
      setListening(false);
      toast.error("Could not start voice input");
    }
  }, [input]);

  const focusComposerWith = (text: string) => {
    setInput(text);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      const end = el.value.length;
      try {
        el.setSelectionRange(end, end);
      } catch {
        // Some mobile keyboards disallow selection changes.
      }
      resizeTextarea();
    });
  };

  const canSend = Boolean(input.trim()) && !sending && online;
  const showQuickStarts = input.trim().length === 0 && !sending;

  return (
    <main className="flex min-h-0 flex-1 flex-col">
      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 pt-3 sm:px-6 sm:pt-4">
        {/* Header strip: live summary + quiet Memories / Clear chat view */}
        <div className="flex flex-col gap-2 pb-3 sm:flex-row sm:items-center sm:justify-between">
          {todaySummary ? (
            <button
              type="button"
              onClick={() => onOpenCashbook()}
              aria-label="Open Cashbook for today's closing cash"
              className="group flex min-h-[44px] flex-1 items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2 text-left shadow-[0_1px_2px_rgba(22,22,20,0.03)] transition-colors hover:bg-surface-warm focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] sm:min-h-[38px]"
            >
              <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                <span className="text-xs text-muted-foreground">
                  Closing cash
                </span>
                <CurrencyAmount
                  value={todaySummary.closingCash}
                  className="text-[13px] font-semibold text-foreground"
                />
                <span
                  aria-hidden="true"
                  className="text-xs text-muted-foreground"
                >
                  ·
                </span>
                <span className="text-xs text-muted-foreground">Today</span>
                <CurrencyAmount
                  value={todaySummary.dayNet}
                  signed
                  className={cn(
                    "text-[13px] font-medium",
                    todaySummary.dayNet > 0
                      ? "text-income"
                      : todaySummary.dayNet < 0
                        ? "text-expense"
                        : "text-muted-foreground"
                  )}
                />
              </span>
              <ChevronRight
                className="size-4 shrink-0 text-muted-foreground transition-transform duration-150 ease-[var(--ease-out)] group-hover:translate-x-0.5"
                strokeWidth={1.6}
                aria-hidden="true"
              />
            </button>
          ) : (
            <div className="min-h-[44px] sm:min-h-[38px]" />
          )}

          <div className="flex shrink-0 items-center justify-end gap-1 sm:justify-start">
            <Popover open={memoriesOpen} onOpenChange={handleMemoriesOpenChange}>
              <PopoverTrigger
                render={
                  <button
                    type="button"
                    aria-label="Saved assistant memories"
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring sm:min-h-[32px]"
                  >
                    <Bookmark
                      className="size-3.5 shrink-0"
                      strokeWidth={1.6}
                      aria-hidden="true"
                    />
                    <span>Memories</span>
                  </button>
                }
              />
              <PopoverContent
                align="end"
                className="w-[min(20rem,calc(100vw-2rem))] p-3"
              >
                <PopoverHeader className="gap-0.5 px-0.5">
                  <PopoverTitle className="text-xs font-semibold">
                    Memories
                  </PopoverTitle>
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    Things you asked the assistant to remember.
                  </p>
                </PopoverHeader>
                {demoMode && (
                  <p className="rounded-lg border border-border bg-surface-warm px-2.5 py-2 text-[11.5px] leading-relaxed text-muted-foreground">
                    Demo Mode keeps memories in this browser only — live
                    memories are never read or changed.
                  </p>
                )}
                <div className="flex max-h-64 flex-col gap-1.5 overflow-y-auto overscroll-contain">
                  {memoriesLoading ? (
                    <p className="flex items-center gap-2 px-1 py-2 text-xs text-muted-foreground">
                      <Loader2
                        className="size-3.5 animate-spin"
                        strokeWidth={1.6}
                        aria-hidden="true"
                      />
                      Loading…
                    </p>
                  ) : memoriesError ? (
                    <div className="flex flex-col items-start gap-1.5 rounded-lg border border-expense/25 bg-expense-soft px-2.5 py-2 text-xs text-expense">
                      <span>{memoriesError}</span>
                      <button
                        type="button"
                        onClick={() => void loadMemories()}
                        className="font-semibold underline-offset-2 hover:underline"
                      >
                        Try again
                      </button>
                    </div>
                  ) : memories.length === 0 ? (
                    <p className="px-1 py-2 text-xs leading-relaxed text-muted-foreground">
                      No memories yet. Say “remember …” in chat to save one.
                    </p>
                  ) : (
                    memories.map((memory) => {
                      const dateLabel = formatMemoryDate(memory.createdAt);
                      return (
                        <div
                          key={memory.id}
                          className="flex items-start justify-between gap-2 rounded-lg border border-border bg-card px-2.5 py-2"
                        >
                          <div className="flex min-w-0 flex-col gap-0.5">
                            <span className="text-xs leading-snug break-words text-foreground">
                              {memory.note}
                            </span>
                            {dateLabel && (
                              <span className="num-tabular text-[10px] text-muted-foreground">
                                {dateLabel}
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleDeleteMemory(memory.id)}
                            disabled={deletingMemoryId === memory.id}
                            aria-label={`Delete memory: ${memory.note}`}
                            className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-expense-soft hover:text-expense focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring disabled:opacity-50"
                          >
                            {deletingMemoryId === memory.id ? (
                              <Loader2
                                className="size-3.5 animate-spin"
                                strokeWidth={1.6}
                                aria-hidden="true"
                              />
                            ) : (
                              <Trash2
                                className="size-3.5"
                                strokeWidth={1.6}
                                aria-hidden="true"
                              />
                            )}
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              </PopoverContent>
            </Popover>

            <button
              type="button"
              onClick={handleClearFeed}
              disabled={messages.length === 0}
              title="Clears this chat view only — never deletes ledger entries"
              className={cn(
                "inline-flex min-h-[44px] items-center rounded-lg px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-40 sm:min-h-[32px]",
                clearArmed
                  ? "bg-expense-soft text-expense hover:bg-expense-soft/80"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              )}
            >
              {clearArmed ? "Confirm clear?" : "Clear chat view"}
            </button>
          </div>
        </div>

        {/* Single continuous feed */}
        <div className="flex flex-1 flex-col gap-3 pb-4">
          {messages.length === 0 && !sending ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 py-10 text-center sm:py-16">
              <div className="flex size-11 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground shadow-[0_1px_2px_rgba(22,22,20,0.03)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
                <MessageSquareText
                  className="size-5"
                  strokeWidth={1.6}
                  aria-hidden="true"
                />
              </div>
              <div className="flex flex-col gap-1">
                <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-foreground">
                  What should we log?
                </h2>
                <p className="max-w-sm text-[13px] leading-relaxed text-muted-foreground">
                  Write or speak in Marathi, Hindi, or English — sales,
                  expenses, Udhari, corrections, or “Today&apos;s Total”.
                </p>
              </div>
            </div>
          ) : (
            messages.map((message, index) => {
              const previous = index > 0 ? messages[index - 1] : null;
              const showDivider =
                !previous || previous.date !== message.date;
              const refs = message.entryRefs ?? [];
              const cardStatus = message.card?.status;
              const canViewCashbook =
                cardStatus === "saved" &&
                refs.some(
                  (ref) =>
                    ref.kind === "ledger_entry" || ref.kind === "udhari_payment"
                );
              const canViewUdhari =
                cardStatus === "saved" &&
                refs.some(
                  (ref) =>
                    ref.kind === "udhari_order" || ref.kind === "udhari_payment"
                );

              return (
                <React.Fragment key={message.id}>
                  {showDivider && (
                    <div className="my-1 flex items-center gap-3">
                      <span
                        aria-hidden="true"
                        className="h-px flex-1 bg-border"
                      />
                      <span className="text-[11px] font-medium text-muted-foreground">
                        {formatFeedDateDivider(message.date, effectiveToday)}
                      </span>
                      <span
                        aria-hidden="true"
                        className="h-px flex-1 bg-border"
                      />
                    </div>
                  )}
                  {message.role === "user" ? (
                    <div
                      className={cn(
                        "flex justify-end",
                        !initialMessageIds.has(message.id) &&
                          "motion-card-enter"
                      )}
                    >
                      <div className="max-w-[85%] rounded-2xl rounded-br-md bg-primary px-3.5 py-2.5 text-sm leading-relaxed break-words whitespace-pre-wrap text-primary-foreground">
                        {message.text}
                      </div>
                    </div>
                  ) : message.card ? (
                    <div
                      className={cn(
                        !initialMessageIds.has(message.id) &&
                          "motion-card-enter"
                      )}
                    >
                      <AssistantReceiptCard
                        card={message.card}
                        messageState={message.state}
                        hasRateUpdateOffer={Boolean(message.rateUpdateOffer)}
                        busy={busy?.messageId === message.id}
                        busyActionKind={
                          busy?.messageId === message.id ? busy.kind : undefined
                        }
                        canViewCashbook={canViewCashbook}
                        canViewUdhari={canViewUdhari}
                        onAction={(action) => {
                          void handleCardAction(message, action);
                        }}
                        onViewCashbook={() =>
                          onOpenCashbook(message.card?.date || effectiveToday)
                        }
                        onViewUdhari={() =>
                          onOpenUdhari(message.card?.party)
                        }
                      />
                    </div>
                  ) : (
                    <div
                      className={cn(
                        "flex justify-start",
                        !initialMessageIds.has(message.id) &&
                          "motion-card-enter"
                      )}
                    >
                      <div className="max-w-[90%] rounded-2xl rounded-bl-md border border-border bg-card px-3.5 py-2.5 text-sm leading-relaxed break-words whitespace-pre-wrap text-foreground">
                        {message.text}
                      </div>
                    </div>
                  )}
                </React.Fragment>
              );
            })
          )}

          {sending && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-2 self-start rounded-full border border-border bg-card px-3 py-1.5 text-xs text-muted-foreground"
            >
              <Loader2
                className="size-3.5 animate-spin"
                strokeWidth={1.6}
                aria-hidden="true"
              />
              <span>Understanding…</span>
            </div>
          )}
          <div ref={endRef} className="scroll-mb-44" aria-hidden="true" />
        </div>

        {/* Sticky composer */}
        <div className="sticky bottom-[calc(3.5rem+env(safe-area-inset-bottom,0px))] z-10 -mx-4 mt-auto border-t border-border bg-background/90 px-4 pt-2.5 pb-3 backdrop-blur-md sm:-mx-6 sm:px-6 md:bottom-0">
          {!online && (
            <div
              role="status"
              className="mb-2 flex items-start gap-2 rounded-lg border border-warning/25 bg-warning-soft px-3 py-2 text-xs leading-relaxed text-warning"
            >
              <WifiOff
                className="mt-0.5 size-3.5 shrink-0"
                strokeWidth={1.6}
                aria-hidden="true"
              />
              <span>
                Offline — switch to Cashbook in the menu to log entries offline
              </span>
            </div>
          )}

          {showQuickStarts && (
            <div className="flex gap-1.5 overflow-x-auto pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {QUICK_STARTS.map((quick) => (
                <button
                  key={quick.label}
                  type="button"
                  onClick={() => {
                    if ("send" in quick) {
                      void handleSend(quick.send);
                      requestAnimationFrame(() =>
                        textareaRef.current?.focus()
                      );
                    } else {
                      focusComposerWith(quick.prefill);
                    }
                  }}
                  disabled={!online || sending}
                  className="inline-flex min-h-[44px] shrink-0 items-center rounded-full border border-transparent bg-muted px-3.5 text-xs font-medium text-body-ink transition-[scale,background-color,color] duration-150 ease-[var(--ease-out)] hover:bg-surface-warm hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50 sm:min-h-[32px]"
                >
                  {quick.label}
                </button>
              ))}
            </div>
          )}

          <div className="rounded-xl border border-input bg-card shadow-[0_1px_2px_rgba(22,22,20,0.03)] transition-[border-color,box-shadow] duration-150 ease-[var(--ease-out)] focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/25 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
            <textarea
              ref={textareaRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              rows={1}
              placeholder="Bolun kinva lihun sanga… e.g. “Anand Sweets 10 pkt puranpoli 50, cash”"
              aria-label="Message the assistant"
              className="block max-h-40 min-h-[44px] w-full resize-none bg-transparent px-3.5 pt-3 pb-1 text-base leading-snug text-foreground outline-none placeholder:text-muted-foreground/80 sm:text-sm"
            />
            <div className="flex items-center justify-between gap-2 px-2 pb-2">
              <span className="hidden min-w-0 truncate text-[11px] text-muted-foreground sm:inline">
                Enter to send · Shift+Enter new line
              </span>
              <div className="ml-auto flex shrink-0 items-center gap-1.5">
                {voiceSupported && (
                  <button
                    type="button"
                    onClick={() => {
                      if (listening) stopListening();
                      else startListening();
                    }}
                    disabled={!online || sending}
                    aria-label={
                      listening ? "Stop voice input" : "Voice input"
                    }
                    aria-pressed={listening}
                    className={cn(
                      "relative inline-flex size-11 shrink-0 items-center justify-center rounded-lg transition-[scale,background-color,color] duration-150 ease-[var(--ease-out)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50",
                      listening
                        ? "bg-expense-soft text-expense ring-2 ring-expense/20"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground"
                    )}
                  >
                    {listening ? (
                      <Square
                        className="size-4"
                        strokeWidth={1.6}
                        aria-hidden="true"
                      />
                    ) : (
                      <Mic
                        className="size-[18px]"
                        strokeWidth={1.6}
                        aria-hidden="true"
                      />
                    )}
                    {listening && (
                      <span
                        aria-hidden="true"
                        className="absolute top-1.5 right-1.5 size-1.5 animate-pulse rounded-full bg-expense motion-reduce:animate-none"
                      />
                    )}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleSend()}
                  disabled={!canSend}
                  aria-label="Send message"
                  className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-primary px-3.5 text-xs font-semibold text-primary-foreground transition-[scale,background-color] duration-150 ease-[var(--ease-out)] hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring active:scale-[0.97] disabled:pointer-events-none disabled:opacity-40 sm:h-10"
                >
                  {sending ? (
                    <Loader2
                      className="size-4 animate-spin"
                      strokeWidth={1.6}
                      aria-hidden="true"
                    />
                  ) : (
                    <SendHorizontal
                      className="size-4"
                      strokeWidth={1.6}
                      aria-hidden="true"
                    />
                  )}
                  <span>Send</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
