# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Done This Session (1 Jan) — Monthly Udhari, 3-Branch Yojak Bhide & 2-Tier Default Rates (`main`)
- **Live Data Cleanup (Supabase):** Soft-deleted stray `REGISTER TEST` (`₹111` UPI expense on `2026-12-01`, `entry-1796900213622-2sd96`) so December's audit is clean across all synced devices.
- **Monthly-Billing Udhari + 3-Branch Yojak Bhide (`feature/monthly-udhari-and-tier-rates` → `main`):**
  - Added backward-compatible `udhariBillingCycles` (`regular | monthly`) synced via `ledger_settings.udhari_billing_cycles` (with whole-map LWW outbox coalescing and `hasBillingCycles` row mapping so `Monthly → Regular` clears cleanly without resurrecting).
  - Added **Month-scoped Marathi WhatsApp Bill** (`scope: "month"` + month dropdown, default for `Monthly` accounts) strictly isolated from next-month orders/balance, with branch tags and `शाखानिहाय:` per-branch subtotals (`Maruti Mandir`, `Gokhale Naka`, `Congress Bhavan`) stored in existing `order.note`.
  - Added **collapsible month grouping** in `UdhariView` (current/unpaid months open, older paid months collapsed) and pinned Quick Monthly Dispatch chips.
  - Added **native `Cash | UPI | Udhari` mode inside `Add Income`** ([MobileCashbookEntrySheet.tsx](src/components/MobileCashbookEntrySheet.tsx), [LedgerWorkspace.tsx](src/components/LedgerWorkspace.tsx), [BranchPills.tsx](src/components/BranchPills.tsx)): tapping **`Yojak Bhide`** stays in `Add Income`, auto-selects `Udhari` + `Shop`, shows the 3 branch pills with green `✓ ₹X` logged-today badges, branch-aware `Repeat last`, and **`Save & next` / `Save to Udhari`** (writes strictly to `udhari_orders`, never Cash Box).
- **2-Tier Default Product Rates (`Shop` vs `Direct`):**
  - Added optional `directPacketRate` / `directPieceRate` / `directKgRate` on `products` (`products.direct_*_rate` columns), editable side-by-side with `Shop` defaults in [ShopRatesSheet.tsx](src/components/ShopRatesSheet.tsx).
  - Updated [party-rates.ts](src/lib/party-rates.ts) precedence: saved VIP `partyRates` always wins → `Counter` Direct uses `direct*Rate` over stale history → party history → tier default (`direct*Rate ?? default*Rate` for Direct; `default*Rate` for Shop).
- **Verification & Supabase Migration:** `npm test` (`317/317`), `npx tsc --noEmit`, `npm run lint`, `npm run build` all green; additive `supabase/monthly-udhari-and-tier-rates-migration.sql` applied and verified live in Supabase; merged and pushed to `origin/main`.

## Current State & Bugs
- **Live (`main` pushed to `origin/main` → Vercel auto-deploy):** Monthly-billing Udhari, native `Add Income` Udhari mode + 3-branch Yojak Bhide `Save & next`, and 2-tier `Shop`/`Direct` product default rates are live.
- **Local-only untracked/unstaged files:** `design/`, `elyx.json`, `src/app/favicon.ico.png`, `package-lock.json`.

## Exact Next Step
1. Port today's fixes & add-ons (Monthly-billing Udhari, 3-branch Yojak Bhide native `Add Income` flow, 2-tier `Shop`/`Direct` default rates, and Udhari Day Grouping) to the Android app (`rashmi-products-android`) in the new Android thread.
2. Optionally add **Item #2** (optional `accrual_month` / *"For month"* on Rent & Labour expenses) before Jan Week 1 payment logging.
