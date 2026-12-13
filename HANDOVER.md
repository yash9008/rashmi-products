# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Done This Session (13 Dec) — Udhari product actions + Khata redesign, merged to main (local)
- **Feature (web + Android):** per-order **Edit** (product/qty/rate/amount/date/note/customer) and per-product **Pay ₹X** with custom partials in the Udhari tab. Allocation is **oldest-first FIFO**, derived on read (`paidToward`/`remaining` in `src/lib/udhari.ts` + `UdhariEngine.kt`) — **no schema/sync-format change**. Amount floor enforced in sheet *and* handler/ViewModel vs live allocation. Customer renames are payment-safe: move order only (no payments) / move order+payments (sole order; abort if a linked Cashbook entry is missing — never fabricated) / refuse (payments + other orders).
- **Web redesign (locked Zoho system):** Billed·Paid·Left triad, `Pay ₹X` action (Paid = status only), settled ₹0 + Paid pill, CTA demotes at ≤ ₹0 due, mobile customer chip rail (scroll-aware edge fade), table ≥1024 / master-detail ≥1280, payment grid deferred to `lg:`.
- **Reviews:** Neon judge via Google-antigravity delegate (`antigravity`/`gemini-4-neon`, Medium — see global AGENTS.md Judge row; never the opencode catalog) rounds 1–2: 2 money blockers found→fixed→confirmed closed. Neon UI audit: 1 tablet-clipping blocker fixed. Independent visual QA ×2 → no blockers/majors. Gates: web tsc/lint/build + 12/12 `test:udhari`; Android 46/46 + assemble/lint.
- **Merged:** web `feature/udhari-product-actions` → `main` (`a0df32e` + docs `d9816b3`), **local only**. Android same feature merged into `feature/permanent-record` (`a85f962` → chore `7cac1cc`); Android `main` still `b0a5179` (pre-v1.4) — merging there is a separate user decision. Root-level installable APK + `./make-apk.sh` added in Android repo (binary gitignored).

## Current State & Bugs
- **Live:** prod still `4c42408` on Vercel; local `main` ahead of origin by 4, **not pushed**. Android branch also unpushed.
- **Watch out:** visual-test automation must block `/api/sync/push` — one designer screenshot round created a real ₹2,000 test payment (deleted via app flow, ledger diff-verified identical); later rounds write-blocked, 0 changes.
- **Unverified:** live web↔Supabase↔Android sync round-trip for payment-moving renames (statically audited only); Android Khata still pre-redesign layout (parity redesign web-only so far).
- **Locked (unchanged):** Zoho web visual system/tokens; Online/UPI is a `mode`, not a tab (`Alt+2` opens entry sheet); continuous cash box; Supabase row sync + shared PIN; no Android notification scraping.

## Exact Next Step
1. User device checks: oldest-first Pay landing, shrink-below-paid refusal, rename rules (sole-order carries payments; multi-order refused), tablet payment form + phone rail.
2. On confirmation: **push web `main`** (Vercel deploy); install Android APK (repo-root `RashmiProducts-v1.4-debug.apk`, refresh via `./make-apk.sh`) on Mother's phone.
3. Decide: merge Android `feature/permanent-record` → Android `main`; port Khata redesign to Android.
