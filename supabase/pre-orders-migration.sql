-- Rashmi Products — Festival & Bulk Pre-Order Command Center
-- Idempotent, additive migration: safe to run in the Supabase SQL Editor.
--
-- Pre-orders are a web-only planning book. Cashbook / Udhari money still
-- enters through the standard ledger_entries and udhari_orders rows, so older
-- Android clients keep syncing normally while pre_orders stays additive.

create table if not exists public.pre_orders (
  id text primary key,
  campaign text,
  delivery_date text not null,
  delivery_slot text,
  customer text not null,
  phone text,
  channel text check (channel is null or channel in ('wholesale', 'direct')),
  items jsonb not null default '[]'::jsonb,
  delivery_charge numeric(12,2) not null default 0 check (delivery_charge >= 0),
  total_amount numeric(12,2) not null default 0 check (total_amount >= 0),
  advance_amount numeric(12,2) not null default 0 check (advance_amount >= 0),
  advance_mode text check (advance_mode is null or advance_mode in ('cash', 'upi')),
  advance_date text,
  advance_ledger_entry_id text,
  status text not null default 'booked' check (status in ('booked', 'preparing', 'ready', 'delivered', 'cancelled')),
  delivered_date text,
  balance_amount numeric(12,2) check (balance_amount is null or balance_amount >= 0),
  balance_settlement_mode text check (balance_settlement_mode is null or balance_settlement_mode in ('cash', 'upi', 'udhari')),
  balance_ledger_entry_id text,
  balance_udhari_order_ids jsonb not null default '[]'::jsonb,
  note text,
  handled_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  client_updated_at bigint not null default 0,
  deleted_at timestamptz,
  updated_by_device text
);

create index if not exists idx_pre_orders_delivery_date
  on public.pre_orders (delivery_date);

create index if not exists idx_pre_orders_updated_at
  on public.pre_orders (updated_at);

create index if not exists idx_pre_orders_status
  on public.pre_orders (status);

alter table public.pre_orders enable row level security;

notify pgrst, 'reload schema';
