import assert from "node:assert/strict";
import test from "node:test";
import {
  buildPreOrdersScheduleRail,
  countActivePreOrdersByChannel,
  matchesScheduleSelection,
} from "@/lib/preorders-rail";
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
    deliveryDate: "2026-12-31",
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

test("pre-orders rail 1: mixed overdue/today/future/delivered/cancelled with paise balances and overpaid advance", () => {
  const todayISO = "2026-12-31";
  const overdue = makeOrder({
    id: "overdue",
    campaign: "Diwali",
    deliveryDate: "2026-12-30",
    totalAmount: 100.1,
    advanceAmount: 30.05,
  });
  const dueToday = makeOrder({
    id: "today",
    campaign: "Diwali",
    deliveryDate: todayISO,
    status: "preparing",
    totalAmount: 250.55,
    advanceAmount: 100.1,
  });
  const futureReadyOverpaid = makeOrder({
    id: "future-ready",
    campaign: "General",
    deliveryDate: "2027-01-02",
    status: "ready",
    totalAmount: 99.99,
    advanceAmount: 200,
  });
  const delivered = makeOrder({
    id: "delivered",
    campaign: "Diwali",
    deliveryDate: "2026-12-25",
    status: "delivered",
    totalAmount: 500,
    advanceAmount: 100,
  });
  const cancelled = makeOrder({
    id: "cancelled",
    campaign: "General",
    deliveryDate: todayISO,
    status: "cancelled",
    totalAmount: 300,
    advanceAmount: 0,
  });

  const orders = [
    overdue,
    dueToday,
    futureReadyOverpaid,
    delivered,
    cancelled,
  ];
  const rail = buildPreOrdersScheduleRail(orders, todayISO);

  assert.equal(rail.activeCount, 3);
  // Delivered (500) and cancelled (300) orders are excluded.
  assert.equal(rail.activeBookedTotal, 450.64);
  // 70.05 + 150.45 + 0 (overpaid advance clamped) = 220.50
  assert.equal(rail.activeBalanceDue, 220.5);
  assert.equal(rail.overdueCount, 1);
  assert.equal(rail.overdueBalanceDue, 70.05);
  assert.equal(rail.dueTodayCount, 1);
  assert.equal(rail.deliveredCount, 1);
  assert.equal(rail.cancelledCount, 1);

  assert.deepEqual(rail.upcomingDates, [
    { date: "2026-12-31", count: 1, readyCount: 0, balanceDue: 150.45 },
    { date: "2027-01-02", count: 1, readyCount: 1, balanceDue: 0 },
  ]);
  assert.deepEqual(rail.campaigns, [
    { campaignKey: "diwali", label: "Diwali", count: 2, balanceDue: 220.5 },
    { campaignKey: "general", label: "General", count: 1, balanceDue: 0 },
  ]);

  // Overdue isolation: only the past-due active order matches.
  const overdueMatches = orders.filter((o) =>
    matchesScheduleSelection(o, { kind: "overdue" }, todayISO)
  );
  assert.deepEqual(
    overdueMatches.map((o) => o.id),
    ["overdue"]
  );

  // Today excludes the cancelled order on the same date.
  const todayMatches = orders.filter((o) =>
    matchesScheduleSelection(o, { kind: "date", date: todayISO }, todayISO)
  );
  assert.deepEqual(
    todayMatches.map((o) => o.id),
    ["today"]
  );

  const activeMatches = orders.filter((o) =>
    matchesScheduleSelection(o, { kind: "all_active" }, todayISO)
  );
  assert.deepEqual(
    activeMatches.map((o) => o.id),
    ["overdue", "today", "future-ready"]
  );
  assert.deepEqual(
    orders
      .filter((o) =>
        matchesScheduleSelection(o, { kind: "delivered" }, todayISO)
      )
      .map((o) => o.id),
    ["delivered"]
  );
  assert.deepEqual(
    orders
      .filter((o) =>
        matchesScheduleSelection(o, { kind: "cancelled" }, todayISO)
      )
      .map((o) => o.id),
    ["cancelled"]
  );
});

test("pre-orders rail 2: campaign grouping is case/whitespace insensitive with General fallback", () => {
  const todayISO = "2026-12-31";
  const orders = [
    makeOrder({
      id: "diwali-a",
      campaign: "Diwali",
      deliveryDate: "2027-01-05",
      totalAmount: 100,
      advanceAmount: 40,
    }),
    makeOrder({
      id: "diwali-b",
      campaign: " diwali ",
      deliveryDate: "2027-01-06",
      totalAmount: 50.25,
      advanceAmount: 0,
    }),
    makeOrder({
      id: "blank-campaign",
      campaign: "   ",
      deliveryDate: "2027-01-05",
      totalAmount: 200,
      advanceAmount: 50,
    }),
    makeOrder({
      id: "missing-campaign",
      campaign: undefined,
      deliveryDate: "2027-01-05",
      totalAmount: 80.5,
      advanceAmount: 80.5,
    }),
    // Delivered Diwali order must not double-count in the active campaign row.
    makeOrder({
      id: "diwali-delivered",
      campaign: "DIWALI",
      deliveryDate: "2026-12-20",
      status: "delivered",
      totalAmount: 999,
      advanceAmount: 0,
    }),
  ];

  const rail = buildPreOrdersScheduleRail(orders, todayISO);

  assert.equal(rail.campaigns.length, 2);
  assert.deepEqual(rail.campaigns, [
    { campaignKey: "diwali", label: "Diwali", count: 2, balanceDue: 110.25 },
    { campaignKey: "general", label: "General", count: 2, balanceDue: 150 },
  ]);
  assert.equal(rail.activeCount, 4);
  // Delivered Diwali order (999) is excluded from active booked total.
  assert.equal(rail.activeBookedTotal, 430.75);
  assert.equal(rail.activeBalanceDue, 260.25);

  const diwaliSelection = {
    kind: "campaign" as const,
    campaignKey: "diwali",
    label: "Diwali",
  };
  const diwaliMatches = orders.filter((o) =>
    matchesScheduleSelection(o, diwaliSelection, todayISO)
  );
  assert.deepEqual(
    diwaliMatches.map((o) => o.id),
    ["diwali-a", "diwali-b"]
  );
  // Balance due across matched orders equals the campaign row, zero double-count.
  assert.equal(
    diwaliMatches.reduce(
      (sum, o) => sum + Math.round((o.totalAmount - o.advanceAmount) * 100),
      0
    ) / 100,
    110.25
  );

  const generalMatches = orders.filter((o) =>
    matchesScheduleSelection(
      o,
      { kind: "campaign", campaignKey: "general", label: "General" },
      todayISO
    )
  );
  assert.deepEqual(
    generalMatches.map((o) => o.id),
    ["blank-campaign", "missing-campaign"]
  );
});

test("pre-orders rail 4: active-only shop/direct counts exclude delivered & cancelled and follow channel resolver", () => {
  const orders = [
    makeOrder({
      id: "shop-active",
      customer: "Anand Sweets",
      channel: "wholesale",
      status: "booked",
    }),
    makeOrder({
      id: "direct-active",
      customer: "Random Buyer",
      channel: "direct",
      status: "preparing",
    }),
    makeOrder({
      id: "udhari-fallback-active",
      customer: "Khedekar",
      channel: undefined,
      status: "ready",
    }),
    makeOrder({
      id: "shop-delivered",
      customer: "Anand Sweets",
      channel: "wholesale",
      status: "delivered",
    }),
    makeOrder({
      id: "direct-cancelled",
      customer: "Random Buyer",
      channel: "direct",
      status: "cancelled",
    }),
  ];

  // Delivered/cancelled never leak into the active hero counts.
  assert.deepEqual(countActivePreOrdersByChannel(orders), {
    shopCount: 1,
    directCount: 2,
  });
  // Udhari customers resolve to shop just like computePreOrderKpis.
  assert.deepEqual(
    countActivePreOrdersByChannel(orders, undefined, new Set(["khedekar"])),
    { shopCount: 2, directCount: 1 }
  );
});

test("pre-orders rail 3: empty orders and fully prepaid active order stay finite at zero", () => {
  const todayISO = "2026-12-31";

  const emptyRail = buildPreOrdersScheduleRail([], todayISO);
  assert.deepEqual(emptyRail, {
    activeCount: 0,
    activeBookedTotal: 0,
    activeBalanceDue: 0,
    overdueCount: 0,
    overdueBalanceDue: 0,
    dueTodayCount: 0,
    upcomingDates: [],
    campaigns: [],
    deliveredCount: 0,
    cancelledCount: 0,
  });
  assert.equal(Number.isFinite(emptyRail.activeBalanceDue), true);

  const prepaid = makeOrder({
    id: "prepaid",
    campaign: "General",
    deliveryDate: todayISO,
    totalAmount: 450.75,
    advanceAmount: 450.75,
  });
  const rail = buildPreOrdersScheduleRail([prepaid], todayISO);
  assert.equal(rail.activeCount, 1);
  assert.equal(rail.activeBookedTotal, 450.75);
  assert.equal(rail.activeBalanceDue, 0);
  assert.equal(rail.overdueCount, 0);
  assert.equal(rail.overdueBalanceDue, 0);
  assert.equal(rail.dueTodayCount, 1);
  assert.deepEqual(rail.upcomingDates, [
    { date: todayISO, count: 1, readyCount: 0, balanceDue: 0 },
  ]);
  assert.deepEqual(rail.campaigns, [
    { campaignKey: "general", label: "General", count: 1, balanceDue: 0 },
  ]);
  assert.equal(rail.deliveredCount, 0);
  assert.equal(rail.cancelledCount, 0);
  assert.equal(matchesScheduleSelection(prepaid, { kind: "overdue" }, todayISO), false);

  // Blank todayISO must never classify anything as overdue or crash.
  const noToday = buildPreOrdersScheduleRail([prepaid], "");
  assert.equal(noToday.overdueCount, 0);
  assert.equal(noToday.dueTodayCount, 0);
  assert.deepEqual(noToday.upcomingDates, [
    { date: todayISO, count: 1, readyCount: 0, balanceDue: 0 },
  ]);
});
