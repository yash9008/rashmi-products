# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product, engineering & business state visible across sessions and weekly cross-project reviews.

## Done This Session (1 Jan) — Cashbook Grouped Credit Band & Dynamic Udhari Quick-Picks (`main`)
- **Saved WIP branch:** Committed in-progress Material Ledger tweaks on `feature/material-ledger-cashbook` (`b3d8026`) before branching `feature/udhari-cashbook-polish` off `main`.
- **Grouped `Credit given today` Band (`feature/udhari-cashbook-polish` → `main`):**
  - Added `groupDayUdhariOrders` & `formatCompactOrderItemLabel` in `src/lib/udhari.ts`: collapses same-day Udhari orders into 1 calm row per shop (monogram, combined items without `(20 pcs)` noise, total ₹), expanding into canonical branch sub-cards (`Maruti Mandir`, `Gokhale Naka`, `Congress Bhavan`, + `General`) for any multi-branch shop or individual order lines for single-location shops, with delete tucked inside and a single `Open Khata →` link.
- **Dynamic Recurring Udhari Quick-Picks (`Add Income`, Mobile & Desktop):**
  - Added `getRecurringUdhariQuickPicks` in `src/lib/udhari.ts` and replaced the hardcoded `"Yojak Bhide"` chip in `MobileCashbookEntrySheet.tsx` and `LedgerWorkspace.tsx` so up to 5 recurring Udhari customers appear automatically (deduplicated against Cash chips) and auto-switch `Add Income` to `Udhari` mode + `Shop` channel + saved rates/branches on tap.
- **Verification:** `npm test` (`320/320`, +3 adversarial tests), `npx tsc --noEmit`, `npm run lint`, and `npm run build` all green.

## Current State & Bugs
- **Live (`origin/main` → Vercel):** Grouped `Credit given today` band, dynamic recurring Udhari quick-picks, Monthly-billing Udhari, 3-branch Yojak Bhide native `Add Income`, and 2-tier `Shop`/`Direct` product default rates are merged & pushed to `origin/main`.
- **Paused WIP branch:** `feature/material-ledger-cashbook` (`b3d8026`) holds Yash's earlier Material Ledger Cashbook exploration to resume later.
- **Local-only untracked files:** `design/`, `elyx.json`.

## Exact Next Step
1. **Business (Fri, Jan 2):** 15-min local CA check (GST / Section 44AD for ~₹52L/yr turnover) + apply for mainstream **Rashmi Products Current Account** (with free Udyam Registration), then re-link GPay Business QR.
2. **Android Parity:** Port Monthly-billing Udhari, 3-branch Yojak Bhide native `Add Income`, 2-tier default rates, and Udhari Day Grouping to `rashmi-products-android`.
3. **Web (Optional before Jan Wk 1 Labour/Rent logging):** Add optional `accrual_month` (*"For month"*) on expenses, or resume `feature/material-ledger-cashbook`.
