import { connection } from "next/server";
import { getStoreFreshness, normalizeStore } from "@/lib/storage";
import { NO_STORE_HEADERS, requireSyncAuth } from "@/lib/server/auth";
import {
  readFullStoreFromBackend,
  replaceFullStoreInBackend,
} from "@/lib/server/sync-store";

export async function GET(request: Request) {
  await connection();

  const auth = await requireSyncAuth(request);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const store = await readFullStoreFromBackend();
    return Response.json(
      { store },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("[api/ledger] Failed to read ledger:", err);
    return Response.json(
      { error: "Failed to read ledger" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

async function handleSave(request: Request) {
  const auth = await requireSyncAuth(request);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const body = await request.json();
    const candidate =
      body && typeof body === "object" && "store" in body ? body.store : body;
    const rawProfiles =
      candidate && typeof candidate === "object"
        ? (candidate as { profiles?: unknown }).profiles
        : undefined;
    const hasIncomingProfiles =
      Array.isArray(rawProfiles) && rawProfiles.length > 0;
    const parsed = normalizeStore(candidate);
    if (!parsed) {
      return Response.json(
        { error: "Invalid ledger store" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    // Older snapshots omit `profiles`; keep the stored custom/renamed list
    // instead of replacing it with the seeded defaults.
    if (!hasIncomingProfiles) {
      try {
        const existing = await readFullStoreFromBackend();
        if (existing?.profiles && existing.profiles.length > 0) {
          parsed.profiles = existing.profiles;
        }
      } catch {
        // Preserve the parsed defaults if the existing store cannot be read.
      }
    }

    if (
      typeof parsed.updatedAt !== "number" ||
      !Number.isFinite(parsed.updatedAt)
    ) {
      parsed.updatedAt = Math.max(Date.now(), getStoreFreshness(parsed));
    }

    const result = await replaceFullStoreInBackend(
      parsed,
      auth.deviceLabel ?? "web"
    );
    if (!result.ok) {
      return Response.json(
        { error: "Stale ledger snapshot", store: result.existing },
        { status: 409, headers: NO_STORE_HEADERS }
      );
    }

    return Response.json(
      { ok: true, updatedAt: result.updatedAt },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    if (err instanceof SyntaxError) {
      return Response.json(
        { error: "Invalid JSON body" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    console.error("[api/ledger] Failed to write ledger:", err);
    return Response.json(
      { error: "Failed to save ledger" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function PUT(request: Request) {
  return handleSave(request);
}

export async function POST(request: Request) {
  return handleSave(request);
}
