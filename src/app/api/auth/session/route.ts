import { connection } from "next/server";
import {
  getRequestSession,
  getSyncBackend,
  isPinRequired,
  isProductionPinMisconfigured,
  NO_STORE_HEADERS,
} from "@/lib/server/auth";
import { type AuthSessionResponse } from "@/types/sync";

export async function GET(request: Request) {
  await connection();

  const backend = getSyncBackend();
  const misconfigured = isProductionPinMisconfigured();
  const pinRequired = isPinRequired();
  const session = await getRequestSession(request);

  const body: AuthSessionResponse = {
    backend,
    pinRequired,
    authenticated: !misconfigured && (!pinRequired || session.authenticated),
    deviceLabel: session.deviceLabel,
    demo: session.demo,
    ...(misconfigured ? { misconfigured: true } : {}),
  };

  return Response.json(body, { status: 200, headers: NO_STORE_HEADERS });
}
