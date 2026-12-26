import assert from "node:assert/strict";
import test from "node:test";
import {
  computeChangeFromReceived,
  getCustomerGaveQuickChips,
} from "./change-given";

test("1: paise precision — computeChangeFromReceived keeps exact paise without float drift", () => {
  assert.equal(computeChangeFromReceived(288.5, 500), 211.5);
  assert.equal(computeChangeFromReceived(19.99, 50), 30.01);
  assert.equal(computeChangeFromReceived(288, 500), 212);
  assert.equal(computeChangeFromReceived(0, 0.5), 0.5);
});

test("2: underpayment, exact payment, and invalid inputs return undefined", () => {
  assert.equal(computeChangeFromReceived(288, 288), undefined);
  assert.equal(computeChangeFromReceived(288, 200), undefined);
  assert.equal(computeChangeFromReceived(288, 0), undefined);
  assert.equal(computeChangeFromReceived(288, -50), undefined);
  assert.equal(computeChangeFromReceived(288, Number.NaN), undefined);
  assert.equal(computeChangeFromReceived(288, Number.POSITIVE_INFINITY), undefined);
  assert.equal(computeChangeFromReceived(Number.NaN, 500), undefined);
  assert.equal(computeChangeFromReceived(-10, 500), undefined);
  // A sub-paisa overpayment rounds to zero change and must stay undefined.
  assert.equal(computeChangeFromReceived(288, 288.001), undefined);
});

test("3: quick chips are intuitive round-ups strictly above the bill", () => {
  assert.deepEqual(getCustomerGaveQuickChips(288), [300, 500]);
  assert.deepEqual(getCustomerGaveQuickChips(140), [200, 500]);
  assert.deepEqual(getCustomerGaveQuickChips(620), [700, 1000]);
  assert.deepEqual(getCustomerGaveQuickChips(1150), [1200, 1500, 2000]);
  assert.deepEqual(getCustomerGaveQuickChips(4750), [4800, 5000]);

  // ₹500 never suggests ₹500 itself — only strictly greater values.
  const at500 = getCustomerGaveQuickChips(500);
  assert.deepEqual(at500, [1000]);
  assert.equal(at500.includes(500), false);
  assert.ok(at500.every((chip) => chip > 500));

  // Zero / negative / non-finite bills fall back to the default note chips.
  assert.deepEqual(getCustomerGaveQuickChips(0), [100, 200, 500]);
  assert.deepEqual(getCustomerGaveQuickChips(-10), [100, 200, 500]);
  assert.deepEqual(getCustomerGaveQuickChips(Number.NaN), [100, 200, 500]);

  // Every bill amount yields unique, ascending chips strictly above the bill.
  for (const bill of [1, 99, 288, 490, 500, 620, 990, 1150, 4750, 9999.5]) {
    const chips = getCustomerGaveQuickChips(bill);
    assert.ok(chips.length >= 1 && chips.length <= 3, `chip count for ${bill}`);
    assert.deepEqual(chips, [...new Set(chips)].sort((a, b) => a - b));
    assert.ok(
      chips.every((chip) => chip > bill),
      `chips for ${bill} must be strictly greater: ${chips.join(", ")}`
    );
  }
});

test("4: edit round-trip — prefilled customer-gave reproduces saved change; raising the bill never goes negative", () => {
  // Saved entry: amount 288, changeGiven 212 -> prefill 500.
  const prefill = String(Math.round((288 + 212) * 100) / 100);
  assert.equal(prefill, "500");
  assert.equal(computeChangeFromReceived(288, Number(prefill)), 212);

  // If the bill is later edited up to 500, the same 500 handed over is exact.
  assert.equal(computeChangeFromReceived(500, Number(prefill)), undefined);
  // Editing the bill above 500 must also yield no negative change.
  assert.equal(computeChangeFromReceived(620, Number(prefill)), undefined);
});
