import assert from "node:assert/strict";
import test from "node:test";
import { computeProductSalesBreakdown } from "@/lib/product-analytics";
import { createEmptyStore } from "@/lib/storage";
import type {
  DayRecord,
  LedgerEntry,
  LedgerStore,
  UdhariOrder,
} from "@/types/ledger";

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

test("no double counting: Udhari order + linked Cashbook payment counts once, delivery excluded", () => {
  const store: LedgerStore = {
    ...createEmptyStore(),
    days: {
      "2026-12-10": makeDay("2026-12-10", [
        {
          id: "pay-entry",
          type: "income",
          party: "Anand Sweets",
          amount: 410,
          mode: "cash",
          udhariPaymentId: "up-1",
          // Even if a stale line item sneaks in, a linked payment is ignored.
          items: [
            {
              productId: "puranpoli",
              productName: "Puranpoli",
              quantity: 10,
              unit: "pkt",
              piecesPerPacket: 2,
              unitRate: 36,
              amount: 360,
            },
          ],
          createdAt: "2026-12-10T10:00:00.000Z",
        },
      ]),
    },
    udhariOrders: [
      {
        id: "order-1",
        date: "2026-12-05",
        customer: "Anand Sweets",
        productId: "puranpoli",
        productName: "Puranpoli",
        quantity: 10,
        unit: "pkt",
        piecesPerPacket: 2,
        unitRate: 36,
        deliveryCharge: 50,
        amount: 410,
        createdAt: "2026-12-05T10:00:00.000Z",
      },
    ],
  };

  const all = computeProductSalesBreakdown({
    store,
    startDate: "2026-12-01",
    endDate: "2026-12-31",
    scope: "all",
    channelFilter: "all",
  });

  assert.equal(all.rows.length, 1);
  const row = all.rows[0];
  assert.equal(row.productId, "puranpoli");
  assert.equal(row.productName, "Puranpoli");
  assert.equal(row.marathiName, "पुरणपोळी");
  assert.equal(row.pktQty, 10);
  assert.equal(row.pktPieces, 20);
  assert.equal(row.pcQty, 0);
  assert.equal(row.kgQty, 0);
  assert.equal(row.totalPieces, 20);
  assert.equal(row.quantityLabel, "10 pkt (20 pcs)");
  assert.equal(row.cashUpiRevenue, 0);
  assert.equal(row.udhariRevenue, 360);
  assert.equal(row.totalRevenue, 360);
  assert.equal(row.sharePercent, 100);
  assert.equal(row.entryCount, 1);
  assert.equal(all.trackedSalesAmount, 360);
  assert.equal(all.totalEligibleSales, 360);
  assert.equal(all.untrackedSalesAmount, 0);
  assert.equal(all.coveragePercent, 100);

  // Cash/UPI scopes exclude Udhari orders and linked Udhari payments.
  const cashOnly = computeProductSalesBreakdown({
    store,
    startDate: "2026-12-01",
    endDate: "2026-12-31",
    scope: "cash",
    channelFilter: "all",
  });
  assert.equal(cashOnly.rows.length, 0);
  assert.equal(cashOnly.totalEligibleSales, 0);
  assert.equal(cashOnly.coveragePercent, null);
});

test("mixed units, cash round-off, coverage, scope and channel filters", () => {
  // Store A: mixed pkt + pc units and items sum (₹365) vs cash amount (₹360).
  const storeA: LedgerStore = {
    ...createEmptyStore(),
    days: {
      "2026-12-03": makeDay("2026-12-03", [
        {
          id: "sale-mixed",
          type: "income",
          party: "Anand Sweets",
          amount: 360,
          mode: "cash",
          items: [
            {
              productId: "puranpoli",
              productName: "Puranpoli",
              quantity: 10,
              unit: "pkt",
              piecesPerPacket: 2,
              unitRate: 36,
              amount: 360,
            },
            {
              productId: "puranpoli",
              productName: "Puranpoli",
              quantity: 4,
              unit: "pc",
              unitRate: 1.25,
              amount: 5,
            },
          ],
          createdAt: "2026-12-03T10:00:00.000Z",
        },
        {
          id: "sale-untracked",
          type: "income",
          party: "Hanuman Corner",
          amount: 40,
          mode: "cash",
          createdAt: "2026-12-03T11:00:00.000Z",
        },
      ]),
    },
  };

  const mixed = computeProductSalesBreakdown({
    store: storeA,
    startDate: "2026-12-01",
    endDate: "2026-12-31",
    scope: "all",
    channelFilter: "all",
  });

  assert.equal(mixed.rows.length, 1);
  const row = mixed.rows[0];
  assert.equal(row.pktQty, 10);
  assert.equal(row.pktPieces, 20);
  assert.equal(row.pcQty, 4);
  assert.equal(row.totalPieces, 24);
  assert.equal(row.quantityLabel, "10 pkt + 4 pcs (24 pcs)");
  assert.equal(row.cashUpiRevenue, 365);
  assert.equal(row.totalRevenue, 365);
  assert.equal(row.entryCount, 1);
  // Cashbook truth untouched: entry amount is still ₹360.
  assert.equal(
    storeA.days["2026-12-03"].entries[0].amount,
    360
  );
  // Coverage tracks actual Cashbook amount (360) vs eligible (360 + 40).
  assert.equal(mixed.trackedSalesAmount, 360);
  assert.equal(mixed.totalEligibleSales, 400);
  assert.equal(mixed.untrackedSalesAmount, 40);
  assert.equal(mixed.coveragePercent, 90);

  // Store B: scope/channel filters + range boundaries + sorting.
  const orders: UdhariOrder[] = [
    {
      id: "order-telpoli",
      date: "2026-12-05",
      customer: "Hanuman Corner",
      productId: "telpoli",
      productName: "Telpoli",
      quantity: 2,
      unit: "pkt",
      piecesPerPacket: 2,
      unitRate: 30,
      amount: 60,
      createdAt: "2026-12-05T10:00:00.000Z",
    },
  ];
  const storeB: LedgerStore = {
    ...createEmptyStore(),
    days: {
      "2026-11-30": makeDay("2026-11-30", [
        {
          id: "out-of-range",
          type: "income",
          party: "Anand Sweets",
          amount: 999,
          mode: "cash",
          items: [
            {
              productId: "puranpoli",
              productName: "Puranpoli",
              quantity: 99,
              unit: "pkt",
              unitRate: 10,
              amount: 990,
            },
          ],
          createdAt: "2026-11-30T10:00:00.000Z",
        },
      ]),
      "2026-12-04": makeDay("2026-12-04", [
        {
          id: "wholesale-cash",
          type: "income",
          party: "Anand Sweets",
          amount: 360,
          mode: "cash",
          items: [
            {
              productId: "puranpoli",
              productName: "Puranpoli",
              quantity: 10,
              unit: "pkt",
              piecesPerPacket: 2,
              unitRate: 36,
              amount: 360,
            },
          ],
          createdAt: "2026-12-04T10:00:00.000Z",
        },
        {
          id: "direct-upi",
          type: "income",
          party: "Counter",
          amount: 80,
          mode: "upi",
          items: [
            {
              productId: "telpoli",
              productName: "Telpoli",
              quantity: 4,
              unit: "pkt",
              piecesPerPacket: 2,
              unitRate: 20,
              amount: 80,
            },
          ],
          createdAt: "2026-12-04T11:00:00.000Z",
        },
      ]),
    },
    udhariOrders: orders,
  };

  const cash = computeProductSalesBreakdown({
    store: storeB,
    startDate: "2026-12-01",
    endDate: "2026-12-31",
    scope: "cash",
    channelFilter: "all",
  });
  assert.equal(cash.rows.length, 1);
  assert.equal(cash.rows[0].productName, "Puranpoli");
  assert.equal(cash.rows[0].cashUpiRevenue, 360);
  assert.equal(cash.rows[0].udhariRevenue, 0);
  assert.equal(cash.totalEligibleSales, 360);
  assert.equal(cash.coveragePercent, 100);

  const upi = computeProductSalesBreakdown({
    store: storeB,
    startDate: "2026-12-01",
    endDate: "2026-12-31",
    scope: "upi",
    channelFilter: "all",
  });
  assert.equal(upi.rows.length, 1);
  assert.equal(upi.rows[0].productName, "Telpoli");
  assert.equal(upi.rows[0].cashUpiRevenue, 80);
  assert.equal(upi.rows[0].udhariRevenue, 0);
  assert.equal(upi.totalEligibleSales, 80);

  const wholesale = computeProductSalesBreakdown({
    store: storeB,
    startDate: "2026-12-01",
    endDate: "2026-12-31",
    scope: "all",
    channelFilter: "wholesale",
  });
  assert.equal(wholesale.rows.length, 2);
  const wholesalePuran = wholesale.rows.find(
    (r) => r.productName === "Puranpoli"
  );
  const wholesaleTel = wholesale.rows.find((r) => r.productName === "Telpoli");
  assert.ok(wholesalePuran && wholesaleTel);
  assert.equal(wholesalePuran.cashUpiRevenue, 360);
  assert.equal(wholesaleTel.cashUpiRevenue, 0);
  assert.equal(wholesaleTel.udhariRevenue, 60);
  assert.equal(wholesale.totalEligibleSales, 420);
  assert.equal(wholesale.coveragePercent, 100);

  const direct = computeProductSalesBreakdown({
    store: storeB,
    startDate: "2026-12-01",
    endDate: "2026-12-31",
    scope: "all",
    channelFilter: "direct",
  });
  assert.equal(direct.rows.length, 1);
  assert.equal(direct.rows[0].productName, "Telpoli");
  assert.equal(direct.rows[0].cashUpiRevenue, 80);
  assert.equal(direct.rows[0].udhariRevenue, 0);
  assert.equal(direct.totalEligibleSales, 80);

  const all = computeProductSalesBreakdown({
    store: storeB,
    startDate: "2026-12-01",
    endDate: "2026-12-31",
    scope: "all",
    channelFilter: "all",
  });
  // Sorted by totalRevenue desc.
  assert.deepEqual(
    all.rows.map((r) => r.productName),
    ["Puranpoli", "Telpoli"]
  );
  assert.equal(all.rows[0].totalRevenue, 360);
  assert.equal(all.rows[0].sharePercent, 72);
  assert.equal(all.rows[1].cashUpiRevenue, 80);
  assert.equal(all.rows[1].udhariRevenue, 60);
  assert.equal(all.rows[1].totalRevenue, 140);
  assert.equal(all.rows[1].sharePercent, 28);
  assert.equal(all.totalEligibleSales, 500);
  assert.equal(all.trackedSalesAmount, 500);
  assert.equal(all.coveragePercent, 100);
});
