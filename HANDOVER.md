# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Done This Session (`feature/upi-as-action`, **not merged**)
- **Online / UPI stopped being a nav tab and became a `mode`.** The 4th tab was almost only ever *written*, never read, and opened empty ~6 days in 7. Now:
  - **Entry:** the `TopBar` `+ Online` chip (`Landmark`), the Cashbook `Online today` rail, or `Alt+2` — all through one `OnlineEntrySheet` that states the date it files to and lets you change it — plus an inline composer inside the register that writes straight to the selected day (no sheet). No path can file into the future.
  - **Reading:** `Statements → Bank / Online` = month net strip + a **day strip** (every day with UPI activity, wrapping, selected chip filled `--primary`) above the real `LedgerWorkspace` with `fixedMode="upi"`, so edit / delete / day-scoped search / expense quick-picks / Udhari badges come from the same component as the Cashbook (income quick-picks are deliberately empty — walk-in GPay has no shop behind it).
  - **Print:** a print-only `ONLINE / UPI REGISTER` appendix (date · party · note · signed amount + period net) sits inside the statement subtree, so paper handoff keeps row detail.
- **Nav is 3 tabs** (`Cashbook · Udhari · Statements`); `AppView` lost `"online"`; `OnlineMetricStrip` deleted.
- **Money guards added:** supplier-name hint on UPI expenses ≥ ₹2,000 (advisory, never blocks), pending-Udhari double-count banner in the sheet, submit lock, sub-₹0.01 rejection, hydration gate, and a fix so a UPI row can never be re-classified as cash from the register.
- **Docs:** `PRODUCT.md`, `DESIGN.md`, `HANDOVER.md` rewritten — "Online / UPI in its own sidebar tab" and "`Alt+2` = Online view" are no longer true and are no longer stated.

## Current State & Bugs
- **Where:** `feature/upi-as-action` branched from `main` (`19a00d3`). **Uncommitted, unmerged, not deployed.**
- **Gates:** `npx tsc --noEmit`, `npm run lint`, `npm run build` all pass clean.
- **Known open:** none blocking. Untriaged polish from the last review round lives in the session log.
- **Watch out:** `.review-renders/` holds scratch review renders (gitignored). Do not move UI mockups into `public/` — it is served statically with no middleware in front, so a mock there leaks real ledger figures.
- **Android (`/Users/yashsawant/Documents/Projects/rashmi-products-android`):** untouched; still shows its own UPI tab. The two clients now differ on navigation until it is ported.

## Locked Decisions (Do Not Override in New Sessions)
- **Visual System (Web):** Zoho Books–inspired Light & Dark accounting ledger (slate-navy sidebar, cool canvas, Zoho Blue actions, semantic emerald/red/amber accounting accents, persisted `"rashmi-theme"`, light-forced A4 print); Android stays on Warm Paper & Ink until ported.
- **Cashbook vs Online / UPI Split:** `Daily Cashbook` (`Alt+1`) tracks strictly physical Cash (`रोख जमा | रोख खर्च`); `Online / UPI` is a **`mode: "upi"` tag on each entry, not a sidebar tab** — entered via the `TopBar` chip / Cashbook rail / `Alt+2`, read in `Monthly Statements → Bank / Online` (day strip + `fixedMode="upi"` `LedgerWorkspace`). `Monthly Statements` (`Alt+4`) combines both with channel scope. **`Alt+2` opens the Online entry sheet** (it no longer switches views).
- **2-Place Cash System (No Daily Pouch):** Physical Cash Box (`Closing cash`) carries continuously; Rent (`भाडे`) and Labour (`मजुरी`) entered as month-end expenses; surplus moved via `Deposit to Bank / Safe` (`cashDeposited`).
- **Sync & Auth:** Row-level Supabase sync (`SUPABASE_SERVICE_ROLE_KEY` server-only) + Shared Business PIN (`APP_PIN` + `SESSION_SECRET`); repo git `user.email` must match `yash.sawant207@gmail.com` for Vercel builds. Never commit `.env`, secrets, `node_modules/`, `/data/ledger.json`, or `.review-renders/`.
- **Devices & Boundaries:** Web on iPhone/Mac; native Android for Mother; **no Android `NotificationListenerService` GPay scraping**; multi-branch `भिडे` dispatch matrix deferred to Phase 2.

## Exact Next Step
1. Review `feature/upi-as-action` live (`npm run dev`) — open/close the sheet from all four entry points, add a UPI expense with no supplier name, then edit and delete it from `Statements → Bank / Online`.
2. Print from the **Statement** sub-tab and check the A4 letterhead + `ONLINE / UPI REGISTER` appendix (on the Statement tab the appendix is suppressed under `Cash` scope, since it would reconcile to nothing there; on `Bank / Online` the scope is forced to `All` and the appendix always prints). `Print`/`CSV` are hidden on `Bank / Online`; use ⌘P from that tab if you want paper.
3. On approval: commit, merge to `main`, push, and re-check `https://rashmi-products.vercel.app` on Mac + iPhone.
4. Optionally port the new nav and Online entry action to the Android app.
