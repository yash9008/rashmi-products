# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Done This Session (27 Dec) — Universal `SOUL.md` & 48h Hybrid Rolling Context (`main`)
- **Universal `SOUL.md` (`src/lib/assistant/SOUL.md`, `prompt.ts`):** Added a lean, model-agnostic ~150-token `SOUL.md` (English-first, replying in Marathi/Hindi only when natural to match the user; calm 1–2 line replies; bias toward action; zero hardcoded names/products) loaded at the top of `buildAssistantSystemPrompt`.
- **48h Hybrid Rolling Context (`prompt.ts`, `engine.ts`, `types.ts`, `deepseek.ts`, `route.ts`):**
  - Added `buildRecentLedgerContext` (today + yesterday Cashbook entries, Udhari orders & payments with exact IDs, capped at 40 newest) so edits target any entry from the last 48 hours via `patch.targetEntryId` → `patch.targetParty` → last-message fallback (preserving verified pouch backdate guard).
  - Raised incoming `recentMessages` cap to 30 (`route.ts`) and prompt chat history to 24 (`prompt.ts`) so Option 3 rolling chat + `[Undone: ...]` markers carry through cleanly.
  - Replaced stiff Hindi `"Nothing to update"` error card with a calm plain-English `answer` reply.
- **Verification:** `npm run test:assistant` (`46/46`), `npm test` (`266/266` incl. 6 new tests in `rolling-context.test.ts`), `npx tsc --noEmit`, `npm run lint`, and `npm run build` all green; zero schema/sync changes.

## Current State & Bugs
- **Live (`main` on Web/Vercel; Android `v1.17` releasing):** AI Assistant with universal `SOUL.md`, 48h hybrid rolling context, Marathi Udhari upgrades, and Android single-feed conversational UI + voice (`https://rashmi-products.vercel.app`, `OPENROUTER_API_KEY` active on Vercel, `public.assistant_memories` live in Supabase).
- **Local-only untracked/unstaged files:** Web checkout has `design/`, `elyx.json`, `src/app/favicon.ico.png`, `package-lock.json`; Android has `AGENTS.md`, `.githooks/`.

## Exact Next Step
1. Verify live English-first replies, 48h edits, and Undo → re-log on Mom's phone after installing Android `v1.17` via Cloud Sync → **Check for app update**.
2. Phase 2 backlog: Android 2-tap wholesale shop/expense shortcuts + widget, evening close-day reminder, and `README.md` cleanup.
