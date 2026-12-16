-- Rashmi Products — Hybrid Order-Linked + FIFO Udhari Payments (`orderId`)
-- Idempotent migration: safe to paste into the Supabase SQL Editor.
--
-- Run this ONCE on an existing deployment before the web/Android build that
-- writes `orderId` goes live. `supabase/schema.sql` already carries the same
-- column and index for fresh installs. The column is nullable on purpose:
-- null means a customer-level "on account" payment, while a value links the
-- payment to that Udhari order.
alter table public.udhari_payments
  add column if not exists order_id text;

create index if not exists idx_udhari_payments_order_id
  on public.udhari_payments (order_id);
