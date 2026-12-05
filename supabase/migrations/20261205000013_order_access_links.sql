-- Stable private link for each order (lets customers view, pay and reply). Server-only: RLS on, no policies.
create table public.order_access (
  order_id uuid primary key references public.orders(id) on delete cascade,
  token text not null unique,
  site_url text,
  created_at timestamptz not null default now()
);
alter table public.order_access enable row level security;
revoke all on public.order_access from anon, authenticated;
