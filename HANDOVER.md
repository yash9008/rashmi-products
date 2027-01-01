# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product, engineering & business state visible across sessions and weekly cross-project reviews.

## Done This Session (1 Jan) — Monthly Udhari, 2-Tier Rates & Dec 2026 Business Audit (`main`)
- **Live Data Cleanup & Software (`feature/monthly-udhari-and-tier-rates` → `main`):**
  - Soft-deleted stray `REGISTER TEST` (`₹111` UPI expense on `2026-12-01`) live; applied `supabase/monthly-udhari-and-tier-rates-migration.sql`.
  - Shipped Monthly-Billing Udhari (`ledger_settings.udhari_billing_cycles`, month-scoped Marathi WhatsApp bills with `शाखानिहाय:` branch subtotals), native `Cash | UPI | Udhari` mode in `Add Income` with 3-branch **Yojak Bhide** (`Maruti Mandir`, `Gokhale Naka`, `Congress Bhavan`) `Save & next`, and 2-tier `Shop` vs `Direct` product default rates (`products.direct_*_rate`).
- **December 2026 Business Audit & Jan 2027 Financial Reset (Business-Entity Model):**
  - Reconciled full Dec 2026 P&L: **₹4,43,855** real revenue (`₹3,41,725` collected + `₹42,130` logged pending Udhari + `~₹60,000` monthly shop) − **₹2,03,157** real expenses (`₹1,13,157` raw materials/utilities + `~₹90,000` Labour `₹2,750/d` & fixed Rent `₹6,000/mo`) = **₹2,40,698 true net profit (~54.2%)**.
  - Locked **Business-Entity boundary**: Mother's personal account/savings/MF stay 100% separate; business pays a fixed monthly salary (`₹75,000/mo`: `₹35k` household + `₹35k` SIP + `₹5k` buffer) and maintains a `₹1,00,000` working-capital floor + `₹30,000/mo` Equipment FD.
  - Completed **Jan 1 setup**: physically split intact Dec cash pouch (`₹1,87,040` → `₹10,000` Jan 1 Opening Cash in app, `~₹90k` set aside for Dec Labour & Rent, `~₹87k` to seed new Current Account), locked 2-tier Direct/Counter rates (`Telpoli Direct ₹65/pkt`), and scheduled regular Udhari bills for **15 Jan**.
  - Decided against Slice SFB for the Current Account (cash-heavy `~₹2.5L/mo` needs a nearby mainstream branch/CDM: HDFC/ICICI/Axis/SBI/BoB).
- **Verification:** `npm test` (`317/317`) and `npx tsc --noEmit` green.

## Current State & Bugs
- **Live (`origin/main` → Vercel):** Monthly-billing Udhari, native `Add Income` Udhari mode + 3-branch Yojak Bhide, and 2-tier `Shop`/`Direct` product default rates are live. Local `main` is ahead of `origin/main` by docs commits only.
- **Local-only untracked/unstaged files:** `design/`, `elyx.json`, `package-lock.json`.

## Exact Next Step
1. **Business (Fri, Jan 2):** 15-min local CA check (GST / Section 44AD for ~₹52L/yr turnover) + apply for mainstream **Rashmi Products Current Account** (with free Udyam Registration), then re-link GPay Business QR (and use QR photo for delivery GPay).
2. **Android Parity:** Port Monthly-billing Udhari, 3-branch Yojak Bhide native `Add Income`, 2-tier default rates, and Udhari Day Grouping to `rashmi-products-android`.
3. **Web (Optional before Jan Wk 1 Labour/Rent logging):** Add optional `accrual_month` (*"For month"*) on expenses.
