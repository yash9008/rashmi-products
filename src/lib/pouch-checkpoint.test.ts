import assert from "node:assert/strict";
import test from "node:test";
import {
  findLatestPouchCheckpoint,
  type PouchCheckpoint,
} from "@/lib/pouch-checkpoint";
import type { DayRecord } from "@/types/ledger";

type PouchDay = Pick<DayRecord, "date" | "actualCashCount">;

function day(date: string, actualCashCount: number | null): PouchDay {
  return { date, actualCashCount };
}

function daysByDate(...records: PouchDay[]): Record<string, PouchDay> {
  return Object.fromEntries(records.map((record) => [record.date, record]));
}

test("monthly-reset ignores a previous-month checkpoint while continuous carries it", () => {
  const days = daysByDate(
    day("2026-11-29", 1_00_400),
    day("2026-12-20", null)
  );

  const monthly = findLatestPouchCheckpoint(
    days,
    "2026-12-20",
    1_20_000,
    "monthly-reset"
  );
  assert.equal(monthly, null);

  const continuous = findLatestPouchCheckpoint(
    days,
    "2026-12-20",
    1_20_000,
    "continuous"
  );
  assert.ok(continuous);
  assert.equal(continuous.verifiedDate, "2026-11-29");
  assert.equal(continuous.verifiedAmount, 1_00_400);
  assert.equal(continuous.newCashSince, 19_600);
  assert.equal(continuous.daysSince, 21);
  assert.equal(continuous.isSameDay, false);
});

test("monthly-reset keeps a checkpoint from the same month", () => {
  const days = daysByDate(
    day("2026-12-01", 50_000),
    day("2026-12-20", null)
  );
  const checkpoint = findLatestPouchCheckpoint(
    days,
    "2026-12-15",
    55_250,
    "monthly-reset"
  );
  assert.ok(checkpoint);
  assert.equal(checkpoint.verifiedDate, "2026-12-01");
  assert.equal(checkpoint.daysSince, 14);
});

test("a future checkpoint never leaks into an earlier viewed day", () => {
  const days = daysByDate(
    day("2026-12-10", 90_000),
    day("2026-12-20", 1_00_400)
  );
  const checkpoint = findLatestPouchCheckpoint(
    days,
    "2026-12-15",
    95_000,
    "continuous"
  );
  assert.ok(checkpoint);
  assert.equal(checkpoint.verifiedDate, "2026-12-10");
  assert.equal(checkpoint.verifiedAmount, 90_000);
  assert.equal(checkpoint.newCashSince, 5_000);
  assert.equal(checkpoint.daysSince, 5);
  assert.equal(checkpoint.isSameDay, false);

  // With no earlier checkpoint, a future-only count resolves to null.
  assert.equal(
    findLatestPouchCheckpoint(
      daysByDate(day("2026-12-20", 1_00_400)),
      "2026-12-15",
      95_000,
      "continuous"
    ),
    null
  );
});

test("newCashSince uses exact paise math for positive, negative, and zero cases", () => {
  // Positive with float-prone decimals: 100400.1 − 100400 = 0.1, not drift.
  const positive = findLatestPouchCheckpoint(
    daysByDate(day("2026-12-10", 1_00_400.1)),
    "2026-12-20",
    1_45_000.2,
    "continuous"
  );
  assert.ok(positive);
  assert.equal(positive.newCashSince, 44_600.1);

  // Negative: expenses exceeded cash-in since the bundle.
  const negative = findLatestPouchCheckpoint(
    daysByDate(day("2026-12-10", 1_00_400.05)),
    "2026-12-20",
    1_00_400.1,
    "continuous"
  );
  assert.ok(negative);
  assert.equal(negative.newCashSince, 0.05);
  const short = findLatestPouchCheckpoint(
    daysByDate(day("2026-12-10", 1_00_400)),
    "2026-12-20",
    99_999.7,
    "continuous"
  );
  assert.ok(short);
  assert.equal(short.newCashSince, -400.3);
  assert.equal(Object.is(short.newCashSince, -0), false);

  // Same day with equal closing cash is an exact zero, never -0.
  const zero = findLatestPouchCheckpoint(
    daysByDate(day("2026-12-20", 1_00_400)),
    "2026-12-20",
    1_00_400,
    "continuous"
  );
  assert.ok(zero);
  assert.equal(zero.newCashSince, 0);
  assert.equal(Object.is(zero.newCashSince, -0), false);
  assert.equal(zero.daysSince, 0);
  assert.equal(zero.isSameDay, true);
});

test("picks the latest checkpoint and falls back when it is cleared", () => {
  const withBoth = daysByDate(
    day("2026-12-10", 2_10_000),
    day("2026-12-20", 1_00_400)
  );
  const latest = findLatestPouchCheckpoint(
    withBoth,
    "2026-12-22",
    1_44_600,
    "continuous"
  );
  assert.ok(latest);
  assert.equal(latest.verifiedDate, "2026-12-20");
  assert.equal(latest.verifiedAmount, 1_00_400);
  assert.equal(latest.newCashSince, 44_200);
  assert.equal(latest.daysSince, 2);

  const cleared = daysByDate(
    day("2026-12-10", 2_10_000),
    day("2026-12-20", null)
  );
  const fallback = findLatestPouchCheckpoint(
    cleared,
    "2026-12-22",
    1_44_600,
    "continuous"
  );
  assert.ok(fallback);
  assert.equal(fallback.verifiedDate, "2026-12-10");
  assert.equal(fallback.verifiedAmount, 2_10_000);
  assert.equal(fallback.newCashSince, -65_400);
  assert.equal(fallback.daysSince, 12);
});

test("rejects negative or non-finite actualCashCount values", () => {
  const days = daysByDate(
    day("2026-12-05", -100),
    day("2026-12-06", Number.NaN),
    day("2026-12-07", Number.POSITIVE_INFINITY),
    day("2026-12-08", Number.NEGATIVE_INFINITY),
    day("2026-12-09", null)
  );
  assert.equal(
    findLatestPouchCheckpoint(days, "2026-12-20", 1_00_000, "continuous"),
    null
  );

  // A valid record still wins over invalid ones.
  const mixed = { ...days, "2026-12-11": day("2026-12-11", 0) };
  const checkpoint: PouchCheckpoint | null = findLatestPouchCheckpoint(
    mixed,
    "2026-12-20",
    500,
    "continuous"
  );
  assert.deepEqual(checkpoint, {
    verifiedDate: "2026-12-11",
    verifiedAmount: 0,
    newCashSince: 500,
    daysSince: 9,
    isSameDay: false,
  });
});

test("daily-zero only applies a same-day checkpoint", () => {
  const days = daysByDate(
    day("2026-12-19", 25_000),
    day("2026-12-20", null)
  );
  assert.equal(
    findLatestPouchCheckpoint(days, "2026-12-20", 5_000, "daily-zero"),
    null
  );
  const sameDay = findLatestPouchCheckpoint(
    daysByDate(day("2026-12-20", 5_000)),
    "2026-12-20",
    5_000,
    "daily-zero"
  );
  assert.ok(sameDay);
  assert.equal(sameDay.isSameDay, true);
});
