import { connection } from "next/server";
import {
  getRequestSession,
  isPinRequired,
  isProductionPinMisconfigured,
  NO_STORE_HEADERS,
} from "@/lib/server/auth";
import {
  deleteAssistantMemory,
  listAssistantMemories,
} from "@/lib/server/assistant-memories";

type MemoriesAuthResult =
  | { ok: true; deviceLabel: string | null; demo: boolean }
  | { ok: false; response: Response };

async function requireMemoriesAuth(request: Request): Promise<MemoriesAuthResult> {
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
    return { ok: true, deviceLabel: "Local", demo: false };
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
  return { ok: true, deviceLabel: session.deviceLabel, demo: session.demo };
}

export async function GET(request: Request) {
  await connection();
  const auth = await requireMemoriesAuth(request);
  if (!auth.ok) return auth.response;

  // Demo Mode never reads live Supabase assistant_memories.
  if (auth.demo) {
    return Response.json(
      { memories: [], demo: true },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const memories = await listAssistantMemories({ demoMode: false });
    return Response.json(
      { memories },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("[api/assistant/memories] Failed to list memories:", err);
    return Response.json(
      { error: "Failed to list assistant memories" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function DELETE(request: Request) {
  const auth = await requireMemoriesAuth(request);
  if (!auth.ok) return auth.response;

  // Demo Mode is strictly read/sample-only: reject server mutation with 403.
  if (auth.demo) {
    return Response.json(
      { error: "Demo mode is sample-only — live assistant memories are untouched" },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  let id = new URL(request.url).searchParams.get("id")?.trim() ?? "";
  if (!id) {
    try {
      const body: unknown = await request.json();
      if (
        body &&
        typeof body === "object" &&
        typeof (body as { id?: unknown }).id === "string"
      ) {
        id = (body as { id: string }).id.trim();
      }
    } catch {
      // No JSON body — id must come from query string.
    }
  }
  if (!id) {
    return Response.json(
      { error: "Memory id is required" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const deleted = await deleteAssistantMemory(id, { demoMode: false });
    return Response.json(
      { ok: true, deleted },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("[api/assistant/memories] Failed to delete memory:", err);
    return Response.json(
      { error: "Failed to delete assistant memory" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
