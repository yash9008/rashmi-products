<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Session & "update" Rollover Protocol

- **On session start (when planning or implementing):** Read `HANDOVER.md` and `PRODUCT.md` first (and `DESIGN.md` before UI work) so confirmed business constraints and locked technical decisions carry across fresh sessions automatically.
- **When the user says `"update"`:** Inspect the current conversation and `git status` / `git diff`, then update the appropriate files in one consolidated pass without asking which file to edit:
  - `PRODUCT.md` — newly confirmed business rules, payment/device realities, product workflows, and capabilities/constraints.
  - `DESIGN.md` — only if visual tokens, typography, layout rules, or UI component conventions changed.
  - `HANDOVER.md` — `Current State` (what was shipped & verified), `Locked Decisions` (architectural choices future sessions must follow), and `Next Focus`.
  - `PLAN.md` — check off completed milestones and keep upcoming release / Phase 2 items current.
- **Milestone commits:** When a verified milestone is ready, create a clean `git commit` (always keeping `/data/ledger.json` and `.env*` ignored per `.gitignore`).
