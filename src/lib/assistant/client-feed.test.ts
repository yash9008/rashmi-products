import assert from "node:assert/strict";
import test from "node:test";
import {
  ASSISTANT_FEED_DEMO_STORAGE_KEY,
  ASSISTANT_FEED_MAX_MESSAGES,
  ASSISTANT_FEED_STORAGE_KEY,
  ASSISTANT_RECENT_MESSAGE_LIMIT,
  appendAssistantFeedMessage,
  buildRecentMessagesForAssistant,
  formatFeedDateDivider,
  getAssistantFeedStorageKey,
  readAssistantFeed,
  updateAssistantFeedMessage,
  writeAssistantFeed,
  type AssistantFeedMessage,
} from "@/lib/assistant/client-feed";
import type { AssistantEntryRef } from "@/lib/assistant/types";

function makeMessage(
  id: string,
  date: string,
  role: AssistantFeedMessage["role"] = "user",
  extra: Partial<AssistantFeedMessage> = {}
): AssistantFeedMessage {
  return {
    id,
    role,
    text: `msg ${id}`,
    createdAt: `${date}T10:00:00.000Z`,
    date,
    ...extra,
  };
}

function makeMemoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

test("uses separate live and demo localStorage keys", () => {
  assert.equal(getAssistantFeedStorageKey(false), ASSISTANT_FEED_STORAGE_KEY);
  assert.equal(getAssistantFeedStorageKey(true), ASSISTANT_FEED_DEMO_STORAGE_KEY);
  assert.notEqual(ASSISTANT_FEED_STORAGE_KEY, ASSISTANT_FEED_DEMO_STORAGE_KEY);
});

test("persists only the last 60 messages and round-trips cards", () => {
  const storage = makeMemoryStorage();
  const messages: AssistantFeedMessage[] = [];
  for (let i = 0; i < 75; i += 1) {
    messages.push(makeMessage(`m-${i}`, "2026-12-26"));
  }
  writeAssistantFeed(false, messages, storage);
  const stored = JSON.parse(storage.map.get(ASSISTANT_FEED_STORAGE_KEY) ?? "[]");
  assert.equal(stored.length, ASSISTANT_FEED_MAX_MESSAGES);

  const read = readAssistantFeed(false, storage);
  assert.equal(read.length, ASSISTANT_FEED_MAX_MESSAGES);
  assert.equal(read[0].id, "m-15");
  assert.equal(read[read.length - 1].id, "m-74");

  // Demo writes never touch the live key.
  writeAssistantFeed(true, [makeMessage("demo-1", "2026-12-26")], storage);
  assert.equal(readAssistantFeed(false, storage).length, ASSISTANT_FEED_MAX_MESSAGES);
  assert.equal(readAssistantFeed(true, storage).length, 1);
});

test("recent messages include only today's last 8 with entryRefs", () => {
  const ref: AssistantEntryRef = {
    kind: "ledger_entry",
    id: "entry-1",
    date: "2026-12-26",
    party: "Anand Sweets",
    amount: 450,
    mode: "cash",
  };
  const messages: AssistantFeedMessage[] = [];
  messages.push(makeMessage("yesterday", "2026-12-25", "assistant", { entryRefs: [ref] }));
  for (let i = 0; i < 12; i += 1) {
    messages.push(
      makeMessage(
        `today-${i}`,
        "2026-12-26",
        i % 2 === 0 ? "user" : "assistant",
        i === 11 ? { entryRefs: [ref] } : {}
      )
    );
  }

  const recent = buildRecentMessagesForAssistant(messages, "2026-12-26");
  assert.equal(recent.length, ASSISTANT_RECENT_MESSAGE_LIMIT);
  assert.equal(recent[0].text, "msg today-4");
  assert.equal(recent[recent.length - 1].text, "msg today-11");
  assert.equal(recent[recent.length - 1].entryRefs?.[0].id, "entry-1");
  assert.ok(recent.every((item) => item.text !== "msg yesterday"));

  // Another day gets none of today's history.
  assert.equal(buildRecentMessagesForAssistant(messages, "2026-12-24").length, 0);
});

test("formats Today / Yesterday date dividers", () => {
  assert.equal(
    formatFeedDateDivider("2026-12-26", "2026-12-26"),
    "Today · 26 Dec"
  );
  assert.equal(
    formatFeedDateDivider("2026-12-25", "2026-12-26"),
    "Yesterday · 25 Dec"
  );
  assert.equal(formatFeedDateDivider("2026-12-20", "2026-12-26"), "20 Dec");
});

test("append and update helpers trim and ignore unknown ids", () => {
  let list: AssistantFeedMessage[] = [];
  for (let i = 0; i < ASSISTANT_FEED_MAX_MESSAGES + 3; i += 1) {
    list = appendAssistantFeedMessage(list, makeMessage(`m-${i}`, "2026-12-26"));
  }
  assert.equal(list.length, ASSISTANT_FEED_MAX_MESSAGES);
  assert.equal(list[0].id, "m-3");

  const updated = updateAssistantFeedMessage(list, "m-10", (message) => ({
    ...message,
    text: "edited",
  }));
  assert.equal(updated.find((m) => m.id === "m-10")?.text, "edited");

  const missing = updateAssistantFeedMessage(list, "does-not-exist", (m) => m);
  assert.equal(missing, list);
});

test("drops corrupt persisted payloads and malformed messages safely", () => {
  const storage = makeMemoryStorage({
    [ASSISTANT_FEED_STORAGE_KEY]: "{not-json",
  });
  assert.deepEqual(readAssistantFeed(false, storage), []);

  const badPayload = JSON.stringify([
    { id: "ok", role: "user", text: "hi", date: "2026-12-26" },
    { id: "bad-role", role: "system", text: "no", date: "2026-12-26" },
    { id: "bad-date", role: "user", text: "no", date: "26-12-2026" },
    { id: "empty", role: "assistant", text: "", date: "2026-12-26" },
    { id: "bad-card", role: "assistant", text: "kept", date: "2026-12-26", card: { status: "nope" } },
  ]);
  const parsed = readAssistantFeed(false, makeMemoryStorage({
    [ASSISTANT_FEED_STORAGE_KEY]: badPayload,
  }));
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].id, "ok");
  assert.equal(parsed[1].id, "bad-card");
  assert.equal(parsed[1].card, undefined);
});
