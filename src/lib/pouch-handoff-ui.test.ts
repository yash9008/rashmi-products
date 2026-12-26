import assert from "node:assert/strict";
import test from "node:test";
import type { PocketPersonSummary } from "@/lib/cash-profiles";
import {
  computePouchHandoffTotals,
  formatPouchPersonCardModel,
  isPouchHandoffSettled,
  pouchHandoffTitle,
  shouldCollapsePouchHandoff,
  type PouchHandoffPerson,
} from "@/lib/pouch-handoff-ui";

const people: PouchHandoffPerson[] = [
  { profileId: "yash", net: 332 },
  { profileId: "rashmi", net: 3476 },
];

test("today stays expanded even when every person is settled", () => {
  const handedOver = { yash: true, rashmi: true };
  assert.equal(
    shouldCollapsePouchHandoff({
      isToday: true,
      people,
      handedOver,
    }),
    false
  );
  assert.match(pouchHandoffTitle(true), /Today's Pouch Handoff/);
});

test("settled past day collapses by default, including net-zero people", () => {
  const mixedPeople: PouchHandoffPerson[] = [
    { profileId: "yash", net: 332 },
    { profileId: "rashmi", net: -500 },
    { profileId: "vinod", net: 0 },
  ];
  assert.equal(
    shouldCollapsePouchHandoff({
      isToday: false,
      people: mixedPeople,
      // vinod has net 0 and needs no tick; the others are explicitly settled.
      handedOver: { yash: true, rashmi: true },
    }),
    true
  );
  assert.equal(pouchHandoffTitle(false), "Cash in Pocket · Pouch Handoff");
});

test("past day stays expanded while any person is still not handed over", () => {
  assert.equal(
    shouldCollapsePouchHandoff({
      isToday: false,
      people,
      handedOver: { yash: true },
    }),
    false
  );
});

test("active person filter in the strip keeps a settled past day expanded", () => {
  assert.equal(
    shouldCollapsePouchHandoff({
      isToday: false,
      people,
      handedOver: { yash: true, rashmi: true },
      activePersonFilter: "yash",
    }),
    false
  );
});

test("manual expand overrides settled past-day collapse; unrelated filter does not", () => {
  const settled = { yash: true, rashmi: true };
  assert.equal(
    shouldCollapsePouchHandoff({
      isToday: false,
      people,
      handedOver: settled,
      manuallyExpanded: true,
    }),
    false
  );
  assert.equal(
    shouldCollapsePouchHandoff({
      isToday: false,
      people,
      handedOver: settled,
      activePersonFilter: "someone-else",
    }),
    true
  );
});

test("settled helper requires at least one person", () => {
  assert.equal(isPouchHandoffSettled([]), false);
  assert.equal(
    isPouchHandoffSettled([{ profileId: "vinod", net: 0 }]),
    true
  );
});

test("personal UPI owed keeps a net-zero person unsettled until ticked", () => {
  const withPersonalUpi: PouchHandoffPerson[] = [
    { profileId: "yash", net: 0, personalUpiOut: 1320 },
  ];
  assert.equal(isPouchHandoffSettled(withPersonalUpi), false);
  assert.equal(
    isPouchHandoffSettled(withPersonalUpi, { yash: true }),
    true
  );
  // Same person with zero personal UPI settled immediately.
  assert.equal(
    isPouchHandoffSettled([{ profileId: "yash", net: 0, personalUpiOut: 0 }]),
    true
  );
});

test("cash + personal UPI on the same person needs a tick even when net is zero or positive", () => {
  const mixed: PouchHandoffPerson[] = [
    { profileId: "yash", net: 500, personalUpiOut: 50 },
  ];
  assert.equal(isPouchHandoffSettled(mixed), false);
  assert.equal(isPouchHandoffSettled(mixed, { yash: true }), true);

  const netZeroWithPersonal = [
    { profileId: "rashmi", net: 0, personalUpiOut: 250 },
  ];
  assert.equal(isPouchHandoffSettled(netZeroWithPersonal), false);
});

test("pouch-settled own change leaves net ₹900 and needs a tick before settling", () => {
  const changePeople: PouchHandoffPerson[] = [
    { profileId: "yash", net: 900, personalUpiOut: 0 },
  ];
  assert.equal(
    shouldCollapsePouchHandoff({ isToday: false, people: changePeople }),
    false
  );
  assert.equal(
    shouldCollapsePouchHandoff({
      isToday: false,
      people: changePeople,
      handedOver: { yash: true },
    }),
    true
  );
});

test("totals: mixed signs summing to zero track pending cash across partial ticks", () => {
  const mixed: PouchHandoffPerson[] = [
    { profileId: "yash", net: 500 },
    { profileId: "rashmi", net: -500 },
  ];
  const initial = computePouchHandoffTotals(mixed);
  assert.equal(initial.totalNet, 0);
  assert.equal(Object.is(initial.totalNet, -0), false);
  assert.equal(initial.pendingNet, 0);
  assert.equal(initial.cashPeopleCount, 2);
  assert.equal(initial.allCashSettled, false);
  assert.equal(initial.hasAnyCashHandedOver, false);

  const oneTicked = computePouchHandoffTotals(mixed, { yash: true });
  assert.equal(oneTicked.pendingNet, -500);
  assert.equal(oneTicked.hasAnyCashHandedOver, true);
  assert.equal(oneTicked.allCashSettled, false);

  const bothTicked = computePouchHandoffTotals(mixed, {
    yash: true,
    rashmi: true,
  });
  assert.equal(bothTicked.pendingNet, 0);
  assert.equal(bothTicked.allCashSettled, true);
});

test("totals: floating-point paise precision rounds to exact rupees", () => {
  const decimal: PouchHandoffPerson[] = [
    { profileId: "yash", net: 100.1 },
    { profileId: "rashmi", net: 200.2 },
  ];
  const totals = computePouchHandoffTotals(decimal);
  assert.equal(totals.totalNet, 300.3);
  assert.equal(
    computePouchHandoffTotals(decimal, { yash: true }).pendingNet,
    200.2
  );
});

test("totals: 1 cash person + 1 personal-UPI-only person", () => {
  const mixed: PouchHandoffPerson[] = [
    { profileId: "yash", net: 6352, personalUpiOut: 0 },
    { profileId: "rashmi", net: 0, personalUpiOut: 500 },
  ];
  const totals = computePouchHandoffTotals(mixed);
  assert.equal(totals.cashPeopleCount, 1);
  assert.equal(totals.totalNet, 6352);
  assert.equal(totals.totalPersonalUpi, 500);
  assert.equal(totals.pendingPersonalUpi, 500);
  assert.equal(totals.allCashSettled, false);

  const ticked = computePouchHandoffTotals(mixed, { rashmi: true });
  assert.equal(ticked.pendingNet, 6352);
  assert.equal(ticked.hasAnyCashHandedOver, false);
  assert.equal(ticked.pendingPersonalUpi, 0);
});

test("totals: empty people array yields zeroed totals", () => {
  const totals = computePouchHandoffTotals([]);
  assert.equal(totals.totalNet, 0);
  assert.equal(totals.pendingNet, 0);
  assert.equal(totals.cashPeopleCount, 0);
  assert.equal(totals.hasAnyCashHandedOver, false);
  assert.equal(totals.allCashSettled, false);
  assert.equal(totals.totalPersonalUpi, 0);
  assert.equal(totals.pendingPersonalUpi, 0);
});

test("past day with only personal UPI pending stays expanded until handed over", () => {
  const people: PouchHandoffPerson[] = [
    { profileId: "yash", net: 0, personalUpiOut: 1320 },
  ];
  assert.equal(
    shouldCollapsePouchHandoff({ isToday: false, people }),
    false
  );
  assert.equal(
    shouldCollapsePouchHandoff({
      isToday: false,
      people,
      handedOver: { yash: true },
    }),
    true
  );
});

function personSummary(
  overrides: Partial<PocketPersonSummary> &
    Pick<PocketPersonSummary, "profileId" | "name" | "net">
): PocketPersonSummary {
  return {
    cashIn: 0,
    cashOut: 0,
    ownChangeTotal: 0,
    ownChangeCash: 0,
    ownChangeUpi: 0,
    ownChangePouch: 0,
    personalUpiOut: 0,
    ...overrides,
  };
}

test("card model: Rashmi's pouch-change case adds up to −₹58 without ₹212 contradiction", () => {
  const model = formatPouchPersonCardModel(
    personSummary({
      profileId: "rashmi",
      name: "Rashmi",
      cashIn: 1654,
      ownChangeTotal: 212,
      ownChangePouch: 212,
      cashOut: 1500,
      net: -58,
      personalUpiOut: 0,
    })
  );
  assert.equal(model.effectiveIn, 1442);
  assert.equal(model.actionKind, "take");
  assert.equal(model.actionAmount, 58);
  assert.equal(model.actionLabel, "Take ₹58 from pouch");
  assert.doesNotMatch(model.actionLabel, /₹212/);
  assert.equal(model.mathLine, "In ₹1,442 · Out ₹1,500");
  assert.equal(model.gpayBack, 0);
  assert.equal(
    model.ownChangeNote,
    "Includes ₹212 own change (Collected ₹1,654)"
  );
});

test("card model: Yash's cash + personal UPI keeps GPay back as a separate pill", () => {
  const model = formatPouchPersonCardModel(
    personSummary({
      profileId: "yash",
      name: "Yash",
      cashIn: 7752,
      cashOut: 500,
      net: 7252,
      personalUpiOut: 1294,
    })
  );
  assert.equal(model.effectiveIn, 7752);
  assert.equal(model.actionKind, "put");
  assert.equal(model.actionLabel, "Put ₹7,252 in pouch");
  assert.equal(model.gpayBack, 1294);
  assert.equal(model.mathLine, "In ₹7,752 · Out ₹500");
  assert.equal(model.ownChangeNote, null);
});

test("card model: personal-UPI-only person never duplicates GPay back", () => {
  const model = formatPouchPersonCardModel(
    personSummary({
      profileId: "rashmi",
      name: "Rashmi",
      net: 0,
      personalUpiOut: 450,
    })
  );
  assert.equal(model.actionKind, "gpay_only");
  assert.equal(model.actionLabel, "GPay back ₹450");
  assert.equal(model.gpayBack, 0);
  assert.equal(model.mathLine, "Own UPI expense");
});

test("card model: change reimbursed via GPay keeps effectiveIn equal to cashIn", () => {
  const model = formatPouchPersonCardModel(
    personSummary({
      profileId: "yash",
      name: "Yash",
      cashIn: 500,
      ownChangeTotal: 212,
      ownChangeUpi: 212,
      net: 500,
      personalUpiOut: 212,
    })
  );
  assert.equal(model.effectiveIn, 500);
  assert.equal(model.actionKind, "put");
  assert.equal(model.actionLabel, "Put ₹500 in pouch");
  assert.equal(model.gpayBack, 212);
  assert.equal(model.mathLine, "In ₹500");
  assert.equal(model.ownChangeNote, null);
});

test("card model: paise precision has no floating-point drift", () => {
  const model = formatPouchPersonCardModel(
    personSummary({
      profileId: "yash",
      name: "Yash",
      cashIn: 500,
      ownChangeTotal: 211.5,
      ownChangePouch: 211.5,
      net: 288.5,
    })
  );
  assert.equal(model.effectiveIn, 288.5);
  assert.equal(model.actionKind, "put");
  assert.equal(model.actionAmount, 288.5);
  assert.equal(model.mathLine, "In ₹288.5");
});
