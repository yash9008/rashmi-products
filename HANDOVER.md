# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Done This Session (26 Dec) — AI Assistant Phase 1 + Phase 2 (Web/PWA, `main`)
- **Unified AI Backend (`/api/assistant`, `/api/assistant/memories`):** OpenRouter (`deepseek/deepseek-v4.1-flash-1214`, `provider: { sort: "latency" }`) + direct DeepSeek fallback, PIN auth + Demo Mode isolation + 200/day limit, deterministic engine (`src/lib/assistant/engine.ts`) with exact `partyRates`/split remainder math, mismatch refusal, Udhari payment double-count guard, verified pouch cutoff gate, learned shop payment confidence, and `client: "web" | "android"` mode split (token-lean data-entry on Web; conversational + MTD digest ready for Android Phase 3).
- **Single-Feed Assistant UI (`AssistantView.tsx`, `AssistantReceiptCard.tsx`):** Default landing view with live `Closing cash · Today` strip, quick chips, `mr-IN` voice mic, Memories popover, interactive receipt/draft cards (`Undo`, `Move to Udhari/Cash`, `Save as Cash/UPI/Udhari`, `Confirm backdate`, `Update default rate`), and zero-stale-cache `SyncOperation[]` apply via `commitMutation`; all manual screens (`Cashbook`, `Udhari`, `Pre-Orders`, `Statements`, `Shop Rates`) preserved in sidebar/nav.
- **Database & Verification:** Applied additive `supabase/assistant-memories-migration.sql` (`public.assistant_memories`) to Supabase. `npx tsc --noEmit`, `npm run lint`, `npm test` (all suites including 34 new assistant tests), and `npm run build` (`14/14` routes) all green.
- **Earlier 26 Dec (`main`):** Simplified `PouchHandoffStrip` + flipped "Change given" UI to `"Customer gave (₹)"` (`ChangeGivenCard.tsx`, `change-given.ts`).

## Current State & Bugs
- **Live (`main` on Web; Android `v1.8`):** AI Assistant (Web/PWA — needs `OPENROUTER_API_KEY` or `DEEPSEEK_API_KEY` in Vercel env vars), Simplified Pouch Handoff UI + Customer Gave Change UI (Web), Delivery Person Settlement Model (Web + Supabase), Direct-from-Pouch `By`, Slice Flow mobile PWA redesign, unified `pkt | pc | kg` + Shop Rates inline Add Item, CA-safe Verify Pouch cutoff, Warm Paper & Obsidian theme, Pre-Orders Command Center, Unified Shop Names, and Daily Packet Dispatch Matrix.
- **Local-only untracked/unstaged files:** Web main checkout has `design/`, `elyx.json`, `src/app/favicon.ico.png`, `package-lock.json`; Android has `AGENTS.md`, `.githooks/`.

## Exact Next Step
1. Test the Web/PWA Assistant on real entries today (27 Dec) — now running `deepseek/deepseek-v4.1-flash-1214` with `reasoning: { effort: "none" }` (no empty/truncated JSON errors, lower token burn).
2. Before/during **Phase 3 (Android)** for Mother's Marathi usage, add the 3 logged Marathi Udhari upgrades to `/api/assistant`: (a) `"sagli udhari bharli" / "paid all"` 1-tap full-balance confirmation card, (b) product-quantity Udhari settlement matching (e.g. `"360 modakanchi udhari"` → open 360 Modak order ₹4,320, never ₹360), and (c) multi-party Udhari settlements (`"Anand and Vivek paid their modak udhari"`). Then build the thin Compose single-feed screen (`client: "android"`, native `SpeechRecognizer`, Room `SyncOperation` apply), alongside porting Direct-from-Pouch `By`, Delivery Person Settlement Model, `Customer gave (₹)` UI, and Simplified Pouch Handoff UI to Android and shipping a new signed APK.
3. Phase 2 backlog: Android 2-tap wholesale shop/expense shortcuts + widget, evening close-day reminder, and `README.md` cleanup.
