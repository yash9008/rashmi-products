import { connection } from "next/server";
import { NO_STORE_HEADERS, requireSyncAuth } from "@/lib/server/auth";
import { pullSyncChanges } from "@/lib/server/sync-store";

export async function GET(request: Request) {
  await connection();

  const auth = await requireSyncAuth(request);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const url = new URL(request.url);
    const since = url.searchParams.get("since");
    const result = await pullSyncChanges(since);
    return Response.json(result, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error("[api/sync/pull] Failed to pull sync changes:", err);
    return Response.json(
      { error: "Failed to pull sync changes" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
