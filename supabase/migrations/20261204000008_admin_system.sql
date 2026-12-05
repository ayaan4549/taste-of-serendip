-- Taste of Serendip: full admin system
-- Weekend set menus, website content, FAQs, announcements, audit log, customer & report functions, realtime orders.

-- ============ Weekend set menus ============
create table public.weekend_menus (
  id uuid primary key default gen_random_uuid(),
  menu_item_id uuid not null unique references public.menu_items(id) on delete cascade,
  days smallint[] not null default '{6,0}' check (array_length(days,1) >= 1 and days <@ array[0,1,2,3,4,5,6]::smallint[]),
  available_from date,
  available_until date,
  cutoff_weekday smallint check (cutoff_weekday between 0 and 6),
  cutoff_time time,
  max_orders_per_day int check (max_orders_per_day is null or max_orders_per_day > 0),
  collection_enabled boolean not null default true,
  delivery_enabled boolean not null default true,
  collection_slot_ids uuid[],
  delivery_slot_ids uuid[],
  delivery_fee_pence int check (delivery_fee_pence is null or delivery_fee_pence >= 0),
  sides text[] not null default '{}',
  is_published boolean not null default false,
  ordering_paused boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (available_until is null or available_from is null or available_until >= available_from),
  check ((cutoff_weekday is null) = (cutoff_time is null))
);
create trigger trg_weekend_menus_updated before update on public.weekend_menus for each row execute function public.set_updated_at();
comment on column public.weekend_menus.cutoff_weekday is 'Orders for a given date close on the most recent occurrence of this weekday (on or before that date) at cutoff_time, London time.';

-- Keep menu_items.available_days in step so every part of the site sees the same days
create or replace function public.sync_weekend_days()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    update public.menu_items set available_days = null where id = old.menu_item_id;
    return old;
  end if;
  update public.menu_items set available_days = new.days where id = new.menu_item_id;
  return new;
end $$;
create trigger trg_weekend_days after insert or update of days or delete on public.weekend_menus
  for each row execute function public.sync_weekend_days();
revoke execute on function public.sync_weekend_days() from public, anon, authenticated;

alter table public.weekend_menus enable row level security;
create policy "anon read published" on public.weekend_menus for select to anon using (is_published);
create policy "auth read" on public.weekend_menus for select to authenticated using (is_published or public.is_staff((select auth.uid())));
create policy "admin insert" on public.weekend_menus for insert to authenticated with check (public.has_role((select auth.uid()), 'admin'));
create policy "admin update" on public.weekend_menus for update to authenticated using (public.has_role((select auth.uid()), 'admin')) with check (public.has_role((select auth.uid()), 'admin'));
create policy "admin delete" on public.weekend_menus for delete to authenticated using (public.has_role((select auth.uid()), 'admin'));

-- Turn the three Weekend Feasts into managed weekend menus (published; prices still to be set by the owner)
insert into public.weekend_menus (menu_item_id, days, is_published)
select id, '{6,0}', true from public.menu_items
 where slug in ('ceylon-home-feast','muslim-malay-heritage-feast','family-weekend-feast')
on conflict (menu_item_id) do nothing;

-- Rename the two existing curry options, then add the portion options
update public.item_variants iv set name = 'Individual · spiced beef curry', sort_order = 0
  from public.menu_items m where m.id = iv.menu_item_id and m.slug = 'muslim-malay-heritage-feast' and iv.name = 'With spiced beef curry';
update public.item_variants iv set name = 'Individual · babath curry', sort_order = 1
  from public.menu_items m where m.id = iv.menu_item_id and m.slug = 'muslim-malay-heritage-feast' and iv.name = 'With babath curry';
insert into public.item_variants (menu_item_id, name, price_pence, is_default, sort_order)
select m.id, v.name, null, v.def, v.ord from public.menu_items m join (values
  ('ceylon-home-feast','Individual',true,0), ('ceylon-home-feast','Family portion',false,1),
  ('muslim-malay-heritage-feast','Individual · spiced beef curry',true,0), ('muslim-malay-heritage-feast','Individual · babath curry',false,1),
  ('muslim-malay-heritage-feast','Family portion · spiced beef curry',false,2), ('muslim-malay-heritage-feast','Family portion · babath curry',false,3),
  ('family-weekend-feast','Family portion',true,0)
) as v(slug,name,def,ord) on v.slug = m.slug
where not exists (select 1 from public.item_variants x where x.menu_item_id = m.id and x.name = v.name);

-- Weekend menu availability for the next N days (published menus only). Counts orders without exposing them.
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
    where o.status not in ('cancelled','refunded') and o.payment_status not in ('failed','expired')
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
grant execute on function public.weekend_menu_status(int) to anon, authenticated;

-- ============ Website content ============
alter table public.restaurant_settings
  add column announcement_enabled boolean not null default false,
  add column announcement_text text,
  add column announcement_link text;

create table public.site_content (
  key text primary key check (key ~ '^[a-z0-9_]{2,60}$'),
  value text not null default '',
  updated_at timestamptz not null default now()
);
create trigger trg_site_content_updated before update on public.site_content for each row execute function public.set_updated_at();
alter table public.site_content enable row level security;
create policy "public read" on public.site_content for select to anon, authenticated using (true);
create policy "admin insert" on public.site_content for insert to authenticated with check (public.has_role((select auth.uid()), 'admin'));
create policy "admin update" on public.site_content for update to authenticated using (public.has_role((select auth.uid()), 'admin')) with check (public.has_role((select auth.uid()), 'admin'));
create policy "admin delete" on public.site_content for delete to authenticated using (public.has_role((select auth.uid()), 'admin'));
insert into public.site_content (key, value) values
 ('hero_eyebrow','One Island · Many Cultures'),
 ('hero_title','Discover the Taste of'),
 ('hero_title_highlight','Sri Lanka'),
 ('hero_text','From traditional home cooking to the vibrant flavours of Colombo''s street food, experience the island one dish at a time.'),
 ('hero_note','Collection and local delivery across Glasgow'),
 ('weekend_eyebrow','Saturday & Sunday'),
 ('weekend_title','The Weekend Sri Lankan Feast'),
 ('weekend_text','Bring the flavours of Sri Lanka to your weekend.'),
 ('weekend_note','Weekend orders subject to availability. Advance ordering recommended.'),
 ('story_teaser_title','The many kitchens of Sri Lanka'),
 ('story_teaser_text','Our menu brings together Sinhala, Tamil, Sri Lankan Muslim and Malay cooking, shaped by centuries of Indian, Arab, Portuguese, Dutch, British and Chinese influence. Every dish is cooked to order in our Glasgow kitchen.')
on conflict (key) do nothing;

create table public.faqs (
  id uuid primary key default gen_random_uuid(),
  question text not null,
  answer text not null,
  sort_order int not null default 0,
  is_published boolean not null default true,
  updated_at timestamptz not null default now()
);
create trigger trg_faqs_updated before update on public.faqs for each row execute function public.set_updated_at();
alter table public.faqs enable row level security;
create policy "anon read published" on public.faqs for select to anon using (is_published);
create policy "auth read" on public.faqs for select to authenticated using (is_published or public.has_role((select auth.uid()), 'admin'));
create policy "admin insert" on public.faqs for insert to authenticated with check (public.has_role((select auth.uid()), 'admin'));
create policy "admin update" on public.faqs for update to authenticated using (public.has_role((select auth.uid()), 'admin')) with check (public.has_role((select auth.uid()), 'admin'));
create policy "admin delete" on public.faqs for delete to authenticated using (public.has_role((select auth.uid()), 'admin'));
insert into public.faqs (question, answer, sort_order) values
 ('How do I order?', 'Choose your dishes on our Order Online page, select collection or delivery, pick a time and pay securely by card.', 1),
 ('Do I need an account?', 'No. You can order as a guest. We just need your name, phone number and email to send your confirmation.', 2),
 ('Where do you deliver?', 'We deliver to selected Glasgow postcodes. Enter your postcode at checkout to check. See our Delivery & Collection page for details.', 3),
 ('How do I know about allergens?', 'Allergen information is shown on every dish, at checkout and on your order confirmation. Please read our allergen information and contact us before ordering if you have an allergy.', 4),
 ('Is my payment secure?', 'Yes. Card payments are processed on Stripe''s secure checkout. We never see or store your card details.', 5),
 ('How do I track my order?', 'Use the link in your confirmation email, or go to Track an Order and enter your order number and email.', 6),
 ('Can I cancel or change my order?', 'Please call us as soon as possible. See our refund and cancellation policy.', 7),
 ('When can I order the Weekend Feasts?', 'Weekend Feasts are available for Saturday and Sunday only. Orders are subject to availability and we recommend ordering in advance.', 8),
 ('Can I order by WhatsApp?', 'WhatsApp is for questions about the menu and allergens. To place an order, please use the website checkout.', 9);

-- ============ Audit log ============
create table public.admin_audit_log (
  id bigint generated always as identity primary key,
  actor uuid references auth.users(id) on delete set null,
  actor_email text,
  action text not null,
  table_name text not null,
  record_id text,
  changes jsonb,
  created_at timestamptz not null default now()
);
create index admin_audit_log_created_idx on public.admin_audit_log(created_at desc);
alter table public.admin_audit_log enable row level security;
create policy "admin read audit" on public.admin_audit_log for select to authenticated using (public.has_role((select auth.uid()), 'admin'));
-- no insert/update/delete policies: only the trigger (security definer) writes, and nobody can edit history

create or replace function public.audit_row()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  o jsonb; n jsonb; diff jsonb := '{}'::jsonb; k text; rid text;
begin
  if uid is null then return coalesce(new, old); end if;  -- only record signed-in staff actions
  if tg_op = 'INSERT' then n := to_jsonb(new); diff := n;
  elsif tg_op = 'DELETE' then o := to_jsonb(old); diff := o;
  else
    o := to_jsonb(old); n := to_jsonb(new);
    for k in select jsonb_object_keys(n) loop
      if k not in ('updated_at') and (o -> k) is distinct from (n -> k) then
        diff := diff || jsonb_build_object(k, jsonb_build_object('from', o -> k, 'to', n -> k));
      end if;
    end loop;
    if diff = '{}'::jsonb then return new; end if;
  end if;
  rid := coalesce(coalesce(n, o) ->> 'id', coalesce(n, o) ->> 'slug', coalesce(n, o) ->> 'key', coalesce(n, o) ->> 'day_of_week', coalesce(n, o) ->> 'menu_item_id');
  insert into public.admin_audit_log (actor, actor_email, action, table_name, record_id, changes)
  values (uid, (select email from auth.users where id = uid), lower(tg_op), tg_table_name, rid, diff);
  return coalesce(new, old);
end $$;
revoke execute on function public.audit_row() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['menu_items','item_variants','item_extras','item_allergens','categories','weekend_menus','restaurant_settings',
    'delivery_zones','delivery_postcodes','time_slots','opening_hours','holiday_closures','discount_codes','user_roles',
    'site_pages','site_content','faqs','story_page','story_sections','reviews','menu_item_images']
  loop
    execute format('create trigger trg_audit after insert or update or delete on public.%I for each row execute function public.audit_row()', t);
  end loop;
end $$;
create trigger trg_audit after update on public.orders for each row execute function public.audit_row();

-- ============ Customers (admin only) ============
create or replace function public.admin_customers(_search text default null)
returns table (email text, name text, phone text, orders bigint, paid_orders bigint, total_spent_pence bigint, first_order_at timestamptz, last_order_at timestamptz, marketing_consent boolean, newsletter boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'not authorised'; end if;
  return query
    select o.customer_email,
           (array_agg(o.customer_name order by o.created_at desc))[1],
           (array_agg(o.customer_phone order by o.created_at desc))[1],
           count(*),
           count(*) filter (where o.payment_status in ('paid','pay_on_collection','partially_refunded') and o.status not in ('cancelled','refunded')),
           coalesce(sum(o.total_pence) filter (where o.payment_status in ('paid','pay_on_collection','partially_refunded') and o.status not in ('cancelled','refunded')),0)::bigint,
           min(o.created_at), max(o.created_at),
           bool_or(o.marketing_consent),
           exists (select 1 from public.newsletter_subscribers n where n.email = o.customer_email and n.unsubscribed_at is null)
      from public.orders o
     where _search is null or _search = '' or o.customer_email ilike '%' || _search || '%' or o.customer_name ilike '%' || _search || '%' or o.customer_phone ilike '%' || _search || '%'
     group by o.customer_email
     order by max(o.created_at) desc
     limit 500;
end $$;
revoke execute on function public.admin_customers(text) from public, anon;
grant execute on function public.admin_customers(text) to authenticated;

-- ============ Report summary (staff) ============
-- Separates money actually captured by card from pay-on-collection, pending, failed and refunded orders.
create or replace function public.admin_report_summary(_from date, _to date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not public.is_staff(auth.uid()) then raise exception 'not authorised'; end if;
  with o as (
    select * from public.orders where (created_at at time zone 'Europe/London')::date between _from and _to
  ), p as (
    select pm.* from public.payments pm join o on o.id = pm.order_id
  ), wk as (
    select oi.item_name, sum(oi.quantity)::bigint qty, sum(oi.line_total_pence)::bigint rev
      from public.order_items oi join o on o.id = oi.order_id
      join public.weekend_menus w on w.menu_item_id = oi.menu_item_id
     where o.payment_status in ('paid','pay_on_collection','partially_refunded') and o.status not in ('cancelled','refunded')
     group by oi.item_name order by 2 desc
  )
  select jsonb_build_object(
    'orders_total', (select count(*) from o),
    'completed_sales_orders', (select count(*) from o where payment_status in ('paid','pay_on_collection','partially_refunded') and status not in ('cancelled','refunded')),
    'completed_sales_pence', (select coalesce(sum(total_pence),0) from o where payment_status in ('paid','pay_on_collection','partially_refunded') and status not in ('cancelled','refunded')),
    'card_captured_pence', (select coalesce(sum(amount_pence),0) from p where status = 'succeeded'),
    'card_captured_orders', (select count(*) from o where payment_status in ('paid','partially_refunded','refunded')),
    'refunded_pence', (select coalesce(-sum(amount_pence),0) from p where status in ('refunded','partially_refunded')),
    'refunded_orders', (select count(*) from o where payment_status in ('refunded','partially_refunded') or status = 'refunded'),
    'pay_on_collection_orders', (select count(*) from o where payment_status = 'pay_on_collection' and status not in ('cancelled','refunded')),
    'pay_on_collection_pence', (select coalesce(sum(total_pence),0) from o where payment_status = 'pay_on_collection' and status not in ('cancelled','refunded')),
    'pending_orders', (select count(*) from o where payment_status = 'awaiting_payment'),
    'pending_pence', (select coalesce(sum(total_pence),0) from o where payment_status = 'awaiting_payment'),
    'abandoned_orders', (select count(*) from o where payment_status in ('failed','expired')),
    'cancelled_orders', (select count(*) from o where status = 'cancelled' and payment_status not in ('failed','expired')),
    'collection_orders', (select count(*) from o where fulfilment = 'collection' and payment_status in ('paid','pay_on_collection','partially_refunded') and status not in ('cancelled','refunded')),
    'delivery_orders', (select count(*) from o where fulfilment = 'delivery' and payment_status in ('paid','pay_on_collection','partially_refunded') and status not in ('cancelled','refunded')),
    'weekend_menus', coalesce((select jsonb_agg(jsonb_build_object('item_name', item_name, 'quantity', qty, 'revenue_pence', rev)) from wk), '[]'::jsonb)
  ) into r;
  return r;
end $$;
revoke execute on function public.admin_report_summary(date,date) from public, anon;
grant execute on function public.admin_report_summary(date,date) to authenticated;

-- ============ Realtime for the live orders board ============
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'orders') then
    execute 'alter publication supabase_realtime add table public.orders';
  end if;
end $$;
