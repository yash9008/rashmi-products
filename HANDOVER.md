# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Current State
- **Stack:** Next.js 16 (App Router) + Tailwind CSS v4 + `@base-ui/react` shadcn/ui (`PRODUCT.md` / `DESIGN.md` defined; local `data/ledger.json` persistence active during initial trial).
- **Shipped & Verified:**
  - **Daily Cashbook (`जमा | नावे`):** Two-column split + table view, Cash/UPI split, Opening/Closing Cash carry-forward, and `ReconcileSheet`.
  - **Monthly & Custom Statements (`MonthlyStatementView`):** Monthly & custom date-range statements with day-by-day breakdown, party/expense totals, and WhatsApp/print handoff output.
  - **Products Catalog:** Seeded with `Puranpoli` (`2 pcs/pkt`), `Telpoli` (`2 pcs/pkt`), `Theple` (`2 pcs/pkt`), and `Ukdiche Modak` (`pc` only), plus custom products and automatic per-customer rate memory.
  - **Udhari (`उधारी`) Credit Ledger:** Quick `Cash | UPI | उधारी` entry in Daily Cashbook Income composer (non-cash, doesn't inflate Cash in Hand), `UdhariOrderSheet`, dedicated `Udhari (उधारी)` tab with Customer Khata accumulation, WhatsApp Bill generator (`Current Unpaid` vs `Full History`, Copy + `wa.me`), and atomic `Record Payment` (`Cash` or `UPI`) that auto-imports a `Udhari`-badged income entry into that day's Cashbook with synchronized edit/delete + Undo.
  - **Verification:** `npm run build` and `npm run lint` both pass with 0 errors and 0 warnings.

## Locked Decisions (Do Not Override in New Sessions)
- **Cloud Sync Architecture:** Migrate from single-JSON `data/ledger.json` to **Supabase (PostgreSQL)** with **5 row-level tables** (`ledger_entries`, `day_reconciliations`, `products`, `udhari_orders`, `udhari_payments`) + simple login/PIN, hosted on **Vercel** (free tier). Do **not** use full-JSON overwrite across multiple devices.
- **Device Strategy:** Son uses the **website** on iPhone & Mac (no iOS native app); Mother will get a **personal Android app** (home-screen widget + evening close-day reminder + 2-tap fixed buttons) synced to the same Supabase/API backend.
- **No Android NotificationListener:** Do **not** build GPay/UPI notification scraping (unreliable on Indian Android OEMs). Regular wholesale shops pay Cash; walk-in GPay income is entered manually at close-day or as simple entries.
- **Deferred to Phase 2:** Multi-branch recurring packet dispatch matrix (like Book 2's `भिडे` grid for `पु.पो.` / `ते.पो.`).

## Next Focus
- Migrate persistence from `data/ledger.json` to **Supabase (5 row-level tables) + simple auth/PIN** and deploy the Next.js app to **Vercel** so iPhone, Mac, and Android stay synced 24/7 without keeping the laptop online.
- Next after cloud sync: build the **personal Android app** (home-screen widget + persistent evening close-day reminder + 2-tap fixed buttons) pointing at the same Supabase/API backend.

## Wrap-Up Habit
- When wrapping up a work session (`"update"`), update `PRODUCT.md`, `DESIGN.md` (if changed), and `HANDOVER.md`, sync any `[Rashmi]` tasks/blocks in Open Sunsama when explicitly scheduling, and make a clean git commit when a milestone works.
