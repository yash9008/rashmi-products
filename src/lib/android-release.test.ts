import assert from "node:assert/strict";
import test from "node:test";
import { parseAndroidReleaseManifest } from "@/lib/android-release";
import { handleAndroidLatestRequest } from "@/lib/server/android-latest";
import { createSessionToken } from "@/lib/server/auth";

const ENV_KEYS = [
  "APP_PIN",
  "APP_DEMO_PIN",
  "SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
] as const;
type EnvKey = (typeof ENV_KEYS)[number];

async function withEnvAsync(
  overrides: Partial<Record<EnvKey, string | undefined>>,
  fn: () => Promise<void>
) {
  const previous = new Map<EnvKey, string | undefined>();
  for (const key of ENV_KEYS) {
    previous.set(key, process.env[key]);
    delete process.env[key];
  }
  for (const [key, value] of Object.entries(overrides)) {
    if (value !== undefined) process.env[key as EnvKey] = value;
  }
  try {
    await fn();
  } finally {
    for (const key of ENV_KEYS) {
      const value = previous.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

const VALID_SHA = "A".repeat(64);

test("valid manifest parses cleanly and normalizes sha256 to lowercase", () => {
  const parsed = parseAndroidReleaseManifest({
    versionCode: 12,
    versionName: " 1.4.2 ",
    fileName: "rashmi-1.4.2.apk",
    sha256: VALID_SHA,
    notes: "  Fixes sync bug  ",
    releasedAt: " 2026-12-20T10:00:00Z ",
  });
  assert.deepEqual(parsed, {
    versionCode: 12,
    versionName: "1.4.2",
    fileName: "rashmi-1.4.2.apk",
    sha256: "a".repeat(64),
    notes: "Fixes sync bug",
    releasedAt: "2026-12-20T10:00:00Z",
  });
});

test("unsafe or traversing fileName is rejected", () => {
  const unsafeNames = [
    "../evil.apk",
    "sub/app.apk",
    "app.exe",
    "..apk",
    "app..apk",
    "sub\\app.apk",
    "app.apk/",
    "",
    "app apk.apk",
  ];
  for (const fileName of unsafeNames) {
    const parsed = parseAndroidReleaseManifest({
      versionCode: 1,
      versionName: "1.0.0",
      fileName,
    });
    assert.equal(parsed, null, `expected rejection for ${JSON.stringify(fileName)}`);
  }
});

test("invalid versionCode is rejected", () => {
  const invalidCodes: unknown[] = [0, -3, 1.5, "5", NaN, Infinity];
  for (const versionCode of invalidCodes) {
    const parsed = parseAndroidReleaseManifest({
      versionCode,
      versionName: "1.0.0",
      fileName: "app-release.apk",
    });
    assert.equal(parsed, null, `expected rejection for ${String(versionCode)}`);
  }
});

test("malformed sha256 fails closed and empty sha256 is allowed", () => {
  const validBase = {
    versionCode: 2,
    versionName: "2.0.0",
    fileName: "app-release.apk",
  };

  const badHashes: unknown[] = [
    "abc",
    "z".repeat(64),
    "a".repeat(63),
    "a".repeat(65),
    "g".repeat(64),
    12345,
    {},
  ];
  for (const sha256 of badHashes) {
    const parsed = parseAndroidReleaseManifest({ ...validBase, sha256 });
    assert.equal(parsed, null, `expected rejection for ${String(sha256)}`);
  }

  const omitted = parseAndroidReleaseManifest(validBase);
  assert.ok(omitted);
  assert.equal("sha256" in omitted, false);

  const empty = parseAndroidReleaseManifest({ ...validBase, sha256: "   " });
  assert.ok(empty);
  assert.equal("sha256" in empty, false);
});

test("GET /api/android/latest rejects unauthenticated and demo-token requests", async () => {
  await withEnvAsync({ APP_PIN: "246810", APP_DEMO_PIN: undefined }, async () => {
    const unauthRes = await handleAndroidLatestRequest(
      new Request("http://localhost/api/android/latest")
    );
    assert.equal(unauthRes.status, 401);

    const demo = createSessionToken("Preview", { demo: true });
    const demoRes = await handleAndroidLatestRequest(
      new Request("http://localhost/api/android/latest", {
        headers: { authorization: `Bearer ${demo.token}` },
      })
    );
    assert.equal(demoRes.status, 403);

    const live = createSessionToken("Mother's phone");
    const liveRes = await handleAndroidLatestRequest(
      new Request("http://localhost/api/android/latest", {
        headers: { authorization: `Bearer ${live.token}` },
      })
    );
    assert.equal(liveRes.status, 200);
    assert.deepEqual(await liveRes.json(), { available: false });
  });
});
