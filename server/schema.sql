-- Run once in the Supabase SQL editor. Never expose the service role key.
create table public.letterly_sessions (
 id text primary key, provider text not null, sender text not null,
 credentials text not null, expires_at timestamptz not null
);
create table public.letterly_attempts (
 owner text not null, campaign text not null, recipient text not null,
 result jsonb not null, created_at timestamptz not null default now(),
 primary key(owner,campaign,recipient)
);
alter table public.letterly_sessions enable row level security;
alter table public.letterly_attempts enable row level security;
-- No anonymous/authenticated policies: server service role only.
revoke all on public.letterly_sessions, public.letterly_attempts from anon, authenticated;
grant select, insert, update, delete on public.letterly_sessions, public.letterly_attempts to service_role;
