-- Phone / browser notifications for dashboard users (new orders)
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique check (endpoint like 'https://%'),
  p256dh text not null,
  auth text not null,
  device_label text,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
create index push_subscriptions_user_idx on public.push_subscriptions(user_id);
alter table public.push_subscriptions enable row level security;
-- Dashboard users manage only their own devices; only the server (service role) sends
create policy "own read" on public.push_subscriptions for select to authenticated using (user_id = (select auth.uid()));
create policy "staff insert own" on public.push_subscriptions for insert to authenticated with check (user_id = (select auth.uid()) and public.is_staff((select auth.uid())));
create policy "own update" on public.push_subscriptions for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own delete" on public.push_subscriptions for delete to authenticated using (user_id = (select auth.uid()));

-- Server-only settings (e.g. the notification signing keys the server generates for itself).
-- RLS on with no policies: only the service role used inside edge functions can read or write it.
create table public.server_config (
  key text primary key,
  value text not null,
  created_at timestamptz not null default now()
);
alter table public.server_config enable row level security;
revoke all on public.server_config from anon, authenticated;
