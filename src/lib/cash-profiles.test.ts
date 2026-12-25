import assert from "node:assert/strict";
import test from "node:test";
import { computeDaySummary, computeMonthlyStatement } from "@/lib/accounting";
import {
  computePouchHandoff,
  createProfile,
  DEFAULT_CASH_PROFILES,
  getCashBoxChangeOffset,
  getUnassignedHandledByCopy,
  isPersonalUpiEligible,
  isValidProfiles,
  normalizeChangeGiven,
  normalizePouchHandedOver,
  normalizeProfiles,
  resolveChangeReimburseMode,
  resolveEffectiveHandledBy,
  sanitizeEntrySettlementFields,
} from "@/lib/cash-profiles";
import { createEmptyStore, normalizeStore } from "@/lib/storage";
import { dbToDayRow } from "@/lib/server/supabase";
import {
  applySyncOperationToStore,
  coalesceOutbox,
  mergeSyncPullIntoStore,
  storeToSyncRows,
} from "@/lib/sync-merge";
import type {
  CashProfile,
  DayRecord,
  LedgerEntry,
  LedgerStore,
} from "@/types/ledger";
import type {
  SyncOperation,
  SyncPullResponse,
  SyncSettingsRow,
} from "@/types/sync";

function makeEntry(
  id: string,
  type: LedgerEntry["type"],
  amount: number,
  extra: Partial<LedgerEntry> = {}
): LedgerEntry {
  return {
    id,
    type,
    party: type === "income" ? "Anand Sweets" : "Dal",
    amount,
    mode: "cash",
    createdAt: "2026-12-13T10:00:00.000Z",
    ...extra,
  };
}

function makeDay(date: string, entries: LedgerEntry[] = []): DayRecord {
  return {
    date,
    entries,
    openingCashOverride: null,
    cashAdded: 0,
    cashDeposited: 0,
    actualCashCount: null,
  };
}

/* --------------------------- default seeding ------------------------------ */

test("default profiles seed Yash / Rashmi / Vinod when none are saved", () => {
  const store = normalizeStore({
    version: 1,
    cashBoxMode: "continuous",
    days: {},
    knownIncomeParties: [],
    knownExpenseLabels: [],
    products: [],
    udhariOrders: [],
    udhariPayments: [],
    knownUdhariCustomers: [],
  });
  assert.ok(store);
  assert.deepEqual(
    store!.profiles?.map((profile) => ({ id: profile.id, name: profile.name })),
    [
      { id: "yash", name: "Yash" },
      { id: "rashmi", name: "Rashmi" },
      { id: "vinod", name: "Vinod" },
    ]
  );
  assert.deepEqual(
    createEmptyStore().profiles,
    DEFAULT_CASH_PROFILES.map((profile) => ({ ...profile }))
  );
});

test("profiles normalize drops invalid/duplicate entries and seeds when empty", () => {
  assert.deepEqual(normalizeProfiles([]), [
    { id: "yash", name: "Yash" },
    { id: "rashmi", name: "Rashmi" },
    { id: "vinod", name: "Vinod" },
  ]);
  assert.deepEqual(
    normalizeProfiles([
      { id: "yash", name: "Yash" },
      { id: "yash", name: "Duplicate id" },
      { id: "", name: "No id" },
      { id: "custom", name: "  Custom  ", color: "#2563EB" },
    ]),
    [
      { id: "yash", name: "Yash" },
      { id: "custom", name: "Custom", color: "#2563EB" },
    ]
  );
});

test("createProfile rejects duplicates and generates unique ids", () => {
  const existing: CashProfile[] = [
    { id: "yash", name: "Yash" },
    { id: "rashmi", name: "Rashmi" },
  ];
  assert.equal(createProfile("   ", existing), null);
  assert.equal(createProfile("  yash ", existing), null);
  const created = createProfile("Mama", existing);
  assert.ok(created);
  assert.equal(created!.id, "mama");
  assert.equal(created!.name, "Mama");
  const second = createProfile("Did i", [...existing, created!]);
  assert.ok(second);
  assert.notEqual(second!.id, "mama");
});

/* ------------------------ cash-only pocket math --------------------------- */

test("pocket math is strictly cash-only and excludes UPI entries", () => {
  const profiles = normalizeProfiles(undefined);
  const entries = [
    makeEntry("c-in", "income", 500, { handledBy: "yash", mode: "cash" }),
    makeEntry("u-in", "income", 900, { handledBy: "yash", mode: "upi" }),
    makeEntry("c-out", "expense", 200, { handledBy: "yash", mode: "cash" }),
    makeEntry("u-out", "expense", 100, { handledBy: "yash", mode: "upi" }),
    makeEntry("r-in", "income", 300, { handledBy: "rashmi", mode: "upi" }),
  ];
  const handoff = computePouchHandoff(entries, profiles);
  assert.equal(handoff.length, 1);
  assert.equal(handoff[0].profileId, "yash");
  assert.equal(handoff[0].cashIn, 500);
  assert.equal(handoff[0].cashOut, 200);
  assert.equal(handoff[0].net, 300);
});

test("negative net (expense-only) person carries Take from pouch math", () => {
  const profiles = normalizeProfiles(undefined);
  const entries = [
    makeEntry("debit", "expense", 1300, { handledBy: "rashmi", mode: "cash" }),
    makeEntry("debit-2", "expense", 250.5, {
      handledBy: "rashmi",
      mode: "cash",
    }),
  ];
  const handoff = computePouchHandoff(entries, profiles);
  assert.equal(handoff.length, 1);
  assert.equal(handoff[0].profileId, "rashmi");
  assert.equal(handoff[0].cashIn, 0);
  assert.equal(handoff[0].cashOut, 1550.5);
  assert.equal(handoff[0].net, -1550.5);
});

test("untagged historical rows stay clean and never enter pocket handoff", () => {
  const profiles = normalizeProfiles(undefined);
  const entries = [
    makeEntry("legacy-1", "income", 3540, { mode: "cash" }),
    makeEntry("legacy-2", "expense", 3000, { mode: "cash" }),
    makeEntry("legacy-upi", "income", 1000, { mode: "upi" }),
  ];
  assert.deepEqual(computePouchHandoff(entries, profiles), []);
});

test("pocket handoff keeps paise exact and only lists profiles with cash activity", () => {
  const profiles = normalizeProfiles(undefined);
  const entries = [
    makeEntry("a", "income", 10.01, { handledBy: "yash", mode: "cash" }),
    makeEntry("b", "income", 20.02, { handledBy: "yash", mode: "cash" }),
    makeEntry("c", "expense", 5.03, { handledBy: "vinod", mode: "cash" }),
  ];
  const handoff = computePouchHandoff(entries, profiles);
  assert.deepEqual(
    handoff.map((row) => ({ id: row.profileId, net: row.net })),
    [
      { id: "yash", net: 30.03 },
      { id: "vinod", net: -5.03 },
    ]
  );
});

/* ------------------------- handoff persistence ---------------------------- */

test("pouch handoff toggle persists through day record + sync operation + full pull", () => {
  const base = createEmptyStore();
  const withEntries: LedgerStore = {
    ...base,
    days: {
      "2026-12-13": makeDay("2026-12-13", [
        makeEntry("e1", "income", 500, { handledBy: "yash", mode: "cash" }),
      ]),
    },
  };

  const toggleOp: SyncOperation = {
    kind: "upsert_day_reconciliation",
    opId: "op-toggle",
    clientTs: 5000,
    date: "2026-12-13",
    openingCashOverride: null,
    cashAdded: 0,
    cashDeposited: 0,
    pouchHandedOver: { yash: true },
    actualCashCount: null,
  };
  const toggled = applySyncOperationToStore(withEntries, toggleOp);
  assert.deepEqual(toggled.days["2026-12-13"].pouchHandedOver, { yash: true });

  // Local-store roundtrip keeps the checklist.
  const normalized = normalizeStore(JSON.parse(JSON.stringify(toggled)));
  assert.deepEqual(normalized?.days["2026-12-13"].pouchHandedOver, {
    yash: true,
  });

  // Sync rows + full pull reconstruct the checklist on another device.
  const rows = storeToSyncRows(toggled);
  assert.deepEqual(rows.dayReconciliations[0].pouchHandedOver, { yash: true });
  const pull: SyncPullResponse = {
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
  };
  const remote = mergeSyncPullIntoStore(null, pull, []);
  assert.deepEqual(remote.days["2026-12-13"].pouchHandedOver, { yash: true });
  assert.equal(remote.days["2026-12-13"].entries[0].handledBy, "yash");

  // Unticking clears the key cleanly.
  const clearOp: SyncOperation = {
    ...toggleOp,
    opId: "op-clear",
    clientTs: 6000,
    pouchHandedOver: {},
  };
  const cleared = applySyncOperationToStore(toggled, clearOp);
  assert.equal(cleared.days["2026-12-13"].pouchHandedOver, undefined);
});

test("older day reconciliation op without pouchHandedOver preserves the checklist", () => {
  const store: LedgerStore = {
    ...createEmptyStore(),
    days: {
      "2026-12-13": {
        ...makeDay("2026-12-13", [
          makeEntry("e1", "income", 500, { handledBy: "yash", mode: "cash" }),
        ]),
        pouchHandedOver: { yash: true },
      },
    },
  };
  const legacyOp: SyncOperation = {
    kind: "upsert_day_reconciliation",
    opId: "op-legacy",
    clientTs: 7000,
    date: "2026-12-13",
    openingCashOverride: null,
    cashAdded: 100,
    cashDeposited: 0,
    actualCashCount: null,
  };
  const next = applySyncOperationToStore(store, legacyOp);
  assert.equal(next.days["2026-12-13"].cashAdded, 100);
  assert.deepEqual(next.days["2026-12-13"].pouchHandedOver, { yash: true });
});

test("Udhari payment linked entry keeps handledBy through sync + full pull", () => {
  const linkedEntry = makeEntry("linked-1", "income", 400, {
    party: "Khedekar",
    mode: "upi",
    udhariPaymentId: "upay-1",
    handledBy: "rashmi",
  });
  const payment = {
    id: "upay-1",
    date: "2026-12-13",
    customer: "Khedekar",
    amount: 400,
    mode: "upi" as const,
    ledgerEntryId: "linked-1",
    createdAt: "2026-12-13T10:00:00.000Z",
  };
  const store: LedgerStore = {
    ...createEmptyStore(),
    udhariPayments: [payment],
    days: { "2026-12-13": makeDay("2026-12-13", [linkedEntry]) },
  };
  const op: SyncOperation = {
    kind: "upsert_udhari_payment",
    opId: "op-pay",
    clientTs: 3000,
    payment,
    linkedEntry,
  };
  const applied = applySyncOperationToStore(createEmptyStore(), op);
  assert.equal(applied.days["2026-12-13"].entries[0].handledBy, "rashmi");

  const rows = storeToSyncRows(store);
  assert.equal(rows.ledgerEntries[0].handledBy, "rashmi");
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
  assert.equal(remote.days["2026-12-13"].entries[0].handledBy, "rashmi");
});

test("delta pull clears pouchHandedOver when Supabase row holds explicit {} but preserves absent column", () => {
  const baseRow = {
    date: "2026-12-13",
    opening_cash_override: null,
    cash_added: 0,
    cash_added_source: null,
    cash_deposited: 0,
    cash_deposited_target: null,
    pouch_saved: null,
    actual_cash_count: null,
    note: null,
    updated_at: "2026-12-13T10:00:00.000Z",
    client_updated_at: 9000,
    deleted_at: null,
  };

  const clearedRow = dbToDayRow({ ...baseRow, pouch_handed_over: {} });
  assert.deepEqual(clearedRow.pouchHandedOver, {});

  const legacyRow = dbToDayRow(baseRow);
  assert.equal("pouchHandedOver" in legacyRow, false);

  const existing: LedgerStore = {
    ...createEmptyStore(),
    days: {
      "2026-12-13": {
        ...makeDay("2026-12-13", [
          makeEntry("e1", "income", 500, { handledBy: "yash", mode: "cash" }),
        ]),
        pouchHandedOver: { yash: true },
      },
    },
  };

  const makeDeltaPull = (row: ReturnType<typeof dbToDayRow>): SyncPullResponse => ({
    backend: "supabase",
    mode: "delta",
    cursor: "2026-12-13T10:00:00.000Z",
    changes: {
      ledgerEntries: [],
      dayReconciliations: [row],
      products: [],
      udhariOrders: [],
      udhariPayments: [],
      settings: null,
    },
  });

  // Explicit `{}` from Supabase clears the local checklist.
  const cleared = mergeSyncPullIntoStore(existing, makeDeltaPull(clearedRow), []);
  assert.equal(cleared.days["2026-12-13"].pouchHandedOver, undefined);

  // A pre-migration row (column absent) keeps whatever the device had.
  const preserved = mergeSyncPullIntoStore(existing, makeDeltaPull(legacyRow), []);
  assert.deepEqual(preserved.days["2026-12-13"].pouchHandedOver, {
    yash: true,
  });
});

test("older replace_store without profiles preserves the stored custom profiles", () => {
  const store: LedgerStore = {
    ...createEmptyStore(),
    profiles: [
      { id: "yash", name: "Yash" },
      { id: "rashmi", name: "Rashmi" },
      { id: "vinod", name: "Vinod" },
      { id: "mama", name: "Mama Patil" },
    ],
  };
  const legacyStore: LedgerStore = { ...createEmptyStore() };
  delete legacyStore.profiles;

  const next = applySyncOperationToStore(store, {
    kind: "replace_store",
    opId: "op-replace-legacy",
    clientTs: 12000,
    store: legacyStore,
  });
  assert.deepEqual(
    next.profiles?.map((profile) => profile.name),
    ["Yash", "Rashmi", "Vinod", "Mama Patil"]
  );

  // A replace_store carrying an explicit list still replaces it.
  const replaced = applySyncOperationToStore(store, {
    kind: "replace_store",
    opId: "op-replace-new",
    clientTs: 13000,
    store: {
      ...legacyStore,
      profiles: [{ id: "yash", name: "Yash" }],
    },
  });
  assert.deepEqual(
    replaced.profiles?.map((profile) => profile.name),
    ["Yash"]
  );
});

test("profile list syncs through settings without wiping on older clients", () => {
  const store: LedgerStore = {
    ...createEmptyStore(),
    profiles: [
      { id: "yash", name: "Yash" },
      { id: "rashmi", name: "Rashmi" },
      { id: "vinod", name: "Vinod" },
      { id: "mama", name: "Mama" },
    ],
  };

  // Older client update_settings without profiles keeps the local list.
  const olderOp: SyncOperation = {
    kind: "update_settings",
    opId: "op-old",
    clientTs: 1000,
    cashBoxMode: "monthly-reset",
  };
  const afterOlder = applySyncOperationToStore(store, olderOp);
  assert.equal(afterOlder.profiles?.length, 4);
  assert.equal(afterOlder.profiles, store.profiles, "same reference preserved");

  // New client rename syncs and coalesces offline edits.
  const renameOp: SyncOperation = {
    kind: "update_settings",
    opId: "op-rename",
    clientTs: 2000,
    profiles: [
      { id: "yash", name: "Yash" },
      { id: "rashmi", name: "Rashmi" },
      { id: "vinod", name: "Vinod" },
      { id: "mama", name: "Mama Patil" },
    ],
  };
  const afterRename = applySyncOperationToStore(store, renameOp);
  assert.equal(afterRename.profiles?.find((p) => p.id === "mama")?.name, "Mama Patil");

  let outbox: SyncOperation[] = [
    {
      kind: "update_settings",
      opId: "op-1",
      clientTs: 1000,
      profiles: [{ id: "yash", name: "Yash" }, { id: "mama", name: "Mama" }],
    },
  ];
  outbox = coalesceOutbox(outbox, {
    kind: "update_settings",
    opId: "op-2",
    clientTs: 1100,
    profiles: [{ id: "yash", name: "Yash" }, { id: "mama", name: "Mama Patil" }],
  });
  assert.equal(outbox.length, 1);
  const coalesced = outbox[0] as Extract<SyncOperation, { kind: "update_settings" }>;
  assert.equal(coalesced.profiles?.find((p) => p.id === "mama")?.name, "Mama Patil");

  // Delta pull with no profiles field keeps the local list; explicit list wins.
  const settingsBase: SyncSettingsRow = {
    cashBoxMode: "continuous",
    knownIncomeParties: [],
    knownExpenseLabels: [],
    knownUdhariCustomers: [],
    updatedAt: "2026-12-13T10:00:00.000Z",
    clientUpdatedAt: 9000,
  };
  const pullWithoutProfiles: SyncPullResponse = {
    backend: "local",
    mode: "delta",
    cursor: "2026-12-13T10:00:00.000Z",
    changes: {
      ledgerEntries: [],
      dayReconciliations: [],
      products: [],
      udhariOrders: [],
      udhariPayments: [],
      settings: settingsBase,
    },
  };
  const mergedKeep = mergeSyncPullIntoStore(
    store,
    pullWithoutProfiles,
    []
  );
  assert.equal(mergedKeep.profiles?.length, 4);

  const mergedUpdate = mergeSyncPullIntoStore(
    store,
    {
      ...pullWithoutProfiles,
      changes: {
        ...pullWithoutProfiles.changes,
        settings: {
          ...settingsBase,
          profiles: [
            { id: "yash", name: "Yash" },
            { id: "vinod", name: "Vinod" },
          ],
        },
      },
    },
    []
  );
  assert.deepEqual(
    mergedUpdate.profiles?.map((profile) => profile.name),
    ["Yash", "Vinod"]
  );

  assert.equal(isValidProfiles([{ id: "x", name: "X" }]), true);
  assert.equal(isValidProfiles([]), false);
  assert.equal(isValidProfiles([{ id: "x", name: "" }]), false);
});

test("normalizePouchHandedOver keeps only true boolean entries", () => {
  assert.deepEqual(
    normalizePouchHandedOver({
      yash: true,
      rashmi: false,
      "": true,
      vinod: "yes",
    }),
    { yash: true }
  );
  assert.deepEqual(normalizePouchHandedOver(null), {});
});

/* ----------------- Pouch (Direct from Box) attribution -------------------- */

test("resolveEffectiveHandledBy: undefined follows active profile, null stays Pouch", () => {
  assert.equal(resolveEffectiveHandledBy(undefined, "yash"), "yash");
  assert.equal(resolveEffectiveHandledBy(undefined, "  yash  "), "yash");
  assert.equal(resolveEffectiveHandledBy(undefined, null), null);
  assert.equal(resolveEffectiveHandledBy(undefined, "   "), null);
  // Explicit Pouch / Unassigned selection never falls back to the active profile.
  assert.equal(resolveEffectiveHandledBy(null, "yash"), null);
  assert.equal(resolveEffectiveHandledBy(null, null), null);
  assert.equal(resolveEffectiveHandledBy("rashmi", "yash"), "rashmi");
  assert.equal(resolveEffectiveHandledBy("  rashmi  ", "yash"), "rashmi");
  assert.equal(resolveEffectiveHandledBy("", "yash"), null);
  assert.equal(resolveEffectiveHandledBy("   ", "yash"), null);
});

test("getUnassignedHandledByCopy: Pouch copy for cash, Unassigned for UPI", () => {
  assert.deepEqual(getUnassignedHandledByCopy("cash", "expense"), {
    shortLabel: "Pouch",
    triggerLabel: "From: Pouch",
    touchTriggerLabel: "From Pouch",
    menuLabel: "Pouch (Paid from box)",
    menuHint: "Skips pocket handoff",
  });
  assert.deepEqual(getUnassignedHandledByCopy("cash", "income"), {
    shortLabel: "Pouch",
    triggerLabel: "To: Pouch",
    touchTriggerLabel: "To Pouch",
    menuLabel: "Pouch (Direct to box)",
    menuHint: "Skips pocket handoff",
  });
  assert.deepEqual(getUnassignedHandledByCopy("cash"), {
    shortLabel: "Pouch",
    triggerLabel: "By: Pouch",
    touchTriggerLabel: "By Pouch",
    menuLabel: "Pouch (Direct from box)",
    menuHint: "Skips pocket handoff",
  });
  const upiCopy = {
    shortLabel: "Unassigned",
    triggerLabel: "By: Unassigned",
    touchTriggerLabel: "By Person",
    menuLabel: "Unassigned",
    menuHint: undefined,
  };
  assert.deepEqual(getUnassignedHandledByCopy("upi"), upiCopy);
  assert.deepEqual(getUnassignedHandledByCopy("upi", "expense"), upiCopy);
  assert.deepEqual(getUnassignedHandledByCopy(undefined, "income"), upiCopy);
});

test("adversarial: ₹6,000 direct-from-pouch expense hits box cash but not pocket handoff", () => {
  const profiles = normalizeProfiles(undefined);
  const resolved = resolveEffectiveHandledBy(null, "yash");
  assert.equal(resolved, null);
  const pouchExpense: LedgerEntry = {
    ...makeEntry("pouch-out", "expense", 6000, { mode: "cash" }),
    ...(resolved ? { handledBy: resolved } : {}),
  };
  const entries: LedgerEntry[] = [
    pouchExpense,
    makeEntry("yash-in", "income", 2000, { handledBy: "yash", mode: "cash" }),
  ];
  const store: LedgerStore = {
    ...createEmptyStore(),
    days: {
      "2026-12-13": {
        ...makeDay("2026-12-13", entries),
        openingCashOverride: 10000,
      },
    },
  };

  const summary = computeDaySummary("2026-12-13", store);
  assert.equal(summary.closingCash, 6000);
  assert.equal(summary.cashDayNet, -4000);

  const handoff = computePouchHandoff(entries, profiles);
  assert.deepEqual(handoff, [
    {
      profileId: "yash",
      name: "Yash",
      cashIn: 2000,
      cashOut: 0,
      ownChangeTotal: 0,
      ownChangeCash: 0,
      ownChangeUpi: 0,
      ownChangePouch: 0,
      net: 2000,
      personalUpiOut: 0,
    },
  ]);
});

test("adversarial: mixed pocket + pouch cash entries reconcile separately", () => {
  const profiles = normalizeProfiles(undefined);
  const entries: LedgerEntry[] = [
    makeEntry("pouch-out", "expense", 6000, { mode: "cash" }),
    makeEntry("pocket-out", "expense", 500, {
      handledBy: "yash",
      mode: "cash",
    }),
    makeEntry("pocket-in", "income", 2000, {
      handledBy: "yash",
      mode: "cash",
    }),
  ];
  const store: LedgerStore = {
    ...createEmptyStore(),
    days: {
      "2026-12-13": {
        ...makeDay("2026-12-13", entries),
        openingCashOverride: 10000,
      },
    },
  };

  const summary = computeDaySummary("2026-12-13", store);
  assert.equal(summary.closingCash, 5500);

  const handoff = computePouchHandoff(entries, profiles);
  assert.deepEqual(handoff, [
    {
      profileId: "yash",
      name: "Yash",
      cashIn: 2000,
      cashOut: 500,
      ownChangeTotal: 0,
      ownChangeCash: 0,
      ownChangeUpi: 0,
      ownChangePouch: 0,
      net: 1500,
      personalUpiOut: 0,
    },
  ]);
});

test("adversarial: editing an entry to Pouch clears handledBy through sync + row round-trip", () => {
  const profiles = normalizeProfiles(undefined);
  const original = makeEntry("e-edit", "expense", 450, {
    handledBy: "yash",
    mode: "cash",
  });
  const store: LedgerStore = {
    ...createEmptyStore(),
    days: {
      "2026-12-13": makeDay("2026-12-13", [original]),
    },
  };
  assert.equal(
    computePouchHandoff(store.days["2026-12-13"].entries, profiles).length,
    1
  );

  // Edit-to-Pouch sends the entry with no handledBy (same as DB `handled_by = null`).
  const editedEntry: LedgerEntry = {
    ...makeEntry("e-edit", "expense", 450, { mode: "cash" }),
  };
  assert.equal(editedEntry.handledBy, undefined);

  const updated = applySyncOperationToStore(store, {
    kind: "upsert_entry",
    opId: "op-edit-to-pouch",
    clientTs: 5000,
    date: "2026-12-13",
    entry: editedEntry,
  });
  const storedEntry = updated.days["2026-12-13"].entries[0];
  assert.equal(storedEntry.handledBy, undefined);
  assert.equal("handledBy" in storedEntry, false);
  assert.deepEqual(
    computePouchHandoff(updated.days["2026-12-13"].entries, profiles),
    []
  );

  // Row-level round-trip keeps the cleared attribution (no resurrection).
  const rows = storeToSyncRows(updated);
  assert.equal(rows.ledgerEntries[0].handledBy, undefined);
  assert.equal("handledBy" in rows.ledgerEntries[0], false);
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
  const roundTripped = remote.days["2026-12-13"].entries[0];
  assert.equal(roundTripped.handledBy, undefined);
  assert.equal("handledBy" in roundTripped, false);
  assert.deepEqual(
    computePouchHandoff(remote.days["2026-12-13"].entries, profiles),
    []
  );
});

/* --------------------- accounting invariant (zero impact) ----------------- */

test("handledBy + pouchHandedOver never change closingCash or MonthlyStatement", () => {
  const baseDay = makeDay("2026-12-13", [
    makeEntry("in-cash", "income", 500, { party: "Anand Sweets" }),
    makeEntry("in-upi", "income", 375, { party: "Hanuman Corner", mode: "upi" }),
    makeEntry("out-cash", "expense", 200, { party: "Dal" }),
    makeEntry("out-upi", "expense", 150, { party: "Tempo", mode: "upi" }),
  ]);
  const store: LedgerStore = {
    ...createEmptyStore(),
    days: { "2026-12-13": baseDay },
  };

  const taggedDay: DayRecord = {
    ...baseDay,
    entries: baseDay.entries.map((entry, idx) => ({
      ...entry,
      handledBy: idx % 2 === 0 ? "yash" : "rashmi",
    })),
    pouchHandedOver: { yash: true, rashmi: true },
  };
  const taggedStore: LedgerStore = {
    ...store,
    days: { "2026-12-13": taggedDay },
  };

  const baseSummary = computeDaySummary("2026-12-13", store);
  const taggedSummary = computeDaySummary("2026-12-13", taggedStore);
  assert.equal(taggedSummary.closingCash, baseSummary.closingCash);
  assert.equal(taggedSummary.cashDayNet, baseSummary.cashDayNet);
  assert.equal(taggedSummary.dayNet, baseSummary.dayNet);
  assert.equal(taggedSummary.totalIncome, baseSummary.totalIncome);
  assert.equal(taggedSummary.totalExpenses, baseSummary.totalExpenses);

  const baseStatement = computeMonthlyStatement("2026-12", store, "2026-12-20");
  const taggedStatement = computeMonthlyStatement(
    "2026-12",
    taggedStore,
    "2026-12-20"
  );
  assert.equal(taggedStatement.closingCash, baseStatement.closingCash);
  assert.equal(taggedStatement.netProfit, baseStatement.netProfit);
  assert.equal(taggedStatement.earnedProfit, baseStatement.earnedProfit);
  assert.equal(taggedStatement.totalIncome, baseStatement.totalIncome);
  assert.equal(taggedStatement.totalExpenses, baseStatement.totalExpenses);
  assert.equal(
    taggedStatement.incomeByParty.find((row) => row.name === "Anand Sweets")
      ?.total,
    baseStatement.incomeByParty.find((row) => row.name === "Anand Sweets")
      ?.total
  );
});

/* ---------------- Delivery Person Settlement Model handoff --------------- */

test("adversarial: ₹900 bill + ₹100 own change (Cash & UPI) → From pouch hands over ₹900 net, drop ₹1,000 take ₹100 back", () => {
  const profiles = normalizeProfiles(undefined);
  const entries: LedgerEntry[] = [
    makeEntry("suruchi", "income", 900, {
      party: "Suruchi Sweets",
      handledBy: "yash",
      mode: "cash",
      changeGiven: 100,
      changeGivenMode: "cash",
      changeReimburseMode: "pouch",
    }),
  ];
  const handoff = computePouchHandoff(entries, profiles);
  assert.deepEqual(handoff, [
    {
      profileId: "yash",
      name: "Yash",
      cashIn: 1000,
      cashOut: 0,
      ownChangeTotal: 100,
      ownChangeCash: 100,
      ownChangeUpi: 0,
      ownChangePouch: 100,
      net: 900,
      personalUpiOut: 0,
    },
  ]);
});

test("adversarial: ₹900 bill + ₹100 own change (UPI & Cash) → Via GPay hands over full ₹1,000 and is owed ₹100 GPay back", () => {
  const profiles = normalizeProfiles(undefined);
  const entries: LedgerEntry[] = [
    makeEntry("suruchi", "income", 900, {
      party: "Suruchi Sweets",
      handledBy: "yash",
      mode: "cash",
      changeGiven: 100,
      changeGivenMode: "upi",
      changeReimburseMode: "upi",
    }),
  ];
  const handoff = computePouchHandoff(entries, profiles);
  assert.deepEqual(handoff, [
    {
      profileId: "yash",
      name: "Yash",
      cashIn: 1000,
      cashOut: 0,
      ownChangeTotal: 100,
      ownChangeCash: 0,
      ownChangeUpi: 100,
      ownChangePouch: 0,
      net: 1000,
      personalUpiOut: 100,
    },
  ]);
});

test("adversarial: mixed day combines pouch change, GPay change, cash expense and personal UPI expense", () => {
  const profiles = normalizeProfiles(undefined);
  const entries: LedgerEntry[] = [
    makeEntry("pouch-change", "income", 900, {
      handledBy: "yash",
      mode: "cash",
      changeGiven: 100,
      changeGivenMode: "cash",
      changeReimburseMode: "pouch",
    }),
    makeEntry("gpay-change", "income", 500, {
      handledBy: "yash",
      mode: "cash",
      changeGiven: 50,
      changeGivenMode: "upi",
      changeReimburseMode: "upi",
    }),
    makeEntry("cash-out", "expense", 200, {
      handledBy: "yash",
      mode: "cash",
    }),
    makeEntry("personal-upi", "expense", 1320, {
      handledBy: "yash",
      mode: "upi",
      personalUpi: true,
    }),
  ];
  const handoff = computePouchHandoff(entries, profiles);
  assert.deepEqual(handoff, [
    {
      profileId: "yash",
      name: "Yash",
      cashIn: 1550,
      cashOut: 200,
      ownChangeTotal: 150,
      ownChangeCash: 100,
      ownChangeUpi: 50,
      ownChangePouch: 100,
      net: 1250,
      personalUpiOut: 1370,
    },
  ]);
});

test("adversarial: Oil ₹1,320 UPI expense — Mom's money is not in handoff; Yash's personal UPI is owed back", () => {
  const profiles = normalizeProfiles(undefined);
  const momsExpense = makeEntry("oil-mom", "expense", 1320, {
    party: "Oil",
    handledBy: "rashmi",
    mode: "upi",
  });
  assert.deepEqual(
    computePouchHandoff([momsExpense], profiles),
    [],
    "business UPI expense without personalUpi never enters pouch handoff"
  );

  const momsExplicitFalse = makeEntry("oil-mom-explicit", "expense", 1320, {
    party: "Oil",
    handledBy: "rashmi",
    mode: "upi",
    personalUpi: false,
  });
  assert.deepEqual(computePouchHandoff([momsExplicitFalse], profiles), []);

  const yashPersonal = makeEntry("oil-yash", "expense", 1320, {
    party: "Oil",
    handledBy: "yash",
    mode: "upi",
    personalUpi: true,
  });
  assert.deepEqual(computePouchHandoff([yashPersonal], profiles), [
    {
      profileId: "yash",
      name: "Yash",
      cashIn: 0,
      cashOut: 0,
      ownChangeTotal: 0,
      ownChangeCash: 0,
      ownChangeUpi: 0,
      ownChangePouch: 0,
      net: 0,
      personalUpiOut: 1320,
    },
  ]);

  // Combined day: physical cash to pouch and GPay reimbursement stay separate.
  const combined = computePouchHandoff(
    [
      makeEntry("suruchi", "income", 450, {
        handledBy: "yash",
        mode: "cash",
        changeGiven: 50,
        changeGivenMode: "upi",
        changeReimburseMode: "upi",
      }),
      yashPersonal,
    ],
    profiles
  );
  assert.deepEqual(combined, [
    {
      profileId: "yash",
      name: "Yash",
      cashIn: 500,
      cashOut: 0,
      ownChangeTotal: 50,
      ownChangeCash: 0,
      ownChangeUpi: 50,
      ownChangePouch: 0,
      net: 500,
      personalUpiOut: 1370,
    },
  ]);
});

test("adversarial: personalUpi on Pouch / Unassigned or non-eligible entries never earns reimbursement", () => {
  const profiles = normalizeProfiles(undefined);
  const entries: LedgerEntry[] = [
    makeEntry("pouch-personal", "expense", 500, {
      mode: "upi",
      personalUpi: true,
    }),
    makeEntry("pouch-cash-change", "income", 450, {
      mode: "cash",
      changeGiven: 50,
      changeGivenMode: "cash",
      changeReimburseMode: "pouch",
      personalUpi: true,
    }),
    makeEntry("upi-income-personal", "income", 900, {
      handledBy: "yash",
      mode: "upi",
      personalUpi: true,
    }),
    makeEntry("cash-income-no-change", "income", 300, {
      handledBy: "yash",
      mode: "cash",
      personalUpi: true,
    }),
  ];
  // The plain cash income still appears as physical cash, but earns zero
  // GPay reimbursement; the Pouch change never creates a personal bucket.
  assert.deepEqual(computePouchHandoff(entries, profiles), [
    {
      profileId: "yash",
      name: "Yash",
      cashIn: 300,
      cashOut: 0,
      ownChangeTotal: 0,
      ownChangeCash: 0,
      ownChangeUpi: 0,
      ownChangePouch: 0,
      net: 300,
      personalUpiOut: 0,
    },
  ]);
});

test("Pouch special case: changeGiven with handledBy null forces cash→pouch and UPI→upi offset", () => {
  const cashPouch = sanitizeEntrySettlementFields({
    type: "income",
    mode: "cash",
    handledBy: null,
    changeGiven: 100,
    changeGivenMode: "cash",
    changeReimburseMode: "upi",
  });
  assert.deepEqual(cashPouch, {
    changeGiven: 100,
    changeGivenMode: "cash",
    changeReimburseMode: "pouch",
  });
  assert.equal(getCashBoxChangeOffset({ type: "income", mode: "cash", ...cashPouch }), 0);

  const upiPouch = sanitizeEntrySettlementFields({
    type: "income",
    mode: "cash",
    handledBy: null,
    changeGiven: 100,
    changeGivenMode: "upi",
  });
  assert.deepEqual(upiPouch, {
    changeGiven: 100,
    changeGivenMode: "upi",
    changeReimburseMode: "upi",
  });
  assert.equal(getCashBoxChangeOffset({ type: "income", mode: "cash", ...upiPouch }), 100);
});

test("getCashBoxChangeOffset returns changeGiven only for cash income reimbursed via UPI", () => {
  assert.equal(
    getCashBoxChangeOffset({
      type: "income",
      mode: "cash",
      handledBy: "yash",
      changeGiven: 100,
      changeReimburseMode: "pouch",
    }),
    0
  );
  assert.equal(
    getCashBoxChangeOffset({
      type: "income",
      mode: "cash",
      handledBy: "yash",
      changeGiven: 100,
      changeReimburseMode: "upi",
    }),
    100
  );
  assert.equal(
    getCashBoxChangeOffset({
      type: "income",
      mode: "cash",
      handledBy: "yash",
      changeGiven: 100,
    }),
    0,
    "defaults to pouch"
  );
  assert.equal(
    getCashBoxChangeOffset({
      type: "income",
      mode: "cash",
      changeGiven: 100,
      changeReimburseMode: "upi",
    }),
    100,
    "Pouch defaults changeGivenMode to upi → business UPI offset"
  );
  assert.equal(
    getCashBoxChangeOffset({
      type: "expense",
      mode: "cash",
      handledBy: "yash",
      changeGiven: 100,
      changeReimburseMode: "upi",
    }),
    0
  );
  assert.equal(
    getCashBoxChangeOffset({
      type: "income",
      mode: "upi",
      handledBy: "yash",
      changeGiven: 100,
      changeReimburseMode: "upi",
    }),
    0
  );
  assert.equal(
    resolveChangeReimburseMode({
      type: "income",
      mode: "cash",
      changeGiven: 100,
      changeGivenMode: "cash",
    }),
    "pouch"
  );
  assert.equal(
    resolveChangeReimburseMode({
      type: "income",
      mode: "cash",
      changeGiven: 100,
      changeGivenMode: "upi",
    }),
    "upi"
  );
});

test("sanitize helpers: rounding and eligible combinations", () => {
  assert.equal(normalizeChangeGiven(50), 50);
  assert.equal(normalizeChangeGiven(12.345), 12.35);
  assert.equal(normalizeChangeGiven(0.004), undefined);
  assert.equal(normalizeChangeGiven(0), undefined);
  assert.equal(normalizeChangeGiven(-50), undefined);
  assert.equal(normalizeChangeGiven(Number.NaN), undefined);
  assert.equal(normalizeChangeGiven(Number.POSITIVE_INFINITY), undefined);
  assert.equal(normalizeChangeGiven("50"), undefined);

  assert.equal(
    isPersonalUpiEligible({
      type: "expense",
      mode: "upi",
      handledBy: "yash",
    }),
    true
  );
  assert.equal(
    isPersonalUpiEligible({
      type: "income",
      mode: "cash",
      handledBy: "yash",
    }),
    false
  );
  assert.equal(
    isPersonalUpiEligible({
      type: "expense",
      mode: "upi",
      handledBy: "  ",
    }),
    false
  );

  assert.deepEqual(
    sanitizeEntrySettlementFields({
      type: "income",
      mode: "cash",
      handledBy: "yash",
      changeGiven: 100,
      changeGivenMode: "cash",
      changeReimburseMode: "pouch",
      personalUpi: true,
    }),
    {
      changeGiven: 100,
      changeGivenMode: "cash",
      changeReimburseMode: "pouch",
    },
    "personalUpi is stripped from cash income (reimbursement lives on changeReimburseMode)"
  );
  assert.deepEqual(
    sanitizeEntrySettlementFields({
      type: "income",
      mode: "cash",
      handledBy: "yash",
      changeGiven: 100,
      changeGivenMode: "upi",
      changeReimburseMode: "upi",
    }),
    {
      changeGiven: 100,
      changeGivenMode: "upi",
      changeReimburseMode: "upi",
    }
  );
  assert.deepEqual(
    sanitizeEntrySettlementFields({
      type: "income",
      mode: "cash",
      handledBy: "yash",
      changeGiven: 100,
    }),
    {
      changeGiven: 100,
      changeGivenMode: "upi",
      changeReimburseMode: "pouch",
    },
    "defaults: changeGivenMode upi, changeReimburseMode pouch"
  );
  assert.deepEqual(
    sanitizeEntrySettlementFields({
      type: "expense",
      mode: "cash",
      handledBy: "yash",
      changeGiven: 50,
      personalUpi: true,
    }),
    {}
  );
  assert.deepEqual(
    sanitizeEntrySettlementFields({
      type: "expense",
      mode: "upi",
      handledBy: "yash",
      changeGiven: 50,
      personalUpi: true,
    }),
    { personalUpi: true }
  );
  assert.deepEqual(
    sanitizeEntrySettlementFields({
      type: "income",
      mode: "upi",
      handledBy: "yash",
      changeGiven: 50,
      personalUpi: true,
    }),
    {}
  );
});
