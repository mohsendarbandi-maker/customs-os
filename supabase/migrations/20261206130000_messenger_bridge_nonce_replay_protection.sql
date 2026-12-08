-- Short-lived nonce ledger for the signed D1-session to messenger gateway bridge.
-- The Edge Function deletes entries older than ten minutes on each accepted bridge request.
begin;

create table if not exists public.messenger_bridge_nonces (
  nonce uuid primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  issued_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists messenger_bridge_nonces_created_at_idx
  on public.messenger_bridge_nonces(created_at);

alter table public.messenger_bridge_nonces enable row level security;
revoke all on public.messenger_bridge_nonces from public, anon, authenticated;
grant all on public.messenger_bridge_nonces to service_role;

commit;
