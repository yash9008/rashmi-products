import assert from "node:assert/strict";
import test from "node:test";
import {
  formatSaleLineItemSummary,
  normalizePartyRates,
  normalizeProductKey,
  normalizeSaleLineItems,
  renamePartyRatesKey,
  resolvePartyProductRate,
  sanitizeSaleLineItemsForEntry,
  setPartyProductRate,
  setPartyRatesForItems,
  sumSaleLineItems,
} from "@/lib/party-rates";
import { createEmptyStore, normalizeStore } from "@/lib/storage";
import type {
  DayRecord,
  ProductItem,
  SaleLineItem,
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

function makeDay(
  date: string,
  entries: DayRecord["entries"]
): DayRecord {
  return {
    date,
    entries,
    openingCashOverride: null,
    cashAdded: 0,
    cashDeposited: 0,
    actualCashCount: null,
  };
}

test("rate precedence: saved beats history beats catalog default; tie-break (date, createdAt) desc", () => {
  const days: Record<string, DayRecord> = {
    "2026-12-01": makeDay("2026-12-01", [
      {
        id: "e-dec1",
        type: "income",
        party: "Anand Sweets",
        amount: 340,
        mode: "cash",
        items: [
          {
            productId: "puranpoli",
            productName: "Puranpoli",
            quantity: 10,
            unit: "pkt",
            piecesPerPacket: 2,
            unitRate: 34,
            amount: 340,
          },
        ],
        createdAt: "2026-12-01T10:00:00.000Z",
      },
    ]),
    "2026-12-05": makeDay("2026-12-05", [
      {
        id: "e-dec5",
        type: "income",
        party: "Anand Sweets",
        amount: 355,
        mode: "cash",
        items: [
          {
            productId: "puranpoli",
            productName: "Puranpoli",
            quantity: 10,
            unit: "pkt",
            piecesPerPacket: 2,
            unitRate: 35.5,
            amount: 355,
          },
        ],
        createdAt: "2026-12-05T12:00:00.000Z",
      },
    ]),
    // Udhari-linked entry must never feed rate history.
    "2026-12-09": makeDay("2026-12-09", [
      {
        id: "e-udhari",
        type: "income",
        party: "Anand Sweets",
        amount: 990,
        mode: "cash",
        udhariPaymentId: "pay-1",
        items: [
          {
            productId: "puranpoli",
            productName: "Puranpoli",
            quantity: 10,
            unit: "pkt",
            unitRate: 99,
            amount: 990,
          },
        ],
        createdAt: "2026-12-09T12:00:00.000Z",
      },
    ]),
  };

  const udhariOrders: UdhariOrder[] = [
    {
      id: "u-dec4",
      date: "2026-12-04",
      customer: "Anand Sweets",
      productId: "puranpoli",
      productName: "Puranpoli",
      quantity: 10,
      unit: "pkt",
      piecesPerPacket: 2,
      unitRate: 37.5,
      amount: 375,
      createdAt: "2026-12-04T09:00:00.000Z",
    },
    {
      // Same date as the Dec 5 Cashbook entry, shorter createdAt -> loses tie.
      id: "u-dec5",
      date: "2026-12-05",
      customer: "Anand Sweets",
      productId: "puranpoli",
      productName: "Puranpoli",
      quantity: 10,
      unit: "pkt",
      piecesPerPacket: 2,
      unitRate: 36,
      amount: 360,
      createdAt: "2026-12-05T09:00:00.000Z",
    },
  ];

  // History beats catalog default; same-date tie broken by createdAt desc.
  assert.deepEqual(
    resolvePartyProductRate({
      party: "Anand Sweets",
      product: puranpoli,
      unit: "pkt",
      days,
      udhariOrders,
    }),
    { rate: 35.5, source: "history" }
  );

  // A newer Udhari order (later date) becomes the historical winner.
  const newerOrder: UdhariOrder = {
    ...udhariOrders[0],
    id: "u-dec8",
    date: "2026-12-08",
    unitRate: 38,
    createdAt: "2026-12-08T09:00:00.000Z",
  };
  assert.deepEqual(
    resolvePartyProductRate({
      party: "Anand Sweets",
      product: puranpoli,
      unit: "pkt",
      days,
      udhariOrders: [...udhariOrders, newerOrder],
    }),
    { rate: 38, source: "history" }
  );

  // Saved rate card beats history.
  const saved = setPartyProductRate(
    undefined,
    "Anand Sweets",
    normalizeProductKey("puranpoli", "Puranpoli"),
    "pkt",
    40
  );
  assert.deepEqual(
    resolvePartyProductRate({
      party: "Anand Sweets",
      product: puranpoli,
      unit: "pkt",
      partyRates: saved,
      days,
      udhariOrders: [...udhariOrders, newerOrder],
    }),
    { rate: 40, source: "saved" }
  );

  // No saved/history entry for this unit/party -> catalog default, then none.
  assert.deepEqual(
    resolvePartyProductRate({
      party: "New Buyer",
      product: puranpoli,
      unit: "pkt",
      days,
      udhariOrders,
    }),
    { rate: 35, source: "default" }
  );
  assert.deepEqual(
    resolvePartyProductRate({
      party: "New Buyer",
      product: puranpoli,
      unit: "kg",
      days,
      udhariOrders,
    }),
    { rate: undefined, source: "none" }
  );
});

test("renamePartyRatesKey moves rates without clobbering existing target rates", () => {
  let rates = setPartyRatesForItems(undefined, "Anand Sweets", [
    {
      productId: "puranpoli",
      productName: "Puranpoli",
      quantity: 1,
      unit: "pkt",
      unitRate: 40,
      amount: 40,
    },
    {
      productId: "telpoli",
      productName: "Telpoli",
      quantity: 1,
      unit: "pkt",
      unitRate: 30,
      amount: 30,
    },
  ]);
  rates = setPartyProductRate(rates, "Anand Sweets", "puranpoli", "pc", 21);
  rates = setPartyProductRate(rates, "New Shop", "puranpoli", "pkt", 38);
  rates = setPartyProductRate(rates, "New Shop", "theple", "pkt", 25);

  const beforeOld = rates["anand sweets"].puranpoli.pkt;
  const renamed = renamePartyRatesKey(rates, "Anand Sweets", "  New Shop ");

  // Immutable: original map untouched.
  assert.equal(rates["anand sweets"].puranpoli.pkt, beforeOld);

  assert.equal(renamed["anand sweets"], undefined);
  assert.deepEqual(renamed["new shop"], {
    puranpoli: { pkt: 38, pc: 21 }, // target pkt wins; old pc carried
    telpoli: { pkt: 30 },
    theple: { pkt: 25 },
  });
});

test("setPartyProductRate and normalizePartyRates prune empty/invalid entries", () => {
  let rates = setPartyProductRate(
    undefined,
    "Anand Sweets",
    "puranpoli",
    "pkt",
    36
  );
  assert.deepEqual(rates, { "anand sweets": { puranpoli: { pkt: 36 } } });

  rates = setPartyProductRate(rates, "Anand Sweets", "puranpoli", "pkt", 0);
  assert.deepEqual(rates, {});

  rates = setPartyProductRate(rates, "Anand Sweets", "puranpoli", "pkt", 36);
  rates = setPartyProductRate(rates, "Anand Sweets", "puranpoli", "pkt", undefined);
  assert.deepEqual(rates, {});

  assert.deepEqual(
    normalizePartyRates({
      "  Anand Sweets  ": {
        " Puranpoli ": { pkt: 36.004, pc: 0, kg: -5, invalid: 20 },
        "   ": { pkt: 10 },
        Telpoli: { pkt: 30 },
      },
      "   ": { puranpoli: { pkt: 10 } },
    }),
    {
      "anand sweets": {
        puranpoli: { pkt: 36 },
        telpoli: { pkt: 30 },
      },
    }
  );
});

test("line item sanitization: paise rounding, float cleanup, rejects invalid rows", () => {
  assert.equal(normalizeSaleLineItems(undefined), undefined);
  assert.equal(normalizeSaleLineItems(null), undefined);
  assert.equal(normalizeSaleLineItems("not-an-array"), undefined);
  assert.deepEqual(normalizeSaleLineItems([]), []);

  // 1.5 kg @ ₹233.33 -> 349.995 rounds to ₹350.00
  const kg = normalizeSaleLineItems([
    { productName: "Shakarpali", quantity: 1.5, unit: "kg", unitRate: 233.33 },
  ]);
  assert.deepEqual(kg, [
    {
      productName: "Shakarpali",
      quantity: 1.5,
      unit: "kg",
      unitRate: 233.33,
      amount: 350,
    },
  ]);

  // 0.1 + 0.2 floating drift is cleaned to 0.3
  const floatClean = normalizeSaleLineItems([
    { productName: "Shakarpali", quantity: 0.1 + 0.2, unit: "kg", unitRate: 100 },
  ]);
  assert.equal(floatClean?.[0].quantity, 0.3);
  assert.equal(floatClean?.[0].amount, 30);

  const paise = normalizeSaleLineItems([
    { productName: "Ladu", quantity: 1, unit: "pc", unitRate: 0.1 + 0.2 },
  ]);
  assert.equal(paise?.[0].unitRate, 0.3);
  assert.equal(paise?.[0].amount, 0.3);

  assert.equal(
    sumSaleLineItems([
      { productName: "A", quantity: 1, unit: "pc", unitRate: 0.1, amount: 0.1 },
      { productName: "B", quantity: 1, unit: "pc", unitRate: 0.2, amount: 0.2 },
    ]),
    0.3
  );

  const mixed = normalizeSaleLineItems([
    { productName: "Puranpoli", quantity: 0, unit: "pkt", unitRate: 36 },
    { productName: "Puranpoli", quantity: -2, unit: "pkt", unitRate: 36 },
    { productName: "Puranpoli", quantity: Number.NaN, unit: "pkt", unitRate: 36 },
    { productName: "Puranpoli", quantity: 2, unit: "pkt", unitRate: -1 },
    { productName: "   ", quantity: 2, unit: "pkt", unitRate: 36 },
    { productName: "Puranpoli", quantity: 2, unit: "dozen", unitRate: 36 },
    {
      productName: "Puranpoli",
      quantity: 5,
      unit: "pkt",
      unitRate: 36,
      piecesPerPacket: 2,
    },
  ]);
  assert.equal(mixed?.length, 1);
  assert.deepEqual(mixed?.[0], {
    productName: "Puranpoli",
    quantity: 5,
    unit: "pkt",
    piecesPerPacket: 2,
    unitRate: 36,
    amount: 180,
  });
});

test("sanitizeSaleLineItemsForEntry strips items from expense and Udhari-linked entries", () => {
  const valid: SaleLineItem[] = [
    {
      productId: "puranpoli",
      productName: "Puranpoli",
      quantity: 5,
      unit: "pkt",
      piecesPerPacket: 2,
      unitRate: 36,
      amount: 180,
    },
  ];

  assert.equal(sanitizeSaleLineItemsForEntry(valid, "expense"), undefined);
  assert.equal(
    sanitizeSaleLineItemsForEntry(valid, "income", "pay-1"),
    undefined
  );
  assert.equal(sanitizeSaleLineItemsForEntry([], "income"), undefined);
  assert.equal(sanitizeSaleLineItemsForEntry(valid, "income")?.length, 1);

  const rawStore = {
    ...createEmptyStore(),
    days: {
      "2026-12-01": {
        date: "2026-12-01",
        openingCashOverride: null,
        cashAdded: 0,
        cashDeposited: 0,
        actualCashCount: null,
        entries: [
          {
            id: "sale",
            type: "income",
            party: "Anand Sweets",
            amount: 180,
            mode: "cash",
            items: valid,
            createdAt: "2026-12-01T10:00:00.000Z",
          },
          {
            id: "exp",
            type: "expense",
            party: "डाल",
            amount: 100,
            mode: "cash",
            items: valid,
            createdAt: "2026-12-01T10:01:00.000Z",
          },
          {
            id: "udhari-pay",
            type: "income",
            party: "Anand Sweets",
            amount: 180,
            mode: "cash",
            udhariPaymentId: "pay-1",
            items: valid,
            createdAt: "2026-12-01T10:02:00.000Z",
          },
        ],
      },
    },
  };

  const normalized = normalizeStore(rawStore);
  assert.ok(normalized);
  const entries = normalized.days["2026-12-01"].entries;
  const sale = entries.find((e) => e.id === "sale");
  const exp = entries.find((e) => e.id === "exp");
  const udhariPay = entries.find((e) => e.id === "udhari-pay");
  assert.ok(sale && exp && udhariPay);
  assert.deepEqual(sale.items, valid);
  assert.equal("items" in exp, false);
  assert.equal("items" in udhariPay, false);
});

test("normalizeStore preserves partyRates and collection helpers format summaries", () => {
  const normalized = normalizeStore({
    ...createEmptyStore(),
    partyRates: {
      " Anand Sweets ": {
        Puranpoli: { pkt: 36, pc: 0, kg: -5 },
        invalid: {},
      },
    },
  });
  assert.ok(normalized);
  assert.deepEqual(normalized.partyRates, {
    "anand sweets": { puranpoli: { pkt: 36 } },
  });

  assert.equal(
    formatSaleLineItemSummary([
      {
        productName: "Puranpoli",
        quantity: 10,
        unit: "pkt",
        unitRate: 36,
        amount: 360,
      },
      {
        productName: "Telpoli",
        quantity: 5,
        unit: "pkt",
        unitRate: 30,
        amount: 150,
      },
    ]),
    "10 pkt Puranpoli · 5 pkt Telpoli"
  );
  assert.equal(formatSaleLineItemSummary(undefined), "");
});

test("2-tier default rates: Counter Direct default beats stale history; VIP saved override wins; Direct falls back to Shop", () => {
  const telpoli: ProductItem = {
    id: "telpoli",
    name: "Telpoli",
    defaultUnit: "pkt",
    allowedUnits: ["pkt", "pc"],
    defaultPacketRate: 60,
    directPacketRate: 70,
  };
  // Stale Counter row logged at the old wholesale rate of ₹60.
  const days: Record<string, DayRecord> = {
    "2026-12-01": makeDay("2026-12-01", [
      {
        id: "e-counter",
        type: "income",
        party: "Counter",
        amount: 600,
        mode: "cash",
        items: [
          {
            productId: "telpoli",
            productName: "Telpoli",
            quantity: 10,
            unit: "pkt",
            unitRate: 60,
            amount: 600,
          },
        ],
        createdAt: "2026-12-01T10:00:00.000Z",
      },
    ]),
  };

  // Counter (Direct) resolves to the Direct default (₹70), not stale ₹60 history.
  assert.deepEqual(
    resolvePartyProductRate({
      party: "Counter",
      product: telpoli,
      unit: "pkt",
      channel: "direct",
      partyRates: {},
      days,
    }),
    { rate: 70, source: "default" }
  );

  // Omitted channel defaults to wholesale → history still used for Counter.
  assert.deepEqual(
    resolvePartyProductRate({
      party: "Counter",
      product: telpoli,
      unit: "pkt",
      days,
    }),
    { rate: 60, source: "history" }
  );

  // Anand Sweets (Shop) VIP saved override ₹55 beats both catalog defaults.
  assert.deepEqual(
    resolvePartyProductRate({
      party: "Anand Sweets",
      product: telpoli,
      unit: "pkt",
      channel: "wholesale",
      partyRates: { "anand sweets": { telpoli: { pkt: 55 } } },
    }),
    { rate: 55, source: "saved" }
  );
  // Saved override wins even on the Direct channel.
  assert.deepEqual(
    resolvePartyProductRate({
      party: "Anand Sweets",
      product: telpoli,
      unit: "pkt",
      channel: "direct",
      partyRates: { "anand sweets": { telpoli: { pkt: 55 } } },
    }),
    { rate: 55, source: "saved" }
  );

  // Named Direct buyer with no history and no saved rate → directPacketRate ₹70.
  assert.deepEqual(
    resolvePartyProductRate({
      party: "Random Buyer",
      product: telpoli,
      unit: "pkt",
      channel: "direct",
      days,
    }),
    { rate: 70, source: "default" }
  );

  // Direct buyer falls back to the Shop default when direct*Rate is unset.
  const noDirect: ProductItem = { ...telpoli, directPacketRate: undefined };
  assert.deepEqual(
    resolvePartyProductRate({
      party: "Random Buyer",
      product: noDirect,
      unit: "pkt",
      channel: "direct",
      days,
    }),
    { rate: 60, source: "default" }
  );

  // Shop buyer never picks up the Direct tier default.
  assert.deepEqual(
    resolvePartyProductRate({
      party: "Anand Sweets",
      product: telpoli,
      unit: "pkt",
      channel: "wholesale",
      days,
    }),
    { rate: 60, source: "default" }
  );
  // Piece unit with unset directPieceRate also falls back to Shop default.
  const withPiece: ProductItem = {
    ...telpoli,
    defaultPieceRate: 32,
    directPieceRate: 40,
  };
  assert.deepEqual(
    resolvePartyProductRate({
      party: "Random Buyer",
      product: withPiece,
      unit: "pc",
      channel: "direct",
    }),
    { rate: 40, source: "default" }
  );
  assert.deepEqual(
    resolvePartyProductRate({
      party: "Random Buyer",
      product: withPiece,
      unit: "pc",
      channel: "direct",
      partyRates: { "random buyer": { telpoli: { pc: 45 } } },
    }),
    { rate: 45, source: "saved" }
  );
});
