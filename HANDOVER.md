# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Done This Session (`feature/fix-rupee-truncation` → Android `main` `7b615c9`)
- **Fixed Android `RupeeText` Premature Ellipsis Truncation (`7b615c9`):** Updated `RupeeText.kt` to default `letterSpacing` to `TextUnit.Unspecified` (with a negative-value guard), use relative `.em` sizing for `sign`/`₹` spans, and set `softWrap = maxLines > 1` with `TextOverflow.Clip` so Android `StaticLayout` no longer truncates multi-digit rupee figures (`−₹3...`, `−₹1,7...`, `₹18,4...`).
- **Cleaned Up Call Sites & Verified:** Removed explicit negative `letterSpacing` overrides across `CashbookScreen.kt`, `OnlineScreen.kt` (also balanced left hero `Column` with `Modifier.weight(1f)`), `StatementsScreen.kt`, and `UdhariScreen.kt`. Verified with `./gradlew testDebugUnitTest lint assembleDebug` (`21/21` unit tests, `0` lint errors) and visually verified all 4 tabs on `medium_phone` emulator (API 36).

## Current State & Bugs
- **No known bugs.** Android fix merged cleanly into `main` (`7b615c9`); Web repo untouched (`CurrencyAmount.tsx` unaffected).
- **Web (`main` / `origin/main`):** Pushed to GitHub/Vercel (`https://rashmi-products.vercel.app`), verified (`tsc`, `eslint`, `next build` clean).
- **Android (`main`, `7b615c9`, `v1.3`, `versionCode = 4`):** Verified (`21/21` unit tests, `0` lint errors, emulator visual sign-off) with updated non-destructive Room v3 APK at `/Users/yashsawant/Documents/Projects/rashmi-products-android/app/build/outputs/apk/debug/app-debug.apk`.
- **Cloud Sync Note:** Live Supabase settings still hold `"monthly-reset"` until tapped once (`Adjust → Continuous`) on any synced device.

## Locked Decisions (Do Not Override in New Sessions)
- **Visual System:** Warm Paper & Ink (`#F7F6F2` / `#FFFFFF` / `#FAF9F5` / `#191815` / `#0F6A47` / `#B45309` / `#C02E4F`, zero purple, English-primary chrome) across Web and Android.
- **Cashbook vs Online / UPI Split:** `Daily Cashbook` (`Alt+1`) tracks strictly physical Cash (`रोख जमा | रोख खर्च`) with Pure Cash `Today's net` (`Cash In − Cash Out`); `Online / UPI` (`Alt+2`, `जि पे जमा | जि पे खर्च`) tracks all GPay/bank entries separately; `Monthly Statements` (`Alt+4`) combines both for total business P&L; default `cashBoxMode` is `"continuous"`.
- **2-Place Cash System (No Daily Pouch):** Physical Cash Box (`Closing cash`) carries continuously; Rent (`भाडे`) and Labour (`मजुरी`) are entered as regular expenses at month-end; surplus cash moved to Bank/Safe is logged via `Deposit to Bank / Safe` (`cashDeposited`, defaulting to `"bank"`).
- **Sync & Auth:** Row-level Supabase sync (`SUPABASE_SERVICE_ROLE_KEY` server-only) + Shared Business PIN (`APP_PIN` + `SESSION_SECRET`) via `/api/auth/pin`, `/api/sync/pull`, `/api/sync/push`; never full-JSON overwrite; repo git `user.email` must match `yash.sawant207@gmail.com` for Vercel builds.
- **Devices & Boundaries:** Web on iPhone/Mac; native Android for Mother; **no Android `NotificationListenerService` GPay scraping**; multi-branch `भिडे` dispatch matrix deferred to Phase 2.

## Exact Next Step
1. Install the updated `app-debug.apk` (`7b615c9`) on Mother's Android phone, switch `Adjust → Continuous` once on any device so Cloud Sync updates all devices, and verify live sync across Android, iPhone, and Mac.
2. Collect ongoing field feedback and prepare signed Android Release APK (export JSON backup first before switching).
