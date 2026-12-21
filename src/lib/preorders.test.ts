import assert from "node:assert/strict";
import test from "node:test";
import {
  aggregateKitchenPrep,
  buildMarathiKitchenPrepText,
  buildMarathiPreOrderReceipt,
  computePreOrderBalance,
  computePreOrderKpis,
  normalizePreOrder,
  planPreOrderDelivery,
} from "@/lib/preorders";
import type { PreOrder, SaleLineItem } from "@/types/ledger";

function makeItem(overrides: Partial<SaleLineItem> = {}): SaleLineItem {
  return {
    productId: "ukdiche-modak",
    productName: "Ukdiche Modak",
    quantity: 10,
    unit: "pc",
    unitRate: 25,
    amount: 250,
    ...overrides,
  };
}

function makeOrder(overrides: Partial<PreOrder> = {}): PreOrder {
  return {
    id: "pre-1",
    campaign: "Ganpati Modak",
    deliveryDate: "2026-12-25",
    deliverySlot: "06:30 AM",
    customer: "Anand Sweets",
    phone: "9820012345",
    channel: "wholesale",
    items: [makeItem()],
    totalAmount: 250,
    advanceAmount: 0,
    status: "booked",
    createdAt: "2026-12-20T10:00:00.000Z",
    ...overrides,
  };
}

test("pre-orders 1: 100%-advance delivery creates no Cashbook entry and no Udhari order", () => {
  const order = makeOrder({
    totalAmount: 4600,
    advanceAmount: 4600,
    advanceMode: "upi",
    status: "ready",
  });

  const plan = planPreOrderDelivery({
    order,
    settlementMode: "cash",
    deliveredDate: "2026-12-21",
    todayISO: "2026-12-21",
    newId: (prefix) => `${prefix}-1`,
    nowISO: "2026-12-21T09:00:00.000Z",
  });

  assert.equal(plan.ok, true);
  if (!plan.ok) return;
  assert.equal(plan.balanceAmount, 0);
  assert.equal(plan.ledgerEntry, undefined);
  assert.equal(plan.udhariOrders, undefined);
  assert.equal(plan.order.status, "delivered");
  assert.equal(plan.order.deliveredDate, "2026-12-21");
  assert.equal(plan.order.balanceAmount, 0);
  assert.equal(plan.order.balanceSettlementMode, undefined);
  assert.equal(plan.order.balanceLedgerEntryId, undefined);
  assert.equal(plan.order.balanceUdhariOrderIds, undefined);
});

test("pre-orders 2: double-deliver idempotency guard rejects delivered and cancelled orders", () => {
  const first = planPreOrderDelivery({
    order: makeOrder({ totalAmount: 500, advanceAmount: 100 }),
    settlementMode: "cash",
    deliveredDate: "2026-12-21",
    todayISO: "2026-12-21",
    newId: (prefix) => `${prefix}-first`,
  });
  assert.equal(first.ok, true);
  if (!first.ok) return;

  const second = planPreOrderDelivery({
    order: first.order,
    settlementMode: "cash",
    deliveredDate: "2026-12-21",
    todayISO: "2026-12-21",
  });
  assert.equal(second.ok, false);
  if (!second.ok) {
    assert.match(second.error, /already delivered/i);
    assert.equal("ledgerEntry" in second, false);
    assert.equal("udhariOrders" in second, false);
  }

  const cancelled = planPreOrderDelivery({
    order: makeOrder({ status: "cancelled", totalAmount: 500 }),
    settlementMode: "udhari",
    deliveredDate: "2026-12-21",
    todayISO: "2026-12-21",
  });
  assert.equal(cancelled.ok, false);
  if (!cancelled.ok) {
    assert.match(cancelled.error, /cancelled/i);
  }
});

test("pre-orders 3: partial advance + Udhari posts exact balance; Cash/UPI omits items", () => {
  const order = makeOrder({
    totalAmount: 2900.5,
    advanceAmount: 1000.25,
    advanceMode: "cash",
    items: [makeItem({ quantity: 100, unitRate: 29.005, amount: 2900.5 })],
  });

  const udhariPlan = planPreOrderDelivery({
    order,
    settlementMode: "udhari",
    deliveredDate: "2026-12-21",
    todayISO: "2026-12-21",
    newId: (prefix) => `${prefix}-udhari`,
  });
  assert.equal(udhariPlan.ok, true);
  if (!udhariPlan.ok) return;
  assert.equal(udhariPlan.balanceAmount, 1900.25);
  assert.equal(udhariPlan.ledgerEntry, undefined);
  assert.equal(udhariPlan.udhariOrders?.length, 1);
  const udhariOrder = udhariPlan.udhariOrders?.[0];
  assert.ok(udhariOrder);
  assert.equal(udhariOrder.amount, 1900.25);
  assert.equal(udhariOrder.unitRate, 1900.25);
  assert.equal(udhariOrder.quantity, 1);
  assert.equal(udhariOrder.unit, "pc");
  assert.match(udhariOrder.productName, /^Pre-order balance \(Total ₹2,900\.5 − Adv ₹1,000\.25\)$/);
  assert.equal(udhariOrder.note, udhariOrder.productName);
  assert.deepEqual(udhariPlan.order.balanceUdhariOrderIds, ["uord-udhari"]);

  const cashPlan = planPreOrderDelivery({
    order,
    settlementMode: "cash",
    deliveredDate: "2026-12-21",
    todayISO: "2026-12-21",
    handledBy: "yash",
    newId: (prefix) => `${prefix}-cash`,
  });
  assert.equal(cashPlan.ok, true);
  if (!cashPlan.ok) return;
  assert.equal(cashPlan.udhariOrders, undefined);
  assert.equal(cashPlan.ledgerEntry?.amount, 1900.25);
  assert.equal(cashPlan.ledgerEntry?.mode, "cash");
  assert.equal(cashPlan.ledgerEntry?.party, "Anand Sweets");
  assert.equal(cashPlan.ledgerEntry?.handledBy, "yash");
  assert.equal(cashPlan.ledgerEntry?.items, undefined);
  assert.equal(
    cashPlan.ledgerEntry?.note,
    "Pre-order balance (Total ₹2,900.5 − Adv ₹1,000.25)"
  );
  assert.equal(cashPlan.order.balanceLedgerEntryId, "entry-cash");
});

test("pre-orders 4: cancelled orders are excluded from Kitchen Prep and Booked KPIs", () => {
  const active = makeOrder({
    id: "active",
    totalAmount: 1000,
    advanceAmount: 200,
    items: [makeItem({ quantity: 10, amount: 250 })],
  });
  const delivered = makeOrder({
    id: "delivered",
    status: "delivered",
    totalAmount: 600,
    advanceAmount: 100,
    items: [makeItem({ quantity: 6, amount: 150 })],
  });
  const cancelled = makeOrder({
    id: "cancelled",
    status: "cancelled",
    totalAmount: 5000,
    advanceAmount: 500,
    items: [makeItem({ quantity: 100, amount: 2500 })],
  });

  const before = computePreOrderKpis(
    [active, delivered, cancelled],
    {},
    new Set()
  );
  assert.equal(before.totalBooked, 1600);
  assert.equal(before.totalOrders, 2);
  assert.equal(before.totalBalanceDue, 800);
  assert.equal(before.pendingCount, 1);
  assert.equal(before.deliveredCount, 1);
  assert.equal(before.totalCollected, 800);

  const prepBefore = aggregateKitchenPrep([active, delivered, cancelled]);
  assert.equal(prepBefore.length, 1);
  assert.equal(prepBefore[0].totalQty, 10);
  assert.equal(prepBefore[0].orderCount, 1);

  const prepWithDelivered = aggregateKitchenPrep(
    [active, delivered, cancelled],
    { includeDelivered: true }
  );
  assert.equal(prepWithDelivered[0].totalQty, 16);
  assert.equal(prepWithDelivered[0].orderCount, 2);

  const afterCancel = computePreOrderKpis(
    [{ ...active, status: "cancelled" }, delivered, cancelled],
    {},
    new Set()
  );
  assert.equal(afterCancel.totalBooked, 600);
  assert.equal(afterCancel.totalBalanceDue, 0);
  assert.equal(
    aggregateKitchenPrep([{ ...active, status: "cancelled" }]).length,
    0
  );
});

test("pre-orders 5: future deliveryDate allowed, ledger dates clamp to todayISO", () => {
  const order = makeOrder({
    deliveryDate: "2026-12-25",
    totalAmount: 1000,
    advanceAmount: 250,
    items: [
      makeItem({ productName: "Puranpoli", productId: "puranpoli", unit: "pkt", quantity: 4, unitRate: 35, amount: 140 }),
    ],
  });

  const cash = planPreOrderDelivery({
    order,
    settlementMode: "cash",
    deliveredDate: "2026-12-25",
    todayISO: "2026-12-21",
    newId: (prefix) => `${prefix}-clamp`,
    nowISO: "2026-12-21T12:00:00.000Z",
  });
  assert.equal(cash.ok, true);
  if (!cash.ok) return;
  assert.equal(cash.deliveredDate, "2026-12-21");
  assert.equal(cash.order.deliveredDate, "2026-12-21");
  assert.equal(cash.order.deliveryDate, "2026-12-25");
  assert.equal(cash.ledgerEntry?.createdAt, "2026-12-21T12:00:00.000Z");
  assert.equal(cash.ledgerEntry?.amount, 750);

  const udhari = planPreOrderDelivery({
    order: { ...order, advanceAmount: 0, totalAmount: 140 },
    settlementMode: "udhari",
    deliveredDate: "2026-12-25",
    todayISO: "2026-12-21",
    newId: (prefix) => `${prefix}-u`,
  });
  assert.equal(udhari.ok, true);
  if (!udhari.ok) return;
  assert.equal(udhari.deliveredDate, "2026-12-21");
  assert.equal(udhari.udhariOrders?.[0].date, "2026-12-21");
  assert.equal(udhari.order.deliveredDate, "2026-12-21");
});

test("pre-orders normalize + Marathi text helpers", () => {
  const normalized = normalizePreOrder({
    id: "  p1  ",
    campaign: "  Ganpati Modak ",
    deliveryDate: "2026-12-25",
    deliverySlot: " 06:30 AM ",
    customer: "  Anand Sweets ",
    items: [
      {
        productId: "ukdiche-modak",
        productName: "  Ukdiche Modak ",
        quantity: 10,
        unit: "pc",
        unitRate: 25.005,
      },
    ],
    totalAmount: 300.126,
    advanceAmount: 9999,
    status: "preparing",
  });
  assert.ok(normalized);
  assert.equal(normalized.customer, "Anand Sweets");
  assert.equal(normalized.campaign, "Ganpati Modak");
  assert.equal(normalized.totalAmount, 300.13);
  assert.equal(normalized.advanceAmount, 300.13);
  assert.equal(normalized.items[0].amount, 250.1);
  assert.equal(computePreOrderBalance(normalized), 0);

  assert.equal(normalizePreOrder({ ...normalized, customer: "   " }), null);
  assert.equal(normalizePreOrder({ ...normalized, items: [] }), null);

  const prep = aggregateKitchenPrep([makeOrder({ items: [makeItem({ quantity: 21 })] })]);
  const prepText = buildMarathiKitchenPrepText(prep, "25 डिसेंबर", "Ganpati Modak");
  assert.match(prepText, /रश्मी प्रॉडक्ट्स — उत्पादन यादी/);
  assert.match(prepText, /21 नग/);
  assert.match(prepText, /Ganpati Modak/);
  assert.match(prepText, /उकडीचे मोदक/);

  const receipt = buildMarathiPreOrderReceipt(
    makeOrder({ advanceAmount: 100, advanceMode: "upi" })
  );
  assert.match(receipt, /^नमस्कार Anand Sweets जी 🙏/);
  assert.match(receipt, /आगाऊ रक्कम/);
  assert.match(receipt, /बाकी रक्कम: ₹150/);
});
