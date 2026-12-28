import assert from "node:assert/strict";
import test from "node:test";
import {
  AGENT_MAX_STEPS,
  runAndroidAssistantAgent,
  type AgentCallModel,
  type AgentModelCallRequest,
} from "@/lib/assistant/agent";
import {
  createAssistantToolState,
  executeAssistantTool,
} from "@/lib/assistant/tools";
import {
  DEFAULT_EXPENSE_LABELS,
  DEFAULT_INCOME_PARTIES,
  DEFAULT_PRODUCTS,
} from "@/lib/storage";
import type {
  AssistantRecentEntry,
  AssistantStoreSnapshot,
} from "@/lib/assistant/types";
import type {
  CashProfile,
  ProductItem,
  UdhariOrder,
  UdhariPayment,
} from "@/types/ledger";

const TODAY = "2026-12-26";
const YESTERDAY = "2026-12-25";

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

function makeEntry(args: {
  id: string;
  date: string;
  type: "income" | "expense";
  party: string;
  mode: "cash" | "upi";
  amount: number;
  createdAt?: string;
  udhariPaymentId?: string;
}): AssistantRecentEntry {
  return {
    date: args.date,
    entry: {
      id: args.id,
      type: args.type,
      party: args.party,
      amount: args.amount,
      mode: args.mode,
      ...(args.udhariPaymentId
        ? { udhariPaymentId: args.udhariPaymentId }
        : {}),
      createdAt: args.createdAt ?? `${args.date}T08:00:00.000Z`,
    },
  };
}

function makeUdhariOrder(args: {
  id: string;
  date: string;
  customer: string;
  productId: string;
  productName: string;
  quantity: number;
  unit: "pkt" | "pc" | "kg";
  unitRate: number;
  amount: number;
  createdAt?: string;
}): UdhariOrder {
  return {
    id: args.id,
    date: args.date,
    customer: args.customer,
    productId: args.productId,
    productName: args.productName,
    quantity: args.quantity,
    unit: args.unit,
    unitRate: args.unitRate,
    amount: args.amount,
    createdAt: args.createdAt ?? `${args.date}T09:00:00.000Z`,
  };
}

function parseToolMessage(
  request: AgentModelCallRequest,
  toolCallId: string
): Record<string, unknown> {
  const message = request.messages.find(
    (item) => item.role === "tool" && item.tool_call_id === toolCallId
  );
  assert.ok(message, `expected tool message for ${toolCallId}`);
  return JSON.parse(message.content ?? "{}") as Record<string, unknown>;
}

/* ------------------------------------------------------------------------ */
/* 1 — Screenshot 1 repro: "Yesterday's upi payments"                       */
/* ------------------------------------------------------------------------ */

test("1: query_entries filters dateOffsetDays -1 + paymentMode upi with exact paise-safe total; agent returns clean answer without card", async () => {
  const linkedEntry = makeEntry({
    id: "entry-up-1",
    date: YESTERDAY,
    type: "income",
    party: "Anand Sweets",
    mode: "upi",
    amount: 300,
    createdAt: `${YESTERDAY}T10:00:00.000Z`,
    udhariPaymentId: "up-1",
  });
  const linkedPayment: UdhariPayment = {
    id: "up-1",
    date: YESTERDAY,
    customer: "Anand Sweets",
    amount: 300,
    mode: "upi",
    ledgerEntryId: "entry-up-1",
    createdAt: `${YESTERDAY}T10:00:00.000Z`,
  };

  const snapshot = makeSnapshot({
    recentEntries: [
      makeEntry({
        id: "upi-1",
        date: YESTERDAY,
        type: "income",
        party: "Anand Sweets",
        mode: "upi",
        amount: 123.45,
        createdAt: `${YESTERDAY}T08:00:00.000Z`,
      }),
      makeEntry({
        id: "cash-1",
        date: YESTERDAY,
        type: "income",
        party: "Suruchi Sweets",
        mode: "cash",
        amount: 500,
        createdAt: `${YESTERDAY}T08:10:00.000Z`,
      }),
      makeEntry({
        id: "upi-2",
        date: YESTERDAY,
        type: "income",
        party: "Anand Sweets",
        mode: "upi",
        amount: 678.9,
        createdAt: `${YESTERDAY}T09:00:00.000Z`,
      }),
      makeEntry({
        id: "exp-upi",
        date: YESTERDAY,
        type: "expense",
        party: "भाडे",
        mode: "upi",
        amount: 200.1,
        createdAt: `${YESTERDAY}T07:00:00.000Z`,
      }),
      makeEntry({
        id: "today-upi",
        date: TODAY,
        type: "income",
        party: "Hanuman Corner",
        mode: "upi",
        amount: 999,
        createdAt: `${TODAY}T08:00:00.000Z`,
      }),
      linkedEntry,
    ],
    udhariOrders: [
      makeUdhariOrder({
        id: "uo-1",
        date: YESTERDAY,
        customer: "Anand Sweets",
        productId: "puranpoli",
        productName: "Puranpoli",
        quantity: 10,
        unit: "pkt",
        unitRate: 45,
        amount: 450,
      }),
    ],
    udhariPayments: [linkedPayment],
  });

  const calls: AgentModelCallRequest[] = [];
  const naturalReply =
    "Yesterday's UPI total was ₹1,302.45 across 4 entries — ₹802.35 sales, ₹200.10 expenses and ₹300.00 from Anand Sweets.";
  const callModel: AgentCallModel = async (req) => {
    calls.push(req);
    if (req.step === 0) {
      return {
        content: "",
        toolCalls: [
          {
            id: "call_q1",
            name: "query_entries",
            arguments: JSON.stringify({
              dateOffsetDays: -1,
              paymentMode: "upi",
            }),
          },
        ],
      };
    }
    return { content: naturalReply, toolCalls: [] };
  };

  const res = await runAndroidAssistantAgent({
    message: "Yesterday's upi payments",
    today: TODAY,
    snapshot,
    callModel,
  });

  assert.equal(calls.length, 2);
  const toolData = parseToolMessage(calls[1], "call_q1");
  assert.equal(toolData.dateFrom, YESTERDAY);
  assert.equal(toolData.dateTo, YESTERDAY);
  assert.equal(toolData.count, 4);
  assert.equal(toolData.totalAmount, 1302.45);
  assert.deepEqual(toolData.byType, {
    income: 802.35,
    expense: 200.1,
    udhariOrders: 0,
    udhariPayments: 300,
  });
  assert.deepEqual(toolData.byMode, {
    cash: 0,
    upi: 1302.45,
    udhari: 0,
  });
  assert.equal(toolData.truncated, false);

  const entries = toolData.entries as Array<Record<string, unknown>>;
  assert.equal(entries.length, 4);
  assert.deepEqual(
    entries.map((entry) => entry.id),
    ["up-1", "upi-2", "upi-1", "exp-upi"]
  );
  assert.ok(entries.every((entry) => entry.mode === "upi"));
  assert.ok(entries.every((entry) => entry.date === YESTERDAY));
  assert.ok(!entries.some((entry) => entry.id === "cash-1"));
  assert.ok(!entries.some((entry) => entry.id === "today-upi"));
  assert.ok(!entries.some((entry) => entry.id === "uo-1"));

  assert.equal(res.status, "answer");
  assert.deepEqual(res.ops, []);
  assert.equal(res.card, undefined);
  assert.equal(res.pendingDraft, undefined);
  assert.equal(res.reply, naturalReply);
});

/* ------------------------------------------------------------------------ */
/* 2 — Screenshot 2 repro: chained add_product -> log_sale                  */
/* ------------------------------------------------------------------------ */

test("2: chained add_product -> log_sale resolves the new product in the same turn and emits both ops in order", async () => {
  const snapshot = makeSnapshot();
  const calls: AgentModelCallRequest[] = [];
  const finalReply =
    "Added Ghavne (pc, ₹15) and logged 70 pc udhari for Salvi yesterday — ₹1,050.";

  const callModel: AgentCallModel = async (req) => {
    calls.push(req);
    if (req.step === 0) {
      return {
        content: "",
        toolCalls: [
          {
            id: "call_add",
            name: "add_product",
            arguments: JSON.stringify({
              name: "Ghavne",
              defaultUnit: "pc",
              defaultRate: 15,
            }),
          },
        ],
      };
    }
    if (req.step === 1) {
      return {
        content: "",
        toolCalls: [
          {
            id: "call_sale",
            name: "log_sale",
            arguments: JSON.stringify({
              intent: "udhari_order",
              party: "Salvi",
              items: [{ product: "Ghavne", quantity: 70, unit: "pc" }],
              dateOffsetDays: -1,
            }),
          },
        ],
      };
    }
    return { content: finalReply, toolCalls: [] };
  };

  const res = await runAndroidAssistantAgent({
    message: "Add ghavne pc ₹15 and log 70 pc udhari for Salvi yesterday",
    today: TODAY,
    snapshot,
    callModel,
  });

  assert.equal(calls.length, 3);

  const addResult = parseToolMessage(calls[1], "call_add");
  assert.equal(addResult.ok, true);
  assert.equal(addResult.alreadyExists, false);
  const added = addResult.product as ProductItem;
  assert.equal(added.name, "Ghavne");
  assert.equal(added.id, "ghavne");
  assert.equal(added.defaultUnit, "pc");
  assert.deepEqual(added.allowedUnits, ["pc"]);
  assert.equal(added.defaultPieceRate, 15);

  const saleResult = parseToolMessage(calls[2], "call_sale");
  assert.equal(saleResult.status, "saved");
  assert.equal(saleResult.saved, true);
  assert.ok(!JSON.stringify(saleResult).includes("Unknown product"));
  const saleCard = saleResult.card as Record<string, unknown>;
  assert.equal(saleCard.totalAmount, 1050);
  assert.equal(saleCard.title, "Udhari order saved");

  assert.equal(res.status, "saved");
  assert.equal(res.ops.length, 2);
  assert.equal(res.ops[0].kind, "upsert_product");
  assert.equal(res.ops[1].kind, "upsert_udhari_order");
  assert.equal(res.ops[0].kind === "upsert_product" ? res.ops[0].product.name : "", "Ghavne");
  if (res.ops[1].kind === "upsert_udhari_order") {
    const order = res.ops[1].order;
    assert.equal(order.customer, "Salvi");
    assert.equal(order.productName, "Ghavne");
    assert.equal(order.quantity, 70);
    assert.equal(order.unit, "pc");
    assert.equal(order.unitRate, 15);
    assert.equal(order.date, YESTERDAY);
    assert.equal(order.amount, 1050);
  } else {
    assert.fail("expected upsert_udhari_order op");
  }
  assert.equal(res.card?.totalAmount, 1050);
  assert.equal(res.reply, finalReply);
  // Caller's snapshot must never be mutated by tool side effects.
  assert.equal(snapshot.products?.length, DEFAULT_PRODUCTS.length);
  assert.ok(!(snapshot.products ?? []).some((product) => product.name === "Ghavne"));
});

/* ------------------------------------------------------------------------ */
/* 3 — Unknown product graceful conversation                                */
/* ------------------------------------------------------------------------ */

test("3: unknown product with 0 action buttons does not dead-end; model gets tool result and asks naturally", async () => {
  const calls: AgentModelCallRequest[] = [];
  const question =
    "Chakli isn't in your catalog yet — want me to add it? What unit and rate should I use?";

  const callModel: AgentCallModel = async (req) => {
    calls.push(req);
    if (req.step === 0) {
      return {
        content: "",
        toolCalls: [
          {
            id: "call_sale",
            name: "log_sale",
            arguments: JSON.stringify({
              intent: "cash_sale",
              party: "Anand Sweets",
              paymentMode: "cash",
              items: [{ product: "Chakli", quantity: 5, unit: "pkt" }],
            }),
          },
        ],
      };
    }
    return { content: question, toolCalls: [] };
  };

  const res = await runAndroidAssistantAgent({
    message: "Anand Sweets ko 5 pkt chakli cash",
    today: TODAY,
    snapshot: makeSnapshot(),
    callModel,
  });

  assert.equal(calls.length, 2);
  const toolResult = parseToolMessage(calls[1], "call_sale");
  assert.equal(toolResult.status, "needs_confirmation");
  const card = toolResult.card as {
    title?: string;
    actions?: unknown[];
  };
  assert.equal(card.title, "Unknown product");
  assert.equal(card.actions?.length, 0);

  assert.equal(res.status, "answer");
  assert.equal(res.reply, question);
  assert.deepEqual(res.ops, []);
  assert.equal(res.card, undefined);
  assert.equal(res.pendingDraft, undefined);
});

/* ------------------------------------------------------------------------ */
/* 4 — Backdated pouch cutoff safety guard preserved                        */
/* ------------------------------------------------------------------------ */

test("4: backdated entry on/before verified pouch checkpoint never auto-saves and preserves confirm_backdate action", async () => {
  const snapshot = makeSnapshot({
    reconciliations: [
      {
        date: YESTERDAY,
        actualCashCount: 5000,
      },
    ],
  });
  const calls: AgentModelCallRequest[] = [];
  const callModel: AgentCallModel = async (req) => {
    calls.push(req);
    return {
      content: "",
      toolCalls: [
        {
          id: "call_sale",
          name: "log_sale",
          arguments: JSON.stringify({
            intent: "cash_sale",
            party: "Anand Sweets",
            paymentMode: "cash",
            items: [{ product: "Puranpoli", quantity: 10, unit: "pkt" }],
            dateOffsetDays: -1,
          }),
        },
      ],
    };
  };

  const res = await runAndroidAssistantAgent({
    message: "Yesterday Anand Sweets ko 10 pkt puranpoli cash",
    today: TODAY,
    snapshot,
    callModel,
  });

  // Fast-path: single write tool returning actionable needs_confirmation.
  assert.equal(calls.length, 1);
  assert.equal(res.status, "needs_confirmation");
  assert.deepEqual(res.ops, []);
  assert.ok(res.pendingDraft);
  assert.equal(res.pendingDraft?.intent, "cash_sale");
  assert.equal(res.pendingDraft?.dateOffsetDays, -1);
  assert.equal(res.pendingDraft?.party, "Anand Sweets");
  assert.ok(res.card);
  assert.equal(res.card?.status, "needs_confirmation");
  assert.ok(
    res.card?.actions.some((action) => action.kind === "confirm_backdate")
  );
  assert.equal(res.card?.totalAmount, 500);
});

/* ------------------------------------------------------------------------ */
/* 5 — Idempotent add_product                                               */
/* ------------------------------------------------------------------------ */

test("5: add_product for existing products emits no duplicate upsert_product op; new product chains and stays unique", async () => {
  const snapshot = makeSnapshot();
  const state = createAssistantToolState({
    today: TODAY,
    snapshot,
    demoMode: false,
  });

  const puranpoli = await executeAssistantTool(state, "add_product", {
    name: "Puranpoli",
  });
  assert.equal(puranpoli.ok, true);
  assert.equal(puranpoli.alreadyExists, true);
  assert.equal((puranpoli.product as ProductItem).id, "puranpoli");

  const modak = await executeAssistantTool(state, "add_product", {
    name: "modak",
  });
  assert.equal(modak.ok, true);
  assert.equal(modak.alreadyExists, true);
  assert.equal((modak.product as ProductItem).id, "ukdiche-modak");

  assert.equal(state.ops.length, 0);

  const firstAdd = await executeAssistantTool(state, "add_product", {
    name: "Ghavne",
    defaultUnit: "pc",
    defaultRate: 15,
  });
  assert.equal(firstAdd.ok, true);
  assert.equal(firstAdd.alreadyExists, false);
  const added = firstAdd.product as ProductItem;
  assert.equal(added.id, "ghavne");
  assert.equal(added.name, "Ghavne");
  assert.equal(added.defaultUnit, "pc");
  assert.deepEqual(added.allowedUnits, ["pc"]);
  assert.equal(added.defaultPieceRate, 15);
  assert.equal(state.ops.length, 1);
  assert.equal(state.ops[0].kind, "upsert_product");

  const duplicateAdd = await executeAssistantTool(state, "add_product", {
    name: "Ghavne",
  });
  assert.equal(duplicateAdd.alreadyExists, true);
  assert.equal(state.ops.length, 1);
  assert.equal(state.snapshot.products?.length, DEFAULT_PRODUCTS.length + 1);

  // Original caller snapshot untouched.
  assert.equal(snapshot.products?.length, DEFAULT_PRODUCTS.length);
});

/* ------------------------------------------------------------------------ */
/* 6a — Demo mode memory guard                                              */
/* ------------------------------------------------------------------------ */

test("6a: save_memory in demoMode never calls persistMemory and returns memory_saved; live mode persists once", async () => {
  let persistCalls = 0;
  const persistMemory = async (note: string) => {
    persistCalls += 1;
    return {
      id: "mem-server-1",
      note,
      createdAt: `${TODAY}T10:00:00.000Z`,
    };
  };

  const makeCallModel = (): AgentCallModel => async (req) => {
    if (req.step === 0) {
      return {
        content: "",
        toolCalls: [
          {
            id: "call_mem",
            name: "save_memory",
            arguments: JSON.stringify({
              note: "Always ask before adding products",
            }),
          },
        ],
      };
    }
    return { content: "Noted — I'll remember that.", toolCalls: [] };
  };

  const demoRes = await runAndroidAssistantAgent({
    message: "Remember: always ask before adding products",
    today: TODAY,
    snapshot: makeSnapshot(),
    demoMode: true,
    persistMemory,
    callModel: makeCallModel(),
  });
  assert.equal(persistCalls, 0);
  assert.equal(demoRes.status, "memory_saved");
  assert.equal(demoRes.memoryAdded?.note, "Always ask before adding products");
  assert.deepEqual(demoRes.ops, []);

  const liveRes = await runAndroidAssistantAgent({
    message: "Remember: always ask before adding products",
    today: TODAY,
    snapshot: makeSnapshot(),
    demoMode: false,
    persistMemory,
    callModel: makeCallModel(),
  });
  assert.equal(persistCalls, 1);
  assert.equal(liveRes.status, "memory_saved");
  assert.equal(liveRes.memoryAdded?.id, "mem-server-1");
  assert.equal(liveRes.memoryAdded?.note, "Always ask before adding products");
});

/* ------------------------------------------------------------------------ */
/* 6b — Step-cap safety                                                     */
/* ------------------------------------------------------------------------ */

test("6b: hitting MAX_STEPS gracefully falls back without throwing or infinite-looping", async () => {
  const calls: AgentModelCallRequest[] = [];
  const callModel: AgentCallModel = async (req) => {
    calls.push(req);
    return {
      content: "",
      toolCalls: [
        {
          id: `call_${req.step}`,
          name: "query_entries",
          arguments: JSON.stringify({ dateOffsetDays: 0 }),
        },
      ],
    };
  };

  const res = await runAndroidAssistantAgent({
    message: "Keep looking forever",
    today: TODAY,
    snapshot: makeSnapshot(),
    callModel,
  });

  assert.equal(calls.length, AGENT_MAX_STEPS);
  assert.equal(res.status, "answer");
  assert.deepEqual(res.ops, []);
  assert.equal(res.card, undefined);
  assert.ok(res.reply.length > 0);

  // First call exposes the full OpenAI-compatible tool set.
  const toolNames = calls[0].tools.map((tool) => tool.function.name);
  assert.deepEqual(toolNames, [
    "query_entries",
    "get_day_summary",
    "get_udhari_balance",
    "get_party_rates",
    "add_product",
    "log_sale",
    "log_udhari_payment",
    "log_expense",
    "patch_entry",
    "save_memory",
  ]);
  assert.equal(calls[0].temperature, 0.2);
  assert.equal(calls[0].maxTokens, 1500);
});

/* ------------------------------------------------------------------------ */
/* 7 — Fast-path single saved write in one LLM call                         */
/* ------------------------------------------------------------------------ */

test("7: single write tool that saves returns deterministic response in exactly 1 LLM call", async () => {
  const calls: AgentModelCallRequest[] = [];
  const callModel: AgentCallModel = async (req) => {
    calls.push(req);
    return {
      content: "",
      toolCalls: [
        {
          id: "call_sale",
          name: "log_sale",
          arguments: JSON.stringify({
            intent: "cash_sale",
            party: "Anand Sweets",
            paymentMode: "cash",
            items: [{ product: "Puranpoli", quantity: 10, unit: "pkt" }],
          }),
        },
      ],
    };
  };

  const res = await runAndroidAssistantAgent({
    message: "Anand Sweets ko 10 pkt puranpoli cash diya",
    today: TODAY,
    snapshot: makeSnapshot(),
    callModel,
  });

  assert.equal(calls.length, 1);
  assert.equal(res.status, "saved");
  assert.equal(res.ops.length, 1);
  assert.equal(res.ops[0].kind, "upsert_entry");
  if (res.ops[0].kind === "upsert_entry") {
    assert.equal(res.ops[0].entry.party, "Anand Sweets");
    assert.equal(res.ops[0].entry.amount, 500);
    assert.equal(res.ops[0].entry.mode, "cash");
  }
  assert.equal(res.card?.title, "Cash sale saved");
  assert.equal(res.card?.totalAmount, 500);
  assert.equal(res.entryRefs?.length, 1);
  assert.equal(res.entryRefs?.[0].amount, 500);
});
