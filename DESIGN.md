# Design System — Rashmi Products (Daily Cash Tally)

## Visual World

- **Mode:** Operate (Warm Paper & Ink accounting ledger)
- **Lineage:** Tactile warm-paper daily cashbook paired with the two-column Indian *rojmel* (`जमा | नावे`) model, English-primary controls, and Mercury/Capy-caliber typographic and geometric restraint
- **Signature Architecture:** Warm alabaster `#F7F6F2` workspace canvas, `#F4F2EC` left sidebar (`232px`) with `#FFFFFF` bordered active primary nav pills and soft warm-wash contextual day rows, unboxed hairline-divided KPI strips anchored by a single hero numeral, crisp white ledger sheets (`#FFFFFF`) bounded by `#E6E2D9` hairlines with zero drop shadows, unified compound entry composers (`[ Party | ₹ Amount | + Add ]`), authentic *rojmel* bottom totals footers, and clean edge-docked slide-over drawers.

## Color System

All tokens live in [src/app/globals.css](file:///Users/yashsawant/Documents/Projects/rashmi-products/src/app/globals.css) and map through Tailwind v4 `@theme inline`.

| Role | Token | Value | Usage |
|---|---|---|---|
| Workspace Ground | `--background` | `#F7F6F2` | Warm alabaster paper canvas behind unboxed KPI strips & ledger sheets |
| Sidebar Ground | `--sidebar` | `#F4F2EC` | Warm stone left navigation rail |
| Card & Sheet Surface | `--card` | `#FFFFFF` | Ledger sheets, Udhari Khata, Monthly Statements, active primary nav, and drawers |
| Warm Highlight Surface | `--surface-warm` | `#FAF9F5` | Composer bands, *rojmel* totals footers, drawer summaries, and Cash Reconciliation footer |
| Primary Ink & Action | `--foreground` / `--primary` | `#191815` | Headings, metric figures, primary CTAs (`+ Add`, `Record Payment`, `Save Order`) |
| Body Row Ink | `--body-ink` | `#35332E` | Secondary labels, sidebar links, and table cells |
| Muted Label Ink | `--muted-foreground` | `#615D55` | ≥ 5.2:1 WCAG AA labels, captions, dates, notes, and column tags |
| Subtle Surface | `--muted` | `#EFEDE7` | Segmented toggle tracks and table headers |
| Hairline Border | `--border` | `#E6E2D9` | 1px dividers across sidebar, top bar, KPI strips, ledger sheets, and tables |
| Income Accent | `--income` / `--income-soft` | `#0F6A47` / `#E7F4EE` | `जमा` inflow figures, positive deltas, and settled Udhari payments |
| Udhari Credit Accent | `--udhari` / `--udhari-soft` | `#B45309` / `#FDF2DC` | Pending Udhari balances, credit badges, and daily credit footer |
| Expense / Shortfall Accent | `--expense` / `--expense-soft` | `#C02E4F` / `#FCECEF` | Shortfall closing cash, negative statement net, and delete hover |

## Typography & Numerals

- **Font Pairing:** `Inter` (`cv02`, `cv03`, `cv04`, `cv11`, `tnum` tabular numerals) + `Noto Sans Devanagari` configured in [src/app/layout.tsx](file:///Users/yashsawant/Documents/Projects/rashmi-products/src/app/layout.tsx)
- **Weight Restraint:** `400` normal for ledger rows, labels, and body copy; `500` medium for controls, headings, and hero numerals (`-0.02em` to `-0.025em` tracking); `600` reserved for section titles and totals.
- **Unified Currency Renderer ([CurrencyAmount.tsx](file:///Users/yashsawant/Documents/Projects/rashmi-products/src/components/CurrencyAmount.tsx)):** `en-IN` grouping with `tabular-nums` and true Unicode minus (`−`, U+2212). `variant="hero"` (28px–34px focal figures) renders a subtly scaled `0.68em` `opacity-75` `₹` prefix; `variant="default"` renders a crisp `0.9em` `opacity-85` `₹` everywhere else across KPIs, ledger rows, footers, sidebar, Udhari, statements, and drawers.
- **Devanagari Harmony:** `.marathi-cue` (`1.02em`, `font-normal`) aligns Marathi ledger cues (`रोख जमा`, `रोख खर्च`, `UPI जमा`, `UPI खर्च`) optically with Inter headers and footers.

## Geometry, Icons & Surface Discipline

- **Concentric Integer Radii:** `--radius-sm` / `--radius-md` = `6px` (inner segmented items inside `p-0.5`), `--radius-lg` = `8px` (inputs, buttons, sidebar pills, segmented tracks), `--radius-xl` = `12px` (ledger sheets & statement cards), `rounded-full` strictly for status badges & quick-pick chips.
- **Single-Declaration Elevation:** Crisp `1px` hairline border OR warm surface tint — zero drop shadows on bordered cards; warm `rgba(25,24,21,0.22)` drawer scrim without gray backdrop blur; single `2px` focus ring (`ring-foreground/15`).
- **Semantic Iconography (`strokeWidth={1.6}`):** 4 distinct tab icons — `BookOpen` (Daily Cashbook), `QrCode` (Online / UPI), `HandCoins` (Udhari), `BarChart3` (Statements).

## Layout & Component Conventions

- **Desktop (`1440×900`):** Fixed `232px` warm-stone sidebar ([AppSidebar.tsx](file:///Users/yashsawant/Documents/Projects/rashmi-products/src/components/AppSidebar.tsx)) + scrollable workspace containing `56px` `TopBar`, unboxed hairline-divided KPI strip (`CashMetricStrip` or `OnlineMetricStrip` with left-aligned hero numeral, aligned top-label baselines, and calm charcoal `Day net` with `↗`/`↘` indicator), and `LedgerWorkspace` (symmetric 50/50 *rojmel* columns with unified compound entry bars, exact right-edge numeric alignment via desktop hover-overlay actions, bottom `Total रोख जमा / रोख खर्च` footers, and subtle warm-amber `Credit given today` band shared across both Split and dual-column Table views).
- **Udhari Khata:** Unboxed 3-column KPI strip, `336px` customer roster (tonal warm selection + ink avatar, no one-sided border stripe) + accumulation statement (`Record Payment` single solid primary CTA, `Add Order` + `WhatsApp Bill`), and edge-docked `UdhariOrderSheet` with styled `CalendarDays` date popover and check-marked product tiles.
- **Mobile (`< 768px`):** Fixed 4-tab bottom navigation bar (`Cashbook`, `UPI`, `Udhari`, `Statements`) with tonal active icon pills, unboxed `TopBar` triggers (sync status dot shown only on cloud error/offline), scrollbar-free faded quick-pick chips, zero-clipping stacked cards for Udhari ledger and Statements `Daily Statement`, and `pb-24` bottom clearance.
- **Monthly Statements (`MonthlyStatementView.tsx` + `DayAuditSheet.tsx`):** `TopBar` (`Statements` / `Financial Statements` + status pill, `< Month >` stepper with 1-click Quick Handoff Presets, `CSV` export, `Print`) above period `h1` + `All Business | Cash | Online / UPI` channel scope switcher. Features unboxed 4-column hairline KPI strip, conditional Attention Strip, 2-column Treasury Row (itemized Cash Reconciliation waterfall + truthful `100% = Revenue` Allocation bar, clickable Settlement Rails, and Udhari Credit Pulse), `Daily Flow | Net Trend` cashflow chart with `Avg/day` benchmark and anchored day popover, symmetric Party & Category breakdowns with MoM deltas and share bars, audit-grade Daily Statement table (`Recorded | All | Exceptions`, honest grouped columns by scope, row click → `DayAuditSheet`), and `@media print` A4 letterhead + Handoff Sign-Off footer.
