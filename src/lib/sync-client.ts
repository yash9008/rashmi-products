import { coalesceOutbox } from "@/lib/sync-merge";
import {
  type AuthSessionResponse,
  type SyncBackend,
  type SyncOperation,
  type SyncPullResponse,
  type SyncPushResponse,
} from "@/types/sync";

export const SYNC_OUTBOX_KEY = "rojmel.sync.outbox.v1";
export const SYNC_META_KEY = "rojmel.sync.meta.v2";
export const SYNC_DEVICE_ID_KEY = "rojmel.sync.device.v1";

export interface ClientSyncMeta {
  cursor: string | null;
  lastSyncedAt: number | null;
  wasAuthenticated: boolean;
  backend: SyncBackend | null;
}

const DEFAULT_CLIENT_SYNC_META: ClientSyncMeta = {
  cursor: null,
  lastSyncedAt: null,
  wasAuthenticated: false,
  backend: null,
};

let lastIssuedClientTs = 0;

function generateId(prefix: string): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function nextClientTimestamp(minPrev = 0): number {
  const next = Math.max(Date.now(), lastIssuedClientTs + 1, minPrev + 1);
  lastIssuedClientTs = next;
  return next;
}

export function createSyncOp<
  K extends SyncOperation["kind"],
  T extends Omit<Extract<SyncOperation, { kind: K }>, "kind" | "opId" | "clientTs">
>(kind: K, payload: T, minPrevTs = 0): Extract<SyncOperation, { kind: K }> {
  return {
    kind,
    opId: generateId("op"),
    clientTs: nextClientTimestamp(minPrevTs),
    ...payload,
  } as unknown as Extract<SyncOperation, { kind: K }>;
}

export function getOrCreateDeviceId(): string {
  if (typeof window === "undefined") return "web-ssr";
  try {
    const existing = window.localStorage.getItem(SYNC_DEVICE_ID_KEY);
    if (existing && existing.trim()) return existing.trim();
    const created = generateId("web");
    window.localStorage.setItem(SYNC_DEVICE_ID_KEY, created);
    return created;
  } catch {
    return generateId("web");
  }
}

export function readOutbox(): SyncOperation[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(SYNC_OUTBOX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SyncOperation[]) : [];
  } catch {
    return [];
  }
}

export function writeOutbox(ops: SyncOperation[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SYNC_OUTBOX_KEY, JSON.stringify(ops));
  } catch {
    // Ignore storage quota issues cleanly
  }
}

export function enqueueOutboxOps(newOps: SyncOperation[]): SyncOperation[] {
  let ops = readOutbox();
  for (const op of newOps) {
    ops = coalesceOutbox(ops, op);
  }
  writeOutbox(ops);
  return ops;
}

export function readClientSyncMeta(): ClientSyncMeta {
  if (typeof window === "undefined") return { ...DEFAULT_CLIENT_SYNC_META };
  try {
    const raw = window.localStorage.getItem(SYNC_META_KEY);
    if (!raw) return { ...DEFAULT_CLIENT_SYNC_META };
    const parsed = JSON.parse(raw) as Partial<ClientSyncMeta>;
    return {
      cursor: typeof parsed.cursor === "string" ? parsed.cursor : null,
      lastSyncedAt:
        typeof parsed.lastSyncedAt === "number" &&
        Number.isFinite(parsed.lastSyncedAt)
          ? parsed.lastSyncedAt
          : null,
      wasAuthenticated: Boolean(parsed.wasAuthenticated),
      backend:
        parsed.backend === "supabase" || parsed.backend === "local"
          ? parsed.backend
          : null,
    };
  } catch {
    return { ...DEFAULT_CLIENT_SYNC_META };
  }
}

export function writeClientSyncMeta(
  patch: Partial<ClientSyncMeta>
): ClientSyncMeta {
  const next = {
    ...readClientSyncMeta(),
    ...patch,
  };
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(SYNC_META_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota issues cleanly
    }
  }
  return next;
}

export async function fetchAuthSession(): Promise<AuthSessionResponse | null> {
  try {
    const res = await fetch("/api/auth/session", { cache: "no-store" });
    if (!res.ok) return null;
    return (await res.json()) as AuthSessionResponse;
  } catch {
    return null;
  }
}

export async function submitBusinessPin(
  pin: string,
  deviceLabel?: string
): Promise<
  | { ok: true; deviceLabel: string }
  | { ok: false; error: string; status: number }
> {
  try {
    const res = await fetch("/api/auth/pin", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        pin,
        ...(deviceLabel?.trim() ? { deviceLabel: deviceLabel.trim() } : {}),
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      deviceLabel?: string;
    };
    if (!res.ok) {
      return {
        ok: false,
        error: data.error || "Could not verify PIN",
        status: res.status,
      };
    }
    return { ok: true, deviceLabel: data.deviceLabel || "Web Browser" };
  } catch {
    return {
      ok: false,
      error: "Network error — unable to reach server",
      status: 0,
    };
  }
}

export async function logoutSession(): Promise<void> {
  try {
    await fetch("/api/auth/logout", { method: "POST" });
  } catch {
    // Ignore network error on lock
  }
}

export async function pushOutboxBatch(
  ops: SyncOperation[],
  deviceId: string
): Promise<
  | { ok: true; data: SyncPushResponse }
  | { ok: false; unauthorized?: boolean; status?: number; error?: string }
> {
  if (ops.length === 0) {
    return {
      ok: true,
      data: {
        ok: true,
        backend: "local",
        appliedCount: 0,
        cursor: new Date().toISOString(),
      },
    };
  }

  try {
    const body = JSON.stringify({ deviceId, operations: ops });
    const res = await fetch("/api/sync/push", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
      keepalive: body.length < 60_000,
    });
    if (res.status === 401 || res.status === 503) {
      return { ok: false, unauthorized: true, status: res.status };
    }
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      return {
        ok: false,
        status: res.status,
        error: data.error || "Sync push failed",
      };
    }
    const data = (await res.json()) as SyncPushResponse;
    return { ok: true, data };
  } catch {
    return { ok: false, error: "Offline" };
  }
}

export async function pullSyncDelta(
  since: string | null
): Promise<
  | { ok: true; data: SyncPullResponse }
  | { ok: false; unauthorized?: boolean; status?: number; error?: string }
> {
  try {
    const url = since
      ? `/api/sync/pull?since=${encodeURIComponent(since)}`
      : "/api/sync/pull";
    const res = await fetch(url, { cache: "no-store" });
    if (res.status === 401 || res.status === 503) {
      return { ok: false, unauthorized: true, status: res.status };
    }
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      return {
        ok: false,
        status: res.status,
        error: data.error || "Sync pull failed",
      };
    }
    const data = (await res.json()) as SyncPullResponse;
    return { ok: true, data };
  } catch {
    return { ok: false, error: "Offline" };
  }
}

export function flushOutboxOnUnload(
  ops: SyncOperation[],
  deviceId: string
): void {
  if (ops.length === 0) return;
  const body = JSON.stringify({ deviceId, operations: ops });
  if (
    typeof navigator !== "undefined" &&
    typeof navigator.sendBeacon === "function" &&
    body.length < 60_000
  ) {
    try {
      const queued = navigator.sendBeacon(
        "/api/sync/push",
        new Blob([body], { type: "application/json" })
      );
      if (queued) return;
    } catch {
      // Fall through to keepalive fetch
    }
  }
  if (typeof fetch === "function") {
    fetch("/api/sync/push", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
      keepalive: body.length < 60_000,
    }).catch(() => {});
  }
}
