import assert from "node:assert/strict";
import test from "node:test";
import {
  ASSISTANT_MAX_OLDER_PER_PARTY,
  ASSISTANT_MAX_WINDOW_ENTRIES,
  buildAssistantStoreSnapshot,
} from "@/lib/assistant/client-snapshot";
import { computeShopPaymentHabit } from "@/lib/assistant/engine";
import { createEmptyStore } from "@/lib/storage";
import type { DayRecord, LedgerEntry, LedgerStore } from "@/types/ledger";

const TODAY = "2026-12-26";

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

function makeEntry(args: {
  id: string;
  date: string;
  party: string;
  amount?: number;
  type?: "income" | "expense";
  mode?: "cash" | "upi";
  createdAt?: string;
}): LedgerEntry {
  return {
    id: args.id,
    type: args.type ?? "income",
    party: args.party,
    amount: args.amount ?? 500,
    mode: args.mode ?? "cash",
    createdAt: args.createdAt ?? `${args.date}T09:00:00.000Z`,
  };
}

function makeStore(days: Record<string, DayRecord>): LedgerStore {
  const base = createEmptyStore();
  return {
    ...base,
    days,
    products: [
      {
        id: "puranpoli",
        name: "Puranpoli",
        defaultUnit: "pkt",
        allowedUnits: ["pkt", "pc"],
        defaultPacketRate: 45,
      },
    ],
    knownIncomeParties: ["Anand Sweets", "Suruchi Sweets"],
    knownExpenseLabels: ["मजुरी", "समर्थ"],
    knownUdhariCustomers: ["Anand Sweets"],
    partyRates: {
      "anand sweets": { puranpoli: { pkt: 50 } },
    },
    partyChannels: { "anand sweets": "wholesale" },
    cashBoxMode: "continuous",
  };
}

test("keeps 30-day window entries (inclusive), per-party history and drops future days", () => {
  const store = makeStore({
    "2026-12-26": makeDay("2026-12-26", [
      makeEntry({ id: "today", date: "2026-12-26", party: "Anand Sweets" }),
    ]),
    // Exactly 29 days before today is the inclusive window edge.
    "2026-11-27": makeDay("2026-11-27", [
      makeEntry({ id: "edge", date: "2026-11-27", party: "Anand Sweets" }),
    ]),
    // Just outside the window: an expense has no history value and is dropped.
    "2026-11-26": makeDay("2026-11-26", [
      makeEntry({
        id: "just-outside",
        date: "2026-11-26",
        party: "समर्थ",
        type: "expense",
      }),
    ]),
    // An old income row is kept as one per-party history sample.
    "2026-10-20": makeDay("2026-10-20", [
      makeEntry({ id: "old-history", date: "2026-10-20", party: "Fresh Shop" }),
    ]),
    "2026-12-27": makeDay("2026-12-27", [
      makeEntry({ id: "future", date: "2026-12-27", party: "Anand Sweets" }),
    ]),
  });

  const snapshot = buildAssistantStoreSnapshot(store, { today: TODAY });
  const ids = (snapshot.recentEntries ?? []).map((item) => item.entry.id);
  assert.deepEqual(ids, ["old-history", "edge", "today"]);
  assert.ok(!ids.includes("future"));
  assert.ok(!ids.includes("just-outside"));
});

test("per-party older income history keeps shop payment habit accurate", () => {
  const store = makeStore({
    "2026-12-20": makeDay("2026-12-20", [
      makeEntry({ id: "recent-1", date: "2026-12-20", party: "Anand Sweets" }),
    ]),
    "2026-12-15": makeDay("2026-12-15", [
      makeEntry({ id: "recent-2", date: "2026-12-15", party: "Anand Sweets" }),
    ]),
    // 67 days old: outside the 30-day window but still counts toward habit.
    "2026-10-20": makeDay("2026-10-20", [
      makeEntry({ id: "old-1", date: "2026-10-20", party: "Anand Sweets" }),
    ]),
    // Old expense rows are useless history and must not bloat the payload.
    "2026-10-19": makeDay("2026-10-19", [
      makeEntry({
        id: "old-expense",
        date: "2026-10-19",
        party: "समर्थ",
        type: "expense",
      }),
    ]),
  });

  const snapshot = buildAssistantStoreSnapshot(store, { today: TODAY });
  const ids = (snapshot.recentEntries ?? []).map((item) => item.entry.id);
  assert.ok(ids.includes("old-1"));
  assert.ok(!ids.includes("old-expense"));
  assert.equal(computeShopPaymentHabit("Anand Sweets", snapshot), "always_cash");

  // Without the carried older entry the two recent sales would only be "mixed".
  const recentOnly = buildAssistantStoreSnapshot(store, { today: TODAY });
  recentOnly.recentEntries = (recentOnly.recentEntries ?? []).filter(
    (item) => item.date >= "2026-11-27"
  );
  assert.equal(computeShopPaymentHabit("Anand Sweets", recentOnly), "mixed");
});

test("caps older per-party history to bound payload size", () => {
  const days: Record<string, DayRecord> = {};
  for (let i = 0; i < 12; i += 1) {
    const date = `2026-10-${String(i + 1).padStart(2, "0")}`;
    days[date] = makeDay(date, [
      makeEntry({
        id: `old-${i}`,
        date,
        party: "Anand Sweets",
        createdAt: `${date}T09:00:00.000Z`,
      }),
    ]);
  }
  const store = makeStore(days);
  const snapshot = buildAssistantStoreSnapshot(store, { today: TODAY });
  const older = (snapshot.recentEntries ?? []).filter(
    (item) => item.date < "2026-11-27"
  );
  assert.equal(older.length, ASSISTANT_MAX_OLDER_PER_PARTY);
  // Keeps the most recent older entries (Dec-less Oct 7..12).
  assert.deepEqual(
    older.map((item) => item.date),
    ["2026-10-07", "2026-10-08", "2026-10-09", "2026-10-10", "2026-10-11", "2026-10-12"]
  );
});

test("caps in-window entries to the newest and keeps chronological order", () => {
  const entries: LedgerEntry[] = [];
  for (let i = 0; i < 200; i += 1) {
    entries.push(
      makeEntry({
        id: `e-${String(i).padStart(3, "0")}`,
        date: TODAY,
        party: "Anand Sweets",
        createdAt: `${TODAY}T09:${String(Math.floor(i / 60)).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}.000Z`,
      })
    );
  }
  const store = makeStore({ [TODAY]: makeDay(TODAY, entries) });
  const snapshot = buildAssistantStoreSnapshot(store, { today: TODAY });
  const list = snapshot.recentEntries ?? [];
  assert.equal(list.length, ASSISTANT_MAX_WINDOW_ENTRIES);
  const ids = list.map((item) => item.entry.id);
  assert.ok(ids.includes("e-199"));
  assert.ok(!ids.includes("e-000"));
  for (let i = 1; i < ids.length; i += 1) {
    assert.ok(ids[i - 1] < ids[i], "entries should be chronological");
  }
});

test("reconciliations keep recent days plus older verified pouch checkpoints", () => {
  const store = makeStore({
    "2026-12-26": makeDay("2026-12-26"),
    "2026-12-10": {
      ...makeDay("2026-12-10"),
      actualCashCount: 12000,
      openingCashOverride: 500,
      cashAdded: 100,
      cashDeposited: 200,
    },
    "2026-10-01": {
      ...makeDay("2026-10-01"),
      actualCashCount: 8000,
    },
    // Untouched day with zero signals stays out of the payload.
    "2026-12-05": makeDay("2026-12-05"),
    // Future counts must never influence the verified cutoff.
    "2026-12-27": {
      ...makeDay("2026-12-27"),
      actualCashCount: 99999,
    },
  });

  const snapshot = buildAssistantStoreSnapshot(store, { today: TODAY });
  const reconciliations = snapshot.reconciliations ?? [];
  const byDate = new Map(reconciliations.map((item) => [item.date, item]));
  assert.ok(!byDate.has("2026-12-05"));
  assert.ok(!byDate.has("2026-12-27"));
  assert.ok(!byDate.has("2026-12-26"));
  const dec10 = byDate.get("2026-12-10");
  assert.equal(dec10?.actualCashCount, 12000);
  assert.equal(dec10?.openingCashOverride, 500);
  assert.equal(dec10?.cashAdded, 100);
  assert.equal(dec10?.cashDeposited, 200);
  assert.equal(byDate.get("2026-10-01")?.actualCashCount, 8000);
});

test("passes store settings, memories and keeps empty stores safe", () => {
  const store = makeStore({});
  const memories = [
    { id: "mem-1", note: "Anand Sweets pays cash", createdAt: "2026-12-01T10:00:00.000Z" },
  ];
  const snapshot = buildAssistantStoreSnapshot(store, {
    today: TODAY,
    memories,
  });
  assert.deepEqual(snapshot.memories, memories);
  assert.equal(snapshot.cashBoxMode, "continuous");
  assert.equal(snapshot.partyRates?.["anand sweets"]?.puranpoli?.pkt, 50);
  assert.equal(snapshot.partyChannels?.["anand sweets"], "wholesale");
  assert.equal(snapshot.products?.length, 1);
  assert.ok(Array.isArray(snapshot.profiles) && (snapshot.profiles?.length ?? 0) >= 1);
  assert.deepEqual(snapshot.recentEntries, []);
  assert.deepEqual(snapshot.udhariOrders, []);
  assert.deepEqual(snapshot.udhariPayments, []);

  // Invalid `today` must not throw.
  const broken = buildAssistantStoreSnapshot(createEmptyStore(), {
    today: "not-a-date",
  });
  assert.deepEqual(broken.recentEntries, []);
  assert.deepEqual(broken.reconciliations, []);
  assert.equal(broken.todayOpeningCash, undefined);
});

test("includes exact todayOpeningCash carried forward from prior days' entries", () => {
  const store = makeStore({
    "2026-12-25": makeDay("2026-12-25", [
      makeEntry({
        id: "prior-in",
        date: "2026-12-25",
        party: "Anand Sweets",
        amount: 2000.25,
        mode: "cash",
      }),
      makeEntry({
        id: "prior-out",
        date: "2026-12-25",
        party: "समर्थ",
        amount: 300.1,
        type: "expense",
        mode: "cash",
      }),
    ]),
    [TODAY]: makeDay(TODAY, [
      makeEntry({
        id: "today-upi",
        date: TODAY,
        party: "Anand Sweets",
        amount: 100,
        mode: "upi",
      }),
    ]),
  });

  const snapshot = buildAssistantStoreSnapshot(store, { today: TODAY });
  // 2000.25 - 300.10 = 1700.15 carried into today's opening pouch.
  assert.equal(snapshot.todayOpeningCash, 1700.15);
});
