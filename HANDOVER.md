# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product, engineering & business state visible across sessions and weekly cross-project reviews.

## Done This Session (1–2 Jan) — Expense `For month` (`accrualMonth`) & Prior-Month Bag Hero Pill (`main`)
- **Resolved Jan 1 Pouch Carry-Forward & Monthly Sweep Plan:** Cleared the manual `₹10,000` Jan 1 override so the intact Dec 31 pouch (`₹1,87,040`) carries cleanly; locked Mother’s fixed monthly salary at `₹80,000/mo` and the monthly settlement workflow (clear prior month to `₹0` via Rent/Labour + `Deposit →` on month-end so each new month’s cash stays pure).
- **Expense `For month` (`accrualMonth`) (`feature/expense-accrual-month` → `main`):** Added optional `accrualMonth?: string` (`YYYY-MM`) on expenses, applied live Supabase migration (`ledger_entries.accrual_month`), wired sync/outbox, added `earnedExpenses` & `earnedProfit` accrual math in `src/lib/accounting.ts`, and updated Mobile/Desktop/Online sheets + Statements (`324/324` tests).
- **Prior-Month Bag Hero Pill (`feature/prior-month-bag-pill` → `main`):** Added `computePriorMonthBagState()` in `src/lib/prior-month-bag.ts` and a read-only amber pill (`Dec bag open: ₹X · Jan pure cash: +₹Y` + 1-tap `Settle 31 Dec →`) inside `CashMetricStrip.tsx` (mobile + desktop) that automatically vanishes once the prior month closes to `₹0`. Zero schema/sync/accounting changes (`330/330` tests, +6 unit tests).

## Current State & Bugs
- **Live (`origin/main` → Vercel + Supabase):** Expense `For month` (`accrual_month`), Prior-Month Bag Hero Pill, Grouped `Credit given today` band, dynamic recurring Udhari quick-picks, Monthly-billing Udhari, 3-branch Yojak Bhide native `Add Income`, and 2-tier `Shop`/`Direct` product default rates are merged & pushed to `origin/main`.
- **Paused WIP branch:** `feature/material-ledger-cashbook` (`b3d8026`) holds Yash's earlier Material Ledger Cashbook exploration to resume later.
- **Local-only untracked files:** `design/`, `elyx.json`.

## Exact Next Step
1. **Android Parity (in active Android thread):** Port both Expense `For month` (`accrual_month`) and the Prior-Month Bag Hero Pill to `rashmi-products-android` and ship signed APK.
2. **Business (Jan 2–5):** Log Yojak Bhide's `₹60,000` lump-sum Udhari order on `31 Dec`, pay Dec Rent & Labour, sweep Dec pouch to `₹0` (₹80k Mother's draw + Safe/Current Account), and open **Rashmi Products Current Account**.
3. **Jan 10–14:** Add quiet `Billed Xd ago` cue on `Regular` Udhari customer cards before the 15 Jan billing cycle.
