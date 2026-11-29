-- Run once in Supabase: Dashboard → SQL Editor → New query → paste → Run.
-- Each table stores one JSON document per row. Only the game server (using the
-- service role / secret key) can read or write: RLS is on and no policies are granted,
-- so the public anon key cannot see anything.

create table if not exists public.tp_users (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.tp_sessions (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.tp_parties (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.tp_users    enable row level security;
alter table public.tp_sessions enable row level security;
alter table public.tp_parties  enable row level security;

-- Newer Supabase projects don't grant API roles access to new tables automatically.
-- Give only the server's service_role key access (anon/authenticated get nothing).
grant select, insert, update, delete on public.tp_users, public.tp_sessions, public.tp_parties to service_role;
