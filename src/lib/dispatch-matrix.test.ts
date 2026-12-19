import assert from "node:assert/strict";
import test from "node:test";
import {
  buildDispatchCommitPlan,
  collectDispatchShops,
  computeDispatchMatrixTotals,
  formatDispatchPackingList,
  type DispatchRowInput,
} from "@/lib/dispatch-matrix";
import { createEmptyStore } from "@/lib/storage";
import type {
  DayRecord,
  LedgerEntry,
  LedgerStore,
  ProductItem,
  UdhariOrder,
} from "@/types/ledger";

const puranpoli: ProductItem = {
  id: "puranpoli",
  name: "Puranpoli",
  marathiName: "पुरणपोळी",
  defaultUnit: "pkt",
  allowedUnits: ["pkt", "pc"],
  piecesPerPacket: 2,
  defaultPacketRate: 35,
  defaultPieceRate: 20,
};

const modak: ProductItem = {
  id: "ukdiche-modak",
  name: "Ukdiche Modak",
  marathiName: "उकडीचे मोदक",
  defaultUnit: "pc",
  allowedUnits: ["pc"],
  defaultPieceRate: 25,
};

const telpoli: ProductItem = {
  id: "telpoli",
  name: "Telpoli",
  marathiName: "तेलपोळी",
  defaultUnit: "pkt",
  allowedUnits: ["pkt", "pc"],
  piecesPerPacket: 2,
  defaultPacketRate: 30,
};

const theple: ProductItem = {
  id: "theple",
  name: "Theple",
  marathiName: "थेपले",
  defaultUnit: "pkt",
  allowedUnits: ["pkt", "pc"],
  piecesPerPacket: 2,
  defaultPacketRate: 25,
};

const shakarpali: ProductItem = {
  id: "shakarpali",
  name: "Shakarpali",
  marathiName: "शंकरपाळी",
  defaultUnit: "kg",
  allowedUnits: ["kg"],
  defaultKgRate: 240.5,
};

const ALL_PRODUCTS = [puranpoli, modak, telpoli, theple, shakarpali];

function makeStore(overrides: Partial<LedgerStore> = {}): LedgerStore {
  return {
    ...createEmptyStore(),
    products: ALL_PRODUCTS,
    ...overrides,
  };
}

function makeDay(date: string, entries: LedgerEntry[]): DayRecord {
  return {
    date,
    entries,
    openingCashOverride: null,
    cashAdded: 0,
    cashDeposited: 0,
    actualCashCount: null,
  };
}

function makeOrder(overrides: Partial<UdhariOrder>): UdhariOrder {
  return {
    id: "uord-1",
    date: "2026-12-19",
    customer: "Anand Sweets",
    productName: "Puranpoli",
    quantity: 1,
    unit: "pkt",
    unitRate: 35,
    amount: 35,
    createdAt: "2026-12-19T09:00:00.000Z",
    ...overrides,
  };
}

test("mixed batch: cash + upi + udhari shops commit cleanly with exact totals and no cross-contamination", () => {
  const rows: DispatchRowInput[] = [
    {
      key: "anand sweets",
      shopName: "Anand Sweets",
      settlement: "cash",
      cells: {
        puranpoli: { quantity: 10, unitRate: 35 },
        telpoli: { quantity: 4, unitRate: 30 },
      },
    },
    {
      key: "hanuman corner",
      shopName: "Hanuman Corner",
      settlement: "upi",
      cells: {
        puranpoli: { quantity: 2, unitRate: 35 },
      },
    },
    {
      key: "suruchi sweets",
      shopName: "Suruchi Sweets",
      settlement: "udhari",
      cells: {
        puranpoli: { quantity: 5, unitRate: 35 },
        theple: { quantity: 3, unitRate: 25 },
      },
    },
  ];

  const totals = computeDispatchMatrixTotals(rows, ALL_PRODUCTS);
  assert.equal(totals.cashTotal, 470);
  assert.equal(totals.upiTotal, 70);
  assert.equal(totals.udhariTotal, 250);
  assert.equal(totals.grandTotal, 790);
  assert.equal(totals.activeShopCount, 3);
  assert.equal(totals.hasMissingRates, false);
  assert.equal(totals.rows[0].rowTotal, 470);
  assert.equal(totals.rows[2].rowTotal, 250);
  const puranpoliCol = totals.products.find((p) => p.productId === "puranpoli");
  assert.deepEqual(puranpoliCol, {
    productId: "puranpoli",
    productName: "Puranpoli",
    unit: "pkt",
    totalQty: 17,
    totalAmount: 595,
  });
  const thepleCol = totals.products.find((p) => p.productId === "theple");
  assert.equal(thepleCol?.totalQty, 3);
  assert.equal(thepleCol?.totalAmount, 75);

  const plan = buildDispatchCommitPlan({
    targetDate: "2026-12-19",
    todayISO: "2026-12-19",
    rows,
    products: ALL_PRODUCTS,
    activeProfileId: "profile-yash",
    nowISO: "2026-12-19T10:30:00.000Z",
    idFactory: (prefix, index) => `${prefix}-${index}`,
  });

  assert.equal(plan.ok, true);
  if (!plan.ok) return;

  assert.equal(plan.entryDate, "2026-12-19");
  assert.equal(plan.grandTotal, 790);
  assert.equal(plan.activeShopCount, 3);
  assert.deepEqual(plan.wholesaleShopNames, [
    "Anand Sweets",
    "Hanuman Corner",
    "Suruchi Sweets",
  ]);

  // Cash + UPI => one normal income LedgerEntry each.
  assert.equal(plan.entriesToCreate.length, 2);
  const [cashEntry, upiEntry] = plan.entriesToCreate;
  assert.equal(cashEntry.id, "entry-0");
  assert.equal(cashEntry.type, "income");
  assert.equal(cashEntry.mode, "cash");
  assert.equal(cashEntry.party, "Anand Sweets");
  assert.equal(cashEntry.amount, 470);
  assert.equal(cashEntry.handledBy, "profile-yash");
  assert.equal(cashEntry.createdAt, "2026-12-19T10:30:00.000Z");
  assert.deepEqual(
    cashEntry.items?.map((i) => ({
      productId: i.productId,
      qty: i.quantity,
      unit: i.unit,
      rate: i.unitRate,
      amount: i.amount,
      piecesPerPacket: i.piecesPerPacket,
    })),
    [
      {
        productId: "puranpoli",
        qty: 10,
        unit: "pkt",
        rate: 35,
        amount: 350,
        piecesPerPacket: 2,
      },
      {
        productId: "telpoli",
        qty: 4,
        unit: "pkt",
        rate: 30,
        amount: 120,
        piecesPerPacket: 2,
      },
    ]
  );

  assert.equal(upiEntry.id, "entry-1");
  assert.equal(upiEntry.mode, "upi");
  assert.equal(upiEntry.party, "Hanuman Corner");
  assert.equal(upiEntry.amount, 70);
  assert.equal(upiEntry.items?.length, 1);
  assert.equal(upiEntry.items?.[0].productId, "puranpoli");
  // No cross-contamination: UPI shop never carries Telpoli.
  assert.equal(
    upiEntry.items?.some((i) => i.productId === "telpoli"),
    false
  );

  // Udhari shop => one UdhariOrder per non-zero item, no LedgerEntry.
  assert.equal(plan.udhariOrdersToCreate.length, 2);
  const [order1, order2] = plan.udhariOrdersToCreate;
  assert.equal(order1.id, "uord-0");
  assert.equal(order1.customer, "Suruchi Sweets");
  assert.equal(order1.productId, "puranpoli");
  assert.equal(order1.quantity, 5);
  assert.equal(order1.unit, "pkt");
  assert.equal(order1.piecesPerPacket, 2);
  assert.equal(order1.unitRate, 35);
  assert.equal(order1.amount, 175);
  assert.equal(order1.date, "2026-12-19");
  assert.equal(order2.id, "uord-1");
  assert.equal(order2.productId, "theple");
  assert.equal(order2.quantity, 3);
  assert.equal(order2.unit, "pkt");
  assert.equal(order2.piecesPerPacket, 2);
  assert.equal(order2.amount, 75);
  assert.equal(
    plan.entriesToCreate.some((e) => e.party === "Suruchi Sweets"),
    false
  );
  assert.equal(order1.createdAt, "2026-12-19T10:30:00.000Z");

  assert.equal(plan.rateUpdates.length, 3);
  assert.deepEqual(
    plan.rateUpdates.map((r) => r.shopName),
    ["Anand Sweets", "Hanuman Corner", "Suruchi Sweets"]
  );
});

test("fractional kg with paise rates uses integer paise arithmetic with no drift", () => {
  const rows: DispatchRowInput[] = [
    {
      key: "anand sweets",
      shopName: "Anand Sweets",
      settlement: "cash",
      cells: {
        // 1.25 kg × ₹240.50 = ₹300.625 -> ₹300.63 (half-paise rounds up)
        shakarpali: { quantity: 1.25, unitRate: 240.5 },
      },
    },
    {
      key: "hanuman corner",
      shopName: "Hanuman Corner",
      settlement: "upi",
      cells: {
        shakarpali: { quantity: 0.5, unitRate: 240.5 },
      },
    },
  ];

  const totals = computeDispatchMatrixTotals(rows, ALL_PRODUCTS);
  assert.equal(totals.rows[0].rowTotal, 300.63);
  assert.equal(totals.rows[0].items[0].amount, 300.63);
  assert.equal(totals.rows[1].rowTotal, 120.25);
  assert.equal(totals.grandTotal, 420.88);
  assert.equal(totals.cashTotal, 300.63);
  assert.equal(totals.upiTotal, 120.25);
  const col = totals.products.find((p) => p.productId === "shakarpali");
  assert.equal(col?.totalQty, 1.75);
  assert.equal(col?.totalAmount, 420.88);
  assert.equal(col?.unit, "kg");

  const plan = buildDispatchCommitPlan({
    targetDate: "2026-12-19",
    rows,
    products: ALL_PRODUCTS,
    nowISO: "2026-12-19T08:00:00.000Z",
  });
  assert.equal(plan.ok, true);
  if (!plan.ok) return;
  assert.equal(plan.entriesToCreate[0].amount, 300.63);
  assert.equal(plan.entriesToCreate[0].items?.[0].unitRate, 240.5);
  assert.equal(plan.grandTotal, 420.88);
});

test("future-date dispatch clamps plan entryDate and UdhariOrder dates to todayISO", () => {
  const rows: DispatchRowInput[] = [
    {
      key: "anand sweets",
      shopName: "Anand Sweets",
      settlement: "cash",
      cells: { puranpoli: { quantity: 1, unitRate: 35 } },
    },
    {
      key: "hanuman corner",
      shopName: "Hanuman Corner",
      settlement: "udhari",
      cells: { telpoli: { quantity: 2, unitRate: 30 } },
    },
  ];

  const future = buildDispatchCommitPlan({
    targetDate: "2026-12-25",
    todayISO: "2026-12-19",
    rows,
    products: ALL_PRODUCTS,
    nowISO: "2026-12-19T09:00:00.000Z",
  });
  assert.equal(future.ok, true);
  if (!future.ok) return;
  assert.equal(future.entryDate, "2026-12-19");
  assert.equal(future.udhariOrdersToCreate.length, 1);
  assert.equal(future.udhariOrdersToCreate[0].date, "2026-12-19");

  const past = buildDispatchCommitPlan({
    targetDate: "2026-12-10",
    todayISO: "2026-12-19",
    rows,
    products: ALL_PRODUCTS,
  });
  assert.equal(past.ok, true);
  if (!past.ok) return;
  assert.equal(past.entryDate, "2026-12-10");
  assert.equal(past.udhariOrdersToCreate[0].date, "2026-12-10");
});

test("missing rate guard blocks commit when qty > 0 but rate is zero or negative", () => {
  const zeroRateRows: DispatchRowInput[] = [
    {
      key: "anand sweets",
      shopName: "Anand Sweets",
      settlement: "cash",
      cells: { puranpoli: { quantity: 3, unitRate: 0 } },
    },
  ];

  const zeroTotals = computeDispatchMatrixTotals(zeroRateRows, ALL_PRODUCTS);
  assert.equal(zeroTotals.hasMissingRates, true);
  assert.deepEqual(zeroTotals.rows[0].missingRateProductIds, ["puranpoli"]);
  assert.equal(zeroTotals.rows[0].active, true);
  assert.equal(zeroTotals.activeShopCount, 1);
  assert.equal(zeroTotals.grandTotal, 0);

  const zeroPlan = buildDispatchCommitPlan({
    targetDate: "2026-12-19",
    rows: zeroRateRows,
    products: ALL_PRODUCTS,
  });
  assert.equal(zeroPlan.ok, false);

  const negativeRateRows: DispatchRowInput[] = [
    {
      key: "hanuman corner",
      shopName: "Hanuman Corner",
      settlement: "upi",
      cells: { puranpoli: { quantity: 2, unitRate: -5 } },
    },
  ];
  const negativeTotals = computeDispatchMatrixTotals(
    negativeRateRows,
    ALL_PRODUCTS
  );
  assert.equal(negativeTotals.hasMissingRates, true);
  assert.deepEqual(negativeTotals.rows[0].missingRateProductIds, ["puranpoli"]);
  const negativePlan = buildDispatchCommitPlan({
    targetDate: "2026-12-19",
    rows: negativeRateRows,
    products: ALL_PRODUCTS,
  });
  assert.equal(negativePlan.ok, false);

  // A zero-quantity cell with no rate is not "missing".
  const idleRows: DispatchRowInput[] = [
    {
      key: "anand sweets",
      shopName: "Anand Sweets",
      settlement: "cash",
      cells: { puranpoli: { quantity: 0, unitRate: 0 } },
    },
  ];
  const idleTotals = computeDispatchMatrixTotals(idleRows, ALL_PRODUCTS);
  assert.equal(idleTotals.hasMissingRates, false);
  assert.equal(idleTotals.activeShopCount, 0);
  assert.equal(
    buildDispatchCommitPlan({
      targetDate: "2026-12-19",
      rows: idleRows,
      products: ALL_PRODUCTS,
    }).ok,
    false
  );
});

test("collectDispatchShops alreadyLoggedToday counts same-day cash/UPI entries and Udhari orders but excludes Udhari payment entries", () => {
  const store = makeStore({
    days: {
      "2026-12-19": makeDay("2026-12-19", [
        {
          id: "e-cash",
          type: "income",
          party: "Anand Sweets",
          amount: 100,
          mode: "cash",
          createdAt: "2026-12-19T08:00:00.000Z",
        },
        {
          id: "e-upi",
          type: "income",
          party: "Anand Sweets",
          amount: 50,
          mode: "upi",
          createdAt: "2026-12-19T08:05:00.000Z",
        },
        {
          // Udhari payment collection — must never look like a dispatch.
          id: "e-payment",
          type: "income",
          party: "Anand Sweets",
          amount: 500,
          mode: "cash",
          udhariPaymentId: "pay-1",
          createdAt: "2026-12-19T08:10:00.000Z",
        },
        {
          id: "e-expense",
          type: "expense",
          party: "Anand Sweets",
          amount: 40,
          mode: "cash",
          createdAt: "2026-12-19T08:15:00.000Z",
        },
      ]),
      "2026-12-18": makeDay("2026-12-18", [
        {
          id: "e-prev",
          type: "income",
          party: "Anand Sweets",
          amount: 999,
          mode: "cash",
          createdAt: "2026-12-18T08:00:00.000Z",
        },
      ]),
    },
    udhariOrders: [
      makeOrder({
        id: "o-1",
        date: "2026-12-19",
        customer: "Anand Sweets",
        amount: 120,
      }),
      makeOrder({
        id: "o-2",
        date: "2026-12-19",
        customer: "Anand Sweets",
        productName: "Telpoli",
        amount: 80,
      }),
      makeOrder({
        id: "o-old",
        date: "2026-12-18",
        customer: "Anand Sweets",
        amount: 700,
      }),
    ],
  });

  const shops = collectDispatchShops(store, "2026-12-19");
  const anand = shops.find((s) => s.key === "anand sweets");
  assert.ok(anand);
  assert.equal(anand.shopName, "Anand Sweets");
  assert.deepEqual(anand.alreadyLoggedToday, {
    cashTotal: 100,
    upiTotal: 50,
    udhariTotal: 200,
    total: 350,
  });
  // Same-day cash entry + udhari order -> strictly newer is false => cash.
  assert.equal(anand.defaultSettlement, "cash");
  assert.equal(anand.lastActivityDate, "2026-12-19");
});

test("collectDispatchShops filters wholesale shops, dedupes case-insensitively, infers settlement and sorts by recent activity", () => {
  const store = makeStore({
    knownIncomeParties: [
      "Anand Sweets (आनंद)",
      "anand sweets",
      "Anand Sweets",
      "Counter",
      "Rahul Direct",
      "Walk-in Cash",
      "   ",
    ],
    knownUdhariCustomers: ["New Udhari Shop"],
    days: {
      "2026-12-10": makeDay("2026-12-10", [
        {
          id: "e1",
          type: "income",
          party: "Anand Sweets",
          amount: 350,
          mode: "cash",
          createdAt: "2026-12-10T09:00:00.000Z",
        },
        {
          id: "e2",
          type: "income",
          party: "Hanuman Corner",
          amount: 70,
          mode: "upi",
          createdAt: "2026-12-10T09:30:00.000Z",
        },
        {
          id: "e3",
          type: "income",
          party: "Walk-in Cash",
          amount: 60,
          mode: "cash",
          createdAt: "2026-12-10T10:00:00.000Z",
        },
        {
          id: "e4",
          type: "income",
          party: "Rahul Direct",
          amount: 100,
          mode: "cash",
          createdAt: "2026-12-10T10:30:00.000Z",
        },
      ]),
      "2026-12-12": makeDay("2026-12-12", [
        {
          id: "e5",
          type: "income",
          party: "Hanuman Corner",
          amount: 70,
          mode: "cash",
          createdAt: "2026-12-12T09:00:00.000Z",
        },
      ]),
    },
    udhariOrders: [
      makeOrder({
        id: "o1",
        date: "2026-12-12",
        customer: "Anand Sweets",
      }),
      // Same date as Hanuman Corner's latest Cash entry -> cash wins.
      makeOrder({
        id: "o2",
        date: "2026-12-12",
        customer: "Hanuman Corner",
      }),
      makeOrder({
        id: "o3",
        date: "2026-12-11",
        customer: "Mai",
      }),
      makeOrder({
        id: "o4",
        date: "2026-12-13",
        customer: "New Udhari Shop",
      }),
    ],
  });

  const shops = collectDispatchShops(store, "2026-12-19");
  const keys = shops.map((s) => s.key);
  // Case-insensitive dedupe: only one "anand sweets" key.
  assert.equal(keys.filter((k) => k === "anand sweets").length, 1);
  // Excluded synthetic walk-ins, Counter, blank and direct parties.
  assert.equal(keys.includes("walk-in cash"), false);
  assert.equal(keys.includes("counter"), false);
  assert.equal(keys.includes(""), false);
  assert.equal(keys.includes("rahul direct"), false);
  // Pre-seeded + known Udhari wholesale shops are present.
  assert.ok(keys.includes("hanuman corner"));
  assert.ok(keys.includes("new udhari shop"));
  assert.ok(keys.includes("mai"));

  // Sorted: most recent non-payment activity desc, then alphabetically.
  assert.equal(shops[0].key, "new udhari shop");
  const anand = shops.find((s) => s.key === "anand sweets");
  assert.ok(anand);
  // Cleanest display name wins over the all-lowercase variant.
  assert.equal(anand.shopName, "Anand Sweets");
  assert.equal(anand.defaultSettlement, "udhari");
  assert.equal(anand.lastActivityDate, "2026-12-12");

  const hanuman = shops.find((s) => s.key === "hanuman corner");
  assert.ok(hanuman);
  assert.equal(hanuman.defaultSettlement, "cash");
  assert.equal(hanuman.lastActivityDate, "2026-12-12");

  const mai = shops.find((s) => s.key === "mai");
  assert.ok(mai);
  assert.equal(mai.defaultSettlement, "udhari");
  assert.equal(mai.lastActivityDate, "2026-12-11");

  // New Udhari customer with no Cash/UPI income ever => udhari default.
  assert.equal(shops[0].defaultSettlement, "udhari");
});

test("blank shop names and all-zero rows are ignored/rejected cleanly", () => {
  const rows: DispatchRowInput[] = [
    {
      key: "",
      shopName: "   ",
      settlement: "cash",
      cells: { puranpoli: { quantity: 5, unitRate: 35 } },
    },
    {
      key: "anand sweets",
      shopName: "Anand Sweets",
      settlement: "cash",
      cells: { puranpoli: { quantity: 2, unitRate: 35 } },
    },
    {
      key: "hanuman corner",
      shopName: "Hanuman Corner",
      settlement: "upi",
      cells: { telpoli: { quantity: 0, unitRate: 30 } },
    },
  ];

  const plan = buildDispatchCommitPlan({
    targetDate: "2026-12-19",
    rows,
    products: ALL_PRODUCTS,
    idFactory: (prefix, index) => `${prefix}-${index}`,
  });
  assert.equal(plan.ok, true);
  if (!plan.ok) return;
  assert.equal(plan.activeShopCount, 1);
  assert.deepEqual(plan.wholesaleShopNames, ["Anand Sweets"]);
  assert.equal(plan.entriesToCreate.length, 1);
  assert.equal(plan.entriesToCreate[0].party, "Anand Sweets");
  assert.equal(plan.grandTotal, 70);

  // Only blank/zero rows -> rejected.
  const emptyPlan = buildDispatchCommitPlan({
    targetDate: "2026-12-19",
    rows: [
      {
        key: "blank",
        shopName: "  ",
        settlement: "cash",
        cells: { puranpoli: { quantity: 4, unitRate: 35 } },
      },
      {
        key: "zero",
        shopName: "Hanuman Corner",
        settlement: "cash",
        cells: { puranpoli: { quantity: 0, unitRate: 0 } },
      },
    ],
    products: ALL_PRODUCTS,
  });
  assert.equal(emptyPlan.ok, false);
  if (!emptyPlan.ok) {
    assert.ok(emptyPlan.error.length > 0);
  }
});

test("formatDispatchPackingList renders date header, product totals, shop lines with settlement and split", () => {
  const rows: DispatchRowInput[] = [
    {
      key: "anand sweets",
      shopName: "Anand Sweets",
      settlement: "cash",
      cells: { puranpoli: { quantity: 10, unitRate: 35 } },
    },
    {
      key: "hanuman corner",
      shopName: "Hanuman Corner",
      settlement: "upi",
      cells: { telpoli: { quantity: 2, unitRate: 30 } },
    },
    {
      key: "suruchi sweets",
      shopName: "Suruchi Sweets",
      settlement: "udhari",
      cells: {
        puranpoli: { quantity: 5, unitRate: 35 },
        theple: { quantity: 4, unitRate: 25 },
      },
    },
    {
      key: "idle shop",
      shopName: "Idle Shop",
      settlement: "cash",
      cells: { puranpoli: { quantity: 0, unitRate: 35 } },
    },
  ];

  const text = formatDispatchPackingList({
    targetDate: "2026-12-19",
    rows,
    products: ALL_PRODUCTS,
  });

  assert.match(text, /Daily Dispatch · 19 Dec/);
  assert.match(text, /Total to pack/);
  assert.match(text, /- Puranpoli: 15 pkt/);
  assert.match(text, /- Telpoli: 2 pkt/);
  assert.match(text, /- Theple: 4 pkt/);
  assert.match(text, /- Anand Sweets \(Cash\): 10 pkt Puranpoli · ₹350/);
  assert.match(text, /- Hanuman Corner \(UPI\): 2 pkt Telpoli · ₹60/);
  assert.match(
    text,
    /- Suruchi Sweets \(Udhari\): 5 pkt Puranpoli · 4 pkt Theple · ₹275/
  );
  assert.equal(text.includes("Idle Shop"), false);
  assert.match(text, /Grand total: ₹685/);
  assert.match(text, /Cash ₹350 · UPI ₹60 · Udhari ₹275/);
});
