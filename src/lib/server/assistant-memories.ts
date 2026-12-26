import crypto from "node:crypto";
import type { AssistantMemory } from "@/lib/assistant/types";
import { getSupabaseAdmin } from "@/lib/server/supabase";

/**
 * Server-side store for long-term assistant memories.
 *
 * Graceful degradation:
 * - Demo Mode: NEVER reads or writes live Supabase (returns empty / no-op).
 * - Local backend (no Supabase env): returns empty / no-op.
 * - Missing table (migration not applied yet): logs once and returns empty / no-op.
 */

interface DbAssistantMemoryRow {
  id: string;
  note: string;
  created_at: string;
}

function mapRow(row: DbAssistantMemoryRow): AssistantMemory {
  return {
    id: row.id,
    note: row.note,
    createdAt: row.created_at,
  };
}

function isMissingTableError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const candidate = err as {
    code?: unknown;
    message?: unknown;
    details?: unknown;
  };
  const code = typeof candidate.code === "string" ? candidate.code : "";
  if (code === "42P01" || code === "PGRST205") return true;
  const text = `${String(candidate.message ?? "")} ${String(candidate.details ?? "")}`.toLowerCase();
  return (
    text.includes("assistant_memories") &&
    (text.includes("does not exist") ||
      text.includes("could not find") ||
      text.includes("schema cache"))
  );
}

let warnedMissingTable = false;

function warnMissingTableOnce(): void {
  if (warnedMissingTable) return;
  warnedMissingTable = true;
  console.warn(
    "[assistant-memories] assistant_memories table is not available yet — apply supabase/assistant-memories-migration.sql. Running without server memory persistence."
  );
}

export interface AssistantMemoryStoreOptions {
  demoMode?: boolean;
}

export async function listAssistantMemories(
  opts?: AssistantMemoryStoreOptions
): Promise<AssistantMemory[]> {
  if (opts?.demoMode === true) return [];
  const supabase = getSupabaseAdmin();
  if (!supabase) return [];

  try {
    const { data, error } = await supabase
      .from("assistant_memories")
      .select("id, note, created_at")
      .order("created_at", { ascending: false })
      .limit(100);

    if (error) {
      if (isMissingTableError(error)) {
        warnMissingTableOnce();
        return [];
      }
      console.error("[assistant-memories] Failed to list memories:", error.message);
      return [];
    }
    if (!Array.isArray(data)) return [];
    return (data as DbAssistantMemoryRow[])
      .filter((row) => row && typeof row.id === "string" && typeof row.note === "string")
      .map(mapRow);
  } catch (err) {
    if (!isMissingTableError(err)) {
      console.error("[assistant-memories] Failed to list memories:", err);
    } else {
      warnMissingTableOnce();
    }
    return [];
  }
}

export async function saveAssistantMemory(
  note: string,
  opts?: AssistantMemoryStoreOptions
): Promise<AssistantMemory | null> {
  const cleanNote = typeof note === "string" ? note.trim() : "";
  if (!cleanNote) return null;
  if (opts?.demoMode === true) return null;
  const supabase = getSupabaseAdmin();
  if (!supabase) return null;

  const id = `mem-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  const createdAt = new Date().toISOString();
  try {
    const { data, error } = await supabase
      .from("assistant_memories")
      .insert({ id, note: cleanNote, created_at: createdAt })
      .select("id, note, created_at")
      .single();

    if (error) {
      if (isMissingTableError(error)) {
        warnMissingTableOnce();
        return null;
      }
      console.error("[assistant-memories] Failed to save memory:", error.message);
      return null;
    }
    if (data && typeof (data as DbAssistantMemoryRow).id === "string") {
      return mapRow(data as DbAssistantMemoryRow);
    }
    return null;
  } catch (err) {
    if (!isMissingTableError(err)) {
      console.error("[assistant-memories] Failed to save memory:", err);
    } else {
      warnMissingTableOnce();
    }
    return null;
  }
}

export async function deleteAssistantMemory(
  id: string,
  opts?: AssistantMemoryStoreOptions
): Promise<boolean> {
  const cleanId = typeof id === "string" ? id.trim() : "";
  if (!cleanId) return false;
  if (opts?.demoMode === true) return false;
  const supabase = getSupabaseAdmin();
  if (!supabase) return false;

  try {
    const { error } = await supabase
      .from("assistant_memories")
      .delete()
      .eq("id", cleanId);
    if (error) {
      if (isMissingTableError(error)) {
        warnMissingTableOnce();
        return false;
      }
      console.error("[assistant-memories] Failed to delete memory:", error.message);
      return false;
    }
    return true;
  } catch (err) {
    if (!isMissingTableError(err)) {
      console.error("[assistant-memories] Failed to delete memory:", err);
    } else {
      warnMissingTableOnce();
    }
    return false;
  }
}
