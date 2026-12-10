# Design System — Rashmi Products (Daily Cash Tally)

## Visual World

- **Mode:** Operate (Zoho Books–inspired Accounting Ledger, Light & persisted Dark Mode on Web; Android retains Warm Paper & Ink until ported)
- **Lineage:** Crisp enterprise accounting ledger (Zoho Books / Tally clarity) paired with the two-column Indian *rojmel* (`जमा | नावे`) mental model and English-primary controls
- **Signature Architecture:** Deep slate-navy left sidebar (`#1E2430` light / `#0B1018` dark, `232px`) with Zoho Blue active primary nav pills, crisp `#FFFFFF` (`#1C2536` dark) `56px` top bar, cool `#F4F6F9` (`#0F141D` dark) workspace canvas, structured semantic-accent KPI summary cards (`@utility metric-card` / `metric-label`), crisp `#FFFFFF` (`#161D29` dark) ledger sheets with `#F8FAFC` (`#1C2536` dark) header/footer bands, persisted `"rashmi-theme"` Dark Mode with zero-FOUC `<head>` script, and light-forced `@media print` A4 statements.

## Color System

All tokens live in [src/app/globals.css](file:///Users/yashsawant/Documents/Projects/rashmi-products/src/app/globals.css) and map through Tailwind v4 `@theme inline` (with `@custom-variant dark (&:where(.dark, .dark *))`).

| Role | Token | Light | Dark | Usage |
|---|---|---|---|---|
| Workspace Ground | `--background` | `#F4F6F9` | `#0F141D` | Cool accounting workspace canvas & dark segmented tracks |
| Sidebar Ground | `--sidebar` | `#1E2430` | `#0B1018` | Deep slate-navy left navigation rail |
| Card & Sheet Surface | `--card` | `#FFFFFF` | `#161D29` | KPI cards, ledger sheets, Udhari Khata, Statements, drawers |
| Header / Band Surface | `--surface-warm` | `#F8FAFC` | `#1C2536` | Table/section headers, *rojmel* footers, dark sticky chrome |
| Primary Ink | `--foreground` | `#0F172A` | `#F1F5F9` | Headings, metric figures, primary text |
| Primary Action | `--primary` / `--primary-foreground` | `#2563EB` / `#FFFFFF` | `#60A5FA` / `#0B1220` | Primary CTAs, active nav pills, focus accents |
| Primary Soft Tint | `--primary-soft` / `--primary-soft-border` | `#EFF6FF` / `#BFDBFE` | `#122044` / `#1E3A8A` | Active rows, selected chips, mobile active tab pill |
| Body Row Ink | `--body-ink` | `#334155` | `#CBD5E1` | Secondary labels, outline button text, table cells |
| Muted Label Ink | `--muted-foreground` | `#475569` | `#94A3B8` | WCAG AA labels, captions, dates, column headers |
| Subtle Surface | `--muted` | `#F1F5F9` | `#1E293B` | Segmented toggle tracks (light) and subtle chips |
| Hairline / Input Border | `--border` / `--input` | `#E2E8F0` / `#7C8EA6` | `#263244` / `#64748B` | 1px dividers and WCAG 3:1 input/outline borders |
| Income Accent | `--income` / `--income-soft` | `#047857` / `#ECFDF5` | `#34D399` / `#0D2E26` | `जमा` inflow figures, positive deltas, settled Udhari |
| Udhari Credit Accent | `--udhari` / `--udhari-soft` | `#B45309` / `#FFFBEB` | `#FBBF24` / `#352711` | Pending Udhari balances, credit badges, daily credit band |
| Expense / Shortfall | `--expense` / `--expense-soft` | `#B91C1C` / `#FEF2F2` | `#F87171` / `#3B181E` | Outflow totals, shortfalls, negative statement net |

## Typography & Numerals

- **Font Pairing:** `Inter` (`cv02`, `cv03`, `cv04`, `cv11`, `tnum` tabular numerals) + `Noto Sans Devanagari` configured in [src/app/layout.tsx](file:///Users/yashsawant/Documents/Projects/rashmi-products/src/app/layout.tsx)
- **Weight Restraint:** `400` normal for ledger rows, labels, and body copy; `500` medium for controls, headings, and hero numerals (`-0.02em` to `-0.025em` tracking); `600` reserved for section titles and totals.
- **Unified Currency Renderer ([CurrencyAmount.tsx](file:///Users/yashsawant/Documents/Projects/rashmi-products/src/components/CurrencyAmount.tsx)):** `en-IN` grouping with `tabular-nums` and true Unicode minus (`−`, U+2212). `variant="hero"` (28px–34px focal figures) renders a subtly scaled `0.68em` `opacity-75` `₹` prefix; `variant="default"` renders a crisp `0.9em` `opacity-85` `₹` everywhere else across KPIs, ledger rows, footers, sidebar, Udhari, statements, and drawers.
- **Devanagari Harmony:** `.marathi-cue` (`1.02em`, `font-normal`) aligns Marathi ledger cues (`रोख जमा`, `रोख खर्च`, `UPI जमा`, `UPI खर्च`) optically with Inter headers and footers.

## Geometry, Icons & Surface Discipline

- **Concentric Integer Radii:** `--radius-sm` / `--radius-md` = `6px` (inner segmented items inside `p-0.5`), `--radius-lg` = `8px` (inputs, buttons, sidebar pills, segmented tracks), `--radius-xl` = `12px` (ledger sheets & statement cards), `rounded-full` strictly for status badges & quick-pick chips.
- **Single-Declaration Elevation:** Crisp `1px` hairline border OR warm surface tint. No drop shadows on cards — the only permitted lift is the shared hairline shadow (`rgba(15,23,42,0.04)` on the ledger sheet and raised title bands, `0.06`/`0.08` on pressed segmented-control items); `@utility metric-card` stays flat. Sheet scrim: `bg-slate-950/45` light, `dark:bg-black/75`; no gray backdrop blur; single `2px` focus ring (`ring-foreground/15`).
- **Semantic Iconography (`strokeWidth={1.6}`):** 3 nav tab icons — `BookOpen` (Daily Cashbook), `HandCoins` (Udhari), `BarChart3` (Statements) — plus `Landmark` (bank) for the **Online entry action** in the `TopBar`. `QrCode` is no longer a nav tab and must not be used for "record a bank payment" (it reads as "scan to pay").

## Layout & Component Conventions

- **Desktop (`1440×900`):** Fixed `232px` warm-stone sidebar ([AppSidebar.tsx](file:///Users/yashsawant/Documents/Projects/rashmi-products/src/components/AppSidebar.tsx)) + scrollable workspace containing `56px` `TopBar`, unboxed hairline-divided KPI row (separate bordered `metric-card`s with gaps, each with a 3px semantic accent edge, `CashMetricStrip`, with a quiet date-aware `Online today · In ₹x · Out ₹y` line beneath it (`No online entries yet — add one` at zero, always carrying an add-entry affordance and `aria-label="Add online / bank entry"`) and a `View register →` link), and `LedgerWorkspace` (symmetric 50/50 *rojmel* columns with unified compound entry bars, exact right-edge numeric alignment via desktop hover-overlay actions, bottom `Total रोख जमा / रोख खर्च` footers, and subtle warm-amber `Credit given today` band shared across both Split and dual-column Table views).
- **Udhari Khata:** Unboxed 3-column KPI strip, `336px` customer roster (tonal warm selection + ink avatar, no one-sided border stripe) + accumulation statement (`Record Payment` single solid primary CTA, `Add Order` + `WhatsApp Bill`), and edge-docked `UdhariOrderSheet` with styled `CalendarDays` date popover and check-marked product tiles.
- **Mobile (`< 768px`):** Fixed **3-tab** bottom navigation bar (`Cashbook`, `Udhari`, `Statements`) with tonal active icon pills, unboxed `TopBar` triggers (sync status dot shown only on cloud error/offline; on the **Daily Cashbook** the Online entry chip drops out below `380px`, where the rail is the mobile entry point, while on `Udhari` and `Statements` the chip stays at every width, collapsing to a `+ Landmark` glyph pair below `sm`), scrollbar-free faded quick-pick chips, zero-clipping stacked cards for Udhari ledger and Statements `Daily Statement`, and `pb-24` bottom clearance.
- **Monthly Statements (`MonthlyStatementView.tsx` + `DayAuditSheet.tsx`):** `TopBar` (`Statements` / `Financial Statements` + status pill, `< Month >` stepper with 1-click Quick Handoff Presets, `CSV` export, `Print` — both hidden on the `Bank / Online` sub-tab) above period `h1` + `All Business | Cash | Online / UPI` channel scope switcher (hidden on the `Bank / Online` sub-tab, where the register is month-wide and ignores channel scope, and where `scope` is forced to `All` so the body and the printed appendix cannot contradict each other), and a right-aligned `Statement | Bank / Online` pill pair in the title card. The `Bank / Online` register is a **day strip** (one chip per day carrying UPI entries with its signed day net; every such day is shown and the row wraps rather than truncating — there is deliberately no overflow chip; most-recent selected, filled `--primary` so the selection is unmistakable) above the real `LedgerWorkspace` with `fixedMode="upi"` for the selected day, so edit / delete / search / quick-picks / Udhari badges come from the same component as the Cashbook. It is `no-print`; the statement subtree stays mounted (`hidden print:block`) so printing always yields the A4 letterhead, and a print-only `ONLINE / UPI REGISTER` appendix lists that period's online rows (date · party · note · signed amount) with `In / Out / Net` subtotals so the paper is hand-checkable. Features unboxed 4-column hairline KPI strip, conditional Attention Strip, 2-column Treasury Row (itemized Cash Reconciliation waterfall + truthful `100% = Revenue` Allocation bar, clickable Settlement Rails, and Udhari Credit Pulse), `Daily Flow | Net Trend` cashflow chart with `Avg/day` benchmark and anchored day popover, symmetric Party & Category breakdowns with MoM deltas and share bars, audit-grade Daily Statement table (`Recorded | All | Exceptions`, honest grouped columns by scope, row click → `DayAuditSheet`), and `@media print` A4 letterhead + Handoff Sign-Off footer.
