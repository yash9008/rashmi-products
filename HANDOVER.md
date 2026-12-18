# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Done This Session (18 Dec) — Items-First Cashbook + Daily-Driver iPhone/Udhari Polish
- **Cashbook items mandatory + automatic:** Fresh income entries require ≥1 product item (`Add at least one product` toast + auto-open); picking a party auto-selects `Cash` + `Shop/Direct`, opens Items, focuses first quantity; typed party opens on blur/Enter; inline `×` clears party; quick picks hide once a party is chosen.
- **Faster repeat entry:** Saved shop rates prefill, totals auto-sum, and **`Last for <party>` · Repeat** restores the last order in the Cashbook Items strip and inside the Udhari order sheet (also reads latest Udhari orders).
- **Phone layout polish (iPhone 15 Pro Max / 390–430px):** Cashbook summary collapsed to one compact card; Udhari page compact receivables card; pending customer rail cards get a one-tap **Pay** button; entry names/item summaries wrap to two lines.
- **Udhari mobile sheet fixed:** `UdhariOrderSheet` (+ `ShopRatesSheet`) now full-width on phones (`data-[side=right]:w-full`), 44px inputs/product tiles, recent customers first, sticky footer; removed double safe-area padding (shared PWA style already applies it).
- **Verification:** `npx tsc --noEmit`, `npm run lint`, `npm test` (`140/140`), `npm run build` all green; preview tested at 390/320/430 widths, dark/light, populated Cashbook + Udhari repeat/save flows.

## Current State & Bugs
- **Live (Web):** Merging `feature/items-first-cashbook` into `main` and pushing to `origin/main` for Vercel deploy.
- **Android (`rashmi-products-android`):** Cashbook products port (`feature/cashbook-products`, Room `MIGRATION_8_9`) remains separate in the Android repo.
- **Action needed (Supabase SQL Editor):** Ensure `supabase/cashbook-products-migration.sql` (and `supabase/udhari-kg-delivery-migration.sql` if not yet applied) have been executed in Supabase.

## Exact Next Step
1. On the iPhone 15 Pro Max PWA, verify the new Items-first Cashbook + Udhari repeat-last/quick-pay flows end-to-end.
2. Verify & merge Android `feature/cashbook-products` once ready, refresh APK via `./make-apk.sh`, and install on Mother's phone.
3. Plan deeper Statement product insights (shop × product, daily dispatch) once a full month of item data is available.
