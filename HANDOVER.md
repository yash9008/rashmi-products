# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Done This Session (30 Dec) — Mobile/PWA Cashbook Clarity (`feature/pwa-cashbook-clarity` → `main`)
- **Clearer Mobile (`<sm`) Cashbook Top Bar ([CashMetricStrip.tsx](src/components/CashMetricStrip.tsx)):**
  - Renamed the hero delta pill to `Box cash +₹X today` / `Box cash −₹X` / `Box unchanged` with a 1-line tabular proof (`Cash in ₹X [+ Change ₹Z] − Cash out ₹Y`) so box-cash movement is never mistaken for daily business P&L.
  - Preserved Closing Cash in Box and the Bundled / New (10d) checkpoint pill; split the hero footer into a clean `Opening` + `₹X [Edit]` metadata row above two 44px buttons (`Verify pouch` and `Deposit →`), and added a compact `Today's Business Net` / `Day Business Net` strip under Income & Expenses.
- **Per-Person Grouped Cards in Mobile Income & Expenses ([LedgerWorkspace.tsx](src/components/LedgerWorkspace.tsx), [person-groups.ts](src/lib/person-groups.ts)):**
  - Added pure paise-safe `groupEntriesByPerson(entries, profiles, entryType)` (profile order → legacy ids → unassigned bucket: `From Box / Pouch` for expenses, `Direct / UPI` / `Direct / Box` / `Direct / Unassigned` for income).
  - Mobile Income & Expenses tabs now default to per-person grouped cards with avatar, count, and signed subtotal, plus a `By person | Flat` toggle (`All` and active person-filter stay flat).
- **Verification:** `npm test` (`284/284` incl. 3 adversarial tests in `person-groups.test.ts`), `npx tsc --noEmit`, `npm run lint`, `npm run build` all green; zero schema/sync/accounting-math changes.

## Current State & Bugs
- **Live (`main` pushed to `origin/main` → Vercel auto-deploy):** Mobile/PWA Cashbook clarity & per-person grouping live; desktop UI redesign direction selected as **Option C (3-Pane Command)** pending final color-theme pick.
- **Local-only untracked/unstaged files:** Web checkout has `design/`, `elyx.json`, `src/app/favicon.ico.png`, `package-lock.json`; Android has `AGENTS.md`, `.githooks/`, `.opencode/`.

## Exact Next Step
1. Port the two Cashbook fixes (clear `Box cash` top bar + per-person grouped Income & Expenses) to native Android (`rashmi-products-android`).
2. Lock in the desktop color theme (1–5) for **Option C (3-Pane Command)** and roll it out across Desktop Cashbook, Udhari, Pre-Orders, and Statements.
