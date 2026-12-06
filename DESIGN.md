# Design System — Rashmi Products (Daily Cash Tally)

## Visual World

- **Mode:** Operate (Warm Paper & Ink accounting ledger)
- **Lineage:** Tactile warm-paper daily cashbook paired with the two-column Indian *rojmel* (`जमा | नावे`) model and English-primary controls
- **Signature Architecture:** Warm alabaster `#F7F6F2` workspace canvas, `#F1EFE9` left sidebar (`232px`) with crisp `#FFFFFF` elevated active pills, white rounded ledger sheets (`#FFFFFF`) bounded by `#E5E2DA` hairlines, charcoal ink (`#1C1B18`) primary actions, top-of-column quick-add composers, and a shared `UdhariOrderSheet` slide-over drawer.

## Color System

All tokens live in [src/app/globals.css](file:///Users/yashsawant/Documents/Projects/rashmi-products/src/app/globals.css) and map through Tailwind v4 `@theme inline`.

| Role | Token | Value | Usage |
|---|---|---|---|
| Workspace Ground | `--background` | `#F7F6F2` | Warm alabaster paper canvas behind summary & ledger cards |
| Sidebar Ground | `--sidebar` | `#F1EFE9` | Warm stone left navigation rail |
| Card & Sheet Surface | `--card` | `#FFFFFF` | Metric strips, ledger columns, Udhari Khata, Monthly Statements, and drawers |
| Warm Highlight Surface | `--surface-warm` | `#FAF9F5` | Hero terminal KPI cells, PouchBar, composer bands, and Cash Reconciliation footer |
| Primary Ink & Action | `--foreground` / `--primary` | `#1C1B18` | Headings, metric figures, primary buttons, and active selection |
| Body Row Ink | `--body-ink` | `#383631` | Ledger party names, sidebar labels, and table cells |
| Muted Label Ink | `--muted-foreground` | `#6E6A62` | Secondary descriptions, dates, notes, and column tags |
| Subtle Surface | `--muted` | `#EFECE5` | Segmented toggle tracks, table headers, and composer bands |
| Hairline Border | `--border` | `#E5E2DA` | 1px dividers across sidebar, top bar, cards, and tables |
| Income Accent | `--income` / `--income-soft` | `#116B48` / `#E9F5EF` | `जमा` inflow figures, dots, and settled Udhari payments |
| Udhari Credit Accent | `--udhari` / `--udhari-soft` | `#B45309` / `#FEF3C7` | Pending Udhari balances, credit badges, and daily credit footer |
| Expense / Shortfall Accent | `--expense` / `--expense-soft` | `#BE3455` / `#FDEEF1` | Negative daily net, shortfall `!` indicator, and delete hover |

## Typography

- **Font Pairing:** `Inter` (with `cv02`, `cv03`, `cv04`, `cv11` OpenType features and `-apple-system` Mac fallback) + `Noto Sans Devanagari` configured in [src/app/layout.tsx](file:///Users/yashsawant/Documents/Projects/rashmi-products/src/app/layout.tsx)
- **Language Hierarchy:** English primary across navigation, product tiles, and action controls; Marathi (`जमा`, `नावे`, optional product secondary names) preserved cleanly where helpful.
- **Numerals:** `tabular-nums` (`.num-tabular`) across all INR figures (`en-IN` grouping), counts, and percentages; native browser number spinners are suppressed globally.
- **Weights:** Refined `500–600` semibold weights for metrics and headers with tight `-0.015em` to `-0.02em` tracking; `13px` body rows.

## Layout & Component Conventions

- **Desktop (`1440×900`):** Fixed `232px` warm-stone sidebar ([AppSidebar.tsx](file:///Users/yashsawant/Documents/Projects/rashmi-products/src/components/AppSidebar.tsx)) with 4 elevated-pill primary views (`Daily Cashbook` `Alt+1`, `Online / UPI` `Alt+2`, `Udhari` `Alt+3`, `Statements` `Alt+4`) and contextual day list (`Cashbook Days` / `Online / UPI Days` with dot+tint selection on Daily & Online tabs only) + `lg:h-screen` scrollable workspace containing `TopBar` (`56px` across all 4 tabs), summary strip (`CashMetricStrip` or `OnlineMetricStrip` with hero-scale terminal cells on `--surface-warm` and uniform caption baselines + header `Split | Table` switcher), slim `PouchBar`, and `LedgerWorkspace` (symmetric 50/50 *rojmel* columns with aligned 2-row composers and full-width `Credit given today` band).
- **Udhari Khata:** Header `Products` + `+ New Udhari` opening `UdhariOrderSheet` (right-side drawer with 2-column English-primary product tiles, unit switcher, and `Qty × Rate = Total` calculator + `Save & Add Another`), single centered empty state when empty, and 2-pane customer roster (left-accent selection) + statement with `Record Payment` primary CTA and `WhatsApp Bill` popover when populated.
- **Mobile (`< 768px`):** Sidebar collapses into a left-side `Sheet` triggered from `TopBar`; collapsible search icon frees TopBar space; `CashMetricStrip` / `OnlineMetricStrip` use a 2-tier hero + micro-grid; `PouchBar` stacks into 3 clean rows; `LedgerWorkspace` uses 1-tap `Income | Expenses | Table` tabs with scrollbar-free faded quick-pick chips; `Statements` uses a 2-row TopBar (`Financial Statements MTD` + `Print`, with full-width `< Month >` stepper below).
- **Monthly Statements (`MonthlyStatementView.tsx`):** `Statements` tab (`Alt+4`) uses the persistent `TopBar` (`Financial Statements` status badge, `< Month >` stepper, Period Picker with collapsible Custom Date Range, and `Print`) above an on-page `Monthly Statement` header. Displays a 2-part Executive Summary (Net Profit with proportional Inflow/Outflow bar, Operating vs Pouch bridge, and MoM comparison + Cash Reconciliation Bridge with `--surface-warm` secondary balances footer), a calm Daily Cashflow bar chart with dedicated left Y-axis gutter and dashed ledger gridlines, ranked Party & Category breakdowns, and a Day-by-Day Statement table.
- **Browser Surfaces & Print:** Ink-tinted `::selection` (`#1C1B181A`), `caret-color: #1C1B18`, `:focus-visible`, warm stone scrollbar (`#D6D2C9`), and `@media print` A4 formatting on Monthly Statements.
