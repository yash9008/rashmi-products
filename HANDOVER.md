# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Done This Session (13 Dec) — Udhari product actions + Khata redesign, merged locally
- **Feature (web + Android):** per-order **Edit** (product/qty/rate/amount/date/note/customer) and per-product **Pay ₹X** with custom partials in the Udhari tab. Allocation is **oldest-first FIFO**, derived on read (`paidToward`/`remaining` in `src/lib/udhari.ts` + `UdhariEngine.kt`) — **no schema/sync-format change**, old clients unaffected. Amount floor: an edit can't shrink an order below money already allocated to it (enforced in sheet *and* handler/ViewModel against live state). Customer renames are payment-safe: no payments → move order; payments + sole order → order **and** payments move (linked Cashbook entries untouched, abort if an entry is missing — never fabricated); payments + other orders → refused with reason.
- **Web redesign (locked Zoho system):** Billed·Paid·Left triad replaces running-balance column; `Pay ₹X` action (wordmark "Paid" = settled status only); settled rows numeric ₹0 + Paid pill; header CTA demotes to outline at ≤ ₹0 due; mobile/tablet customer **chip rail** with scroll-aware edge fade; breakpoints table ≥1024 / master-detail ≥1280; payment-form grid deferred to `lg:` (Neon UI-audit blocker: Date/Note clipped at 640–920px).
- **Reviews:** Neon judge (Google-antigravity route) rounds 1–2 — 2 money blockers found, fixed, confirmed closed; Neon UI audit — 1 tablet-clipping blocker found, fixed; independent visual QA ×2 (ship-with-fixes → no blockers/majors). Gates: web tsc/lint/build + 12/12 tests (`npm run test:udhari`, new `tsx` devDep); Android 46/46 unit tests + assemble/lint.
- **Merged:** web `feature/udhari-product-actions` → `main` (`a0df32e`, **local only, not pushed**). Android same feature merged into `feature/permanent-record` (still unmerged vs Android `main` at `b0a5179` — merging there would also ship the v1.4 trust pass; user's call).

## Current State & Bugs
- **Live:** prod still `4c42408` on Vercel (main ahead locally, unpushed). Dev server may be running on `:3000` from this tree.
- **Watch out:** visual-test automation must block `/api/sync/push` — one designer screenshot round created a real ₹2,000 test payment (deleted via app flow, ledger diff-verified identical); later rounds ran write-blocked, 0 changes.
- **Unverified:** live web↔Supabase↔Android sync round-trip for payment-moving renames (statically audited only); Android tab still uses the pre-redesign layout (redesign was web-only).
- **Locked (unchanged):** Zoho web visual system + tokens; Online/UPI is a `mode`, not a tab (`Alt+2` opens entry sheet); continuous cash box; Supabase row sync + shared PIN; no Android notification scraping.

## Exact Next Step
1. User device checks: (a) Pay the newer product → settled money lands on the older one (oldest-first); (b) shrink a part-paid order below paid amount → refused; (c) rename rules above; (d) phone-width rail + payment form at tablet width.
2. On confirmation: push web `main` (Vercel deploy) and build/install Android APK from `feature/permanent-record`.
3. Decide: merge Android `feature/permanent-record` (v1.4 + this feature) into Android `main`, and port the Khata redesign to Android.
