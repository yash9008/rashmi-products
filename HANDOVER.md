# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

## Done This Session
- Verified Git repository setup on `main` and `.gitignore` coverage (`.env*`, `*.pem`, `node_modules/`, `.next/`, `.DS_Store`, `/data/ledger.json`).
- Updated `AGENTS.md` with new `Git & Update Rules` (feature-branch workflow `feature/<short-name>`, manual merge/push approval, `<60`-line `HANDOVER.md` rollovers, and verification before committing) while keeping existing session-start and data-safety safeguards.
- Verified `npm run lint` and `npm run build` pass cleanly.

## Current State / Bugs
- **Production Web App:** Live at `https://rashmi-products.vercel.app` (Next.js 16 App Router + Tailwind v4 + `@base-ui/react` shadcn/ui + Supabase PostgreSQL row-level sync + Shared Business PIN auth; automatic local `data/ledger.json` fallback when Supabase env vars are unset).
- **Android App:** Sibling repo `/Users/yashsawant/Documents/Projects/rashmi-products-android` (`7379698`) installed as `app-debug.apk` on Mother's phone; live bidirectional multi-device sync verified across Android, iPhone Safari, and Mac.
- **Git Status:** Local `main` is ahead of `origin/main` (includes `PLAN.md`, updated `AGENTS.md`, and this handover; not pushed yet).
- **Known Bugs:** None reported.
- **Key Technical Constraints:**
  - `cashBoxMode` defaults to `"monthly-reset"`; nightly `actualCashCount` carries forward as `effectiveClosingCash`.
  - Row-level sync only (never full-JSON overwrite); `upsert_day_reconciliation` must explicitly send JSON `null` for nullable overrides/counts.
  - Repo git `user.email` must match `yash.sawant207@gmail.com` for Vercel Hobby builds.
  - See `PRODUCT.md` for full business rules, `DESIGN.md` for Warm Paper & Ink tokens, and `PLAN.md` for roadmap milestones.

## Exact Next Step
- Collect real field feedback from daily usage across Mother's Android phone, iPhone Safari, and Mac laptop.
- When ready, push local `main` commits to `origin/main` (with user confirmation) and prepare the signed Android Release APK (export JSON backup from the debug build first).
