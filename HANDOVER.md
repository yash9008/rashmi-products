# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product, engineering & business state visible across sessions and weekly cross-project reviews.

## Done This Session (1–2 Jan) — Expense `For month` (`accrualMonth`), Separate Monthly Pouches & Nov Cleanup (`main`)
- **Cleaned Demo Data & Switched to Separate Monthly Pouches:** Soft-deleted all 6 November demo entries + 1 Nov reconciliation row in Supabase (`0` active Nov rows left); switched live `ledger_settings.cash_box_mode` to `'monthly-reset'` (so every 1st opens at `₹0` for a separate physical pouch) and cleared the stale combined `1 Jan` `actual_cash_count`. Locked Mother’s fixed monthly salary at `₹80,000/mo`.
- **Expense `For month` (`accrualMonth`) (`feature/expense-accrual-month` → `main`):** Added optional `accrualMonth?: string` (`YYYY-MM`) on expenses, applied live Supabase migration (`ledger_entries.accrual_month`), wired sync/outbox, added `earnedExpenses` & `earnedProfit` accrual math in `src/lib/accounting.ts`, and updated Mobile/Desktop/Online sheets + Statements (`324/324` tests).
- **Separate Monthly Pouches & Prior-Month Bag Hero Pill (`feature/prior-month-bag-pill` + `feature/monthly-reset-separate-pouches` → `main`):** Updated `computePriorMonthBagState()` in `src/lib/prior-month-bag.ts` and `CashMetricStrip.tsx` to support both `monthly-reset` and `continuous` modes — Big Hero shows pure current-month cash (`Jan Cash in Box: ₹5,429`) while the calm amber pill underneath shows `Dec pouch open: ₹1,87,040` + 1-tap `Settle 31 Dec →`, vanishing automatically once 31 Dec settles to `₹0` (`333/333` tests).

## Current State & Bugs
- **Live (`origin/main` → Vercel + Supabase):** Expense `For month` (`accrual_month`), Separate Monthly Pouches (`monthly-reset`) + Prior-Month Bag Hero Pill, Grouped `Credit given today` band, dynamic recurring Udhari quick-picks, Monthly-billing Udhari, 3-branch Yojak Bhide native `Add Income`, and 2-tier `Shop`/`Direct` product default rates are merged & pushed to `origin/main`.
- **Paused WIP branch:** `feature/material-ledger-cashbook` (`b3d8026`) holds Yash's earlier Material Ledger Cashbook exploration to resume later.
- **Local-only untracked files:** `design/`, `elyx.json`.

## Exact Next Step
1. **Android Parity (in active Android thread):** Port Expense `For month` (`accrual_month`) and the updated `monthly-reset` Prior-Month Bag Hero Pill to `rashmi-products-android` and ship signed APK.
2. **Business (Jan 2–5):** Log Yojak Bhide's `₹60,000` lump-sum Udhari order on `31 Dec`, pay Dec Rent & Labour, clear 31 Dec pouch to `₹0` (₹80k Mother's draw + Safe/Current Account), and open **Rashmi Products Current Account**.
3. **Jan 10–14:** Add quiet `Billed Xd ago` cue on `Regular` Udhari customer cards before the 15 Jan billing cycle.
