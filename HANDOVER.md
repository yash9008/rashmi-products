# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Done This Session (13 Dec) — Earned Profit live on Vercel + Statements Visual Revamp planned
- **Shipped & verified live (web):** **Earned Profit (incl. Udhari)** (`c228c82`) + **Udhari Product Actions & Khata redesign** (`a0df32e`) pushed to `origin/main` (`46f10dc` → `691e39c`) and verified live on Vercel against real December data (Net Profit ₹30,323 + Udhari billed ₹49,770 − ₹0 collected = Earned Profit ₹80,093).
- **Project rule added (`AGENTS.md`):** Saying `"merge"` now authorizes both merging into `main` **and** pushing `main` to `origin` so the live Vercel site updates immediately.
- **Planned (not started):** **Statements Visual Revamp** (`feature/statements-visual-revamp`) — modularizing `MonthlyStatementView.tsx` into `src/components/statements/*` with promoted Earned vs Cash Profit KPIs, a visual Income/Expense Source & Profit Bridge card, a 3-mode SVG Cashflow/Cumulative Profit chart, visual Cash Box Waterfall + Channel Mix donut + Udhari Collection bar, and dual-tone Party/Category bars.
- **Gates verified on `main`:** `tsc --noEmit`, `npm run lint`, `9/9` `test:accounting`, `12/12` `test:udhari`, `npm run build` all green.

## Current State & Bugs
- **Live:** `https://rashmi-products.vercel.app` is live on `origin/main` (`691e39c`) with Udhari product actions + Earned Profit.
- **UX gap (motivates next milestone):** On live Statements, Earned Profit is easy to miss as a small 3rd subline under Net Profit, and the 3 income sources (Cash, UPI, Udhari billed) vs 2 expense sources (Cash, UPI) are spread across separate cards.
- **Unverified / pending:** Android `feature/permanent-record` still unpushed (APK built, `main` still pre-v1.4); live web↔Supabase↔Android sync round-trip for payment-moving renames statically audited only; Android Khata still pre-redesign and has no Earned Profit yet.
- **Watch out:** visual-test automation must block `/api/sync/push` (prior designer screenshot run created a real test payment).
- **Locked (unchanged):** Zoho web visual system/tokens (`DESIGN.md`); Online/UPI is a `mode`, not a tab; continuous cash box; Supabase row sync + shared PIN; no Android notification scraping; Net Profit remains cash-basis everywhere outside the accrual line.

## Exact Next Step
1. Get user go-ahead (or tweaks) on the **Statements Visual Revamp** plan, then branch `feature/statements-visual-revamp` from `main` and implement the modularized visual upgrade (zero accounting/schema changes; preserve `Bank / Online` register, CSV, and A4 Print).
2. Install Android APK (`feature/permanent-record`) on Mother's phone; decide on merging Android `feature/permanent-record` → `main` and porting Khata redesign + Earned Profit to Android.
