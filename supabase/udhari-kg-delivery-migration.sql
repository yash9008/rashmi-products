-- Rashmi Products — First-class `kg` unit support + optional Udhari delivery charge
-- Idempotent migration: safe to paste into the Supabase SQL Editor.
--
-- Run this ONCE on an existing deployment before the web/Android build that
-- writes `kg` units or `deliveryCharge` goes live. `supabase/schema.sql`
-- already carries the same columns and constraints for fresh installs.
-- `default_kg_rate` is optional per product; `delivery_charge` defaults to 0
-- so existing orders keep their full billed amount unchanged.

alter table public.products
  add column if not exists default_kg_rate numeric(12,2) check (default_kg_rate is null or default_kg_rate >= 0);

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
