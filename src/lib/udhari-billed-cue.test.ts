import assert from "node:assert/strict";
import test from "node:test";
import {
  formatUdhariBilledAgoCue,
  lookupUdhariBillCutoff,
} from "@/lib/udhari-billed-cue";
import type { UdhariBillCutoff } from "@/types/ledger";

function cutoff(date: string): UdhariBillCutoff {
  return { date, createdAt: `${date}T12:00:00.000Z` };
}

function cue(
  balance: number,
  cutoffDate: UdhariBillCutoff | null,
  options?: { isMonthly?: boolean; todayISO?: string }
): string | null {
  return formatUdhariBilledAgoCue({
    balance,
    isMonthly: options?.isMonthly ?? false,
    cutoff: cutoffDate,
    todayISO: options?.todayISO ?? "2027-01-02",
  });
}

test("billed-ago cue: today, yesterday, 6d, 30d, month/year & leap boundaries", () => {
  // 0d — same day
  assert.equal(cue(500, cutoff("2027-01-02")), "Billed today");
  // 1d — yesterday
  assert.equal(cue(500, cutoff("2027-01-01")), "Billed yesterday");
  // 6d
  assert.equal(cue(500, cutoff("2026-12-27")), "Billed 6d ago");
  // 30d across year boundary (Dec has 31 days)
  assert.equal(cue(500, cutoff("2026-12-03")), "Billed 30d ago");
  // 14d across month/year boundary (matches Android parity test)
  assert.equal(cue(1200, cutoff("2026-12-19")), "Billed 14d ago");
  // Non-leap Feb 2027: Feb 28 -> Mar 1 is 1 day.
  assert.equal(
    cue(250, cutoff("2027-02-28"), { todayISO: "2027-03-01" }),
    "Billed yesterday"
  );
  // Leap Feb 2028: Feb 28 -> Mar 1 is 2 days.
  assert.equal(
    cue(250, cutoff("2028-02-28"), { todayISO: "2028-03-01" }),
    "Billed 2d ago"
  );
  // Surrounding whitespace on both dates is tolerated like Android's trim().
  assert.equal(
    cue(500, cutoff(" 2026-12-27 "), { todayISO: " 2027-01-02 " }),
    "Billed 6d ago"
  );
});

test("billed-ago cue: strictly hidden for Monthly accounts even with a valid cutoff", () => {
  assert.equal(
    cue(14500, cutoff("2026-12-15"), { isMonthly: true }),
    null
  );
  assert.equal(
    cue(14500, cutoff("2027-01-02"), {
      isMonthly: true,
      todayISO: "2027-01-02",
    }),
    null
  );
  // Sanity: the same inputs on a Regular account do show.
  assert.equal(cue(14500, cutoff("2026-12-15")), "Billed 18d ago");
});

test("billed-ago cue: strictly hidden on cleared, zero, dust, advance and non-finite balances", () => {
  const validCutoff = cutoff("2026-12-20");
  for (const balance of [
    0,
    -0,
    0.004,
    0.01,
    -500,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
  ]) {
    assert.equal(
      cue(balance, validCutoff),
      null,
      `Balance ${String(balance)} must hide the cue`
    );
  }
  // Just above the 0.01 threshold shows, matching Android.
  assert.equal(cue(0.02, validCutoff), "Billed 13d ago");
});

test("billed-ago cue: strictly hidden on missing, blank, malformed or future cutoffs", () => {
  assert.equal(cue(500, null), null);
  assert.equal(cue(500, cutoff("")), null);
  assert.equal(cue(500, cutoff("   ")), null);
  assert.equal(cue(500, cutoff("2026-13-40")), null);
  assert.equal(cue(500, cutoff("2026-02-30")), null);
  assert.equal(cue(500, cutoff("not-a-date")), null);
  assert.equal(cue(500, cutoff("2026-12-2")), null);
  assert.equal(cue(500, cutoff("2026-12-20"), { todayISO: "bad-today" }), null);
  // Future cutoff never displays negative days.
  assert.equal(cue(500, cutoff("2027-01-05")), null);
  assert.equal(cue(500, cutoff("2028-01-01")), null);
});

test("lookupUdhariBillCutoff: case-insensitive & trimmed party key lookup", () => {
  const cutoffs = {
    "  Khedekar Caterers ": cutoff("2026-12-19"),
  };
  assert.deepEqual(
    lookupUdhariBillCutoff(cutoffs, "Khedekar Caterers"),
    cutoff("2026-12-19")
  );
  assert.deepEqual(
    lookupUdhariBillCutoff(cutoffs, "  khedekar caterers  "),
    cutoff("2026-12-19")
  );
  assert.deepEqual(
    lookupUdhariBillCutoff(
      { "  Khedekar Caterers ": cutoff("2026-12-19") },
      "KHEDEKAR CATERERS"
    ),
    cutoff("2026-12-19")
  );
  assert.equal(lookupUdhariBillCutoff(cutoffs, "Yojak Bhide"), null);
  assert.equal(lookupUdhariBillCutoff(cutoffs, "   "), null);
  assert.equal(lookupUdhariBillCutoff(null, "Khedekar Caterers"), null);
  assert.equal(lookupUdhariBillCutoff(undefined, "Khedekar Caterers"), null);

  // End-to-end lookup + cue for a trimmed/case-variant key.
  const found = lookupUdhariBillCutoff(cutoffs, " khedekar caterers ");
  assert.equal(cue(600, found), "Billed 14d ago");
  // Settled ₹0 stays hidden even with the matched cutoff.
  assert.equal(cue(0, found), null);
});
