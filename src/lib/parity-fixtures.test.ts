import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  computeDaySummary,
  computeMonthlyStatement,
  computePeriodStatement,
} from "@/lib/accounting";
import {
  computePouchHandoff,
  DEFAULT_CASH_PROFILES,
  resolveEffectiveHandledBy,
  sanitizeEntrySettlementFields,
} from "@/lib/cash-profiles";
import {
  computeChangeFromReceived,
  getCustomerGaveQuickChips,
} from "@/lib/change-given";
import {
  movePartyChannelOverride,
  resolvePartyChannel,
  toPaise,
} from "@/lib/party-channels";
import {
  normalizeSaleLineItems,
  resolvePartyProductRate,
  sumSaleLineItems,
} from "@/lib/party-rates";
import {
  aggregateKitchenPrep,
  computePreOrderKpis,
  planPreOrderDelivery,
} from "@/lib/preorders";
import { computePriorMonthBagState } from "@/lib/prior-month-bag";
import { createEmptyStore } from "@/lib/storage";
import {
  applySyncOperationToStore,
  coalesceOutbox,
  mergeSyncPullIntoStore,
} from "@/lib/sync-merge";
import {
  buildCustomerWhatsAppBill,
  computeUdhariCustomerSummaries,
  computeUdhariMonthCohorts,
  computeUdhariOrderAmount,
  computeUdhariPaymentMonthAttributions,
  createManualDateCutoff,
  filterUdhariCustomersForView,
  formatUdhariPaymentCashbookCue,
  getLoggedBranchTotalsForDate,
  groupDayUdhariOrders,
  pickNextUnloggedBranch,
  resolveBillCutoffBoundary,
  resolveCustomerBranches,
} from "@/lib/udhari";
import type {
  CashBoxMode,
  CustomerChannel,
  DayRecord,
  LedgerEntry,
  LedgerStore,
  PartyRateMap,
  PreOrder,
  PreOrderSettlementMode,
  ProductItem,
  ProductUnit,
  UdhariBillCutoff,
  UdhariOrder,
  UdhariPayment,
} from "@/types/ledger";
import type {
  SyncLedgerEntryRow,
  SyncOperation,
  SyncPullResponse,
  SyncSettingsRow,
} from "@/types/sync";

interface FixtureFile {
  schemaVersion: number;
  currency: string;
  moneyUnit: string;
  roundingRule: string;
  fixtures: ParityFixture[];
}

interface ParityFixture {
  id: string;
  suite: string;
  kind: string;
  title: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  input: Record<string, any>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  expected: Record<string, any>;
}

const FIXTURES_PATH = path.resolve(
  process.cwd(),
  "tests/parity/golden-fixtures.json"
);
const fixtureFile = JSON.parse(
  fs.readFileSync(FIXTURES_PATH, "utf8")
) as FixtureFile;

function assertPaise(actual: number, expectedPaise: number, label: string) {
  assert.equal(
    toPaise(actual),
    expectedPaise,
    `${label}: expected ${expectedPaise} paise (₹${expectedPaise / 100}), got ${toPaise(actual)} paise (₹${actual})`
  );
}

function buildDayMap(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  rawDays: Record<string, any> | undefined
): Record<string, DayRecord> {
  const days: Record<string, DayRecord> = {};
  if (!rawDays) return days;
  for (const [date, raw] of Object.entries(rawDays)) {
    days[date] = {
      date,
      entries: (raw.entries ?? []) as LedgerEntry[],
      openingCashOverride:
        raw.openingCashOverride !== undefined ? raw.openingCashOverride : null,
      cashAdded: raw.cashAdded ?? 0,
      ...(raw.cashAddedSource ? { cashAddedSource: raw.cashAddedSource } : {}),
      cashDeposited: raw.cashDeposited ?? 0,
      ...(raw.cashDepositedTarget
        ? { cashDepositedTarget: raw.cashDepositedTarget }
        : {}),
      actualCashCount:
        raw.actualCashCount !== undefined ? raw.actualCashCount : null,
      ...(raw.note ? { note: raw.note } : {}),
    };
  }
  return days;
}

function buildStoreFromInput(input: {
  cashBoxMode?: CashBoxMode;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  days?: Record<string, any>;
  orders?: UdhariOrder[];
  payments?: UdhariPayment[];
}): LedgerStore {
  return {
    ...createEmptyStore(),
    cashBoxMode: input.cashBoxMode ?? "continuous",
    days: buildDayMap(input.days),
    udhariOrders: input.orders ?? [],
    udhariPayments: input.payments ?? [],
  };
}

test("golden-fixtures.json metadata and minimum coverage (30+ scenarios)", () => {
  assert.equal(fixtureFile.schemaVersion, 1);
  assert.equal(fixtureFile.currency, "INR");
  assert.equal(fixtureFile.moneyUnit, "integer_paise");
  assert.ok(
    fixtureFile.fixtures.length >= 30,
    `expected at least 30 parity fixtures, found ${fixtureFile.fixtures.length}`
  );
  const ids = new Set(fixtureFile.fixtures.map((f) => f.id));
  assert.equal(ids.size, fixtureFile.fixtures.length, "fixture IDs must be unique");
});

for (const fixture of fixtureFile.fixtures) {
  test(`[${fixture.suite}] ${fixture.id}: ${fixture.title}`, () => {
    const { input, expected } = fixture;

    switch (fixture.kind) {
      case "monthly-accrual-audit": {
        const store = buildStoreFromInput(input);
        const todayISO = input.todayISO as string;

        if (expected.daySummaries) {
          for (const [date, expDay] of Object.entries(expected.daySummaries)) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const exp = expDay as Record<string, any>;
            const summary = computeDaySummary(date, store);
            if (exp.openingCashPaise !== undefined) {
              assertPaise(summary.openingCash, exp.openingCashPaise, `${date}.openingCash`);
            }
            if (exp.closingCashPaise !== undefined) {
              assertPaise(summary.closingCash, exp.closingCashPaise, `${date}.closingCash`);
            }
            if (exp.cashExpensesPaise !== undefined) {
              assertPaise(summary.cashExpenses, exp.cashExpensesPaise, `${date}.cashExpenses`);
            }
            if (exp.upiExpensesPaise !== undefined) {
              assertPaise(summary.upiExpenses, exp.upiExpensesPaise, `${date}.upiExpenses`);
            }
            if (exp.upiNetPaise !== undefined) {
              assertPaise(summary.upiNet, exp.upiNetPaise, `${date}.upiNet`);
            }
          }
        }

        const computedMonths: Record<string, ReturnType<typeof computeMonthlyStatement>> = {};
        if (expected.months) {
          for (const [ym, expMonth] of Object.entries(expected.months)) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const exp = expMonth as Record<string, any>;
            const stmt = computeMonthlyStatement(ym, store, todayISO);
            computedMonths[ym] = stmt;

            if (exp.cashExpensesPaise !== undefined) {
              assertPaise(stmt.cashExpenses, exp.cashExpensesPaise, `${ym}.cashExpenses`);
            }
            if (exp.operatingExpensesPaise !== undefined) {
              assertPaise(stmt.operatingExpenses, exp.operatingExpensesPaise, `${ym}.operatingExpenses`);
            }
            if (exp.earnedExpensesPaise !== undefined) {
              assertPaise(stmt.earnedExpenses, exp.earnedExpensesPaise, `${ym}.earnedExpenses`);
            }
            if (exp.accrualExpensesIncludedPaise !== undefined) {
              assertPaise(stmt.accrualExpensesIncluded, exp.accrualExpensesIncludedPaise, `${ym}.accrualIncluded`);
            }
            if (exp.accrualExpensesExcludedPaise !== undefined) {
              assertPaise(stmt.accrualExpensesExcluded, exp.accrualExpensesExcludedPaise, `${ym}.accrualExcluded`);
            }
            if (exp.netProfitPaise !== undefined) {
              assertPaise(stmt.netProfit, exp.netProfitPaise, `${ym}.netProfit`);
            }
            if (exp.earnedProfitPaise !== undefined) {
              assertPaise(stmt.earnedProfit, exp.earnedProfitPaise, `${ym}.earnedProfit`);
            }
            if (exp.closingCashPaise !== undefined) {
              assertPaise(stmt.closingCash, exp.closingCashPaise, `${ym}.closingCash`);
            }
            if (exp.earnedExpensesByLabel) {
              assert.equal(stmt.earnedExpensesByLabel.length, exp.earnedExpensesByLabel.length);
              for (const expRow of exp.earnedExpensesByLabel) {
                const actualRow = stmt.earnedExpensesByLabel.find(
                  (r) => r.name === expRow.name
                );
                assert.ok(actualRow, `missing earnedExpensesByLabel row ${expRow.name}`);
                assertPaise(actualRow.total, expRow.totalPaise, `${ym}.${expRow.name}.total`);
                assertPaise(actualRow.cashTotal, expRow.cashPaise, `${ym}.${expRow.name}.cash`);
                assertPaise(actualRow.upiTotal, expRow.upiPaise, `${ym}.${expRow.name}.upi`);
                assert.equal(actualRow.accrualNote, expRow.accrualNote);
              }
              const sumRowsPaise = stmt.earnedExpensesByLabel.reduce(
                (acc, r) => acc + toPaise(r.total),
                0
              );
              assert.equal(
                sumRowsPaise,
                toPaise(stmt.earnedExpenses),
                `${ym}: earnedExpensesByLabel must foot to earnedExpenses`
              );
            }
            if (exp.momComparison) {
              assert.ok(stmt.momComparison, `${ym}: expected momComparison`);
              assert.equal(
                stmt.momComparison.isSamePeriodMTD,
                exp.momComparison.isSamePeriodMTD
              );
              assertPaise(
                stmt.momComparison.prevExpenses,
                exp.momComparison.prevExpensesPaise,
                `${ym}.mom.prevExpenses`
              );
              assertPaise(
                stmt.momComparison.prevEarnedNet,
                exp.momComparison.prevEarnedNetPaise,
                `${ym}.mom.prevEarnedNet`
              );
              assertPaise(
                stmt.momComparison.expenseDeltaAmount,
                exp.momComparison.expenseDeltaPaise,
                `${ym}.mom.expenseDelta`
              );
              assertPaise(
                stmt.momComparison.earnedDeltaAmount,
                exp.momComparison.earnedDeltaPaise,
                `${ym}.mom.earnedDelta`
              );
            }
          }
        }

        if (expected.zeroDoubleCountMonths) {
          const yms = expected.zeroDoubleCountMonths as string[];
          const sumEarned = yms.reduce(
            (sum, ym) => sum + toPaise(computedMonths[ym].earnedExpenses),
            0
          );
          const sumOperating = yms.reduce(
            (sum, ym) => sum + toPaise(computedMonths[ym].operatingExpenses),
            0
          );
          assert.equal(
            sumEarned,
            sumOperating,
            "accrual expenses must conserve total operating expenses across months with zero double-counting"
          );
        }

        if (input.customRange && expected.customRange) {
          const custom = computePeriodStatement(
            input.customRange.startDate,
            input.customRange.endDate,
            store,
            todayISO
          );
          assertPaise(custom.operatingExpenses, expected.customRange.operatingExpensesPaise, "custom.operatingExpenses");
          assertPaise(custom.earnedExpenses, expected.customRange.earnedExpensesPaise, "custom.earnedExpenses");
          assertPaise(custom.accrualExpensesIncluded, expected.customRange.accrualExpensesIncludedPaise, "custom.accrualIncluded");
          assertPaise(custom.accrualExpensesExcluded, expected.customRange.accrualExpensesExcludedPaise, "custom.accrualExcluded");
          assertPaise(custom.earnedProfit, expected.customRange.earnedProfitPaise, "custom.earnedProfit");
        }
        break;
      }

      case "prior-month-bag-audit": {
        const store = buildStoreFromInput(input);
        const selectedDate = input.selectedDate as string;

        if (expected.selectedDaySummary) {
          const day = computeDaySummary(selectedDate, store);
          assertPaise(day.openingCash, expected.selectedDaySummary.openingCashPaise, "selected.openingCash");
          assert.equal(day.openingSource, expected.selectedDaySummary.openingSource);
          assertPaise(day.closingCash, expected.selectedDaySummary.closingCashPaise, "selected.closingCash");
        }

        const bag = computePriorMonthBagState(store, selectedDate);
        if (expected.priorMonthBag === null) {
          assert.equal(bag, null, "expected PriorMonthBagState to be null");
        } else {
          assert.ok(bag, "expected non-null PriorMonthBagState");
          assert.equal(bag.prevYearMonth, expected.priorMonthBag.prevYearMonth);
          assert.equal(bag.prevMonthShort, expected.priorMonthBag.prevMonthShort);
          assert.equal(bag.settleDate, expected.priorMonthBag.settleDate);
          assertPaise(bag.priorBagAmount, expected.priorMonthBag.priorBagAmountPaise, "bag.priorBagAmount");
          assert.equal(bag.thisMonthShort, expected.priorMonthBag.thisMonthShort);
          assertPaise(bag.thisMonthPureCash, expected.priorMonthBag.thisMonthPureCashPaise, "bag.thisMonthPureCash");
          assert.equal(bag.isSeparatePouch, expected.priorMonthBag.isSeparatePouch);
        }

        if (input.negativeVariant) {
          const negStore = buildStoreFromInput(input.negativeVariant);
          const negBag = computePriorMonthBagState(
            negStore,
            input.negativeVariant.selectedDate
          );
          assert.equal(negBag, expected.negativeVariantPriorMonthBag);
        }

        if (input.nonLeapVariant && expected.nonLeapPriorMonthBag) {
          const nlStore = buildStoreFromInput(input.nonLeapVariant);
          const nlBag = computePriorMonthBagState(
            nlStore,
            input.nonLeapVariant.selectedDate
          );
          assert.ok(nlBag);
          assert.equal(nlBag.prevYearMonth, expected.nonLeapPriorMonthBag.prevYearMonth);
          assert.equal(nlBag.settleDate, expected.nonLeapPriorMonthBag.settleDate);
          assertPaise(nlBag.priorBagAmount, expected.nonLeapPriorMonthBag.priorBagAmountPaise, "nonLeap.priorBagAmount");
          assertPaise(nlBag.thisMonthPureCash, expected.nonLeapPriorMonthBag.thisMonthPureCashPaise, "nonLeap.thisMonthPureCash");
          assert.equal(nlBag.isSeparatePouch, expected.nonLeapPriorMonthBag.isSeparatePouch);
        }
        break;
      }

      case "cash-bridge-audit": {
        const store = buildStoreFromInput(input);
        for (const [date, expDay] of Object.entries(expected.daySummaries)) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const exp = expDay as Record<string, any>;
          const s = computeDaySummary(date, store);
          if (exp.openingCashPaise !== undefined) assertPaise(s.openingCash, exp.openingCashPaise, `${date}.openingCash`);
          if (exp.openingSource !== undefined) assert.equal(s.openingSource, exp.openingSource);
          if (exp.closingCashPaise !== undefined) assertPaise(s.closingCash, exp.closingCashPaise, `${date}.closingCash`);
          if (exp.actualCashCountPaise !== undefined) assertPaise(s.actualCashCount ?? 0, exp.actualCashCountPaise, `${date}.actualCashCount`);
          if (exp.countVariancePaise !== undefined) assertPaise(s.countVariance ?? 0, exp.countVariancePaise, `${date}.countVariance`);
          if (exp.effectiveClosingCashPaise !== undefined) assertPaise(s.effectiveClosingCash, exp.effectiveClosingCashPaise, `${date}.effectiveClosingCash`);
          if (exp.carriedFromActualCount !== undefined) assert.equal(s.carriedFromActualCount, exp.carriedFromActualCount);
        }

        const stmt = computePeriodStatement(
          input.statementRange.startDate,
          input.statementRange.endDate,
          store,
          input.todayISO
        );
        const b = expected.bridge;
        assertPaise(stmt.openingCash, b.openingCashPaise, "bridge.openingCash");
        assertPaise(stmt.closingCash, b.closingCashPaise, "bridge.closingCash");
        assertPaise(stmt.totalCountVariance, b.totalCountVariancePaise, "bridge.totalCountVariance");
        assertPaise(stmt.manualOpeningAdjustment, b.manualOpeningAdjustmentPaise, "bridge.manualOpeningAdjustment");
        assertPaise(stmt.pocketFloatAdded, b.pocketFloatAddedPaise, "bridge.pocketFloatAdded");
        assertPaise(stmt.reimbursedToPocket, b.reimbursedToPocketPaise, "bridge.reimbursedToPocket");
        assertPaise(stmt.netPocketReimbursementDue, b.netPocketReimbursementDuePaise, "bridge.netPocketReimbursementDue");
        assertPaise(stmt.ownerDrawTotal, b.ownerDrawTotalPaise, "bridge.ownerDrawTotal");

        // Exact Cash Reconciliation Bridge identity in integer paise.
        const bridgedClosingPaise =
          toPaise(stmt.openingCash) +
          toPaise(stmt.cashIncome) -
          toPaise(stmt.cashExpenses) +
          toPaise(stmt.totalUpiChangeReimbursed) +
          toPaise(stmt.totalCashAdded) -
          toPaise(stmt.totalCashDeposited) +
          toPaise(stmt.totalCountVariance) +
          toPaise(stmt.monthResetAdjustment) +
          toPaise(stmt.manualOpeningAdjustment);
        assert.equal(
          bridgedClosingPaise,
          toPaise(stmt.closingCash),
          "Cash Reconciliation Bridge identity must hold to exact integer paise"
        );
        break;
      }

      case "udhari-allocation-and-cues": {
        const orders = input.orders as UdhariOrder[];
        const payments = input.payments as UdhariPayment[];
        const summaries = computeUdhariCustomerSummaries(orders, payments);

        if (expected.customerBalancePaise !== undefined) {
          assert.equal(summaries.length, 1);
          assertPaise(summaries[0].balance, expected.customerBalancePaise, "customer.balance");
        }

        if (expected.orderAllocations) {
          const allOrderItems = summaries.flatMap((s) =>
            s.timeline.filter((item) => item.kind === "order")
          );
          for (const [orderId, expAlloc] of Object.entries(expected.orderAllocations)) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const exp = expAlloc as Record<string, any>;
            const found = allOrderItems.find((item) => item.order.id === orderId);
            assert.ok(found, `missing order allocation for ${orderId}`);
            assertPaise(found.paidToward, exp.paidTowardPaise, `${orderId}.paidToward`);
            assertPaise(found.remaining, exp.remainingPaise, `${orderId}.remaining`);
            assert.equal(
              toPaise(found.paidToward) + toPaise(found.remaining),
              toPaise(found.order.amount),
              `${orderId}: paidToward + remaining === amount`
            );
          }
        }

        const attributions = computeUdhariPaymentMonthAttributions(orders, payments);
        if (expected.paymentAttributions) {
          for (const [payId, expAttr] of Object.entries(expected.paymentAttributions)) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const exp = expAttr as Record<string, any>;
            const actual = attributions.get(payId);
            assert.ok(actual, `missing attribution for ${payId}`);
            assert.deepEqual(
              actual.months.map((m) => ({
                yearMonth: m.yearMonth,
                amountPaise: toPaise(m.amount),
              })),
              exp.months
            );
            assertPaise(actual.advanceAmount, exp.advancePaise, `${payId}.advance`);
            const pay = payments.find((p) => p.id === payId)!;
            const sumAttributed =
              actual.months.reduce((acc, m) => acc + toPaise(m.amount), 0) +
              toPaise(actual.advanceAmount);
            assert.equal(
              sumAttributed,
              toPaise(pay.amount),
              `${payId}: attributed months + advance must equal payment amount`
            );
          }
        }

        if (expected.cues) {
          for (const expCue of expected.cues) {
            const cue = formatUdhariPaymentCashbookCue(
              attributions.get(expCue.paymentId),
              expCue.entryDate,
              expCue.rawNote
            );
            assert.ok(cue, `expected cue for ${expCue.paymentId}`);
            assert.equal(cue.label, expCue.label);
            assert.equal(cue.isPriorMonth, expCue.isPriorMonth);
            if (expCue.extraNote !== undefined) {
              assert.equal(cue.extraNote, expCue.extraNote);
            }
          }
        }
        break;
      }

      case "udhari-rollforward-and-cohorts": {
        const store = buildStoreFromInput(input);
        const stmt = computeMonthlyStatement(
          input.statementMonth,
          store,
          input.todayISO
        );

        const rf = expected.rollForward;
        assertPaise(stmt.udhariOpeningPending, rf.openingPendingPaise, "rf.openingPending");
        assertPaise(stmt.udhariOpeningAdvance, rf.openingAdvancePaise, "rf.openingAdvance");
        assertPaise(stmt.udhariOpeningNet, rf.openingNetPaise, "rf.openingNet");
        assertPaise(stmt.udhariBilledThisMonth, rf.billedPaise, "rf.billed");
        assertPaise(stmt.udhariCollectedThisMonth, rf.collectedPaise, "rf.collected");
        assertPaise(stmt.totalOutstandingUdhari, rf.closingPendingPaise, "rf.closingPending");
        assertPaise(stmt.udhariClosingAdvance, rf.closingAdvancePaise, "rf.closingAdvance");
        assertPaise(stmt.udhariClosingNet, rf.closingNetPaise, "rf.closingNet");
        assert.equal(
          toPaise(stmt.udhariOpeningNet) +
            toPaise(stmt.udhariBilledThisMonth) -
            toPaise(stmt.udhariCollectedThisMonth),
          toPaise(stmt.udhariClosingNet),
          "Opening Net + Billed - Collected === Closing Net must hold in exact paise"
        );

        if (expected.cohortLive) {
          assert.ok(stmt.udhariCohortLive, "expected udhariCohortLive");
          assertPaise(stmt.udhariCohortLive.billed, expected.cohortLive.billedPaise, "cohortLive.billed");
          assertPaise(stmt.udhariCohortLive.stillUnpaidToday, expected.cohortLive.stillUnpaidTodayPaise, "cohortLive.stillUnpaidToday");
          assertPaise(stmt.udhariCohortLive.clearedAfterPeriod, expected.cohortLive.clearedAfterPeriodPaise, "cohortLive.clearedAfterPeriod");
          assert.equal(stmt.udhariCohortLive.pendingCustomersToday, expected.cohortLive.pendingCustomersToday);
          assert.equal(stmt.udhariCohortLive.clearedCustomersToday, expected.cohortLive.clearedCustomersToday);
        }

        if (expected.cohortsByMonth || expected.visiblePillMonthKeys || input.viewQuery) {
          const liveSummaries = computeUdhariCustomerSummaries(
            input.orders,
            input.payments
          );
          const cohorts = computeUdhariMonthCohorts(
            liveSummaries,
            input.cohortCurrentMonth
          );
          if (expected.visiblePillMonthKeys) {
            assert.deepEqual(
              cohorts.visiblePillMonths.map((m) => m.yearMonth),
              expected.visiblePillMonthKeys
            );
          }
          if (expected.cohortsByMonth) {
            for (const [ym, expCohort] of Object.entries(expected.cohortsByMonth)) {
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              const exp = expCohort as Record<string, any>;
              const actual = cohorts.months.find((m) => m.yearMonth === ym);
              assert.ok(actual, `missing cohort for ${ym}`);
              assertPaise(actual.billed, exp.billedPaise, `cohort.${ym}.billed`);
              assertPaise(actual.cleared, exp.clearedPaise, `cohort.${ym}.cleared`);
              assertPaise(actual.unpaid, exp.unpaidPaise, `cohort.${ym}.unpaid`);
              assert.equal(
                toPaise(actual.billed) - toPaise(actual.cleared),
                toPaise(actual.unpaid),
                `cohort.${ym}: billed - cleared === unpaid`
              );
            }
          }
          if (input.viewQuery && expected.viewQueryResult) {
            const view = filterUdhariCustomersForView(
              liveSummaries,
              cohorts,
              input.viewQuery
            );
            assert.deepEqual(
              view.items.map((s) => s.customer),
              expected.viewQueryResult.customerNames
            );
            assert.equal(view.pendingCount, expected.viewQueryResult.pendingCount);
            assert.equal(view.clearedCount, expected.viewQueryResult.clearedCount);
            assert.equal(
              view.isCrossTabSearch,
              expected.viewQueryResult.isCrossTabSearch
            );
          }
        }
        break;
      }

      case "udhari-earned-profit-audit": {
        const store = buildStoreFromInput(input);
        for (const [ym, expMonth] of Object.entries(expected.months)) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const exp = expMonth as Record<string, any>;
          const stmt = computeMonthlyStatement(ym, store, input.todayISO);
          if (exp.totalIncomePaise !== undefined) assertPaise(stmt.totalIncome, exp.totalIncomePaise, `${ym}.totalIncome`);
          if (exp.udhariCollectedThisMonthPaise !== undefined) assertPaise(stmt.udhariCollectedThisMonth, exp.udhariCollectedThisMonthPaise, `${ym}.udhariCollected`);
          if (exp.linkedUdhariCollectedThisMonthPaise !== undefined) assertPaise(stmt.linkedUdhariCollectedThisMonth, exp.linkedUdhariCollectedThisMonthPaise, `${ym}.linkedUdhariCollected`);
          if (exp.udhariBilledThisMonthPaise !== undefined) assertPaise(stmt.udhariBilledThisMonth, exp.udhariBilledThisMonthPaise, `${ym}.udhariBilled`);
          if (exp.earnedIncomePaise !== undefined) assertPaise(stmt.earnedIncome, exp.earnedIncomePaise, `${ym}.earnedIncome`);
          if (exp.earnedProfitPaise !== undefined) assertPaise(stmt.earnedProfit, exp.earnedProfitPaise, `${ym}.earnedProfit`);
          if (exp.salesByPartyTotalPaise !== undefined) {
            const sumSalesPaise = stmt.salesByParty.reduce(
              (acc, r) => acc + toPaise(r.total),
              0
            );
            assert.equal(sumSalesPaise, exp.salesByPartyTotalPaise);
            assert.equal(sumSalesPaise, toPaise(stmt.earnedIncome));
          }
          if (exp.salesByPartyNames) {
            assert.deepEqual(
              stmt.salesByParty.map((r) => r.name),
              exp.salesByPartyNames
            );
          }
        }
        break;
      }

      case "udhari-paise-rounding": {
        const actualAmountsPaise = input.calculations.map(
          (c: { quantity: number; unitRate: number; deliveryCharge?: number }) =>
            toPaise(
              computeUdhariOrderAmount(c.quantity, c.unitRate, c.deliveryCharge)
            )
        );
        assert.deepEqual(actualAmountsPaise, expected.calculatedAmountsPaise);

        const summaries = computeUdhariCustomerSummaries(
          input.orders as UdhariOrder[],
          input.payments as UdhariPayment[]
        );
        assert.equal(summaries.length, 1);
        assertPaise(summaries[0].balance, expected.customerBalancePaise, "balance");
        for (const [orderId, expAlloc] of Object.entries(expected.orderAllocations)) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const exp = expAlloc as Record<string, any>;
          const item = summaries[0].timeline.find(
            (t) => t.kind === "order" && t.order.id === orderId
          );
          assert.ok(item && item.kind === "order");
          assertPaise(item.paidToward, exp.paidTowardPaise, `${orderId}.paidToward`);
          assertPaise(item.remaining, exp.remainingPaise, `${orderId}.remaining`);
        }
        break;
      }

      case "delivery-settlement-audit": {
        const date = input.date as string;
        const entries = input.entries as LedgerEntry[];
        const store = buildStoreFromInput({
          cashBoxMode: "continuous",
          days: {
            [date]: {
              openingCashOverride: input.openingCashOverride ?? null,
              entries,
            },
          },
        });
        const summary = computeDaySummary(date, store);
        const expDay = expected.day;
        if (expDay.totalIncomePaise !== undefined) assertPaise(summary.totalIncome, expDay.totalIncomePaise, "day.totalIncome");
        if (expDay.totalExpensesPaise !== undefined) assertPaise(summary.totalExpenses, expDay.totalExpensesPaise, "day.totalExpenses");
        assertPaise(summary.upiChangeReimbursed, expDay.upiChangeReimbursedPaise, "day.upiChangeReimbursed");
        assertPaise(summary.cashDayNet, expDay.cashDayNetPaise, "day.cashDayNet");
        assertPaise(summary.upiNet, expDay.upiNetPaise, "day.upiNet");
        assertPaise(summary.dayNet, expDay.dayNetPaise, "day.dayNet");
        assertPaise(summary.closingCash, expDay.closingCashPaise, "day.closingCash");
        assert.equal(
          toPaise(summary.cashDayNet) + toPaise(summary.upiNet),
          toPaise(summary.dayNet),
          "cashDayNet + upiNet === dayNet"
        );

        const handoff = computePouchHandoff(entries, DEFAULT_CASH_PROFILES);
        assert.equal(handoff.length, expected.handoff.length);
        for (let i = 0; i < expected.handoff.length; i += 1) {
          const expH = expected.handoff[i];
          const actH = handoff[i];
          assert.equal(actH.profileId, expH.profileId);
          assertPaise(actH.cashIn, expH.cashInPaise, `handoff[${i}].cashIn`);
          assertPaise(actH.cashOut, expH.cashOutPaise, `handoff[${i}].cashOut`);
          assertPaise(actH.ownChangeTotal, expH.ownChangeTotalPaise, `handoff[${i}].ownChangeTotal`);
          assertPaise(actH.ownChangeCash, expH.ownChangeCashPaise, `handoff[${i}].ownChangeCash`);
          assertPaise(actH.ownChangeUpi, expH.ownChangeUpiPaise, `handoff[${i}].ownChangeUpi`);
          assertPaise(actH.ownChangePouch, expH.ownChangePouchPaise, `handoff[${i}].ownChangePouch`);
          assertPaise(actH.net, expH.netPaise, `handoff[${i}].net`);
          assertPaise(actH.personalUpiOut, expH.personalUpiOutPaise, `handoff[${i}].personalUpiOut`);
        }

        if (expected.sanitizedEntries) {
          for (const [id, expSan] of Object.entries(expected.sanitizedEntries)) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const exp = expSan as Record<string, any>;
            const entry = entries.find((e) => e.id === id)!;
            const sanitized = sanitizeEntrySettlementFields(entry);
            if (exp.changeReimburseMode !== undefined) {
              assert.equal(sanitized.changeReimburseMode, exp.changeReimburseMode);
            }
            assert.equal(Boolean(sanitized.personalUpi), exp.hasPersonalUpi);
          }
        }

        if (input.effectiveHandledByChecks) {
          for (const chk of input.effectiveHandledByChecks) {
            const override = chk.override === "undefined" ? undefined : chk.override;
            assert.equal(
              resolveEffectiveHandledBy(override, chk.activeProfileId),
              chk.expected
            );
          }
        }
        break;
      }

      case "change-given-helpers": {
        const actualChanges = input.changeCases.map(
          (c: { bill: number; gave: number }) => {
            const res = computeChangeFromReceived(c.bill, c.gave);
            return res === undefined ? null : toPaise(res);
          }
        );
        assert.deepEqual(actualChanges, expected.changeResultsPaise);

        const actualChips = input.chipCases.map((bill: number) =>
          getCustomerGaveQuickChips(bill)
        );
        assert.deepEqual(actualChips, expected.chipResults);
        break;
      }

      case "yojak-branch-and-bill": {
        const orders = input.orders as UdhariOrder[];
        const payments = input.payments as UdhariPayment[];
        const dayOrders = orders.filter((o) => o.date === input.date);
        const dayGroups = groupDayUdhariOrders(dayOrders);

        assert.equal(dayGroups.length, expected.dayGroupCount);
        assert.equal(dayGroups[0].customer, expected.dayGroupCustomer);
        assertPaise(dayGroups[0].totalAmount, expected.dayGroupTotalPaise, "dayGroup.totalAmount");
        assert.deepEqual(
          dayGroups[0].branches.map((b) => b.label),
          expected.dayGroupBranchLabels
        );

        const loggedTotals = getLoggedBranchTotalsForDate(
          orders,
          "Yojak Bhide",
          input.date
        );
        const loggedTotalsPaise: Record<string, number> = {};
        for (const [k, v] of Object.entries(loggedTotals)) {
          loggedTotalsPaise[k] = toPaise(v);
        }
        assert.deepEqual(loggedTotalsPaise, expected.loggedBranchTotalsPaise);

        const branches = resolveCustomerBranches("Yojak Bhide");
        assert.equal(
          pickNextUnloggedBranch(branches, loggedTotals, "Maruti Mandir"),
          expected.nextUnloggedFromMarutiWhenAllLogged
        );
        assert.equal(
          pickNextUnloggedBranch(branches, { "Maruti Mandir": 1000 }, "Maruti Mandir"),
          expected.nextUnloggedWhenOnlyMarutiLogged
        );

        const summaries = computeUdhariCustomerSummaries(orders, payments);
        const yojak = summaries.find((s) => s.key === "yojak bhide");
        assert.ok(yojak);
        const bill = buildCustomerWhatsAppBill(
          yojak,
          "month",
          null,
          input.billMonth
        );
        for (const snippet of expected.monthBillMustContain as string[]) {
          assert.ok(bill.includes(snippet), `bill missing expected snippet: ${snippet}\n---\n${bill}`);
        }
        for (const forbidden of expected.monthBillMustNotContain as string[]) {
          assert.equal(
            bill.includes(forbidden),
            false,
            `bill must not contain: ${JSON.stringify(forbidden)}\n---\n${bill}`
          );
        }
        break;
      }

      case "udhari-bill-cutoffs": {
        const summaries = computeUdhariCustomerSummaries(
          input.orders as UdhariOrder[],
          input.payments as UdhariPayment[]
        );
        const summary = summaries[0];
        const tsBoundary = resolveBillCutoffBoundary(
          summary,
          input.timestampCutoff as UdhariBillCutoff
        );
        assert.equal(tsBoundary.isActive, expected.timestampBoundary.isActive);
        assert.equal(tsBoundary.startIndex, expected.timestampBoundary.startIndex);
        assertPaise(
          tsBoundary.previousBalance,
          expected.timestampBoundary.previousBalancePaise,
          "tsBoundary.previousBalance"
        );

        const manualBoundary = resolveBillCutoffBoundary(
          summary,
          createManualDateCutoff(input.manualCutoffDate)
        );
        assert.equal(manualBoundary.isActive, expected.manualBoundary.isActive);
        assert.equal(manualBoundary.startIndex, expected.manualBoundary.startIndex);
        assertPaise(
          manualBoundary.previousBalance,
          expected.manualBoundary.previousBalancePaise,
          "manualBoundary.previousBalance"
        );

        const settledSummaries = computeUdhariCustomerSummaries(
          input.settledAndReordered.orders as UdhariOrder[],
          input.settledAndReordered.payments as UdhariPayment[]
        );
        const settledBoundary = resolveBillCutoffBoundary(
          settledSummaries[0],
          input.settledAndReordered.cutoff as UdhariBillCutoff
        );
        assert.equal(
          settledBoundary.isActive,
          expected.settledAndReorderedBoundary.isActive
        );
        break;
      }

      case "party-rate-precedence": {
        const product = input.product as ProductItem;
        const partyRates = input.partyRates as PartyRateMap;
        const days = buildDayMap(input.days);
        const udhariOrders = input.udhariOrders as UdhariOrder[];
        const actual = input.queries.map(
          (q: { party: string; unit: ProductUnit; channel: CustomerChannel }) => {
            const res = resolvePartyProductRate({
              party: q.party,
              product,
              unit: q.unit,
              channel: q.channel,
              partyRates,
              days,
              udhariOrders,
            });
            return {
              ratePaise: res.rate === undefined ? null : toPaise(res.rate),
              source: res.source,
            };
          }
        );
        assert.deepEqual(actual, expected.results);
        break;
      }

      case "party-channel-precedence": {
        const channels = (input.queries as string[]).map((name) =>
          resolvePartyChannel(
            name,
            input.partyChannels as Record<string, CustomerChannel>,
            input.udhariPartyKeys as string[]
          )
        );
        assert.deepEqual(channels, expected.channels);

        const moved = movePartyChannelOverride(
          input.renameCase.map,
          input.renameCase.oldName,
          input.renameCase.newName
        );
        assert.deepEqual(moved, expected.afterRename);
        break;
      }

      case "sale-line-items-rounding": {
        const normalized = normalizeSaleLineItems(input.rawItems);
        assert.ok(normalized);
        assert.equal(normalized.length, expected.normalizedCount);
        assert.deepEqual(
          normalized.map((item) => toPaise(item.amount)),
          expected.amountsPaise
        );
        assertPaise(sumSaleLineItems(normalized), expected.totalPaise, "sumSaleLineItems");
        const empty = normalizeSaleLineItems([]);
        assert.equal(Array.isArray(empty) && empty.length === 0, expected.emptyArrayPreserved);
        break;
      }

      case "preorder-delivery-and-kpis": {
        const plan = planPreOrderDelivery({
          order: input.order as PreOrder,
          settlementMode: input.settlementMode as PreOrderSettlementMode | undefined,
          deliveredDate: input.deliveredDate,
          todayISO: input.todayISO,
          handledBy: input.handledBy,
          newId: (prefix, idx) => `${prefix}-test-${idx}`,
          nowISO: "2027-01-10T10:00:00.000Z",
        });
        assert.equal(plan.ok, expected.ok);
        if (!plan.ok) break;

        if (expected.deliveredDate !== undefined) {
          assert.equal(plan.deliveredDate, expected.deliveredDate);
        }
        assertPaise(plan.balanceAmount, expected.balanceAmountPaise, "plan.balanceAmount");
        assert.equal(Boolean(plan.ledgerEntry), expected.hasLedgerEntry);
        if (plan.ledgerEntry) {
          assertPaise(plan.ledgerEntry.amount, expected.ledgerEntryAmountPaise, "ledgerEntry.amount");
          assert.equal(plan.ledgerEntry.mode, expected.ledgerEntryMode);
          assert.equal(Boolean(plan.ledgerEntry.items?.length), expected.ledgerEntryHasItems);
          if (expected.ledgerEntryHandledBy !== undefined) {
            assert.equal(plan.ledgerEntry.handledBy, expected.ledgerEntryHandledBy);
          }
          if (expected.ledgerEntryNote !== undefined) {
            assert.equal(plan.ledgerEntry.note, expected.ledgerEntryNote);
          }
        }
        assert.equal(plan.udhariOrders?.length ?? 0, expected.udhariOrderCount);
        if (expected.udhariOrderAmountsPaise && plan.udhariOrders) {
          assert.deepEqual(
            plan.udhariOrders.map((o) => toPaise(o.amount)),
            expected.udhariOrderAmountsPaise
          );
        }
        if (expected.udhariOrderDeliveryChargesPaise && plan.udhariOrders) {
          assert.deepEqual(
            plan.udhariOrders.map((o) =>
              o.deliveryCharge !== undefined ? toPaise(o.deliveryCharge) : null
            ),
            expected.udhariOrderDeliveryChargesPaise
          );
        }
        if (expected.deliveredStatus !== undefined) {
          assert.equal(plan.order.status, expected.deliveredStatus);
        }

        const kpis = computePreOrderKpis([plan.order]);
        assertPaise(kpis.totalBooked, expected.kpisAfterDelivery.totalBookedPaise, "kpis.totalBooked");
        assertPaise(kpis.totalCollected, expected.kpisAfterDelivery.totalCollectedPaise, "kpis.totalCollected");
        assertPaise(kpis.totalBalanceDue, expected.kpisAfterDelivery.totalBalanceDuePaise, "kpis.totalBalanceDue");
        assert.equal(kpis.deliveredCount, expected.kpisAfterDelivery.deliveredCount);
        assert.equal(kpis.pendingCount, expected.kpisAfterDelivery.pendingCount);
        break;
      }

      case "preorder-kitchen-prep": {
        const orders = input.orders as PreOrder[];
        const prep = aggregateKitchenPrep(orders, input.options);
        assert.deepEqual(
          prep.map((p) => ({
            productKey: p.productKey,
            unit: p.unit,
            totalQty: p.totalQty,
            orderCount: p.orderCount,
          })),
          expected.prepItems
        );

        const kpis = computePreOrderKpis(orders, input.partyChannels);
        assert.equal(kpis.totalOrders, expected.kpis.totalOrders);
        assert.equal(kpis.shopCount, expected.kpis.shopCount);
        assert.equal(kpis.directCount, expected.kpis.directCount);
        assertPaise(kpis.totalBooked, expected.kpis.totalBookedPaise, "kpis.totalBooked");
        assertPaise(kpis.totalCollected, expected.kpis.totalCollectedPaise, "kpis.totalCollected");
        assertPaise(kpis.totalBalanceDue, expected.kpis.totalBalanceDuePaise, "kpis.totalBalanceDue");
        break;
      }

      case "sync-conflict-and-replay": {
        const initEntry = input.initialEntry as LedgerEntry & { date: string };
        const initialStore = applySyncOperationToStore(createEmptyStore(), {
          kind: "upsert_entry",
          opId: "op-init",
          clientTs: 1000,
          date: initEntry.date,
          entry: initEntry,
        });
        const pull: SyncPullResponse = {
          backend: "local",
          mode: "delta",
          cursor: "2027-01-01T11:00:00.000Z",
          changes: {
            ledgerEntries: [input.staleRemoteRow as SyncLedgerEntryRow],
            dayReconciliations: [],
            products: [],
            udhariOrders: [],
            udhariPayments: [],
            settings: null,
          },
        };
        const pendingOp = input.pendingLocalMoveOp as SyncOperation;
        const merged = mergeSyncPullIntoStore(initialStore, pull, [pendingOp]);

        assert.equal(Boolean(merged.days[initEntry.date]), expected.oldDateExists);
        const targetDate = (pendingOp as Extract<SyncOperation, { kind: "upsert_entry" }>).date;
        assert.equal(merged.days[targetDate]?.entries.length ?? 0, expected.newDateEntryCount);
        assertPaise(
          merged.days[targetDate].entries[0].amount,
          expected.entryAmountPaise,
          "moved entry amount"
        );

        const replayed = applySyncOperationToStore(merged, pendingOp);
        assert.equal(
          replayed.days[targetDate]?.entries.length ?? 0,
          expected.afterDuplicateReplayEntryCount
        );
        break;
      }

      case "sync-settings-lww": {
        const localStore: LedgerStore = {
          ...createEmptyStore(),
          ...input.localSettings,
        };
        const makeDeltaPull = (settings: SyncSettingsRow): SyncPullResponse => ({
          backend: "local",
          mode: "delta",
          cursor: settings.updatedAt,
          changes: {
            ledgerEntries: [],
            dayReconciliations: [],
            products: [],
            udhariOrders: [],
            udhariPayments: [],
            settings,
          },
        });

        const afterLegacy = mergeSyncPullIntoStore(
          localStore,
          makeDeltaPull(input.legacyDeltaSettings as SyncSettingsRow),
          []
        );
        assert.equal(afterLegacy.cashBoxMode, expected.afterLegacyDelta.cashBoxMode);
        assert.deepEqual(afterLegacy.partyChannels, expected.afterLegacyDelta.partyChannels);
        assert.deepEqual(afterLegacy.partyRates, expected.afterLegacyDelta.partyRates);
        assert.deepEqual(
          Object.keys(afterLegacy.udhariBillCutoffs ?? {}),
          expected.afterLegacyDelta.udhariBillCutoffsKeys
        );
        assert.deepEqual(
          afterLegacy.udhariBillingCycles,
          expected.afterLegacyDelta.udhariBillingCycles
        );
        assert.deepEqual(
          (afterLegacy.profiles ?? []).map((p) => p.id),
          expected.afterLegacyDelta.profileIds
        );

        const afterClear = mergeSyncPullIntoStore(
          afterLegacy,
          makeDeltaPull(input.explicitClearDeltaSettings as SyncSettingsRow),
          []
        );
        assert.deepEqual(
          Object.keys(afterClear.partyRates ?? {}),
          expected.afterExplicitClearDelta.partyRatesKeys
        );
        assert.deepEqual(
          Object.keys(afterClear.udhariBillCutoffs ?? {}),
          expected.afterExplicitClearDelta.udhariBillCutoffsKeys
        );
        assert.deepEqual(
          Object.keys(afterClear.udhariBillingCycles ?? {}),
          expected.afterExplicitClearDelta.udhariBillingCyclesKeys
        );
        assert.deepEqual(
          afterClear.partyChannels,
          expected.afterExplicitClearDelta.partyChannelsPreserved
        );
        break;
      }

      case "sync-null-clear-semantics": {
        const inc = input.initialIncome as LedgerEntry & { date: string };
        const exp = input.initialExpense as LedgerEntry & { date: string };
        let store = applySyncOperationToStore(createEmptyStore(), {
          kind: "upsert_entry",
          opId: "op-1",
          clientTs: 1000,
          date: inc.date,
          entry: inc,
        });
        store = applySyncOperationToStore(store, {
          kind: "upsert_entry",
          opId: "op-2",
          clientTs: 1001,
          date: exp.date,
          entry: exp,
        });
        store = applySyncOperationToStore(store, {
          kind: "upsert_product",
          opId: "op-3",
          clientTs: 1002,
          product: input.initialProduct as ProductItem,
        });

        // 1) Legacy edit omitting items preserves items, while explicit null clears settlement fields
        const nullClearedIncome = {
          id: inc.id,
          type: inc.type,
          party: inc.party,
          amount: 850,
          mode: inc.mode,
          handledBy: inc.handledBy,
          changeGiven: null as unknown as number,
          changeGivenMode: null as unknown as "cash",
          changeReimburseMode: null as unknown as "pouch",
          createdAt: inc.createdAt,
        } satisfies LedgerEntry;
        store = applySyncOperationToStore(store, {
          kind: "upsert_entry",
          opId: "op-4",
          clientTs: 2000,
          date: inc.date,
          entry: nullClearedIncome,
        });
        const afterLegacyEdit = store.days[inc.date].entries.find((e) => e.id === inc.id)!;
        assert.equal(Boolean(afterLegacyEdit.items?.length), expected.legacyEditPreservesItems);
        assert.equal(
          !("changeGiven" in afterLegacyEdit) &&
            !("changeGivenMode" in afterLegacyEdit) &&
            !("changeReimburseMode" in afterLegacyEdit),
          expected.explicitNullClearsSettlement
        );

        // 2) Explicit items: [] clears items
        store = applySyncOperationToStore(store, {
          kind: "upsert_entry",
          opId: "op-5",
          clientTs: 2100,
          date: inc.date,
          entry: { ...nullClearedIncome, items: [] },
        });
        const afterItemsClear = store.days[inc.date].entries.find((e) => e.id === inc.id)!;
        assert.equal(!("items" in afterItemsClear), expected.explicitEmptyArrayClearsItems);

        // 3) Explicit null clears accrualMonth & personalUpi on expense
        store = applySyncOperationToStore(store, {
          kind: "upsert_entry",
          opId: "op-6",
          clientTs: 2200,
          date: exp.date,
          entry: {
            id: exp.id,
            type: exp.type,
            party: exp.party,
            amount: exp.amount,
            mode: exp.mode,
            handledBy: exp.handledBy,
            personalUpi: null as unknown as boolean,
            accrualMonth: null as unknown as string,
            createdAt: exp.createdAt,
          },
        });
        const afterExpClear = store.days[exp.date].entries.find((e) => e.id === exp.id)!;
        assert.equal(
          !("personalUpi" in afterExpClear) && !("accrualMonth" in afterExpClear),
          expected.explicitNullClearsAccrualAndPersonalUpi
        );

        // 4) Explicit null clears product directPacketRate cleanly
        store = applySyncOperationToStore(store, {
          kind: "upsert_product",
          opId: "op-7",
          clientTs: 2300,
          product: {
            ...(input.initialProduct as ProductItem),
            directPacketRate: null as unknown as number,
          },
        });
        const updatedProduct = store.products.find(
          (p) => p.id === (input.initialProduct as ProductItem).id
        )!;
        assert.equal(
          !("directPacketRate" in updatedProduct) &&
            updatedProduct.defaultPacketRate === 60,
          expected.explicitNullClearsProductDirectRate
        );

        // 5) Piece Udhari order strips stale piecesPerPacket
        store = applySyncOperationToStore(store, {
          kind: "upsert_udhari_order",
          opId: "op-8",
          clientTs: 2400,
          order: input.pcOrderWithStalePieces as UdhariOrder,
        });
        const storedPcOrder = store.udhariOrders.find((o) => o.id === "ord-pc")!;
        assert.equal(
          !("piecesPerPacket" in storedPcOrder),
          expected.pcOrderStripsPiecesPerPacket
        );
        break;
      }

      case "sync-outbox-coalesce": {
        let settingsOutbox: SyncOperation[] = [];
        for (const op of input.settingsOps as SyncOperation[]) {
          settingsOutbox = coalesceOutbox(settingsOutbox, op);
        }
        assert.equal(settingsOutbox.length, expected.settingsOpCount);
        const sOp = settingsOutbox[0] as Extract<
          SyncOperation,
          { kind: "update_settings" }
        >;
        assert.deepEqual(sOp.partyChannels, expected.coalescedPartyChannels);
        assert.deepEqual(
          Object.keys(sOp.udhariBillCutoffs ?? {}),
          expected.coalescedCutoffsKeys
        );
        assert.deepEqual(
          Object.keys(sOp.udhariBillingCycles ?? {}),
          expected.coalescedBillingCyclesKeys
        );
        assert.deepEqual(
          Object.keys(sOp.partyRates ?? {}),
          expected.coalescedPartyRatesKeys
        );

        let preOutbox: SyncOperation[] = [];
        for (const op of input.preOrderOps as SyncOperation[]) {
          preOutbox = coalesceOutbox(preOutbox, op);
        }
        assert.equal(preOutbox.length, expected.preOrderOpCount);
        assert.equal(preOutbox[0].kind, expected.preOrderFinalKind);
        break;
      }

      default:
        assert.fail(`Unhandled parity fixture kind: ${fixture.kind}`);
    }
  });
}
