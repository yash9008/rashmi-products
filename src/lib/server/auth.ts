import crypto from "node:crypto";
import { cookies } from "next/headers";
import { type SyncBackend } from "@/types/sync";

export const SESSION_COOKIE_NAME = "rashmi_session";
export const SESSION_MAX_AGE_SEC = 60 * 60 * 24 * 90; // 90 days
export const NO_STORE_HEADERS = { "cache-control": "no-store" } as const;

const PIN_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const PIN_RATE_LIMIT_MAX_FAILURES = 10;
const DEFAULT_DEMO_PIN = "0000";

interface RateLimitEntry {
  failures: number;
  windowStart: number;
}

const pinRateLimits = new Map<string, RateLimitEntry>();

function sha256Hex(input: string): string {
  return crypto.createHash("sha256").update(input, "utf8").digest("hex");
}

function getConfiguredPin(): string {
  return process.env.APP_PIN?.trim() ?? "";
}

/**
 * The demo PIN opens a browser-isolated sample ledger. It never grants access
 * to the live sync/ledger APIs. `APP_DEMO_PIN=0000` is the zero-config default;
 * setting it to an empty string disables demo unlock.
 */
function getConfiguredDemoPin(): string {
  if (process.env.APP_DEMO_PIN === undefined) return DEFAULT_DEMO_PIN;
  return process.env.APP_DEMO_PIN.trim();
}

function getSessionSecret(): string {
  const explicit = process.env.SESSION_SECRET?.trim();
  if (explicit) return explicit;
  const derivedSeed = `${getConfiguredPin()}:${process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? "local-dev-secret"}`;
  return sha256Hex(`rashmi-session:${derivedSeed}`);
}

function getPinHashPrefix(): string {
  const pin = getConfiguredPin();
  return pin ? sha256Hex(pin).slice(0, 16) : "none";
}

export function getSyncBackend(): SyncBackend {
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  return url && key ? "supabase" : "local";
}

export function isProductionPinMisconfigured(): boolean {
  return (
    getSyncBackend() === "supabase" &&
    process.env.NODE_ENV === "production" &&
    getConfiguredPin().length === 0
  );
}

export function isPinRequired(): boolean {
  return getConfiguredPin().length > 0 || isProductionPinMisconfigured();
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const aHash = crypto.createHash("sha256").update(a, "utf8").digest();
  const bHash = crypto.createHash("sha256").update(b, "utf8").digest();
  return crypto.timingSafeEqual(aHash, bHash);
}

export function verifyPin(candidatePin: string): boolean {
  const expected = getConfiguredPin();
  if (!expected) return false;
  const candidateTrimmed = candidatePin.trim();
  if (!candidateTrimmed) return false;
  return timingSafeStringEqual(expected, candidateTrimmed);
}

export function isDemoPinEnabled(): boolean {
  return getConfiguredDemoPin().length > 0;
}

export function verifyDemoPin(candidatePin: string): boolean {
  const expected = getConfiguredDemoPin();
  if (!expected) return false;
  const candidateTrimmed = candidatePin.trim();
  if (!candidateTrimmed) return false;
  // A configured live PIN always wins if someone picks the same digits.
  if (verifyPin(candidateTrimmed)) return false;
  return timingSafeStringEqual(expected, candidateTrimmed);
}

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "unknown";
}

export function checkPinRateLimit(ip: string): {
  allowed: boolean;
  retryAfterSec: number;
} {
  const entry = pinRateLimits.get(ip);
  if (!entry) return { allowed: true, retryAfterSec: 0 };

  const elapsed = Date.now() - entry.windowStart;
  if (elapsed >= PIN_RATE_LIMIT_WINDOW_MS) {
    pinRateLimits.delete(ip);
    return { allowed: true, retryAfterSec: 0 };
  }

  if (entry.failures >= PIN_RATE_LIMIT_MAX_FAILURES) {
    const remainingMs = PIN_RATE_LIMIT_WINDOW_MS - elapsed;
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil(remainingMs / 1000)),
    };
  }

  return { allowed: true, retryAfterSec: 0 };
}

export function recordPinFailure(ip: string): void {
  const now = Date.now();
  const existing = pinRateLimits.get(ip);
  if (!existing || now - existing.windowStart >= PIN_RATE_LIMIT_WINDOW_MS) {
    pinRateLimits.set(ip, { failures: 1, windowStart: now });
    return;
  }
  existing.failures += 1;
}

export function clearPinFailures(ip: string): void {
  pinRateLimits.delete(ip);
}

export function resetPinRateLimitsForTest(): void {
  pinRateLimits.clear();
}

interface SessionPayload {
  v: 1;
  deviceLabel: string;
  pinPrefix: string;
  exp: number;
  /** Present only on browser-isolated sample-mode sessions. */
  demo?: true;
}

function signPayload(payloadB64: string): string {
  return crypto
    .createHmac("sha256", getSessionSecret())
    .update(payloadB64, "utf8")
    .digest("base64url");
}

export function createSessionToken(
  deviceLabel: string,
  opts?: { demo?: boolean }
): {
  token: string;
  expiresAt: number;
} {
  const cleanLabel = deviceLabel.trim().slice(0, 64) || "Device";
  const expiresAt = Date.now() + SESSION_MAX_AGE_SEC * 1000;
  const isDemo = opts?.demo === true;
  const payload: SessionPayload = {
    v: 1,
    deviceLabel: cleanLabel,
    pinPrefix: getPinHashPrefix(),
    exp: expiresAt,
    ...(isDemo ? { demo: true as const } : {}),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url"
  );
  const sigB64 = signPayload(payloadB64);
  return {
    token: `v1.${payloadB64}.${sigB64}`,
    expiresAt,
  };
}

export function verifySessionToken(
  token: string
):
  | { valid: true; deviceLabel: string; expiresAt: number; demo: boolean }
  | { valid: false } {
  if (!token || typeof token !== "string") return { valid: false };
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return { valid: false };

  const [, payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return { valid: false };

  const expectedSig = signPayload(payloadB64);
  const sigBuf = Buffer.from(sigB64, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expectedBuf.length) return { valid: false };
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return { valid: false };

  try {
    const parsed = JSON.parse(
      Buffer.from(payloadB64, "base64url").toString("utf8")
    ) as Partial<SessionPayload>;
    if (
      parsed.v !== 1 ||
      typeof parsed.exp !== "number" ||
      parsed.exp <= Date.now() ||
      typeof parsed.deviceLabel !== "string" ||
      parsed.pinPrefix !== getPinHashPrefix()
    ) {
      return { valid: false };
    }
    const isDemo = parsed.demo === true;
    if (isDemo && !isDemoPinEnabled()) {
      return { valid: false };
    }
    return {
      valid: true,
      deviceLabel: parsed.deviceLabel,
      expiresAt: parsed.exp,
      demo: isDemo,
    };
  } catch {
    return { valid: false };
  }
}

export async function getRequestSession(request?: Request): Promise<{
  authenticated: boolean;
  deviceLabel: string | null;
  demo: boolean;
}> {
  if (!isPinRequired()) {
    return { authenticated: true, deviceLabel: "Local", demo: false };
  }
  if (isProductionPinMisconfigured()) {
    return { authenticated: false, deviceLabel: null, demo: false };
  }

  const authHeader = request?.headers.get("authorization");
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    const bearerToken = authHeader.slice(7).trim();
    const verified = verifySessionToken(bearerToken);
    if (verified.valid) {
      return {
        authenticated: true,
        deviceLabel: verified.deviceLabel,
        demo: verified.demo,
      };
    }
  }

  try {
    const cookieStore = await cookies();
    const cookieToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (cookieToken) {
      const verified = verifySessionToken(cookieToken);
      if (verified.valid) {
        return {
          authenticated: true,
          deviceLabel: verified.deviceLabel,
          demo: verified.demo,
        };
      }
    }
  } catch {
    // Ignore cookie access outside request context (e.g. unit tests)
  }

  return { authenticated: false, deviceLabel: null, demo: false };
}

export async function requireSyncAuth(
  request: Request
): Promise<
  | { ok: true; deviceLabel: string | null }
  | { ok: false; response: Response }
> {
  if (isProductionPinMisconfigured()) {
    return {
      ok: false,
      response: Response.json(
        { error: "APP_PIN must be configured in production" },
        { status: 503, headers: NO_STORE_HEADERS }
      ),
    };
  }

  if (!isPinRequired()) {
    return { ok: true, deviceLabel: "Local" };
  }

  const session = await getRequestSession(request);
  if (!session.authenticated) {
    return {
      ok: false,
      response: Response.json(
        { error: "PIN authentication required" },
        { status: 401, headers: NO_STORE_HEADERS }
      ),
    };
  }

  // Defense in depth: a demo PIN session is intentionally isolated from the
  // live Supabase/local ledger. Never let it reach sync or ledger writes.
  if (session.demo) {
    return {
      ok: false,
      response: Response.json(
        { error: "Demo mode is sample-only — live ledger is untouched" },
        { status: 403, headers: NO_STORE_HEADERS }
      ),
    };
  }

  return { ok: true, deviceLabel: session.deviceLabel };
}
