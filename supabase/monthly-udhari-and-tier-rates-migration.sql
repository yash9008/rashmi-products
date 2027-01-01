-- Rashmi Products — Monthly-billing Udhari shops + 2-tier (Shop vs Direct) default product rates
-- Idempotent migration: safe to paste into the Supabase SQL Editor.
--
-- Run this ONCE on an existing deployment before the web build that writes
-- `udhariBillingCycles` and `direct*Rate` goes live. `supabase/schema.sql`
-- already carries the same statements for fresh installs.

-- 1. Per-customer Udhari billing cycle map (keyed by lower(trim(customer))).
--    Explicitly an object (`{}`) when no customer is monthly-billed, so older
--    Android clients that omit the field never wipe stored cycles.
alter table public.ledger_settings
  add column if not exists udhari_billing_cycles jsonb not null default '{}'::jsonb;

-- 2. Optional Direct (Counter / retail) catalog default rates alongside the
--    existing Wholesale (Shop) `default_*_rate` columns (which stay untouched).
alter table public.products
  add column if not exists direct_packet_rate numeric(12,2) check (direct_packet_rate is null or direct_packet_rate >= 0);

alter table public.products
  add column if not exists direct_piece_rate numeric(12,2) check (direct_piece_rate is null or direct_piece_rate >= 0);

alter table public.products
  add column if not exists direct_kg_rate numeric(12,2) check (direct_kg_rate is null or direct_kg_rate >= 0);

notify pgrst, 'reload schema';
