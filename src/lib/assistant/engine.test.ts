import assert from "node:assert/strict";
import test from "node:test";
import {
  computeShopPaymentHabit,
  evaluateParsedIntent,
  resolveParty,
  resolveProduct,
  type EvaluateContext,
} from "@/lib/assistant/engine";
import {
  DEFAULT_EXPENSE_LABELS,
  DEFAULT_INCOME_PARTIES,
  DEFAULT_PRODUCTS,
} from "@/lib/storage";
import { normalizeParsedIntent } from "@/lib/assistant/deepseek";
import { buildAssistantSystemPrompt } from "@/lib/assistant/prompt";
import {
  buildConfirmDraftForAction,
  buildUndoOpsForEntryRefs,
} from "@/lib/assistant/client-ops";
import type {
  AssistantDraftAction,
  AssistantEntryRef,
  AssistantRecentEntry,
  AssistantRecentMessage,
  AssistantStoreSnapshot,
  ParsedIntent,
} from "@/lib/assistant/types";
import type {
  CashProfile,
  LedgerEntry,
  PaymentMode,
  UdhariOrder,
} from "@/types/ledger";

const TODAY = "2026-12-26";
const FIXED_NOW = new Date("2026-12-26T10:00:00.000Z");

const PROFILES: CashProfile[] = [
  { id: "yash", name: "Yash" },
  { id: "rashmi", name: "Rashmi" },
  { id: "vinod", name: "Vinod" },
];

function makeSnapshot(
  overrides: Partial<AssistantStoreSnapshot> = {}
): AssistantStoreSnapshot {
  return {
    products: DEFAULT_PRODUCTS,
    partyRates: {
      "anand sweets": { puranpoli: { pkt: 50 }, telpoli: { pkt: 40 } },
      "suruchi sweets": { puranpoli: { pkt: 50 } },
    },
    partyChannels: {},
    profiles: PROFILES,
    knownIncomeParties: [...DEFAULT_INCOME_PARTIES, "Hotel Samarth"],
    knownExpenseLabels: [...DEFAULT_EXPENSE_LABELS],
    knownUdhariCustomers: ["Anand Sweets", "Suruchi Sweets"],
    recentEntries: [],
    udhariOrders: [],
    udhariPayments: [],
    reconciliations: [],
    cashBoxMode: "continuous",
    ...overrides,
  };
}

function makeCtx(
  snapshot: AssistantStoreSnapshot = makeSnapshot(),
  overrides: Partial<EvaluateContext> = {}
): EvaluateContext {
  let counter = 0;
  return {
    today: TODAY,
    snapshot,
    operatorProfileId: "yash",
    operatorName: "Yash",
    now: () => FIXED_NOW,
    idFactory: (prefix) => `${prefix}-test-${++counter}`,
    ...overrides,
  };
}

function makeIncomeEntry(
  id: string,
  party: string,
  mode: PaymentMode,
  amount: number,
  date = "2026-12-20"
): AssistantRecentEntry {
  return {
    date,
    entry: {
      id,
      type: "income",
      party,
      amount,
      mode,
      createdAt: `${date}T09:00:00.000Z`,
    },
  };
}

function makeUdhariOrder(
  id: string,
  customer: string,
  amount: number,
  date = "2026-12-20"
): UdhariOrder {
  return {
    id,
    date,
    customer,
    productId: "puranpoli",
    productName: "Puranpoli",
    quantity: 10,
    unit: "pkt",
    unitRate: amount / 10,
    amount,
    createdAt: `${date}T10:00:00.000Z`,
  };
}

function makeSaleEntry(): LedgerEntry {
  return {
    id: "entry-1",
    type: "income",
    party: "Anand Sweets",
    amount: 450,
    mode: "cash",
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
    createdAt: `${TODAY}T09:00:00.000Z`,
  };
}

// 1 — Multi-source split with remainder computes exact paise-safe ₹1,294.
test("T1: Samartha 3,294 split (Rashmi 1500 cash + Yash 500 cash + remainder own UPI) -> 3 exact rows", () => {
  const snapshot = makeSnapshot();
  const parsed: ParsedIntent = {
    intent: "expense",
    dateOffsetDays: 0,
    party: "Samartha",
    totalAmount: 3294,
    expenseParts: [
      { amount: 1500, mode: "cash", by: "Rashmi" },
      { amount: 500, mode: "cash", by: "Yash" },
      { amount: "remainder", mode: "upi", by: "Yash", personalUpi: true },
    ],
  };
  const res = evaluateParsedIntent(parsed, makeCtx(snapshot));
  assert.equal(res.status, "saved");
  assert.equal(res.ops.length, 3);
  const entries = res.ops.map((op) => {
    assert.equal(op.kind, "upsert_entry");
    assert.equal(op.kind === "upsert_entry" ? op.date : "", TODAY);
    return op.kind === "upsert_entry" ? op.entry : null;
  });
  assert.ok(entries.every((entry): entry is LedgerEntry => entry !== null));
  assert.deepEqual(
    entries.map((entry) => entry.amount),
    [1500, 500, 1294]
  );
  assert.deepEqual(
    entries.map((entry) => entry.mode),
    ["cash", "cash", "upi"]
  );
  assert.deepEqual(
    entries.map((entry) => entry.handledBy),
    ["rashmi", "yash", "yash"]
  );
  assert.equal(entries[2].personalUpi, true);
  assert.equal(entries[0].personalUpi, undefined);
  assert.equal(entries[1].personalUpi, undefined);
  assert.ok(entries.every((entry) => entry.type === "expense"));
  assert.ok(entries.every((entry) => entry.party === "समर्थ"));
  assert.equal(res.entryRefs?.length, 3);
  assert.equal(res.card?.totalAmount, 3294);
  // No settings mutation emitted for a split expense.
  assert.equal(res.ops.some((op) => op.kind === "update_settings"), false);
});

// 2 — Split mismatch refuses auto-save and names the exact discrepancy.
test("T2: split mismatch 1500+500+1000 vs 3294 refuses auto-save and reports ₹294", () => {
  const parsed: ParsedIntent = {
    intent: "expense",
    dateOffsetDays: 0,
    party: "Samartha",
    totalAmount: 3294,
    expenseParts: [
      { amount: 1500, mode: "cash", by: "Rashmi" },
      { amount: 500, mode: "cash", by: "Yash" },
      { amount: 1000, mode: "upi", by: "Yash", personalUpi: true },
    ],
  };
  const res = evaluateParsedIntent(parsed, makeCtx());
  assert.equal(res.status, "needs_confirmation");
  assert.equal(res.ops.length, 0);
  assert.match(res.reply, /₹294/);
  assert.match(res.card?.warning ?? "", /₹294/);
  assert.ok(res.pendingDraft);

  // Negative remainder (parts exceed total) is also refused.
  const over: ParsedIntent = {
    intent: "expense",
    dateOffsetDays: 0,
    party: "Samartha",
    totalAmount: 1900,
    expenseParts: [
      { amount: 2000, mode: "cash", by: "Rashmi" },
      { amount: "remainder", mode: "upi", by: "Yash", personalUpi: true },
    ],
  };
  const overRes = evaluateParsedIntent(over, makeCtx());
  assert.equal(overRes.status, "needs_confirmation");
  assert.equal(overRes.ops.length, 0);
  assert.match(overRes.reply, /₹100/);
});

// 3 — Udhari payment double-count guard.
test("T3: Anand Sweets ₹1000 payment against ₹2000 pending Udhari records linked payment, never unlinked cash sale", () => {
  const snapshot = makeSnapshot({
    udhariOrders: [makeUdhariOrder("ord-1", "Anand Sweets", 2000)],
  });

  const explicit = evaluateParsedIntent(
    {
      intent: "udhari_payment",
      dateOffsetDays: 0,
      party: "Anand Sweets",
      totalAmount: 1000,
      paymentMode: null,
    },
    makeCtx(snapshot)
  );
  assert.equal(explicit.status, "saved");
  assert.equal(explicit.ops.length, 1);
  const op = explicit.ops[0];
  assert.equal(op.kind, "upsert_udhari_payment");
  if (op.kind === "upsert_udhari_payment") {
    assert.equal(op.payment.customer, "Anand Sweets");
    assert.equal(op.payment.amount, 1000);
    assert.equal(op.payment.mode, "cash");
    assert.equal(op.payment.ledgerEntryId, op.linkedEntry.id);
    assert.equal(op.linkedEntry.type, "income");
    assert.equal(op.linkedEntry.amount, 1000);
    assert.equal(op.linkedEntry.mode, "cash");
    assert.equal(op.linkedEntry.udhariPaymentId, op.payment.id);
    assert.equal(op.linkedEntry.party, "Anand Sweets");
  }
  assert.equal(explicit.ops.some((item) => item.kind === "upsert_entry"), false);
  assert.equal(explicit.entryRefs?.[0]?.kind, "udhari_payment");
  assert.equal(
    explicit.entryRefs?.[0]?.linkedEntryId,
    op.kind === "upsert_udhari_payment" ? op.linkedEntry.id : undefined
  );
  assert.equal(explicit.card?.lines.some((line) => line.label === "Remaining Udhari"), true);
  assert.equal(explicit.card?.totalAmount, 1000);

  // Misparsed as cash_sale without items: guard routes it to udhari payment.
  const routed = evaluateParsedIntent(
    {
      intent: "cash_sale",
      dateOffsetDays: 0,
      party: "Anand Sweets",
      totalAmount: 1000,
      paymentMode: null,
    },
    makeCtx(snapshot)
  );
  assert.equal(routed.status, "saved");
  assert.equal(routed.ops.length, 1);
  assert.equal(routed.ops[0].kind, "upsert_udhari_payment");
});

// 4 — Verified pouch cutoff backdate never auto-saves without confirmation.
test("T4: backdated entry on/before verified pouch checkpoint requires confirmation; works after confirm", () => {
  const snapshot = makeSnapshot({
    reconciliations: [
      { date: "2026-12-20", actualCashCount: 50000 },
    ],
  });
  const parsed: ParsedIntent = {
    intent: "expense",
    dateOffsetDays: -6, // 2026-12-20 — exactly on the verified pouch cutoff
    party: "मजुरी",
    totalAmount: 200,
    paymentMode: "cash",
  };

  const blocked = evaluateParsedIntent(parsed, makeCtx(snapshot));
  assert.equal(blocked.status, "needs_confirmation");
  assert.equal(blocked.ops.length, 0);
  assert.match(blocked.reply, /verified pouch/i);
  assert.match(blocked.card?.warning ?? "", /verified pouch/i);
  assert.ok(
    blocked.card?.actions.some((action) => action.kind === "confirm_backdate")
  );
  assert.ok(blocked.pendingDraft);

  // Confirmed via context flag (route maps confirmDraft.confirmedBackdate here).
  const confirmed = evaluateParsedIntent(
    parsed,
    makeCtx(snapshot, { confirmedBackdate: true })
  );
  assert.equal(confirmed.status, "saved");
  assert.equal(confirmed.ops.length, 1);
  assert.equal(confirmed.ops[0].kind, "upsert_entry");

  // Confirmed via pendingDraft flag directly.
  const draftWithConfirm: AssistantDraftAction = {
    ...parsed,
    confirmedBackdate: true,
  };
  const confirmedDraft = evaluateParsedIntent(
    draftWithConfirm,
    makeCtx(snapshot)
  );
  assert.equal(confirmedDraft.status, "saved");
  assert.equal(confirmedDraft.ops.length, 1);

  // The very next day after the verified cut-off auto-saves without a prompt.
  const afterCutoff = evaluateParsedIntent(
    { ...parsed, dateOffsetDays: -5 }, // 2026-12-21
    makeCtx(snapshot)
  );
  assert.equal(afterCutoff.status, "saved");
  assert.equal(afterCutoff.ops.length, 1);
});

// 5 — One-off rate override never mutates saved rates.
test("T5: one-off rate 45 vs saved 50 computes at 45, emits zero update_settings, offers default update", () => {
  const snapshot = makeSnapshot();
  const res = evaluateParsedIntent(
    {
      intent: "cash_sale",
      dateOffsetDays: 0,
      party: "Anand Sweets",
      paymentMode: "cash",
      items: [
        { product: "Puranpoli", quantity: 10, unit: "pkt", rateOverride: 45 },
      ],
    },
    makeCtx(snapshot)
  );
  assert.equal(res.status, "saved");
  assert.equal(res.ops.length, 1);
  assert.equal(res.ops[0].kind, "upsert_entry");
  if (res.ops[0].kind === "upsert_entry") {
    assert.equal(res.ops[0].entry.amount, 450);
    assert.equal(res.ops[0].entry.items?.[0]?.unitRate, 45);
    assert.equal(res.ops[0].entry.items?.[0]?.amount, 450);
  }
  assert.equal(res.ops.some((op) => op.kind === "update_settings"), false);
  assert.deepEqual(res.rateUpdateOffer, {
    party: "Anand Sweets",
    productId: "puranpoli",
    productName: "Puranpoli",
    unit: "pkt",
    rate: 45,
  });
  assert.ok(
    res.card?.actions.some((action) => action.kind === "update_default_rate")
  );

  // Without the override the saved rate of 50 still wins and no offer appears.
  const normal = evaluateParsedIntent(
    {
      intent: "cash_sale",
      dateOffsetDays: 0,
      party: "Anand Sweets",
      paymentMode: "cash",
      items: [{ product: "Puranpoli", quantity: 10, unit: "pkt" }],
    },
    makeCtx(snapshot)
  );
  assert.equal(normal.status, "saved");
  assert.equal(normal.rateUpdateOffer, undefined);
  if (normal.ops[0]?.kind === "upsert_entry") {
    assert.equal(normal.ops[0].entry.amount, 500);
  }
});

// 6 — Follow-up patch updates the exact entry, plus undo removes every split row.
test("T6: follow-up rate patch 45 -> 55 updates same entryId with zero duplicates; undo deletes all 3 split rows", () => {
  const snapshot = makeSnapshot({
    recentEntries: [
      { date: TODAY, entry: makeSaleEntry() },
    ],
  });
  const recentMessages: AssistantRecentMessage[] = [
    { role: "user", text: "Anand Sweets 10 pkt puranpoli 45 cash" },
    {
      role: "assistant",
      text: "Saved ₹450 Cash sale",
      entryRefs: [
        {
          kind: "ledger_entry",
          id: "entry-1",
          date: TODAY,
          party: "Anand Sweets",
          amount: 450,
          mode: "cash",
        },
      ],
    },
  ];

  const patched = evaluateParsedIntent(
    {
      intent: "patch_previous",
      patch: { field: "rate", value: 55 },
    },
    makeCtx(snapshot, { recentMessages })
  );
  assert.equal(patched.status, "saved");
  assert.equal(patched.ops.length, 1);
  const patchOp = patched.ops[0];
  assert.equal(patchOp.kind, "upsert_entry");
  if (patchOp.kind === "upsert_entry") {
    assert.equal(patchOp.entry.id, "entry-1");
    assert.equal(patchOp.entry.amount, 550);
    assert.equal(patchOp.entry.items?.[0]?.unitRate, 55);
    assert.equal(patchOp.entry.items?.[0]?.amount, 550);
    assert.equal(patchOp.entry.createdAt, makeSaleEntry().createdAt);
  }
  const upsertIds = patched.ops
    .filter((op) => op.kind === "upsert_entry")
    .map((op) => (op.kind === "upsert_entry" ? op.entry.id : ""));
  assert.deepEqual(upsertIds, ["entry-1"]);
  assert.equal(new Set(upsertIds).size, 1);
  assert.equal(patched.entryRefs?.length, 1);
  assert.equal(patched.entryRefs?.[0]?.id, "entry-1");
  assert.equal(patched.entryRefs?.[0]?.amount, 550);
  // Original snapshot entry is never mutated.
  assert.equal(snapshot.recentEntries?.[0]?.entry.amount, 450);

  // Undo of a 3-row split deletes all 3 refs.
  const splitRefs: AssistantEntryRef[] = [
    { kind: "ledger_entry", id: "split-1", date: TODAY, party: "समर्थ", amount: 1500, mode: "cash" },
    { kind: "ledger_entry", id: "split-2", date: TODAY, party: "समर्थ", amount: 500, mode: "cash" },
    { kind: "ledger_entry", id: "split-3", date: TODAY, party: "समर्थ", amount: 1294, mode: "upi" },
  ];
  const undone = evaluateParsedIntent(
    { intent: "patch_previous", patch: { field: "undo" } },
    makeCtx(snapshot, {
      recentMessages: [
        { role: "assistant", text: "Expense saved", entryRefs: splitRefs },
      ],
    })
  );
  assert.equal(undone.status, "saved");
  assert.equal(undone.ops.length, 3);
  assert.deepEqual(
    undone.ops.map((op) => (op.kind === "delete_entry" ? op.id : "")),
    ["split-1", "split-2", "split-3"]
  );
  assert.ok(undone.ops.every((op) => op.kind === "delete_entry"));
  assert.deepEqual(undone.entryRefs, []);
});

// 7 — Learned shop payment habit.
test("T7: habit classification auto-picks always_cash / always_udhari, asks on mixed, and explicit mode overrides", () => {
  const cashEntries = Array.from({ length: 10 }, (_, i) =>
    makeIncomeEntry(`cash-${i + 1}`, "Suruchi Sweets", "cash", 500)
  );
  const alwaysCashSnapshot = makeSnapshot({ recentEntries: cashEntries });
  assert.equal(
    computeShopPaymentHabit("Suruchi Sweets", alwaysCashSnapshot),
    "always_cash"
  );

  const baseSale: ParsedIntent = {
    intent: "cash_sale",
    dateOffsetDays: 0,
    party: "Suruchi Sweets",
    paymentMode: null,
    items: [{ product: "Puranpoli", quantity: 10, unit: "pkt" }],
  };

  const autoCash = evaluateParsedIntent(
    baseSale,
    makeCtx(alwaysCashSnapshot)
  );
  assert.equal(autoCash.status, "saved");
  assert.equal(autoCash.ops.length, 1);
  assert.equal(autoCash.ops[0].kind, "upsert_entry");
  if (autoCash.ops[0].kind === "upsert_entry") {
    assert.equal(autoCash.ops[0].entry.mode, "cash");
    assert.equal(autoCash.ops[0].entry.amount, 500);
  }
  assert.ok(
    autoCash.card?.actions.some((action) => action.kind === "move_to_udhari")
  );

  // Explicit "udhari" overrides an always_cash shop.
  const explicitUdhari = evaluateParsedIntent(
    { ...baseSale, paymentMode: "udhari" },
    makeCtx(alwaysCashSnapshot)
  );
  assert.equal(explicitUdhari.status, "saved");
  assert.equal(explicitUdhari.ops.length, 1);
  assert.equal(explicitUdhari.ops[0].kind, "upsert_udhari_order");
  if (explicitUdhari.ops[0].kind === "upsert_udhari_order") {
    assert.equal(explicitUdhari.ops[0].order.customer, "Suruchi Sweets");
    assert.equal(explicitUdhari.ops[0].order.amount, 500);
  }
  assert.equal(
    explicitUdhari.ops.some((op) => op.kind === "upsert_entry"),
    false
  );
  assert.ok(
    explicitUdhari.card?.actions.some((action) => action.kind === "move_to_cash")
  );

  // 3 Cash + 2 Udhari => mixed => asks Cash / UPI / Udhari.
  const mixedSnapshot = makeSnapshot({
    recentEntries: cashEntries.slice(0, 3),
    udhariOrders: [
      makeUdhariOrder("u-1", "Suruchi Sweets", 500),
      makeUdhariOrder("u-2", "Suruchi Sweets", 500),
    ],
  });
  assert.equal(
    computeShopPaymentHabit("Suruchi Sweets", mixedSnapshot),
    "mixed"
  );
  const mixed = evaluateParsedIntent(baseSale, makeCtx(mixedSnapshot));
  assert.equal(mixed.status, "needs_confirmation");
  assert.equal(mixed.ops.length, 0);
  assert.match(mixed.reply, /Cash/);
  assert.match(mixed.reply, /UPI/);
  assert.match(mixed.reply, /Udhari/);
  assert.deepEqual(
    (mixed.card?.actions ?? []).map((action) => action.kind),
    ["confirm_cash", "confirm_upi", "confirm_udhari"]
  );
  assert.equal(mixed.pendingDraft?.paymentMode, null);

  // Confirming via confirmDraft (pendingDraft + chosen mode) saves that mode.
  const confirmed = evaluateParsedIntent(
    { ...(mixed.pendingDraft as ParsedIntent), paymentMode: "upi" },
    makeCtx(mixedSnapshot)
  );
  assert.equal(confirmed.status, "saved");
  if (confirmed.ops[0]?.kind === "upsert_entry") {
    assert.equal(confirmed.ops[0].entry.mode, "upi");
  } else {
    assert.fail("expected upsert_entry");
  }

  // 5 Udhari orders => always_udhari auto-saves an Udhari order.
  const udhariOnlySnapshot = makeSnapshot({
    udhariOrders: Array.from({ length: 5 }, (_, i) =>
      makeUdhariOrder(`u-auto-${i}`, "Suruchi Sweets", 500)
    ),
  });
  assert.equal(
    computeShopPaymentHabit("Suruchi Sweets", udhariOnlySnapshot),
    "always_udhari"
  );
  const autoUdhari = evaluateParsedIntent(
    baseSale,
    makeCtx(udhariOnlySnapshot)
  );
  assert.equal(autoUdhari.status, "saved");
  assert.equal(autoUdhari.ops[0]?.kind, "upsert_udhari_order");

  assert.equal(
    computeShopPaymentHabit("Brand New Shop", alwaysCashSnapshot),
    "new"
  );
});

// Extra guardrails: aliases, missing rate, future date, queries, moves, undo.
test("Product and party resolvers handle Marathi, Roman aliases, typos and Samartha vs Hotel Samarth", () => {
  assert.equal(resolveProduct("पुरणपोळी", DEFAULT_PRODUCTS)?.id, "puranpoli");
  assert.equal(resolveProduct("purampuli", DEFAULT_PRODUCTS)?.id, "puranpoli");
  assert.equal(resolveProduct("tipli", DEFAULT_PRODUCTS)?.id, "theple");
  assert.equal(resolveProduct("modak", DEFAULT_PRODUCTS)?.id, "ukdiche-modak");
  assert.equal(resolveProduct("ladoo", DEFAULT_PRODUCTS)?.id, "ladu");
  assert.equal(resolveProduct("shakar pali", DEFAULT_PRODUCTS)?.id, "shakarpali");
  assert.equal(resolveProduct("random snack", DEFAULT_PRODUCTS), null);

  const snapshot = makeSnapshot();
  assert.equal(resolveParty("anand suit", snapshot), "Anand Sweets");
  assert.equal(resolveParty("suruchi", snapshot), "Suruchi Sweets");
  assert.equal(resolveParty("Samartha", snapshot), "समर्थ");
  assert.equal(resolveParty("Hotel Samarth", snapshot), "Hotel Samarth");
  assert.notEqual(resolveParty("samartha", snapshot), "Hotel Samarth");
  assert.equal(resolveParty("NaMo", snapshot), null);
});

test("missing rate returns needs_confirmation asking for the rate instead of guessing", () => {
  const snapshot = makeSnapshot({
    partyRates: {},
    udhariOrders: [],
  });
  const res = evaluateParsedIntent(
    {
      intent: "cash_sale",
      dateOffsetDays: 0,
      party: "Hotel Samarth",
      paymentMode: "cash",
      items: [{ product: "Puranpoli", quantity: 5, unit: "pkt" }],
    },
    makeCtx(snapshot)
  );
  assert.equal(res.status, "needs_confirmation");
  assert.equal(res.ops.length, 0);
  assert.match(res.reply, /Rate missing/i);
  assert.ok(res.pendingDraft?.items?.length === 1);
});

test("future dates are refused and never produce ops", () => {
  const res = evaluateParsedIntent(
    {
      intent: "expense",
      dateOffsetDays: 1,
      party: "मजुरी",
      totalAmount: 100,
      paymentMode: "cash",
    },
    makeCtx()
  );
  assert.equal(res.status, "needs_confirmation");
  assert.equal(res.ops.length, 0);
  assert.match(res.reply, /Future date/i);
});

test("queries answer udhari balances, day summary and rates deterministically with zero ops", () => {
  const snapshot = makeSnapshot({
    reconciliations: [{ date: TODAY, actualCashCount: 1200, openingCashOverride: 500 }],
    recentEntries: [
      makeIncomeEntry("q-in-1", "Anand Sweets", "cash", 300, TODAY),
      makeIncomeEntry("q-in-2", "Anand Sweets", "upi", 200, TODAY),
    ],
    udhariOrders: [makeUdhariOrder("q-ord-1", "Anand Sweets", 2000)],
  });

  const balance = evaluateParsedIntent(
    { intent: "query", queryType: "udhari_balance", party: "anand suit" },
    makeCtx(snapshot)
  );
  assert.equal(balance.status, "answer");
  assert.equal(balance.ops.length, 0);
  assert.equal(balance.card?.totalAmount, 2000);
  assert.match(balance.reply, /₹2,000/);

  const allPending = evaluateParsedIntent(
    { intent: "query", queryType: "udhari_balance" },
    makeCtx(snapshot)
  );
  assert.equal(allPending.status, "answer");
  assert.equal(allPending.card?.totalAmount, 2000);

  const summary = evaluateParsedIntent(
    { intent: "query", queryType: "today_summary" },
    makeCtx(snapshot)
  );
  assert.equal(summary.status, "answer");
  assert.equal(summary.ops.length, 0);
  assert.match(summary.reply, /Cash in ₹300/);
  assert.match(summary.reply, /UPI net ₹200/);
  // Verified actualCashCount wins for closing cash.
  assert.equal(summary.card?.totalAmount, 1200);

  const rates = evaluateParsedIntent(
    { intent: "query", queryType: "party_rates", party: "Anand Sweets" },
    makeCtx(snapshot)
  );
  assert.equal(rates.status, "answer");
  assert.ok(rates.card?.lines.some((line) => line.label.includes("Puranpoli") && line.amount === 50));
});

test("move_to_cash converts udhari orders into one ledger sale and move_to_udhari reverses it", () => {
  const order = makeUdhariOrder("uord-1", "Anand Sweets", 500, TODAY);
  const order2: UdhariOrder = {
    ...makeUdhariOrder("uord-2", "Anand Sweets", 400, TODAY),
    productId: "telpoli",
    productName: "Telpoli",
    quantity: 10,
    unitRate: 40,
  };
  const snapshot = makeSnapshot({ udhariOrders: [order, order2] });
  const refs: AssistantEntryRef[] = [
    { kind: "udhari_order", id: "uord-1", date: TODAY, party: "Anand Sweets", amount: 500 },
    { kind: "udhari_order", id: "uord-2", date: TODAY, party: "Anand Sweets", amount: 400 },
  ];
  const moved = evaluateParsedIntent(
    { intent: "patch_previous", patch: { field: "move_to_cash" } },
    makeCtx(snapshot, {
      recentMessages: [{ role: "assistant", text: "Udhari saved", entryRefs: refs }],
    })
  );
  assert.equal(moved.status, "saved");
  assert.equal(moved.ops.filter((op) => op.kind === "delete_udhari_order").length, 2);
  const upsert = moved.ops.find((op) => op.kind === "upsert_entry");
  assert.ok(upsert && upsert.kind === "upsert_entry");
  if (upsert && upsert.kind === "upsert_entry") {
    assert.equal(upsert.entry.mode, "cash");
    assert.equal(upsert.entry.amount, 900);
    assert.equal(upsert.entry.items?.length, 2);
  }

  // Now move that ledger entry back to Udhari.
  const entry: LedgerEntry = {
    id: "entry-back",
    type: "income",
    party: "Anand Sweets",
    amount: 900,
    mode: "cash",
    items: [
      { productId: "puranpoli", productName: "Puranpoli", quantity: 10, unit: "pkt", unitRate: 50, amount: 500 },
      { productId: "telpoli", productName: "Telpoli", quantity: 10, unit: "pkt", unitRate: 40, amount: 400 },
    ],
    createdAt: `${TODAY}T09:00:00.000Z`,
  };
  const back = evaluateParsedIntent(
    { intent: "patch_previous", patch: { field: "move_to_udhari" } },
    makeCtx(makeSnapshot({ recentEntries: [{ date: TODAY, entry }] }), {
      recentMessages: [
        {
          role: "assistant",
          text: "Cash sale saved",
          entryRefs: [
            { kind: "ledger_entry", id: "entry-back", date: TODAY, party: "Anand Sweets", amount: 900, mode: "cash" },
          ],
        },
      ],
    })
  );
  assert.equal(back.status, "saved");
  assert.equal(back.ops.filter((op) => op.kind === "delete_entry").length, 1);
  const orders = back.ops.filter((op) => op.kind === "upsert_udhari_order");
  assert.equal(orders.length, 2);
  assert.equal(back.card?.totalAmount, 900);
});

test("undo emits delete_udhari_order and delete_udhari_payment ops for mixed refs", () => {
  const refs: AssistantEntryRef[] = [
    { kind: "udhari_order", id: "u-1", date: TODAY, party: "Anand Sweets", amount: 500 },
    { kind: "udhari_payment", id: "p-1", date: TODAY, party: "Anand Sweets", amount: 200, mode: "cash", linkedEntryId: "e-pay-1" },
  ];
  const res = evaluateParsedIntent(
    { intent: "patch_previous", patch: { field: "undo" } },
    makeCtx(makeSnapshot(), {
      recentMessages: [{ role: "assistant", text: "Done", entryRefs: refs }],
    })
  );
  assert.equal(res.status, "saved");
  const kinds = res.ops.map((op) => op.kind);
  assert.deepEqual(kinds, ["delete_udhari_order", "delete_udhari_payment"]);
  const payOp = res.ops[1];
  if (payOp.kind === "delete_udhari_payment") {
    assert.equal(payOp.paymentId, "p-1");
    assert.deepEqual(payOp.ledgerEntryIds, ["e-pay-1"]);
  }
});

test("normalizeParsedIntent rejects unknown intents and coerces null paymentMode", () => {
  assert.equal(normalizeParsedIntent({ intent: "not_real" }), null);
  assert.equal(normalizeParsedIntent(null), null);
  const parsed = normalizeParsedIntent({
    intent: "cash_sale",
    party: "Anand Sweets",
    items: [{ product: "Puranpoli", quantity: "10", unit: "pkt", rateOverride: "45" }],
    paymentMode: "bogus",
  });
  assert.ok(parsed);
  assert.equal(parsed?.paymentMode, null);
  assert.equal(parsed?.items?.[0]?.quantity, 10);
  assert.equal(parsed?.items?.[0]?.rateOverride, 45);
});

function makeExpenseEntry(
  id: string,
  party: string,
  amount: number,
  date = TODAY
): AssistantRecentEntry {
  return {
    date,
    entry: {
      id,
      type: "expense",
      party,
      amount,
      mode: "cash",
      createdAt: `${date}T09:00:00.000Z`,
    },
  };
}

test("buildAssistantSystemPrompt: web omits monthly digest; android includes accurate deterministic month-to-date stats", () => {
  const snapshot = makeSnapshot({
    recentEntries: [
      // December month-to-date (3 active days: 24, 25, 26)
      makeIncomeEntry("m-in-1", "Anand Sweets", "cash", 1000, "2026-12-24"),
      makeExpenseEntry("m-ex-1", "मजुरी", 200, "2026-12-24"),
      makeIncomeEntry("m-in-2", "Suruchi Sweets", "upi", 600, "2026-12-25"),
      makeExpenseEntry("m-ex-2", "भाडे", 100, "2026-12-25"),
      makeIncomeEntry("m-in-3", "Anand Sweets", "cash", 900, TODAY),
      makeIncomeEntry("m-in-4", "Hanuman Corner", "upi", 300, TODAY),
      makeExpenseEntry("m-ex-3", "डाल", 50, TODAY),
      // Prior-month noise must not leak into the December digest.
      makeIncomeEntry("m-in-old", "Anand Sweets", "cash", 99999, "2026-11-30"),
    ],
    udhariOrders: [
      makeUdhariOrder("m-ord-1", "Anand Sweets", 2000, "2026-12-20"),
      makeUdhariOrder("m-ord-2", "Suruchi Sweets", 500, "2026-12-21"),
      // Future-dated order must be ignored as of TODAY.
      makeUdhariOrder("m-ord-future", "Hanuman Corner", 7000, "2026-12-27"),
    ],
    udhariPayments: [
      {
        id: "m-pay-1",
        date: "2026-12-22",
        customer: "Anand Sweets",
        amount: 300,
        mode: "cash",
        ledgerEntryId: "linked-1",
        createdAt: "2026-12-22T10:00:00.000Z",
      },
    ],
  });

  const webPrompt = buildAssistantSystemPrompt(snapshot, TODAY, "web");
  const defaultPrompt = buildAssistantSystemPrompt(snapshot, TODAY);
  const androidPrompt = buildAssistantSystemPrompt(snapshot, TODAY, "android");

  // Default client is web (token-lean).
  assert.equal(defaultPrompt, webPrompt);
  assert.match(webPrompt, /CLIENT MODE: WEB/i);
  assert.doesNotMatch(webPrompt, /MONTH-TO-DATE DIGEST/i);
  assert.doesNotMatch(webPrompt, /monthly daily average/i);
  assert.doesNotMatch(webPrompt, /Top 3 income parties/i);
  assert.doesNotMatch(webPrompt, /933\.33/);
  assert.doesNotMatch(webPrompt, /99,999/);
  assert.match(webPrompt, /log a sale, expense, or Udhari payment/);

  // Android includes the deterministic digest with accurate stats.
  assert.match(androidPrompt, /CLIENT MODE: ANDROID/i);
  assert.match(androidPrompt, /MONTH-TO-DATE DIGEST \(2026-12/);
  assert.match(androidPrompt, /Active days this month: 3/);
  // Month totals: income 2,800 / expense 350 / net 2,450.
  assert.match(
    androidPrompt,
    /Month-to-date totals: income ₹2,800, expense ₹350, net ₹2,450/
  );
  // Daily averages per active day: 933.33 / 116.67 / 816.67.
  assert.match(
    androidPrompt,
    /Monthly daily average \(per active day\): income ₹933\.33, expense ₹116\.67, net ₹816\.67/
  );
  // Today (1,200 / 50 / 1,150) vs monthly daily averages.
  assert.match(
    androidPrompt,
    /Today \(2026-12-26\): income ₹1,200 \(above monthly daily average by ₹266\.67\), expense ₹50 \(below monthly daily average by ₹66\.67\), net ₹1,150 \(above monthly daily average by ₹333\.33\)/
  );
  // Highest income day (26 Dec, 1,200) and top 3 income parties.
  assert.match(androidPrompt, /Highest income day: 2026-12-26 \(₹1,200\)/);
  assert.match(
    androidPrompt,
    /Top 3 income parties: Anand Sweets ₹1,900, Suruchi Sweets ₹600, Hanuman Corner ₹300/
  );
  // Pending Udhari as of today: (2000 - 300) + 500 = 2,200; future order excluded.
  assert.match(
    androidPrompt,
    /Total pending Udhari \(as of 2026-12-26\): ₹2,200 across 2 customers/
  );
  assert.doesNotMatch(androidPrompt, /99,999/);
  assert.doesNotMatch(androidPrompt, /7,000/);
});

test("chat intent returns status answer with zero ops and preserves replyText", () => {
  const parsed = normalizeParsedIntent({
    intent: "chat",
    replyText: " नमस्कार! I'm Rashmi Assistant — today's net is ₹1,150. ",
  });
  assert.ok(parsed);
  assert.equal(parsed?.intent, "chat");
  assert.equal(
    parsed?.replyText,
    "नमस्कार! I'm Rashmi Assistant — today's net is ₹1,150."
  );

  const res = evaluateParsedIntent(parsed as ParsedIntent, makeCtx());
  assert.equal(res.status, "answer");
  assert.deepEqual(res.ops, []);
  assert.equal(
    res.reply,
    "नमस्कार! I'm Rashmi Assistant — today's net is ₹1,150."
  );
  assert.equal(res.card?.status, "answer");
  assert.equal(res.card?.badge, "Chat");
  assert.equal(res.card?.title, "Rashmi Assistant");
  assert.equal(res.card?.subtitle, res.reply);
  assert.deepEqual(res.card?.lines, []);
  assert.deepEqual(res.card?.actions, []);
  assert.equal(res.pendingDraft, undefined);

  // Blank/missing replyText falls back to a non-empty conversational reply.
  const normalizedBlank = normalizeParsedIntent({
    intent: "chat",
    replyText: "   ",
  });
  assert.ok(normalizedBlank);
  assert.equal(normalizedBlank?.intent, "chat");
  assert.equal(normalizedBlank?.replyText, undefined);

  const fallback = evaluateParsedIntent(
    { intent: "chat", replyText: "   " },
    makeCtx()
  );
  assert.equal(fallback.status, "answer");
  assert.deepEqual(fallback.ops, []);
  assert.ok(fallback.reply.trim().length > 0);
  assert.equal(fallback.card?.status, "answer");
  assert.equal(fallback.card?.subtitle, fallback.reply);
  assert.deepEqual(fallback.card?.lines, []);
  assert.deepEqual(fallback.card?.actions, []);
  assert.equal(fallback.pendingDraft, undefined);
});

test("clarify always produces a non-empty reply and card subtitle", () => {
  const populated = evaluateParsedIntent(
    {
      intent: "clarify",
      paymentMode: null,
      clarifyQuestion: "Which shop is this sale for?",
    },
    makeCtx()
  );
  assert.equal(populated.status, "needs_confirmation");
  assert.equal(populated.ops.length, 0);
  assert.equal(populated.reply, "Which shop is this sale for?");
  assert.equal(populated.card?.subtitle, "Which shop is this sale for?");
  assert.ok((populated.card?.subtitle ?? "").trim().length > 0);

  const blanks: Array<string | undefined> = [undefined, "", "   "];
  for (const blank of blanks) {
    const res = evaluateParsedIntent(
      {
        intent: "clarify",
        paymentMode: null,
        ...(blank !== undefined ? { clarifyQuestion: blank } : {}),
      },
      makeCtx()
    );
    assert.equal(res.status, "needs_confirmation");
    assert.equal(res.ops.length, 0);
    assert.ok(res.reply.trim().length > 0);
    assert.ok((res.card?.subtitle ?? "").trim().length > 0);
    assert.equal(res.card?.subtitle, res.reply);
    assert.match(res.reply, /Rashmi Products data-entry assistant/);
  }
});

/* ------------------- 27 Dec Marathi Udhari testing fixes ------------------ */

function makeModakOrder(
  id: string,
  customer: string,
  quantity: number,
  unitRate: number,
  date = "2026-12-20"
): UdhariOrder {
  return {
    id,
    date,
    customer,
    productId: "ukdiche-modak",
    productName: "Ukdiche Modak",
    quantity,
    unit: "pc",
    unitRate,
    amount: quantity * unitRate,
    createdAt: `${date}T10:00:00.000Z`,
  };
}

test("27 Dec A: 'Anand sweets ne sagli udhari bharli' confirms exact ₹4,320 before saving", () => {
  const snapshot = makeSnapshot({
    udhariOrders: [
      makeModakOrder("ord-anand-modak", "Anand Sweets", 360, 12, "2026-12-20"),
    ],
  });
  const parsed: ParsedIntent = {
    intent: "udhari_payment",
    dateOffsetDays: 0,
    party: "Anand Sweets",
    settleFull: true,
    paymentMode: null,
  };

  const first = evaluateParsedIntent(parsed, makeCtx(snapshot));
  assert.equal(first.status, "needs_confirmation");
  assert.equal(first.ops.length, 0);
  assert.equal(first.card?.totalAmount, 4320);
  assert.deepEqual(
    first.card?.actions.map((action) => action.kind),
    ["confirm_cash", "confirm_upi"]
  );
  assert.equal(first.card?.actions[0]?.label, "Save ₹4,320 Cash");
  assert.equal(first.card?.actions[1]?.label, "Save ₹4,320 UPI");
  assert.ok(
    first.card?.lines.some(
      (line) =>
        /Ukdiche Modak/.test(line.detail ?? "") && /360/.test(line.detail ?? "")
    )
  );
  assert.ok(first.pendingDraft);

  const cashDraft = buildConfirmDraftForAction(
    first.card!.actions[0],
    first.pendingDraft
  );
  assert.ok(cashDraft);
  assert.equal(cashDraft?.paymentMode, "cash");
  assert.equal(cashDraft?.confirmedBackdate, undefined);
  assert.equal(cashDraft?.confirmed, undefined);

  const saved = evaluateParsedIntent(cashDraft!, makeCtx(snapshot));
  assert.equal(saved.status, "saved");
  assert.equal(saved.ops.length, 1);
  const op = saved.ops[0];
  assert.equal(op.kind, "upsert_udhari_payment");
  if (op.kind === "upsert_udhari_payment") {
    assert.equal(op.payment.amount, 4320);
    assert.equal(op.payment.mode, "cash");
    assert.equal(op.payment.customer, "Anand Sweets");
    assert.equal(op.linkedEntry.type, "income");
    assert.equal(op.linkedEntry.amount, 4320);
    assert.equal(op.linkedEntry.mode, "cash");
    assert.equal(op.linkedEntry.udhariPaymentId, op.payment.id);
  }
  assert.equal(saved.entryRefs?.length, 1);
  assert.equal(saved.entryRefs?.[0]?.kind, "udhari_payment");
  assert.equal(saved.entryRefs?.[0]?.amount, 4320);

  // Respects prior partial payment: ₹4,320 billed − ₹1,000 already paid = ₹3,320.
  const partialSnapshot = makeSnapshot({
    udhariOrders: [
      makeModakOrder("ord-anand-modak", "Anand Sweets", 360, 12, "2026-12-20"),
    ],
    udhariPayments: [
      {
        id: "pay-prior",
        date: "2026-12-22",
        customer: "Anand Sweets",
        amount: 1000,
        mode: "cash",
        ledgerEntryId: "entry-prior",
        createdAt: "2026-12-22T11:00:00.000Z",
      },
    ],
  });
  const partial = evaluateParsedIntent(parsed, makeCtx(partialSnapshot));
  assert.equal(partial.status, "needs_confirmation");
  assert.equal(partial.ops.length, 0);
  assert.equal(partial.card?.totalAmount, 3320);
  assert.equal(partial.card?.actions[0]?.label, "Save ₹3,320 Cash");
  const partialSaved = evaluateParsedIntent(
    { ...(partial.pendingDraft as ParsedIntent), paymentMode: "cash" },
    makeCtx(partialSnapshot)
  );
  assert.equal(partialSaved.status, "saved");
  assert.equal(partialSaved.ops.length, 1);
  const pOp = partialSaved.ops[0];
  assert.equal(pOp?.kind, "upsert_udhari_payment");
  if (pOp?.kind === "upsert_udhari_payment") {
    assert.equal(pOp.payment.amount, 3320);
  }

  // ₹0 pending -> answer with zero ops.
  const settledSnapshot = makeSnapshot({
    udhariOrders: [
      makeModakOrder("ord-anand-modak", "Anand Sweets", 360, 12, "2026-12-20"),
    ],
    udhariPayments: [
      {
        id: "pay-full",
        date: "2026-12-22",
        customer: "Anand Sweets",
        amount: 4320,
        mode: "cash",
        ledgerEntryId: "entry-full",
        createdAt: "2026-12-22T11:00:00.000Z",
      },
    ],
  });
  const settled = evaluateParsedIntent(parsed, makeCtx(settledSnapshot));
  assert.equal(settled.status, "answer");
  assert.equal(settled.ops.length, 0);
  assert.match(settled.reply, /Anand Sweets has no pending Udhari \(₹0\)/);
  assert.equal(settled.pendingDraft, undefined);
});

test("27 Dec B: 'Anand sweet ne 360 modakanchi udhari bharli' settles 360 pc Modak at ₹4,320 not ₹360", () => {
  const snapshot = makeSnapshot({
    udhariOrders: [
      makeModakOrder("ord-anand-modak", "Anand Sweets", 360, 12, "2026-12-20"),
    ],
  });
  const parsed: ParsedIntent = {
    intent: "udhari_payment",
    dateOffsetDays: 0,
    party: "Anand sweet",
    udhariProduct: "Ukdiche Modak",
    udhariQuantity: 360,
    paymentMode: null,
  };

  const first = evaluateParsedIntent(parsed, makeCtx(snapshot));
  assert.equal(first.status, "needs_confirmation");
  assert.equal(first.ops.length, 0);
  assert.equal(first.card?.totalAmount, 4320);
  assert.notEqual(first.card?.totalAmount, 360);
  assert.match(first.reply, /₹4,320/);
  assert.doesNotMatch(first.reply, /₹360/);
  assert.ok(
    first.card?.lines.some(
      (line) =>
        /Ukdiche Modak/.test(line.detail ?? "") && /360/.test(line.detail ?? "")
    )
  );
  const cashAction = first.card?.actions.find(
    (action) => action.kind === "confirm_cash"
  );
  assert.equal(cashAction?.label, "Save ₹4,320 Cash");
  assert.ok(cashAction);
  const draft = buildConfirmDraftForAction(cashAction, first.pendingDraft);
  assert.equal(draft?.udhariPayments?.[0]?.totalAmount, 4320);
  assert.equal(draft?.udhariPayments?.[0]?.orderId, "ord-anand-modak");

  const saved = evaluateParsedIntent(draft!, makeCtx(snapshot));
  assert.equal(saved.status, "saved");
  assert.equal(saved.ops.length, 1);
  const op = saved.ops[0];
  assert.equal(op.kind, "upsert_udhari_payment");
  if (op.kind === "upsert_udhari_payment") {
    assert.equal(op.payment.amount, 4320);
    assert.equal(op.payment.orderId, "ord-anand-modak");
    assert.equal(op.linkedEntry.amount, 4320);
  }

  // items[] alias resolves the same open order.
  const viaItems: ParsedIntent = {
    intent: "udhari_payment",
    dateOffsetDays: 0,
    party: "Anand Sweets",
    items: [{ product: "Ukdiche Modak", quantity: 360, unit: "pc" }],
    paymentMode: null,
  };
  const itemsFirst = evaluateParsedIntent(viaItems, makeCtx(snapshot));
  assert.equal(itemsFirst.status, "needs_confirmation");
  assert.equal(itemsFirst.card?.totalAmount, 4320);

  // A misparsed model that also puts the count into totalAmount still resolves
  // from the open order (never books ₹360).
  const misparsedAmount: ParsedIntent = {
    ...parsed,
    totalAmount: 360,
  };
  const misparsed = evaluateParsedIntent(misparsedAmount, makeCtx(snapshot));
  assert.equal(misparsed.status, "needs_confirmation");
  assert.equal(misparsed.ops.length, 0);
  assert.equal(misparsed.card?.totalAmount, 4320);

  // Partially paid order: ₹4,320 billed − ₹1,000 paid = ₹3,320 remaining.
  const partialSnapshot = makeSnapshot({
    udhariOrders: [
      makeModakOrder("ord-anand-modak", "Anand Sweets", 360, 12, "2026-12-20"),
    ],
    udhariPayments: [
      {
        id: "pay-prior",
        date: "2026-12-22",
        customer: "Anand Sweets",
        amount: 1000,
        mode: "cash",
        ledgerEntryId: "entry-prior",
        createdAt: "2026-12-22T11:00:00.000Z",
      },
    ],
  });
  const partial = evaluateParsedIntent(parsed, makeCtx(partialSnapshot));
  assert.equal(partial.status, "needs_confirmation");
  assert.equal(partial.card?.totalAmount, 3320);
  const partialAction = partial.card?.actions.find(
    (action) => action.kind === "confirm_cash"
  );
  assert.ok(partialAction);
  const partialDraft = buildConfirmDraftForAction(
    partialAction,
    partial.pendingDraft
  );
  const partialSaved = evaluateParsedIntent(partialDraft!, makeCtx(partialSnapshot));
  assert.equal(partialSaved.status, "saved");
  assert.equal(partialSaved.ops.length, 1);
  const pOp = partialSaved.ops[0];
  assert.equal(pOp?.kind, "upsert_udhari_payment");
  if (pOp?.kind === "upsert_udhari_payment") {
    assert.equal(pOp.payment.amount, 3320);
    assert.equal(pOp.payment.orderId, "ord-anand-modak");
  }

  // Unmatched product lists actual open orders and never guesses.
  const unmatched = evaluateParsedIntent(
    {
      intent: "udhari_payment",
      dateOffsetDays: 0,
      party: "Anand Sweets",
      udhariProduct: "Ladu",
      paymentMode: null,
    },
    makeCtx(snapshot)
  );
  assert.equal(unmatched.status, "needs_confirmation");
  assert.equal(unmatched.ops.length, 0);
  assert.equal(unmatched.card?.actions.length, 0);
  assert.match(unmatched.reply, /Open orders/i);
  assert.match(unmatched.reply, /Ukdiche Modak/);
  assert.match(unmatched.reply, /₹4,320/);
  assert.doesNotMatch(unmatched.reply, /₹360/);
  assert.ok(unmatched.card?.lines.some((line) => /Ukdiche Modak/.test(line.label)));

  // Quantity mismatch also refuses to guess.
  const wrongQty = evaluateParsedIntent(
    {
      intent: "udhari_payment",
      dateOffsetDays: 0,
      party: "Anand Sweets",
      udhariProduct: "Ukdiche Modak",
      udhariQuantity: 500,
      paymentMode: null,
    },
    makeCtx(snapshot)
  );
  assert.equal(wrongQty.status, "needs_confirmation");
  assert.equal(wrongQty.ops.length, 0);
  assert.match(wrongQty.reply, /Open orders/i);
  assert.ok(wrongQty.card?.lines.some((line) => /Ukdiche Modak/.test(line.label)));

  // Multiple open orders of the product without quantity: sum exact remaining
  // and target each open order once confirmed.
  const multiOrderSnapshot = makeSnapshot({
    udhariOrders: [
      makeModakOrder("ord-anand-1", "Anand Sweets", 360, 12, "2026-12-20"),
      makeModakOrder("ord-anand-2", "Anand Sweets", 100, 12, "2026-12-21"),
    ],
  });
  const multiOrder = evaluateParsedIntent(
    {
      intent: "udhari_payment",
      dateOffsetDays: 0,
      party: "Anand Sweets",
      udhariProduct: "Ukdiche Modak",
      paymentMode: null,
    },
    makeCtx(multiOrderSnapshot)
  );
  assert.equal(multiOrder.status, "needs_confirmation");
  assert.equal(multiOrder.card?.totalAmount, 4320 + 1200);
  const upiAction = multiOrder.card?.actions.find(
    (action) => action.kind === "confirm_upi"
  );
  assert.ok(upiAction);
  const multiOrderDraft = buildConfirmDraftForAction(
    upiAction,
    multiOrder.pendingDraft
  );
  const multiOrderSaved = evaluateParsedIntent(
    multiOrderDraft!,
    makeCtx(multiOrderSnapshot)
  );
  assert.equal(multiOrderSaved.status, "saved");
  assert.equal(multiOrderSaved.ops.length, 2);
  const orderIds: Array<string | undefined> = [];
  const amounts: number[] = [];
  for (const savedOp of multiOrderSaved.ops) {
    assert.equal(savedOp.kind, "upsert_udhari_payment");
    if (savedOp.kind !== "upsert_udhari_payment") continue;
    assert.equal(savedOp.payment.mode, "upi");
    orderIds.push(savedOp.payment.orderId);
    amounts.push(savedOp.payment.amount);
  }
  assert.deepEqual(orderIds, ["ord-anand-1", "ord-anand-2"]);
  assert.deepEqual(amounts, [4320, 1200]);
});

test("27 Dec C: 'Anand and vivek paid their modak udhari' confirms ₹9,120 then saves 2 payments & undo works", () => {
  const snapshot = makeSnapshot({
    knownIncomeParties: [...DEFAULT_INCOME_PARTIES, "Vivek Hotel"],
    udhariOrders: [
      makeModakOrder("ord-anand-modak", "Anand Sweets", 360, 12, "2026-12-20"),
      makeModakOrder("ord-vivek-modak", "Vivek Hotel", 400, 12, "2026-12-20"),
    ],
  });
  const parsed: ParsedIntent = {
    intent: "udhari_payment",
    dateOffsetDays: 0,
    paymentMode: null,
    udhariPayments: [
      { party: "Anand Sweets", product: "Ukdiche Modak", paymentMode: null },
      { party: "vivek", product: "Ukdiche Modak", paymentMode: null },
    ],
  };

  const first = evaluateParsedIntent(parsed, makeCtx(snapshot));
  assert.equal(first.status, "needs_confirmation");
  assert.equal(first.ops.length, 0);
  assert.equal(first.card?.totalAmount, 9120);
  assert.equal(first.card?.lines.length, 2);
  assert.deepEqual(
    first.card?.lines.map((line) => line.amount),
    [4320, 4800]
  );
  assert.ok(
    first.card?.lines.some(
      (line) =>
        line.label === "Anand Sweets" && /Ukdiche Modak/.test(line.detail ?? "")
    )
  );
  assert.ok(
    first.card?.lines.some(
      (line) =>
        line.label === "Vivek Hotel" && /Ukdiche Modak/.test(line.detail ?? "")
    )
  );
  assert.equal(first.card?.actions[0]?.label, "Save ₹9,120 Cash");
  assert.equal(first.card?.actions[1]?.label, "Save ₹9,120 UPI");
  assert.equal(first.pendingDraft?.udhariPayments?.length, 2);

  const cashAction = first.card?.actions.find(
    (action) => action.kind === "confirm_cash"
  );
  assert.ok(cashAction);
  const cashDraft = buildConfirmDraftForAction(cashAction, first.pendingDraft);
  assert.equal(cashDraft?.paymentMode, "cash");
  assert.equal(cashDraft?.confirmedBackdate, undefined);
  assert.equal(cashDraft?.confirmed, undefined);

  const saved = evaluateParsedIntent(cashDraft!, makeCtx(snapshot));
  assert.equal(saved.status, "saved");
  assert.equal(saved.ops.length, 2);
  assert.equal(saved.entryRefs?.length, 2);
  const customers: string[] = [];
  const amounts: number[] = [];
  const orderIds: Array<string | undefined> = [];
  for (const op of saved.ops) {
    assert.equal(op.kind, "upsert_udhari_payment");
    if (op.kind !== "upsert_udhari_payment") continue;
    assert.equal(op.payment.mode, "cash");
    assert.equal(op.linkedEntry.type, "income");
    assert.equal(op.linkedEntry.amount, op.payment.amount);
    assert.equal(op.linkedEntry.mode, "cash");
    assert.equal(op.linkedEntry.udhariPaymentId, op.payment.id);
    customers.push(op.payment.customer);
    amounts.push(op.payment.amount);
    orderIds.push(op.payment.orderId);
  }
  assert.deepEqual(customers, ["Anand Sweets", "Vivek Hotel"]);
  assert.deepEqual(amounts, [4320, 4800]);
  assert.deepEqual(orderIds, ["ord-anand-modak", "ord-vivek-modak"]);

  const savedRefs = saved.entryRefs ?? [];
  assert.deepEqual(
    savedRefs.map((ref) => ref.kind),
    ["udhari_payment", "udhari_payment"]
  );
  assert.deepEqual(
    savedRefs.map((ref) => ref.amount),
    [4320, 4800]
  );
  const undoOps = buildUndoOpsForEntryRefs(savedRefs);
  assert.equal(undoOps.length, 2);
  assert.ok(undoOps.every((op) => op.kind === "delete_udhari_payment"));
  assert.deepEqual(
    undoOps.map((op) => (op.kind === "delete_udhari_payment" ? op.paymentId : "")),
    savedRefs.map((ref) => ref.id)
  );
  assert.deepEqual(
    undoOps.map((op) =>
      op.kind === "delete_udhari_payment" ? op.ledgerEntryIds : []
    ),
    savedRefs.map((ref) => [ref.linkedEntryId])
  );

  // Explicit rupee multi-party settlements save directly in one response.
  const explicit = evaluateParsedIntent(
    {
      intent: "udhari_payment",
      dateOffsetDays: 0,
      paymentMode: null,
      udhariPayments: [
        { party: "Anand Sweets", totalAmount: 1000, paymentMode: "cash" },
        { party: "Vivek Hotel", totalAmount: 4800, paymentMode: "upi" },
      ],
    },
    makeCtx(snapshot)
  );
  assert.equal(explicit.status, "saved");
  assert.equal(explicit.ops.length, 2);
  assert.equal(explicit.entryRefs?.length, 2);
  const explicitModes: string[] = [];
  for (const op of explicit.ops) {
    if (op.kind === "upsert_udhari_payment") explicitModes.push(op.payment.mode);
  }
  assert.deepEqual(explicitModes, ["cash", "upi"]);

  // Backdated multi-party settlement still requires confirm_backdate after
  // picking Cash/UPI — mode pick must not bypass the verified pouch guard.
  const backdateSnapshot = makeSnapshot({
    knownIncomeParties: [...DEFAULT_INCOME_PARTIES, "Vivek Hotel"],
    reconciliations: [{ date: "2026-12-20", actualCashCount: 50000 }],
    udhariOrders: [
      makeModakOrder("ord-anand-modak", "Anand Sweets", 360, 12, "2026-12-15"),
      makeModakOrder("ord-vivek-modak", "Vivek Hotel", 400, 12, "2026-12-15"),
    ],
  });
  const backdatedParsed: ParsedIntent = {
    intent: "udhari_payment",
    dateOffsetDays: -6, // 2026-12-20 — exactly on the verified pouch cutoff
    paymentMode: null,
    udhariPayments: [
      { party: "Anand Sweets", product: "Ukdiche Modak", paymentMode: null },
      { party: "Vivek Hotel", product: "Ukdiche Modak", paymentMode: null },
    ],
  };
  const backdatedFirst = evaluateParsedIntent(
    backdatedParsed,
    makeCtx(backdateSnapshot)
  );
  assert.equal(backdatedFirst.status, "needs_confirmation");
  assert.equal(backdatedFirst.card?.totalAmount, 9120);
  const pickCashAction = backdatedFirst.card?.actions.find(
    (action) => action.kind === "confirm_cash"
  );
  assert.ok(pickCashAction);
  const pickCash = buildConfirmDraftForAction(
    pickCashAction,
    backdatedFirst.pendingDraft
  );
  assert.equal(pickCash?.paymentMode, "cash");
  assert.equal(pickCash?.confirmedBackdate, undefined);

  const blocked = evaluateParsedIntent(pickCash!, makeCtx(backdateSnapshot));
  assert.equal(blocked.status, "needs_confirmation");
  assert.equal(blocked.ops.length, 0);
  assert.match(blocked.reply, /verified pouch/i);
  assert.ok(
    blocked.card?.actions.some((action) => action.kind === "confirm_backdate")
  );
  assert.equal(blocked.pendingDraft?.paymentMode, "cash");

  const confirmBackdateAction = blocked.card?.actions.find(
    (action) => action.kind === "confirm_backdate"
  );
  assert.ok(confirmBackdateAction);
  const confirmBackdate = buildConfirmDraftForAction(
    confirmBackdateAction,
    blocked.pendingDraft
  );
  assert.equal(confirmBackdate?.confirmedBackdate, true);
  const backdateSaved = evaluateParsedIntent(
    confirmBackdate!,
    makeCtx(backdateSnapshot)
  );
  assert.equal(backdateSaved.status, "saved");
  assert.equal(backdateSaved.ops.length, 2);
  assert.equal(backdateSaved.entryRefs?.length, 2);
});

test("normalizeParsedIntent + prompt cover settleFull, product filters and multi-party udhariPayments", () => {
  const full = normalizeParsedIntent({
    intent: "udhari_payment",
    party: "Anand Sweets",
    settleFull: true,
    totalAmount: "not-a-number",
    paymentMode: null,
  });
  assert.equal(full?.settleFull, true);
  assert.equal(full?.totalAmount, undefined);

  const product = normalizeParsedIntent({
    intent: "udhari_payment",
    party: "Anand Sweets",
    udhariProduct: "Ukdiche Modak",
    udhariQuantity: "360",
    paymentMode: null,
  });
  assert.equal(product?.udhariProduct, "Ukdiche Modak");
  assert.equal(product?.udhariQuantity, 360);
  assert.equal(product?.totalAmount, undefined);

  const multi = normalizeParsedIntent({
    intent: "udhari_payment",
    paymentMode: null,
    udhariPayments: [
      { party: "Anand Sweets", product: "Ukdiche Modak", paymentMode: null },
      {
        party: "Vivek Hotel",
        totalAmount: "4800",
        paymentMode: "upi",
        orderId: "ord-v",
      },
      { party: "", totalAmount: 500 },
      { party: "No Amount", settleFull: true },
    ],
  });
  assert.equal(multi?.udhariPayments?.length, 3);
  assert.equal(multi?.udhariPayments?.[0]?.product, "Ukdiche Modak");
  assert.equal(multi?.udhariPayments?.[1]?.totalAmount, 4800);
  assert.equal(multi?.udhariPayments?.[1]?.paymentMode, "upi");
  assert.equal(multi?.udhariPayments?.[1]?.orderId, "ord-v");
  assert.equal(multi?.udhariPayments?.[2]?.settleFull, true);

  const prompt = buildAssistantSystemPrompt(makeSnapshot(), TODAY, "web");
  assert.match(prompt, /360 modakanchi udhari bharli/);
  assert.match(prompt, /sagli udhari bharli/);
  assert.match(prompt, /udhariPayments/);
  assert.match(prompt, /settleFull/);
  assert.match(prompt, /paid all their udhari/i);
});

test("party_summary: Tatke today aggregates sales, Udhari orders & payments once with exact paise", () => {
  const snapshot = makeSnapshot({
    knownIncomeParties: [...DEFAULT_INCOME_PARTIES, "Tatke"],
    recentEntries: [
      {
        date: TODAY,
        entry: {
          id: "sale-cash-1",
          type: "income",
          party: "Tatke",
          amount: 600.25,
          mode: "cash",
          items: [
            {
              productId: "ukdiche-modak",
              productName: "Ukdiche Modak",
              quantity: 20,
              unit: "pc",
              unitRate: 30.0125,
              amount: 600.25,
            },
          ],
          createdAt: `${TODAY}T09:00:00.000Z`,
        },
      },
      {
        date: TODAY,
        entry: {
          id: "sale-upi-1",
          type: "income",
          party: "Tatke",
          amount: 250.1,
          mode: "upi",
          items: [
            {
              productId: "puranpoli",
              productName: "Puranpoli",
              quantity: 5,
              unit: "pkt",
              unitRate: 50.02,
              amount: 250.1,
            },
          ],
          createdAt: `${TODAY}T09:30:00.000Z`,
        },
      },
      // Linked Udhari payment Cashbook row: must NOT be counted as a Cash sale.
      {
        date: TODAY,
        entry: {
          id: "entry-upay-1",
          type: "income",
          party: "Tatke",
          amount: 300,
          mode: "cash",
          udhariPaymentId: "upay-1",
          createdAt: `${TODAY}T11:00:00.000Z`,
        },
      },
      // Another shop's sale today must never leak into Tatke's summary.
      makeIncomeEntry("other-shop", "Anand Sweets", "cash", 5000, TODAY),
    ],
    udhariOrders: [
      {
        id: "uord-tatke-1",
        date: TODAY,
        customer: "Tatke",
        productId: "puranpoli",
        productName: "Puranpoli",
        quantity: 5,
        unit: "pkt",
        unitRate: 99.95,
        amount: 499.75,
        createdAt: `${TODAY}T10:00:00.000Z`,
      },
    ],
    udhariPayments: [
      {
        id: "upay-1",
        date: TODAY,
        customer: "Tatke",
        amount: 300,
        mode: "cash",
        ledgerEntryId: "entry-upay-1",
        createdAt: `${TODAY}T11:00:00.000Z`,
      },
    ],
  });

  const res = evaluateParsedIntent(
    {
      intent: "query",
      queryType: "party_summary",
      party: "Tatke",
      dateOffsetDays: 0,
      queryPeriod: "day",
    },
    makeCtx(snapshot)
  );
  assert.equal(res.status, "answer");
  assert.equal(res.ops.length, 0);
  assert.equal(res.card?.title, "Tatke · Today");
  assert.equal(res.card?.badge, "Summary");
  assert.equal(res.card?.party, "Tatke");
  // 600.25 cash sale + 250.10 UPI sale + 499.75 Udhari order = 1350.10.
  // The linked 300 Cashbook row is excluded (reported as payment received).
  assert.equal(res.card?.totalAmount, 1350.1);
  assert.ok(
    res.card?.lines.some(
      (line) => line.label === "Cash sale" && line.amount === 600.25
    )
  );
  assert.ok(
    res.card?.lines.some(
      (line) => line.label === "UPI sale" && line.amount === 250.1
    )
  );
  assert.ok(
    res.card?.lines.some(
      (line) => line.detail === "Udhari order" && line.amount === 499.75
    )
  );
  assert.ok(
    res.card?.lines.some(
      (line) =>
        line.label === "Udhari payment received" && line.amount === 300
    )
  );
  assert.ok(
    !res.card?.lines.some(
      (line) => line.label === "Cash sale" && line.amount === 300
    )
  );
  assert.match(res.reply, /₹1,350\.1/);
  assert.match(res.reply, /Udhari payments received ₹300/);

  // Defense-in-depth: today_summary with a party must route to party_summary.
  const defense = evaluateParsedIntent(
    {
      intent: "query",
      queryType: "today_summary",
      party: "Tatke",
      dateOffsetDays: 0,
      queryPeriod: "day",
    },
    makeCtx(snapshot)
  );
  assert.equal(defense.status, "answer");
  assert.equal(defense.card?.title, "Tatke · Today");
  assert.equal(defense.card?.totalAmount, 1350.1);
  assert.ok(!defense.reply.includes("5,000"));
});

test("party_summary: zero entries today returns ₹0 and mentions pending Udhari cleanly", () => {
  const snapshot = makeSnapshot({
    knownUdhariCustomers: ["Tatke"],
    recentEntries: [makeIncomeEntry("other", "Anand Sweets", "cash", 5000, TODAY)],
    udhariOrders: [makeUdhariOrder("uord-tatke-old", "Tatke", 2000, "2026-12-20")],
  });
  const res = evaluateParsedIntent(
    {
      intent: "query",
      queryType: "party_summary",
      party: "Tatke",
      dateOffsetDays: 0,
      queryPeriod: "day",
    },
    makeCtx(snapshot)
  );
  assert.equal(res.status, "answer");
  assert.equal(res.ops.length, 0);
  assert.equal(res.card?.totalAmount, 0);
  assert.match(res.reply, /No entries for Tatke on 26 Dec \(₹0\)\./);
  assert.match(res.reply, /Current pending Udhari: ₹2,000\./);
  assert.ok(!res.reply.includes("5,000"));
  assert.ok(
    res.card?.lines.some(
      (line) => line.label === "Current pending Udhari" && line.amount === 2000
    )
  );
});

test("today_summary: uses todayOpeningCash for exact pouch closing and labels a 1-day net honestly", () => {
  const entries: AssistantRecentEntry[] = [
    makeIncomeEntry("cash-in-1", "Anand Sweets", "cash", 15787, TODAY),
    {
      date: TODAY,
      entry: {
        id: "cash-out-1",
        type: "expense",
        party: "समर्थ",
        amount: 4000,
        mode: "cash",
        createdAt: `${TODAY}T10:00:00.000Z`,
      },
    },
  ];

  const withOpening = evaluateParsedIntent(
    { intent: "query", queryType: "today_summary" },
    makeCtx(makeSnapshot({ todayOpeningCash: 145131, recentEntries: entries }))
  );
  assert.equal(withOpening.status, "answer");
  assert.equal(withOpening.card?.totalAmount, 156918);
  assert.ok(
    withOpening.card?.lines.some(
      (line) => line.label === "Pouch closing cash" && line.amount === 156918
    )
  );
  assert.match(withOpening.reply, /Pouch closing cash ₹1,56,918/);
  assert.ok(
    !withOpening.card?.lines.some((line) => line.label === "Today's cash net")
  );

  const withoutOpening = evaluateParsedIntent(
    { intent: "query", queryType: "today_summary" },
    makeCtx(makeSnapshot({ recentEntries: entries }))
  );
  assert.equal(withoutOpening.card?.totalAmount, 11787);
  assert.ok(
    withoutOpening.card?.lines.some(
      (line) => line.label === "Today's cash net" && line.amount === 11787
    )
  );
  assert.ok(
    !withoutOpening.card?.lines.some(
      (line) => line.label === "Pouch closing cash"
    )
  );
  assert.ok(!withoutOpening.reply.includes("Pouch closing"));
});

test("product_sales aggregates Cashbook items + Udhari orders once and handles unknown products honestly", () => {
  const snapshot = makeSnapshot({
    recentEntries: [
      {
        date: TODAY,
        entry: {
          id: "sale-multi",
          type: "income",
          party: "Anand Sweets",
          amount: 350,
          mode: "cash",
          items: [
            {
              productId: "ukdiche-modak",
              productName: "Ukdiche Modak",
              quantity: 10,
              unit: "pc",
              unitRate: 25,
              amount: 250,
            },
            {
              productId: "puranpoli",
              productName: "Puranpoli",
              quantity: 2,
              unit: "pkt",
              unitRate: 50,
              amount: 100,
            },
          ],
          createdAt: `${TODAY}T09:00:00.000Z`,
        },
      },
      // Udhari payment row with items must be excluded from product sales.
      {
        date: TODAY,
        entry: {
          id: "sale-upay-linked",
          type: "income",
          party: "Anand Sweets",
          amount: 125,
          mode: "cash",
          udhariPaymentId: "upay-linked",
          items: [
            {
              productId: "ukdiche-modak",
              productName: "Ukdiche Modak",
              quantity: 5,
              unit: "pc",
              unitRate: 25,
              amount: 125,
            },
          ],
          createdAt: `${TODAY}T10:00:00.000Z`,
        },
      },
    ],
    udhariOrders: [
      {
        id: "uord-modak",
        date: TODAY,
        customer: "Anand Sweets",
        productId: "ukdiche-modak",
        productName: "Ukdiche Modak",
        quantity: 6,
        unit: "pc",
        unitRate: 25,
        amount: 150,
        createdAt: `${TODAY}T11:00:00.000Z`,
      },
      makeUdhariOrder("uord-puran", "Anand Sweets", 200, TODAY),
    ],
  });

  const modak = evaluateParsedIntent(
    {
      intent: "query",
      queryType: "product_sales",
      queryProduct: "Ukdiche Modak",
      dateOffsetDays: 0,
      queryPeriod: "day",
    },
    makeCtx(snapshot)
  );
  assert.equal(modak.status, "answer");
  assert.equal(modak.ops.length, 0);
  assert.equal(modak.card?.totalAmount, 400);
  assert.equal(modak.card?.lines[0]?.label, "Ukdiche Modak");
  assert.equal(modak.card?.lines[0]?.detail, "16 pcs");
  assert.match(modak.reply, /16 pcs/);
  assert.match(modak.reply, /₹400/);

  const all = evaluateParsedIntent(
    {
      intent: "query",
      queryType: "product_sales",
      dateOffsetDays: 0,
      queryPeriod: "day",
    },
    makeCtx(snapshot)
  );
  assert.equal(all.card?.totalAmount, 700);
  assert.ok(
    all.card?.lines.some(
      (line) => line.label === "Ukdiche Modak" && line.amount === 400
    )
  );
  assert.ok(
    all.card?.lines.some(
      (line) => line.label === "Puranpoli" && line.amount === 300
    )
  );

  const unknown = evaluateParsedIntent(
    {
      intent: "query",
      queryType: "product_sales",
      queryProduct: "Ghavne",
      dateOffsetDays: 0,
      queryPeriod: "day",
    },
    makeCtx(snapshot)
  );
  assert.equal(unknown.status, "answer");
  assert.equal(unknown.ops.length, 0);
  assert.equal(unknown.card?.totalAmount, 0);
  assert.match(unknown.reply, /"Ghavne" is not in your product catalog/);

  const unknownOrder = evaluateParsedIntent(
    {
      intent: "udhari_order",
      dateOffsetDays: 0,
      party: "Anand Sweets",
      items: [{ product: "Ghavne", quantity: 10, unit: "pc" }],
    },
    makeCtx(snapshot)
  );
  assert.equal(unknownOrder.status, "needs_confirmation");
  assert.equal(unknownOrder.ops.length, 0);
  assert.equal(unknownOrder.card?.title, "Unknown product");
  assert.match(unknownOrder.card?.warning ?? "", /Unknown product: Ghavne/);
  assert.equal(unknownOrder.pendingDraft?.items?.[0]?.product, "Ghavne");
});

test("expense_summary filters by vendor and month period with paise-safe grouping", () => {
  const makeExpense = (
    id: string,
    party: string,
    amount: number,
    date: string
  ): AssistantRecentEntry => ({
    date,
    entry: {
      id,
      type: "expense",
      party,
      amount,
      mode: "cash",
      createdAt: `${date}T09:00:00.000Z`,
    },
  });
  const snapshot = makeSnapshot({
    recentEntries: [
      makeExpense("gas-1", "Gas", 1200, "2026-12-05"),
      makeExpense("gas-2", "Gas", 450.5, TODAY),
      makeExpense("samartha-1", "समर्थ", 500, "2026-12-10"),
      // Previous month must be excluded from the month-to-date window.
      makeExpense("gas-prev-month", "Gas", 999, "2026-11-28"),
    ],
  });

  const gas = evaluateParsedIntent(
    {
      intent: "query",
      queryType: "expense_summary",
      party: "Gas",
      dateOffsetDays: 0,
      queryPeriod: "month",
    },
    makeCtx(snapshot)
  );
  assert.equal(gas.status, "answer");
  assert.equal(gas.ops.length, 0);
  assert.equal(gas.card?.totalAmount, 1650.5);
  assert.equal(gas.card?.totalTone, "expense");
  assert.equal(gas.card?.title, "Gas · This month");
  assert.equal(gas.card?.lines.length, 1);
  assert.equal(gas.card?.lines[0]?.label, "Gas");
  assert.equal(gas.card?.lines[0]?.amount, 1650.5);
  assert.match(gas.reply, /₹1,650\.5/);

  const all = evaluateParsedIntent(
    {
      intent: "query",
      queryType: "expense_summary",
      dateOffsetDays: 0,
      queryPeriod: "month",
    },
    makeCtx(snapshot)
  );
  assert.equal(all.card?.totalAmount, 2150.5);
  assert.equal(all.card?.lines[0]?.label, "Gas");
  assert.equal(all.card?.lines[0]?.amount, 1650.5);
  assert.ok(
    all.card?.lines.some(
      (line) => line.label === "समर्थ" && line.amount === 500
    )
  );
});

test("normalizeParsedIntent preserves new query fields and prompt enforces product honesty", () => {
  const parsed = normalizeParsedIntent({
    intent: "query",
    queryType: "product_sales",
    queryPeriod: "month",
    queryProduct: " Ukdiche Modak ",
  });
  assert.equal(parsed?.queryType, "product_sales");
  assert.equal(parsed?.queryPeriod, "month");
  assert.equal(parsed?.queryProduct, "Ukdiche Modak");

  const badPeriod = normalizeParsedIntent({
    intent: "query",
    queryType: "party_summary",
    queryPeriod: "year",
  });
  assert.equal(badPeriod?.queryType, "party_summary");
  assert.equal(badPeriod?.queryPeriod, undefined);

  const prompt = buildAssistantSystemPrompt(makeSnapshot(), TODAY, "android");
  assert.match(prompt, /NEVER substitute an unknown product name/);
  assert.match(prompt, /Ghavne/);
  assert.match(prompt, /party_summary/);
  assert.match(prompt, /product_sales/);
  assert.match(prompt, /expense_summary/);
  assert.match(prompt, /Ajj tatke che kiti zalet\?/);
});
