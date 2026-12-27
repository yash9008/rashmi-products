import assert from "node:assert/strict";
import test from "node:test";
import {
  buildConfirmDraftForAction,
  buildUndoOpsForEntryRefs,
  confirmDraftNeedsTargetedHistory,
  rateOfferFromAction,
} from "@/lib/assistant/client-ops";
import { normalizeParsedIntent } from "@/lib/assistant/deepseek";
import type { AssistantEntryRef, ParsedIntent } from "@/lib/assistant/types";

test("undo builds delete ops for every entry kind", () => {
  const refs: AssistantEntryRef[] = [
    { kind: "ledger_entry", id: "entry-1", date: "2026-12-26", party: "Anand Sweets", amount: 450, mode: "cash" },
    { kind: "udhari_order", id: "uord-1", date: "2026-12-26", party: "Suruchi Sweets", amount: 300 },
    { kind: "udhari_payment", id: "upay-1", date: "2026-12-26", party: "Anand Sweets", amount: 500, linkedEntryId: "entry-2" },
    // Duplicate refs are de-duplicated defensively.
    { kind: "ledger_entry", id: "entry-1", date: "2026-12-26", party: "Anand Sweets", amount: 450, mode: "cash" },
  ];
  const ops = buildUndoOpsForEntryRefs(refs);
  assert.equal(ops.length, 3);
  assert.equal(ops[0].kind, "delete_entry");
  assert.equal(ops[0].kind === "delete_entry" ? ops[0].id : "", "entry-1");
  assert.equal(ops[0].kind === "delete_entry" ? ops[0].date : "", "2026-12-26");
  assert.equal(ops[1].kind, "delete_udhari_order");
  assert.equal(ops[1].kind === "delete_udhari_order" ? ops[1].id : "", "uord-1");
  assert.equal(ops[2].kind, "delete_udhari_payment");
  if (ops[2].kind === "delete_udhari_payment") {
    assert.equal(ops[2].paymentId, "upay-1");
    assert.deepEqual(ops[2].ledgerEntryIds, ["entry-2"]);
  }
});

test("confirm actions map to deterministic confirmDraft payloads", () => {
  const pending: ParsedIntent = {
    intent: "cash_sale",
    paymentMode: null,
    party: "Anand Sweets",
    items: [{ product: "Puranpoli", quantity: 10, unit: "pkt", rateOverride: 50 }],
  };
  const cash = buildConfirmDraftForAction({ kind: "confirm_cash", label: "Cash" }, pending);
  assert.equal(cash?.paymentMode, "cash");
  assert.equal(cash?.intent, "cash_sale");
  assert.equal(cash?.party, "Anand Sweets");
  // Mode pick must NOT silently confirm a backdate – the pouch guard stays on.
  assert.equal(cash?.confirmedBackdate, undefined);
  assert.equal(cash?.confirmed, undefined);
  assert.equal(
    buildConfirmDraftForAction({ kind: "confirm_upi", label: "UPI" }, pending)?.paymentMode,
    "upi"
  );
  assert.equal(
    buildConfirmDraftForAction({ kind: "confirm_udhari", label: "Udhari" }, pending)?.paymentMode,
    "udhari"
  );

  const backdate = buildConfirmDraftForAction(
    { kind: "confirm_backdate", label: "Save anyway" },
    pending
  );
  assert.equal(backdate?.confirmedBackdate, true);
  assert.equal(backdate?.confirmed, true);

  // Sale confirmations need a pending draft.
  assert.equal(buildConfirmDraftForAction({ kind: "confirm_cash", label: "Cash" }, undefined), null);
  assert.equal(buildConfirmDraftForAction({ kind: "confirm_backdate", label: "Save" }, undefined), null);
});

test("move actions build patch_previous drafts and preserve confirmed patch drafts", () => {
  const moveToUdhari = buildConfirmDraftForAction(
    { kind: "move_to_udhari", label: "Move to Udhari" },
    undefined
  );
  assert.equal(moveToUdhari?.intent, "patch_previous");
  assert.equal(moveToUdhari?.patch?.field, "move_to_udhari");
  assert.equal(moveToUdhari?.confirmed, undefined);
  assert.equal(confirmDraftNeedsTargetedHistory(moveToUdhari!), true);

  const moveToCash = buildConfirmDraftForAction(
    { kind: "move_to_cash", label: "Move to Cash" },
    undefined
  );
  assert.equal(moveToCash?.patch?.field, "move_to_cash");
  assert.equal(moveToCash?.patch?.value, "cash");

  // A backdate-guarded move carries its patch draft forward on confirm_backdate.
  const backdatedMoveDraft: ParsedIntent = {
    intent: "patch_previous",
    paymentMode: null,
    patch: { field: "move_to_udhari" },
  };
  const confirmed = buildConfirmDraftForAction(
    { kind: "confirm_backdate", label: "Save anyway" },
    backdatedMoveDraft
  );
  assert.equal(confirmed?.intent, "patch_previous");
  assert.equal(confirmed?.patch?.field, "move_to_udhari");
  assert.equal(confirmed?.confirmedBackdate, true);

  // Moving again from a backdate-confirm card keeps the existing move draft.
  const replay = buildConfirmDraftForAction(
    { kind: "move_to_udhari", label: "Move to Udhari" },
    backdatedMoveDraft
  );
  assert.equal(replay?.patch?.field, "move_to_udhari");
  assert.equal(replay?.confirmedBackdate, undefined);

  // Undo / rate updates are handled locally, not through confirmDraft.
  assert.equal(buildConfirmDraftForAction({ kind: "undo", label: "Undo" }, pending()), null);
  assert.equal(
    buildConfirmDraftForAction({ kind: "update_default_rate", label: "Save rate" }, pending()),
    null
  );
});

function pending(): ParsedIntent {
  return { intent: "cash_sale", paymentMode: "cash", party: "Anand Sweets" };
}

test("built confirmDraft payloads survive the route normalizer", () => {
  const pendingDraft: ParsedIntent = {
    intent: "cash_sale",
    paymentMode: null,
    party: "Anand Sweets",
    items: [{ product: "Puranpoli", quantity: 10, unit: "pkt", rateOverride: 50 }],
  };

  const cashDraft = buildConfirmDraftForAction(
    { kind: "confirm_cash", label: "Cash" },
    pendingDraft
  );
  const normalizedCash = normalizeParsedIntent(cashDraft);
  assert.equal(normalizedCash?.intent, "cash_sale");
  assert.equal(normalizedCash?.paymentMode, "cash");
  assert.equal(normalizedCash?.party, "Anand Sweets");
  assert.equal(normalizedCash?.items?.[0]?.quantity, 10);

  const moveDraft = buildConfirmDraftForAction(
    { kind: "move_to_udhari", label: "Move to Udhari" },
    undefined
  );
  const normalizedMove = normalizeParsedIntent(moveDraft);
  assert.equal(normalizedMove?.intent, "patch_previous");
  assert.equal(normalizedMove?.patch?.field, "move_to_udhari");

  const backdateDraft = buildConfirmDraftForAction(
    { kind: "confirm_backdate", label: "Save anyway" },
    pendingDraft
  );
  const normalizedBackdate = normalizeParsedIntent(backdateDraft);
  assert.equal(normalizedBackdate?.intent, "cash_sale");
  assert.equal(normalizedBackdate?.paymentMode, null);
});

test("rateOfferFromAction validates payloads", () => {
  const offer = rateOfferFromAction({
    kind: "update_default_rate",
    label: "Save ₹50 as default rate",
    payload: {
      party: "Anand Sweets",
      productId: "puranpoli",
      productName: "Puranpoli",
      unit: "pkt",
      rate: 50,
    },
  });
  assert.deepEqual(offer, {
    party: "Anand Sweets",
    productId: "puranpoli",
    productName: "Puranpoli",
    unit: "pkt",
    rate: 50,
  });
  assert.equal(
    rateOfferFromAction({ kind: "update_default_rate", label: "x", payload: { rate: -1 } }),
    null
  );
  assert.equal(rateOfferFromAction({ kind: "update_default_rate", label: "x" }), null);
});

test("udhari settlement confirm drafts keep resolved amount/orderId and never bypass backdate guard", () => {
  const pendingDraft: ParsedIntent = {
    intent: "udhari_payment",
    paymentMode: null,
    party: "Anand Sweets",
    totalAmount: 4320,
    udhariPayments: [
      {
        party: "Anand Sweets",
        totalAmount: 4320,
        orderId: "ord-anand-modak",
        paymentMode: null,
      },
    ],
  };
  const cash = buildConfirmDraftForAction(
    { kind: "confirm_cash", label: "Save ₹4,320 Cash" },
    pendingDraft
  );
  assert.equal(cash?.paymentMode, "cash");
  assert.equal(cash?.confirmedBackdate, undefined);
  assert.equal(cash?.confirmed, undefined);
  assert.equal(cash?.udhariPayments?.[0]?.totalAmount, 4320);
  assert.equal(cash?.udhariPayments?.[0]?.orderId, "ord-anand-modak");

  const normalized = normalizeParsedIntent(cash);
  assert.equal(normalized?.intent, "udhari_payment");
  assert.equal(normalized?.paymentMode, "cash");
  assert.equal(normalized?.udhariPayments?.length, 1);
  assert.equal(normalized?.udhariPayments?.[0]?.totalAmount, 4320);
  assert.equal(normalized?.udhariPayments?.[0]?.orderId, "ord-anand-modak");

  const upi = buildConfirmDraftForAction(
    { kind: "confirm_upi", label: "Save ₹9,120 UPI" },
    {
      intent: "udhari_payment",
      paymentMode: null,
      udhariPayments: [
        { party: "Anand Sweets", totalAmount: 4320, paymentMode: null },
        { party: "Vivek Hotel", totalAmount: 4800, paymentMode: null },
      ],
    }
  );
  assert.equal(upi?.paymentMode, "upi");
  assert.equal(upi?.confirmedBackdate, undefined);
  assert.equal(upi?.udhariPayments?.length, 2);

  const backdate = buildConfirmDraftForAction(
    { kind: "confirm_backdate", label: "Save anyway" },
    cash as ParsedIntent
  );
  assert.equal(backdate?.confirmedBackdate, true);
  assert.equal(backdate?.confirmed, true);
  assert.equal(backdate?.paymentMode, "cash");
  assert.equal(normalizeParsedIntent(backdate)?.udhariPayments?.length, 1);
});

test("undo builds delete ops for every multi-party udhari payment ref", () => {
  const refs: AssistantEntryRef[] = [
    {
      kind: "udhari_payment",
      id: "upay-a",
      date: "2026-12-26",
      party: "Anand Sweets",
      amount: 4320,
      mode: "cash",
      linkedEntryId: "entry-a",
    },
    {
      kind: "udhari_payment",
      id: "upay-b",
      date: "2026-12-26",
      party: "Vivek Hotel",
      amount: 4800,
      mode: "cash",
      linkedEntryId: "entry-b",
    },
  ];
  const ops = buildUndoOpsForEntryRefs(refs);
  assert.equal(ops.length, 2);
  assert.ok(ops.every((op) => op.kind === "delete_udhari_payment"));
  assert.equal(
    ops[0].kind === "delete_udhari_payment" ? ops[0].paymentId : "",
    "upay-a"
  );
  assert.deepEqual(
    ops[0].kind === "delete_udhari_payment" ? ops[0].ledgerEntryIds : [],
    ["entry-a"]
  );
  assert.equal(
    ops[1].kind === "delete_udhari_payment" ? ops[1].paymentId : "",
    "upay-b"
  );
  assert.deepEqual(
    ops[1].kind === "delete_udhari_payment" ? ops[1].ledgerEntryIds : [],
    ["entry-b"]
  );
});
