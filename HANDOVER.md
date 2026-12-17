# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Done This Session (17 Dec) — Demo PIN Mode + iPhone Cashbook Touch Redesign
- **Demo PIN / Demo Mode (Web):** Added browser-isolated demo PIN (default `0000`, `APP_DEMO_PIN` override; empty disables): signed demo session flagged in `/api/auth/session`, rejected by every live sync/ledger route (403), separate `rojmel.demo.ledger.v1` store + marker; normal `APP_PIN` wins on collision. DEMO pill/banner + `Demo · Sample data` status; `PinGate` hints `0000`; `src/lib/demo-mode.test.ts` (6 isolation/auth tests).
- **iPhone Cashbook Touch Redesign (`<sm` only):** 48px compound bar with 16px inputs, wrapped 40px quick-pick chips, full-width 48px `Cash | UPI` / `Shop | Direct` toggles, 44px `By <profile>` / `Add note` / `Udhari` tiles, 44px note input + autocomplete rows, larger mobile tabs/edit-delete/pouch/closing-cash links, and decluttered mobile `TopBar` (profile + Adjust moved to sidebar/links; 40px menu/search/date/theme controls). `sm`+ keeps compact desktop composer/sidebar.
- **Docs updated:** `PRODUCT.md`, `DESIGN.md`, `PLAN.md`, `.env.example`; `HANDOVER.md` refreshed.
- **Verification:** `npx tsc --noEmit`, `npm run lint`, `npm test` (122/122), `npm run build` all green; preview checked at 390/320/844/1280, dark/light; demo quick-pick + note + Add, By popover, Udhari drawer verified.

## Current State & Bugs
- **Live:** Merged Web `feature/demo-pin-mode` into `main` and pushed to `origin/main`.
- **Demo access:** Enter `0000` at the PIN gate for sample-only Demo Mode (never touches live Supabase or browser live ledger). Real PIN still opens live ledger.
- **Action needed:** `supabase/udhari-kg-delivery-migration.sql` still needs one run in the Supabase SQL Editor from the previous session.

## Exact Next Step
1. Run `supabase/udhari-kg-delivery-migration.sql` in the Supabase SQL Editor, then verify Udhari `kg` + delivery charge sync live on `https://rashmi-products.vercel.app`.
2. Install the refreshed Android debug APK and test the Statements revamp + Udhari sync on Mother's phone.
3. Port the 3-tab nav + Online entry action to Android (`rashmi-products-android`).
