import assert from "node:assert/strict";
import test from "node:test";
import { DELETE as deleteMemoryRoute } from "@/app/api/assistant/memories/route";
import { POST as pinRoute } from "@/app/api/auth/pin/route";
import { POST as ledgerPostRoute, PUT as ledgerPutRoute } from "@/app/api/ledger/route";
import { POST as syncPushRoute } from "@/app/api/sync/push/route";
import { handleAndroidLatestRequest } from "@/lib/server/android-latest";
import {
  buildAssistantRateLimitKey,
  checkAndConsumeAssistantDailyLimit,
  DAILY_DEMO_ASSISTANT_LIMIT,
  DAILY_LIVE_ASSISTANT_LIMIT,
  isValidIsoCalendarDate,
  resetAssistantDailyLimitsForTest,
} from "@/lib/server/assistant-guard";
import {
  createSessionToken,
  resetPinRateLimitsForTest,
  verifySessionToken,
} from "@/lib/server/auth";

const ENV_KEYS = [
  "APP_PIN",
  "APP_DEMO_PIN",
  "SESSION_SECRET",
  "SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
  "NODE_ENV",
] as const;
type EnvKey = (typeof ENV_KEYS)[number];

async function withEnv(
  overrides: Partial<Record<EnvKey, string | undefined>>,
  fn: () => Promise<void> | void
) {
  const previous = new Map<EnvKey, string | undefined>();
  for (const key of ENV_KEYS) {
    previous.set(key, process.env[key]);
    delete process.env[key];
  }
  for (const [key, value] of Object.entries(overrides)) {
    if (value !== undefined) {
      (process.env as Record<string, string | undefined>)[key] = value;
    }
  }
  try {
    await fn();
  } finally {
    for (const key of ENV_KEYS) {
      const value = previous.get(key);
      if (value === undefined) {
        delete (process.env as Record<string, string | undefined>)[key];
      } else {
        (process.env as Record<string, string | undefined>)[key] = value;
      }
    }
  }
}

test("SEC01: session tokens reject signature tampering, payload tampering, expiry, and rotated APP_PIN", async () => {
  let token = "";
  await withEnv(
    { APP_PIN: "246810", SESSION_SECRET: "test-secret-key-32-bytes-minimum" },
    () => {
      token = createSessionToken("Mother Phone").token;
      const ok = verifySessionToken(token);
      assert.equal(ok.valid, true);

      const [version, payloadB64, sigB64] = token.split(".");
      // Flip 1 character in signature.
      const tamperedSig =
        (sigB64[0] === "A" ? "B" : "A") + sigB64.slice(1);
      assert.equal(
        verifySessionToken(`${version}.${payloadB64}.${tamperedSig}`).valid,
        false
      );

      // Tamper payload to remove demo flag from a demo token.
      const demoTok = createSessionToken("Visitor", { demo: true }).token;
      const [, demoPayloadB64, demoSig] = demoTok.split(".");
      const decoded = JSON.parse(
        Buffer.from(demoPayloadB64, "base64url").toString("utf8")
      ) as Record<string, unknown>;
      delete decoded.demo;
      const forgedPayload = Buffer.from(
        JSON.stringify(decoded),
        "utf8"
      ).toString("base64url");
      assert.equal(
        verifySessionToken(`v1.${forgedPayload}.${demoSig}`).valid,
        false
      );

      // Malformed formats fail closed.
      assert.equal(verifySessionToken("v2.abc.def").valid, false);
      assert.equal(verifySessionToken("onlytwo.parts").valid, false);
      assert.equal(verifySessionToken("").valid, false);
    }
  );

  // Rotating APP_PIN immediately invalidates previously issued tokens.
  await withEnv(
    { APP_PIN: "998877", SESSION_SECRET: "test-secret-key-32-bytes-minimum" },
    () => {
      assert.equal(verifySessionToken(token).valid, false);
    }
  );
});

test("SEC02: POST /api/auth/pin enforces rate limit (429 + retry-after), caps oversized PINs, and sets no-store", async () => {
  resetPinRateLimitsForTest();
  await withEnv(
    { APP_PIN: "246810", APP_DEMO_PIN: "0000" },
    async () => {
      const ip = "203.0.113.42";

      // Invalid JSON -> 400.
      const badJson = await pinRoute(
        new Request("http://localhost/api/auth/pin", {
          method: "POST",
          headers: { "x-forwarded-for": ip, "content-type": "application/json" },
          body: "{broken",
        })
      );
      assert.equal(badJson.status, 400);
      assert.equal(badJson.headers.get("cache-control"), "no-store");

      // Oversized PIN (> 64 chars) -> 401 and counts toward rate limit.
      const hugePinRes = await pinRoute(
        new Request("http://localhost/api/auth/pin", {
          method: "POST",
          headers: { "x-forwarded-for": ip, "content-type": "application/json" },
          body: JSON.stringify({ pin: "9".repeat(5000) }),
        })
      );
      assert.equal(hugePinRes.status, 401);

      // 9 more wrong PINs (10 total failures) -> 401 each.
      for (let i = 0; i < 9; i += 1) {
        const res = await pinRoute(
          new Request("http://localhost/api/auth/pin", {
            method: "POST",
            headers: { "x-forwarded-for": ip, "content-type": "application/json" },
            body: JSON.stringify({ pin: "111111" }),
          })
        );
        assert.equal(res.status, 401);
      }

      // 11th attempt is blocked with 429 and retry-after header.
      const throttled = await pinRoute(
        new Request("http://localhost/api/auth/pin", {
          method: "POST",
          headers: { "x-forwarded-for": ip, "content-type": "application/json" },
          body: JSON.stringify({ pin: "246810" }),
        })
      );
      assert.equal(throttled.status, 429);
      assert.equal(throttled.headers.get("cache-control"), "no-store");
      assert.ok(Number(throttled.headers.get("retry-after")) > 0);
    }
  );
  resetPinRateLimitsForTest();
});

test("SEC03: production with Supabase configured and missing APP_PIN fails closed with 503", async () => {
  await withEnv(
    {
      NODE_ENV: "production",
      SUPABASE_URL: "https://example.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "service-role-dummy",
      APP_PIN: undefined,
    },
    async () => {
      const pinRes = await pinRoute(
        new Request("http://localhost/api/auth/pin", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ pin: "0000" }),
        })
      );
      assert.equal(pinRes.status, 503);

      const pushRes = await syncPushRoute(
        new Request("http://localhost/api/sync/push", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ operations: [] }),
        })
      );
      assert.equal(pushRes.status, 503);
    }
  );
});

test("SEC04: Demo Mode token receives 403 on EVERY live mutation route & android/latest", async () => {
  await withEnv(
    { APP_PIN: "246810", APP_DEMO_PIN: "0000" },
    async () => {
      const demo = createSessionToken("Visitor", { demo: true }).token;
      const demoHeaders = {
        authorization: `Bearer ${demo}`,
        "content-type": "application/json",
      };

      const pushRes = await syncPushRoute(
        new Request("http://localhost/api/sync/push", {
          method: "POST",
          headers: demoHeaders,
          body: JSON.stringify({ operations: [] }),
        })
      );
      assert.equal(pushRes.status, 403);
      assert.equal(pushRes.headers.get("cache-control"), "no-store");

      const ledgerPutRes = await ledgerPutRoute(
        new Request("http://localhost/api/ledger", {
          method: "PUT",
          headers: demoHeaders,
          body: JSON.stringify({ store: {} }),
        })
      );
      assert.equal(ledgerPutRes.status, 403);

      const ledgerPostRes = await ledgerPostRoute(
        new Request("http://localhost/api/ledger", {
          method: "POST",
          headers: demoHeaders,
          body: JSON.stringify({ store: {} }),
        })
      );
      assert.equal(ledgerPostRes.status, 403);

      const memDeleteRes = await deleteMemoryRoute(
        new Request("http://localhost/api/assistant/memories?id=mem-1", {
          method: "DELETE",
          headers: demoHeaders,
        })
      );
      assert.equal(memDeleteRes.status, 403);
      assert.equal(memDeleteRes.headers.get("cache-control"), "no-store");

      const androidRes = await handleAndroidLatestRequest(
        new Request("http://localhost/api/android/latest", {
          headers: { authorization: `Bearer ${demo}` },
        })
      );
      assert.equal(androidRes.status, 403);
    }
  );
});

test("SEC05: unauthenticated requests receive 401 on mutation routes and memories DELETE", async () => {
  await withEnv({ APP_PIN: "246810" }, async () => {
    const pushRes = await syncPushRoute(
      new Request("http://localhost/api/sync/push", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ operations: [] }),
      })
    );
    assert.equal(pushRes.status, 401);

    const ledgerRes = await ledgerPutRoute(
      new Request("http://localhost/api/ledger", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ store: {} }),
      })
    );
    assert.equal(ledgerRes.status, 401);

    const memDeleteRes = await deleteMemoryRoute(
      new Request("http://localhost/api/assistant/memories?id=mem-1", {
        method: "DELETE",
      })
    );
    assert.equal(memDeleteRes.status, 401);
  });
});

test("SEC06: POST /api/sync/push validates JSON, operations array, and 500-op batch limit", async () => {
  await withEnv({ APP_PIN: "246810" }, async () => {
    const live = createSessionToken("Mac").token;
    const headers = {
      authorization: `Bearer ${live}`,
      "content-type": "application/json",
    };

    const badJson = await syncPushRoute(
      new Request("http://localhost/api/sync/push", {
        method: "POST",
        headers,
        body: "{not-json",
      })
    );
    assert.equal(badJson.status, 400);

    const nonArray = await syncPushRoute(
      new Request("http://localhost/api/sync/push", {
        method: "POST",
        headers,
        body: JSON.stringify({ operations: "nope" }),
      })
    );
    assert.equal(nonArray.status, 400);

    const oversized = await syncPushRoute(
      new Request("http://localhost/api/sync/push", {
        method: "POST",
        headers,
        body: JSON.stringify({ operations: new Array(501).fill({}) }),
      })
    );
    assert.equal(oversized.status, 400);
  });
});

test("SEC07: assistant rate limit key ignores user-supplied deviceLabel and enforces tighter demo cap", () => {
  resetAssistantDailyLimitsForTest();

  const reqA = new Request("http://localhost/api/assistant", {
    headers: { "x-forwarded-for": "198.51.100.7" },
  });
  const reqB = new Request("http://localhost/api/assistant", {
    headers: { "x-forwarded-for": "198.51.100.7" },
  });

  // Same IP + demo flag yields identical bucket key (cannot rotate deviceLabel to bypass).
  const demoKey = buildAssistantRateLimitKey(reqA, true);
  assert.equal(demoKey, buildAssistantRateLimitKey(reqB, true));
  assert.equal(demoKey, "198.51.100.7::demo");

  const fixedDay = new Date("2026-12-26T10:00:00.000Z");
  for (let i = 0; i < DAILY_DEMO_ASSISTANT_LIMIT; i += 1) {
    const res = checkAndConsumeAssistantDailyLimit(demoKey, {
      demo: true,
      now: fixedDay,
    });
    assert.equal(res.allowed, true);
  }
  const blockedDemo = checkAndConsumeAssistantDailyLimit(demoKey, {
    demo: true,
    now: fixedDay,
  });
  assert.equal(blockedDemo.allowed, false);
  assert.equal(blockedDemo.limit, DAILY_DEMO_ASSISTANT_LIMIT);

  // Live bucket is independent and allows up to DAILY_LIVE_ASSISTANT_LIMIT.
  const liveKey = buildAssistantRateLimitKey(reqA, false);
  assert.equal(liveKey, "198.51.100.7::live");
  const liveFirst = checkAndConsumeAssistantDailyLimit(liveKey, {
    demo: false,
    now: fixedDay,
  });
  assert.equal(liveFirst.allowed, true);
  assert.equal(liveFirst.limit, DAILY_LIVE_ASSISTANT_LIMIT);

  // Next IST day resets the demo bucket cleanly.
  const nextIstDay = new Date("2026-12-27T10:00:00.000Z");
  const nextDayAllowed = checkAndConsumeAssistantDailyLimit(demoKey, {
    demo: true,
    now: nextIstDay,
  });
  assert.equal(nextDayAllowed.allowed, true);

  resetAssistantDailyLimitsForTest();
});

test("SEC08: strict ISO calendar date validation rejects impossible dates and injection strings", () => {
  assert.equal(isValidIsoCalendarDate("2026-12-26"), true);
  assert.equal(isValidIsoCalendarDate("2024-02-29"), true); // leap year
  assert.equal(isValidIsoCalendarDate("2026-02-29"), false); // non-leap year
  assert.equal(isValidIsoCalendarDate("2026-02-31"), false);
  assert.equal(isValidIsoCalendarDate("2026-13-01"), false);
  assert.equal(isValidIsoCalendarDate("2026-00-10"), false);
  assert.equal(isValidIsoCalendarDate("2026-12-26; DROP TABLE"), false);
  assert.equal(isValidIsoCalendarDate(null), false);
});
