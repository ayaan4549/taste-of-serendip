-- Manual approval, deposits, Special Orders / Catering and customer accounts.
-- ADDITIVE ONLY: new columns have defaults or allow empty values, new tables are separate.
-- The live checkout keeps working unchanged until the new flow is switched on.

-- ============ Orders ============
alter table public.orders
  add column order_type text not null default 'menu' check (order_type in ('menu','weekend','special')),
  add column is_test boolean not null default false,
  add column suggested_deposit_pence int check (suggested_deposit_pence is null or suggested_deposit_pence >= 0),
  add column deposit_pence int check (deposit_pence is null or deposit_pence > 0),
  add column deposit_due_at timestamptz,
  add column balance_due_at timestamptz,
  add column amount_paid_pence int not null default 0,
  add column accepted_at timestamptz,
  add column accepted_by uuid references auth.users(id) on delete set null,
  add column declined_at timestamptz,
  add column decline_reason text,
  add column info_requested_at timestamptz,
  add column confirmed_at timestamptz,
  add column cancellation_requested_at timestamptz,
  add column cancellation_reason text,
  add column cancelled_at timestamptz,
  add column quote_sent_at timestamptz,
  add column quote_notes text,
  add column payment_token_hash text,
  add column admin_notes text;
create index orders_type_status_idx on public.orders(order_type, status);

-- ============ Payments: deposits, balances, manual records ============
alter table public.payments
  add column kind text not null default 'full' check (kind in ('deposit','balance','full','refund','other')),
  add column method text not null default 'stripe' check (method in ('stripe','cash','bank_transfer','card_terminal','other')),
  add column verification text not null default 'stripe_webhook' check (verification in ('stripe_webhook','manual_admin','pending')),
  add column reference text,
  add column note text,
  add column paid_at timestamptz,
  add column recorded_by uuid references auth.users(id) on delete set null,
  add column recorded_by_email text;
-- A manual record must say who verified it, how, when and with what reference
alter table public.payments add constraint payments_manual_details check (
  verification <> 'manual_admin' or (recorded_by is not null and paid_at is not null and coalesce(nullif(trim(reference), ''), nullif(trim(note), '')) is not null)
);
create unique index payments_session_kind_idx on public.payments(stripe_session_id, kind) where stripe_session_id is not null and verification = 'pending';

-- ============ Special order details ============
create table public.special_order_details (
  order_id uuid primary key references public.orders(id) on delete cascade,
  occasion text not null,
  occasion_other text,
  guests int check (guests is null or guests between 1 and 5000),
  preferred_time time,
  budget_pence int check (budget_pence is null or budget_pence >= 0),
  dietary_requirements text,
  allergy_info text,
  special_instructions text,
  requested_items jsonb not null default '[]'::jsonb,
  photo_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger trg_special_details_updated before update on public.special_order_details for each row execute function public.set_updated_at();
alter table public.special_order_details enable row level security;
create policy "staff or owner read" on public.special_order_details for select to authenticated using (
  public.is_staff((select auth.uid())) or exists (select 1 from public.orders o where o.id = order_id and o.user_id = (select auth.uid())));
create policy "admin update" on public.special_order_details for update to authenticated
  using (public.has_role((select auth.uid()), 'admin')) with check (public.has_role((select auth.uid()), 'admin'));

-- Quote lines built by the admin (sent to the customer, then copied into order_items)
create table public.quote_lines (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  menu_item_id uuid references public.menu_items(id) on delete set null,
  description text not null check (length(trim(description)) > 0),
  quantity int not null check (quantity between 1 and 10000),
  unit_price_pence int not null check (unit_price_pence >= 0),
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
create index quote_lines_order_idx on public.quote_lines(order_id, sort_order);
alter table public.quote_lines enable row level security;
create policy "staff read" on public.quote_lines for select to authenticated using (public.is_staff((select auth.uid())));
create policy "admin insert" on public.quote_lines for insert to authenticated with check (public.has_role((select auth.uid()), 'admin'));
create policy "admin update" on public.quote_lines for update to authenticated using (public.has_role((select auth.uid()), 'admin')) with check (public.has_role((select auth.uid()), 'admin'));
create policy "admin delete" on public.quote_lines for delete to authenticated using (public.has_role((select auth.uid()), 'admin'));

-- ============ Customer communication history ============
create table public.order_messages (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  direction text not null check (direction in ('to_customer','from_customer','internal')),
  kind text not null,
  subject text,
  body text not null,
  -- honest delivery state: never claims an email was sent unless the provider accepted it
  email_status text not null default 'not_applicable' check (email_status in ('not_applicable','not_sent_email_off','sent','failed')),
  email_error text,
  created_by uuid references auth.users(id) on delete set null,
  created_by_email text,
  created_at timestamptz not null default now()
);
create index order_messages_order_idx on public.order_messages(order_id, created_at);
alter table public.order_messages enable row level security;
create policy "staff read" on public.order_messages for select to authenticated using (public.is_staff((select auth.uid())));
create policy "owner read customer-visible" on public.order_messages for select to authenticated using (
  direction <> 'internal' and exists (select 1 from public.orders o where o.id = order_id and o.user_id = (select auth.uid())));

-- ============ Customer accounts ============
create table public.customer_addresses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  label text,
  line1 text not null check (length(trim(line1)) >= 3),
  line2 text,
  city text not null default 'Glasgow',
  postcode text not null,
  is_default boolean not null default false,
  created_at timestamptz not null default now()
);
create index customer_addresses_user_idx on public.customer_addresses(user_id);
alter table public.customer_addresses enable row level security;
create policy "own read" on public.customer_addresses for select to authenticated using (user_id = (select auth.uid()));
create policy "own insert" on public.customer_addresses for insert to authenticated with check (user_id = (select auth.uid()));
create policy "own update" on public.customer_addresses for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own delete" on public.customer_addresses for delete to authenticated using (user_id = (select auth.uid()));
alter table public.profiles add column email_updates boolean not null default false;

-- ============ Settings ============
alter table public.restaurant_settings
  add column deposit_percent int not null default 30 check (deposit_percent between 1 and 100),
  add column deposit_due_hours int not null default 48 check (deposit_due_hours between 1 and 720),
  add column balance_due_hours_before int not null default 0 check (balance_due_hours_before between 0 and 720),
  add column advance_notice_hours int not null default 24 check (advance_notice_hours between 0 and 720),
  add column advance_max_days int not null default 30 check (advance_max_days between 1 and 365),
  add column max_orders_per_day int check (max_orders_per_day is null or max_orders_per_day > 0),
  add column special_orders_enabled boolean not null default true,
  add column special_notice_hours int not null default 72 check (special_notice_hours between 0 and 2160),
  add column special_max_days int not null default 180 check (special_max_days between 1 and 730),
  add column special_intro text,
  add column customer_emails_enabled boolean not null default false;

-- ============ Per-dish rules ============
alter table public.menu_items
  add column deposit_percent int check (deposit_percent is null or deposit_percent between 0 and 100),
  add column deposit_fixed_pence int check (deposit_fixed_pence is null or deposit_fixed_pence >= 0),
  add column max_qty_per_order int check (max_qty_per_order is null or max_qty_per_order > 0),
  add column prep_notice_hours int check (prep_notice_hours is null or prep_notice_hours between 0 and 720),
  add column prep_minutes int check (prep_minutes is null or prep_minutes between 0 and 1440);

-- Blocked dates can apply to everything or only to special orders / regular orders
alter table public.holiday_closures
  add column applies_to text not null default 'all' check (applies_to in ('all','regular','special'));

-- ============ Audit trail for the new admin-edited tables ============
create trigger trg_audit after insert or update or delete on public.quote_lines for each row execute function public.audit_row();
create trigger trg_audit after update on public.special_order_details for each row execute function public.audit_row();
create trigger trg_audit after insert or update or delete on public.payments for each row execute function public.audit_row();

-- ============ Private storage for special-order reference photos ============
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('special-order-photos', 'special-order-photos', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
create policy "staff read special photos" on storage.objects for select to authenticated
  using (bucket_id = 'special-order-photos' and public.is_staff((select auth.uid())));

-- ============ Capacity: declined / cancelled requests don't hold places ============
create or replace function public.weekend_menu_status(_days int default 14)
returns table (menu_item_id uuid, service_date date, sold bigint, max_orders int, remaining int, cutoff_at timestamptz, is_open boolean, reason text)
language sql stable security definer set search_path = public as $$
  with today as (select (now() at time zone 'Europe/London')::date as d),
  dates as (select (select d from today) + g as service_date from generate_series(0, least(greatest(_days,0),31)) g),
  base as (
    select w.*, dt.service_date,
      case when w.cutoff_weekday is null then null
           else ((dt.service_date - ((extract(dow from dt.service_date)::int - w.cutoff_weekday + 7) % 7)) + w.cutoff_time) at time zone 'Europe/London'
      end as cutoff_at
    from public.weekend_menus w cross join dates dt
    where w.is_published and extract(dow from dt.service_date)::smallint = any(w.days)
      and (w.available_from is null or dt.service_date >= w.available_from)
      and (w.available_until is null or dt.service_date <= w.available_until)
  ),
  sold as (
    select oi.menu_item_id, o.scheduled_date, sum(oi.quantity)::bigint as qty
    from public.order_items oi join public.orders o on o.id = oi.order_id
    where o.status::text not in ('cancelled','refunded','declined','refund_pending') and o.payment_status::text not in ('failed','expired')
    group by 1, 2
  )
  select b.menu_item_id, b.service_date, coalesce(s.qty,0), b.max_orders_per_day,
         case when b.max_orders_per_day is null then null else greatest(b.max_orders_per_day - coalesce(s.qty,0), 0)::int end,
         b.cutoff_at,
         (not b.ordering_paused and (b.cutoff_at is null or now() < b.cutoff_at) and (b.max_orders_per_day is null or coalesce(s.qty,0) < b.max_orders_per_day)),
         case when b.ordering_paused then 'paused'
              when b.cutoff_at is not null and now() >= b.cutoff_at then 'closed'
              when b.max_orders_per_day is not null and coalesce(s.qty,0) >= b.max_orders_per_day then 'sold_out'
              else null end
  from base b left join sold s on s.menu_item_id = b.menu_item_id and s.scheduled_date = b.service_date
  order by b.service_date
$$;

-- ============ Reports for the approval + deposit model ============
create or replace function public.admin_report_v2(_from date, _to date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not public.is_staff(auth.uid()) then raise exception 'not authorised'; end if;
  with o as (
    select * from public.orders where (created_at at time zone 'Europe/London')::date between _from and _to and not is_test
  ), live as (
    select * from o where status::text in ('confirmed','preparing','ready_for_collection','out_for_delivery','completed')
  ), p as (
    select pm.* from public.payments pm join public.orders x on x.id = pm.order_id
     where not x.is_test and coalesce(pm.paid_at, pm.created_at)::date between _from and _to
  ), demand as (
    select oi.item_name, sum(oi.quantity)::bigint qty
      from public.order_items oi join o on o.id = oi.order_id
     where o.status::text not in ('declined','cancelled') group by 1 order by 2 desc limit 15
  )
  select jsonb_build_object(
    'requests', (select count(*) from o),
    'pending', (select count(*) from o where status::text in ('pending_approval','info_requested')),
    'accepted', (select count(*) from o where accepted_at is not null),
    'declined', (select count(*) from o where status::text = 'declined'),
    'awaiting_deposit', (select count(*) from o where status::text = 'awaiting_deposit'),
    'confirmed_orders', (select count(*) from live),
    'confirmed_value_pence', (select coalesce(sum(total_pence),0) from live),
    'average_order_pence', (select coalesce(round(avg(total_pence)),0) from live),
    'collection_orders', (select count(*) from live where fulfilment = 'collection'),
    'delivery_orders', (select count(*) from live where fulfilment = 'delivery'),
    'menu_orders', (select count(*) from live where order_type = 'menu'),
    'weekend_orders', (select count(*) from live where order_type = 'weekend'),
    'special_orders', (select count(*) from live where order_type = 'special'),
    'deposits_received_pence', (select coalesce(sum(amount_pence),0) from p where kind = 'deposit' and status = 'succeeded'),
    'balances_received_pence', (select coalesce(sum(amount_pence),0) from p where kind in ('balance','full') and status = 'succeeded'),
    'stripe_received_pence', (select coalesce(sum(amount_pence),0) from p where status = 'succeeded' and verification = 'stripe_webhook'),
    'manual_received_pence', (select coalesce(sum(amount_pence),0) from p where status = 'succeeded' and verification = 'manual_admin'),
    'refunds_pence', (select coalesce(-sum(amount_pence),0) from p where kind = 'refund' and status = 'succeeded'),
    'outstanding_balance_pence', (select coalesce(sum(greatest(total_pence - amount_paid_pence, 0)),0) from public.orders where not is_test and status::text in ('confirmed','preparing','ready_for_collection','out_for_delivery','completed')),
    'cancelled', (select count(*) from o where status::text in ('cancelled','refund_pending','refunded')),
    'demand', coalesce((select jsonb_agg(jsonb_build_object('item_name', item_name, 'quantity', qty)) from demand), '[]'::jsonb)
  ) into r;
  return r;
end $$;

create or replace function public.admin_sales_report_v2(_from date, _to date, _bucket text default 'day')
returns table (period date, orders bigint, revenue_pence bigint, collection_orders bigint, delivery_orders bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff(auth.uid()) then raise exception 'not authorised'; end if;
  if _bucket not in ('day','week','month') then raise exception 'invalid bucket'; end if;
  return query
    select date_trunc(_bucket, o.scheduled_date)::date, count(*), coalesce(sum(o.total_pence),0)::bigint,
           count(*) filter (where o.fulfilment = 'collection'), count(*) filter (where o.fulfilment = 'delivery')
      from public.orders o
     where o.scheduled_date between _from and _to and not o.is_test
       and o.status::text in ('confirmed','preparing','ready_for_collection','out_for_delivery','completed')
     group by 1 order by 1;
end $$;

create or replace function public.admin_best_sellers_v2(_from date, _to date, _limit int default 10)
returns table (item_name text, quantity bigint, revenue_pence bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff(auth.uid()) then raise exception 'not authorised'; end if;
  return query
    select oi.item_name, sum(oi.quantity)::bigint, sum(oi.line_total_pence)::bigint
      from public.order_items oi join public.orders o on o.id = oi.order_id
     where o.scheduled_date between _from and _to and not o.is_test
       and o.status::text in ('confirmed','preparing','ready_for_collection','out_for_delivery','completed')
     group by oi.item_name order by 2 desc limit _limit;
end $$;

revoke execute on function public.admin_report_v2(date,date) from public, anon;
revoke execute on function public.admin_sales_report_v2(date,date,text) from public, anon;
revoke execute on function public.admin_best_sellers_v2(date,date,int) from public, anon;
grant execute on function public.admin_report_v2(date,date) to authenticated;
grant execute on function public.admin_sales_report_v2(date,date,text) to authenticated;
grant execute on function public.admin_best_sellers_v2(date,date,int) to authenticated;
