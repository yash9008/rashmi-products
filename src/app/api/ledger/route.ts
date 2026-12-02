import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { connection } from "next/server";
import { getStoreFreshness, normalizeStore } from "@/lib/storage";

const DATA_DIR = path.join(process.cwd(), "data");
const LEDGER_PATH = path.join(DATA_DIR, "ledger.json");
const NO_STORE_HEADERS = { "cache-control": "no-store" } as const;

let writeQueue: Promise<void> = Promise.resolve();

function withWriteLock<T>(task: () => Promise<T>): Promise<T> {
  const run = writeQueue.then(task, task);
  writeQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

export async function GET() {
  await connection();

  try {
    const raw = await fs.readFile(LEDGER_PATH, "utf8");
    const parsed = normalizeStore(JSON.parse(raw));
    return Response.json({ store: parsed }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === "ENOENT") {
      return Response.json({ store: null }, { status: 200, headers: NO_STORE_HEADERS });
    }
    console.error("[api/ledger] Failed to read ledger:", err);
    return Response.json(
      { error: "Failed to read ledger" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

async function handleSave(request: Request) {
  try {
    const body = await request.json();
    const candidate =
      body && typeof body === "object" && "store" in body ? body.store : body;
    const parsed = normalizeStore(candidate);
    if (!parsed) {
      return Response.json(
        { error: "Invalid ledger store" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    return await withWriteLock(async () => {
      let existing = null;
      try {
        const raw = await fs.readFile(LEDGER_PATH, "utf8");
        existing = normalizeStore(JSON.parse(raw));
      } catch (readErr) {
        if ((readErr as NodeJS.ErrnoException)?.code !== "ENOENT") {
          throw readErr;
        }
      }

      if (
        existing &&
        typeof existing.updatedAt === "number" &&
        typeof parsed.updatedAt === "number" &&
        parsed.updatedAt < existing.updatedAt
      ) {
        return Response.json(
          { error: "Stale ledger snapshot", store: existing },
          { status: 409, headers: NO_STORE_HEADERS }
        );
      }

      if (typeof parsed.updatedAt !== "number" || !Number.isFinite(parsed.updatedAt)) {
        parsed.updatedAt = Math.max(Date.now(), getStoreFreshness(parsed));
      }

      await fs.mkdir(DATA_DIR, { recursive: true });
      const tmpPath = `${LEDGER_PATH}.${process.pid}.${crypto.randomUUID()}.tmp`;
      try {
        await fs.writeFile(tmpPath, `${JSON.stringify(parsed, null, 2)}\n`, "utf8");
        await fs.rename(tmpPath, LEDGER_PATH);
      } catch (writeErr) {
        await fs.unlink(tmpPath).catch(() => {});
        throw writeErr;
      }

      return Response.json(
        { ok: true, updatedAt: parsed.updatedAt },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    });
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
