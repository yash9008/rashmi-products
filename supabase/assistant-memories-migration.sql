-- AI Assistant Long-term Memories (additive, idempotent)
-- Small note store the owner explicitly asked the assistant to remember.
create table if not exists public.assistant_memories (
  id text primary key,
  note text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_assistant_memories_created_at
  on public.assistant_memories (created_at);

-- Only the Next.js server using SUPABASE_SERVICE_ROLE_KEY may access this table.
alter table public.assistant_memories enable row level security;

notify pgrst, 'reload schema';
