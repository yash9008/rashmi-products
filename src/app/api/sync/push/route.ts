import { NO_STORE_HEADERS, requireSyncAuth } from "@/lib/server/auth";
import {
  InvalidSyncOperationError,
  pushSyncOperations,
} from "@/lib/server/sync-store";

const MAX_OPERATIONS_PER_BATCH = 500;

export async function POST(request: Request) {
  const auth = await requireSyncAuth(request);
  if (!auth.ok) {
    return auth.response;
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

  if (!body || typeof body !== "object") {
    return Response.json(
      { error: "Invalid sync push payload" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const candidate = body as { deviceId?: unknown; operations?: unknown };
  if (!Array.isArray(candidate.operations)) {
    return Response.json(
      { error: "operations must be an array" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (candidate.operations.length > MAX_OPERATIONS_PER_BATCH) {
    return Response.json(
      {
        error: `Too many operations in one batch (max ${MAX_OPERATIONS_PER_BATCH})`,
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const deviceId =
    typeof candidate.deviceId === "string" && candidate.deviceId.trim()
      ? candidate.deviceId.trim()
      : auth.deviceLabel ?? "web";

  try {
    const result = await pushSyncOperations(candidate.operations, deviceId);
    return Response.json(result, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    if (err instanceof InvalidSyncOperationError) {
      return Response.json(
        { error: err.message },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    console.error("[api/sync/push] Failed to push sync operations:", err);
    return Response.json(
      { error: "Failed to push sync operations" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
