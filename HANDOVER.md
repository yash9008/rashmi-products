# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Done This Session (18 Dec) — iOS Standalone PWA
- **Brand App Icons & Manifest:** Added opaque 180×180 `public/icons/apple-touch-icon.png` plus `icon-192.png`, `icon-512.png`, and `icon-maskable-512.png`, wired via `src/app/manifest.ts` (`display: "standalone"`, `short_name: "Rashmi"`).
- **iOS Standalone Chrome & Safe Areas:** Added `viewport-fit=cover`, live Light/Dark `<meta name="theme-color">` sync (`layout.tsx` + `ThemeProvider.tsx`), `env(safe-area-inset-*)` padding across `TopBar`, `AppSidebar`, `PinGate`, sheets, and mobile workspace, plus standalone overscroll/tap-highlight polish.
- **Zero-Footgun Service Worker:** Added production-only `public/sw.js` + `ServiceWorkerRegistrar.tsx` + `no-cache` headers in `next.config.ts` — strictly bypasses `/api/*`, non-GET, and cross-origin requests; network-first `/` shell with offline fallback; cache-first immutable assets with version cleanup.
- **Verification:** `npx tsc --noEmit`, `npm run lint`, `npm test` (`140/140`, including 6 new adversarial PWA/SW tests in `src/lib/pwa.test.ts`), and `npm run build` all green.

## Current State & Bugs
- **Live (Web):** Merging `feature/ios-pwa` into `main` and pushing to `origin/main` for Vercel deploy.
- **Android (`rashmi-products-android`):** Cashbook products port (`feature/cashbook-products`, Room `MIGRATION_8_9`) remains separate in the Android repo.
- **Action needed (Supabase SQL Editor):** Ensure `supabase/cashbook-products-migration.sql` (and `supabase/udhari-kg-delivery-migration.sql` if not yet run) have been executed in Supabase.

## Exact Next Step
1. On iPhone Safari, open `https://rashmi-products.vercel.app` → Share → **Add to Home Screen** and verify full-screen standalone launch + Light/Dark status bar.
2. Verify & merge Android `feature/cashbook-products` once ready, refresh APK via `./make-apk.sh`, and install on Mother's phone.
3. Plan deeper Statement product insights (shop × product, daily dispatch) at month-end once next month has full product data from Day 1.
