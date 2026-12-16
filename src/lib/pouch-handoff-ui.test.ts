import assert from "node:assert/strict";
import test from "node:test";
import {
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
