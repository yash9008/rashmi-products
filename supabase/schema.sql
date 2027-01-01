-- Rashmi Products (Rojmel Cashbook) — Supabase Row-Level Sync Schema
-- Idempotent script: safe to run in Supabase SQL Editor.

-- 1. Daily Cashbook Entries
create table if not exists public.ledger_entries (
  id text primary key,
  date text not null,
  type text not null check (type in ('income', 'expense')),
  party text not null default '',
  note text,
  amount numeric(12,2) not null check (amount > 0),
  mode text not null default 'cash' check (mode in ('cash', 'upi')),
  udhari_payment_id text,
  items jsonb,
  handled_by text,
  change_given numeric,
  change_given_mode text,
  change_reimburse_mode text,
  personal_upi boolean,
  accrual_month text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  client_updated_at bigint not null default 0,
  deleted_at timestamptz,
  updated_by_device text
);

create index if not exists idx_ledger_entries_date
  on public.ledger_entries (date);

create index if not exists idx_ledger_entries_updated_at
  on public.ledger_entries (updated_at);

create index if not exists idx_ledger_entries_udhari_payment_id
  on public.ledger_entries (udhari_payment_id)
  where udhari_payment_id is not null;

-- 2. Per-Day Cashbox Reconciliation Records
create table if not exists public.day_reconciliations (
  date text primary key,
  opening_cash_override numeric(12,2) check (opening_cash_override is null or opening_cash_override >= 0),
  cash_added numeric(12,2) not null default 0 check (cash_added >= 0),
  cash_added_source text check (cash_added_source is null or cash_added_source in ('pocket', 'bank')),
  cash_deposited numeric(12,2) not null default 0 check (cash_deposited >= 0),
  cash_deposited_target text check (cash_deposited_target is null or cash_deposited_target in ('owner', 'bank', 'reimburse')),
  pouch_saved numeric(12,2) check (pouch_saved is null or pouch_saved >= 0),
  pouch_handed_over jsonb not null default '{}'::jsonb,
  actual_cash_count numeric(12,2) check (actual_cash_count is null or actual_cash_count >= 0),
  note text,
  updated_at timestamptz not null default now(),
  client_updated_at bigint not null default 0,
  deleted_at timestamptz,
  updated_by_device text
);

create index if not exists idx_day_reconciliations_updated_at
  on public.day_reconciliations (updated_at);

-- 3. Products Catalog
create table if not exists public.products (
  id text primary key,
  name text not null,
  marathi_name text,
  default_unit text not null default 'pkt' check (default_unit in ('pkt', 'pc', 'kg')),
  allowed_units text[] not null default array['pkt','pc']::text[],
  pieces_per_packet integer check (pieces_per_packet is null or pieces_per_packet > 0),
  default_packet_rate numeric(12,2) check (default_packet_rate is null or default_packet_rate >= 0),
  default_piece_rate numeric(12,2) check (default_piece_rate is null or default_piece_rate >= 0),
  default_kg_rate numeric(12,2) check (default_kg_rate is null or default_kg_rate >= 0),
  direct_packet_rate numeric(12,2) check (direct_packet_rate is null or direct_packet_rate >= 0),
  direct_piece_rate numeric(12,2) check (direct_piece_rate is null or direct_piece_rate >= 0),
  direct_kg_rate numeric(12,2) check (direct_kg_rate is null or direct_kg_rate >= 0),
  sort_order integer not null default 0,
  updated_at timestamptz not null default now(),
  client_updated_at bigint not null default 0,
  deleted_at timestamptz,
  updated_by_device text
);

create index if not exists idx_products_updated_at
  on public.products (updated_at);

-- 4. Udhari Credit Orders
create table if not exists public.udhari_orders (
  id text primary key,
  date text not null,
  customer text not null,
  product_id text,
  product_name text not null,
  quantity numeric(12,3) not null check (quantity > 0),
  unit text not null default 'pkt' check (unit in ('pkt', 'pc', 'kg')),
  pieces_per_packet integer check (pieces_per_packet is null or pieces_per_packet > 0),
  unit_rate numeric(12,2) not null default 0 check (unit_rate >= 0),
  delivery_charge numeric(12,2) not null default 0 check (delivery_charge >= 0),
  amount numeric(12,2) not null check (amount > 0),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  client_updated_at bigint not null default 0,
  deleted_at timestamptz,
  updated_by_device text
);

create index if not exists idx_udhari_orders_date
  on public.udhari_orders (date);

create index if not exists idx_udhari_orders_customer
  on public.udhari_orders (customer);

create index if not exists idx_udhari_orders_updated_at
  on public.udhari_orders (updated_at);

-- 5. Udhari Credit Payments (linked to ledger_entries)
create table if not exists public.udhari_payments (
  id text primary key,
  date text not null,
  customer text not null,
  amount numeric(12,2) not null check (amount > 0),
  mode text not null default 'cash' check (mode in ('cash', 'upi')),
  note text,
  order_id text,
  ledger_entry_id text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  client_updated_at bigint not null default 0,
  deleted_at timestamptz,
  updated_by_device text
);

-- Hybrid order-linked + FIFO Udhari payments (additive, idempotent)
alter table public.udhari_payments
  add column if not exists order_id text;

create index if not exists idx_udhari_payments_date
  on public.udhari_payments (date);

create index if not exists idx_udhari_payments_order_id
  on public.udhari_payments (order_id);

create index if not exists idx_udhari_payments_customer
  on public.udhari_payments (customer);

create index if not exists idx_udhari_payments_ledger_entry_id
  on public.udhari_payments (ledger_entry_id);

create index if not exists idx_udhari_payments_updated_at
  on public.udhari_payments (updated_at);

-- 6. Ledger Global Settings & Known Autocomplete Lists (1-row singleton)
create table if not exists public.ledger_settings (
  id text primary key default 'default' check (id = 'default'),
  cash_box_mode text not null default 'monthly-reset' check (cash_box_mode in ('monthly-reset', 'continuous', 'daily-zero')),
  pouch_daily_target numeric(12,2) not null default 3000 check (pouch_daily_target >= 0),
  pouch_start_date text not null default '2026-12-01',
  known_income_parties text[] not null default '{}'::text[],
  known_expense_labels text[] not null default '{}'::text[],
  known_udhari_customers text[] not null default '{}'::text[],
  party_channels jsonb not null default '{}'::jsonb,
  party_rates jsonb not null default '{}'::jsonb,
  udhari_bill_cutoffs jsonb,
  udhari_billing_cycles jsonb not null default '{}'::jsonb,
  profiles jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  client_updated_at bigint not null default 0,
  updated_by_device text
);

-- 7. Monthly Rent & Labour Pouch Settlements
create table if not exists public.pouch_settlements (
  year_month text primary key,
  settled_date text not null,
  rent_amount numeric(12,2) not null default 0 check (rent_amount >= 0),
  labour_amount numeric(12,2) not null default 0 check (labour_amount >= 0),
  other_amount numeric(12,2) not null default 0 check (other_amount >= 0),
  leftover_action text check (leftover_action is null or leftover_action in ('owner', 'drawer', 'next-pouch')),
  shortfall_source text check (shortfall_source is null or shortfall_source in ('drawer', 'upi', 'owner')),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  client_updated_at bigint not null default 0,
  deleted_at timestamptz,
  updated_by_device text
);

create index if not exists idx_pouch_settlements_updated_at
  on public.pouch_settlements (updated_at);

-- Additive idempotent column migrations for existing deployments
alter table public.day_reconciliations
  add column if not exists pouch_saved numeric(12,2) check (pouch_saved is null or pouch_saved >= 0);

alter table public.day_reconciliations
  alter column pouch_saved drop default,
  alter column pouch_saved drop not null;

alter table public.ledger_settings
  add column if not exists pouch_daily_target numeric(12,2) not null default 3000 check (pouch_daily_target >= 0);

alter table public.ledger_settings
  add column if not exists pouch_start_date text not null default '2026-12-01';

alter table public.ledger_settings
  add column if not exists party_channels jsonb not null default '{}'::jsonb;

alter table public.ledger_settings
  add column if not exists party_rates jsonb not null default '{}'::jsonb;

alter table public.ledger_settings
  add column if not exists udhari_bill_cutoffs jsonb;

alter table public.ledger_settings
  add column if not exists udhari_billing_cycles jsonb not null default '{}'::jsonb;

alter table public.ledger_entries
  add column if not exists items jsonb;

alter table public.ledger_entries
  add column if not exists handled_by text;

alter table public.ledger_entries
  add column if not exists change_given numeric;

alter table public.ledger_entries
  add column if not exists change_given_mode text;

alter table public.ledger_entries
  add column if not exists change_reimburse_mode text;

alter table public.ledger_entries
  add column if not exists personal_upi boolean;

alter table public.ledger_entries
  add column if not exists accrual_month text;

alter table public.day_reconciliations
  add column if not exists pouch_handed_over jsonb not null default '{}'::jsonb;

alter table public.ledger_settings
  add column if not exists profiles jsonb not null default '[]'::jsonb;

-- kg unit support + optional Udhari delivery charge (additive, idempotent)
alter table public.products
  add column if not exists default_kg_rate numeric(12,2) check (default_kg_rate is null or default_kg_rate >= 0);

alter table public.products
  add column if not exists direct_packet_rate numeric(12,2) check (direct_packet_rate is null or direct_packet_rate >= 0);

alter table public.products
  add column if not exists direct_piece_rate numeric(12,2) check (direct_piece_rate is null or direct_piece_rate >= 0);

alter table public.products
  add column if not exists direct_kg_rate numeric(12,2) check (direct_kg_rate is null or direct_kg_rate >= 0);

alter table public.udhari_orders
  add column if not exists delivery_charge numeric(12,2) not null default 0 check (delivery_charge >= 0);

alter table public.products
  drop constraint if exists products_default_unit_check;
alter table public.products
  add constraint products_default_unit_check check (default_unit in ('pkt', 'pc', 'kg'));

alter table public.udhari_orders
  drop constraint if exists udhari_orders_unit_check;
alter table public.udhari_orders
  add constraint udhari_orders_unit_check check (unit in ('pkt', 'pc', 'kg'));

-- 8. Festival & Bulk Pre-Orders (Web-only planning book; money still posts through ledger_entries / udhari_orders)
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

-- Enable Row Level Security with no anon/authenticated policies:
-- Only the Next.js server using SUPABASE_SERVICE_ROLE_KEY may access these tables.
alter table public.ledger_entries enable row level security;
alter table public.day_reconciliations enable row level security;
alter table public.products enable row level security;
alter table public.udhari_orders enable row level security;
alter table public.udhari_payments enable row level security;
alter table public.ledger_settings enable row level security;
alter table public.pouch_settlements enable row level security;
alter table public.pre_orders enable row level security;

notify pgrst, 'reload schema';
