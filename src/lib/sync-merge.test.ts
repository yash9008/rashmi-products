import assert from "node:assert/strict";
import test from "node:test";
import { createEmptyStore, normalizeStore } from "@/lib/storage";
import { dbToEntryRow } from "@/lib/server/supabase";
import {
  applySyncOperationToStore,
  coalesceOutbox,
  mergeSyncPullIntoStore,
  storeToSyncRows,
} from "@/lib/sync-merge";
import type {
  LedgerEntry,
  LedgerStore,
  PreOrder,
  SaleLineItem,
  UdhariOrder,
  UdhariPayment,
} from "@/types/ledger";
import type {
  SyncOperation,
  SyncPreOrderRow,
  SyncPullResponse,
  SyncSettingsRow,
  SyncUdhariOrderRow,
  SyncUdhariPaymentRow,
} from "@/types/sync";

function makeStore(
  partyChannels?: Record<string, "wholesale" | "direct">
): LedgerStore {
  const store = createEmptyStore();
  return partyChannels ? { ...store, partyChannels } : store;
}

function makeSettings(overrides: Partial<SyncSettingsRow> = {}): SyncSettingsRow {
  return {
    cashBoxMode: "continuous",
    knownIncomeParties: [],
    knownExpenseLabels: [],
    knownUdhariCustomers: [],
    updatedAt: "2026-12-10T10:00:00.000Z",
    clientUpdatedAt: 1000,
    ...overrides,
  };
}

function makePull(
  settings: SyncSettingsRow | null,
  mode: "full" | "delta" = "delta"
): SyncPullResponse {
  return {
    backend: "local",
    mode,
    cursor: settings?.updatedAt ?? "2026-12-10T10:00:00.000Z",
    changes: {
      ledgerEntries: [],
      dayReconciliations: [],
      products: [],
      udhariOrders: [],
      udhariPayments: [],
      settings,
    },
  };
}

function settingsOp(
  overrides: Partial<Extract<SyncOperation, { kind: "update_settings" }>> = {}
): Extract<SyncOperation, { kind: "update_settings" }> {
  return {
    kind: "update_settings",
    opId: "op-1",
    clientTs: 2000,
    ...overrides,
  };
}

test("3a: an older client's update_settings (no partyChannels) never wipes the map", () => {
  const store = makeStore({ mai: "direct", tatke: "wholesale" });
  const next = applySyncOperationToStore(
    store,
    settingsOp({ cashBoxMode: "monthly-reset" })
  );
  assert.deepEqual(next.partyChannels, { mai: "direct", tatke: "wholesale" });
  assert.equal(next.cashBoxMode, "monthly-reset");
});

test("3b: branch is preserved byte-for-byte when the op omits the field", () => {
  const store = makeStore({ mai: "direct" });
  const next = applySyncOperationToStore(
    store,
    settingsOp({ knownIncomeParties: ["दादा"] })
  );
  assert.equal(next.partyChannels, store.partyChannels, "same object reference");
});

test("3c: an explicit map replaces the previous one (LWW per settings op)", () => {
  const store = makeStore({ mai: "direct", tatke: "direct" });
  const next = applySyncOperationToStore(
    store,
    settingsOp({ partyChannels: { mai: "wholesale" } })
  );
  assert.deepEqual(next.partyChannels, { mai: "wholesale" });
});

test("3d: delta pull settings without partyChannels keeps local overrides", () => {
  const store = makeStore({ mai: "direct" });
  const merged = mergeSyncPullIntoStore(
    store,
    makePull(makeSettings({ knownIncomeParties: ["दादा"], clientUpdatedAt: 5000 })),
    []
  );
  assert.deepEqual(merged.partyChannels, { mai: "direct" });
  assert.ok(merged.knownIncomeParties.includes("दादा"));
});

test("3e: delta pull settings with partyChannels wins over local (newer LWW row)", () => {
  const store = makeStore({ mai: "direct" });
  const merged = mergeSyncPullIntoStore(
    store,
    makePull(
      makeSettings({ partyChannels: { tatke: "direct" }, clientUpdatedAt: 5000 })
    ),
    []
  );
  assert.deepEqual(merged.partyChannels, { tatke: "direct" });
});

test("3f: full pull carries the server map; absent map leaves none behind", () => {
  const remote = mergeSyncPullIntoStore(
    null,
    makePull(
      makeSettings({ partyChannels: { mai: "direct" }, clientUpdatedAt: 7000 }),
      "full"
    ),
    []
  );
  assert.deepEqual(remote.partyChannels, { mai: "direct" });

  const legacy = mergeSyncPullIntoStore(
    null,
    makePull(makeSettings({ clientUpdatedAt: 7000 }), "full"),
    []
  );
  assert.equal(legacy.partyChannels, undefined);
});

test("3g: pending offline channel flip survives a pull that has no channels", () => {
  const store = makeStore({ mai: "direct" });
  const merged = mergeSyncPullIntoStore(
    store,
    makePull(makeSettings({ clientUpdatedAt: 9000 })),
    [settingsOp({ clientTs: 9500, partyChannels: { tatke: "direct" } })]
  );
  assert.deepEqual(merged.partyChannels, { tatke: "direct" });
});

test("3h: coalesceOutbox merges consecutive offline toggles without dropping earlier flips", () => {
  let outbox: SyncOperation[] = [];
  outbox = coalesceOutbox(
    outbox,
    settingsOp({ opId: "a", clientTs: 1000, partyChannels: { mai: "direct" } })
  );
  outbox = coalesceOutbox(
    outbox,
    settingsOp({ opId: "b", clientTs: 1001, partyChannels: { tatke: "direct" } })
  );
  assert.equal(outbox.length, 1);
  const merged = outbox[0] as Extract<SyncOperation, { kind: "update_settings" }>;
  assert.equal(merged.opId, "b");
  assert.equal(merged.clientTs, 1001);
  assert.deepEqual(merged.partyChannels, { mai: "direct", tatke: "direct" });

  // Re-flipping an already queued party keeps the newest value for that key
  // and preserves the untouched one.
  outbox = coalesceOutbox(
    outbox,
    settingsOp({ opId: "c", clientTs: 1002, partyChannels: { mai: "wholesale" } })
  );
  const flipped = outbox[0] as Extract<SyncOperation, { kind: "update_settings" }>;
  assert.deepEqual(flipped.partyChannels, {
    mai: "wholesale",
    tatke: "direct",
  });

  // Replaying the coalesced op lands exactly those overrides.
  const applied = applySyncOperationToStore(
    makeStore({ carnival: "direct" }),
    flipped
  );
  assert.deepEqual(applied.partyChannels, {
    mai: "wholesale",
    tatke: "direct",
  });
});

test("3i: coalescing an op that omits partyChannels keeps the queued map", () => {
  let outbox: SyncOperation[] = [
    settingsOp({ opId: "a", clientTs: 1000, partyChannels: { mai: "direct" } }),
  ];
  outbox = coalesceOutbox(
    outbox,
    settingsOp({ opId: "b", clientTs: 1001, cashBoxMode: "daily-zero" })
  );
  assert.equal(outbox.length, 1);
  const merged = outbox[0] as Extract<SyncOperation, { kind: "update_settings" }>;
  assert.equal(merged.cashBoxMode, "daily-zero");
  assert.deepEqual(merged.partyChannels, { mai: "direct" });
});

test("3j: storeToSyncRows forwards the map, and omits it when empty", () => {
  const withChannels = storeToSyncRows(makeStore({ mai: "direct" }));
  assert.deepEqual(withChannels.settings?.partyChannels, { mai: "direct" });

  const plain = storeToSyncRows(makeStore());
  assert.equal(plain.settings?.partyChannels, undefined);
});

// --- Per-customer Udhari "Bill sent till" cutoff sync ----------------------

const cutoffFixture = {
  date: "2026-12-07",
  createdAt: "2026-12-07T09:00:00.000Z",
};

test("bill cutoff sync 1: delta pull omitting udhariBillCutoffs preserves local cutoffs", () => {
  const store: LedgerStore = {
    ...createEmptyStore(),
    udhariBillCutoffs: { khedekar: cutoffFixture },
  };
  const merged = mergeSyncPullIntoStore(
    store,
    makePull(
      makeSettings({ knownIncomeParties: ["दादा"], clientUpdatedAt: 5000 })
    ),
    []
  );
  assert.deepEqual(merged.udhariBillCutoffs, { khedekar: cutoffFixture });
});

test("bill cutoff sync 2: delta pull with udhariBillCutoffs applies the remote map", () => {
  const store: LedgerStore = {
    ...createEmptyStore(),
    udhariBillCutoffs: { khedekar: cutoffFixture },
  };
  const remoteCutoff = {
    date: "2026-12-09",
    createdAt: "2026-12-09T11:00:00.000Z",
  };
  const merged = mergeSyncPullIntoStore(
    store,
    makePull(
      makeSettings({
        udhariBillCutoffs: { shahane: remoteCutoff },
        clientUpdatedAt: 5000,
      })
    ),
    []
  );
  assert.deepEqual(merged.udhariBillCutoffs, { shahane: remoteCutoff });
});

test("bill cutoff sync 3: coalescing set then clear does not resurrect the cutoff", () => {
  let outbox: SyncOperation[] = [];
  outbox = coalesceOutbox(
    outbox,
    settingsOp({
      opId: "a",
      clientTs: 1000,
      udhariBillCutoffs: { khedekar: cutoffFixture },
    })
  );
  outbox = coalesceOutbox(
    outbox,
    settingsOp({ opId: "b", clientTs: 1001, udhariBillCutoffs: {} })
  );
  assert.equal(outbox.length, 1);
  const merged = outbox[0] as Extract<SyncOperation, { kind: "update_settings" }>;
  assert.deepEqual(merged.udhariBillCutoffs, {});

  const applied = applySyncOperationToStore(
    { ...createEmptyStore(), udhariBillCutoffs: { khedekar: cutoffFixture } },
    merged
  );
  assert.equal(applied.udhariBillCutoffs?.khedekar, undefined);
  assert.deepEqual(applied.udhariBillCutoffs ?? {}, {});
});

test("bill cutoff sync 4: unrelated update_settings preserves queued cutoffs", () => {
  let outbox: SyncOperation[] = [
    settingsOp({
      opId: "a",
      clientTs: 1000,
      udhariBillCutoffs: { khedekar: cutoffFixture },
    }),
  ];
  outbox = coalesceOutbox(
    outbox,
    settingsOp({ opId: "b", clientTs: 1001, cashBoxMode: "daily-zero" })
  );
  const merged = outbox[0] as Extract<SyncOperation, { kind: "update_settings" }>;
  assert.equal(merged.cashBoxMode, "daily-zero");
  assert.deepEqual(merged.udhariBillCutoffs, { khedekar: cutoffFixture });
});

test("bill cutoff sync 5: settings rows forward cutoffs and explicit clears wipe local state", () => {
  const withCutoffs = createEmptyStore();
  withCutoffs.udhariBillCutoffs = { khedekar: cutoffFixture };
  assert.deepEqual(
    storeToSyncRows(withCutoffs).settings?.udhariBillCutoffs,
    { khedekar: cutoffFixture }
  );
  assert.equal(
    storeToSyncRows(createEmptyStore()).settings?.udhariBillCutoffs,
    undefined
  );

  const cleared = mergeSyncPullIntoStore(
    withCutoffs,
    makePull(
      makeSettings({ udhariBillCutoffs: {}, clientUpdatedAt: 5000 })
    ),
    []
  );
  assert.equal(Object.keys(cleared.udhariBillCutoffs ?? {}).length, 0);

  const full = mergeSyncPullIntoStore(
    null,
    makePull(
      makeSettings({
        udhariBillCutoffs: { shahane: cutoffFixture },
        clientUpdatedAt: 7000,
      }),
      "full"
    ),
    []
  );
  assert.deepEqual(full.udhariBillCutoffs, { shahane: cutoffFixture });
});

// --- Hybrid order-linked + FIFO Udhari payments sync/storage ---------------

function makePayment(overrides: Partial<UdhariPayment> = {}): UdhariPayment {
  return {
    id: "p1",
    date: "2026-12-10",
    customer: "Customer",
    amount: 1500,
    mode: "cash",
    orderId: "order-1",
    ledgerEntryId: "e1",
    createdAt: "2026-12-10T10:00:00.000Z",
    ...overrides,
  };
}

function makePaymentRow(
  overrides: Partial<SyncUdhariPaymentRow> = {}
): SyncUdhariPaymentRow {
  return {
    ...makePayment(),
    updatedAt: "2026-12-10T10:05:00.000Z",
    clientUpdatedAt: 5000,
    deletedAt: null,
    ...overrides,
  };
}

function makeEntry(id = "e1") {
  return {
    id,
    type: "income" as const,
    party: "Customer",
    note: "Udhari payment",
    amount: 1500,
    mode: "cash" as const,
    udhariPaymentId: "p1",
    createdAt: "2026-12-10T10:00:00.000Z",
  };
}

test("orderId sync 1: normalizeStore preserves trimmed orderId and omits blank/absent", () => {
  const raw = {
    ...createEmptyStore(),
    udhariPayments: [
      makePayment({ id: "p1", orderId: "  order-1  " }),
      makePayment({ id: "p2", orderId: "   " }),
      (() => {
        const p = makePayment({ id: "p3" });
        delete p.orderId;
        return p;
      })(),
    ],
  };
  const normalized = normalizeStore(raw);
  assert.ok(normalized);
  const byId = new Map(normalized.udhariPayments.map((p) => [p.id, p]));
  assert.equal(byId.get("p1")?.orderId, "order-1");
  assert.equal("orderId" in (byId.get("p2") ?? {}), false);
  assert.equal("orderId" in (byId.get("p3") ?? {}), false);
});

test("orderId sync 2: storeToSyncRows forwards orderId and omits it when absent", () => {
  const withoutOrderId = makePayment();
  delete withoutOrderId.orderId;
  const rowsWith = storeToSyncRows({
    ...createEmptyStore(),
    udhariPayments: [makePayment({ orderId: "order-1" })],
  });
  assert.equal(rowsWith.udhariPayments[0]?.orderId, "order-1");

  const rowsWithout = storeToSyncRows({
    ...createEmptyStore(),
    udhariPayments: [withoutOrderId],
  });
  assert.equal("orderId" in (rowsWithout.udhariPayments[0] ?? {}), false);
});

test("orderId sync 3: upsert_udhari_payment and linked-entry upsert preserve orderId on apply", () => {
  const withPayment = applySyncOperationToStore(createEmptyStore(), {
    kind: "upsert_udhari_payment",
    opId: "op-1",
    clientTs: 1000,
    payment: makePayment({ orderId: "order-1" }),
    linkedEntry: makeEntry("e1"),
  });
  assert.equal(withPayment.udhariPayments[0]?.orderId, "order-1");

  // Editing the linked Cashbook entry rewrites the payment without dropping orderId.
  const afterEdit = applySyncOperationToStore(withPayment, {
    kind: "upsert_entry",
    opId: "op-2",
    clientTs: 2000,
    date: "2026-12-10",
    entry: { ...makeEntry("e1"), amount: 1200 },
    linkedUdhariPayment: makePayment({ amount: 1200, orderId: "order-1" }),
  });
  assert.equal(afterEdit.udhariPayments[0]?.amount, 1200);
  assert.equal(afterEdit.udhariPayments[0]?.orderId, "order-1");
});

test("orderId sync 4: full and delta pulls preserve orderId through round-trips", () => {
  const row = makePaymentRow({ orderId: "order-1" });
  const pull: SyncPullResponse = {
    ...makePull(makeSettings({ clientUpdatedAt: 5000 }), "full"),
    changes: {
      ...makePull(makeSettings({ clientUpdatedAt: 5000 }), "full").changes,
      udhariPayments: [row],
    },
  };
  const full = mergeSyncPullIntoStore(null, pull, []);
  assert.equal(full.udhariPayments[0]?.orderId, "order-1");

  const delta = mergeSyncPullIntoStore(
    full,
    {
      ...makePull(makeSettings({ clientUpdatedAt: 6000 }), "delta"),
      changes: {
        ...makePull(makeSettings({ clientUpdatedAt: 6000 }), "delta").changes,
        udhariPayments: [
          makePaymentRow({
            note: "edited",
            orderId: "order-2",
            clientUpdatedAt: 6000,
            updatedAt: "2026-12-10T11:00:00.000Z",
          }),
        ],
      },
    },
    []
  );
  assert.equal(delta.udhariPayments[0]?.orderId, "order-2");
  assert.equal(delta.udhariPayments[0]?.note, "edited");
});

// --- kg unit + deliveryCharge sync/storage --------------------------------

function makeOrder(overrides: Partial<UdhariOrder> = {}): UdhariOrder {
  return {
    id: "o-kg",
    date: "2026-12-10",
    customer: "Customer",
    productName: "Shakarpali",
    quantity: 1.5,
    unit: "kg",
    unitRate: 333.33,
    deliveryCharge: 40,
    amount: 540,
    createdAt: "2026-12-10T10:00:00.000Z",
    ...overrides,
  };
}

function makeOrderRow(
  overrides: Partial<SyncUdhariOrderRow> = {}
): SyncUdhariOrderRow {
  return {
    ...makeOrder(),
    updatedAt: "2026-12-10T10:05:00.000Z",
    clientUpdatedAt: 5000,
    deletedAt: null,
    ...overrides,
  };
}

test("kg+delivery sync 1: push rows and full/delta pulls preserve unit kg and deliveryCharge", () => {
  const order = makeOrder();
  const pushed = storeToSyncRows({
    ...createEmptyStore(),
    udhariOrders: [order],
  });
  assert.equal(pushed.udhariOrders[0]?.unit, "kg");
  assert.equal(pushed.udhariOrders[0]?.deliveryCharge, 40);
  assert.equal(pushed.udhariOrders[0]?.quantity, 1.5);

  const fullPull = mergeSyncPullIntoStore(
    null,
    {
      ...makePull(makeSettings({ clientUpdatedAt: 5000 }), "full"),
      changes: {
        ...makePull(makeSettings({ clientUpdatedAt: 5000 }), "full").changes,
        udhariOrders: [makeOrderRow({ piecesPerPacket: 2 })],
      },
    },
    []
  );
  assert.equal(fullPull.udhariOrders[0]?.unit, "kg");
  assert.equal(fullPull.udhariOrders[0]?.deliveryCharge, 40);
  assert.equal(
    "piecesPerPacket" in (fullPull.udhariOrders[0] ?? {}),
    false,
    "kg order must not carry piecesPerPacket"
  );

  const deltaPull = mergeSyncPullIntoStore(
    fullPull,
    {
      ...makePull(makeSettings({ clientUpdatedAt: 6000 }), "delta"),
      changes: {
        ...makePull(makeSettings({ clientUpdatedAt: 6000 }), "delta").changes,
        udhariOrders: [
          makeOrderRow({
            quantity: 2.25,
            unitRate: 400,
            deliveryCharge: 60,
            amount: 960,
            clientUpdatedAt: 6000,
            updatedAt: "2026-12-10T11:00:00.000Z",
          }),
        ],
      },
    },
    []
  );
  assert.equal(deltaPull.udhariOrders[0]?.unit, "kg");
  assert.equal(deltaPull.udhariOrders[0]?.quantity, 2.25);
  assert.equal(deltaPull.udhariOrders[0]?.deliveryCharge, 60);
  assert.equal(deltaPull.udhariOrders[0]?.amount, 960);
});

test("kg+delivery sync 2: legacy order payload omitting deliveryCharge stays clean without clobbering newer fields", () => {
  const legacyOrder: UdhariOrder = {
    id: "legacy",
    date: "2026-12-09",
    customer: "Customer",
    productName: "Telpoli",
    quantity: 2,
    unit: "pkt",
    piecesPerPacket: 2,
    unitRate: 100,
    amount: 200,
    note: "morning",
    createdAt: "2026-12-09T10:00:00.000Z",
  };
  const legacyWithoutField: UdhariOrder = { ...legacyOrder };
  // Simulate a legacy JSON payload that predates deliveryCharge entirely.
  delete (legacyWithoutField as { deliveryCharge?: number }).deliveryCharge;

  const pushed = storeToSyncRows({
    ...createEmptyStore(),
    udhariOrders: [legacyWithoutField],
  });
  assert.equal(
    "deliveryCharge" in (pushed.udhariOrders[0] ?? {}),
    false,
    "legacy push row must not invent deliveryCharge"
  );
  assert.equal(pushed.udhariOrders[0]?.unit, "pkt");
  assert.equal(pushed.udhariOrders[0]?.piecesPerPacket, 2);

  // A store holding a newer kg order with delivery must not lose it when a
  // legacy order op/l row is replayed or pulled.
  const newerKg = makeOrder({ id: "newer-kg" });
  const withLegacy = applySyncOperationToStore(
    { ...createEmptyStore(), udhariOrders: [newerKg] },
    {
      kind: "upsert_udhari_order",
      opId: "op-legacy",
      clientTs: 4000,
      order: legacyWithoutField,
    }
  );
  const appliedLegacy = withLegacy.udhariOrders.find((o) => o.id === "legacy");
  const appliedNewer = withLegacy.udhariOrders.find((o) => o.id === "newer-kg");
  assert.ok(appliedLegacy);
  assert.equal("deliveryCharge" in appliedLegacy, false);
  assert.equal(appliedLegacy.note, "morning");
  assert.equal(appliedLegacy.unit, "pkt");
  assert.equal(appliedNewer?.unit, "kg");
  assert.equal(appliedNewer?.deliveryCharge, 40);

  // Delta pull with the legacy row updates only that row; the newer kg row
  // keeps its deliveryCharge and unit intact.
  const legacyRow = makeOrderRow({
    ...legacyOrder,
    updatedAt: "2026-12-11T10:00:00.000Z",
    clientUpdatedAt: 6000,
  });
  delete (legacyRow as { deliveryCharge?: number }).deliveryCharge;
  const merged = mergeSyncPullIntoStore(
    withLegacy,
    {
      ...makePull(makeSettings({ clientUpdatedAt: 6000 }), "delta"),
      changes: {
        ...makePull(makeSettings({ clientUpdatedAt: 6000 }), "delta").changes,
        udhariOrders: [legacyRow],
      },
    },
    []
  );
  const mergedLegacy = merged.udhariOrders.find((o) => o.id === "legacy");
  const mergedNewer = merged.udhariOrders.find((o) => o.id === "newer-kg");
  assert.ok(mergedLegacy);
  assert.equal("deliveryCharge" in mergedLegacy, false);
  assert.equal(mergedLegacy.note, "morning");
  assert.equal(mergedNewer?.unit, "kg");
  assert.equal(mergedNewer?.deliveryCharge, 40);
});

// --- Cashbook product line items + per-shop rate cards sync ----------------

function saleItem(overrides: Partial<SaleLineItem> = {}): SaleLineItem {
  return {
    productId: "puranpoli",
    productName: "Puranpoli",
    quantity: 10,
    unit: "pkt",
    piecesPerPacket: 2,
    unitRate: 36,
    amount: 360,
    ...overrides,
  };
}

test("products sync 1: update_settings without partyRates preserves existing map across apply/merge/coalesce", () => {
  const saved = { "anand sweets": { puranpoli: { pkt: 36 } } };
  const store: LedgerStore = { ...createEmptyStore(), partyRates: saved };

  const applied = applySyncOperationToStore(
    store,
    settingsOp({ cashBoxMode: "monthly-reset" })
  );
  assert.deepEqual(applied.partyRates, saved);
  assert.equal(applied.cashBoxMode, "monthly-reset");

  const merged = mergeSyncPullIntoStore(
    store,
    makePull(
      makeSettings({ knownIncomeParties: ["दादा"], clientUpdatedAt: 5000 })
    ),
    []
  );
  assert.deepEqual(merged.partyRates, saved);

  let outbox: SyncOperation[] = [];
  outbox = coalesceOutbox(
    outbox,
    settingsOp({ opId: "a", clientTs: 1000, partyRates: saved })
  );
  outbox = coalesceOutbox(
    outbox,
    settingsOp({ opId: "b", clientTs: 1001, cashBoxMode: "daily-zero" })
  );
  assert.equal(outbox.length, 1);
  const coalesced = outbox[0] as Extract<
    SyncOperation,
    { kind: "update_settings" }
  >;
  assert.deepEqual(coalesced.partyRates, saved);

  const replayed = applySyncOperationToStore(createEmptyStore(), coalesced);
  assert.deepEqual(replayed.partyRates, saved);
});

test("products sync 2: explicit partyRates replaces stored map; storeToSyncRows forwards/omits it", () => {
  const store: LedgerStore = {
    ...createEmptyStore(),
    partyRates: { "anand sweets": { puranpoli: { pkt: 36 } } },
  };
  assert.deepEqual(
    storeToSyncRows(store).settings?.partyRates,
    store.partyRates
  );
  assert.equal(
    storeToSyncRows(createEmptyStore()).settings?.partyRates,
    undefined
  );

  const pulled = mergeSyncPullIntoStore(
    store,
    makePull(
      makeSettings({
        partyRates: { tatke: { telpoli: { pkt: 30 } } },
        clientUpdatedAt: 5000,
      })
    ),
    []
  );
  assert.deepEqual(pulled.partyRates, { tatke: { telpoli: { pkt: 30 } } });

  const cleared = mergeSyncPullIntoStore(
    store,
    makePull(makeSettings({ partyRates: {}, clientUpdatedAt: 5000 })),
    []
  );
  assert.equal(Object.keys(cleared.partyRates ?? {}).length, 0);
});

test("products sync 3: upsert_entry with items omitted preserves existing items; explicit [] clears", () => {
  const base = applySyncOperationToStore(createEmptyStore(), {
    kind: "upsert_entry",
    opId: "op-1",
    clientTs: 1000,
    date: "2026-12-10",
    entry: {
      id: "e1",
      type: "income",
      party: "Anand Sweets",
      amount: 360,
      mode: "cash",
      items: [saleItem()],
      createdAt: "2026-12-10T10:00:00.000Z",
    },
  });
  assert.deepEqual(base.days["2026-12-10"].entries[0].items, [saleItem()]);

  // Older Android client edits amount and omits items entirely.
  const legacyEdited = applySyncOperationToStore(base, {
    kind: "upsert_entry",
    opId: "op-2",
    clientTs: 2000,
    date: "2026-12-10",
    entry: {
      id: "e1",
      type: "income",
      party: "Anand Sweets",
      amount: 350,
      mode: "cash",
      createdAt: "2026-12-10T10:00:00.000Z",
    },
  });
  const editedEntry = legacyEdited.days["2026-12-10"].entries[0];
  assert.equal(editedEntry.amount, 350);
  assert.deepEqual(editedEntry.items, [saleItem()]);

  // Web client explicitly clears items via [].
  const cleared = applySyncOperationToStore(legacyEdited, {
    kind: "upsert_entry",
    opId: "op-3",
    clientTs: 3000,
    date: "2026-12-10",
    entry: {
      id: "e1",
      type: "income",
      party: "Anand Sweets",
      amount: 350,
      mode: "cash",
      items: [],
      createdAt: "2026-12-10T10:00:00.000Z",
    },
  });
  assert.equal("items" in cleared.days["2026-12-10"].entries[0], false);
});

test("products sync 4: pull preserves entry items and strips them from expense/udhari-linked rows", () => {
  const basePull = makePull(
    makeSettings({ clientUpdatedAt: 5000 }),
    "full"
  );
  const pull: SyncPullResponse = {
    ...basePull,
    changes: {
      ...basePull.changes,
      ledgerEntries: [
        {
          id: "sale",
          date: "2026-12-10",
          type: "income",
          party: "Anand Sweets",
          amount: 360,
          mode: "cash",
          items: [saleItem()],
          createdAt: "2026-12-10T10:00:00.000Z",
          updatedAt: "2026-12-10T10:01:00.000Z",
          clientUpdatedAt: 5000,
          deletedAt: null,
        },
        {
          id: "expense",
          date: "2026-12-10",
          type: "expense",
          party: "डाल",
          amount: 100,
          mode: "cash",
          items: [
            saleItem({
              productName: "Dal",
              quantity: 1,
              unitRate: 100,
              amount: 100,
            }),
          ],
          createdAt: "2026-12-10T10:02:00.000Z",
          updatedAt: "2026-12-10T10:03:00.000Z",
          clientUpdatedAt: 5000,
          deletedAt: null,
        },
        {
          id: "udhari-pay",
          date: "2026-12-10",
          type: "income",
          party: "Anand Sweets",
          amount: 360,
          mode: "cash",
          udhariPaymentId: "up-1",
          items: [saleItem()],
          createdAt: "2026-12-10T10:04:00.000Z",
          updatedAt: "2026-12-10T10:05:00.000Z",
          clientUpdatedAt: 5000,
          deletedAt: null,
        },
      ],
    },
  };

  const store = mergeSyncPullIntoStore(null, pull, []);
  const entries = store.days["2026-12-10"].entries;
  const sale = entries.find((e) => e.id === "sale");
  const expense = entries.find((e) => e.id === "expense");
  const udhariPay = entries.find((e) => e.id === "udhari-pay");
  assert.ok(sale && expense && udhariPay);
  assert.deepEqual(sale.items, [saleItem()]);
  assert.equal("items" in expense, false);
  assert.equal("items" in udhariPay, false);
});

// --- Festival & Bulk Pre-Orders sync ---------------------------------------

function makePreOrder(overrides: Partial<PreOrder> = {}): PreOrder {
  return {
    id: "pre-1",
    campaign: "Ganpati Modak",
    deliveryDate: "2026-12-25",
    deliverySlot: "06:30 AM",
    customer: "Anand Sweets",
    channel: "wholesale",
    items: [saleItem({ productId: "ukdiche-modak", productName: "Ukdiche Modak", quantity: 10, unit: "pc", piecesPerPacket: undefined, unitRate: 25, amount: 250 })],
    totalAmount: 250,
    advanceAmount: 100,
    advanceMode: "cash",
    advanceDate: "2026-12-20",
    status: "booked",
    createdAt: "2026-12-20T10:00:00.000Z",
    ...overrides,
  };
}

function makePreOrderRow(
  overrides: Partial<SyncPreOrderRow> = {}
): SyncPreOrderRow {
  return {
    ...makePreOrder(),
    updatedAt: "2026-12-20T10:05:00.000Z",
    clientUpdatedAt: 5000,
    deletedAt: null,
    ...overrides,
  };
}

test("pre-orders sync 1: full pull round-trip preserves pre-orders and storeToSyncRows emits rows", () => {
  const order = makePreOrder({ balanceUdhariOrderIds: ["uord-1"] });
  const pushed = storeToSyncRows({
    ...createEmptyStore(),
    preOrders: [order],
  });
  assert.equal(pushed.preOrders?.length, 1);
  assert.equal(pushed.preOrders?.[0].id, "pre-1");
  assert.equal(pushed.preOrders?.[0].customer, "Anand Sweets");
  assert.equal(pushed.preOrders?.[0].deliveryDate, "2026-12-25");

  const base = makePull(makeSettings({ clientUpdatedAt: 5000 }), "full");
  const full = mergeSyncPullIntoStore(
    null,
    {
      ...base,
      changes: {
        ...base.changes,
        preOrders: [makePreOrderRow({ balanceUdhariOrderIds: ["uord-1"] })],
      },
    },
    []
  );
  assert.equal(full.preOrders?.length, 1);
  assert.equal(full.preOrders?.[0].id, "pre-1");
  assert.equal(full.preOrders?.[0].status, "booked");
  assert.deepEqual(full.preOrders?.[0].balanceUdhariOrderIds, ["uord-1"]);
  assert.ok(full.knownIncomeParties.includes("Anand Sweets"));
});

test("pre-orders sync 2: delta update and delete tombstone remove the row", () => {
  const initial = applySyncOperationToStore(createEmptyStore(), {
    kind: "upsert_pre_order",
    opId: "op-1",
    clientTs: 1000,
    order: makePreOrder(),
  });
  assert.equal(initial.preOrders?.length, 1);
  assert.equal(initial.preOrders?.[0].status, "booked");

  const baseUpdate = makePull(
    makeSettings({ clientUpdatedAt: 6000 }),
    "delta"
  );
  const updated = mergeSyncPullIntoStore(
    initial,
    {
      ...baseUpdate,
      changes: {
        ...baseUpdate.changes,
        preOrders: [
          makePreOrderRow({
            status: "ready",
            clientUpdatedAt: 6000,
            updatedAt: "2026-12-20T11:00:00.000Z",
          }),
        ],
      },
    },
    []
  );
  assert.equal(updated.preOrders?.[0].status, "ready");

  const baseDelete = makePull(
    makeSettings({ clientUpdatedAt: 7000 }),
    "delta"
  );
  const deleted = mergeSyncPullIntoStore(
    updated,
    {
      ...baseDelete,
      changes: {
        ...baseDelete.changes,
        preOrders: [
          makePreOrderRow({
            deletedAt: "2026-12-20T12:00:00.000Z",
            clientUpdatedAt: 7000,
            updatedAt: "2026-12-20T12:00:00.000Z",
          }),
        ],
      },
    },
    []
  );
  assert.equal(deleted.preOrders?.length, 0);

  const afterDeleteOp = applySyncOperationToStore(initial, {
    kind: "delete_pre_order",
    opId: "op-2",
    clientTs: 2000,
    id: "pre-1",
  });
  assert.equal(afterDeleteOp.preOrders?.length, 0);
});

test("pre-orders sync 3: older server pull omitting preOrders never wipes local pre-orders or crashes", () => {
  const local: LedgerStore = {
    ...createEmptyStore(),
    preOrders: [makePreOrder()],
  };
  const baseFull = makePull(makeSettings({ clientUpdatedAt: 5000 }), "full");
  // Explicitly simulate a pre-migration server whose changes payload has no preOrders key.
  const legacyChanges = { ...baseFull.changes };
  delete (legacyChanges as { preOrders?: SyncPreOrderRow[] }).preOrders;

  const fullMerged = mergeSyncPullIntoStore(
    local,
    { ...baseFull, changes: legacyChanges },
    []
  );
  assert.equal(fullMerged.preOrders?.length, 1);
  assert.equal(fullMerged.preOrders?.[0].id, "pre-1");

  const baseDelta = makePull(makeSettings({ clientUpdatedAt: 6000 }), "delta");
  const legacyDeltaChanges = { ...baseDelta.changes };
  delete (legacyDeltaChanges as { preOrders?: SyncPreOrderRow[] }).preOrders;
  const deltaMerged = mergeSyncPullIntoStore(
    local,
    { ...baseDelta, changes: legacyDeltaChanges },
    []
  );
  assert.equal(deltaMerged.preOrders?.length, 1);
});

test("pre-orders sync 4: coalesceOutbox merges consecutive upserts and delete tombstones", () => {
  let outbox: SyncOperation[] = [];
  outbox = coalesceOutbox(outbox, {
    kind: "upsert_pre_order",
    opId: "op-a",
    clientTs: 1000,
    order: makePreOrder({ status: "booked" }),
  });
  outbox = coalesceOutbox(outbox, {
    kind: "upsert_pre_order",
    opId: "op-b",
    clientTs: 1001,
    order: makePreOrder({ status: "preparing" }),
  });
  assert.equal(outbox.length, 1);
  assert.equal(outbox[0].kind, "upsert_pre_order");
  if (outbox[0].kind === "upsert_pre_order") {
    assert.equal(outbox[0].order.status, "preparing");
  }

  outbox = coalesceOutbox(outbox, {
    kind: "delete_pre_order",
    opId: "op-c",
    clientTs: 1002,
    id: "pre-1",
  });
  assert.equal(outbox.length, 1);
  assert.equal(outbox[0].kind, "delete_pre_order");
});

/* ---------------- Delivery Person Settlement Model sync ------------------ */

function makeSettlementEntry(extra: Partial<LedgerEntry> = {}): LedgerEntry {
  return {
    id: "suruchi-1",
    type: "income",
    party: "Suruchi Sweets",
    amount: 900,
    mode: "cash",
    handledBy: "yash",
    changeGiven: 100,
    changeGivenMode: "cash",
    changeReimburseMode: "pouch",
    createdAt: "2026-12-13T10:00:00.000Z",
    ...extra,
  };
}

test("Settlement sync 1: change given fields + personalUpi survive full sync round-trip", () => {
  const store: LedgerStore = {
    ...createEmptyStore(),
    days: {
      "2026-12-13": {
        date: "2026-12-13",
        entries: [
          makeSettlementEntry(),
          {
            id: "oil-1",
            type: "expense",
            party: "Oil",
            amount: 1320,
            mode: "upi",
            handledBy: "yash",
            personalUpi: true,
            createdAt: "2026-12-13T11:00:00.000Z",
          },
        ],
        openingCashOverride: null,
        cashAdded: 0,
        cashDeposited: 0,
        actualCashCount: null,
      },
    },
  };
  const rows = storeToSyncRows(store);
  const incomeRow = rows.ledgerEntries.find((row) => row.id === "suruchi-1")!;
  assert.equal(incomeRow.changeGiven, 100);
  assert.equal(incomeRow.changeGivenMode, "cash");
  assert.equal(incomeRow.changeReimburseMode, "pouch");
  assert.equal("personalUpi" in incomeRow, false);

  const expenseRow = rows.ledgerEntries.find((row) => row.id === "oil-1")!;
  assert.equal(expenseRow.personalUpi, true);
  assert.equal("changeGiven" in expenseRow, false);

  const remote = mergeSyncPullIntoStore(
    null,
    {
      backend: "local",
      mode: "full",
      cursor: "2026-12-13T10:00:00.000Z",
      changes: {
        ledgerEntries: rows.ledgerEntries,
        dayReconciliations: rows.dayReconciliations,
        products: rows.products,
        udhariOrders: rows.udhariOrders,
        udhariPayments: rows.udhariPayments,
        settings: rows.settings,
      },
    },
    []
  );
  const mergedEntries = remote.days["2026-12-13"].entries;
  const mergedIncome = mergedEntries.find((entry) => entry.id === "suruchi-1")!;
  assert.equal(mergedIncome.changeGiven, 100);
  assert.equal(mergedIncome.changeGivenMode, "cash");
  assert.equal(mergedIncome.changeReimburseMode, "pouch");
  assert.equal(mergedIncome.handledBy, "yash");

  const mergedExpense = mergedEntries.find((entry) => entry.id === "oil-1")!;
  assert.equal(mergedExpense.personalUpi, true);
});

test("Settlement sync 2: editing to clear change + personalUpi removes them through sync (no resurrection)", () => {
  const store: LedgerStore = {
    ...createEmptyStore(),
    days: {
      "2026-12-13": {
        date: "2026-12-13",
        entries: [
          makeSettlementEntry({ changeReimburseMode: "upi" }),
          {
            id: "oil-1",
            type: "expense",
            party: "Oil",
            amount: 1320,
            mode: "upi",
            handledBy: "yash",
            personalUpi: true,
            createdAt: "2026-12-13T11:00:00.000Z",
          },
        ],
        openingCashOverride: null,
        cashAdded: 0,
        cashDeposited: 0,
        actualCashCount: null,
      },
    },
  };

  // Income entry after clearing change; expense after turning personal UPI off.
  const clearedIncome: LedgerEntry = {
    id: "suruchi-1",
    type: "income",
    party: "Suruchi Sweets",
    amount: 900,
    mode: "cash",
    handledBy: "yash",
    createdAt: "2026-12-13T10:00:00.000Z",
  };
  const clearedExpense: LedgerEntry = {
    id: "oil-1",
    type: "expense",
    party: "Oil",
    amount: 1320,
    mode: "upi",
    handledBy: "yash",
    createdAt: "2026-12-13T11:00:00.000Z",
  };
  const afterIncome = applySyncOperationToStore(store, {
    kind: "upsert_entry",
    opId: "op-clear-inc",
    clientTs: 5000,
    date: "2026-12-13",
    entry: clearedIncome,
  });
  const updated = applySyncOperationToStore(afterIncome, {
    kind: "upsert_entry",
    opId: "op-clear-exp",
    clientTs: 5100,
    date: "2026-12-13",
    entry: clearedExpense,
  });

  const storedIncome = updated.days["2026-12-13"].entries.find(
    (entry) => entry.id === "suruchi-1"
  )!;
  assert.equal("changeGiven" in storedIncome, false);
  assert.equal("changeGivenMode" in storedIncome, false);
  assert.equal("changeReimburseMode" in storedIncome, false);
  assert.equal("personalUpi" in storedIncome, false);
  assert.equal(storedIncome.handledBy, "yash");

  const storedExpense = updated.days["2026-12-13"].entries.find(
    (entry) => entry.id === "oil-1"
  )!;
  assert.equal("personalUpi" in storedExpense, false);

  const rows = storeToSyncRows(updated);
  const incomeRow = rows.ledgerEntries.find((row) => row.id === "suruchi-1")!;
  assert.equal("changeGiven" in incomeRow, false);
  assert.equal("changeGivenMode" in incomeRow, false);
  assert.equal("changeReimburseMode" in incomeRow, false);
  const expenseRow = rows.ledgerEntries.find((row) => row.id === "oil-1")!;
  assert.equal("personalUpi" in expenseRow, false);

  const remote = mergeSyncPullIntoStore(
    null,
    {
      backend: "local",
      mode: "full",
      cursor: "2026-12-13T10:00:00.000Z",
      changes: {
        ledgerEntries: rows.ledgerEntries,
        dayReconciliations: rows.dayReconciliations,
        products: rows.products,
        udhariOrders: rows.udhariOrders,
        udhariPayments: rows.udhariPayments,
        settings: rows.settings,
      },
    },
    []
  );
  const roundTrippedIncome = remote.days["2026-12-13"].entries.find(
    (entry) => entry.id === "suruchi-1"
  )!;
  assert.equal("changeGiven" in roundTrippedIncome, false);
  assert.equal("changeGivenMode" in roundTrippedIncome, false);
  assert.equal("changeReimburseMode" in roundTrippedIncome, false);
  const roundTrippedExpense = remote.days["2026-12-13"].entries.find(
    (entry) => entry.id === "oil-1"
  )!;
  assert.equal("personalUpi" in roundTrippedExpense, false);
});

test("Settlement sync 3: legacy rows without the new fields merge cleanly and invalid values are stripped", () => {
  const legacyRow = {
    id: "legacy-1",
    date: "2026-12-13",
    type: "income" as const,
    party: "Anand Sweets",
    amount: 500,
    mode: "cash" as const,
    handledBy: "rashmi",
    createdAt: "2026-12-13T09:00:00.000Z",
    updatedAt: "2026-12-13T09:00:00.000Z",
    clientUpdatedAt: 1000,
    deletedAt: null,
  };
  const legacyStore = mergeSyncPullIntoStore(
    null,
    {
      backend: "local",
      mode: "full",
      cursor: "2026-12-13T10:00:00.000Z",
      changes: {
        ledgerEntries: [legacyRow],
        dayReconciliations: [],
        products: [],
        udhariOrders: [],
        udhariPayments: [],
        settings: null,
      },
    },
    []
  );
  const legacyEntry = legacyStore.days["2026-12-13"].entries[0];
  assert.equal("changeGiven" in legacyEntry, false);
  assert.equal("changeGivenMode" in legacyEntry, false);
  assert.equal("changeReimburseMode" in legacyEntry, false);
  assert.equal("personalUpi" in legacyEntry, false);
  assert.equal(legacyEntry.handledBy, "rashmi");

  // Invalid incoming values are stripped on upsert.
  const sanitized = applySyncOperationToStore(createEmptyStore(), {
    kind: "upsert_entry",
    opId: "op-invalid",
    clientTs: 2000,
    date: "2026-12-13",
    entry: makeSettlementEntry({
      id: "bad-upi-income",
      mode: "upi",
      changeGiven: 50,
      personalUpi: true,
    }),
  });
  const badStored = sanitized.days["2026-12-13"].entries[0];
  assert.equal("changeGiven" in badStored, false);
  assert.equal("changeGivenMode" in badStored, false);
  assert.equal("changeReimburseMode" in badStored, false);
  assert.equal("personalUpi" in badStored, false);

  const pouchBad = applySyncOperationToStore(createEmptyStore(), {
    kind: "upsert_entry",
    opId: "op-invalid-pouch",
    clientTs: 3000,
    date: "2026-12-13",
    entry: {
      id: "bad-pouch",
      type: "expense",
      party: "Oil",
      amount: 1320,
      mode: "upi",
      personalUpi: true,
      createdAt: "2026-12-13T10:00:00.000Z",
    },
  });
  const pouchStored = pouchBad.days["2026-12-13"].entries[0];
  assert.equal("personalUpi" in pouchStored, false);

  const negative = applySyncOperationToStore(createEmptyStore(), {
    kind: "upsert_entry",
    opId: "op-invalid-neg",
    clientTs: 3100,
    date: "2026-12-13",
    entry: makeSettlementEntry({
      id: "bad-neg",
      changeGiven: -50,
      changeGivenMode: "cash",
      changeReimburseMode: "upi",
    }),
  });
  const negativeStored = negative.days["2026-12-13"].entries[0];
  assert.equal("changeGiven" in negativeStored, false);
  assert.equal("changeGivenMode" in negativeStored, false);
  assert.equal("changeReimburseMode" in negativeStored, false);
});

test("Settlement sync 4: Supabase row mapping carries the fields, applies Pouch rules and strips invalid combinations", () => {
  const baseRow = {
    id: "e1",
    date: "2026-12-13",
    type: "income" as const,
    party: "Suruchi Sweets",
    note: null,
    amount: "900.00",
    mode: "cash" as const,
    udhari_payment_id: null,
    handled_by: "yash",
    created_at: "2026-12-13T10:00:00.000Z",
    updated_at: "2026-12-13T10:00:00.000Z",
    client_updated_at: 1000,
    deleted_at: null,
  };
  const mapped = dbToEntryRow({
    ...baseRow,
    change_given: "100.00",
    change_given_mode: "cash",
    change_reimburse_mode: "pouch",
    personal_upi: true,
  });
  assert.equal(mapped.changeGiven, 100);
  assert.equal(mapped.changeGivenMode, "cash");
  assert.equal(mapped.changeReimburseMode, "pouch");
  assert.equal("personalUpi" in mapped, false);

  const gpayMapped = dbToEntryRow({
    ...baseRow,
    id: "e1b",
    change_given: "100.00",
    change_given_mode: "upi",
    change_reimburse_mode: "upi",
  });
  assert.equal(gpayMapped.changeReimburseMode, "upi");

  const personalExpense = dbToEntryRow({
    ...baseRow,
    id: "e2",
    type: "expense",
    party: "Oil",
    amount: "1320.00",
    mode: "upi",
    change_given: null,
    change_given_mode: null,
    change_reimburse_mode: null,
    personal_upi: true,
  });
  assert.equal(personalExpense.personalUpi, true);
  assert.equal("changeGiven" in personalExpense, false);

  const pouchUpi = dbToEntryRow({
    ...baseRow,
    id: "e3",
    handled_by: "",
    change_given: 50,
    change_given_mode: "upi",
    personal_upi: true,
  });
  assert.equal(pouchUpi.changeGiven, 50);
  assert.equal(pouchUpi.changeGivenMode, "upi");
  assert.equal(
    pouchUpi.changeReimburseMode,
    "upi",
    "Pouch + UPI change is reimbursed via business UPI"
  );
  assert.equal("personalUpi" in pouchUpi, false);
  assert.equal("handledBy" in pouchUpi, false);

  const pouchCash = dbToEntryRow({
    ...baseRow,
    id: "e3b",
    handled_by: null,
    change_given: 50,
    change_given_mode: "cash",
    change_reimburse_mode: "upi",
  });
  assert.equal(
    pouchCash.changeReimburseMode,
    "pouch",
    "Pouch + Cash change always stays on the pouch side"
  );

  const defaulted = dbToEntryRow({
    ...baseRow,
    id: "e4",
    change_given: 50,
  });
  assert.equal(defaulted.changeGiven, 50);
  assert.equal(defaulted.changeGivenMode, "upi");
  assert.equal(defaulted.changeReimburseMode, "pouch");

  const invalidExpenseChange = dbToEntryRow({
    ...baseRow,
    id: "e5",
    type: "expense",
    mode: "cash",
    change_given: 50,
    personal_upi: true,
  });
  assert.equal("changeGiven" in invalidExpenseChange, false);
  assert.equal("personalUpi" in invalidExpenseChange, false);

  const legacy = dbToEntryRow(baseRow);
  assert.equal("changeGiven" in legacy, false);
  assert.equal("changeGivenMode" in legacy, false);
  assert.equal("changeReimburseMode" in legacy, false);
  assert.equal("personalUpi" in legacy, false);
});

test("billing cycle sync 1: older client omitting udhariBillingCycles never wipes stored cycles", () => {
  const store: LedgerStore = {
    ...createEmptyStore(),
    udhariBillingCycles: { "shree sweets": "monthly" },
  };

  // Older client settings op (no field) leaves cycles untouched.
  const applied = applySyncOperationToStore(
    store,
    settingsOp({ cashBoxMode: "monthly-reset" })
  );
  assert.deepEqual(applied.udhariBillingCycles, {
    "shree sweets": "monthly",
  });
  assert.equal(applied.cashBoxMode, "monthly-reset");

  // Delta pull whose settings omit the field keeps local cycles.
  const merged = mergeSyncPullIntoStore(
    store,
    makePull(makeSettings({ knownIncomeParties: ["दादा"], clientUpdatedAt: 5000 })),
    []
  );
  assert.deepEqual(merged.udhariBillingCycles, {
    "shree sweets": "monthly",
  });

  // Coalesced offline ops keep cycles when a later unrelated op omits them.
  let outbox: SyncOperation[] = [];
  outbox = coalesceOutbox(
    outbox,
    settingsOp({
      opId: "a",
      clientTs: 1000,
      udhariBillingCycles: { "shree sweets": "monthly" },
    })
  );
  outbox = coalesceOutbox(
    outbox,
    settingsOp({ opId: "b", clientTs: 1001, cashBoxMode: "daily-zero" })
  );
  assert.equal(outbox.length, 1);
  const coalesced = outbox[0] as Extract<
    SyncOperation,
    { kind: "update_settings" }
  >;
  assert.deepEqual(coalesced.udhariBillingCycles, {
    "shree sweets": "monthly",
  });

  // storeToSyncRows forwards non-empty maps and omits empty ones.
  assert.deepEqual(storeToSyncRows(store).settings?.udhariBillingCycles, {
    "shree sweets": "monthly",
  });
  assert.equal(
    storeToSyncRows(createEmptyStore()).settings?.udhariBillingCycles,
    undefined
  );

  // Explicit remote map replaces local (LWW) on delta and full pulls.
  const replaced = mergeSyncPullIntoStore(
    store,
    makePull(
      makeSettings({
        udhariBillingCycles: { "shree sweets": "regular", other: "monthly" },
        clientUpdatedAt: 6000,
      })
    ),
    []
  );
  assert.deepEqual(replaced.udhariBillingCycles, {
    "shree sweets": "regular",
    other: "monthly",
  });

  const full = mergeSyncPullIntoStore(
    null,
    makePull(
      makeSettings({
        udhariBillingCycles: { fresh: "monthly" },
        clientUpdatedAt: 7000,
      }),
      "full"
    ),
    []
  );
  assert.deepEqual(full.udhariBillingCycles, { fresh: "monthly" });

  // normalizeStore canonicalizes keys and invalid values.
  const replayed = normalizeStore(
    applySyncOperationToStore(
      createEmptyStore(),
      settingsOp({
        udhariBillingCycles: { " Shree Sweets ": "monthly" },
      })
    )
  );
  assert.ok(replayed);
  assert.deepEqual(replayed.udhariBillingCycles, {
    "shree sweets": "monthly",
  });
});

test("direct rates sync 1: product rows round-trip Direct tier rates without clobbering Shop defaults", () => {
  const telpoli = {
    id: "telpoli",
    name: "Telpoli",
    defaultUnit: "pkt" as const,
    allowedUnits: ["pkt" as const, "pc" as const],
    piecesPerPacket: 2,
    defaultPacketRate: 60,
    defaultPieceRate: 35,
    directPacketRate: 70,
    directPieceRate: 40,
  };
  const store: LedgerStore = { ...createEmptyStore(), products: [telpoli] };

  const rows = storeToSyncRows(store);
  const row = rows.products[0];
  assert.equal(row.defaultPacketRate, 60);
  assert.equal(row.defaultPieceRate, 35);
  assert.equal(row.directPacketRate, 70);
  assert.equal(row.directPieceRate, 40);
  assert.equal(row.directKgRate, undefined);

  const upserted = applySyncOperationToStore(createEmptyStore(), {
    kind: "upsert_product",
    opId: "op-telpoli",
    clientTs: 3000,
    product: telpoli,
    sortOrder: 0,
  });
  const upsertedProduct = upserted.products.find((p) => p.id === "telpoli");
  assert.equal(upsertedProduct?.defaultPacketRate, 60);
  assert.equal(upsertedProduct?.directPacketRate, 70);
  assert.equal(upsertedProduct?.directPieceRate, 40);

  // Full pull carries Direct rates alongside untouched Shop defaults.
  const pulled = mergeSyncPullIntoStore(
    null,
    {
      backend: "local",
      mode: "full",
      cursor: "2026-12-10T10:00:00.000Z",
      changes: {
        ledgerEntries: [],
        dayReconciliations: [],
        products: [
          {
            ...telpoli,
            sortOrder: 0,
            updatedAt: "2026-12-10T10:00:00.000Z",
            clientUpdatedAt: 1000,
            deletedAt: null,
          },
        ],
        udhariOrders: [],
        udhariPayments: [],
        settings: null,
      },
    },
    []
  );
  const pulledProduct = pulled.products.find((p) => p.id === "telpoli");
  assert.equal(pulledProduct?.defaultPacketRate, 60);
  assert.equal(pulledProduct?.defaultPieceRate, 35);
  assert.equal(pulledProduct?.directPacketRate, 70);
  assert.equal(pulledProduct?.directPieceRate, 40);

  // normalizeStore keeps valid non-negative Direct rates and drops negatives.
  const normalized = normalizeStore({
    ...createEmptyStore(),
    products: [{ ...telpoli, directPacketRate: 72, directKgRate: -1 }],
  });
  assert.ok(normalized);
  const normalizedProduct = normalized.products.find(
    (p) => p.id === "telpoli"
  );
  assert.equal(normalizedProduct?.directPacketRate, 72);
  assert.equal("directKgRate" in (normalizedProduct ?? {}), false);
});

test("Accrual sync 1: accrualMonth survives add, update, duplicate replay and pull; edit back clears it", () => {
  const baseEntry: LedgerEntry = {
    id: "rent-jan",
    type: "expense",
    party: "Rent",
    amount: 35000,
    mode: "cash",
    accrualMonth: "2026-12",
    createdAt: "2027-01-03T10:00:00.000Z",
  };
  const op = (
    clientTs: number,
    entry: LedgerEntry,
    opId: string
  ): SyncOperation => ({
    kind: "upsert_entry",
    opId,
    clientTs,
    date: "2027-01-03",
    entry,
  });

  let store = applySyncOperationToStore(
    createEmptyStore(),
    op(1000, baseEntry, "a")
  );
  const entry = store.days["2027-01-03"].entries.find(
    (e) => e.id === "rent-jan"
  )!;
  assert.equal(entry.accrualMonth, "2026-12");

  // Duplicate replay keeps a single entry and the same accrual month.
  store = applySyncOperationToStore(store, op(1000, baseEntry, "a"));
  assert.equal(store.days["2027-01-03"].entries.length, 1);
  assert.equal(
    store.days["2027-01-03"].entries[0].accrualMonth,
    "2026-12"
  );

  // Updating to another month replaces it.
  store = applySyncOperationToStore(
    store,
    op(2000, { ...baseEntry, accrualMonth: "2026-11" }, "b")
  );
  assert.equal(
    store.days["2027-01-03"].entries[0].accrualMonth,
    "2026-11"
  );

  // Editing back to its own month (omitted) clears the field completely.
  const cleared = { ...baseEntry };
  delete cleared.accrualMonth;
  store = applySyncOperationToStore(store, op(3000, cleared, "c"));
  assert.equal("accrualMonth" in store.days["2027-01-03"].entries[0], false);

  // An explicit same-month value is stripped on write as well.
  store = applySyncOperationToStore(
    store,
    op(3500, { ...baseEntry, accrualMonth: "2027-01" }, "d")
  );
  assert.equal("accrualMonth" in store.days["2027-01-03"].entries[0], false);

  // storeToSyncRows forwards a valid accrual month and omits it when absent.
  const withAccrual = applySyncOperationToStore(
    createEmptyStore(),
    op(4000, baseEntry, "e")
  );
  const rows = storeToSyncRows(withAccrual);
  const row = rows.ledgerEntries.find((r) => r.id === "rent-jan")!;
  assert.equal(row.accrualMonth, "2026-12");

  const legacyEntry: LedgerEntry = {
    id: "legacy-expense",
    type: "expense",
    party: "Dal",
    amount: 500,
    mode: "cash",
    createdAt: "2027-01-03T10:00:00.000Z",
  };
  const legacyRows = storeToSyncRows(
    applySyncOperationToStore(
      createEmptyStore(),
      op(4100, legacyEntry, "f")
    )
  );
  const legacyRow = legacyRows.ledgerEntries.find(
    (r) => r.id === "legacy-expense"
  )!;
  assert.equal("accrualMonth" in legacyRow, false);
  assert.equal("accrualMonth" in legacyEntry, false);

  // Full pull round-trip preserves accrualMonth.
  const pulled = mergeSyncPullIntoStore(
    null,
    {
      backend: "local",
      mode: "full",
      cursor: "2027-01-03T10:00:00.000Z",
      changes: {
        ledgerEntries: rows.ledgerEntries,
        dayReconciliations: rows.dayReconciliations,
        products: rows.products,
        udhariOrders: rows.udhariOrders,
        udhariPayments: rows.udhariPayments,
        settings: rows.settings,
      },
    },
    []
  );
  assert.equal(
    pulled.days["2027-01-03"].entries.find((e) => e.id === "rent-jan")!
      .accrualMonth,
    "2026-12"
  );

  // A newer remote row omitting accrualMonth (edited back to same month)
  // clears the local value instead of resurrecting it.
  const deltaCleared = mergeSyncPullIntoStore(
    pulled,
    {
      backend: "local",
      mode: "delta",
      cursor: "2027-01-03T11:00:00.000Z",
      changes: {
        ledgerEntries: [
          {
            ...row,
            accrualMonth: undefined,
            clientUpdatedAt: 5000,
            updatedAt: "2027-01-03T11:00:00.000Z",
          },
        ],
        dayReconciliations: [],
        products: [],
        udhariOrders: [],
        udhariPayments: [],
        settings: null,
      },
    },
    []
  );
  assert.equal(
    "accrualMonth" in
      deltaCleared.days["2027-01-03"].entries.find(
        (e) => e.id === "rent-jan"
      )!,
    false
  );
});

test("Accrual sync 2: Supabase row mapping carries accrual_month safely for legacy, cross-month, same-month and income rows", () => {
  const baseRow = {
    id: "e1",
    date: "2027-01-03",
    type: "expense" as const,
    party: "Labour",
    note: null,
    amount: "35000.00",
    mode: "cash" as const,
    udhari_payment_id: null,
    created_at: "2027-01-03T10:00:00.000Z",
    updated_at: "2027-01-03T10:00:00.000Z",
    client_updated_at: 1000,
    deleted_at: null,
  };
  const crossMonth = dbToEntryRow({
    ...baseRow,
    accrual_month: "2026-12",
  });
  assert.equal(crossMonth.accrualMonth, "2026-12");

  const legacy = dbToEntryRow(baseRow);
  assert.equal("accrualMonth" in legacy, false);

  const nullAccrual = dbToEntryRow({ ...baseRow, accrual_month: null });
  assert.equal("accrualMonth" in nullAccrual, false);

  const sameMonth = dbToEntryRow({ ...baseRow, accrual_month: "2027-01" });
  assert.equal("accrualMonth" in sameMonth, false);

  const invalid = dbToEntryRow({ ...baseRow, accrual_month: "2026-13" });
  assert.equal("accrualMonth" in invalid, false);

  const incomeRow = dbToEntryRow({
    ...baseRow,
    id: "e2",
    type: "income",
    party: "Anand Sweets",
    accrual_month: "2026-12",
  });
  assert.equal("accrualMonth" in incomeRow, false);
});
