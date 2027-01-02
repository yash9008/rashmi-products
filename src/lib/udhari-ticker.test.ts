import assert from "node:assert/strict";
import test from "node:test";
import {
  buildUdhariTickerModel,
  computeUdhariTickerMeta,
} from "@/lib/udhari-ticker";
import {
  computeUdhariCustomerSummaries,
  computeUdhariMonthCohorts,
  computeUdhariTotals,
} from "@/lib/udhari";
import type { UdhariOrder, UdhariPayment } from "@/types/ledger";

const BASE = {
  totalBilled: 0,
  totalPaid: 0,
  totalAdvance: 0,
  pendingCustomerCount: 0,
  settledCustomerCount: 0,
  advanceCustomerCount: 0,
  orderCount: 0,
  paymentCount: 0,
};

test("adversarial: zero billed with advance held never yields Infinity or NaN", () => {
  const meta = computeUdhariTickerMeta({
    ...BASE,
    totalBilled: 0,
    totalPaid: 500,
    totalAdvance: 500,
    advanceCustomerCount: 1,
    orderCount: 0,
    paymentCount: 1,
  });

  assert.equal(meta.recoveryPercent, null);
  assert.equal(meta.recoveryLabel, null);
  assert.equal(meta.statusPill, null);
});

test("adversarial: overpayment / advance exceeding billed clamps cleanly to 100%", () => {
  const meta = computeUdhariTickerMeta({
    ...BASE,
    totalBilled: 1000,
    totalPaid: 1250,
    totalAdvance: 250,
    advanceCustomerCount: 1,
    orderCount: 1,
    paymentCount: 1,
  });

  assert.equal(meta.recoveryPercent, 100);
  assert.equal(meta.recoveryLabel, "100% collected");
  assert.deepEqual(meta.statusPill, {
    label: "All settled",
    tone: "income",
  });
});

test("adversarial: fractional paise rounds to 1 decimal and pill wording tracks state", () => {
  const partial = {
    ...BASE,
    totalBilled: 333.33,
    totalPaid: 111.11,
    pendingCustomerCount: 1,
    orderCount: 1,
    paymentCount: 1,
  };

  const pending = computeUdhariTickerMeta(partial);
  assert.equal(pending.recoveryPercent, 33.3);
  assert.equal(pending.recoveryLabel, "33.3% recovery");
  assert.deepEqual(pending.statusPill, { label: "1 due", tone: "udhari" });

  const settled = computeUdhariTickerMeta({
    ...partial,
    pendingCustomerCount: 0,
    settledCustomerCount: 1,
  });
  assert.deepEqual(settled.statusPill, {
    label: "All settled",
    tone: "income",
  });

  const empty = computeUdhariTickerMeta(BASE);
  assert.equal(empty.recoveryPercent, null);
  assert.equal(empty.recoveryLabel, null);
  assert.equal(empty.statusPill, null);
});

test("ticker model: All Unpaid shows live aging (Prior months + New in Month)", () => {
  const orders: UdhariOrder[] = [
    {
      id: "dec",
      date: "2026-12-10",
      customer: "A",
      productName: "Puranpoli",
      quantity: 1,
      unit: "pkt",
      unitRate: 10000,
      amount: 10000,
      createdAt: "2026-12-10T10:00:00.000Z",
    },
    {
      id: "jan",
      date: "2027-01-10",
      customer: "B",
      productName: "Telpoli",
      quantity: 1,
      unit: "pkt",
      unitRate: 6000,
      amount: 6000,
      createdAt: "2027-01-10T10:00:00.000Z",
    },
  ];
  const payments: UdhariPayment[] = [
    {
      id: "p1",
      date: "2027-01-20",
      customer: "B",
      amount: 5000,
      mode: "cash",
      ledgerEntryId: "entry-p1",
      createdAt: "2027-01-20T10:00:00.000Z",
    },
  ];
  const summaries = computeUdhariCustomerSummaries(orders, payments);
  const totals = computeUdhariTotals(summaries);
  const cohorts = computeUdhariMonthCohorts(summaries, "2027-01");
  const model = buildUdhariTickerModel({
    cohorts,
    selectedMonthKey: null,
    currentYearMonth: "2027-01",
    totalPending: totals.totalPending,
    totalAdvance: totals.totalAdvance,
    pendingCustomerCount: totals.pendingCustomerCount,
    advanceCustomerCount: totals.advanceCustomerCount,
    orderCount: orders.length,
  });

  assert.equal(model.mode, "all");
  assert.equal(model.heroLabel, "Pending Udhari");
  assert.equal(model.heroAmount, 11000);
  assert.deepEqual(model.statusPill, { label: "2 due", tone: "udhari" });
  assert.equal(model.cells[0].label, "Prior months");
  assert.equal(model.cells[0].amount, 10000);
  assert.equal(model.cells[0].sublabel, "Dec still unpaid");
  assert.equal(model.cells[1].label, "New in Jan");
  assert.equal(model.cells[1].amount, 1000);
  assert.equal(model.cells[1].sublabel, "Billed ₹6,000 in Jan");
  assert.equal(model.cells[1].tone, "neutral");
  assert.equal(model.advancesLabel, null);
});

test("ticker model: selected month shows Billed + Cleared (%) and advances chip", () => {
  const orders: UdhariOrder[] = [
    {
      id: "dec",
      date: "2026-12-10",
      customer: "A",
      productName: "Puranpoli",
      quantity: 1,
      unit: "pkt",
      unitRate: 10000,
      amount: 10000,
      createdAt: "2026-12-10T10:00:00.000Z",
    },
  ];
  const summaries = computeUdhariCustomerSummaries(orders, []);
  const totals = computeUdhariTotals(summaries);
  const cohorts = computeUdhariMonthCohorts(summaries, "2027-01");
  const model = buildUdhariTickerModel({
    cohorts,
    selectedMonthKey: "2026-12",
    currentYearMonth: "2027-01",
    totalPending: totals.totalPending,
    totalAdvance: 500,
    pendingCustomerCount: totals.pendingCustomerCount,
    advanceCustomerCount: 1,
    orderCount: orders.length,
  });

  assert.equal(model.mode, "month");
  assert.equal(model.heroLabel, "Dec 2026 Unpaid");
  assert.equal(model.heroAmount, 10000);
  assert.deepEqual(model.statusPill, { label: "1 due", tone: "udhari" });
  assert.equal(model.cells[0].label, "Billed");
  assert.equal(model.cells[0].amount, 10000);
  assert.equal(model.cells[0].sublabel, "1 order");
  assert.equal(model.cells[1].label, "Cleared (0%)");
  assert.equal(model.cells[1].amount, 0);
  assert.equal(model.cells[1].sublabel, "0 cleared · 1 pending");
  assert.equal(model.advancesLabel, "Advances held ₹500 (1)");
});
