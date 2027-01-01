# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product, engineering & business state visible across sessions and weekly cross-project reviews.

## Done This Session (1 Jan) — Expense `For month` (`accrualMonth`) & Continuous Pouch Carry-Forward (`main`)
- **Resolved Jan 1 Pouch Carry-Forward:** Cleared the manual `₹10,000` Jan 1 override so the intact Dec 31 pouch (`₹1,87,040`) carries continuously into Jan 1 (`₹1,92,469` closing).
- **Expense `For month` (`accrualMonth`) (`feature/expense-accrual-month` → `main`):**
  - Added optional `accrualMonth?: string` (`YYYY-MM`) on expenses with `normalizeAccrualMonth()` sanitization (strips income, invalid, and same-month values), additive Supabase migration (`supabase/expense-accrual-month-migration.sql` → `ledger_entries.accrual_month`), and backward-compatible sync/outbox round-trip.
  - Updated `src/lib/accounting.ts`: Cash Box & Cash Bridge stay strictly on physical payment dates; Monthly Statements compute `earnedExpenses` & `earnedProfit` by including cross-month expenses assigned to `yearMonth` and excluding in-month expenses assigned elsewhere (zero double-counting).
  - Updated UI across `MobileCashbookEntrySheet.tsx` (`This month` / `Last month` card + helper), `LedgerWorkspace.tsx` (desktop/mobile composer, edit, and `For <Month> P&L` row badges), `OnlineEntrySheet.tsx`, and Statements (`StatementKpiStrip.tsx`, `ProfitBridgeCard.tsx`, CSV export).
- **Verification:** `npm test` (`324/324`, +4 adversarial accrual & sync tests), `npx tsc --noEmit`, `npm run lint`, and `npm run build` all green; Neon Judge audit passed with no blockers.

## Current State & Bugs
- **Live (`origin/main` → Vercel + Supabase):** Expense `For month` (`accrual_month`), Grouped `Credit given today` band, dynamic recurring Udhari quick-picks, Monthly-billing Udhari, 3-branch Yojak Bhide native `Add Income`, and 2-tier `Shop`/`Direct` product default rates are merged & pushed to `origin/main`.
- **Paused WIP branch:** `feature/material-ledger-cashbook` (`b3d8026`) holds Yash's earlier Material Ledger Cashbook exploration to resume later.
- **Local-only untracked files:** `design/`, `elyx.json`.

## Exact Next Step
1. **Android Parity (launched in new thread):** Port Expense `For month` (`accrual_month`) — plus any remaining Jan 1 parity items (Monthly-billing Udhari, 3-branch Yojak Bhide native `Add Income`, 2-tier default rates, Udhari Day Grouping) — to `rashmi-products-android` and ship signed APK.
2. **Business (Fri, Jan 2):** 15-min local CA check (GST / Section 44AD) + apply for mainstream **Rashmi Products Current Account** (with free Udyam Registration), then re-link GPay Business QR.
3. **Jan 10–14:** Add quiet `Billed Xd ago` cue on `Regular` Udhari customer cards before the 15 Jan billing cycle.
