import assert from "node:assert/strict";
import test from "node:test";
import {
  createSessionToken,
  requireSyncAuth,
  verifyDemoPin,
  verifyPin,
  verifySessionToken,
} from "@/lib/server/auth";

const ENV_KEYS = ["APP_PIN", "APP_DEMO_PIN", "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"] as const;
type EnvKey = (typeof ENV_KEYS)[number];

function withEnv(overrides: Partial<Record<EnvKey, string | undefined>>, fn: () => void) {
  const previous = new Map<EnvKey, string | undefined>();
  for (const key of ENV_KEYS) {
    previous.set(key, process.env[key]);
    delete process.env[key];
  }
  for (const [key, value] of Object.entries(overrides)) {
    if (value !== undefined) process.env[key as EnvKey] = value;
  }
  try {
    fn();
  } finally {
    for (const key of ENV_KEYS) {
      const value = previous.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test("demo PIN defaults to 0000 and never doubles as the live PIN", () => {
  withEnv({ APP_PIN: "246810" }, () => {
    assert.equal(verifyPin("0000"), false);
    assert.equal(verifyDemoPin("0000"), true);
    assert.equal(verifyDemoPin(" 0000 "), true);
    assert.equal(verifyDemoPin("246810"), false);
    assert.equal(verifyDemoPin("1111"), false);
  });
});

test("live PIN wins when demo PIN collides with it", () => {
  withEnv({ APP_PIN: "0000", APP_DEMO_PIN: "0000" }, () => {
    assert.equal(verifyPin("0000"), true);
    assert.equal(verifyDemoPin("0000"), false);
  });
});

test("demo PIN can be customized or disabled", () => {
  withEnv({ APP_PIN: "246810", APP_DEMO_PIN: "1357" }, () => {
    assert.equal(verifyDemoPin("0000"), false);
    assert.equal(verifyDemoPin("1357"), true);
  });
  withEnv({ APP_PIN: "246810", APP_DEMO_PIN: "" }, () => {
    assert.equal(verifyDemoPin("0000"), false);
  });
});

test("demo session token is flagged and rejected by live sync auth", () => {
  withEnv({ APP_PIN: "246810", APP_DEMO_PIN: undefined }, () => {
    const demoToken = createSessionToken("Preview", { demo: true });
    const demoVerified = verifySessionToken(demoToken.token);
    assert.equal(demoVerified.valid, true);
    if (demoVerified.valid) assert.equal(demoVerified.demo, true);

    const liveToken = createSessionToken("Mother's phone");
    const liveVerified = verifySessionToken(liveToken.token);
    assert.equal(liveVerified.valid, true);
    if (liveVerified.valid) assert.equal(liveVerified.demo, false);
  });
});

test("sync auth rejects demo bearer tokens with 403 and accepts live ones", async () => {
  await withEnvAsync(
    { APP_PIN: "246810", APP_DEMO_PIN: undefined },
    async () => {
      const demo = createSessionToken("Preview", { demo: true });
      const demoReq = new Request("http://localhost/api/sync/pull", {
        headers: { authorization: `Bearer ${demo.token}` },
      });
      const demoAuth = await requireSyncAuth(demoReq);
      assert.equal(demoAuth.ok, false);
      if (!demoAuth.ok) assert.equal(demoAuth.response.status, 403);

      const live = createSessionToken("Mother's phone");
      const liveReq = new Request("http://localhost/api/sync/pull", {
        headers: { authorization: `Bearer ${live.token}` },
      });
      const liveAuth = await requireSyncAuth(liveReq);
      assert.equal(liveAuth.ok, true);
    }
  );
});

test("demo session token stops verifying when demo mode is disabled", () => {
  let token = "";
  withEnv({ APP_PIN: "246810", APP_DEMO_PIN: undefined }, () => {
    token = createSessionToken("Preview", { demo: true }).token;
    assert.equal(verifySessionToken(token).valid, true);
  });
  withEnv({ APP_PIN: "246810", APP_DEMO_PIN: "" }, () => {
    assert.equal(verifySessionToken(token).valid, false);
  });
});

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
