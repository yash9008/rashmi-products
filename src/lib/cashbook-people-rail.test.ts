import assert from "node:assert/strict";
import test from "node:test";
import {
  buildPeopleRailModel,
  matchesPersonFilter,
} from "@/lib/cashbook-people-rail";
import { UNASSIGNED_PERSON_KEY } from "@/lib/person-groups";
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

test("adversarial: mixed day with profiles, legacy id, own-change and unassigned entries", () => {
  const entries: LedgerEntry[] = [
    makeEntry("y-cash", "income", 100, { handledBy: "yash" }),
    makeEntry("y-upi", "income", 50, { mode: "upi", handledBy: " yash " }),
    makeEntry("r-cash", "income", 200.5, {
      handledBy: "rashmi",
      changeGiven: 10,
      changeGivenMode: "cash",
      changeReimburseMode: "pouch",
    }),
    makeEntry("r-exp-cash", "expense", 30, { handledBy: "rashmi" }),
    makeEntry("r-exp-upi", "expense", 20, {
      mode: "upi",
      handledBy: "rashmi",
      personalUpi: true,
    }),
    makeEntry("l-in", "income", 40, { handledBy: "guest-1" }),
    makeEntry("l-exp", "expense", 15, { handledBy: " guest-1 " }),
    makeEntry("u-exp", "expense", 12.3, {}),
    makeEntry("u-inc", "income", 7.7, { handledBy: "   " }),
  ];

  const model = buildPeopleRailModel(entries, PROFILES, {
    yash: true,
    [UNASSIGNED_PERSON_KEY]: true,
  });

  assert.deepEqual(
    model.rows.map((row) => ({
      key: row.key,
      profileId: row.profileId,
      kind: row.kind,
      label: row.label,
      initial: row.initial,
      entryCount: row.entryCount,
      incomeTotal: row.incomeTotal,
      expenseTotal: row.expenseTotal,
      net: row.net,
      pouchNet: row.pouchPerson?.net,
      personalUpiOut: row.pouchPerson?.personalUpiOut,
      handedOver: row.handedOver,
      pouchCue: row.pouchCue,
    })),
    [
      {
        key: "yash",
        profileId: "yash",
        kind: "profile",
        label: "Yash",
        initial: "Y",
        entryCount: 2,
        incomeTotal: 150,
        expenseTotal: 0,
        net: 150,
        pouchNet: 100,
        personalUpiOut: 0,
        handedOver: true,
        pouchCue: "In ₹100",
      },
      {
        key: "rashmi",
        profileId: "rashmi",
        kind: "profile",
        label: "Rashmi",
        initial: "R",
        entryCount: 3,
        incomeTotal: 200.5,
        expenseTotal: 50,
        net: 150.5,
        pouchNet: 170.5,
        personalUpiOut: 20,
        handedOver: false,
        pouchCue: "In ₹200.5 · Out ₹30",
      },
      {
        key: "guest-1",
        profileId: null,
        kind: "legacy",
        label: "guest-1",
        initial: "G",
        entryCount: 2,
        incomeTotal: 40,
        expenseTotal: 15,
        net: 25,
        pouchNet: 25,
        personalUpiOut: 0,
        handedOver: false,
        pouchCue: "In ₹40 · Out ₹15",
      },
      {
        key: UNASSIGNED_PERSON_KEY,
        profileId: null,
        kind: "unassigned",
        label: "Unassigned",
        initial: "U",
        entryCount: 2,
        incomeTotal: 7.7,
        expenseTotal: 12.3,
        net: -4.6,
        pouchNet: undefined,
        personalUpiOut: undefined,
        handedOver: false,
        pouchCue: "Direct",
      },
    ]
  );

  // Rashmi's own-change was reimbursed via pouch, so pouchCard reflects the
  // effective cash (200.5) not the raw cashIn (210.5), and GPay back is separate.
  const rashmiRow = model.rows.find((row) => row.key === "rashmi");
  assert.ok(rashmiRow?.pouchPerson);
  assert.equal(rashmiRow.pouchPerson.cashIn, 210.5);
  assert.equal(rashmiRow.pouchPerson.ownChangePouch, 10);
  assert.equal(rashmiRow.pouchCard?.actionKind, "put");
  assert.equal(rashmiRow.pouchCard?.gpayBack, 20);

  // Unassigned entries never leak into any named profile's pouch totals.
  assert.equal(model.pouchPeople.some((p) => p.profileId === UNASSIGNED_PERSON_KEY), false);
  assert.equal(model.rows.some((row) => row.key === "vinod"), false);

  assert.equal(model.allCount, 9);
  assert.equal(model.allIncomeTotal, 398.2);
  assert.equal(model.allExpenseTotal, 77.3);
  assert.equal(model.allNet, 320.9);

  assert.deepEqual(model.totals, {
    totalNet: 295.5,
    pendingNet: 195.5,
    cashPeopleCount: 3,
    hasAnyCashHandedOver: true,
    allCashSettled: false,
    totalPersonalUpi: 20,
    pendingPersonalUpi: 20,
  });
});

test("adversarial: matchesPersonFilter isolates unassigned from named profiles with zero cross-leakage", () => {
  const namedYash = makeEntry("yash", "income", 100, { handledBy: "yash" });
  const paddedRashmi = makeEntry("rashmi", "income", 100, {
    handledBy: "  rashmi  ",
  });
  const legacy = makeEntry("legacy", "income", 100, { handledBy: "guest-1" });
  const undef = makeEntry("undef", "income", 100, {});
  const blank = makeEntry("blank", "expense", 50, { handledBy: "   " });
  const all = [namedYash, paddedRashmi, legacy, undef, blank];

  for (const entry of all) {
    assert.equal(matchesPersonFilter(entry, null), true);
    assert.equal(matchesPersonFilter(entry, undefined), true);
  }

  const matchingIds = (filter: string | null) =>
    all.filter((entry) => matchesPersonFilter(entry, filter)).map((e) => e.id);

  assert.deepEqual(matchingIds("yash"), ["yash"]);
  assert.deepEqual(matchingIds("rashmi"), ["rashmi"]);
  assert.deepEqual(matchingIds("guest-1"), ["legacy"]);
  assert.deepEqual(matchingIds(UNASSIGNED_PERSON_KEY), ["undef", "blank"]);

  // Explicit zero-leakage assertion: no named/legacy entry matches unassigned,
  // and no unassigned entry matches any named profile in either direction.
  const unassignedIds = new Set(matchingIds(UNASSIGNED_PERSON_KEY));
  for (const namedKey of ["yash", "rashmi", "guest-1"]) {
    const namedIds = matchingIds(namedKey);
    for (const id of namedIds) {
      assert.equal(unassignedIds.has(id), false);
    }
  }
  for (const entry of [undef, blank]) {
    assert.equal(matchesPersonFilter(entry, "yash"), false);
    assert.equal(matchesPersonFilter(entry, "rashmi"), false);
    assert.equal(matchesPersonFilter(entry, "guest-1"), false);
  }
  assert.equal(
    matchesPersonFilter(makeEntry("padded", "income", 10, { handledBy: "  " }), "   "),
    false,
    "a blank named filter never matches unassigned rows"
  );
});

test("all-UPI day, zero-net cash profile, and empty day stay paise-safe without crashing", () => {
  const allUpiEntries: LedgerEntry[] = [
    makeEntry("u-y", "income", 500, { mode: "upi", handledBy: "yash" }),
    makeEntry("u-r", "expense", 120, { mode: "upi", handledBy: "rashmi" }),
    makeEntry("u-un", "income", 50, { mode: "upi", handledBy: undefined }),
  ];
  const allUpi = buildPeopleRailModel(allUpiEntries, PROFILES);

  assert.deepEqual(allUpi.pouchPeople, []);
  assert.equal(allUpi.totals.totalNet, 0);
  assert.equal(allUpi.totals.pendingPersonalUpi, 0);
  assert.deepEqual(
    allUpi.rows.map((row) => ({
      key: row.key,
      entryCount: row.entryCount,
      incomeTotal: row.incomeTotal,
      expenseTotal: row.expenseTotal,
      net: row.net,
      hasPouch: row.pouchPerson !== undefined,
      pouchCue: row.pouchCue,
    })),
    [
      {
        key: "yash",
        entryCount: 1,
        incomeTotal: 500,
        expenseTotal: 0,
        net: 500,
        hasPouch: false,
        pouchCue: "UPI only",
      },
      {
        key: "rashmi",
        entryCount: 1,
        incomeTotal: 0,
        expenseTotal: 120,
        net: -120,
        hasPouch: false,
        pouchCue: "UPI only",
      },
      {
        key: UNASSIGNED_PERSON_KEY,
        entryCount: 1,
        incomeTotal: 50,
        expenseTotal: 0,
        net: 50,
        hasPouch: false,
        pouchCue: "UPI only",
      },
    ]
  );
  assert.equal(allUpi.allCount, 3);
  assert.equal(allUpi.allNet, 430);

  // All-UPI day where one person paid from personal UPI: zero physical cash
  // net but a non-zero pouchPerson must still render safely.
  const personalUpi = buildPeopleRailModel(
    [
      makeEntry("u-y", "income", 500, { mode: "upi", handledBy: "yash" }),
      makeEntry("u-r", "expense", 120, {
        mode: "upi",
        handledBy: "rashmi",
        personalUpi: true,
      }),
    ],
    PROFILES
  );
  const rashmiRow = personalUpi.rows.find((row) => row.key === "rashmi");
  assert.ok(rashmiRow?.pouchPerson);
  assert.equal(rashmiRow.pouchPerson.net, 0);
  assert.equal(rashmiRow.pouchPerson.personalUpiOut, 120);
  assert.equal(rashmiRow.pouchCard?.actionKind, "gpay_only");
  assert.equal(personalUpi.totals.totalNet, 0);
  assert.equal(personalUpi.totals.pendingPersonalUpi, 120);

  // A zero-net cash profile (cash in === cash out) still resolves to net 0.
  const zeroNetCash = buildPeopleRailModel(
    [
      makeEntry("z-in", "income", 100, { handledBy: "yash" }),
      makeEntry("z-out", "expense", 100, { handledBy: "yash" }),
    ],
    PROFILES
  );
  assert.equal(zeroNetCash.rows[0].pouchPerson?.net, 0);
  assert.equal(zeroNetCash.rows[0].net, 0);
  assert.equal(zeroNetCash.totals.totalNet, 0);

  // Empty day.
  const empty = buildPeopleRailModel([], PROFILES);
  assert.deepEqual(empty.rows, []);
  assert.deepEqual(empty.pouchPeople, []);
  assert.equal(empty.allCount, 0);
  assert.equal(empty.allNet, 0);
  assert.deepEqual(empty.totals, {
    totalNet: 0,
    pendingNet: 0,
    cashPeopleCount: 0,
    hasAnyCashHandedOver: false,
    allCashSettled: false,
    totalPersonalUpi: 0,
    pendingPersonalUpi: 0,
  });
});
