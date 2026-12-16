# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Done This Session (16 Dec) — Udhari WhatsApp Bill Cutoff (`feature/udhari-bill-cutoff`)
- **Shipped:** Per-customer synced **Bill sent till** cutoff (`udhariBillCutoffs`, keyed by `normalizeCustomerKey(name)` with `{ date, createdAt }`) so already-sent Udhari bills carry forward as `Previous Balance (till <date>)` and only new orders/payments are itemized in the next WhatsApp bill.
- **Behavior:** Defaults to `Since <date>` when an active cutoff exists (alongside `Current Unpaid` and `Full History`); auto-marks sent on **Copy Bill** / **Open WhatsApp** with an Undo toast; includes a manual **Bill sent till** date picker + **Clear** inside the WhatsApp Bill popover; auto-resets cleanly once the customer settles to ₹0 (`Paid`); keeps same-day later orders visible; moves cutoff on customer rename.
- **Sync & Schema:** Wired backward-compatibly through `ledger_settings.udhari_bill_cutoffs` (`supabase/udhari-bill-cutoffs-migration.sql` executed live in Supabase), clear-safe whole-map outbox coalescing, and safe omission for older Android clients.
- **Verification:** DeepSeek V4.1 Flash (`high`) → Neon (`medium`) diff audit (0 blockers); `npx tsc --noEmit`, `npm run lint`, `npm test` (88/88 incl. 12 new cutoff/sync tests), and `npm run build` all green.

## Current State & Bugs
- **Live:** Merging `feature/udhari-bill-cutoff` into `main` and pushing to `origin/main` for Vercel deploy; Supabase `udhari_bill_cutoffs` column already migrated.
- **Open:** None on Web. Older Android builds ignore/preserve `udhari_bill_cutoffs` safely until ported.

## Exact Next Step
1. Verify Vercel deployment reflects `origin/main` and test the `Bill sent till` cutoff flow on a real Udhari customer.
2. Android parity: port the header scope filter + 4-card cash-box strip + 3-tab nav / Online entry action (`rashmi-products-android`), then ship signed release APK.
