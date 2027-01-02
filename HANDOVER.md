# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product, engineering & business state visible across sessions and weekly cross-project reviews.

## Done This Session (2 Jan) — Udhari Month Cohorts & Statements Receivables Roll-Forward (`main`)
- **Udhari Month-Cohort Redesign (`feature/udhari-month-cohorts` → `main`):** Replaced lifetime Billed/Collected vanity cards/ticker stats with a single-row scrollable **Month Cohort pill bar** (`All Unpaid` | `● Dec 2026 · ₹X` | `Jan 2027 · ₹Y`, auto-hiding cleared past months unless deep-linked) derived from the existing FIFO/order-linked allocation (`computeUdhariMonthCohorts` in `src/lib/udhari.ts`, exact `Billed − Cleared = Unpaid`). Dropped the redundant `All` tab to keep **`Pending | Cleared`** (cross-tab search preserved), added per-customer month chips on cards & detail headers, and added a FIFO-guarded **`Clear {Month}` / `Full`** quick-fill strip in the Record Payment bar (`343/343` tests).
- **Statements Receivables Roll-Forward & Subsequent Realization:** Added Net-Udhari roll-forward math (`Opening Net + Billed − Recd = Closing Net` + conditional `Advances held` bridge), old-vs-new aging strip, closed-month live **`{Month} still unpaid today`** card that deep-links directly into `Udhari → {Month}`, and honest **Received Profit** + **Profit Bridge** gap cues splitting linked Udhari collections and `For month` expense timing. Verified across Mobile Dark/Light, Desktop Dark, and A4 Print (`0` blockers).
- **Earlier (1–2 Jan, already on `main`):** Expense `For month` (`accrual_month`), Separate Monthly Pouches (`monthly-reset`) + Prior-Month Bag Hero Pill, and Nov demo cleanup.

## Current State & Bugs
- **Live (`origin/main` → Vercel + Supabase):** Udhari Month Cohorts & Statements Receivables Roll-Forward, Expense `For month` (`accrual_month`), Separate Monthly Pouches (`monthly-reset`) + Prior-Month Bag Hero Pill, Grouped `Credit given today` band, dynamic recurring Udhari quick-picks, Monthly-billing Udhari, 3-branch Yojak Bhide native `Add Income`, and 2-tier `Shop`/`Direct` product default rates are merged & pushed to `origin/main`.
- **Paused WIP branch:** `feature/material-ledger-cashbook` (`b3d8026`) holds Yash's earlier Material Ledger Cashbook exploration to resume later.
- **Local-only untracked files:** `design/`, `elyx.json`.

## Exact Next Step
1. **Android Parity (in active Android thread):** Port Expense `For month` (`accrual_month`), updated `monthly-reset` Prior-Month Bag Hero Pill, and (optionally) Udhari Month Cohorts to `rashmi-products-android` and ship signed APK.
2. **Business (Jan 2–5):** Log Yojak Bhide's `₹60,000` lump-sum Udhari order on `31 Dec`, pay Dec Rent & Labour, clear 31 Dec pouch to `₹0` (₹80k Mother's draw + Safe/Current Account), and open **Rashmi Products Current Account**.
3. **Jan 10–14:** Add quiet `Billed Xd ago` cue on `Regular` Udhari customer cards before the 15 Jan billing cycle.
