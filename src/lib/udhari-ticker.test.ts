import assert from "node:assert/strict";
import test from "node:test";
import { computeUdhariTickerMeta } from "@/lib/udhari-ticker";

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
