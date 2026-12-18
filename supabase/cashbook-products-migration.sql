-- Rashmi Products (Rojmel Cashbook) — Cashbook Product Line Items + Per-Shop Rate Cards
-- Additive, idempotent migration: safe to run in Supabase SQL Editor.

-- Product line items on Cashbook income entries (nullable; older clients omit it)
alter table public.ledger_entries
  add column if not exists items jsonb;

-- Per-shop saved product rates (partyKey -> productKey -> unit -> rate)
alter table public.ledger_settings
  add column if not exists party_rates jsonb not null default '{}'::jsonb;

-- Refresh PostgREST schema cache so new columns are immediately visible
notify pgrst, 'reload schema';
