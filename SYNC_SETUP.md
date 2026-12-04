# Cloud Sync & Deployment Setup — Rashmi Products (*Rojmel* Cashbook)

This guide walks through connecting **Supabase** (5 row-level tables + settings), **Shared Business PIN** authentication, migrating your existing `data/ledger.json`, and deploying to **Vercel** so Mac, iPhone, and Android stay synced 24/7.

---

## 1. Create a Supabase Project (Free Tier)

1. Sign in at [supabase.com](https://supabase.com) and create a new project (choose **Mumbai `ap-south-1`** for lowest latency in India).
2. Open **SQL Editor → New Query**.
3. Copy the entire contents of [`supabase/schema.sql`](supabase/schema.sql) and click **Run**.
   - This creates `ledger_entries`, `day_reconciliations`, `products`, `udhari_orders`, `udhari_payments`, and `ledger_settings`, with Row Level Security (RLS) enabled so only your Next.js server can read/write them.
4. Go to **Project Settings → API** and copy:
   - **Project URL** (`SUPABASE_URL`)
   - **service_role / secret key** (`SUPABASE_SERVICE_ROLE_KEY`) — keep this strictly server-side; never prefix with `NEXT_PUBLIC_`.

---

## 2. Configure `.env.local` for Local Testing

1. Copy `.env.example` to `.env.local`:
   ```bash
   cp .env.example .env.local
   ```
2. Generate a random session secret:
   ```bash
   openssl rand -hex 32
   ```
3. Fill `.env.local`:
   ```env
   SUPABASE_URL=https://your-project-ref.supabase.co
   SUPABASE_SERVICE_ROLE_KEY=your-service-role-or-secret-key
   APP_PIN=2468
   SESSION_SECRET=your-generated-hex-secret
   ```

> **Note:** When `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are unset locally, the app automatically falls back to `data/ledger.json` (Local mode).

---

## 3. Migrate Existing `data/ledger.json` to Supabase

Preview the exact row counts first:

```bash
npm run migrate:supabase -- --dry-run
```

Then run the live migration (idempotent `upsert` — safe to re-run):

```bash
npm run migrate:supabase
```

---

## 4. Deploy to Vercel (Free Tier)

1. Push the repository to GitHub (never commit `.env.local` or `data/ledger.json` — both are in `.gitignore`).
2. Import the repository in [vercel.com](https://vercel.com).
3. In **Project Settings → Environment Variables**, add:
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `APP_PIN`
   - `SESSION_SECRET`
4. Deploy. Open the Vercel URL on Mac or iPhone Safari, enter the Business PIN once (stays signed in for 90 days), and add it to your iPhone Home Screen (**Share → Add to Home Screen**).

---

## 5. Android Client Sync API Contract (Next Pass)

The Android app in `/Users/yashsawant/Documents/Projects/rashmi-products-android` talks to the same Vercel API routes using a Bearer token instead of browser cookies:

- **Unlock with PIN:** `POST /api/auth/pin`
  - Body: `{ "pin": "2468", "deviceLabel": "Mom Android" }`
  - Response `200`: `{ "ok": true, "token": "v1...", "expiresAt": 179..., "deviceLabel": "Mom Android" }`
- **Check session:** `GET /api/auth/session` (header: `Authorization: Bearer <token>`)
- **Pull changes:** `GET /api/sync/pull` (full initial pull) or `GET /api/sync/pull?since=<isoCursor>` (incremental delta including `deletedAt` tombstones)
  - Header: `Authorization: Bearer <token>`
- **Push outbox batch:** `POST /api/sync/push`
  - Header: `Authorization: Bearer <token>`
  - Body: `{ "deviceId": "android-...", "operations": [ ... ] }`

Rotating `APP_PIN` in Vercel immediately invalidates all existing Web cookies and Android Bearer tokens.
