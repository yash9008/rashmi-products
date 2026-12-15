-- Rashmi Products — Cashbook Profiles & Daily Pouch Handoff
-- Idempotent migration: safe to paste into the Supabase SQL Editor.
--
-- Run this ONCE on an existing deployment before the web/Android build that
-- writes profiles, handledBy, and pouchHandedOver goes live.
-- `supabase/schema.sql` already carries the same statements for fresh installs.

-- 1. Per-entry handler attribution (profile id; null for legacy/untagged rows).
alter table public.ledger_entries
  add column if not exists handled_by text;

-- 2. Per-day pouch handoff checklist keyed by profile id.
alter table public.day_reconciliations
  add column if not exists pouch_handed_over jsonb not null default '{}'::jsonb;

-- 3. Synced cashbook profiles list (seeded client-side with Yash / Rashmi / Vinod).
alter table public.ledger_settings
  add column if not exists profiles jsonb not null default '[]'::jsonb;
