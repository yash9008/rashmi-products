import assert from "node:assert/strict";
import test from "node:test";
import {
  allocatePaymentsOldestFirst,
  buildCustomerWhatsAppBill,
  canEditOrderToAmount,
  canonicalizeBranchCustomerName,
  computeUdhariCustomerSummaries,
  computeUdhariMonthCohorts,
  computeUdhariPaymentMonthAttributions,
  composeOrderNoteWithBranch,
  computeUdhariOrderAmount,
  createManualDateCutoff,
  extractOrderBranch,
  filterUdhariCustomersForView,
  formatCompactOrderItemLabel,
  formatOrderQtyLabel,
  formatUdhariPaymentCashbookCue,
  getCustomerLastDayOrders,
  getLatestTimelineCutoff,
  getLoggedBranchTotalsForDate,
  getRecurringUdhariQuickPicks,
  getRememberedUnitRate,
  groupDayUdhariOrders,
  groupUdhariTimeline,
  groupUdhariTimelineByMonth,
  isValidUdhariBillCutoffs,
  isValidUdhariBillingCycles,
  listCustomerBillingMonths,
  moveUdhariBillCutoff,
  moveUdhariBillingCycle,
  normalizeCustomerKey,
  normalizeDeliveryCharge,
  normalizeUdhariBillCutoffs,
  normalizeUdhariBillingCycles,
  pickDefaultCustomerBillingMonth,
  pickNextUnloggedBranch,
  planCustomerRename,
  resolveBillCutoffBoundary,
  resolveCustomerBranches,
  resolveUdhariBillingCycle,
} from "@/lib/udhari";
import { createEmptyStore, normalizeStore } from "@/lib/storage";
import {
  type UdhariBillCutoff,
  type UdhariBillingCycle,
  type UdhariCustomerSummary,
  type UdhariOrder,
  type UdhariPayment,
} from "@/types/ledger";

function makeOrder(
  id: string,
  date: string,
  amount: number,
  customer = "Khedekar",
  createdAt = `${date}T10:00:00.000Z`
): UdhariOrder {
  return {
    id,
    date,
    customer,
    productName: `Item ${id}`,
    quantity: 1,
    unit: "pkt",
    unitRate: amount,
    amount,
    createdAt,
  };
}

function makePayment(
  id: string,
  date: string,
  amount: number,
  customer = "Khedekar",
  createdAt = `${date}T10:00:00.000Z`
): UdhariPayment {
  return {
    id,
    date,
    customer,
    amount,
    mode: "cash",
    ledgerEntryId: `entry-${id}`,
    createdAt,
  };
}

function orderItem(summary: UdhariCustomerSummary, orderId: string) {
  const item = summary.timeline.find(
    (t) => t.kind === "order" && t.order.id === orderId
  );
  assert.ok(item && item.kind === "order", `order ${orderId} missing`);
  return item;
}

// T1 — a payment pool drains the oldest order first, then the next one.
test("T1: payments fill the oldest order before touching a newer one", () => {
  const orders = [
    makeOrder("A", "2026-12-01", 300),
    makeOrder("B", "2026-12-02", 200),
  ];
  const payments = [
    makePayment("p1", "2026-12-03", 100),
    makePayment("p2", "2026-12-04", 100),
  ];

  const [summary] = computeUdhariCustomerSummaries(orders, payments);
  const a = orderItem(summary, "A");
  const b = orderItem(summary, "B");
  assert.equal(a.paidToward, 200);
  assert.equal(a.remaining, 100);
  assert.equal(b.paidToward, 0);
  assert.equal(b.remaining, 200);

  // Customer-level money math is untouched by the split.
  assert.equal(summary.totalBilled, 500);
  assert.equal(summary.totalPaid, 200);
  assert.equal(summary.balance, 300);
  assert.equal(summary.status, "pending");
  assert.equal(a.runningBalance, 300);
  assert.equal(b.runningBalance, 500);

  // A third payment clears A without spilling onto B.
  const [afterThird] = computeUdhariCustomerSummaries(orders, [
    ...payments,
    makePayment("p3", "2026-12-05", 100),
  ]);
  const a3 = orderItem(afterThird, "A");
  const b3 = orderItem(afterThird, "B");
  assert.equal(a3.paidToward, 300);
  assert.equal(a3.remaining, 0);
  assert.equal(b3.paidToward, 0);
  assert.equal(b3.remaining, 200);
  assert.equal(afterThird.totalPaid, 300);
  assert.equal(afterThird.balance, 200);
});

// T2 — oldest-first is the chosen rule: a payment never skips to the newer bill.
test("T2: a later payment is applied to the older order, not the newer one", () => {
  const orders = [
    makeOrder("A", "2026-12-01", 500),
    makeOrder("B", "2026-12-02", 200),
  ];
  const payments = [makePayment("p1", "2026-12-03", 200)];

  const [summary] = computeUdhariCustomerSummaries(orders, payments);
  assert.equal(orderItem(summary, "A").paidToward, 200);
  assert.equal(orderItem(summary, "B").paidToward, 0);
  assert.equal(summary.totalBilled, 700);
  assert.equal(summary.totalPaid, 200);
  assert.equal(summary.balance, 500);
});

// T3 — an order may be shrunk only down to what has already been paid on it.
test("T3: edit guard rejects an amount below the allocated money", () => {
  assert.equal(canEditOrderToAmount(200, 150), false);
  assert.equal(canEditOrderToAmount(200, 200), true);
  assert.equal(canEditOrderToAmount(200, 350), true);
  assert.equal(canEditOrderToAmount(200, Number.NaN), false);

  // Same rule through the real allocation: A carries ₹200 of a ₹300 order.
  const [summary] = computeUdhariCustomerSummaries(
    [makeOrder("A", "2026-12-01", 300)],
    [makePayment("p1", "2026-12-02", 200)]
  );
  const a = orderItem(summary, "A");
  assert.equal(canEditOrderToAmount(a.paidToward, 250), true);
  assert.equal(canEditOrderToAmount(a.paidToward, 199), false);
});

// T4 — an advance taken before the order settles that order when it arrives.
test("T4: an advance payment allocates to the order that follows it", () => {
  const orders = [makeOrder("A", "2026-12-02", 300)];
  const payments = [makePayment("advance", "2026-12-01", 150)];

  const [summary] = computeUdhariCustomerSummaries(orders, payments);
  const a = orderItem(summary, "A");
  assert.equal(a.paidToward, 150);
  assert.equal(a.remaining, 150);
  assert.equal(summary.totalBilled, 300);
  assert.equal(summary.totalPaid, 150);
  assert.equal(summary.balance, 150);
  assert.equal(summary.status, "pending");
});

// The pure allocator keeps the pool draining in the same order the timeline is
// read in, including a pool larger than any single order.
test("allocator drains order-by-order and leaves the surplus as advance", () => {
  const allocations = allocatePaymentsOldestFirst([
    { kind: "payment", payment: makePayment("p1", "2026-12-01", 500) },
    { kind: "order", order: makeOrder("A", "2026-12-02", 200) },
    { kind: "order", order: makeOrder("B", "2026-12-03", 100) },
  ]);
  assert.deepEqual(allocations.get("A"), { paidToward: 200, remaining: 0 });
  assert.deepEqual(allocations.get("B"), { paidToward: 100, remaining: 0 });
});

/**
 * Mirrors what the page does with a rename plan: move the order, and move the
 * payments with it only when the plan says so. Nothing is mutated on reject.
 */
function applyRenamePlan(
  orders: UdhariOrder[],
  payments: UdhariPayment[],
  orderId: string,
  newCustomer: string
) {
  const plan = planCustomerRename(orders, payments, orderId, newCustomer);
  if (plan.kind === "reject" || plan.kind === "noop") {
    return { plan, orders, payments };
  }
  const movedIds = new Set(
    plan.kind === "moveOrderAndPayments"
      ? plan.paymentsToMove.map((p) => p.id)
      : []
  );
  const name = newCustomer.trim();
  return {
    plan,
    orders: orders.map((o) => (o.id === orderId ? { ...o, customer: name } : o)),
    payments: payments.map((p) =>
      movedIds.has(p.id) ? { ...p, customer: name } : p
    ),
  };
}

// T5 — renaming a customer whose whole Khata is one order carries the payments
// across, so the allocation survives the move.
test("T5: single-order customer rename moves the order and its payments", () => {
  const orders = [makeOrder("A", "2026-12-01", 300, "Shahane")];
  const payments = [makePayment("p1", "2026-12-02", 200, "Shahane")];

  const plan = planCustomerRename(orders, payments, "A", "Shahane Sweets");
  assert.equal(plan.kind, "moveOrderAndPayments");
  assert.equal(
    plan.kind === "moveOrderAndPayments" ? plan.paymentsToMove.length : 0,
    1
  );

  const after = applyRenamePlan(orders, payments, "A", "Shahane Sweets");
  assert.equal(after.orders[0].customer, "Shahane Sweets");
  assert.equal(after.payments[0].customer, "Shahane Sweets");
  // Identity, money and mode are untouched by the move.
  assert.equal(after.payments[0].id, "p1");
  assert.equal(after.payments[0].amount, 200);
  assert.equal(after.payments[0].mode, "cash");

  const summaries = computeUdhariCustomerSummaries(after.orders, after.payments);
  assert.equal(summaries.length, 1, "the old name leaves no empty Khata");
  assert.equal(summaries[0].customer, "Shahane Sweets");
  const a = orderItem(summaries[0], "A");
  assert.equal(a.paidToward, 200);
  assert.equal(a.remaining, 100);
  assert.equal(summaries[0].totalBilled, 300);
  assert.equal(summaries[0].totalPaid, 200);
  assert.equal(summaries[0].balance, 100);
  assert.equal(summaries[0].status, "pending");
});

// T6 — a customer with other orders keeps the payments where they are; moving
// one order would split the money, so the edit is refused.
test("T6: renaming one of several orders for a paying customer is rejected", () => {
  const orders = [
    makeOrder("A", "2026-12-01", 300, "Shahane"),
    makeOrder("B", "2026-12-02", 200, "Shahane"),
  ];
  const payments = [makePayment("p1", "2026-12-03", 200, "Shahane")];

  const plan = planCustomerRename(orders, payments, "A", "Shahane Sweets");
  assert.equal(plan.kind, "reject");

  // The reject path mutates nothing: both orders stay put and the ₹200 stays
  // allocated to the older order.
  const after = applyRenamePlan(orders, payments, "A", "Shahane Sweets");
  assert.equal(after.orders, orders);
  assert.equal(after.payments, payments);
  const [summary] = computeUdhariCustomerSummaries(after.orders, after.payments);
  assert.equal(summary.customer, "Shahane");
  assert.equal(summary.totalPaid, 200);
  assert.equal(summary.balance, 300);
  assert.equal(orderItem(summary, "A").paidToward, 200);
});

// T7 — without payments there is nothing to strand: just the order moves.
test("T7: rename without payments moves only the order", () => {
  const orders = [
    makeOrder("A", "2026-12-01", 300, "Shahane"),
    makeOrder("B", "2026-12-02", 200, "Shahane"),
  ];

  const plan = planCustomerRename(orders, [], "A", "Shahane Sweets");
  assert.equal(plan.kind, "moveOrder");

  const after = applyRenamePlan(orders, [], "A", "Shahane Sweets");
  const summaries = computeUdhariCustomerSummaries(after.orders, after.payments);
  const old = summaries.find((s) => s.customer === "Shahane");
  const renamed = summaries.find((s) => s.customer === "Shahane Sweets");
  assert.ok(old && renamed);
  assert.equal(old.totalBilled, 200);
  assert.equal(renamed.totalBilled, 300);
  assert.equal(orderItem(renamed, "A").remaining, 300);
});

// A case-only rename is not a move, and blank/unknown targets are no-ops too.
test("rename plan treats case-only and unknown targets as no-ops", () => {
  const orders = [makeOrder("A", "2026-12-01", 300, "Shahane")];
  assert.equal(
    planCustomerRename(orders, [], "A", "  shahane ").kind,
    "noop"
  );
  assert.equal(planCustomerRename(orders, [], "A", "   ").kind, "noop");
  assert.equal(planCustomerRename(orders, [], "missing", "Other").kind, "noop");
});

function sumMoney(values: number[]): number {
  return Math.round(values.reduce((total, v) => total + v, 0) * 100) / 100;
}

// T8 — paise are conserved: a part-paid order is split at the paisa, and the
// allocation never drifts by a float cent.
test("T8: paisa allocation splits ₹50 across ₹33.33 orders exactly", () => {
  const orders = [
    makeOrder("A", "2026-12-01", 33.33),
    makeOrder("B", "2026-12-02", 33.33),
    makeOrder("C", "2026-12-03", 33.33),
  ];
  const payments = [makePayment("p1", "2026-12-04", 50)];

  const [summary] = computeUdhariCustomerSummaries(orders, payments);
  const a = orderItem(summary, "A");
  const b = orderItem(summary, "B");
  const c = orderItem(summary, "C");

  assert.equal(a.paidToward, 33.33);
  assert.equal(a.remaining, 0);
  assert.equal(b.paidToward, 16.67);
  assert.equal(b.remaining, 16.66);
  assert.equal(c.paidToward, 0);
  assert.equal(c.remaining, 33.33);

  // Exactly ₹50.00 allocated — no lost or invented paisa.
  assert.equal(sumMoney([a.paidToward, b.paidToward, c.paidToward]), 50);
  assert.equal(sumMoney([a.remaining, b.remaining, c.remaining]), 49.99);
  assert.equal(summary.totalPaid, 50);
  assert.equal(summary.totalBilled, 99.99);
  assert.equal(summary.balance, 49.99);
});

// T9 — merging two Khatas by rename keeps every allocated rupee.
test("T9: renaming into an existing customer merges without losing allocation", () => {
  const orders = [
    makeOrder("A1", "2026-12-01", 300, "A"),
    makeOrder("B1", "2026-12-02", 100, "B"),
  ];
  const payments = [
    makePayment("pA", "2026-12-03", 200, "A"),
    makePayment("pB", "2026-12-04", 100, "B"),
  ];

  const plan = planCustomerRename(orders, payments, "A1", "B");
  assert.equal(plan.kind, "moveOrderAndPayments");

  const after = applyRenamePlan(orders, payments, "A1", "B");
  const summaries = computeUdhariCustomerSummaries(after.orders, after.payments);
  assert.equal(summaries.length, 1);
  const merged = summaries[0];
  assert.equal(merged.customer, "B");
  assert.equal(merged.totalBilled, 400);
  assert.equal(merged.totalPaid, 300);
  assert.equal(merged.balance, 100);

  const allocations = merged.timeline
    .filter((item) => item.kind === "order")
    .map((item) => (item.kind === "order" ? item.paidToward : 0));
  assert.equal(sumMoney(allocations), 300);
});

// T10 — allocation follows the timeline, so editing a date can re-point money.
test("T10: editing an order's date reallocates the same payment", () => {
  const orders = [
    makeOrder("X", "2026-12-01", 200),
    makeOrder("Y", "2026-12-03", 200),
  ];
  const payments = [makePayment("p1", "2026-12-04", 200)];

  const [before] = computeUdhariCustomerSummaries(orders, payments);
  assert.equal(orderItem(before, "X").paidToward, 200);
  assert.equal(orderItem(before, "Y").paidToward, 0);

  // Move X after Y — the payment now belongs to Y.
  const editedOrders = orders.map((o) =>
    o.id === "X" ? { ...o, date: "2026-12-05" } : o
  );
  const [after] = computeUdhariCustomerSummaries(editedOrders, payments);
  assert.equal(orderItem(after, "X").paidToward, 0);
  assert.equal(orderItem(after, "X").remaining, 200);
  assert.equal(orderItem(after, "Y").paidToward, 200);
  assert.equal(orderItem(after, "Y").remaining, 0);

  // The money itself is untouched by the re-sort.
  assert.equal(after.totalBilled, 400);
  assert.equal(after.totalPaid, 200);
  assert.equal(after.balance, 200);
});

// --- Marathi WhatsApp bill wording -----------------------------------------

test("bill wording: natural Marathi format with greeting line and Marathi date/unit/mode", () => {
  const order: UdhariOrder = {
    id: "o1",
    date: "2026-12-07",
    customer: "Khedekar",
    productName: "पुरणपोळी",
    quantity: 1,
    unit: "pkt",
    piecesPerPacket: 2,
    unitRate: 250,
    amount: 500,
    createdAt: "2026-12-07T10:00:00.000Z",
  };
  const payment: UdhariPayment = {
    id: "p1",
    date: "2026-12-08",
    customer: "Khedekar",
    amount: 200,
    mode: "upi",
    ledgerEntryId: "entry-p1",
    createdAt: "2026-12-08T10:00:00.000Z",
  };
  const [summary] = computeUdhariCustomerSummaries([order], [payment]);

  const bill = buildCustomerWhatsAppBill(summary, "cycle");
  assert.equal(
    bill,
    [
      "नमस्कार Khedekar जी 🙏",
      "तुमचा उधारीचा हिशोब खाली दिला आहे, कृपया पाहून घ्या.",
      "",
      "*राश्मी प्रोडक्ट्स*",
      "",
      "• 7 डिसेंबर — पुरणपोळी, 1 पाकीट (2 नग) × ₹250 = ₹500",
      "• 8 डिसेंबर — ₹200 मिळाले (जीपे/यूपीआय)",
      "",
      "एकूण बिल: ₹500",
      "जमा: ₹200",
      "*बाकी रक्कम: ₹300*",
      "",
      "कृपया रक्कम भरून द्या आणि कळवा. धन्यवाद! 🙏",
      "— राश्मी प्रोडक्ट्स",
    ].join("\n")
  );
  assert.ok(bill.startsWith("नमस्कार Khedekar जी 🙏"));
});

test("bill wording: piece-only order and fully paid state stay Marathi and drop the payment ask", () => {
  const order: UdhariOrder = {
    id: "o2",
    date: "2026-12-10",
    customer: "Khedekar",
    productName: "उकडीचे मोदक",
    quantity: 3,
    unit: "pc",
    unitRate: 40,
    amount: 120,
    createdAt: "2026-12-10T10:00:00.000Z",
  };
  const payment: UdhariPayment = {
    id: "p2",
    date: "2026-12-11",
    customer: "Khedekar",
    amount: 120,
    mode: "cash",
    ledgerEntryId: "entry-p2",
    createdAt: "2026-12-11T10:00:00.000Z",
  };
  const [summary] = computeUdhariCustomerSummaries([order], [payment]);

  const bill = buildCustomerWhatsAppBill(summary, "cycle");
  assert.match(bill, /• 10 डिसेंबर — उकडीचे मोदक, 3 नग × ₹40 = ₹120/);
  assert.match(bill, /• 11 डिसेंबर — ₹120 मिळाले \(रोख\)/);
  assert.match(bill, /एकूण बिल: ₹120\nजमा: ₹120\n\*हिशोब पूर्ण झाला ✅ काही बाकी नाही\.\*/);
  assert.match(bill, /धन्यवाद! 🙏\n— राश्मी प्रोडक्ट्स$/);
  assert.doesNotMatch(bill, /कृपया रक्कम भरून द्या/);
});

test("bill wording: advance state shows credit and no payment ask", () => {
  const order = makeOrder("A", "2026-12-12", 200);
  const payment = makePayment("P", "2026-12-13", 300);
  const [summary] = computeUdhariCustomerSummaries([order], [payment]);

  const bill = buildCustomerWhatsAppBill(summary, "cycle");
  assert.match(bill, /एकूण बिल: ₹200\nजमा: ₹300\n\*तुमची ₹100 आगाऊ रक्कम जमा आहे\.\*/);
  assert.match(bill, /धन्यवाद! 🙏\n— राश्मी प्रोडक्ट्स$/);
  assert.doesNotMatch(bill, /कृपया रक्कम भरून द्या/);
});

// --- Per-customer "Bill sent till" WhatsApp cutoff -------------------------

function orderItemsForBill(cutoff: UdhariBillCutoff) {
  const orders = [
    makeOrder("M", "2026-12-07", 500, "Khedekar", "2026-12-07T09:00:00.000Z"),
    makeOrder("E", "2026-12-07", 300, "Khedekar", "2026-12-07T18:00:00.000Z"),
  ];
  const [summary] = computeUdhariCustomerSummaries(orders, []);
  return { summary, cutoff, bill: buildCustomerWhatsAppBill(summary, "since-cutoff", cutoff) };
}

test("bill cutoff 1: same-day later order stays new while morning order is carry-forward balance", () => {
  const cutoff: UdhariBillCutoff = {
    date: "2026-12-07",
    createdAt: "2026-12-07T09:00:00.000Z",
  };
  const { summary, bill } = orderItemsForBill(cutoff);

  assert.deepEqual(getLatestTimelineCutoff(summary), {
    date: "2026-12-07",
    createdAt: "2026-12-07T18:00:00.000Z",
  });

  const boundary = resolveBillCutoffBoundary(summary, cutoff);
  assert.equal(boundary.isActive, true);
  assert.equal(boundary.startIndex, 1);
  assert.equal(boundary.previousBalance, 500);
  assert.equal(boundary.cutoffDate, "2026-12-07");

  assert.match(bill, /7 डिसेंबरपर्यंतची बाकी: ₹500/);
  assert.match(bill, /7 डिसेंबरनंतरची नवीन बिले:/);
  assert.match(bill, /• 7 डिसेंबर — Item E, 1 पाकीट × ₹300 = ₹300/);
  assert.doesNotMatch(bill, /Item M/);
  assert.equal(bill.match(/7 डिसेंबरपर्यंतची बाकी/g)?.length, 1);
  assert.match(bill, /नवीन बिल: ₹300/);
  assert.match(bill, /\*एकूण बाकी: ₹800\*/);
});

test("bill cutoff 2: manual date cutoff covers all events on that day regardless of timestamp", () => {
  const orders = [
    makeOrder("D7", "2026-12-07", 450, "Khedekar", "2026-12-07T23:55:00.000Z"),
    makeOrder("D8", "2026-12-08", 200, "Khedekar", "2026-12-08T01:00:00.000Z"),
  ];
  const payments = [
    makePayment("P7", "2026-12-07", 100, "Khedekar", "2026-12-07T23:59:00.000Z"),
  ];
  const [summary] = computeUdhariCustomerSummaries(orders, payments);
  const cutoff = createManualDateCutoff("2026-12-07");

  const boundary = resolveBillCutoffBoundary(summary, cutoff);
  assert.equal(boundary.isActive, true);
  // Timeline: D7 order (450), P7 payment (350), D8 order (550).
  assert.equal(boundary.startIndex, 2);
  assert.equal(boundary.previousBalance, 350);

  const bill = buildCustomerWhatsAppBill(summary, "since-cutoff", cutoff);
  assert.match(bill, /7 डिसेंबरपर्यंतची बाकी: ₹350/);
  assert.doesNotMatch(bill, /Item D7/);
  assert.doesNotMatch(bill, /Paid ₹100/);
  assert.doesNotMatch(bill, /मिळाले/);
  assert.match(bill, /• 8 डिसेंबर — Item D8, 1 पाकीट × ₹200 = ₹200/);
  assert.match(bill, /नवीन बिल: ₹200/);
  assert.match(bill, /\*एकूण बाकी: ₹550\*/);
});

test("bill cutoff 3: cutoff is inactive after paying to zero and reordering", () => {
  const orders = [
    makeOrder("A", "2026-12-01", 500, "Khedekar", "2026-12-01T10:00:00.000Z"),
    makeOrder("B", "2026-12-03", 200, "Khedekar", "2026-12-03T10:00:00.000Z"),
  ];
  const payments = [
    makePayment("P", "2026-12-02", 500, "Khedekar", "2026-12-02T10:00:00.000Z"),
  ];
  const [summary] = computeUdhariCustomerSummaries(orders, payments);
  assert.equal(summary.currentCycleStartIndex, 2);

  const cutoff: UdhariBillCutoff = {
    date: "2026-12-01",
    createdAt: "2026-12-01T10:00:00.000Z",
  };
  const boundary = resolveBillCutoffBoundary(summary, cutoff);
  assert.equal(boundary.isActive, false);

  const bill = buildCustomerWhatsAppBill(summary, "since-cutoff", cutoff);
  assert.ok(!bill.includes("पर्यंतची बाकी"));
  assert.ok(!bill.includes("पर्यंतची आगाऊ जमा"));
  assert.doesNotMatch(bill, /Item A/);
  assert.match(bill, /• 3 डिसेंबर — Item B, 1 पाकीट × ₹200 = ₹200/);
  assert.match(bill, /\*बाकी रक्कम: ₹200\*/);
});

test("bill cutoff 4: partial payment and new order after cutoff reconcile at the paisa", () => {
  const orders = [
    makeOrder("Old", "2026-12-01", 1234.55, "Khedekar", "2026-12-01T10:00:00.000Z"),
    makeOrder("New", "2026-12-03", 300.15, "Khedekar", "2026-12-03T10:00:00.000Z"),
  ];
  const payments = [
    makePayment("P", "2026-12-02", 500.2, "Khedekar", "2026-12-02T10:00:00.000Z"),
  ];
  const [summary] = computeUdhariCustomerSummaries(orders, payments);
  const cutoff: UdhariBillCutoff = {
    date: "2026-12-01",
    createdAt: "2026-12-01T10:00:00.000Z",
  };

  const boundary = resolveBillCutoffBoundary(summary, cutoff);
  assert.equal(boundary.isActive, true);
  assert.equal(boundary.startIndex, 1);
  assert.equal(boundary.previousBalance, 1234.55);
  assert.equal(summary.balance, 1034.5);

  const bill = buildCustomerWhatsAppBill(summary, "since-cutoff", cutoff);
  assert.match(bill, /1 डिसेंबरपर्यंतची बाकी: ₹1,234\.55/);
  assert.match(bill, /नवीन बिल: ₹300\.15/);
  assert.match(bill, /जमा: ₹500\.2/);
  // formatINR trims trailing zeros (existing bill convention): ₹1,034.5.
  assert.match(bill, /\*एकूण बाकी: ₹1,034\.50?\*/);
});

test("bill cutoff 5: zero new entries after cutoff lists opening balance and exact due", () => {
  const orders = [makeOrder("A", "2026-12-07", 750)];
  const [summary] = computeUdhariCustomerSummaries(orders, []);
  const cutoff = getLatestTimelineCutoff(summary);
  assert.ok(cutoff);

  const bill = buildCustomerWhatsAppBill(summary, "since-cutoff", cutoff);
  assert.match(bill, /7 डिसेंबरपर्यंतची बाकी: ₹750/);
  assert.match(bill, /7 डिसेंबरनंतर नवीन बिल नाही\./);
  assert.match(bill, /\*एकूण बाकी: ₹750\*/);
  assert.doesNotMatch(bill, /^नवीन बिल: /m);
  assert.match(bill, /कृपया रक्कम भरून द्या आणि कळवा\. धन्यवाद! 🙏\n— राश्मी प्रोडक्ट्स$/);
});

test("bill cutoff 6: backdated order before cutoff updates carry-forward balance to match total due", () => {
  const orders = [
    makeOrder("A", "2026-12-01", 400, "Khedekar", "2026-12-01T10:00:00.000Z"),
    makeOrder("Back", "2026-11-30", 150, "Khedekar", "2026-12-10T12:00:00.000Z"),
    makeOrder("New", "2026-12-05", 200, "Khedekar", "2026-12-05T10:00:00.000Z"),
  ];
  const [summary] = computeUdhariCustomerSummaries(orders, []);
  const cutoff: UdhariBillCutoff = {
    date: "2026-12-01",
    createdAt: "2026-12-01T10:00:00.000Z",
  };

  const boundary = resolveBillCutoffBoundary(summary, cutoff);
  assert.equal(boundary.isActive, true);
  // Timeline: Back (30 Nov, ₹150), A (1 Dec, ₹550), New (5 Dec, ₹750).
  assert.equal(boundary.startIndex, 2);
  assert.equal(boundary.previousBalance, 550);
  assert.equal(summary.balance, 750);

  const bill = buildCustomerWhatsAppBill(summary, "since-cutoff", cutoff);
  assert.match(bill, /1 डिसेंबरपर्यंतची बाकी: ₹550/);
  assert.doesNotMatch(bill, /Item Back/);
  assert.match(bill, /• 5 डिसेंबर — Item New, 1 पाकीट × ₹200 = ₹200/);
  assert.match(bill, /नवीन बिल: ₹200/);
  assert.match(bill, /\*एकूण बाकी: ₹750\*/);
});

test("bill cutoff helpers validate payloads and move cutoffs on rename", () => {
  const cutoffs = {
    "  Khedekar ": {
      date: "2026-12-07",
      createdAt: "2026-12-07T09:00:00.000Z",
    },
  };
  assert.equal(isValidUdhariBillCutoffs(cutoffs), true);
  assert.equal(isValidUdhariBillCutoffs({}), true);
  assert.equal(isValidUdhariBillCutoffs(null), false);
  assert.equal(isValidUdhariBillCutoffs([]), false);
  assert.equal(
    isValidUdhariBillCutoffs({ " ": { date: "2026-12-07", createdAt: "x" } }),
    false
  );
  assert.equal(
    isValidUdhariBillCutoffs({ a: { date: "07-12-2026", createdAt: "x" } }),
    false
  );
  assert.equal(
    isValidUdhariBillCutoffs({ a: { date: "2026-12-07", createdAt: "" } }),
    false
  );

  assert.deepEqual(
    normalizeUdhariBillCutoffs({
      "  Khedekar ": {
        date: "2026-12-07",
        createdAt: "2026-12-07T09:00:00.000Z",
      },
      bad: { date: "nope", createdAt: "x" },
      empty: { date: "2026-12-07", createdAt: " " },
    }),
    {
      khedekar: {
        date: "2026-12-07",
        createdAt: "2026-12-07T09:00:00.000Z",
      },
    }
  );

  assert.deepEqual(
    moveUdhariBillCutoff(
      {
        khedekar: {
          date: "2026-12-07",
          createdAt: "2026-12-07T09:00:00.000Z",
        },
      },
      "Khedekar",
      "Khedekar Sweets"
    ),
    {
      "khedekar sweets": {
        date: "2026-12-07",
        createdAt: "2026-12-07T09:00:00.000Z",
      },
    }
  );
  assert.equal(moveUdhariBillCutoff({}, "Khedekar", "Khedekar Sweets"), undefined);
  assert.equal(
    moveUdhariBillCutoff(
      { khedekar: { date: "2026-12-07", createdAt: "x" } },
      "Khedekar",
      " khedekar "
    ),
    undefined
  );
});

// --- Hybrid order-linked + FIFO Udhari payments ---------------------------

function orderWithProduct(
  id: string,
  date: string,
  amount: number,
  productName: string,
  createdAt = `${date}T10:00:00.000Z`
): UdhariOrder {
  return {
    ...makeOrder(id, date, amount, "Customer", createdAt),
    productName,
  };
}

test("T11: targeted order payments leave older unpaid orders untouched; a later lump sum settles the rest FIFO", () => {
  const orders = [
    orderWithProduct("telpoli", "2026-12-07", 6000, "Telpoli", "2026-12-07T10:00:00.000Z"),
    orderWithProduct("delhivery", "2026-12-07", 200, "Delhivery", "2026-12-07T10:05:00.000Z"),
    orderWithProduct("shankarpali", "2026-12-10", 1500, "Shankarpali", "2026-12-10T10:00:00.000Z"),
    orderWithProduct("rvaLaddo", "2026-12-10", 1920, "Rva Laddo", "2026-12-10T10:05:00.000Z"),
  ];
  const targeted: UdhariPayment[] = [
    {
      ...makePayment("p-shankar", "2026-12-10", 1500, "Customer", "2026-12-10T11:00:00.000Z"),
      orderId: "shankarpali",
    },
    {
      ...makePayment("p-rva", "2026-12-10", 1920, "Customer", "2026-12-10T11:05:00.000Z"),
      orderId: "rvaLaddo",
    },
  ];

  const [afterTargeted] = computeUdhariCustomerSummaries(orders, targeted);
  const shankar = orderItem(afterTargeted, "shankarpali");
  const rva = orderItem(afterTargeted, "rvaLaddo");
  const telpoli = orderItem(afterTargeted, "telpoli");
  const delhivery = orderItem(afterTargeted, "delhivery");
  assert.equal(shankar.paidToward, 1500);
  assert.equal(shankar.remaining, 0);
  assert.equal(rva.paidToward, 1920);
  assert.equal(rva.remaining, 0);
  assert.equal(telpoli.paidToward, 0);
  assert.equal(telpoli.remaining, 6000);
  assert.equal(delhivery.paidToward, 0);
  assert.equal(delhivery.remaining, 200);
  assert.equal(afterTargeted.totalPaid, 3420);
  assert.equal(afterTargeted.balance, 6200);

  const [settled] = computeUdhariCustomerSummaries(orders, [
    ...targeted,
    makePayment("p-lump", "2026-12-11", 6200, "Customer", "2026-12-11T10:00:00.000Z"),
  ]);
  assert.equal(orderItem(settled, "telpoli").paidToward, 6000);
  assert.equal(orderItem(settled, "telpoli").remaining, 0);
  assert.equal(orderItem(settled, "delhivery").paidToward, 200);
  assert.equal(orderItem(settled, "delhivery").remaining, 0);
  assert.equal(orderItem(settled, "shankarpali").paidToward, 1500);
  assert.equal(orderItem(settled, "shankarpali").remaining, 0);
  assert.equal(orderItem(settled, "rvaLaddo").paidToward, 1920);
  assert.equal(orderItem(settled, "rvaLaddo").remaining, 0);
  assert.equal(settled.totalBilled, 9620);
  assert.equal(settled.totalPaid, 9620);
  assert.equal(settled.balance, 0);
  assert.equal(settled.status, "paid");
});

test("T12: a targeted overpayment settles its order and spills the excess oldest-first", () => {
  const orders = [
    orderWithProduct("telpoli", "2026-12-07", 6000, "Telpoli"),
    orderWithProduct("shankarpali", "2026-12-10", 1500, "Shankarpali"),
  ];
  const [summary] = computeUdhariCustomerSummaries(orders, [
    {
      ...makePayment("p1", "2026-12-11", 2000, "Customer"),
      orderId: "shankarpali",
    },
  ]);
  const shankar = orderItem(summary, "shankarpali");
  const telpoli = orderItem(summary, "telpoli");
  assert.equal(shankar.paidToward, 1500);
  assert.equal(shankar.remaining, 0);
  assert.equal(telpoli.paidToward, 500);
  assert.equal(telpoli.remaining, 5500);
  assert.equal(summary.totalBilled, 7500);
  assert.equal(summary.totalPaid, 2000);
  assert.equal(summary.balance, 5500);
});

test("T13: two targeted payments to one order settle it exactly and spill only the excess", () => {
  const orders = [
    orderWithProduct("telpoli", "2026-12-07", 6000, "Telpoli"),
    orderWithProduct("shankarpali", "2026-12-10", 1500, "Shankarpali"),
  ];
  const [summary] = computeUdhariCustomerSummaries(orders, [
    { ...makePayment("p1", "2026-12-11", 1000, "Customer"), orderId: "shankarpali" },
    { ...makePayment("p2", "2026-12-12", 1000, "Customer"), orderId: "shankarpali" },
  ]);
  assert.equal(orderItem(summary, "shankarpali").paidToward, 1500);
  assert.equal(orderItem(summary, "shankarpali").remaining, 0);
  assert.equal(orderItem(summary, "telpoli").paidToward, 500);
  assert.equal(orderItem(summary, "telpoli").remaining, 5500);
  assert.equal(summary.totalPaid, 2000);
  assert.equal(summary.balance, 5500);
});

test("T14: a dangling orderId (deleted order) falls back cleanly into the FIFO pool", () => {
  const orders = [
    orderWithProduct("A", "2026-12-07", 300, "Item A"),
    orderWithProduct("B", "2026-12-08", 200, "Item B"),
  ];
  const [summary] = computeUdhariCustomerSummaries(orders, [
    {
      ...makePayment("p1", "2026-12-09", 250, "Customer"),
      orderId: "non-existent",
    },
  ]);
  assert.equal(orderItem(summary, "A").paidToward, 250);
  assert.equal(orderItem(summary, "A").remaining, 50);
  assert.equal(orderItem(summary, "B").paidToward, 0);
  assert.equal(orderItem(summary, "B").remaining, 200);
  assert.equal(summary.totalPaid, 250);
  assert.equal(summary.balance, 250);
});

test("T15: fractional paisa targeted payments round cleanly without drift or double allocation", () => {
  const orders = [
    orderWithProduct("A", "2026-12-01", 33.33, "Item A"),
    orderWithProduct("B", "2026-12-02", 33.33, "Item B"),
    orderWithProduct("C", "2026-12-03", 33.33, "Item C"),
  ];
  const payments: UdhariPayment[] = [
    { ...makePayment("p1", "2026-12-04", 33.33, "Customer"), orderId: "A" },
    { ...makePayment("p2", "2026-12-05", 33.33, "Customer"), orderId: "B" },
    { ...makePayment("p3", "2026-12-06", 33.34, "Customer"), orderId: "C" },
  ];
  const [summary] = computeUdhariCustomerSummaries(orders, payments);
  for (const id of ["A", "B", "C"]) {
    assert.equal(orderItem(summary, id).paidToward, 33.33);
    assert.equal(orderItem(summary, id).remaining, 0);
  }
  assert.equal(
    sumMoney(["A", "B", "C"].map((id) => orderItem(summary, id).paidToward)),
    99.99
  );
  assert.equal(summary.totalBilled, 99.99);
  assert.equal(summary.totalPaid, 100);
  assert.equal(summary.balance, -0.01);
  assert.equal(summary.status, "advance");
});

// --- kg unit support + optional deliveryCharge -----------------------------

test("T16: fractional kg Shakarpali + delivery charge rounds to ₹525, settles hybrid with spill, and bills in Marathi", () => {
  const orderAmount = computeUdhariOrderAmount(1.5, 333.33, 25);
  assert.equal(orderAmount, 525);

  const kgOrder: UdhariOrder = {
    id: "shakarpali-kg",
    date: "2026-12-10",
    customer: "Khedekar",
    productId: "shakarpali",
    productName: "शंकरपाळी",
    quantity: 1.5,
    unit: "kg",
    unitRate: 333.33,
    deliveryCharge: 25,
    amount: orderAmount,
    createdAt: "2026-12-10T10:00:00.000Z",
  };
  const secondOrder: UdhariOrder = {
    ...makeOrder(
      "telpoli",
      "2026-12-11",
      300,
      "Khedekar",
      "2026-12-11T10:00:00.000Z"
    ),
    productName: "तेलपोळी",
  };
  const payment: UdhariPayment = {
    ...makePayment(
      "p-kg",
      "2026-12-12",
      600,
      "Khedekar",
      "2026-12-12T10:00:00.000Z"
    ),
    orderId: "shakarpali-kg",
  };

  const [summary] = computeUdhariCustomerSummaries(
    [kgOrder, secondOrder],
    [payment]
  );
  const kgItem = orderItem(summary, "shakarpali-kg");
  const secondItem = orderItem(summary, "telpoli");
  assert.equal(kgItem.order.unit, "kg");
  assert.equal(kgItem.order.deliveryCharge, 25);
  assert.equal(kgItem.paidToward, 525);
  assert.equal(kgItem.remaining, 0);
  assert.equal(secondItem.paidToward, 75);
  assert.equal(secondItem.remaining, 225);
  assert.equal(summary.totalBilled, 825);
  assert.equal(summary.totalPaid, 600);
  assert.equal(summary.balance, 225);

  assert.equal(formatOrderQtyLabel(kgOrder), "1.5 kg");
  const bill = buildCustomerWhatsAppBill(summary, "cycle");
  assert.ok(
    bill.includes(
      "• 10 डिसेंबर — शंकरपाळी, 1.5 किलो × ₹333.33 + डिलिव्हरी ₹25 = ₹525"
    ),
    `unexpected bill line in:\n${bill}`
  );
  // Second order has no delivery charge, so its line stays clean.
  assert.ok(
    bill.includes("• 11 डिसेंबर — तेलपोळी, 1 पाकीट × ₹300 = ₹300")
  );
  assert.equal(bill.match(/डिलिव्हरी/g)?.length, 1);
});

test("T17: pkt→kg normalization strips piecesPerPacket and zero/negative/NaN deliveryCharge sanitizes away", () => {
  const base = createEmptyStore();
  const rawOrder = (overrides: Partial<UdhariOrder>): UdhariOrder => ({
    id: "o-default",
    date: "2026-12-10",
    customer: "Khedekar",
    productName: "Shakarpali",
    quantity: 2,
    unit: "kg",
    unitRate: 400,
    amount: 800,
    createdAt: "2026-12-10T10:00:00.000Z",
    ...overrides,
  });

  const normalized = normalizeStore({
    ...base,
    udhariOrders: [
      rawOrder({ id: "kg", piecesPerPacket: 2 }),
      rawOrder({ id: "zero", deliveryCharge: 0 }),
      rawOrder({ id: "negative", deliveryCharge: -15 }),
      rawOrder({ id: "nan", deliveryCharge: Number.NaN }),
      rawOrder({ id: "keep", unit: "pkt", piecesPerPacket: 2, deliveryCharge: 40 }),
      rawOrder({ id: "fractional", quantity: 1.5 }),
    ],
  });
  assert.ok(normalized);
  const byId = new Map(normalized.udhariOrders.map((o) => [o.id, o]));

  const kg = byId.get("kg");
  assert.equal(kg?.unit, "kg");
  assert.equal("piecesPerPacket" in (kg ?? {}), false);
  assert.equal(formatOrderQtyLabel(kg!), "2 kg");

  for (const id of ["zero", "negative", "nan"]) {
    const o = byId.get(id);
    assert.ok(o, `order ${id} missing`);
    assert.equal("deliveryCharge" in o, false, `${id} kept deliveryCharge`);
  }

  const kept = byId.get("keep");
  assert.equal(kept?.unit, "pkt");
  assert.equal(kept?.piecesPerPacket, 2);
  assert.equal(kept?.deliveryCharge, 40);

  const fractional = byId.get("fractional");
  assert.equal(formatOrderQtyLabel(fractional!), "1.5 kg");

  assert.equal(normalizeDeliveryCharge(0), undefined);
  assert.equal(normalizeDeliveryCharge(-5), undefined);
  assert.equal(normalizeDeliveryCharge(Number.NaN), undefined);
  assert.equal(normalizeDeliveryCharge(25), 25);

  // Zero / negative charges must never render a Marathi delivery clause.
  for (const deliveryCharge of [0, -10, Number.NaN]) {
    const order = rawOrder({
      id: `no-delivery-${String(deliveryCharge)}`,
      quantity: 2,
      unitRate: 400,
      amount: 800,
      deliveryCharge,
    });
    const [summary] = computeUdhariCustomerSummaries([order], []);
    const bill = buildCustomerWhatsAppBill(summary, "cycle");
    assert.ok(!bill.includes("डिलिव्हरी"), `bill unexpectedly printed delivery:\n${bill}`);
    assert.ok(!bill.includes("+ डिलिव्हरी ₹0"));
  }
});

// --- Date-grouped Udhari timeline ------------------------------------------

test("day grouping 1: same-date orders separated by a same-date payment never merge", () => {
  const orders = [
    makeOrder("A", "2026-12-26", 500, "Khedekar", "2026-12-26T09:00:00.000Z"),
    makeOrder("B", "2026-12-26", 200, "Khedekar", "2026-12-26T11:00:00.000Z"),
  ];
  const payments = [
    makePayment("P", "2026-12-26", 500, "Khedekar", "2026-12-26T10:00:00.000Z"),
  ];
  const [summary] = computeUdhariCustomerSummaries(orders, payments);
  const grouped = groupUdhariTimeline(summary.timeline);

  assert.equal(grouped.length, 3);
  const first = grouped[0];
  const middle = grouped[1];
  const last = grouped[2];
  assert.ok(first.kind === "order-group");
  assert.ok(middle.kind === "payment");
  assert.ok(last.kind === "order-group");
  assert.deepEqual(first.items.map((item) => item.order.id), ["A"]);
  assert.equal(first.totalAmount, 500);
  assert.equal(first.runningBalance, 500);
  assert.equal(middle.item.payment.id, "P");
  assert.equal(middle.item.runningBalance, 0);
  assert.deepEqual(last.items.map((item) => item.order.id), ["B"]);
  assert.equal(last.totalAmount, 200);
  assert.equal(last.runningBalance, 200);
});

test("day grouping 2: partially paid multi-item day sums billed, paid, remaining and tracks running balance", () => {
  const orders = [
    {
      ...makeOrder("O1", "2026-12-26", 765, "Khedekar", "2026-12-26T09:00:00.000Z"),
      productName: "Telpoli",
    },
    {
      ...makeOrder("O2", "2026-12-26", 200, "Khedekar", "2026-12-26T09:05:00.000Z"),
      productName: "Ladoo",
    },
  ];
  const payments = [
    makePayment("P1", "2026-12-27", 500, "Khedekar", "2026-12-27T09:00:00.000Z"),
  ];
  const [summary] = computeUdhariCustomerSummaries(orders, payments);
  const grouped = groupUdhariTimeline(summary.timeline);

  assert.equal(grouped.length, 2);
  const day = grouped[0];
  assert.ok(day.kind === "order-group");
  assert.equal(day.date, "2026-12-26");
  assert.equal(day.items.length, 2);
  assert.equal(day.totalAmount, 965);
  assert.equal(day.totalPaidToward, 500);
  assert.equal(day.totalRemaining, 465);
  assert.equal(day.runningBalance, day.items[1].runningBalance);
  assert.equal(day.runningBalance, 965);
  assert.equal(grouped[1].kind, "payment");
});

test("day grouping 3: WhatsApp bill groups multi-item dates, keeps single dates 1-line, and preserves delivery + cutoff slicing", () => {
  const orders: UdhariOrder[] = [
    {
      ...makeOrder("old1", "2026-12-20", 100, "Khedekar", "2026-12-20T09:00:00.000Z"),
      productName: "Old One",
    },
    {
      ...makeOrder("old2", "2026-12-20", 200, "Khedekar", "2026-12-20T10:00:00.000Z"),
      productName: "Old Two",
    },
    {
      ...makeOrder("m1", "2026-12-26", 300, "Khedekar", "2026-12-26T09:00:00.000Z"),
      productName: "पुरणपोळी",
      unit: "pkt",
      quantity: 1,
      unitRate: 300,
    },
    {
      ...makeOrder("m2", "2026-12-26", 525, "Khedekar", "2026-12-26T10:00:00.000Z"),
      productName: "शंकरपाळी",
      unit: "kg",
      quantity: 1.5,
      unitRate: 333.33,
      deliveryCharge: 25,
    },
    {
      ...makeOrder("s1", "2026-12-27", 120, "Khedekar", "2026-12-27T10:00:00.000Z"),
      productName: "उकडीचे मोदक",
      unit: "pc",
      quantity: 3,
      unitRate: 40,
    },
  ];
  const [summary] = computeUdhariCustomerSummaries(orders, []);
  const cutoff = createManualDateCutoff("2026-12-20");
  const bill = buildCustomerWhatsAppBill(summary, "since-cutoff", cutoff);

  assert.match(bill, /20 डिसेंबरपर्यंतची बाकी: ₹300/);
  assert.doesNotMatch(bill, /Old One|Old Two/);
  assert.ok(
    bill.includes(
      [
        "• 26 डिसेंबर — एकूण ₹825",
        "   - पुरणपोळी: 1 पाकीट × ₹300 = ₹300",
        "   - शंकरपाळी: 1.5 किलो × ₹333.33 + डिलिव्हरी ₹25 = ₹525",
        "• 27 डिसेंबर — उकडीचे मोदक, 3 नग × ₹40 = ₹120",
      ].join("\n")
    ),
    `unexpected bill:\n${bill}`
  );
  assert.doesNotMatch(bill, /27 डिसेंबर — एकूण/);
  assert.match(bill, /नवीन बिल: ₹945/);
  assert.match(bill, /\*एकूण बाकी: ₹1,245\*/);

  // A cutoff between two same-date orders must not pull the earlier order into
  // the post-cutoff group.
  const splitOrders = [
    {
      ...makeOrder("X", "2026-12-26", 300, "Khedekar", "2026-12-26T09:00:00.000Z"),
      productName: "Morning Item",
    },
    {
      ...makeOrder("Y", "2026-12-26", 400, "Khedekar", "2026-12-26T10:00:00.000Z"),
      productName: "Evening Item",
    },
  ];
  const [splitSummary] = computeUdhariCustomerSummaries(splitOrders, []);
  const splitCutoff: UdhariBillCutoff = {
    date: "2026-12-26",
    createdAt: "2026-12-26T09:00:00.000Z",
  };
  const splitBill = buildCustomerWhatsAppBill(
    splitSummary,
    "since-cutoff",
    splitCutoff
  );
  assert.match(splitBill, /26 डिसेंबरपर्यंतची बाकी: ₹300/);
  assert.match(
    splitBill,
    /• 26 डिसेंबर — Evening Item, 1 पाकीट × ₹400 = ₹400/
  );
  assert.doesNotMatch(splitBill, /Morning Item/);
  assert.doesNotMatch(splitBill, /एकूण ₹/);
  assert.match(splitBill, /नवीन बिल: ₹400/);
});

test("T17b: remembered kg rate is per-customer and falls back to defaultKgRate", () => {
  const products = [
    {
      id: "shakarpali",
      name: "Shakarpali",
      defaultUnit: "kg" as const,
      allowedUnits: ["kg" as const],
      defaultKgRate: 420,
    },
  ];
  const orders: UdhariOrder[] = [
    {
      id: "o1",
      date: "2026-12-10",
      customer: "Khedekar",
      productId: "shakarpali",
      productName: "Shakarpali",
      quantity: 1.5,
      unit: "kg",
      unitRate: 400,
      amount: 600,
      createdAt: "2026-12-10T10:00:00.000Z",
    },
  ];
  assert.equal(
    getRememberedUnitRate(orders, products, "Khedekar", "shakarpali", "kg"),
    400
  );
  assert.equal(
    getRememberedUnitRate(orders, products, "Other", "shakarpali", "kg"),
    400
  );
  assert.equal(
    getRememberedUnitRate([], products, "Other", "shakarpali", "kg"),
    420
  );
});

// --- Monthly-billing Udhari (month-scoped bill + month grouping) -----------

test("month bill 1: month-scoped bill isolates January and excludes February orders", () => {
  const orders = [
    makeOrder("dec", "2026-12-20", 5000),
    makeOrder("jan", "2027-01-10", 60000),
    makeOrder("feb1", "2027-02-02", 7000),
    makeOrder("feb2", "2027-02-05", 3000),
  ];
  const payments = [makePayment("janpay", "2027-01-20", 5000)];
  const [summary] = computeUdhariCustomerSummaries(orders, payments);
  // Overall Khata balance includes December carry-forward + February orders.
  assert.equal(summary.balance, 70000);

  assert.deepEqual(listCustomerBillingMonths(summary), [
    "2027-02",
    "2027-01",
    "2026-12",
  ]);
  // Most recent month with unpaid orders is February.
  assert.equal(pickDefaultCustomerBillingMonth(summary), "2027-02");

  const bill = buildCustomerWhatsAppBill(summary, "month", null, "2027-01");
  assert.match(bill, /\*जानेवारी 2027 चे बिल\*/);
  assert.match(bill, /मागील बाकी: ₹5,000/);
  assert.match(bill, /Item jan/);
  assert.match(bill, /या महिन्याचे बिल: ₹60,000/);
  assert.match(bill, /या महिन्यात जमा: ₹5,000/);
  assert.match(bill, /\*एकूण बाकी: ₹60,000\*/);
  // February items and the overall ₹70,000 balance must never leak in.
  assert.doesNotMatch(bill, /Item feb1|Item feb2/);
  assert.doesNotMatch(bill, /फेब्रुवारी/);
  assert.doesNotMatch(bill, /10,000|70,000/);

  const febBill = buildCustomerWhatsAppBill(summary, "month", null, "2027-02");
  assert.match(febBill, /\*फेब्रुवारी 2027 चे बिल\*/);
  assert.match(febBill, /मागील बाकी: ₹60,000/);
  assert.match(febBill, /या महिन्याचे बिल: ₹10,000/);
  assert.match(febBill, /\*एकूण बाकी: ₹70,000\*/);
  assert.doesNotMatch(febBill, /Item jan|Item dec/);
});

test("month bill 2: month scope defaults to latest month and shows advance carry-forward", () => {
  const orders = [
    makeOrder("novpay", "2026-11-10", 100),
    makeOrder("jan", "2027-01-10", 500),
  ];
  const payments = [makePayment("overpay", "2026-11-15", 400)];
  const [summary] = computeUdhariCustomerSummaries(orders, payments);
  assert.equal(summary.balance, 200);

  const bill = buildCustomerWhatsAppBill(summary, "month");
  assert.match(bill, /\*जानेवारी 2027 चे बिल\*/);
  // Nov running balance is −₹300 → carried into January as advance.
  assert.match(bill, /मागील आगाऊ जमा: −₹300/);
  assert.match(bill, /या महिन्याचे बिल: ₹500/);
  assert.match(bill, /\*एकूण बाकी: ₹200\*/);
});

test("month grouping 1: FIFO payment in Month 2 settles Month 1 orders without double-counting", () => {
  const orders = [
    makeOrder("jan", "2027-01-10", 500),
    makeOrder("feb1", "2027-02-05", 300),
    makeOrder("feb2", "2027-02-20", 200),
  ];
  const payments = [makePayment("febpay", "2027-02-10", 800)];
  const [summary] = computeUdhariCustomerSummaries(orders, payments);

  const buckets = groupUdhariTimelineByMonth(
    groupUdhariTimeline(summary.timeline)
  );
  assert.equal(buckets.length, 2);
  const [jan, feb] = buckets;
  assert.equal(jan.monthKey, "2027-01");
  assert.equal(jan.orderDaysCount, 1);
  assert.equal(jan.totalBilled, 500);
  assert.equal(jan.totalPaid, 0);
  assert.equal(jan.totalRemaining, 0);
  assert.equal(jan.isFullySettled, true);

  assert.equal(feb.monthKey, "2027-02");
  assert.equal(feb.orderDaysCount, 2);
  assert.equal(feb.totalBilled, 500);
  assert.equal(feb.totalPaid, 800);
  assert.equal(feb.totalRemaining, 200);
  assert.equal(feb.isFullySettled, false);

  // Month totals reconcile with the customer's overall invariants.
  assert.equal(jan.totalBilled + feb.totalBilled, summary.totalBilled);
  assert.equal(jan.totalPaid + feb.totalPaid, summary.totalPaid);
  assert.equal(jan.totalRemaining + feb.totalRemaining, summary.balance);
});

test("month grouping 2: payment-only month is not marked fully settled", () => {
  const orders = [makeOrder("dec", "2026-12-28", 300)];
  const payments = [makePayment("janpay", "2027-01-05", 300)];
  const [summary] = computeUdhariCustomerSummaries(orders, payments);
  const buckets = groupUdhariTimelineByMonth(
    groupUdhariTimeline(summary.timeline)
  );
  assert.deepEqual(
    buckets.map((b) => b.monthKey),
    ["2026-12", "2027-01"]
  );
  assert.equal(buckets[0].isFullySettled, true);
  assert.equal(buckets[0].totalRemaining, 0);
  assert.equal(buckets[1].totalBilled, 0);
  assert.equal(buckets[1].totalPaid, 300);
  assert.equal(buckets[1].totalRemaining, 0);
  assert.equal(buckets[1].isFullySettled, false);
});

// --- Branch labels inside UdhariOrder.note --------------------------------

test("branch helpers 1: extractOrderBranch + composeOrderNoteWithBranch parse and round-trip", () => {
  const branches = resolveCustomerBranches("Yojak Bhide");
  assert.deepEqual(branches, [
    "Maruti Mandir",
    "Gokhale Naka",
    "Congress Bhavan",
  ]);
  assert.deepEqual(resolveCustomerBranches("Yojak Bhidhe"), branches);
  assert.deepEqual(resolveCustomerBranches("Other Shop"), []);

  assert.deepEqual(extractOrderBranch("Maruti Mandir", branches), {
    branch: "Maruti Mandir",
    restNote: "",
  });
  assert.deepEqual(extractOrderBranch("Gokhale Naka · morning", branches), {
    branch: "Gokhale Naka",
    restNote: "morning",
  });
  assert.deepEqual(extractOrderBranch("  congress bhavan  ", branches), {
    branch: "Congress Bhavan",
    restNote: "",
  });
  assert.deepEqual(extractOrderBranch("congress bhavan: urgent", branches), {
    branch: "Congress Bhavan",
    restNote: "urgent",
  });
  assert.deepEqual(extractOrderBranch("Maruti Mandir - crate", branches), {
    branch: "Maruti Mandir",
    restNote: "crate",
  });
  assert.deepEqual(extractOrderBranch("urgent", branches), {
    branch: null,
    restNote: "urgent",
  });
  assert.deepEqual(extractOrderBranch(undefined, branches), {
    branch: null,
    restNote: "",
  });
  assert.deepEqual(extractOrderBranch("Maruti Mandir", []), {
    branch: null,
    restNote: "Maruti Mandir",
  });

  assert.equal(
    composeOrderNoteWithBranch("Maruti Mandir", "crate"),
    "Maruti Mandir · crate"
  );
  assert.equal(composeOrderNoteWithBranch("Maruti Mandir", ""), "Maruti Mandir");
  assert.equal(composeOrderNoteWithBranch(null, "urgent"), "urgent");
  assert.equal(composeOrderNoteWithBranch(null, "   "), undefined);
  assert.equal(composeOrderNoteWithBranch("  ", undefined), undefined);

  const composed = composeOrderNoteWithBranch("Gokhale Naka", "morning");
  assert.deepEqual(extractOrderBranch(composed, branches), {
    branch: "Gokhale Naka",
    restNote: "morning",
  });
});

test("branch helpers 2: getCustomerLastDayOrders returns latest day's 3 items across 2 branches in createdAt order", () => {
  const orders: UdhariOrder[] = [
    makeOrder("old", "2027-01-01", 100, "Yojak Bhide", "2027-01-01T09:00:00.000Z"),
    makeOrder(
      "other",
      "2027-01-03",
      999,
      "Someone Else",
      "2027-01-03T21:00:00.000Z"
    ),
    {
      ...makeOrder(
        "mm-late",
        "2027-01-02",
        300,
        "Yojak Bhide",
        "2027-01-02T12:00:00.000Z"
      ),
      productName: "Puranpoli",
      note: "Maruti Mandir",
    },
    {
      ...makeOrder(
        "gn",
        "2027-01-02",
        200,
        "Yojak Bhide",
        "2027-01-02T10:30:00.000Z"
      ),
      productName: "Telpoli",
      note: "Gokhale Naka",
    },
    {
      ...makeOrder(
        "mm-early",
        "2027-01-02",
        150,
        "Yojak Bhide",
        "2027-01-02T08:00:00.000Z"
      ),
      productName: "Theple",
      note: "Maruti Mandir · morning",
    },
  ];

  const lastDay = getCustomerLastDayOrders(orders, "  yojak bhide ");
  assert.deepEqual(
    lastDay.map((o) => o.id),
    ["mm-early", "gn", "mm-late"]
  );
  const branches = resolveCustomerBranches("Yojak Bhide");
  assert.deepEqual(
    lastDay.map((o) => extractOrderBranch(o.note, branches).branch),
    ["Maruti Mandir", "Gokhale Naka", "Maruti Mandir"]
  );
  assert.deepEqual(getCustomerLastDayOrders(orders, "Nobody"), []);
});

test("branch bill 3: Yojak Bhide month bill tags branches, prints per-branch subtotal, and excludes other months", () => {
  const orders: UdhariOrder[] = [
    {
      ...makeOrder(
        "jan-mm",
        "2027-01-05",
        1200,
        "Yojak Bhide",
        "2027-01-05T10:00:00.000Z"
      ),
      productName: "Puranpoli",
      note: "Maruti Mandir",
    },
    {
      ...makeOrder(
        "jan-gn",
        "2027-01-06",
        840,
        "Yojak Bhide",
        "2027-01-06T10:00:00.000Z"
      ),
      productName: "Telpoli",
      note: "Gokhale Naka · morning",
    },
    {
      ...makeOrder(
        "feb-cb",
        "2027-02-02",
        500,
        "Yojak Bhide",
        "2027-02-02T10:00:00.000Z"
      ),
      productName: "Shakarpali",
      note: "Congress Bhavan",
    },
  ];
  const [summary] = computeUdhariCustomerSummaries(orders, []);
  const bill = buildCustomerWhatsAppBill(summary, "month", null, "2027-01");

  assert.match(bill, /Puranpoli \(Maruti Mandir\)/);
  assert.match(bill, /Telpoli \(Gokhale Naka\)/);
  assert.ok(
    bill.includes(
      "शाखानिहाय: Maruti Mandir ₹1,200 · Gokhale Naka ₹840\nया महिन्याचे बिल: ₹2,040"
    ),
    `unexpected bill:\n${bill}`
  );
  assert.doesNotMatch(bill, /Congress Bhavan/);
  assert.doesNotMatch(bill, /Shakarpali/);
  assert.doesNotMatch(bill, /फेब्रुवारी/);
});

test("billing cycle helpers: normalize, resolve, validate and move on rename", () => {
  assert.deepEqual(
    normalizeUdhariBillingCycles({
      " Shree Sweets ": "monthly",
      "Bad Value": "weekly",
      "": "monthly",
      "Regular Shop": "regular",
    }),
    { "shree sweets": "monthly", "regular shop": "regular" }
  );
  assert.equal(isValidUdhariBillingCycles({ a: "monthly", b: "regular" }), true);
  assert.equal(isValidUdhariBillingCycles({ a: "weekly" }), false);
  assert.equal(isValidUdhariBillingCycles([]), false);

  const cycles = { "shree sweets": "monthly" as const };
  assert.equal(resolveUdhariBillingCycle("Shree Sweets", cycles), "monthly");
  assert.equal(resolveUdhariBillingCycle("Shree Sweets ", cycles), "monthly");
  assert.equal(resolveUdhariBillingCycle("Other Shop", cycles), "regular");
  assert.equal(resolveUdhariBillingCycle("Shree Sweets", null), "regular");

  assert.deepEqual(
    moveUdhariBillingCycle(cycles, "Shree Sweets", "Shree Sweets & Co"),
    { "shree sweets & co": "monthly" }
  );
  assert.equal(moveUdhariBillingCycle(cycles, "Unknown", "New"), undefined);
  assert.equal(moveUdhariBillingCycle(cycles, "shree sweets", "SHREE SWEETS"), undefined);
  assert.deepEqual(
    moveUdhariBillingCycle(
      { old: "monthly", target: "regular" },
      "old",
      "target"
    ),
    { target: "regular" }
  );
});

// --- Add-Income native Udhari helpers --------------------------------------

test("add-income branch totals: sums Maruti Mandir on 2027-01-01, ignores other dates/customers/zero branches", () => {
  const orders: UdhariOrder[] = [
    {
      ...makeOrder("mm-1", "2027-01-01", 300, "Yojak Bhide", "2027-01-01T08:00:00.000Z"),
      note: "Maruti Mandir",
    },
    {
      ...makeOrder("mm-2", "2027-01-01", 150.5, "Yojak Bhide", "2027-01-01T09:00:00.000Z"),
      note: "Maruti Mandir · morning",
    },
    {
      ...makeOrder("gn-1", "2027-01-01", 0.1, "Yojak Bhidhe", "2027-01-01T10:00:00.000Z"),
      note: "Gokhale Naka",
    },
    {
      ...makeOrder("gn-2", "2027-01-01", 0.2, "Yojak Bhidhe", "2027-01-01T10:05:00.000Z"),
      note: "Gokhale Naka · evening",
    },
    {
      ...makeOrder("cb-zero", "2027-01-01", 0, "Yojak Bhide", "2027-01-01T11:00:00.000Z"),
      note: "Congress Bhavan",
    },
    {
      ...makeOrder("mm-old", "2026-12-31", 999, "Yojak Bhide", "2026-12-31T10:00:00.000Z"),
      note: "Maruti Mandir",
    },
    {
      ...makeOrder("cb-old", "2026-12-31", 400, "Yojak Bhide", "2026-12-31T11:00:00.000Z"),
      note: "Congress Bhavan",
    },
    {
      ...makeOrder("other-customer", "2027-01-01", 500, "Anand Sweets", "2027-01-01T12:00:00.000Z"),
      note: "Maruti Mandir",
    },
    {
      ...makeOrder("no-branch", "2027-01-01", 250, "Yojak Bhide", "2027-01-01T13:00:00.000Z"),
      note: "no branch label",
    },
  ];

  assert.deepEqual(
    getLoggedBranchTotalsForDate(orders, "  yojak bhide ", "2027-01-01"),
    { "Maruti Mandir": 450.5, "Gokhale Naka": 0.3 }
  );
  assert.deepEqual(
    getLoggedBranchTotalsForDate(orders, "Yojak Bhide", "2026-12-31"),
    { "Maruti Mandir": 999, "Congress Bhavan": 400 }
  );
  assert.deepEqual(
    getLoggedBranchTotalsForDate(orders, "Anand Sweets", "2027-01-01"),
    {}
  );
  assert.deepEqual(
    getLoggedBranchTotalsForDate(orders, "Yojak Bhide", "2027-01-05"),
    {}
  );
});

test("pickNextUnloggedBranch: advances, skips logged branches, wraps, and falls back to branches[0] when all logged", () => {
  const branches = resolveCustomerBranches("Yojak Bhide");
  assert.equal(pickNextUnloggedBranch(branches, {}, "Maruti Mandir"), "Gokhale Naka");
  assert.equal(pickNextUnloggedBranch(branches, {}, "Gokhale Naka"), "Congress Bhavan");
  assert.equal(pickNextUnloggedBranch(branches, {}, "Congress Bhavan"), "Maruti Mandir");
  assert.equal(pickNextUnloggedBranch(branches, {}, null), "Maruti Mandir");
  assert.equal(pickNextUnloggedBranch(branches, {}, undefined), "Maruti Mandir");

  assert.equal(
    pickNextUnloggedBranch(branches, { "Maruti Mandir": 300 }, "Maruti Mandir"),
    "Gokhale Naka"
  );
  assert.equal(
    pickNextUnloggedBranch(
      branches,
      { "Maruti Mandir": 300, "Gokhale Naka": 200 },
      "Maruti Mandir"
    ),
    "Congress Bhavan"
  );
  assert.equal(
    pickNextUnloggedBranch(
      branches,
      { "Maruti Mandir": 300, "Gokhale Naka": 200 },
      undefined
    ),
    "Congress Bhavan"
  );
  // A zero total is treated as unlogged (not a finished branch): from Gokhale
  // Naka, Congress Bhavan is skipped and the zero-total Maruti Mandir wins.
  assert.equal(
    pickNextUnloggedBranch(
      branches,
      { "Maruti Mandir": 0, "Gokhale Naka": 200, "Congress Bhavan": 100 },
      "Gokhale Naka"
    ),
    "Maruti Mandir"
  );
  // Wrapping from Gokhale Naka with Congress already logged lands on Maruti Mandir.
  assert.equal(
    pickNextUnloggedBranch(
      branches,
      { "Maruti Mandir": 300, "Gokhale Naka": 200, "Congress Bhavan": 100 },
      "Gokhale Naka"
    ),
    "Maruti Mandir"
  );

  const allLogged = {
    "Maruti Mandir": 300,
    "Gokhale Naka": 200,
    "Congress Bhavan": 100,
  };
  assert.equal(pickNextUnloggedBranch(branches, allLogged, "Maruti Mandir"), "Maruti Mandir");
  assert.equal(pickNextUnloggedBranch(branches, allLogged, "Gokhale Naka"), "Maruti Mandir");
  assert.equal(pickNextUnloggedBranch(branches, allLogged, null), "Maruti Mandir");
  assert.equal(pickNextUnloggedBranch([], {}, "Maruti Mandir"), null);
});

test("canonicalizeBranchCustomerName: maps Yojak Bhide spelling variants and trims other names", () => {
  assert.equal(canonicalizeBranchCustomerName("yojak bhidhe"), "Yojak Bhide");
  assert.equal(canonicalizeBranchCustomerName("  yojak bhide  "), "Yojak Bhide");
  assert.equal(canonicalizeBranchCustomerName("YOJAK BHIDE"), "Yojak Bhide");
  assert.equal(canonicalizeBranchCustomerName("Anand Sweets"), "Anand Sweets");
  assert.equal(canonicalizeBranchCustomerName("  Suruchi Sweets  "), "Suruchi Sweets");
  assert.equal(canonicalizeBranchCustomerName("   "), "");
});

// --- Grouped Credit-given-today band helpers ------------------------------

test("groupDayUdhariOrders 1: spelling variants collapse into one branch-grouped customer with canonical buckets, aggregated items and a trailing General bucket", () => {
  const order = (
    id: string,
    customer: string,
    productName: string,
    quantity: number,
    unit: UdhariOrder["unit"],
    piecesPerPacket: number,
    amount: number,
    note?: string
  ): UdhariOrder => ({
    id,
    date: "2027-01-05",
    customer,
    productName,
    quantity,
    unit,
    piecesPerPacket,
    unitRate: quantity > 0 ? (amount - 0) / quantity : 0,
    amount,
    ...(note !== undefined ? { note } : {}),
    createdAt: `2027-01-05T10:0${id.length}:00.000Z`,
  });

  const orders: UdhariOrder[] = [
    order("a", "Yojak Bhide", "Puranpoli", 10, "pkt", 20, 300, "Maruti Mandir"),
    order("b", "yojak bhidhe", "Puranpoli", 15, "pkt", 20, 450, "Maruti Mandir"),
    order("c", "Yojak Bhide", "Puranpoli", 10, "pkt", 20, 300, "Gokhale Naka"),
    order("d", "yojak bhidhe", "Telpoli", 5, "pkt", 20, 100, "Congress Bhavan"),
    order("e", "Yojak Bhide", "Modak", 1, "pc", 0, 25),
  ];

  const groups = groupDayUdhariOrders(orders);
  assert.equal(groups.length, 1);

  const group = groups[0];
  assert.equal(group.customerKey, "yojak bhide");
  assert.equal(group.customer, "Yojak Bhide");
  assert.equal(group.totalAmount, 1175);
  assert.deepEqual(group.orders.map((o) => o.id), ["a", "b", "c", "d", "e"]);
  assert.equal(
    group.itemSummary,
    "35 pkt Puranpoli · 5 pkt Telpoli · 1 pc Modak"
  );
  assert.doesNotMatch(group.itemSummary, /\(20 pcs\)|\(300 pcs\)/);
  assert.equal(group.hasBranches, true);

  assert.deepEqual(
    group.branches.map((b) => b.label),
    ["Maruti Mandir", "Gokhale Naka", "Congress Bhavan", "General"]
  );
  assert.equal(group.branches[3].branch, null);
  assert.equal(group.branches[0].totalAmount, 750);
  assert.equal(group.branches[0].itemSummary, "25 pkt Puranpoli");
  assert.equal(group.branches[1].totalAmount, 300);
  assert.equal(group.branches[1].itemSummary, "10 pkt Puranpoli");
  assert.equal(group.branches[2].totalAmount, 100);
  assert.equal(group.branches[2].itemSummary, "5 pkt Telpoli");
  assert.equal(group.branches[3].totalAmount, 25);
  assert.equal(group.branches[3].itemSummary, "1 pc Modak");
  assert.deepEqual(
    group.branches.map((b) => b.orders.map((o) => o.id)),
    [["a", "b"], ["c"], ["d"], ["e"]]
  );

  // Floating-point drift: 0.1 + 0.2 must total exactly 0.3.
  const [fractional] = groupDayUdhariOrders([
    makeOrder("f1", "2027-01-05", 0.1, "Fractional Shop"),
    makeOrder("f2", "2027-01-05", 0.2, "Fractional Shop"),
  ]);
  assert.equal(fractional.totalAmount, 0.3);
  assert.equal(fractional.hasBranches, false);
  assert.deepEqual(fractional.branches, []);
});

test("groupDayUdhariOrders 2: single-location customer combines lines and includes delivery cleanly", () => {
  const orders: UdhariOrder[] = [
    {
      id: "h1",
      date: "2027-01-05",
      customer: "Hanuman Corner",
      productName: "Shakarpali",
      quantity: 1.5,
      unit: "kg",
      unitRate: 333.33,
      deliveryCharge: 25,
      amount: computeUdhariOrderAmount(1.5, 333.33, 25),
      createdAt: "2027-01-05T10:00:00.000Z",
    },
    {
      id: "h2",
      date: "2027-01-05",
      customer: "Hanuman Corner",
      productName: "Shakarpali",
      quantity: 0.5,
      unit: "kg",
      unitRate: 360,
      amount: 180,
      createdAt: "2027-01-05T10:05:00.000Z",
    },
    {
      id: "h3",
      date: "2027-01-05",
      customer: "Hanuman Corner",
      productName: "Puranpoli",
      quantity: 2,
      unit: "pkt",
      piecesPerPacket: 20,
      unitRate: 50,
      deliveryCharge: 15,
      amount: 115,
      createdAt: "2027-01-05T10:10:00.000Z",
    },
  ];

  const [group] = groupDayUdhariOrders(orders);
  assert.equal(group.customer, "Hanuman Corner");
  assert.equal(group.hasBranches, false);
  assert.deepEqual(group.branches, []);
  assert.equal(group.totalAmount, 820);
  assert.equal(
    group.itemSummary,
    "2 kg Shakarpali · 2 pkt Puranpoli · +₹40 delivery"
  );
  assert.doesNotMatch(group.itemSummary, /\(20 pcs\)/);

  // Amount-only / zero-qty orders still name their product gracefully.
  const [amountOnly] = groupDayUdhariOrders([
    {
      id: "z1",
      date: "2027-01-05",
      customer: "Hanuman Corner",
      productName: "Delivery Charge",
      quantity: 0,
      unit: "pkt",
      unitRate: 0,
      amount: 30,
      createdAt: "2027-01-05T10:00:00.000Z",
    },
  ]);
  assert.equal(amountOnly.itemSummary, "Delivery Charge");
  assert.equal(formatCompactOrderItemLabel(amountOnly.orders[0]), "Delivery Charge");

  assert.equal(
    formatCompactOrderItemLabel({
      productName: "Puranpoli",
      quantity: 10,
      unit: "pkt",
    }),
    "10 pkt Puranpoli"
  );
  assert.equal(
    formatCompactOrderItemLabel({
      productName: "Modak",
      quantity: 1,
      unit: "pc",
    }),
    "1 pc Modak"
  );
  assert.equal(
    formatCompactOrderItemLabel({
      productName: "Modak",
      quantity: 5,
      unit: "pc",
    }),
    "5 pcs Modak"
  );
  assert.equal(
    formatCompactOrderItemLabel({
      productName: "Shakarpali",
      quantity: 1,
      unit: "kg",
    }),
    "1 kg Shakarpali"
  );
});

test("getRecurringUdhariQuickPicks: case-insensitive Cash exclusion, Yojak variant dedupe, active-first ranking and limit", () => {
  const order = (id: string, customer: string, date: string): UdhariOrder => ({
    ...makeOrder(id, date, 100, customer),
  });
  const cycles: Record<string, UdhariBillingCycle> = {
    khedekar: "monthly",
    "regular shop": "regular",
  };

  const picks = getRecurringUdhariQuickPicks({
    udhariOrders: [
      order("a1", "anand sweets", "2027-01-06"),
      order("h1", "Hanuman Corner", "2027-01-05"),
      order("y1", "Yojak Bhide", "2027-01-03"),
      order("y2", "yojak bhidhe", "2027-01-04"),
      order("m1", "Mai", "2027-01-01"),
      order("m2", "Mai", "2027-01-02"),
      order("m3", "Mai", "2027-01-02"),
      order("blank", "   ", "2027-01-06"),
    ],
    udhariBillingCycles: cycles,
    excludeNames: ["Anand Sweets"],
    limit: 5,
  });

  assert.deepEqual(picks, [
    "Hanuman Corner",
    "Yojak Bhide",
    "Mai",
    "Khedekar",
  ]);
  assert.equal(
    picks.filter((name) => normalizeCustomerKey(name) === "yojak bhide").length,
    1
  );
  assert.ok(!picks.some((name) => normalizeCustomerKey(name) === "anand sweets"));

  // limit caps the list; 0 yields none.
  assert.deepEqual(
    getRecurringUdhariQuickPicks({
      udhariOrders: [order("h1", "Hanuman Corner", "2027-01-05")],
      excludeNames: ["anand sweets"],
      limit: 2,
    }),
    ["Hanuman Corner", "Yojak Bhide"]
  );
  assert.deepEqual(
    getRecurringUdhariQuickPicks({
      udhariOrders: [order("h1", "Hanuman Corner", "2027-01-05")],
      limit: 0,
    }),
    []
  );

  // Default cap is 5.
  const many = Array.from({ length: 7 }, (_, index) =>
    order(`o${index}`, `Shop ${index}`, `2027-01-0${index + 1}`)
  );
  const capped = getRecurringUdhariQuickPicks({ udhariOrders: many });
  assert.equal(capped.length, 5);
  assert.equal(capped[0], "Shop 6");
});

/* ------------------- Month cohorts & view filtering ---------------------- */

test("Cohort 1: multi-month hybrid allocation keeps billed − cleared === unpaid and hides cleared months unless selected", () => {
  const orders = [
    makeOrder("a-dec", "2026-12-05", 1000, "A"),
    makeOrder("a-jan", "2027-01-06", 2000, "A"),
    makeOrder("a-feb", "2027-02-07", 3000, "A"),
    makeOrder("b-dec", "2026-12-08", 500, "B"),
  ];
  const payments: UdhariPayment[] = [
    // FIFO lump sum: clears A's Dec order (₹1,000) and ₹200 of Jan.
    makePayment("pay-a-jan", "2027-01-10", 1200, "A"),
    makePayment("pay-b-dec", "2026-12-20", 500, "B"),
    // Order-linked payment on A's Feb order.
    {
      ...makePayment("pay-a-feb", "2027-02-15", 1500, "A"),
      orderId: "a-feb",
    },
  ];

  const summaries = computeUdhariCustomerSummaries(orders, payments);
  const cohorts = computeUdhariMonthCohorts(summaries, "2027-02");

  // Per-customer / per-month invariant.
  const round = (value: number) => Math.round(value * 100) / 100;
  for (const summary of summaries) {
    const customerCohort = cohorts.byCustomer[summary.key];
    assert.ok(customerCohort, `cohort for ${summary.customer}`);
    for (const entry of customerCohort.months) {
      assert.equal(
        round(entry.billed - entry.cleared),
        entry.unpaid,
        `${summary.customer} ${entry.yearMonth}`
      );
    }
  }

  const byMonth = Object.fromEntries(
    cohorts.months.map((month) => [month.yearMonth, month])
  );
  assert.deepEqual(Object.keys(byMonth), ["2026-12", "2027-01", "2027-02"]);

  const dec = byMonth["2026-12"];
  assert.equal(dec.billed, 1500);
  assert.equal(dec.cleared, 1500);
  assert.equal(dec.unpaid, 0);
  assert.equal(dec.clearedPercent, 100);
  assert.equal(dec.pendingCustomerCount, 0);
  assert.equal(dec.clearedCustomerCount, 2);
  assert.equal(dec.orderCount, 2);
  assert.equal(dec.isPrior, true);
  assert.equal(dec.isCurrent, false);
  assert.equal(dec.label, "Dec 2026");
  assert.equal(dec.shortMonth, "Dec");

  const jan = byMonth["2027-01"];
  assert.equal(jan.billed, 2000);
  assert.equal(jan.cleared, 200);
  assert.equal(jan.unpaid, 1800);
  assert.equal(jan.clearedPercent, 10);
  assert.equal(jan.pendingCustomerCount, 1);
  assert.equal(jan.clearedCustomerCount, 0);

  const feb = byMonth["2027-02"];
  assert.equal(feb.billed, 3000);
  assert.equal(feb.cleared, 1500);
  assert.equal(feb.unpaid, 1500);
  assert.equal(feb.clearedPercent, 50);
  assert.equal(feb.isCurrent, true);
  assert.equal(feb.orderCount, 1);

  for (const month of cohorts.months) {
    assert.equal(round(month.billed - month.cleared), month.unpaid);
  }

  // Live aging totals ignore the fully cleared Dec month.
  assert.deepEqual(cohorts.priorMonthLabels, ["2027-01"]);
  assert.equal(cohorts.priorMonthsUnpaid, 1800);
  assert.equal(cohorts.priorMonthsCustomerCount, 1);
  assert.equal(cohorts.currentMonthUnpaid, 1500);
  assert.equal(cohorts.currentMonthBilled, 3000);
  assert.equal(cohorts.currentMonthCustomerCount, 1);

  const cohortA = cohorts.byCustomer[normalizeCustomerKey("A")];
  assert.equal(cohortA.priorUnpaid, 1800);
  assert.equal(cohortA.currentMonthUnpaid, 1500);

  // Fully cleared Dec is auto-hidden unless explicitly selected via deep-link.
  assert.deepEqual(
    cohorts.visiblePillMonths.map((m) => m.yearMonth),
    ["2027-01", "2027-02"]
  );
  const deepLinked = computeUdhariMonthCohorts(summaries, "2027-02", "2026-12");
  assert.deepEqual(
    deepLinked.visiblePillMonths.map((m) => m.yearMonth),
    ["2026-12", "2027-01", "2027-02"]
  );
});

test("Cohort 2: filters, cross-tab search and counts stay consistent", () => {
  const settledOrder = {
    ...makeOrder("s1", "2027-01-07", 500, "Settled Shop"),
    productName: "Peshawari Kulfi",
  };
  const orders = [
    makeOrder("p1", "2027-01-05", 1000, "Pending One"),
    makeOrder("p2", "2027-01-06", 2000, "Pending Two"),
    settledOrder,
  ];
  const payments: UdhariPayment[] = [
    makePayment("settle-1", "2027-01-08", 500, "Settled Shop"),
    makePayment("adv-1", "2027-01-09", 500, "Advance Shop"),
  ];
  const summaries = computeUdhariCustomerSummaries(orders, payments);
  const cohorts = computeUdhariMonthCohorts(summaries, "2027-01");

  // All Unpaid scope: 2 pending, 1 settled ₹0, 1 advance −₹500.
  const pendingAll = filterUdhariCustomersForView(summaries, cohorts, {
    monthKey: null,
    tab: "pending",
    search: "",
  });
  assert.equal(pendingAll.pendingCount, 2);
  assert.equal(pendingAll.clearedCount, 2);
  assert.equal(pendingAll.isCrossTabSearch, false);
  assert.deepEqual(
    pendingAll.items.map((s) => s.customer),
    ["Pending Two", "Pending One"]
  );

  const clearedAll = filterUdhariCustomersForView(summaries, cohorts, {
    monthKey: null,
    tab: "cleared",
    search: "",
  });
  assert.equal(clearedAll.items.length, 2);
  assert.equal(clearedAll.pendingCount, 2);
  assert.equal(clearedAll.clearedCount, 2);
  assert.deepEqual(
    clearedAll.items.map((s) => s.customer).sort(),
    ["Advance Shop", "Settled Shop"]
  );

  // Typing a cleared customer while on Pending finds them across tabs.
  const crossName = filterUdhariCustomersForView(summaries, cohorts, {
    monthKey: null,
    tab: "pending",
    search: "settled",
  });
  assert.equal(crossName.isCrossTabSearch, true);
  assert.deepEqual(
    crossName.items.map((s) => s.customer),
    ["Settled Shop"]
  );
  assert.equal(crossName.pendingCount, 2);
  assert.equal(crossName.clearedCount, 2);

  // Product-name search works cross-tab within the active month scope too.
  const crossProduct = filterUdhariCustomersForView(summaries, cohorts, {
    monthKey: "2027-01",
    tab: "pending",
    search: "peshawari",
  });
  assert.equal(crossProduct.isCrossTabSearch, true);
  assert.deepEqual(
    crossProduct.items.map((s) => s.customer),
    ["Settled Shop"]
  );

  // Month scope only includes customers billed in that month (Advance Shop is
  // not billed in Jan), and sorts pending by month unpaid desc.
  const janPending = filterUdhariCustomersForView(summaries, cohorts, {
    monthKey: "2027-01",
    tab: "pending",
    search: "",
  });
  assert.equal(janPending.pendingCount, 2);
  assert.equal(janPending.clearedCount, 1);
  assert.deepEqual(
    janPending.items.map((s) => s.customer),
    ["Pending Two", "Pending One"]
  );

  const janCleared = filterUdhariCustomersForView(summaries, cohorts, {
    monthKey: "2027-01",
    tab: "cleared",
    search: "",
  });
  assert.equal(janCleared.pendingCount, 2);
  assert.equal(janCleared.clearedCount, 1);
  assert.deepEqual(
    janCleared.items.map((s) => s.customer),
    ["Settled Shop"]
  );
});

// --- Cashbook Udhari payment month indicator --------------------------------

function paiseTotal(sum: number, amount: number): number {
  return Math.round(sum * 100) + Math.round(amount * 100);
}

/**
 * Cross-check month attributions against the live allocator: per payment,
 * `sum(months) + advance` conserves the payment; per month, the attributed
 * total equals the sum of `paidToward` on orders dated in that month.
 */
function assertMonthAttributionConserves(
  orders: UdhariOrder[],
  payments: UdhariPayment[]
) {
  const attributions = computeUdhariPaymentMonthAttributions(orders, payments);
  const summaries = computeUdhariCustomerSummaries(orders, payments);

  const attributedByMonth = new Map<string, number>();
  for (const payment of payments) {
    const attribution = attributions.get(payment.id);
    assert.ok(attribution, `missing attribution for ${payment.id}`);
    const monthPaise = attribution.months.reduce(
      (sum, month) => sum + Math.round(month.amount * 100),
      0
    );
    assert.equal(
      paiseTotal(monthPaise / 100, attribution.advanceAmount),
      Math.round(payment.amount * 100),
      `payment ${payment.id} not conserved`
    );
    for (const month of attribution.months) {
      attributedByMonth.set(
        month.yearMonth,
        (attributedByMonth.get(month.yearMonth) ?? 0) +
          Math.round(month.amount * 100)
      );
    }
  }

  const paidByMonth = new Map<string, number>();
  for (const summary of summaries) {
    for (const item of summary.timeline) {
      if (item.kind !== "order") continue;
      const yearMonth = item.order.date.slice(0, 7);
      paidByMonth.set(
        yearMonth,
        (paidByMonth.get(yearMonth) ?? 0) + Math.round(item.paidToward * 100)
      );
    }
  }
  assert.deepEqual(
    Object.fromEntries(attributedByMonth),
    Object.fromEntries(paidByMonth)
  );
}

test("month cue 1: 3-month lump sum (Dec + Jan + Feb paid in March) lists all three months chronologically", () => {
  const orders = [
    makeOrder("dec", "2026-12-10", 2000),
    makeOrder("jan", "2027-01-10", 3000),
    makeOrder("feb", "2027-02-10", 4000),
  ];
  const payments = [makePayment("p-mar", "2027-03-05", 9000)];
  const attributions = computeUdhariPaymentMonthAttributions(orders, payments);
  const attribution = attributions.get("p-mar");
  assert.ok(attribution);
  assert.deepEqual(attribution.months, [
    { yearMonth: "2026-12", amount: 2000 },
    { yearMonth: "2027-01", amount: 3000 },
    { yearMonth: "2027-02", amount: 4000 },
  ]);
  assert.equal(attribution.advanceAmount, 0);

  const cue = formatUdhariPaymentCashbookCue(
    attribution,
    "2027-03-05",
    "Udhari payment"
  );
  assert.deepEqual(cue, {
    label: "For Dec, Jan & Feb Udhari",
    isPriorMonth: true,
    extraNote: undefined,
  });
  assertMonthAttributionConserves(orders, payments);
});

test("month cue 2: 4+ month lump sum compacts to first–last with count and conserves advance", () => {
  const orders = [
    makeOrder("nov", "2026-11-08", 1000),
    makeOrder("dec", "2026-12-08", 1000),
    makeOrder("jan", "2027-01-08", 1000),
    makeOrder("feb", "2027-02-08", 1000),
  ];
  const payments = [makePayment("p-4mo", "2027-03-06", 4200)];
  const attributions = computeUdhariPaymentMonthAttributions(orders, payments);
  const attribution = attributions.get("p-4mo");
  assert.ok(attribution);
  assert.deepEqual(attribution.months, [
    { yearMonth: "2026-11", amount: 1000 },
    { yearMonth: "2026-12", amount: 1000 },
    { yearMonth: "2027-01", amount: 1000 },
    { yearMonth: "2027-02", amount: 1000 },
  ]);
  assert.equal(attribution.advanceAmount, 200);
  const monthsTotal = attribution.months.reduce(
    (sum, month) => sum + month.amount,
    0
  );
  assert.equal(Math.round((monthsTotal + attribution.advanceAmount) * 100), 420000);

  const cue = formatUdhariPaymentCashbookCue(
    attribution,
    "2027-03-06",
    undefined
  );
  assert.equal(cue?.label, "For Nov–Feb Udhari (4 mos) · ₹200 advance");
  assert.equal(cue?.isPriorMonth, true);
  assertMonthAttributionConserves(orders, payments);
});

test("month cue 3: targeted orderId overpayment spills FIFO into the prior month and matches allocatePaymentsOldestFirst", () => {
  const orders = [
    makeOrder("dec-order", "2026-12-12", 5000),
    makeOrder("jan-order", "2027-01-12", 3000),
  ];
  const payments: UdhariPayment[] = [
    {
      ...makePayment("p-target-jan", "2027-01-20", 4000),
      orderId: "jan-order",
    },
  ];
  const attributions = computeUdhariPaymentMonthAttributions(orders, payments);
  const attribution = attributions.get("p-target-jan");
  assert.ok(attribution);
  assert.deepEqual(attribution.months, [
    { yearMonth: "2026-12", amount: 1000 },
    { yearMonth: "2027-01", amount: 3000 },
  ]);
  assert.equal(attribution.advanceAmount, 0);

  const cue = formatUdhariPaymentCashbookCue(
    attribution,
    "2027-01-20",
    "Udhari payment"
  );
  assert.equal(cue?.label, "For Dec & Jan Udhari");
  assert.equal(cue?.isPriorMonth, true);

  const [summary] = computeUdhariCustomerSummaries(orders, payments);
  assert.equal(orderItem(summary, "dec-order").paidToward, 1000);
  assert.equal(orderItem(summary, "jan-order").paidToward, 3000);
  assertMonthAttributionConserves(orders, payments);
});

test("month cue 4: same-month settlement is not flagged as prior month", () => {
  const orders = [makeOrder("jan-order", "2027-01-10", 1000)];
  const payments = [makePayment("p-same", "2027-01-18", 1000)];
  const attributions = computeUdhariPaymentMonthAttributions(orders, payments);
  const attribution = attributions.get("p-same");
  assert.ok(attribution);
  assert.deepEqual(attribution.months, [
    { yearMonth: "2027-01", amount: 1000 },
  ]);
  const cue = formatUdhariPaymentCashbookCue(
    attribution,
    "2027-01-18",
    "Udhari payment"
  );
  assert.deepEqual(cue, {
    label: "For Jan Udhari",
    isPriorMonth: false,
    extraNote: undefined,
  });
  assertMonthAttributionConserves(orders, payments);
});

test("month cue 5: pure advance, partial prior-month with note stripping, boilerplate note, cross-year disambiguation, and orphan null", () => {
  // Pure advance (no orders at all).
  const advanceAttributions = computeUdhariPaymentMonthAttributions([], [
    makePayment("p-adv", "2027-01-05", 500, "Advance Shop"),
  ]);
  const advance = advanceAttributions.get("p-adv");
  assert.ok(advance);
  assert.deepEqual(advance.months, []);
  assert.equal(advance.advanceAmount, 500);
  assert.deepEqual(
    formatUdhariPaymentCashbookCue(advance, "2027-01-05", "Udhari payment"),
    { label: "Udhari advance", isPriorMonth: false, extraNote: undefined }
  );

  // Partial prior-month settlement plus advance and a custom note.
  const orders = [makeOrder("dec", "2026-12-10", 11000)];
  const payments = [makePayment("p-partial", "2027-01-05", 11500)];
  const partial = computeUdhariPaymentMonthAttributions(orders, payments).get(
    "p-partial"
  );
  assert.ok(partial);
  assert.deepEqual(partial.months, [
    { yearMonth: "2026-12", amount: 11000 },
  ]);
  assert.equal(partial.advanceAmount, 500);
  assert.deepEqual(
    formatUdhariPaymentCashbookCue(
      partial,
      "2027-01-05",
      "Udhari · GPay by son"
    ),
    {
      label: "For Dec · ₹500 advance",
      isPriorMonth: true,
      extraNote: "GPay by son",
    }
  );
  // Boilerplate note strips to no extra note.
  assert.equal(
    formatUdhariPaymentCashbookCue(partial, "2027-01-05", "Udhari payment")
      ?.extraNote,
    undefined
  );
  assertMonthAttributionConserves(orders, payments);

  // Cross-year duplicate short month name disambiguates with 'YY.
  const crossYearOrders = [
    makeOrder("dec26", "2026-12-05", 100),
    makeOrder("dec27", "2027-12-05", 200),
  ];
  const crossYearPayments = [makePayment("p-cross", "2028-01-05", 300)];
  const crossYear = computeUdhariPaymentMonthAttributions(
    crossYearOrders,
    crossYearPayments
  ).get("p-cross");
  assert.ok(crossYear);
  const crossYearCue = formatUdhariPaymentCashbookCue(
    crossYear,
    "2028-01-05",
    "Udhari payment"
  );
  assert.equal(crossYearCue?.label, "For Dec '26 & Dec '27 Udhari");
  assert.equal(crossYearCue?.isPriorMonth, true);
  assertMonthAttributionConserves(crossYearOrders, crossYearPayments);

  // Missing/orphan attribution falls back safely.
  assert.equal(
    formatUdhariPaymentCashbookCue(undefined, "2027-01-05", "Udhari payment"),
    null
  );
});
