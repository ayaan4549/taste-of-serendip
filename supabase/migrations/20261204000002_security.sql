-- Taste of Serendip: Row Level Security, reports and storage

-- Enable RLS on every table
alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.categories enable row level security;
alter table public.menu_items enable row level security;
alter table public.menu_item_images enable row level security;
alter table public.item_variants enable row level security;
alter table public.item_extras enable row level security;
alter table public.allergens enable row level security;
alter table public.item_allergens enable row level security;
alter table public.opening_hours enable row level security;
alter table public.holiday_closures enable row level security;
alter table public.delivery_zones enable row level security;
alter table public.delivery_postcodes enable row level security;
alter table public.time_slots enable row level security;
alter table public.discount_codes enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.order_item_extras enable row level security;
alter table public.payments enable row level security;
alter table public.stripe_events enable row level security;
alter table public.order_status_history enable row level security;
alter table public.restaurant_settings enable row level security;
alter table public.site_pages enable row level security;
alter table public.reviews enable row level security;
alter table public.newsletter_subscribers enable row level security;

-- Profiles: users see/edit their own; admins see all
create policy "own profile read" on public.profiles for select to authenticated using (id = (select auth.uid()) or public.is_staff((select auth.uid())));
create policy "own profile update" on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- Roles: users can see their own roles; only admins manage roles
create policy "own roles read" on public.user_roles for select to authenticated using (user_id = (select auth.uid()) or public.has_role((select auth.uid()), 'admin'));
create policy "admin manage roles" on public.user_roles for all to authenticated using (public.has_role((select auth.uid()), 'admin')) with check (public.has_role((select auth.uid()), 'admin'));

-- Public catalogue & information (read-only for everyone, write for admins)
do $$
declare t text;
begin
  foreach t in array array['categories','menu_items','menu_item_images','item_variants','item_extras','allergens','item_allergens',
                           'opening_hours','holiday_closures','delivery_zones','delivery_postcodes','time_slots','restaurant_settings','site_pages']
  loop
    execute format('create policy "public read" on public.%I for select to anon, authenticated using (true)', t);
    execute format('create policy "admin insert" on public.%I for insert to authenticated with check (public.has_role((select auth.uid()), ''admin''))', t);
    execute format('create policy "admin update" on public.%I for update to authenticated using (public.has_role((select auth.uid()), ''admin'')) with check (public.has_role((select auth.uid()), ''admin''))', t);
    execute format('create policy "admin delete" on public.%I for delete to authenticated using (public.has_role((select auth.uid()), ''admin''))', t);
  end loop;
end $$;

-- Reviews: only published ones are public
create policy "public read published" on public.reviews for select to anon, authenticated using (is_published or public.is_staff((select auth.uid())));
create policy "admin manage reviews" on public.reviews for all to authenticated using (public.has_role((select auth.uid()), 'admin')) with check (public.has_role((select auth.uid()), 'admin'));

-- Discount codes: admin only (validated server-side at checkout)
create policy "admin manage discounts" on public.discount_codes for all to authenticated using (public.has_role((select auth.uid()), 'admin')) with check (public.has_role((select auth.uid()), 'admin'));

-- Orders: no public access. Signed-in customers can read their own. Staff read/update all.
-- Orders are only CREATED by the server checkout function (service role), never directly by browsers.
create policy "own orders read" on public.orders for select to authenticated using (user_id = (select auth.uid()) or public.is_staff((select auth.uid())));
create policy "staff update orders" on public.orders for update to authenticated using (public.is_staff((select auth.uid()))) with check (public.is_staff((select auth.uid())));

create policy "own order items read" on public.order_items for select to authenticated using (
  exists (select 1 from public.orders o where o.id = order_id and (o.user_id = (select auth.uid()) or public.is_staff((select auth.uid())))));
create policy "own order item extras read" on public.order_item_extras for select to authenticated using (
  exists (select 1 from public.order_items oi join public.orders o on o.id = oi.order_id
          where oi.id = order_item_id and (o.user_id = (select auth.uid()) or public.is_staff((select auth.uid())))));
create policy "own order history read" on public.order_status_history for select to authenticated using (
  exists (select 1 from public.orders o where o.id = order_id and (o.user_id = (select auth.uid()) or public.is_staff((select auth.uid())))));
create policy "staff add history note" on public.order_status_history for insert to authenticated with check (public.is_staff((select auth.uid())));

-- Payments & Stripe events: staff read only; written by server functions
create policy "staff read payments" on public.payments for select to authenticated using (public.is_staff((select auth.uid())));
-- stripe_events: no policies = no browser access at all

-- Newsletter: anyone may subscribe (consent text required by constraint); only admins can read the list
create policy "anyone subscribe" on public.newsletter_subscribers for insert to anon, authenticated with check (consent_text <> '' and unsubscribed_at is null);
create policy "admin read subscribers" on public.newsletter_subscribers for select to authenticated using (public.has_role((select auth.uid()), 'admin'));
create policy "admin update subscribers" on public.newsletter_subscribers for update to authenticated using (public.has_role((select auth.uid()), 'admin'));

-- ---------- Reports (admin only) ----------
-- Counts paid + pay-on-collection orders that were not cancelled.
create or replace function public.admin_sales_report(_from date, _to date, _bucket text default 'day')
returns table (period date, orders bigint, revenue_pence bigint, collection_orders bigint, delivery_orders bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff(auth.uid()) then raise exception 'not authorised'; end if;
  if _bucket not in ('day','week','month') then raise exception 'invalid bucket'; end if;
  return query
    select date_trunc(_bucket, (o.created_at at time zone 'Europe/London'))::date as period,
           count(*), coalesce(sum(o.total_pence),0)::bigint,
           count(*) filter (where o.fulfilment = 'collection'),
           count(*) filter (where o.fulfilment = 'delivery')
      from public.orders o
     where (o.created_at at time zone 'Europe/London')::date between _from and _to
       and o.payment_status in ('paid','pay_on_collection','partially_refunded')
       and o.status not in ('cancelled','refunded')
     group by 1 order by 1;
end $$;

create or replace function public.admin_best_sellers(_from date, _to date, _limit int default 10)
returns table (item_name text, quantity bigint, revenue_pence bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff(auth.uid()) then raise exception 'not authorised'; end if;
  return query
    select oi.item_name, sum(oi.quantity)::bigint, sum(oi.line_total_pence)::bigint
      from public.order_items oi join public.orders o on o.id = oi.order_id
     where (o.created_at at time zone 'Europe/London')::date between _from and _to
       and o.payment_status in ('paid','pay_on_collection','partially_refunded')
       and o.status not in ('cancelled','refunded')
     group by oi.item_name order by 2 desc limit _limit;
end $$;

revoke execute on function public.admin_sales_report(date,date,text) from public, anon;
revoke execute on function public.admin_best_sellers(date,date,int) from public, anon;
grant execute on function public.admin_sales_report(date,date,text) to authenticated;
grant execute on function public.admin_best_sellers(date,date,int) to authenticated;

-- Keep helper functions out of the public API surface where not needed
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.log_order_status() from public, anon, authenticated;

-- ---------- Storage: food photographs ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('menu-images', 'menu-images', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

create policy "admin upload menu images" on storage.objects for insert to authenticated
  with check (bucket_id = 'menu-images' and public.has_role((select auth.uid()), 'admin'));
create policy "admin update menu images" on storage.objects for update to authenticated
  using (bucket_id = 'menu-images' and public.has_role((select auth.uid()), 'admin'));
create policy "admin delete menu images" on storage.objects for delete to authenticated
  using (bucket_id = 'menu-images' and public.has_role((select auth.uid()), 'admin'));
