import assert from "node:assert/strict";
import test from "node:test";
import {
  computeDraftLineAmount,
  formatDraftQuantity,
  partyMonogram,
  resolveEntryTotal,
  stepDraftQuantity,
} from "@/components/mobile-cashbook-helpers";

test("partyMonogram handles Latin multi-word, Devanagari, single-word, and empty names", () => {
  assert.equal(partyMonogram("Anand Sweets"), "AS");
  assert.equal(partyMonogram("  Hanuman   Corner "), "HC");
  assert.equal(partyMonogram("आनंद स्वीट्स"), "आस");
  assert.equal(partyMonogram("Counter"), "CO");
  assert.equal(partyMonogram("समर्थ"), "सम");
  assert.equal(partyMonogram("   "), "?");
  assert.equal(partyMonogram(""), "?");
});

test("stepDraftQuantity clamps at zero and rounds decimal kg steps cleanly", () => {
  // Non-negative floor: stepping below zero never produces a negative qty.
  assert.equal(stepDraftQuantity(0, -1, "pkt"), 0);
  assert.equal(stepDraftQuantity(1, -1, "pc"), 0);
  assert.equal(stepDraftQuantity(-5, 1, "pkt"), 1);
  assert.equal(stepDraftQuantity(0, -0.5, "kg"), 0);

  // Floating-point drift is rounded (0.1 + 0.2 must be 0.3, not 0.30000000000000004).
  assert.equal(stepDraftQuantity(0.1, 0.2, "kg"), 0.3);
  assert.equal(stepDraftQuantity(0.5, 0.5, "kg"), 1);
  assert.equal(stepDraftQuantity(1, -0.5, "kg"), 0.5);
  // Fractional pkt input snaps to whole units before stepping.
  assert.equal(stepDraftQuantity(0.4, 1, "pkt"), 1);
  assert.equal(stepDraftQuantity(1.4, -1, "pkt"), 0);
  assert.equal(formatDraftQuantity(0.5, "kg"), "0.5");
  assert.equal(formatDraftQuantity(2.25, "kg"), "2.25");
  assert.equal(formatDraftQuantity(0, "pkt"), "0");
});

test("resolveEntryTotal uses auto-sum unless a valid differing round-off override exists", () => {
  // Auto sum: no override / blank / invalid / non-positive fall back to items.
  assert.deepEqual(resolveEntryTotal(240, null), {
    total: 240,
    isOverride: false,
  });
  assert.deepEqual(resolveEntryTotal(240, ""), {
    total: 240,
    isOverride: false,
  });
  assert.deepEqual(resolveEntryTotal(240, "abc"), {
    total: 240,
    isOverride: false,
  });
  assert.deepEqual(resolveEntryTotal(240, "-50"), {
    total: 240,
    isOverride: false,
  });
  // Equal to the auto sum is not an override.
  assert.deepEqual(resolveEntryTotal(240, "240.00"), {
    total: 240,
    isOverride: false,
  });
  // A genuine round-off override wins, with comma grouping and paise rounded.
  assert.deepEqual(resolveEntryTotal(247, "250"), {
    total: 250,
    isOverride: true,
  });
  assert.deepEqual(resolveEntryTotal(247.5, "1,005.555"), {
    total: 1005.56,
    isOverride: true,
  });
  // Line amount stays paise-safe for decimal kg quantities.
  assert.equal(computeDraftLineAmount(0.25, 320), 80);
});
