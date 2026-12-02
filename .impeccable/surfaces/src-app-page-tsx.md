---
version: 1
slug: "src-app-page-tsx"
primary_target: "src/app/page.tsx"
related_targets: []
---

# Surface Brief — Daily Cash Tally (`src/app/page.tsx`)

- **Mode:** Operate
- **Audience & Job:** Business owner's son logging evening delivery income and expenses on his laptop, plus multi-day cash handoff to his mother.
- **Primary Task:** Rapidly log Income (`जमा`) and Expenses (`नावे`) with optional notes, reconcile Opening Cash, Pocket Float, Cash Deposited, and Nightly Cash Count in a slide-over drawer, switch between Split and Unified Table views, and export the combined 2–3 day Trip Summary.
- **Constraints:** No single-day summary button; support English + Marathi/Devanagari with aligned `tabular-nums` INR formatting; preserve exact left-Income / right-Expense mental model in Split view.

## Direction contract

THESIS: Warm Paper & Ink accounting clarity applied to a two-column *rojmel* — warm `#F7F6F2` paper canvas, `#F1EFE9` sidebar, crisp `#FFFFFF` ledger cards, top-of-column quick-add, and a shared `UdhariOrderSheet` drawer.
OWN-WORLD: `#F7F6F2` paper canvas, `#F1EFE9` sidebar, `#FFFFFF` cards and sheets, `#1C1B18` primary ink, `#383631` body ink, `#6E6A62` muted labels, `#E5E2DA` hairlines, `#116B48` inflows, `#B45309` pending Udhari credit, and `#BE3455` shortfall/destructive states, set in `Inter` + `Noto Sans Devanagari`.
STORY: The user lands in a calm, tactile ledger workspace, searches or switches days, sees Opening, Income, Expenses, Net, and Closing Cash in one crisp card, logs entries right at the top of Income/Expenses, opens the shared Udhari Order drawer or Reconcile drawer when needed, and hands off via Trip Summary.
FIRST VIEWPORT: Warm-stone `232px` sidebar beside a `56px` top search/date/reconcile bar, crisp white summary card, slim filter/view bar, and full-width 50/50 Split Ledger with top-mounted entry composers above the `900px` fold.
FORM: Warm Paper & Ink with English-primary chrome and product chips, as requested by the user.
FINISH: unreviewed and undocumented is unfinished; this build ends with lint/build pass, Impeccable detector check, visual screenshot verification, and updated DESIGN.md.
