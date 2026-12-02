# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Current State
- **Stack:** Next.js 16 (App Router) + Tailwind CSS v4 + `@base-ui/react` shadcn/ui (`PRODUCT.md` / `DESIGN.md` defined; local `data/ledger.json` persistence active during initial trial).
- **Shipped & Verified:**
  - **Warm Paper & Ink Redesign (English-primary):** Replaced the purple Stripe look with `#F7F6F2` warm paper canvas, `#F1EFE9` sidebar, `#FFFFFF` ledger cards, `#1C1B18` charcoal primary actions, `#116B48` income, `#B45309` Udhari amber, `#BE3455` shortfall/destructive, suppressed browser number spinners, and removed duplicate controls/caption clutter.
  - **Daily Cashbook (`जमा | नावे`):** Two-column Split + Table view with top-of-column quick-add composers (`Cash | UPI` + `+ Udhari` drawer trigger), flush-right tabular amounts, Cash/UPI split, continuous Opening/Closing Cash carry-forward, and `ReconcileSheet`.
  - **Udhari Credit Ledger (`Udhari` tab + `UdhariOrderSheet`):** Shared `460px` slide-over `UdhariOrderSheet` drawer (English-primary 2-column product tiles with remembered rates, unit switch, `Qty × Rate = Total`, `Save & Add Another`), single centered empty state, 2-pane Customer Khata, single `WhatsApp Bill` popover (`Current Unpaid` vs `Full History`, Copy + `wa.me`), and atomic `Record Payment` synced with Cashbook + Undo.
  - **Monthly Statements (`Statements` tab, `MonthlyStatementView`):** Replaced `Trip Summary`. Calendar-month statements (`YYYY-MM`) with `< Month >` stepper, Period Picker popover (recorded months + Custom Date Range), P&L Executive Summary with safe MoM comparisons, Cash Reconciliation Bridge, Monthly Udhari summary, calm Daily Cashflow bar chart, ranked Party/Expense breakdowns, Day-by-Day Statement table (`Active days` / `All days`), and A4 Print (WhatsApp summary intentionally removed from Statements).
  - **Products Catalog:** `Puranpoli` (`2 pcs/pkt`), `Telpoli` (`2 pcs/pkt`), `Theple` (`2 pcs/pkt`), and `Ukdiche Modak` (`pc` only), custom products, and automatic per-customer rate memory.
  - **Verification:** `npm run lint`, `npm run build`, Impeccable detector (`0` findings), and live visual verification all pass cleanly (committed at `f96d3bf`).

## Locked Decisions (Do Not Override in New Sessions)
- **Visual System:** Warm Paper & Ink (`#F7F6F2` / `#FFFFFF` / `#1C1B18` / `#116B48` / `#B45309` / `#BE3455`, zero purple, English-primary chrome & product chips) across both Web and Android.
- **Monthly Statements (No WhatsApp Export):** Statements default to fixed calendar months with Print/PDF export only; WhatsApp billing lives exclusively inside Udhari for customer bills.
- **Cloud Sync Architecture:** Migrate from single-JSON `data/ledger.json` to **Supabase (PostgreSQL)** with **5 row-level tables** (`ledger_entries`, `day_reconciliations`, `products`, `udhari_orders`, `udhari_payments`) + simple login/PIN, hosted on **Vercel** (free tier). Do **not** use full-JSON overwrite across multiple devices.
- **Device Strategy:** Son uses the **website** on iPhone & Mac (no iOS native app); Mother & field usage get the **native Android app** synced to the same Supabase/API backend.
- **No Android NotificationListener:** Do **not** build GPay/UPI notification scraping (unreliable on Indian Android OEMs). Regular wholesale shops pay Cash; walk-in GPay income is entered manually at close-day or as simple entries.
- **Deferred to Phase 2:** Multi-branch recurring packet dispatch matrix (like Book 2's `भिडे` grid for `पु.पो.` / `ते.पो.`).

## Next Focus
- Build the native **Android app** (`/Users/yashsawant/Documents/Projects/rashmi-products-android`, Kotlin + Jetpack Compose + Material 3, Warm Paper & Ink, English-primary, Room + `LedgerStore` v1 JSON compatibility, mirroring Daily Cashbook, Udhari Khata, and Monthly Statements; Android CLI plugin installed).
- Migrate persistence from `data/ledger.json` to **Supabase (5 row-level tables) + simple auth/PIN** and deploy the Next.js app to **Vercel** so Mac, iPhone, and Android stay synced 24/7 without keeping the laptop online.

## Wrap-Up Habit
- When wrapping up a work session (`"update"`), update `PRODUCT.md`, `DESIGN.md` (if changed), and `HANDOVER.md`, sync any `[Rashmi]` tasks/blocks in Open Sunsama when explicitly scheduling, and make a clean git commit when a milestone works.
