# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## This Session (11–12 Dec) — Android-only trust pass, no web changes
- All work landed in `rashmi-products-android` on `feature/permanent-record` (`v1.4`, `versionCode = 5`): swipe-to-delete removed from the ledger, delete confirms by party · amount · date, `Restore Sample` / `Clear All` moved out of the ledger menu, a `CLOSED DAY` seal on past days, and a `Saved on this phone` page footer with the save clock and cloud state.
- **Web is untouched:** `src/` did not move, so its gates were not re-run. Web stays at `4c42408`, deployed to `https://rashmi-products.vercel.app`, no known bugs.

## Done This Session (`feature/upi-as-action` → merged → **deployed**)
- **Online / UPI stopped being a nav tab and became a `mode`.** The 4th tab was almost only ever *written*, never read, and opened empty ~6 days in 7.
  - **Entry:** the `TopBar` `+ Online` chip (`Landmark`), the Cashbook `Online today` rail, or `Alt+2` — all through one `OnlineEntrySheet` that states the date it files to and lets you change it — plus an inline composer inside the register that writes straight to the selected day (no sheet). **No path can file into the future** (clamped at the write for cash, online, udhari orders, udhari payments and the register composer).
  - **Reading:** `Statements → Bank / Online` = scope-labelled month net + a **day strip** (every day with UPI activity, wrapping, selected chip filled `--primary`) above the real `LedgerWorkspace` with `fixedMode="upi"`, so edit / delete / day-scoped search / expense quick-picks / Udhari badges come from the same component as the Cashbook (income quick-picks are deliberately empty — walk-in GPay has no shop behind it).
  - **Paper:** a print-only `ONLINE / UPI REGISTER` appendix (date · party · note · signed amount + `In / Out / Net` subtotals) inside the statement subtree; suppressed under `Cash` scope.
- **Money guards:** advisory supplier-name hint on UPI expenses ≥ ₹2,000 (never blocks), pending-Udhari double-count banner that routes to the customer Khata, submit lock, hydration gate, and a sub-paisa guard at **every** input — a ₹0 row previously failed the server's batch and wedged the sync outbox permanently.
- **Nav & shortcuts:** 3 tabs (`Cashbook · Udhari · Statements`); `AppView` lost `"online"`; `OnlineMetricStrip` deleted; **`Alt+2` opens the entry sheet** (no longer switches views); the two `window "online"` DOM listeners are untouched.
- **Docs:** `PRODUCT.md`, `DESIGN.md`, `HANDOVER.md` rewritten — "Online / UPI in its own sidebar tab" and "`Alt+2` = Online view" are no longer true and no longer stated.

## Current State & Bugs
- **Live:** `main` at `4c42408`, deployed to `https://rashmi-products.vercel.app` and verified in production (3-tab nav, `+ Online` chip, `UPI` markers, real data syncing).
- **Gates:** `npx tsc --noEmit`, `npm run lint`, `npm run build` all pass clean.
- **No known bugs.** Council scores of record: 8.3 / 8.6 / 8.8 — shipped on a **zero-open-findings** gate, with remaining NIT/TASTE items triaged and rejected with reasons.
- **Watch out:** `.review-renders/` holds scratch review renders (gitignored). Never put UI mockups in `public/` — it is served statically with no middleware in front, so a mock there leaks real ledger figures.
- **Android divergence:** `rashmi-products-android` still exposes its own UPI tab and its own `Alt+2` semantics. Same `mode` data, different routes.

## Locked Decisions (Do Not Override in New Sessions)
- **Visual System (Web):** Zoho Books–inspired Light & Dark accounting ledger (slate-navy sidebar, cool canvas, Zoho Blue actions, semantic emerald/red/amber accents, persisted `"rashmi-theme"`, light-forced A4 print); Android stays on Warm Paper & Ink until ported.
- **Cashbook vs Online / UPI Split:** `Daily Cashbook` (`Alt+1`) tracks strictly physical Cash (`रोख जमा | रोख खर्च`); `Online / UPI` is a **`mode: "upi"` tag on each entry, not a sidebar tab** — entered via the chip / rail / `Alt+2` / register composer, read in `Monthly Statements → Bank / Online`. `Monthly Statements` (`Alt+4`) combines both with channel scope `All Business | Cash | Online / UPI`. **`Alt+2` opens the Online entry sheet.**
- **2-Place Cash System (No Daily Pouch):** Physical Cash Box (`Closing cash`) carries continuously; Rent (`भाडे`) and Labour (`मजुरी`) entered as month-end expenses; surplus moved via `Deposit to Bank / Safe` (`cashDeposited`).
- **Sync & Auth:** Row-level Supabase sync (`SUPABASE_SERVICE_ROLE_KEY` server-only) + Shared Business PIN (`APP_PIN` + `SESSION_SECRET`); repo git `user.email` must match `yash.sawant207@gmail.com` for Vercel builds. Never commit `.env`, secrets, `node_modules/`, `/data/ledger.json`, or `.review-renders/`.
- **Devices & Boundaries:** Web on iPhone/Mac; native Android for Mother; **no Android `NotificationListenerService` GPay scraping**; multi-branch `भिडे` dispatch matrix deferred to Phase 2.

## Exact Next Step
1. Use it for a real evening entry: add a UPI supplier payment with no party name, then fix or delete it from `Statements → Bank / Online`.
2. Print a month from `Statements → Statement` and check the A4 letterhead + `ONLINE / UPI REGISTER` appendix (suppressed under `Cash` scope; `Print`/`CSV` are hidden on `Bank / Online`, so use ⌘P there).
3. Port the 3-tab nav and Online entry action to the Android app (see PLAN.md).
