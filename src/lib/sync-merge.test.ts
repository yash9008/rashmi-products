import assert from "node:assert/strict";
import test from "node:test";
import { createEmptyStore } from "@/lib/storage";
import {
  applySyncOperationToStore,
  coalesceOutbox,
  mergeSyncPullIntoStore,
  storeToSyncRows,
} from "@/lib/sync-merge";
import type { LedgerStore } from "@/types/ledger";
import type {
  SyncOperation,
  SyncPullResponse,
  SyncSettingsRow,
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
