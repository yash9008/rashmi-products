# Rashmi Products — Daily Cash, UPI & Udhari Ledger

A real-world business accounting web app built for a family food business, in daily use across web and an Android companion app.

- **Product Landing Page:** https://rashmi-products.vercel.app/landing
- **60-Second Demo:** https://youtu.be/NXh3HKYvYbI
- **Live App (Demo PIN: `0000`):** https://rashmi-products.vercel.app

## What It Does

- **Daily Cashbook (Rojmel):** Two-column Income (`जमा`) & Expenses (`खर्च`) ledger supporting Cash & UPI, item-wise billing, Marathi + English labels, and instant running totals.
- **Multi-User Cash Pouch Handoff:** Tracks who collected cash on each device and calculates end-of-day pouch handoffs.
- **Udhari (Credit) Ledger:** Per-customer credit orders, partial/order-linked payments, and 1-click itemized Marathi WhatsApp bills.
- **Pre-Orders:** Upcoming delivery queue, advance payments, and kitchen prep totals.
- **Monthly Statements:** Profit & Loss (Cash vs Earned incl. Udhari), Cash Reconciliation Bridge, party/product breakdowns, interactive charts, CSV export, and A4 print view.

## Tech Stack

- **Frontend:** Next.js 16, React 19, TypeScript, Tailwind CSS v4
- **Backend & Sync:** Supabase (row-level bidirectional sync, offline outbox queue, PIN auth) + local JSON fallback
- **Testing:** 176 unit tests (`tsx --test`) + Playwright visual regression suite

## Run Locally (Offline Demo Mode)

```bash
npm install
npm run dev
