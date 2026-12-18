<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Session Start

- Before planning or implementing, read `HANDOVER.md` and `PRODUCT.md` first (and `DESIGN.md` before UI work) so confirmed business constraints and locked decisions carry across sessions.

## Git & Update Rules

- Never commit `.env` files, secrets, `node_modules/`, or `/data/ledger.json`.
- For any new feature or risky refactor: switch to `main`, create a new branch (`feature/<short-name>`), and work there.
- Never merge into `main` or push to GitHub without user confirmation.
- When the user says **"merge"**, first run the `"update"` doc-sync step (unless the user says `"just merge"` / `"merge without docs"`, or the docs were already updated for the current work: verify build/tests if not already verified on the latest code, check off `PLAN.md`, refresh `HANDOVER.md`, touch `AGENTS.md`/`DESIGN.md`/`PRODUCT.md` only if decisions changed, and commit on the branch). Then merge into `main` **and push `main` to `origin`** — local-only merges don't count, because the live Vercel site must reflect the change and be accessible anywhere. After pushing, verify the remote head matches local `main`.
  - **Supabase migrations on `"merge"`:** If the merged work adds or updates a `supabase/*.sql` migration and the `supabase` MCP is available, **auto-apply strictly additive, idempotent migrations** (`ADD COLUMN IF NOT EXISTS`, `CREATE TABLE/INDEX IF NOT EXISTS`, `notify pgrst, 'reload schema'`) and verify the columns exist. **Never auto-run destructive SQL** (`DROP`, `DELETE`, `TRUNCATE`, or altering/renaming existing columns) — stop and ask for explicit user confirmation first.
- When the user says `"update"`:
  - Run build/tests to verify nothing is broken.
  - Check off completed milestones in `PLAN.md`.
  - Overwrite `HANDOVER.md` (`<60 lines`) with: Done this session, Current state/bugs, Exact next step.
  - Only edit `AGENTS.md`, `DESIGN.md`, or `PRODUCT.md` if a rule, UI decision, or business/workflow decision actually changed.
  - Commit all changes on the current branch with a clear message.

## Multi-Model Workflow (Rashmi Products)

- **Default loop:** Use the global **2-model loop**: **DeepSeek V4.1 Flash (`high`)** builds & tests → **Neon (`medium`)** audits as risk-gated Judge. (For fuzzy product/architecture ideas, start in Neon `medium` to write the spec first, then hand it to DeepSeek.)
- **Neon Judge triggers (mandatory):** Invoke Neon (`antigravity`/`gemini-4-neon`, `medium`) whenever a diff touches **money/ledger math, Udhari settlements, Cash+UPI rounding, offline sync, auth, or schema** — or when the user explicitly asks Neon to audit UI/design.
- **Governing docs for Judge packets:** Include `PRODUCT.md` (and `DESIGN.md` for UI reviews) plus the touched sync/schema files (1–3) and new tests.
- **Adversarial test examples:** Always test real failure modes such as partial Udhari settlement payoff, duplicate offline-sync replay, and Cash+UPI rounding edge cases.

