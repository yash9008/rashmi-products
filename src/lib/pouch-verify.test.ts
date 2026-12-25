import assert from "node:assert/strict";
import test from "node:test";
import type { PouchCheckpoint } from "@/lib/pouch-checkpoint";
import {
  evaluatePouchCountInput,
  isPouchVerificationDue,
  previousIsoDate,
  resolvePouchCutoffTargets,
} from "@/lib/pouch-verify";
import type { DaySummary } from "@/types/ledger";

function makeSummary(input: Partial<DaySummary> & { date: string }): DaySummary {
  const openingCash = input.openingCash ?? 0;
  const cashIncome = input.cashIncome ?? 0;
  const upiIncome = input.upiIncome ?? 0;
  const cashExpenses = input.cashExpenses ?? 0;
  const upiExpenses = input.upiExpenses ?? 0;
  const cashAdded = input.cashAdded ?? 0;
  const cashDeposited = input.cashDeposited ?? 0;
  const upiChangeReimbursed = input.upiChangeReimbursed ?? 0;
  const closingCash =
    input.closingCash ??
    openingCash +
      cashAdded -
      cashDeposited +
      cashIncome -
      cashExpenses +
      upiChangeReimbursed;
  const actualCashCount = input.actualCashCount ?? null;
  const effectiveClosingCash =
    input.effectiveClosingCash ??
    (actualCashCount !== null ? actualCashCount : closingCash);
  const countVariance =
    input.countVariance ??
    (actualCashCount !== null
      ? Math.round((actualCashCount - closingCash) * 100) / 100
      : null);

  return {
    date: input.date,
    openingCash,
    openingSource: input.openingSource ?? "zero",
    carriedFromDate: input.carriedFromDate ?? null,
    carriedFromActualCount: input.carriedFromActualCount ?? false,
    cashAdded,
    cashAddedSource: input.cashAddedSource ?? "pocket",
    cashDeposited,
    cashDepositedTarget: input.cashDepositedTarget ?? "bank",
    cashIncome,
    upiIncome,
    upiChangeReimbursed,
    totalIncome: input.totalIncome ?? cashIncome + upiIncome,
    cashExpenses,
    upiExpenses,
    totalExpenses: input.totalExpenses ?? cashExpenses + upiExpenses,
    operatingNet: input.operatingNet ?? 0,
    dayNet: input.dayNet ?? 0,
    cashDayNet:
      input.cashDayNet ?? cashIncome - cashExpenses + upiChangeReimbursed,
    upiNet: input.upiNet ?? -upiChangeReimbursed,
    closingCash,
    effectiveClosingCash,
    hasCashShortfall: input.hasCashShortfall ?? closingCash < 0,
    cashShortfallAmount:
      input.cashShortfallAmount ?? (closingCash < 0 ? Math.abs(closingCash) : 0),
    actualCashCount,
    countVariance,
    incomeCount: input.incomeCount ?? 0,
    expenseCount: input.expenseCount ?? 0,
    cashIncomeCount: input.cashIncomeCount ?? 0,
    cashExpenseCount: input.cashExpenseCount ?? 0,
    upiIncomeCount: input.upiIncomeCount ?? 0,
    upiExpenseCount: input.upiExpenseCount ?? 0,
  };
}

test("Dec 20/21 cutoff mismatch: counting before today's cash flags the prior day instead of a false variance", () => {
  const dec20 = makeSummary({
    date: "2026-12-20",
    openingCash: 95_000,
    closingCash: 100_295,
  });
  const dec21 = makeSummary({
    date: "2026-12-21",
    openingSource: "carried",
    carriedFromDate: "2026-12-20",
    openingCash: 100_295,
    cashIncome: 4_569,
    cashExpenses: 1_400,
    closingCash: 103_464,
  });
  const allSummaries = {
    "2026-12-20": dec20,
    "2026-12-21": dec21,
  };

  const targets = resolvePouchCutoffTargets(dec21, allSummaries, "continuous");
  assert.equal(targets.priorDate, "2026-12-20");
  assert.equal(targets.priorExpectedCash, 100_295);
  assert.equal(targets.todayDate, "2026-12-21");
  assert.equal(targets.todayExpectedCash, 103_464);
  assert.equal(targets.hasTodayCashActivity, true);
  assert.equal(targets.showCutoffToggle, true);
  assert.equal(targets.defaultCutoff, "today");

  // Owner counted the pouch before adding 21 Dec's cash while on "Including today".
  const asToday = evaluatePouchCountInput({
    rawInput: "100295",
    cutoff: "today",
    targets,
  });
  assert.ok(asToday);
  assert.equal(asToday.targetDate, "2026-12-21");
  assert.equal(asToday.expectedCash, 103_464);
  assert.equal(asToday.variance, -3_169);
  assert.equal(asToday.matchesPriorInstead, true);
  assert.equal(asToday.requiresExplicitConfirm, true);

  // Switching to "Before today" targets 20 Dec and yields an exact match.
  const asPrior = evaluatePouchCountInput({
    rawInput: "100295",
    cutoff: "prior",
    targets,
  });
  assert.ok(asPrior);
  assert.equal(asPrior.targetDate, "2026-12-20");
  assert.equal(asPrior.expectedCash, 100_295);
  assert.equal(asPrior.variance, 0);
  assert.equal(asPrior.matchesPriorInstead, false);
  assert.equal(asPrior.requiresExplicitConfirm, false);
});

test("month-boundary and cashBoxMode guards never leak prior-month cash", () => {
  const nov30 = makeSummary({
    date: "2026-11-30",
    openingCash: 40_000,
    cashIncome: 10_000,
    closingCash: 50_000,
    actualCashCount: 50_000,
  });
  const dec1Reset = makeSummary({
    date: "2026-12-01",
    openingSource: "month-reset",
    openingCash: 0,
    cashIncome: 250,
    closingCash: 250,
  });
  const monthlyTargets = resolvePouchCutoffTargets(
    dec1Reset,
    { "2026-11-30": nov30, "2026-12-01": dec1Reset },
    "monthly-reset"
  );
  assert.equal(monthlyTargets.priorDate, null);
  assert.equal(monthlyTargets.priorExpectedCash, null);
  assert.equal(monthlyTargets.priorExistingCount, null);
  assert.equal(monthlyTargets.hasTodayCashActivity, true);
  assert.equal(monthlyTargets.showCutoffToggle, false);
  // Even an explicit "prior" request falls back to today when there is no prior target.
  const fallback = evaluatePouchCountInput({
    rawInput: "250",
    cutoff: "prior",
    targets: monthlyTargets,
  });
  assert.ok(fallback);
  assert.equal(fallback.targetDate, "2026-12-01");
  assert.equal(fallback.expectedCash, 250);

  const dec1Carried = makeSummary({
    date: "2026-12-01",
    openingSource: "carried",
    carriedFromDate: "2026-11-30",
    openingCash: 50_000,
    cashIncome: 1_200,
    closingCash: 51_200,
  });
  const continuousTargets = resolvePouchCutoffTargets(
    dec1Carried,
    { "2026-11-30": nov30, "2026-12-01": dec1Carried },
    "continuous"
  );
  assert.equal(continuousTargets.priorDate, "2026-11-30");
  assert.equal(continuousTargets.priorExpectedCash, 50_000);
  assert.equal(continuousTargets.priorExistingCount, 50_000);
  assert.equal(continuousTargets.showCutoffToggle, true);

  // Same carried day in daily-zero must never offer a prior target.
  const dailyZeroTargets = resolvePouchCutoffTargets(
    dec1Carried,
    { "2026-11-30": nov30, "2026-12-01": dec1Carried },
    "daily-zero"
  );
  assert.equal(dailyZeroTargets.priorDate, null);
  assert.equal(dailyZeroTargets.showCutoffToggle, false);
  assert.equal(dailyZeroTargets.priorExpectedCash, null);

  // A cross-month carriedFromDate must be ignored in monthly-reset.
  const crossMonthMonthly = resolvePouchCutoffTargets(
    dec1Carried,
    { "2026-11-30": nov30, "2026-12-01": dec1Carried },
    "monthly-reset"
  );
  assert.equal(crossMonthMonthly.priorDate, null);
  assert.equal(crossMonthMonthly.showCutoffToggle, false);
});

test("prior day with an existing variance keeps book closing and paise math never yields -0", () => {
  const dec20 = makeSummary({
    date: "2026-12-20",
    openingCash: 1_000.1,
    closingCash: 1_000.1,
    actualCashCount: 999.9,
    effectiveClosingCash: 999.9,
  });
  const dec21 = makeSummary({
    date: "2026-12-21",
    openingSource: "carried",
    carriedFromDate: "2026-12-20",
    openingCash: 999.9,
    closingCash: 999.9,
  });
  const targets = resolvePouchCutoffTargets(
    dec21,
    { "2026-12-20": dec20, "2026-12-21": dec21 },
    "continuous"
  );
  // Must be the book closing (1000.1), not effectiveClosingCash (999.9).
  assert.equal(targets.priorExpectedCash, 1_000.1);
  assert.equal(targets.priorExistingCount, 999.9);

  const priorEval = evaluatePouchCountInput({
    rawInput: "1000.10",
    cutoff: "prior",
    targets,
  });
  assert.ok(priorEval);
  assert.equal(priorEval.expectedCash, 1_000.1);
  assert.equal(priorEval.parsed, 1_000.1);
  assert.equal(priorEval.variance, 0);
  assert.equal(Object.is(priorEval.variance, -0), false);
  assert.equal(priorEval.requiresExplicitConfirm, false);

  const todayEval = evaluatePouchCountInput({
    rawInput: "999.90",
    cutoff: "today",
    targets,
  });
  assert.ok(todayEval);
  assert.equal(todayEval.variance, 0);
  assert.equal(Object.is(todayEval.variance, -0), false);
  assert.equal(todayEval.matchesPriorInstead, false);

  const zeroExpectedTargets = {
    ...targets,
    todayExpectedCash: 0.3,
  };
  const paiseEval = evaluatePouchCountInput({
    rawInput: "0.30",
    cutoff: "today",
    targets: zeroExpectedTargets,
  });
  assert.ok(paiseEval);
  assert.equal(paiseEval.variance, 0);
  assert.equal(Object.is(paiseEval.variance, -0), false);

  const negativeZeroEval = evaluatePouchCountInput({
    rawInput: "-0",
    cutoff: "today",
    targets: { ...targets, todayExpectedCash: 0 },
  });
  assert.ok(negativeZeroEval);
  assert.equal(negativeZeroEval.parsed, 0);
  assert.equal(Object.is(negativeZeroEval.parsed, -0), false);
  assert.equal(negativeZeroEval.variance, 0);
  assert.equal(Object.is(negativeZeroEval.variance, -0), false);

  // Invalid input never produces a count.
  assert.equal(
    evaluatePouchCountInput({ rawInput: "", cutoff: "today", targets }),
    null
  );
  assert.equal(
    evaluatePouchCountInput({ rawInput: "   ", cutoff: "today", targets }),
    null
  );
  assert.equal(
    evaluatePouchCountInput({ rawInput: "-5", cutoff: "today", targets }),
    null
  );
  assert.equal(
    evaluatePouchCountInput({ rawInput: "abc", cutoff: "today", targets }),
    null
  );
  assert.equal(
    evaluatePouchCountInput({ rawInput: "Infinity", cutoff: "today", targets }),
    null
  );
});

test("10-day cadence boundary and UTC date rollover", () => {
  const checkpoint = (daysSince: number): PouchCheckpoint => ({
    verifiedDate: "2026-12-10",
    verifiedAmount: 1_000,
    newCashSince: 50,
    daysSince,
    isSameDay: false,
  });

  assert.equal(isPouchVerificationDue(null), false);
  assert.equal(isPouchVerificationDue(checkpoint(9)), false);
  assert.equal(isPouchVerificationDue(checkpoint(10)), true);
  assert.equal(isPouchVerificationDue(checkpoint(15)), true);
  assert.equal(isPouchVerificationDue(checkpoint(9), 10), false);
  assert.equal(isPouchVerificationDue(checkpoint(10), 10), true);

  assert.equal(previousIsoDate("2026-03-01"), "2026-02-28");
  assert.equal(previousIsoDate("2024-03-01"), "2024-02-29");
  assert.equal(previousIsoDate("2026-01-01"), "2025-12-31");
  assert.equal(previousIsoDate("2026-02-30"), null);
  assert.equal(previousIsoDate("2026-13-01"), null);
  assert.equal(previousIsoDate("2026-2-1"), null);
  assert.equal(previousIsoDate(""), null);
});
