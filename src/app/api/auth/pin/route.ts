import { cookies } from "next/headers";
import {
  checkPinRateLimit,
  clearPinFailures,
  createSessionToken,
  getClientIp,
  isPinRequired,
  isProductionPinMisconfigured,
  NO_STORE_HEADERS,
  recordPinFailure,
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SEC,
  verifyDemoPin,
  verifyPin,
} from "@/lib/server/auth";

const MAX_PIN_LENGTH = 64;

export async function POST(request: Request) {
  if (isProductionPinMisconfigured()) {
    return Response.json(
      { error: "APP_PIN must be configured in production" },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { error: "Invalid JSON body" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const candidatePin =
    body &&
    typeof body === "object" &&
    "pin" in body &&
    typeof (body as { pin?: unknown }).pin === "string"
      ? (body as { pin: string }).pin
      : "";
  const rawDeviceLabel =
    body &&
    typeof body === "object" &&
    "deviceLabel" in body &&
    typeof (body as { deviceLabel?: unknown }).deviceLabel === "string"
      ? (body as { deviceLabel: string }).deviceLabel
      : "Web Browser";
  const deviceLabel = rawDeviceLabel.trim().slice(0, 64) || "Web Browser";

  if (!isPinRequired()) {
    const { token, expiresAt } = createSessionToken(deviceLabel);
    return Response.json(
      { ok: true, token, expiresAt, deviceLabel },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  const ip = getClientIp(request);
  const rateLimit = checkPinRateLimit(ip);
  if (!rateLimit.allowed) {
    return Response.json(
      {
        error: `Too many incorrect PIN attempts. Try again in ${Math.ceil(rateLimit.retryAfterSec / 60)} min.`,
      },
      {
        status: 429,
        headers: {
          ...NO_STORE_HEADERS,
          "retry-after": String(rateLimit.retryAfterSec),
        },
      }
    );
  }

  if (candidatePin.length > MAX_PIN_LENGTH) {
    recordPinFailure(ip);
    return Response.json(
      { error: "Incorrect PIN" },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  const isLivePin = verifyPin(candidatePin);
  const isDemoPin = !isLivePin && verifyDemoPin(candidatePin);
  if (!isLivePin && !isDemoPin) {
    recordPinFailure(ip);
    return Response.json(
      { error: "Incorrect PIN" },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  clearPinFailures(ip);
  const { token, expiresAt } = createSessionToken(deviceLabel, {
    demo: isDemoPin,
  });

  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE_SEC,
  });

  return Response.json(
    { ok: true, token, expiresAt, deviceLabel, demo: isDemoPin },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}
