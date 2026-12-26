import { createSyncOp } from "@/lib/sync-client";
import type {
  AssistantCardAction,
  AssistantDraftAction,
  AssistantEntryRef,
  AssistantRateUpdateOffer,
  ParsedIntent,
} from "@/lib/assistant/types";
import type { SyncOperation } from "@/types/sync";

/**
 * Build deterministic delete operations for every entry referenced by a saved
 * assistant card. Used by the card's `Undo` button so it works without a
 * second network round-trip and can never touch entries from another card.
 */
export function buildUndoOpsForEntryRefs(
  refs: AssistantEntryRef[]
): SyncOperation[] {
  const ops: SyncOperation[] = [];
  const seen = new Set<string>();
  for (const ref of refs) {
    if (!ref || typeof ref.id !== "string" || !ref.id.trim()) continue;
    const key = `${ref.kind}:${ref.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (ref.kind === "udhari_order") {
      ops.push(createSyncOp("delete_udhari_order", { id: ref.id }));
    } else if (ref.kind === "udhari_payment") {
      ops.push(
        createSyncOp("delete_udhari_payment", {
          paymentId: ref.id,
          ledgerEntryIds: ref.linkedEntryId ? [ref.linkedEntryId] : [],
        })
      );
    } else {
      ops.push(
        createSyncOp("delete_entry", {
          id: ref.id,
          date: ref.date,
        })
      );
    }
  }
  return ops;
}

function patchMoveDraft(
  field: "move_to_udhari" | "move_to_cash",
  pendingDraft: ParsedIntent | undefined
): AssistantDraftAction {
  if (
    pendingDraft &&
    pendingDraft.intent === "patch_previous" &&
    pendingDraft.patch?.field === field
  ) {
    return { ...pendingDraft };
  }
  return {
    intent: "patch_previous",
    paymentMode: null,
    patch:
      field === "move_to_cash"
        ? { field, value: "cash" }
        : { field },
  };
}

/**
 * Translate a receipt card action into the `confirmDraft` payload for
 * `/api/assistant`'s deterministic fast path. Returns null for actions that
 * are handled locally (`undo`, `update_default_rate`).
 */
export function buildConfirmDraftForAction(
  action: AssistantCardAction,
  pendingDraft: ParsedIntent | undefined
): AssistantDraftAction | null {
  switch (action.kind) {
    case "confirm_cash":
    case "confirm_upi":
    case "confirm_udhari": {
      if (!pendingDraft) return null;
      const paymentMode =
        action.kind === "confirm_cash"
          ? "cash"
          : action.kind === "confirm_upi"
            ? "upi"
            : "udhari";
      return { ...pendingDraft, paymentMode };
    }
    case "confirm_backdate": {
      if (!pendingDraft) return null;
      return { ...pendingDraft, confirmedBackdate: true, confirmed: true };
    }
    case "move_to_udhari":
      return patchMoveDraft("move_to_udhari", pendingDraft);
    case "move_to_cash":
      return patchMoveDraft("move_to_cash", pendingDraft);
    default:
      return null;
  }
}

/** Patch drafts target the previous entry via `recentMessages[].entryRefs`. */
export function confirmDraftNeedsTargetedHistory(
  draft: AssistantDraftAction
): boolean {
  return draft.intent === "patch_previous";
}

/** Recover the rate offer from an `update_default_rate` action's payload. */
export function rateOfferFromAction(
  action: AssistantCardAction
): AssistantRateUpdateOffer | null {
  const payload = action.payload;
  if (!payload) return null;
  const party = payload.party;
  const productId = payload.productId;
  const productName = payload.productName;
  const unit = payload.unit;
  const rate = payload.rate;
  if (
    typeof party !== "string" ||
    typeof productId !== "string" ||
    typeof productName !== "string" ||
    (unit !== "pkt" && unit !== "pc" && unit !== "kg") ||
    typeof rate !== "number" ||
    !Number.isFinite(rate) ||
    rate <= 0
  ) {
    return null;
  }
  return { party, productId, productName, unit, rate };
}
