-- Rashmi Products — Wholesale (Shop) vs Direct (Counter) channel split
-- Idempotent migration: safe to paste into the Supabase SQL Editor.
--
-- Run this ONCE on an existing deployment before the web build that writes
-- `partyChannels` goes live. `supabase/schema.sql` already carries the same
-- statements for fresh installs.

-- 1. Explicit per-party channel overrides (keyed by lower(trim(name))).
alter table public.ledger_settings
  add column if not exists party_channels jsonb not null default '{}'::jsonb;

-- 2. Rename the legacy "Home" income party to the neutral "Counter" label.
--    Channel is derived from the name, so the rename is what reclassifies the
--    old rows as Direct. `updated_at = now()` is REQUIRED: incremental pulls
--    filter on `updated_at`, so without it already-synced web/Android devices
--    never see the rename.
update public.ledger_entries
set party = 'Counter',
    updated_at = now()
where type = 'income'
  and lower(trim(party)) = 'home';

-- 3. Same replacement inside the autocomplete list, deduplicated
--    case-insensitively (`known_income_parties` is a text[], not jsonb).
--    The WHERE guard makes a second run a no-op.
update public.ledger_settings as s
set known_income_parties = replaced.names,
    updated_at = now()
from (
  select array_agg(kept.name order by kept.name) as names
  from (
    select distinct on (lower(candidate.name)) candidate.name
    from (
      select case
               when lower(btrim(party_name)) = 'home' then 'Counter'
               else btrim(party_name)
             end as name
      from public.ledger_settings as s2
      cross join lateral unnest(s2.known_income_parties) as party_name
      where s2.id = 'default'
    ) as candidate
    where candidate.name <> ''
    order by lower(candidate.name), (candidate.name = 'Counter') desc, candidate.name
  ) as kept
) as replaced
where s.id = 'default'
  and exists (
    select 1
    from unnest(s.known_income_parties) as party_name
    where lower(btrim(party_name)) = 'home'
  );
