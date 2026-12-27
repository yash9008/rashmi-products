# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Done This Session (27 Dec) — Assistant Low Reasoning, Anti-Hallucination & Composable Queries (`fix/assistant-reasoning-and-queries` → `main`)
- **DeepSeek Reasoning & Prompt Honesty (`deepseek.ts`, `prompt.ts`):** Enabled OpenRouter `reasoning: { effort: "low" }`, bumped `max_tokens` (`600` → `1500`) and timeout (`8s` → `15s`), and added strict Rule 13 forbidding product substitution so unknown items (e.g. `"Ghavne"`) are preserved verbatim for the engine's `Unknown product` guard instead of silently mapping to `Ukdiche Modak`.
- **Composable Shop Queries & Real Closing Cash (`types.ts`, `engine.ts`, `route.ts`, `client-snapshot.ts`):**
  - Added `party_summary`, `product_sales` (delivery-charge excluded, zero Udhari double-counting), and `expense_summary` across `day` / `week` / `month` periods, plus defense-in-depth routing so `today_summary` + `party` answers `party_summary` (e.g. `"Ajj tatke che kiti zalet?"`).
  - Added `todayOpeningCash` to `AssistantStoreSnapshot` (populated via `computeDaySummary`) so `today_summary` reports exact pouch closing cash matching the Cashbook header and labels 1-day nets honestly when opening cash is omitted.
- **Verification:** `npm run test:assistant` (`53/53`), `npm test` (`273/273` incl. 7 new adversarial tests), `npx tsc --noEmit`, and `npm run lint` all green; zero schema/sync changes.

## Current State & Bugs
- **Live (`main` on Web/Vercel; Android `v1.19` releasing):** AI Assistant with `SOUL.md`, 48h rolling context, `low` reasoning, composable party/product/expense queries, and Android auto-scroll + `todayOpeningCash` parity (`https://rashmi-products.vercel.app`).
- **Local-only untracked/unstaged files:** Web checkout has `design/`, `elyx.json`, `src/app/favicon.ico.png`, `package-lock.json`; Android has `AGENTS.md`, `.githooks/`.

## Exact Next Step
1. Verify live `"Ajj tatke che kiti zalet?"`, `"Salvi ghavne udhari 70 pc ₹15 rate"`, and auto-scroll on phone after installing Android `v1.19` via Cloud Sync → **Check for app update**.
2. Phase 2 backlog: Android 2-tap wholesale shop/expense shortcuts + widget, evening close-day reminder, and `README.md` cleanup.
