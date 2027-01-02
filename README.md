# Rashmi Products — Daily Cashbook (*Rojmel*), Udhari & Pre-Orders

A real-world business accounting web & PWA application built for a family food business, synced live across Mac, iPhone (standalone PWA), and a native Android companion app.

- **Live App (Demo PIN: `0000`):** https://rashmi-products.vercel.app
- **Product Landing Page:** https://rashmi-products.vercel.app/landing
- **60-Second Demo:** https://youtu.be/NXh3HKYvYbI

---

## Key Features

- **Unified Daily Cashbook (*Rojmel* `जमा | खर्च`):** Two-column Income & Expenses ledger covering Cash and Online/UPI together with a clear Physical Cash Box hero (`Opening + Cash In − Cash Out + Float − Deposited`), mandatory item-wise billing, per-shop saved rate cards, 2-tier `Shop` / `Direct` catalog defaults, and verified 10-day pouch checkpoints.
- **Multi-User Cash Pouch Handoff:** Tracks which family member collected or paid cash on each device (`Yash`, `Rashmi`, `Vinod`, or `Direct from Pouch`) and calculates exact end-of-day handoffs into the cash box.
- **Udhari (`उधारी`) Credit Ledger:** Per-customer credit accounts with Month Cohorts (`Pending | Cleared`), hybrid order-linked + oldest-first FIFO payments, multi-branch monthly billing (e.g. Yojak Bhide), and 1-click itemized Marathi WhatsApp bills with carry-forward cutoffs.
- **Pre-Orders (`आगाऊ ऑर्डर`):** Festival & bulk order queue with slot sorting, kitchen prep summaries (`उत्पादन यादी`), advance tracking, and 1-tap delivery settlement (`Cash | UPI | Udhari`).
- **Monthly Statements:** Calendar-month and custom-range P&L (Cash Profit vs. Earned Profit incl. Udhari & `For month` expense accrual), Cash Reconciliation Bridge, Products Sold, Party/Category breakdowns, interactive charts, CSV export, and A4 Print Handoff output.
- **AI Cashbook Assistant:** Marathi / Hinglish / English voice-and-text entry backed by a deterministic TypeScript accounting engine (exact paise math, anti-hallucination product guard, total/split mismatch refusal, Udhari double-count prevention, verified pouch backdate guard, and Demo Mode isolation).

---

## Tech Stack

- **Frontend:** Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4, `@base-ui/react` shadcn/ui
- **Backend & Cloud Sync:** Supabase (PostgreSQL row-level bidirectional sync, offline outbox queue, Shared Business PIN HMAC auth via `HttpOnly` cookie for Web & Bearer token for Android) with automatic local `data/ledger.json` fallback
- **Testing:** Node `tsx --test` unit & adversarial test suite + Playwright visual regression suite

---

## Local Development

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

- **Local fallback mode (no `.env.local` required):** When `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are unset, the app automatically stores data locally in `data/ledger.json` (git-ignored).
- **Demo Mode (`PIN: 0000`):** When `APP_PIN` is set, entering the Demo PIN (`0000` by default, configurable via `APP_DEMO_PIN` or disabled with `APP_DEMO_PIN=""`) opens a browser-isolated sample ledger in `localStorage` that never reads or writes live Supabase data.

---

## Test & Verification Commands

```bash
# Type-check & lint
npx tsc --noEmit
npm run lint

# Full offline unit & stress test suite
npm test

# Targeted suites
npm run test:assistant    # AI Assistant engine, agent, rolling context & Marathi voice stress tests
npm run test:accounting   # Cashbook, accrual, and Statements math
npm run test:udhari       # Udhari FIFO, hybrid order-linked payments & Marathi bills

# Visual regression tests (Playwright)
npm run test:visual

# Production build
npm run build
```

---

## Supabase Cloud Sync Setup

To connect Supabase PostgreSQL sync, Shared Business PIN auth, and Vercel deployment:

1. Copy `.env.example` to `.env.local` and set `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `APP_PIN`, and `SESSION_SECRET` (`openssl rand -hex 32`).
2. Apply `supabase/schema.sql` (and any additive migrations in `supabase/*.sql`) in the Supabase SQL Editor.
3. Optional: migrate existing local data with `npm run migrate:supabase -- --dry-run` followed by `npm run migrate:supabase`.

For the full walkthrough — including Vercel environment variables and the Android Bearer-token sync contract — see **[SYNC_SETUP.md](./SYNC_SETUP.md)**.

---

## Project Documentation

- **[PRODUCT.md](./PRODUCT.md)** — Business context, accounting rules, capabilities, and locked product constraints
- **[DESIGN.md](./DESIGN.md)** — Warm Paper & Obsidian visual system, typography, layout, and mobile PWA craft guidelines
- **[PLAN.md](./PLAN.md)** — Completed milestones and roadmap
- **[HANDOVER.md](./HANDOVER.md)** — Current live state and next steps across sessions
- **[SYNC_SETUP.md](./SYNC_SETUP.md)** — Supabase, PIN auth, Vercel deployment, and Android sync API setup
- **[SECURITY_AUDIT.md](./SECURITY_AUDIT.md)** — Route-by-route API security & Demo Mode isolation audit
