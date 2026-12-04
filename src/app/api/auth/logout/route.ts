import { cookies } from "next/headers";
import { NO_STORE_HEADERS, SESSION_COOKIE_NAME } from "@/lib/server/auth";

export async function POST() {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);
  return Response.json({ ok: true }, { status: 200, headers: NO_STORE_HEADERS });
}
