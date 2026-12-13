# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Done This Session (13 Dec) — Earned Profit (incl. Udhari), merged to main + pushed (live on Vercel deploy)
- **Feature (web):** Monthly Statements gains an accrual-basis **Earned Profit (incl. Udhari)** line beside cash-basis Net Profit (`feature/earned-profit-statements` `bbdedb1` → merge `c228c82` on `main`; pushed to `origin/main` (`46f10dc`) on user confirmation — Vercel deploys from `main`). Formula: `netProfit − linkedUdhariCollectedThisMonth + udhariBilledThisMonth`, derived on read in `src/lib/accounting.ts` — **no schema/sync change**, `netProfit` untouched. Linked total is walked from in-range ledger entries (not payment dates), so orphan payments and cross-period payment/entry links can't phantom-subtract; the exposed `linkedUdhariCollectedThisMonth` drives the Net-card bridge microcopy, visibility gates, and CSV (with `Earned profit margin %` after cash `Profit margin %`). Shown only in All Business scope when the period has billed or linked-collected Udhari; prints with the statement; MoM earned deltas included (`prevEarnedNet`/`earnedDelta*`).
- **Reviews:** Neon judge via Google-antigravity delegate (`antigravity`/`gemini-4-neon`, Medium) rounds 1–2: 1 display-arithmetic blocker (payments-based vs entry-walked collected) found→fixed→confirmed closed. 1 NIT rejected (MoM gating on prev `activeDaysCount` — matches existing cash-MoM behaviour). Gates on `main` after merge: tsc/lint/build + 9/9 `test:accounting` (new: cross-month no-double-count, same-month partial, advance-first, orphan, paise, no-Udhari collapse, custom range, cross-period link E8, earned MoM E9) + 12/12 `test:udhari`.
- **Docs:** `PLAN.md` milestone checked; `PRODUCT.md` Monthly Statements bullet updated (business presentation decision). `DESIGN.md`/`AGENTS.md` unchanged (no new tokens/layout system).

## Current State & Bugs
- **Live:** `main` pushed to origin (`46f10dc`) — Vercel prod deploying Udhari product actions + Earned Profit (was `4c42408`). Project rule added: "merge" = merge + push to origin so the live site reflects it. Android `feature/permanent-record` still unpushed, its `main` still pre-v1.4.
- **Unverified:** the new Earned Profit line has **not** been eyeballed in a browser with real data (tests + code review only) — check the Net card bridge in Statements. Live web↔Supabase↔Android sync round-trip for payment-moving renames still statically audited only. Android Khata still pre-redesign; Android has no Earned Profit (web-only feature for now).
- **Watch out:** visual-test automation must block `/api/sync/push` (see prior handover incident: a designer screenshot round created a real ₹2,000 test payment).
- **Locked (unchanged):** Zoho web visual system/tokens; Online/UPI is a `mode`, not a tab; continuous cash box; Supabase row sync + shared PIN; no Android notification scraping; Net Profit remains the cash-basis headline everywhere else (picker, Cashbook).

## Exact Next Step
1. User checks on Statements: (a) ₹1,000 Udhari billed in Dec, unpaid → Dec Net excludes it, Earned includes it; (b) paid in Jan → Jan Earned does not jump, Net/cash does; (c) advance paid with no order → excluded from Earned until billed.
2. Confirm Vercel deploy finished, then re-check the Earned Profit line on the live site; install Android APK (`feature/permanent-record`) on Mother's phone.
3. Decide: merge Android `feature/permanent-record` → Android `main`; port Khata redesign + Earned Profit to Android.
