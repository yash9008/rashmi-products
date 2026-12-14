# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Next.js 16 (App Router) + Tailwind CSS v4 + `@base-ui/react` shadcn/ui + **Supabase (PostgreSQL)** row-level sync + Shared Business PIN auth, deployed on **Vercel** (`https://rashmi-products.vercel.app`), with automatic local `data/ledger.json` fallback when Supabase env vars are unset.

## Users

- **Primary operator (now):** Business owner's son, who handles daytime deliveries to local shops and returns home to his laptop in the evening to rapidly log all money received and expenses paid for that day.
- **Business owner & handoff recipient:** His mother, who normally maintains the daily ledger in a traditional two-column Marathi/Gujarati dated cashbook (`ज/જ` Income left, `ना/ઉ` Expenses right) and needs a clear combined summary covering the full 2–3 day period she is away.

## Product Purpose

Replace the paper daily cashbook for a 2–3 day trial while the mother is away, while laying a clean foundation for a larger-scale business operations platform later. Success means rapid evening entry on a laptop that preserves her exact left/right mental model, accurate separation between daily business performance and physical cash in hand, and an unambiguous multi-day period summary for handing back the full 2–3 days of accounts.

## Positioning

Built around the exact daily ritual of an Indian delivery business's two-column *rojmel* — Income on the left, Expenses on the right, distinct Today's Net vs Physical Cash in Hand, Cash Added float separated from business sales, Cash/UPI split tracking, autocomplete for repeat wholesale shop buyers, and multi-day handoff reconciliation — rather than generic personal expense trackers or bloated accounting software.

## Operating Context

- **Business type:** Local delivery/supply business serving sweet shops and retail corners. Confirmed recurring income parties include **Anand Sweets** (`आनंद`), **Suruchi Sweets** (`सुरुची`), and **Hanuman Corner**.
- **Payment channel reality:** Regular/fixed wholesale shops pay strictly in **Cash (`रोख`)**; **GPay/UPI income** comes from ordinary walk-in customers (logged cleanly without per-shop tagging). **Udhari (`उधारी`)** settlements can arrive in **either Cash or GPay/UPI**.
- **Devices & anti-forgetting rules:** Mother uses **Android** (native Android app in `/Users/yashsawant/Documents/Projects/rashmi-products-android` synced to Vercel + Supabase via Bearer PIN auth and Room offline outbox; Phase 2 adds 2-tap fixed shop/expense buttons, home-screen widget, and evening close-day reminder — **no unreliable Android `NotificationListenerService` GPay scraping**); son uses **iPhone + Mac laptop** (`https://rashmi-products.vercel.app`, unlocked once per 90 days via Shared Business PIN, no iOS native app needed).
- **Entry ritual:** Deliveries and cash collections happen on the road during the day; full-day entry happens in one focused laptop session at home in the evening (and eventually real-time 2-tap mobile entry synced across both devices).
- **Accounting rules (mid-size cashbook standard):**
  - **Daily Cashbook vs Online / UPI Split:** **Daily Cashbook** (`रोख जमा | रोख खर्च`) tracks strictly **physical Cash** with Pure Cash `Today's net` (`Cash In − Cash Out`) so every figure matches the cash box. **Online / UPI is a `mode` on each entry (`mode: "upi"`), not a navigation destination.** It is entered through the **Online entry sheet** — opened from the `TopBar` `Landmark` chip, the Cashbook's date-aware `Online today · In ₹x · Out ₹y` line, or `Alt+2` — or inline through the composer in the register itself (which opens no sheet and writes straight to the selected day), all of which **default to** the day you are viewing (the sheet states that day and lets you change it, warning when it falls outside the month on screen) and never count as cash. It is **read** in `Monthly Statements → Bank / Online`, where a day strip sits above the real `LedgerWorkspace` scoped to `upi` (full edit / delete / day-scoped search; expense quick-picks only — income quick-picks are deliberately empty because walk-in GPay has no shop behind it, unlike the Cashbook's fixed cash shops). **Monthly Statements** combines both Cash and Online/UPI for total business P&L.
  - **2-Place Cash System (Closing Cash + Month-End Rent & Labour):** Default `cashBoxMode` is `"continuous"` (carrying Closing Cash continuously across months: `Opening + Cash In − Cash Out + Float − Deposited`). **Rent (`भाडे`)** and **Labour (`मजुरी`)** are entered directly as normal expenses at month-end rather than using a daily virtual pouch.
  - **Drawer Adjustments & Deposit to Bank / Safe:** Opening Cash overrides, Pocket/Bank float (`Cash Added`), and `Deposit to Bank / Safe` (`Bank / Safe`, `Owner Draw`, `Reimburse Me`, defaulting to `Bank / Safe`) live cleanly under `Opening cash` / `Adjust` and the quick `Deposit to Bank/Safe` link under Closing Cash. Historical unnamed entries display as **Walk-in Cash** / **Walk-in UPI** (and **Unnamed Expense** / **Unnamed UPI Expense**; new entries must carry a name), and Monthly Statements display a dedicated **Bank / UPI net** line.
- **Handoff & Review ritual:** No single-day summary button on the daily sheet. Instead, **Monthly Statements** (`Statements` tab) track fixed calendar-month performance (`1st → end of month`) with Profit & Loss, Month-over-Month (MoM) comparisons, Cash Reconciliation Bridge, Daily Cashflow visual, and a collapsible Custom Date Range inside the period picker when a multi-day handoff is needed. Internal monthly statements use **Print** (no WhatsApp summary needed since mother and son share synced data).
- **Language & currency:** Indian Rupees (`₹`, Indian digit grouping e.g. `12,640`). English-primary chrome and product tiles, with familiar `जमा` / `नावे` ledger cues and full English + Marathi/Devanagari input support.

## Capabilities and Constraints

- Two-column daily ledger: Income (`जमा`) on the left, Expenses (`नावे`) on the right, matching the physical cashbook layout.
- Autocomplete / quick-pick for recurring income parties (pre-seeded with Anand Sweets, Suruchi Sweets, Hanuman Corner, and learning newly added names, plus a 1-tap **`Counter`** chip for generic direct buyers) and helpful autocomplete for recurring expenses; **a non-empty name is required on new/edited Cashbook and Online/UPI entries (income and expense)** — historical unnamed rows keep their `Walk-in Cash` / `Walk-in UPI` / `Unnamed Expense` labels.
- **Wholesale (`Shop`) vs. Direct (`Direct`) income channels:** every income party resolves to `wholesale` (shops/hotels/caterers at wholesale rates; UI label **`Shop`**) or `direct` (counter/retail buyers at retail rates; UI label **`Direct`**). Resolution precedence: explicit user override (`partyChannels`, keyed by normalized party name, synced via `update_settings`, backward-compatible with older Android clients that omit the field) → pre-seeded shops (Anand Sweets, Suruchi Sweets, Hanuman Corner, Mai, Tatke, Carnival, Hotel Samarth; `समर्थ` deliberately NOT seeded — separate oil/maida supplier) or any Udhari customer (**defaults `Shop`**) → `Direct`; synthetic `Walk-in Cash` / `Walk-in UPI` stay locked `Direct`. A compact `Shop | Direct` segmented toggle sits in the Income composers (Cashbook, Online/UPI sheet, Bank/Online register — new parties default `Direct`) and the Udhari order sheet (new customers default `Shop`); tappable `Shop`/`Direct` badges on Cashbook income rows, Udhari customer cards, and Statements income-by-party rows flip the party everywhere at once. Monthly Statements show a **Wholesale vs Direct split strip** plus local `All | Wholesale | Direct` filter pills (view-only — never mutate accounting totals; pills hidden in Print, badges print as static text), and the Cashbook income column carries a `Shops ₹X · Direct ₹Y` day split sub-line.
- **Central reconciliation & Deposit to Bank / Safe:** Tracks Opening Cash, Cash Added (Pocket/Bank), Deposit to Bank / Safe (`cashDeposited`), Today's Pure Cash Net (`Cash In − Cash Out`), and continuous Book Closing Cash (`Opening + Cash In − Cash Out + Float − Deposited`).
- **Monthly Statements (`Statements` tab):** Fixed calendar-month financial statements (`YYYY-MM`) with Profit & Loss — cash-basis **Net Profit** (Udhari counts when collected) beside accrual-basis **Earned Profit (incl. Udhari)** = Net Profit − linked Udhari collected in period + Udhari billed in period (All Business scope, shown only when the period has Udhari activity; also in CSV/Print with its own margin) + same-period MTD Month-over-Month comparisons, Cash Reconciliation Bridge (including count variances, month resets, Bank/UPI net, and pocket reimbursement due), Monthly Udhari summary with historical `asOfDate` pending balances, 3-mode Daily Flow / Cumulative Profit / Daily Net chart (Avg/active-day benchmark, capped-spike hatch with excess-over-cap callout, amber Udhari-billed diamond lane), case-insensitive party/category breakdowns, Day-by-Day Statement table, Custom Date Range support inside the period picker, and clean A4 Print output.
- **Products Catalog:** Core 4 products seeded out of the box — **Puranpoli (`पुरणपोळी`)**, **Telpoli (`तेलपोळी`)**, and **Theple (`थेपले`)** sold primarily by packet (`2 pcs/pkt`, switchable to pieces), plus **Ukdiche Modak (`उकडीचे मोदक`)** sold strictly by piece (`pc` only); extensible with custom products and automatic per-customer rate memory.
- **Udhari (`उधारी`) Credit Workflow:** Shared `UdhariOrderSheet` drawer (`460px` slide-over, triggered from either Daily Cashbook or `Udhari` tab) for non-cash credit orders without inflating daily Cash in Hand; per-customer accumulation in the dedicated **`Udhari`** tab; 1-click itemized **WhatsApp Bill** (`Current Unpaid` vs `Full History`, Copy + `wa.me` share, including prior advance credit lines) for customers; inline overpayment advance confirmation; Cashbook double-count guard when typing a customer with pending Udhari; recording full or partial payments (`Cash` or `UPI`) atomically imports a linked income entry (badged `Udhari`, with locked party name in Cashbook edits) into that day's Cashbook and updates remaining balance / `Paid`.
- Keyboard-first desktop/laptop entry flow (rapid Tab/Enter entry without constant mouse switching), cleanly responsive for future mobile expansion, with inline confirmation + Undo guards on ledger resets/wipes and sync-conflict warnings.
- **Business name:** **Rashmi Products** (product module: *Daily Cash Tally*). Live on **Vercel + Supabase** (`https://rashmi-products.vercel.app`) with row-level bidirectional sync across Mac, iPhone, and Android, Shared Business PIN auth, offline outbox queuing, and `data/ledger.json` local fallback.

## Evidence on Hand

- Real handwritten cashbook photo for Saturday, 28-11-2026 (`/Users/yashsawant/.gemini/antigravity/brain/51f406b5-8618-486f-aad4-3f84c47d80f8/.user_uploaded/media_1795939936961_186750d8.jpg`):
  - Left (`ज/જ` Income, total ₹6,575): `दादा` ₹1,080; `समर्थ` ₹200; `आनंद` ₹880; unnamed ₹3,540; `सुरुची` ₹675; unnamed ₹200.
  - Right (`ना/ઉ` Expenses, total ₹12,640): `डाल` ₹240; `वाटपा` ₹400; `समर्थ` ₹7,500; `भाडे` ₹1,300; `मजुरी` ₹3,000; + ₹100 + ₹100.
- Real handwritten **Book 2** (18-day monthly master register, `1-11` to `18-11`, `/Users/yashsawant/.gemini/antigravity/brain/a677a5bc-a350-413b-ab74-3f84c47d80f8/.user_uploaded/media_1796182308690_ffbd4b3f.jpg`):
  - Combines itemized `उधारी` credit orders (Khedekar, Shahane, Salvi, Arekar Kaka, Tanvi Caterers, Jogeshwari), daily cash rollup (`रोख जमा`, `रोख खर्च`, standalone daily net `शिल्लक`), separate GPay columns (`जि पे जमा`, `जि पे खर्च` — unnamed walk-in amounts), and a **`भिडे` multi-branch packet dispatch tally** (`मारुती मंदिर`, `गोखले नाका`, 3rd outlet × `पु.पो.` / `ते.पो.`) — Phase 2 roadmap reference.

## Product Principles

1. **Mirror the cashbook's mental model:** Income always left, Expenses always right; anyone who reads the paper diary understands the screen immediately.
2. **Built for evening laptop speed:** Keyboard-driven entry and instant client autocomplete make logging an entire day of deliveries effortless.
3. **Honest cash reconciliation:** Keep Today's Net separate from Physical Cash in Hand, separate Cash Added from Income, and separate Cash from UPI.
4. **Monthly statement clarity:** Keep the daily sheet focused on entry and today's balance; put full-month P&L, MoM comparison, Cash Bridge, and Print output in the dedicated **Monthly Statements** view (with Custom Range tucked inside the period picker).
5. **High-trust financial clarity:** Tabular aligned INR figures, clear undo/edit safety, and clean modular structure ready to scale into a full business platform.
