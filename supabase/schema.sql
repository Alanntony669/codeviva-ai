-- Run in the Supabase SQL editor. Only the Next.js server reads or changes
-- these rows. Even their owners must not retrieve the hidden assessment rubric.
begin;

create table if not exists public.viva_sessions (
  id uuid primary key,
  owner_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  revision integer not null default 0 check (revision >= 0),
  summary jsonb not null,
  payload jsonb not null
);

create index if not exists viva_sessions_owner_recent_idx
  on public.viva_sessions (owner_id, created_at desc);

alter table public.viva_sessions enable row level security;
revoke all on table public.viva_sessions from public, anon, authenticated;
grant select, insert, update on table public.viva_sessions to service_role;
-- Intentionally no client policies. The server verifies the user's identity
-- with Supabase Auth before each owner-scoped service_role query.

commit;
