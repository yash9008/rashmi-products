# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Done This Session (28 Dec) — Android Tool-Calling Assistant Agent (`feature/assistant-tool-agent` → `main`)
- **Real Tool-Calling Agent Loop (`src/lib/assistant/agent.ts`, `src/lib/assistant/tools.ts`, `src/app/api/assistant/route.ts`):**
  - Replaced the rigid single-shot JSON classifier on Android (`client === "android"`) with an OpenRouter/DeepSeek tool-calling loop (`tool_choice: "auto"`, `reasoning: { effort: "low" }`, max 4 steps, 18s/call timeout, 32s budget) and a lean system prompt; Web (`client === "web"`) and `confirmDraft` fast paths stay untouched.
  - Added 10 deterministic in-memory tools over `storeSnapshot`: read tools (`query_entries` with date/period/mode/type/party/product/`handledBy` filters + paise-safe totals, `get_day_summary`, `get_udhari_balance` with open orders, `get_party_rates`) and write tools (`add_product` emitting `upsert_product` + updating the working snapshot for same-turn chaining, plus `log_sale`, `log_udhari_payment`, `log_expense`, `patch_entry`, `save_memory` delegating money math, FIFO Udhari, shop habits, and verified-pouch backdate guards to `evaluateParsedIntent`).
  - Added 1-call fast path for straightforward saved/actionable-confirmation writes, and card-less conversational replies for read-only Q&A and unknown-product follow-ups (compatible with existing Android `v1.19` with zero APK update).
- **Verification:** `npm test` (`281/281` incl. 8 new adversarial tests in `agent.test.ts`), `npx tsc --noEmit`, `npm run lint`, `npm run build`, and live DeepSeek V4.1 Flash smoke tests (`"Yesterday's upi payments"` + chained `add_product` → `log_sale` for Ghavne/Salvi) all green; zero schema/sync changes.

## Current State & Bugs
- **Live (`main` pushed to `origin/main` → Vercel auto-deploy; Android `v1.19` compatible as-is):** Android Assistant now runs the tool-calling agent loop at `https://rashmi-products.vercel.app/api/assistant`.
- **Local-only untracked/unstaged files:** Web checkout has `design/`, `elyx.json`, `src/app/favicon.ico.png`, `package-lock.json`; Android has `AGENTS.md`, `.githooks/`.

## Exact Next Step
1. Test `"Yesterday's upi payments"` and `"Salvi ghavne udhari 70pc ₹15 rate yesterday"` live on Android `v1.19` once Vercel finishes deploying `main`.
2. Phase 2 backlog: Android 2-tap wholesale shop/expense shortcuts + widget, evening close-day reminder, and `README.md` cleanup.
