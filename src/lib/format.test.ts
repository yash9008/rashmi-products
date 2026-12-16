import assert from "node:assert/strict";
import test from "node:test";
import {
  formatSidebarDayParts,
  groupSidebarDaysByMonth,
} from "@/lib/format";

test("formatSidebarDayParts pads nothing and keeps UTC weekday safe", () => {
  assert.deepEqual(formatSidebarDayParts("2026-12-01"), {
    day: 1,
    weekday: "Tue",
  });
  assert.deepEqual(formatSidebarDayParts("2026-12-09"), {
    day: 9,
    weekday: "Wed",
  });
  assert.deepEqual(formatSidebarDayParts("2026-12-16"), {
    day: 16,
    weekday: "Wed",
  });
});

test("groupSidebarDaysByMonth splits a cross-month boundary without repeating the year", () => {
  const days = [
    { date: "2026-12-01", id: "a" },
    { date: "2026-11-30", id: "b" },
  ];
  const groups = groupSidebarDaysByMonth(days, "2026-12-16");
  assert.equal(groups.length, 2);
  assert.equal(groups[0].yearMonth, "2026-12");
  assert.equal(groups[0].label, "December");
  assert.deepEqual(groups[0].days, [days[0]]);
  assert.equal(groups[1].yearMonth, "2026-11");
  assert.equal(groups[1].label, "November");
  assert.deepEqual(groups[1].days, [days[1]]);
});

test("groupSidebarDaysByMonth labels prior-year groups with the year", () => {
  const days = [
    { date: "2027-01-02", id: "a" },
    { date: "2026-12-31", id: "b" },
  ];
  const groups = groupSidebarDaysByMonth(days, "2027-01-02");
  assert.equal(groups.length, 2);
  assert.equal(groups[0].label, "January");
  assert.equal(groups[1].label, "December 2026");
  assert.deepEqual(groups[1].days, [days[1]]);
});

test("groupSidebarDaysByMonth handles empty input and omitted reference date", () => {
  assert.deepEqual(groupSidebarDaysByMonth([], "2026-12-16"), []);
  assert.deepEqual(groupSidebarDaysByMonth([]), []);

  const single = [{ date: "2026-12-16" }];
  const groups = groupSidebarDaysByMonth(single);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].yearMonth, "2026-12");
  assert.equal(groups[0].label, "December");
  assert.deepEqual(groups[0].days, single);
});

test("groupSidebarDaysByMonth preserves order and only groups consecutive months", () => {
  const days = [
    { date: "2026-12-16", id: "a" },
    { date: "2026-11-30", id: "b" },
    { date: "2026-12-01", id: "c" },
  ];
  const groups = groupSidebarDaysByMonth(days, "2026-12-16");
  assert.deepEqual(
    groups.map((g) => [g.yearMonth, g.days.map((d) => d.id)]),
    [
      ["2026-12", ["a"]],
      ["2026-11", ["b"]],
      ["2026-12", ["c"]],
    ]
  );
});
