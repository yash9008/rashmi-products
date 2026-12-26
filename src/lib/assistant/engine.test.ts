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
