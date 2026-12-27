import assert from "node:assert/strict";
import test from "node:test";
import { normalizeParsedIntent } from "@/lib/assistant/deepseek";
import {
  evaluateParsedIntent,
  type EvaluateContext,
} from "@/lib/assistant/engine";
import {
  buildAssistantChatMessages,
  buildAssistantSystemPrompt,
  buildRecentLedgerContext,
  loadAssistantSoul,
} from "@/lib/assistant/prompt";
import type {
  AssistantRecentEntry,
  AssistantRecentMessage,
  AssistantStoreSnapshot,
} from "@/lib/assistant/types";
import type { UdhariOrder, UdhariPayment } from "@/types/ledger";

const TODAY = "2026-12-26";
const YESTERDAY = "2026-12-25";
const FIXED_NOW = new Date("2026-12-26T10:00:00.000Z");

function makeSnapshot(
  overrides: Partial<AssistantStoreSnapshot> = {}
): AssistantStoreSnapshot {
  return {
    products: [],
    partyRates: {},
    partyChannels: {},
    profiles: [],
    knownIncomeParties: [],
    knownExpenseLabels: [],
    knownUdhariCustomers: [],
    recentEntries: [],
    udhariOrders: [],
    udhariPayments: [],
    reconciliations: [],
    cashBoxMode: "continuous",
    ...overrides,
  };
}

function makeCtx(
  snapshot: AssistantStoreSnapshot,
  overrides: Partial<EvaluateContext> = {}
): EvaluateContext {
  let counter = 0;
  return {
    today: TODAY,
    snapshot,
    now: () => FIXED_NOW,
    idFactory: (prefix) => `${prefix}-test-${++counter}`,
    ...overrides,
  };
}

function entryItem(
  id: string,
  date: string,
  type: "income" | "expense",
  party: string,
  amount: number,
  mode: "cash" | "upi",
  extra: Partial<AssistantRecentEntry["entry"]> = {}
): AssistantRecentEntry {
  return {
    date,
    entry: {
      id,
      type,
      party,
      amount,
      mode,
      createdAt: `${date}T09:00:00.000Z`,
      ...extra,
    },
  };
}

test("loadAssistantSoul loads SOUL.md cleanly with no hardcoded business/personal names", () => {
  const soul = loadAssistantSoul();
  assert.ok(soul.length > 100);
  assert.match(soul, /calm, reliable daily cashbook assistant/i);
  assert.match(soul, /Default to plain English/i);
  assert.doesNotMatch(soul, /rashmi/i);
  assert.doesNotMatch(soul, /\byash\b/i);
  assert.doesNotMatch(soul, /rojmel/i);
});

test("buildRecentLedgerContext includes today + yesterday entries with exact IDs, excludes old/future, and caps at 40", () => {
  const snapshot = makeSnapshot({
    recentEntries: [
      entryItem("e-today", TODAY, "income", "Anand Sweets", 450, "cash", {
        items: [
          {
            productId: "puranpoli",
            productName: "Puranpoli",
            quantity: 10,
            unit: "pkt",
            unitRate: 45,
            amount: 450,
          },
        ],
      }),
      entryItem("e-yest", YESTERDAY, "expense", "Gas", 3200, "upi"),
      entryItem("e-old", "2026-12-23", "income", "Hanuman Corner", 100, "cash"),
      entryItem("e-future", "2026-12-27", "income", "Anand Sweets", 999, "cash"),
    ],
    udhariOrders: [
      {
        id: "uord-today",
        date: TODAY,
        customer: "Suruchi Sweets",
        productId: "puranpoli",
        productName: "Puranpoli",
        quantity: 10,
        unit: "pkt",
        unitRate: 50,
        amount: 500,
        createdAt: `${TODAY}T11:00:00.000Z`,
      } satisfies UdhariOrder,
    ],
    udhariPayments: [
      {
        id: "upay-yest",
        date: YESTERDAY,
        customer: "Anand Sweets",
        amount: 200,
        mode: "cash",
        ledgerEntryId: "linked-e",
        createdAt: `${YESTERDAY}T12:00:00.000Z`,
      } satisfies UdhariPayment,
    ],
  });

  const context = buildRecentLedgerContext(snapshot, TODAY);
  assert.match(
    context,
    /- \[id: e-today \| 2026-12-26 \| income\] Anand Sweets · ₹450 · Cash · 10pkt Puranpoli/
  );
  assert.match(
    context,
    /- \[id: e-yest \| 2026-12-25 \| expense\] Gas · ₹3,200 · UPI/
  );
  assert.match(
    context,
    /- \[id: uord-today \| 2026-12-26 \| udhari_order\] Suruchi Sweets · ₹500 · Udhari · 10pkt Puranpoli/
  );
  assert.match(
    context,
    /- \[id: upay-yest \| 2026-12-25 \| udhari_payment\] Anand Sweets · ₹200 · Cash/
  );
  assert.doesNotMatch(context, /e-old/);
  assert.doesNotMatch(context, /e-future/);

  // System prompt prepends SOUL.md and labels the recent-ledger section.
  const prompt = buildAssistantSystemPrompt(snapshot, TODAY, "android");
  assert.ok(prompt.startsWith(loadAssistantSoul()));
  assert.match(
    prompt,
    /RECENT LEDGER ENTRIES \(today & yesterday — use patch\.targetEntryId or patch\.targetParty to edit any of these directly\):/
  );
  assert.match(prompt, /\[id: e-today/);

  // Cap at 40 newest rows (newest first).
  const manyEntries: AssistantRecentEntry[] = Array.from(
    { length: 45 },
    (_, i) =>
      entryItem(
        `cap-${i}`,
        TODAY,
        "income",
        "Anand Sweets",
        100 + i,
        "cash",
        {
          createdAt: `${TODAY}T00:${String(i).padStart(2, "0")}:00.000Z`,
        }
      )
  );
  const capped = buildRecentLedgerContext(
    makeSnapshot({ recentEntries: manyEntries }),
    TODAY
  );
  const lines = capped.split("\n");
  assert.equal(lines.length, 40);
  assert.match(lines[0], /\[id: cap-44/);
  assert.match(lines[39], /\[id: cap-5/);
  assert.doesNotMatch(capped, /\[id: cap-4 \|/);

  // Empty 48h window yields an empty string.
  assert.equal(
    buildRecentLedgerContext(
      makeSnapshot({
        recentEntries: [entryItem("e-old", "2026-12-23", "income", "X", 1, "cash")],
      }),
      TODAY
    ),
    ""
  );
});

test("handlePatch with targetEntryId edits an earlier-today/manual entry with empty chat history", () => {
  const snapshot = makeSnapshot({
    recentEntries: [
      entryItem("entry-manual", TODAY, "expense", "Gas", 3000, "cash", {
        createdAt: `${TODAY}T08:00:00.000Z`,
      }),
    ],
  });

  const normalized = normalizeParsedIntent({
    intent: "patch_previous",
    patch: {
      field: "amount",
      value: 3500,
      targetEntryId: "  entry-manual  ",
      targetParty: "  gas ",
    },
  });
  assert.ok(normalized);
  assert.equal(normalized?.patch?.targetEntryId, "entry-manual");
  assert.equal(normalized?.patch?.targetParty, "gas");

  const res = evaluateParsedIntent(
    normalized!,
    makeCtx(snapshot, { recentMessages: [] })
  );
  assert.equal(res.status, "saved");
  assert.equal(res.ops.length, 1);
  const op = res.ops[0];
  assert.equal(op.kind, "upsert_entry");
  if (op.kind === "upsert_entry") {
    assert.equal(op.date, TODAY);
    assert.equal(op.entry.id, "entry-manual");
    assert.equal(op.entry.party, "Gas");
    assert.equal(op.entry.amount, 3500);
    assert.equal(op.entry.mode, "cash");
    assert.equal(op.entry.createdAt, `${TODAY}T08:00:00.000Z`);
  }
  assert.equal(res.entryRefs?.[0]?.id, "entry-manual");
  assert.equal(res.entryRefs?.[0]?.amount, 3500);

  // targetEntryId also resolves Udhari payments and preserves linkedEntryId.
  const paySnapshot = makeSnapshot({
    udhariPayments: [
      {
        id: "pay-1",
        date: TODAY,
        customer: "Anand Sweets",
        amount: 200,
        mode: "cash",
        ledgerEntryId: "led-pay-1",
        createdAt: `${TODAY}T09:30:00.000Z`,
      },
    ],
  });
  const payRes = evaluateParsedIntent(
    {
      intent: "patch_previous",
      patch: { field: "mode", value: "upi", targetEntryId: "pay-1" },
    },
    makeCtx(paySnapshot, { recentMessages: [] })
  );
  assert.equal(payRes.status, "saved");
  const payOp = payRes.ops[0];
  assert.equal(payOp?.kind, "upsert_udhari_payment");
  if (payOp && payOp.kind === "upsert_udhari_payment") {
    assert.equal(payOp.payment.id, "pay-1");
    assert.equal(payOp.payment.mode, "upi");
    assert.equal(payOp.linkedEntry.id, "led-pay-1");
    assert.equal(payOp.linkedEntry.mode, "upi");
  }
});

test("handlePatch with targetParty finds yesterday's matching entry and still triggers verified pouch cutoff confirmation", () => {
  const yesterdayEntry = entryItem(
    "entry-gas-yest",
    YESTERDAY,
    "expense",
    "Gas",
    3000,
    "cash",
    { createdAt: `${YESTERDAY}T08:00:00.000Z` }
  );
  const snapshot = makeSnapshot({ recentEntries: [yesterdayEntry] });
  const parsed = {
    intent: "patch_previous" as const,
    patch: { field: "amount" as const, value: 3500, targetParty: "gas" },
  };

  const updated = evaluateParsedIntent(
    parsed,
    makeCtx(snapshot, { recentMessages: [] })
  );
  assert.equal(updated.status, "saved");
  assert.equal(updated.ops.length, 1);
  const op = updated.ops[0];
  assert.equal(op.kind, "upsert_entry");
  if (op.kind === "upsert_entry") {
    assert.equal(op.date, YESTERDAY);
    assert.equal(op.entry.id, "entry-gas-yest");
    assert.equal(op.entry.amount, 3500);
    assert.equal(op.entry.party, "Gas");
  }

  // Yesterday sits on/before a verified pouch count -> must confirm first.
  const guardedSnapshot = makeSnapshot({
    recentEntries: [yesterdayEntry],
    reconciliations: [{ date: YESTERDAY, actualCashCount: 50000 }],
  });
  const blocked = evaluateParsedIntent(
    parsed,
    makeCtx(guardedSnapshot, { recentMessages: [] })
  );
  assert.equal(blocked.status, "needs_confirmation");
  assert.equal(blocked.ops.length, 0);
  assert.match(blocked.reply, /verified pouch/i);
  assert.match(blocked.card?.warning ?? "", /verified pouch/i);
  assert.equal(blocked.card?.date, YESTERDAY);
  assert.ok(
    blocked.card?.actions.some((action) => action.kind === "confirm_backdate")
  );
  assert.ok(blocked.pendingDraft);

  const confirmed = evaluateParsedIntent(
    parsed,
    makeCtx(guardedSnapshot, { recentMessages: [], confirmedBackdate: true })
  );
  assert.equal(confirmed.status, "saved");
  assert.equal(confirmed.ops.length, 1);
  const confirmedOp = confirmed.ops[0];
  assert.equal(confirmedOp.kind, "upsert_entry");
  if (confirmedOp.kind === "upsert_entry") {
    assert.equal(confirmedOp.date, YESTERDAY);
    assert.equal(confirmedOp.entry.amount, 3500);
  }

  // Ambiguous substring match (two different parties containing "gas") stays safe.
  const ambiguous = makeSnapshot({
    recentEntries: [
      entryItem("gas-a", TODAY, "expense", "Gas Agency", 1000, "cash"),
      entryItem("gas-b", TODAY, "expense", "Gas Cylinder", 1000, "cash"),
    ],
  });
  const noMatch = evaluateParsedIntent(
    parsed,
    makeCtx(ambiguous, { recentMessages: [] })
  );
  assert.equal(noMatch.status, "answer");
  assert.equal(noMatch.ops.length, 0);
});

test("handlePatch with no matching entry returns calm plain-English copy", () => {
  const empty = makeSnapshot();
  const res = evaluateParsedIntent(
    {
      intent: "patch_previous",
      patch: { field: "amount", value: 3500, targetParty: "Gas" },
    },
    makeCtx(empty, { recentMessages: [] })
  );
  assert.equal(res.status, "answer");
  assert.equal(res.ops.length, 0);
  assert.match(
    res.reply,
    /Couldn't find a recent entry to update\. Tell me the party and amount and I'll log or update it\./
  );
  assert.doesNotMatch(res.reply, /Koi recent entry nahi mili/i);
  assert.deepEqual(res.card?.lines, []);

  const missingId = evaluateParsedIntent(
    {
      intent: "patch_previous",
      patch: { field: "amount", value: 3500, targetEntryId: "does-not-exist" },
    },
    makeCtx(empty, { recentMessages: [] })
  );
  assert.equal(missingId.status, "answer");
  assert.equal(missingId.ops.length, 0);
  assert.doesNotMatch(missingId.reply, /Koi recent entry nahi mili/i);
});

test("buildAssistantChatMessages preserves up to 24 messages including [Undone: ...] lines", () => {
  const recentMessages: AssistantRecentMessage[] = [];
  for (let i = 0; i < 30; i += 1) {
    recentMessages.push({
      role: i % 2 === 0 ? "user" : "assistant",
      text:
        i === 8
          ? "[Undone: ₹450 Cash sale — Anand Sweets]"
          : `turn ${i}`,
    });
  }

  const chat = buildAssistantChatMessages({
    message: "change it to 3500",
    recentMessages,
  });
  // 24 history turns + the new user message.
  assert.equal(chat.length, 25);
  assert.equal(chat[0]?.role, "user");
  assert.equal(chat[0]?.content, "turn 6");
  assert.ok(
    chat.some((item) => item.content === "[Undone: ₹450 Cash sale — Anand Sweets]")
  );
  assert.ok(!chat.some((item) => item.content === "turn 5"));
  assert.deepEqual(chat[chat.length - 1], {
    role: "user",
    content: "change it to 3500",
  });
});
