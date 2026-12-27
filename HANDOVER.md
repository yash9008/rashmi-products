# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Done This Session (27 Dec) — AI Assistant Marathi Udhari Upgrades (`main`)
- **OpenRouter Reliability (`deepseek.ts`):** Disabled hidden reasoning tokens (`reasoning: { effort: "none" }`, `max_tokens: 600`) on `deepseek/deepseek-v4.1-flash-1214` to eliminate empty/truncated JSON errors and cut wasted token burn.
- **3 Marathi Udhari Settlement Upgrades (`engine.ts`, `prompt.ts`, `deepseek.ts`, `types.ts`, `AssistantReceiptCard.tsx`):**
  - Full-balance settlement (`"Anand sweets ne sagli udhari bharli"`) → 1-tap `Save ₹4,320 Cash` / `Save ₹4,320 UPI` confirmation using exact `udhari.ts` remaining balances.
  - Product-quantity matching (`"Anand sweet ne 360 modakanchi udhari bharli"`) → resolves open 360 Modak order (`₹4,320` + linked `orderId`), never mislogs as `₹360`.
  - Multi-party Udhari settlements (`"Anand and Vivek paid their modak udhari"`) → combined confirmation card + atomic multi-payment commit + group Undo, preserving verified pouch backdate guard.
- **Verification:** `npx tsc --noEmit`, `npm run lint`, `npm test` (`260/260`, 40 assistant tests), and `npm run build` all green; zero schema/sync changes.

## Current State & Bugs
- **Live (`main` on Web; Android `v1.8`):** AI Assistant with Marathi Udhari upgrades (Web/PWA on `https://rashmi-products.vercel.app`, `OPENROUTER_API_KEY` active on Vercel, `public.assistant_memories` live in Supabase), Simplified Pouch Handoff UI + Customer Gave Change UI, Delivery Person Settlement Model, Direct-from-Pouch `By`, Slice Flow mobile PWA redesign, unified `pkt | pc | kg`, CA-safe Verify Pouch cutoff, Warm Paper & Obsidian theme, Pre-Orders Command Center, Unified Shop Names, and Daily Packet Dispatch Matrix.
- **Local-only untracked/unstaged files:** Web main checkout has `design/`, `elyx.json`, `src/app/favicon.ico.png`, `package-lock.json`; Android has `AGENTS.md`, `.githooks/`.

## Exact Next Step
1. **Phase 3 (Android — `rashmi-products-android`):** Build the thin Jetpack Compose single-feed Assistant screen calling `POST https://rashmi-products.vercel.app/api/assistant` with Bearer PIN + `client: "android"`, native Android `SpeechRecognizer` (`mr-IN`) mic button, interactive receipt/draft cards (`Undo`, `Move to Udhari/Cash`, `Save ₹X Cash/UPI`), and Room DB `SyncOperation[]` apply while keeping Cashbook/Udhari/Pre-Orders/Statements intact for offline fallback — then ship a signed APK via `./release-apk.sh`.
2. Port Direct-from-Pouch `By`, Delivery Person Settlement Model, `Customer gave (₹)` UI, and Simplified Pouch Handoff UI to Android in a clean follow-up.
3. Phase 2 backlog: Android 2-tap wholesale shop/expense shortcuts + widget, evening close-day reminder, and `README.md` cleanup.
