import assert from "node:assert/strict";
import test from "node:test";
import {
  UNASSIGNED_PERSON_KEY,
  groupEntriesByPerson,
} from "@/lib/person-groups";
import type { CashProfile, LedgerEntry } from "@/types/ledger";

const PROFILES: CashProfile[] = [
  { id: "yash", name: "Yash" },
  { id: "rashmi", name: "Rashmi" },
  { id: "vinod", name: "Vinod" },
];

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
    createdAt: "2026-12-20T10:00:00.000Z",
    ...extra,
  };
}

test("adversarial: fractional amounts sum paise-safe without float drift", () => {
  const entries = [
    makeEntry("a", "income", 10.1, { handledBy: "rashmi" }),
    makeEntry("b", "income", 20.2, { handledBy: "yash" }),
    makeEntry("c", "income", 0.3, { handledBy: "rashmi" }),
    makeEntry("d", "income", 0.1, { handledBy: "yash" }),
    makeEntry("e", "income", 0.2, { handledBy: "yash" }),
    makeEntry("f", "income", 0.07, { handledBy: "vinod" }),
  ];
  const groups = groupEntriesByPerson(entries, PROFILES, "income");
  assert.deepEqual(
    groups.map((g) => ({
      key: g.key,
      profileId: g.profileId,
      label: g.label,
      count: g.count,
      totalAmount: g.totalAmount,
    })),
    [
      {
        key: "yash",
        profileId: "yash",
        label: "Yash",
        count: 3,
        totalAmount: 20.5,
      },
      {
        key: "rashmi",
        profileId: "rashmi",
        label: "Rashmi",
        count: 2,
        totalAmount: 10.4,
      },
      {
        key: "vinod",
        profileId: "vinod",
        label: "Vinod",
        count: 1,
        totalAmount: 0.07,
      },
    ]
  );
  assert.equal(
    groups.reduce((sum, g) => sum + Math.round(g.totalAmount * 100), 0) / 100,
    30.97
  );
});

test("adversarial: whitespace/undefined handledBy + legacy id bucket order and labels", () => {
  const expenseEntries = [
    makeEntry("u1", "expense", 100, { handledBy: "  " }),
    makeEntry("legacy1", "expense", 40, { handledBy: "guest-1" }),
    makeEntry("r1", "expense", 25, { handledBy: " rashmi " }),
    makeEntry("u2", "expense", 15, {}),
    makeEntry("legacy2", "expense", 10, { handledBy: "guest-2" }),
    makeEntry("y1", "expense", 5, { handledBy: "yash" }),
  ];
  const expenseGroups = groupEntriesByPerson(
    expenseEntries,
    PROFILES,
    "expense"
  );
  assert.deepEqual(
    expenseGroups.map((g) => ({
      key: g.key,
      profileId: g.profileId,
      label: g.label,
      subtitle: g.subtitle,
      count: g.count,
      totalAmount: g.totalAmount,
      ids: g.entries.map((e) => e.id),
    })),
    [
      {
        key: "yash",
        profileId: "yash",
        label: "Yash",
        subtitle: undefined,
        count: 1,
        totalAmount: 5,
        ids: ["y1"],
      },
      {
        key: "rashmi",
        profileId: "rashmi",
        label: "Rashmi",
        subtitle: undefined,
        count: 1,
        totalAmount: 25,
        ids: ["r1"],
      },
      {
        key: "guest-1",
        profileId: null,
        label: "guest-1",
        subtitle: undefined,
        count: 1,
        totalAmount: 40,
        ids: ["legacy1"],
      },
      {
        key: "guest-2",
        profileId: null,
        label: "guest-2",
        subtitle: undefined,
        count: 1,
        totalAmount: 10,
        ids: ["legacy2"],
      },
      {
        key: UNASSIGNED_PERSON_KEY,
        profileId: null,
        label: "From Box / Pouch",
        subtitle: "Direct",
        count: 2,
        totalAmount: 115,
        ids: ["u1", "u2"],
      },
    ]
  );

  const upiOnly = groupEntriesByPerson(
    [makeEntry("up1", "income", 50, { mode: "upi" })],
    PROFILES,
    "income"
  );
  assert.equal(upiOnly.length, 1);
  assert.equal(upiOnly[0].key, UNASSIGNED_PERSON_KEY);
  assert.equal(upiOnly[0].label, "Direct / UPI");
  assert.equal(upiOnly[0].subtitle, "Unassigned");

  const cashOnly = groupEntriesByPerson(
    [makeEntry("c1", "income", 50, { mode: "cash", handledBy: "   " })],
    PROFILES,
    "income"
  );
  assert.equal(cashOnly[0].label, "Direct / Box");

  const mixed = groupEntriesByPerson(
    [
      makeEntry("m1", "income", 50, { mode: "cash" }),
      makeEntry("m2", "income", 60, { mode: "upi", handledBy: "guest-1" }),
      makeEntry("m3", "income", 70, { mode: "upi" }),
    ],
    PROFILES,
    "income"
  );
  assert.deepEqual(
    mixed.map((g) => ({ key: g.key, label: g.label, total: g.totalAmount })),
    [
      { key: "guest-1", label: "guest-1", total: 60 },
      { key: UNASSIGNED_PERSON_KEY, label: "Direct / Unassigned", total: 120 },
    ]
  );
  assert.equal(
    mixed.reduce((n, g) => n + g.count, 0),
    3,
    "never drops entries"
  );
});

test("preserves relative entry order, omits empty profiles, handles non-finite + empty cleanly", () => {
  assert.deepEqual(groupEntriesByPerson([], PROFILES, "income"), []);

  const entries = [
    makeEntry("y1", "expense", 10, { handledBy: "yash" }),
    makeEntry("r1", "expense", 20, { handledBy: "rashmi" }),
    makeEntry("y2", "expense", 30, { handledBy: "yash" }),
    makeEntry("r2", "expense", 40, { handledBy: "rashmi" }),
    makeEntry("y3", "expense", Number.NaN, { handledBy: "yash" }),
    makeEntry("un1", "expense", 50, { handledBy: "  " }),
    makeEntry("y4", "expense", Number.POSITIVE_INFINITY, { handledBy: "yash" }),
  ];
  const groups = groupEntriesByPerson(entries, PROFILES, "expense");
  assert.deepEqual(
    groups.map((g) => g.key),
    ["yash", "rashmi", UNASSIGNED_PERSON_KEY],
    "Vinod has zero entries and is omitted; unassigned is last"
  );
  assert.deepEqual(
    groups[0].entries.map((e) => e.id),
    ["y1", "y2", "y3", "y4"],
    "order inside the group follows input order"
  );
  assert.equal(groups[0].totalAmount, 40, "non-finite amounts never NaN totals");
  assert.equal(groups[0].count, 4);
  assert.deepEqual(
    groups[1].entries.map((e) => e.id),
    ["r1", "r2"]
  );
  assert.equal(groups[1].totalAmount, 60);
});
