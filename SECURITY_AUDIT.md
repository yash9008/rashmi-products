# API Security & Demo-Mode Isolation Audit — Rashmi Products

**Branch:** `feature/assistant-stress-and-security-audit`  
**Scope:** All API routes under `src/app/api/**`, auth/session helpers in `src/lib/server/auth.ts`, `src/lib/server/assistant-guard.ts`, `src/lib/server/assistant-memories.ts`, `src/lib/server/android-latest.ts`, `src/lib/server/sync-store.ts`, and `next.config.ts`.  
**Classification:** `OK` (verified secure) · `P1` (high priority) · `P2` (defense-in-depth / operational) · `NIT` (minor hardening)

---

## Executive Summary

All live ledger/sync/release routes enforce signed HMAC-SHA256 PIN authentication, timing-safe comparisons, `Cache-Control: no-store`, and strict Demo Mode `403` isolation. During this audit, **3 concrete issues were patched directly inside `src/app/api/**` + `src/lib/server/assistant-guard.ts`** (all covered by new unit tests in `src/lib/api-security.test.ts`), and **remaining env/infrastructure hardening items** are documented below for Yash to apply when convenient.

---

## Route-by-Route Matrix

| Route | Auth Gate | Demo Mode Behavior | `no-store` | Status |
|---|---|---|---|---|
| `POST /api/auth/pin` | Public (rate-limited) | Issues `demo: true` signed token for `APP_DEMO_PIN` (live PIN wins on collision) | Yes | **OK** (oversized PIN cap patched) |
| `GET /api/auth/session` | Public (returns auth state) | Flags `demo: true` | Yes | **OK** |
| `POST /api/auth/logout` | Public (clears cookie) | Clears cookie | Yes | **OK** |
| `GET /api/ledger` | `requireSyncAuth` (`401`/`503`) | **`403`** | Yes | **OK** |
| `PUT /api/ledger` | `requireSyncAuth` (`401`/`503`) | **`403`** | Yes | **OK** |
| `POST /api/ledger` | `requireSyncAuth` (`401`/`503`) | **`403`** | Yes | **OK** |
| `GET /api/sync/pull` | `requireSyncAuth` (`401`/`503`) | **`403`** | Yes | **OK** |
| `POST /api/sync/push` | `requireSyncAuth` (`401`/`503`) | **`403`** | Yes | **OK** |
| `GET /api/android/latest` | `requireSyncAuth` (`401`/`503`) | **`403`** | Yes | **OK** |
| `POST /api/assistant` | `requireAssistantAuth` (`401`/`503`) | Allowed for sample UX; live Supabase memories never read/written; **30/day cap** | Yes | **OK** (rate-limit bypass & date validation patched) |
| `GET /api/assistant/memories` | `requireMemoriesAuth` (`401`/`503`) | Returns `{ memories: [], demo: true }` (no Supabase read) | Yes | **OK** |
| `DELETE /api/assistant/memories` | `requireMemoriesAuth` (`401`/`503`) | **`403`** (patched from `200` no-op) | Yes | **OK** (patched) |

---

## Patched Findings (Fixed in This Branch)

### 1. `[P1 — FIXED]` Assistant Daily Rate-Limit Bypass via User-Controlled `deviceLabel` + Uncapped Public Demo Spend
- **Location:** `src/app/api/assistant/route.ts:321-334` and `src/lib/server/assistant-guard.ts:44-84`
- **Issue:** Previously, `/api/assistant` keyed its 200/day counter by `${getClientIp(request)}::${auth.deviceLabel ?? "anon"}`. Because `deviceLabel` is freely chosen by the caller in `POST /api/auth/pin`, anyone using the public Demo PIN (`0000`) could rotate `deviceLabel` (`"bot-1"`, `"bot-2"`, …) to mint unlimited 200/day buckets and burn paid OpenRouter/DeepSeek API credits. The in-memory `dailyLimits` `Map` also lacked eviction bounds.
- **Fix:** Keyed rate limiting strictly by `${getClientIp(request)}::${demo ? "demo" : "live"}`, tightened public Demo sessions to `30` messages/day (keeping `200`/day for authenticated live sessions), and bounded the in-memory `Map` with stale-day pruning at 2,000 entries. Verified in `src/lib/api-security.test.ts` (`SEC07`).

### 2. `[P1 — FIXED]` Demo Mode `403` Consistency on `DELETE /api/assistant/memories`
- **Location:** `src/app/api/assistant/memories/route.ts:70-81`
- **Issue:** While every other live mutation route (`POST /api/sync/push`, `PUT`/`POST /api/ledger`) returned `403` for Demo Mode tokens, `DELETE /api/assistant/memories` previously returned `200 { ok: true, deleted: false, demo: true }`. (The Demo UI in `AssistantView.tsx:608-615` manages demo memories in `localStorage` and never calls this endpoint.)
- **Fix:** Enforced explicit `403` with `NO_STORE_HEADERS` before parsing query/body whenever `auth.demo === true`. Verified in `src/lib/api-security.test.ts` (`SEC04`).

### 3. `[P2 — FIXED]` Strict Calendar Date Validation on `/api/assistant` & Oversized PIN Cap on `/api/auth/pin`
- **Location:** `src/app/api/assistant/route.ts:257` (`isValidIsoCalendarDate` in `src/lib/server/assistant-guard.ts:26-38`) and `src/app/api/auth/pin/route.ts:17,78-84`
- **Issue:** `/api/assistant` previously validated `body.today` only with `/^\d{4}-\d{2}-\d{2}$/`, allowing impossible dates like `2026-02-31` past the API boundary. `/api/auth/pin` did not bound `candidatePin.length` before SHA-256 hashing.
- **Fix:** Added real UTC calendar round-trip validation on `today` (`400` on invalid dates) and rejected `candidatePin.length > 64` with `401` + rate-limit accounting before hashing. Verified in `src/lib/api-security.test.ts` (`SEC02`, `SEC08`).

---

## Verified Controls (`OK`)

- **`OK` — Timing-safe PIN & HMAC signature verification:** `src/lib/server/auth.ts:68-72,74-94,192-231` hashes both PIN inputs with SHA-256 before `crypto.timingSafeEqual` (preventing length-oracle timing leaks) and verifies HMAC-SHA256 session signatures with `crypto.timingSafeEqual`.
- **`OK` — Instant token revocation on PIN rotation:** `src/lib/server/auth.ts:45-48,215` embeds a 16-hex SHA-256 prefix of `APP_PIN` inside every signed token; rotating `APP_PIN` immediately invalidates all Web cookies and Android Bearer tokens.
- **`OK` — Cookie attributes:** `src/app/api/auth/pin/route.ts:101-108` sets `httpOnly: true`, `sameSite: "lax"`, `secure: process.env.NODE_ENV === "production"`, `path: "/"`, `maxAge: 90 days`.
- **`OK` — Production fail-closed when `APP_PIN` missing:** `src/lib/server/auth.ts:56-62,288-295` returns `503` if Supabase is configured in production without `APP_PIN`.
- **`OK` — Live PIN precedence over Demo PIN:** `src/lib/server/auth.ts:85-94` guarantees `verifyDemoPin` returns `false` if `verifyPin` matches, preventing accidental demo downgrade on collision.
- **`OK` — Android release signed URLs & manifest hygiene:** `src/lib/server/android-latest.ts:19-22,49-51` gates `/api/android/latest` with `requireSyncAuth` (401/403), signs private bucket URLs with a short **600-second (10 min)** expiry, and `parseAndroidReleaseManifest` (`src/lib/android-release.ts`) blocks path traversal (`..`, `/`, `\`), enforces `.apk`, and fails closed on malformed SHA-256 hashes.
- **`OK` — Incremental sync cursor sanitization:** `src/lib/server/sync-store.ts:2153-2154,2285-2287` parses `?since=` and normalizes it through `new Date(...).toISOString()` before passing to Supabase `.gte("updated_at", overlapSince)`.
- **`OK` — Batch cap & op validation on `/api/sync/push`:** `src/app/api/sync/push/route.ts:7,40-46` enforces `MAX_OPERATIONS_PER_BATCH = 500` and validates every operation via `validateOperation` (`src/lib/server/sync-store.ts:195-372`).
- **`OK` — Cache header hygiene:** Every API response across all 9 route files attaches `NO_STORE_HEADERS` (`Cache-Control: no-store`).

---

## Remaining Recommendations (Env / Infrastructure / Future Hardening)

### 4. `[P2 — Action for Yash / Infra]` Serverless In-Memory Rate Limits Reset Across Cold Starts
- **Location:** `src/lib/server/auth.ts:18` (`pinRateLimits`) and `src/lib/server/assistant-guard.ts:12` (`dailyLimits`)
- **Risk:** On Vercel serverless functions, each isolate keeps its own in-memory `Map`, so brute-force PIN attempts or Demo Mode assistant calls can reset across cold starts / concurrent instances.
- **Recommendation:** Low risk today given a small private family app, but if `APP_PIN` is ever 4 digits or Demo Mode traffic grows, back both limiters with Upstash Redis / Vercel KV (or enforce a 6–8 digit `APP_PIN` in Vercel env vars and optionally set `APP_DEMO_PIN=""` when not demoing).

### 5. `[P2 — Action for Yash / Vercel Env]` Ensure Explicit `SESSION_SECRET` Is Set in Production
- **Location:** `src/lib/server/auth.ts:38-43`
- **Risk:** If `SESSION_SECRET` is left blank in production, `getSessionSecret()` derives the HMAC key from `${APP_PIN}:${SUPABASE_SERVICE_ROLE_KEY}`. Reusing the Supabase service role key as an HMAC signing seed couples two secrets (and in local mode without Supabase, falls back to a static `"local-dev-secret"` string).
- **Recommendation:** Verify `SESSION_SECRET` is set to a random 32-byte hex string (`openssl rand -hex 32`) in Vercel Project Settings → Environment Variables.

### 6. `[P2 — Future Code Hardening]` Add Global Security Headers in `next.config.ts`
- **Location:** `next.config.ts:8-24`
- **Risk:** Currently `headers()` only configures `/sw.js`. App responses do not explicitly emit `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, or `Referrer-Policy: strict-origin-when-cross-origin`.
- **Recommendation:** Add a catch-all `source: "/(.*)"` header block in `next.config.ts` (deferred out of this branch to keep `next.config.ts` zero-conflict with sibling overnight work).

### 7. `[P2 — Future Code Hardening]` Prune `pinRateLimits` Map & Tighten ISO Date Checks in `validateOperation`
- **Location:** `src/lib/server/auth.ts:107-143` and `src/lib/server/sync-store.ts:212-310`
- **Details:**
  - `pinRateLimits` deletes expired entries only on lookup, so random spoofed IPs could grow the map slowly between cold starts.
  - `validateOperation` enforces `YYYY-MM-DD` regex on `upsert_pouch_settlement` and `pouchStartDate`, but only checks non-empty trimmed strings on `upsert_entry.date`, `upsert_udhari_order.date`, and `upsert_udhari_payment.date`.
- **Recommendation:** Add periodic stale-entry pruning to `pinRateLimits` and strict `YYYY-MM-DD` validation across all dated sync operations in a follow-up sync PR.

### 8. `[NIT]` Minor Hardening Notes
- **Trusting leftmost `x-forwarded-for` (`src/lib/server/auth.ts:96-105`):** Safe on Vercel (Vercel's edge overwrites `x-forwarded-for` with the client IP), but if ever self-hosted behind a non-stripping proxy, prefer the proxy-pinned `x-real-ip` / rightmost untrusted hop.
- **Unauthenticated backend metadata on `GET /api/auth/session` (`src/app/api/auth/session/route.ts:18-26`):** Returns `backend: "supabase" | "local"` and `misconfigured: true` before login so the PIN gate can render clear setup diagnostics; acceptable for a private app, though `misconfigured` reveals missing `APP_PIN`.
- **Stateless Bearer token revocation on `POST /api/auth/logout` (`src/app/api/auth/logout/route.ts:4-8`):** Clears the web cookie, while Android Bearer tokens remain valid until expiry (90 days) or `APP_PIN` rotation (documented in `SYNC_SETUP.md`).
