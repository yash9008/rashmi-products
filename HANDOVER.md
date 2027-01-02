# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product, engineering & business state visible across sessions and weekly cross-project reviews.

## Done This Session (2 Jan) — Web Lanes 1–3 Merged; Android v1.27 Live
- **Android `v1.27` released live on Supabase (`rashmi-products-android`):** Signed APK uploaded to the private `android-releases` bucket (`versionCode` 28); `main` == `origin/main` (`cbce427`); install via Cloud Sync → Check for app update.
- **Web modularization + 5A+5B polish + desktop Shop pill fix (already on `main`):** 24 extracted ledger/cashbook/udhari modules + hooks, sliding segmented toggles, CSS grid accordions, print-safe visibility, mobile toast clearance, WhatsApp popover, row-enter/panel motion; desktop Udhari `Yojak Bhide` `Shop` pill hit target tightened with E2E regression coverage. Lint cleared to `0` errors / `0` warnings with no suppressions.
- **Lane 1 — `feature/web-udhari-billed-cue` merged cleanly (`2742c17`):** `Billed Xd ago` cue on Regular Udhari customer cards (`src/lib/udhari-billed-cue.ts`, `BilledAgoCue` pill across desktop/tablet/mobile rosters; hidden on Monthly/zero/future; reuses `udhari_bill_cutoffs`, zero schema change). 5 unit tests + E2E.
- **Lane 2 — `feature/web-billing-day-runner` merged cleanly (`1360d0f`):** `Billing Day Runner` sheet for 1st & 15th runs (`src/lib/billing-runner.ts`, `BillingDayRunnerSheet.tsx`, `UdhariTicker` entry) — Regular-only queue (never-billed first, Monthly excluded), session progress, cached bill previews, cutoff push with Undo, fresh snapshot on reopen. 7 unit tests + E2E; 3 Udhari visual baselines refreshed.
- **Lane 3 — `feature/web-split-expense-helper` merged cleanly (`6b699ae`):** UI-only Expense `Split` helper (2–3 legs, party + bill total once, last leg auto-fills remainder, equal legs allowed, draft kept on failed save) expanding into standard `ledger_entries` rows with Undo (`src/lib/split-expense.ts`, `QuickAddComposer`). 7 unit tests + E2E.
- **Zero `supabase/*.sql` migrations added or modified** across all three merges; `accounting.ts` untouched.

## Current State & Bugs
- **Clean `main` on both repos:** Web `main` == `origin/main` (Vercel + Supabase live); Android `main` == `origin/main`. No known open bugs.
- **Web verification on merged `main`:** `npx tsc --noEmit` pass; `npm run lint` 0 errors / 0 warnings; `npm test` 465/465; `npm run test:e2e` 22/22; `npm run build` pass.
- **Held off `main` for review:** `docs/staff-payroll-spec` branch and payroll visual mockups remain unmerged; `PRODUCT.md` untouched (payroll rules stay off `main` until approved).
- **Remaining minor items:** Confirm explicit `SESSION_SECRET` is set in Vercel (`SECURITY_AUDIT.md`); Billing Day Runner and Split Expense are Web-only so far (Android parity optional); paused WIP branch `feature/material-ledger-cashbook` (`b3d8026`); old merged Web/Android branches and Web backup refs (`backup/modularize-pre-port` branch + tag) remain for optional cleanup; local-only untracked files in Web repo: `design/`, `elyx.json`.

## Exact Next Step
1. **Mother's phone → Android `v1.27`:** On the phone open Cloud Sync → Check for app update and install the live `v1.27` APK.
2. **Optional:** Review the held payroll spec/mockups for a decision, or port Billing Day Runner / Split Expense helper to Android.
3. **Business (Jan 2–5):** Log Yojak Bhide's `₹60,000` lump-sum Udhari order on `31 Dec`, pay Dec Rent & Labour (`For Dec`), clear 31 Dec pouch to `₹0`, and open **Rashmi Products Current Account**.
