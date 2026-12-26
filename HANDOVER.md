# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Done This Session (26 Dec) — Pouch Handoff Mobile Card Fix (`main`)
- **Two-Row Mobile Person Cards (`PouchHandoffStrip.tsx`):** Fixed phone-width squishing where `flex-wrap` with a `shrink-0` right cluster (`+₹1,222`, `GPay back ₹1,294`, `○ Settle from pouch`) crushed the left identity/subline column to ~30px (`R...`, `Ou/t`). Mobile (`<sm`) now stacks into a 2-row card: avatar + full name + right-aligned net amount above full-width breakdown sublines, followed by a hairline-divided action row (`GPay back` pill / `Take from pouch` left, `44px` toggle button right). Desktop (`sm:`+) keeps the compact single-row pill layout unchanged.
- **Verification:** `npx tsc --noEmit`, `npm run lint`, `npm test` (`211/211`), and `npm run build` (`14/14` routes) all green; zero schema/sync/accounting changes.

## Current State & Bugs
- **Live (`main` on Web; Android `v1.8`):** Pouch Handoff Combined Total + Mobile Unwrap (Web), Delivery Person Settlement Model (Web + Supabase), Direct-from-Pouch `By` option (Web), Slice Flow mobile PWA redesign, unified `pkt | pc | kg` + quick weight chips + Shop Rates inline Add Item, CA-safe Verify Pouch cutoff & guardrail, Warm Paper & Obsidian theme + 4-page visual elevation, Public `/landing` showcase, Pre-Orders Command Center, Unified Shop Names, and Daily Packet Dispatch Matrix.
- **Note:** Playwright visual-regression snapshots (`tests/visual/*.png`) are on the prior palette if `npm run test:visual` is run locally — refresh baselines on demand with `--update-snapshots`.
- **Local-only untracked/unstaged files:** Web main checkout has `design/`, `elyx.json`, `src/app/favicon.ico.png`, `package.json`/`package-lock.json` (`node: 26.x`, `@types/node`); Android has `AGENTS.md`, `.githooks/`.

## Exact Next Step
1. Port both the **Direct-from-Pouch `By` option** and the **Delivery Person Settlement Model** (`changeGiven`, `changeGivenMode`, `changeReimburseMode`, `personalUpi` + Handoff UI & combined total) to `rashmi-products-android` and ship a new signed APK via `./release-apk.sh`.
2. On Mother's phone, install the latest APK in-app via Cloud Sync → **Check for app update**.
3. Phase 2 backlog: Android 2-tap wholesale shop/expense shortcuts + widget, evening close-day reminder, and `README.md` cleanup.
