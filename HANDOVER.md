# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product, engineering & business state visible across sessions and weekly cross-project reviews.

## Done This Session (2 Jan) — Udhari Month Cohorts, Cashbook Month Cues & Full Statements CA Alignment (`main`)
- **Udhari Month-Cohort Redesign (`feature/udhari-month-cohorts` → `main`):** Single-row scrollable **Month Cohort pill bar** (`All Unpaid` | `● Dec 2026 · ₹X` | `Jan 2027 · ₹Y`), 2-tab **`Pending | Cleared`** toggle (cross-tab search), per-customer month chips, FIFO-guarded **`Clear {Month}` / `Full`** quick-fills, Net-Udhari roll-forward (`Opening Net + Billed − Recd = Closing Net` + `Advances held`), closed-month live **`{Month} still unpaid today`** deep-link card, and honest **Received Profit** + **Profit Bridge** cues.
- **Cashbook Udhari Month Cues & Statements CA Alignment (`feature/cashbook-udhari-month-cue` → `main`):** Replaced `"Udhari payment"` on Cashbook rows & `DayAuditSheet` with live 2-pass FIFO month cues (`For Dec Udhari` / `For Dec, Jan & Feb Udhari` / `For Dec · ₹X advance`); defaulted Statements **`Sales by Party`** (`Sales | Received` toggle + `For Dec Udhari` / `incl. ₹X` badges) and **`Expenses by Category`** (`This Month | Paid Here` toggle + `Paid in Jan` badges) to earned/accrual basis matching `Total Sales` & `Expenses`; aligned **Cumulative Earned Profit** chart endpoint with `For month` accrual, fixed **Change via GPay** footing in Business Mix UPI & Daily Statement Cash/UPI, added `For Dec` expense pills in `DayAuditSheet`, removed double signs on MoM badges, and fixed cross-month Udhari collection wording (`352/352` tests, `0` blockers across Mobile Light/Dark, Desktop Dark & A4 Print).

## Current State & Bugs
- **Live (`origin/main` → Vercel + Supabase):** Udhari Month Cohorts, Cashbook Udhari Month Cues, Full Statements CA Alignment, Expense `For month` (`accrual_month`), Separate Monthly Pouches (`monthly-reset`) + Prior-Month Bag Hero Pill, Grouped `Credit given today` band, dynamic recurring Udhari quick-picks, Monthly-billing Udhari, 3-branch Yojak Bhide native `Add Income`, and 2-tier `Shop`/`Direct` product default rates are merged & pushed to `origin/main`.
- **Paused WIP branch:** `feature/material-ledger-cashbook` (`b3d8026`) holds Yash's earlier Material Ledger Cashbook exploration to resume later.
- **Local-only untracked files:** `design/`, `elyx.json`.

## Exact Next Step
1. **Android Parity (active Android thread):** Port Udhari Month Cohorts, Cashbook Udhari Month Cues, and Full Statements CA Alignment to `rashmi-products-android` and ship signed APK.
2. **Business (Jan 2–5):** Log Yojak Bhide's `₹60,000` lump-sum Udhari order on `31 Dec`, pay Dec Rent & Labour (`For Dec`), clear 31 Dec pouch to `₹0` (₹80k Mother's draw + Safe/Current Account), and open **Rashmi Products Current Account**.
3. **Jan 10–14:** Add quiet `Billed Xd ago` cue on `Regular` Udhari customer cards before the 15 Jan billing cycle.
