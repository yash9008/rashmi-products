import assert from "node:assert/strict";
import test from "node:test";
import {
  CHANNEL_LABELS,
  collectUdhariPartyKeys,
  isValidPartyChannels,
  isSyntheticWalkInParty,
  movePartyChannelOverride,
  normalizePartyChannels,
  normalizePartyKey,
  resolvePartyChannel,
  toPaise,
  WHOLESALE_DEFAULT_PARTY_KEYS,
} from "./party-channels";

test("1: case/whitespace normalization — both spellings share one override key", () => {
  const spaced = "  Anand Sweets (आनंद)  ";
  const compact = "anand sweets (आनंद)";
  assert.equal(normalizePartyKey(spaced), normalizePartyKey(compact));
  assert.equal(normalizePartyKey("  "), "");

  // Default (no override) resolves wholesale through the pre-seeded key.
  assert.equal(resolvePartyChannel(spaced), "wholesale");
  assert.equal(resolvePartyChannel(compact), "wholesale");

  // Flipping the compact spelling to direct must flip the spaced one too,
  // because both normalize to the same key.
  const partyChannels = { [normalizePartyKey(compact)]: "direct" as const };
  assert.equal(resolvePartyChannel(spaced, partyChannels), "direct");
  assert.equal(resolvePartyChannel(compact, partyChannels), "direct");
  // Same key even if the override was stored from the spaced spelling.
  const reversed = { [normalizePartyKey(spaced)]: "wholesale" as const };
  assert.equal(resolvePartyChannel(compact, reversed), "wholesale");
});

test("2a: explicit override beats every default, in both directions", () => {
  // `mai` is a pre-seeded wholesale default; an explicit direct beats it.
  assert.equal(resolvePartyChannel("Mai"), "wholesale");
  assert.equal(resolvePartyChannel("Mai", { mai: "direct" }), "direct");
  // A pre-seeded-direct party (समर्थ supplier) can be forced wholesale.
  assert.equal(resolvePartyChannel("समर्थ"), "direct");
  assert.equal(resolvePartyChannel("समर्थ", { समर्थ: "wholesale" }), "wholesale");
});

test("2b: Udhari customers default wholesale; explicit direct wins", () => {
  const udhariKeys = collectUdhariPartyKeys({
    udhariOrders: [{ customer: "  Khedekar " }],
    udhariPayments: [{ customer: "Shahane" }],
    knownUdhariCustomers: ["Tanvi Caterers"],
  });
  assert.equal(resolvePartyChannel("khedekar", undefined, udhariKeys), "wholesale");
  assert.equal(resolvePartyChannel("TANVI CATERERS", undefined, udhariKeys), "wholesale");
  assert.equal(
    resolvePartyChannel("Shahane", { shahane: "direct" }, udhariKeys),
    "direct"
  );
  // Not an Udhari customer and not a seeded shop -> direct.
  assert.equal(resolvePartyChannel("Random Buyer", undefined, udhariKeys), "direct");
});

test("2b2: Yojak Bhide is pre-seeded as a wholesale shop", () => {
  assert.equal(resolvePartyChannel("Yojak Bhide"), "wholesale");
  assert.equal(resolvePartyChannel("  yojak bhide  "), "wholesale");
  assert.equal(
    WHOLESALE_DEFAULT_PARTY_KEYS.has(normalizePartyKey("Yojak Bhide")),
    true
  );
});

test("2c: समर्थ stays direct while Hotel Samarth is a seeded wholesale shop", () => {
  assert.equal(resolvePartyChannel("समर्थ"), "direct");
  assert.equal(resolvePartyChannel("hotel samarth"), "wholesale");
  assert.equal(resolvePartyChannel("Hotel  Samarth"), "direct"); // extra inner space is a different name
  assert.equal(WHOLESALE_DEFAULT_PARTY_KEYS.has(normalizePartyKey("समर्थ")), false);
});

test("2d: synthetic walk-in labels are locked to direct, even with an injected override", () => {
  assert.equal(isSyntheticWalkInParty("Walk-in Cash"), true);
  assert.equal(isSyntheticWalkInParty("  walk-in upi  "), true);
  assert.equal(isSyntheticWalkInParty("Walk-in UPI Customer"), false);

  const injected = {
    "walk-in cash": "wholesale" as const,
    "walk-in upi": "wholesale" as const,
  };
  assert.equal(resolvePartyChannel("Walk-in Cash", injected), "direct");
  assert.equal(resolvePartyChannel("Walk-in UPI", injected), "direct");
  // Udhari keys must not rescue them either.
  assert.equal(
    resolvePartyChannel("Walk-in UPI", injected, new Set(["walk-in upi"])),
    "direct"
  );
});

test("normalizePartyChannels canonicalizes keys and drops invalid values", () => {
  const normalized = normalizePartyChannels({
    "  Anand Sweets (आनंद) ": "direct",
    mai: "wholesale",
    broken: "shop",
    missing: undefined,
    "   ": "direct",
  });
  assert.deepEqual(normalized, {
    "anand sweets (आनंद)": "direct",
    mai: "wholesale",
  });

  assert.deepEqual(normalizePartyChannels(undefined), {});
  assert.deepEqual(normalizePartyChannels([]), {});
  assert.deepEqual(normalizePartyChannels("nope"), {});
  assert.deepEqual(normalizePartyChannels({}), {});
});

test("isValidPartyChannels accepts only plain maps of valid channel values", () => {
  assert.equal(isValidPartyChannels({}), true);
  assert.equal(isValidPartyChannels({ mai: "direct", tatke: "wholesale" }), true);
  // Rejects stray values, empty keys, arrays and non-objects.
  assert.equal(isValidPartyChannels({ mai: "shop" }), false);
  assert.equal(isValidPartyChannels({ mai: undefined }), false);
  assert.equal(isValidPartyChannels({ "  ": "direct" }), false);
  assert.equal(isValidPartyChannels([]), false);
  assert.equal(isValidPartyChannels(null), false);
});

test("movePartyChannelOverride is a no-op when the old name has no override", () => {
  // Empty, absent and irrelevant maps all mean "nothing to move".
  assert.equal(movePartyChannelOverride(undefined, "Old Shop", "New Shop"), undefined);
  assert.equal(movePartyChannelOverride({}, "Old Shop", "New Shop"), undefined);
  assert.equal(
    movePartyChannelOverride({ other: "direct" }, "Old Shop", "New Shop"),
    undefined
  );
  // Only the new name carries one: still nothing to move (old key absent).
  assert.equal(
    movePartyChannelOverride({ "new shop": "direct" }, "Old Shop", "New Shop"),
    undefined
  );
  // Junk values are dropped before the lookup, so they count as "no override".
  assert.equal(
    movePartyChannelOverride(
      { "old shop": "shop" } as unknown as Record<string, "direct">,
      "Old Shop",
      "New Shop"
    ),
    undefined
  );
});

test("movePartyChannelOverride carries the override over and deletes the old key", () => {
  const next = movePartyChannelOverride(
    { "old shop": "direct", mai: "wholesale" },
    "Old Shop",
    "New Shop"
  );
  assert.deepEqual(next, { mai: "wholesale", "new shop": "direct" });
  // The full map comes back (update_settings replaces it wholesale), and the
  // stale key is gone so a future party of the old name cannot inherit it.
  assert.equal(next && "old shop" in next, false);
  assert.equal(next?.mai, "wholesale");
});

test("movePartyChannelOverride keeps an override the new name already has", () => {
  const next = movePartyChannelOverride(
    { "old shop": "direct", "new shop": "wholesale" },
    "Old Shop",
    "New Shop"
  );
  assert.deepEqual(next, { "new shop": "wholesale" });
});

test("movePartyChannelOverride collapses a case/space-only rename to one key", () => {
  // Keys normalize, so this is the same party: nothing to move, nothing to
  // duplicate.
  assert.equal(
    movePartyChannelOverride({ counter: "direct" }, "Counter", "counter "),
    undefined
  );
  assert.equal(
    movePartyChannelOverride({ counter: "direct" }, "COUNTER", "Counter"),
    undefined
  );
  // Mixed-case keys in a raw map normalize to the same single key.
  const next = movePartyChannelOverride(
    { " Counter ": "direct" },
    "Counter",
    "Counter"
  );
  assert.equal(next, undefined);
  assert.deepEqual(normalizePartyChannels({ " Counter ": "direct" }), {
    counter: "direct",
  });
  // An empty name is not a party: refuse rather than write a junk key.
  assert.equal(movePartyChannelOverride({ counter: "direct" }, "", "New"), undefined);
  assert.equal(movePartyChannelOverride({ counter: "direct" }, "Counter", "  "), undefined);
});

test("toPaise keeps 2-decimal money exact and tolerates junk", () => {
  assert.equal(toPaise(1234.56), 123456);
  assert.equal(toPaise(0), 0);
  assert.equal(toPaise(-12.34), -1234);
  assert.equal(toPaise(Number.NaN), 0);
});

test("CHANNEL_LABELS carries the product-facing Shop/Direct wording", () => {
  assert.deepEqual(CHANNEL_LABELS, { wholesale: "Shop", direct: "Direct" });
});
