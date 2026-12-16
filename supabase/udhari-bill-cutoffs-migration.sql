-- Rashmi Products — Per-Customer Udhari WhatsApp Bill Cutoffs ("Bill sent till")
-- Idempotent migration: safe to paste into the Supabase SQL Editor.
--
-- Run this ONCE on an existing deployment before the web/Android build that
-- writes `udhariBillCutoffs` goes live. `supabase/schema.sql` already carries
-- the same column for fresh installs.
--
-- The column is nullable on purpose: a null value means "never reported"
-- (pre-migration row), while an explicit JSON object — including `{}` — is a
-- stored cutoff map that replaces the client's local map.
alter table public.ledger_settings
  add column if not exists udhari_bill_cutoffs jsonb;
