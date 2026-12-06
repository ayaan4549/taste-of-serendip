-- =====================================================================================
-- Taste of Serendip · Office Lunch · Stage 3a ROLLBACK (PROPOSED, NOT RUN)
-- Puts the shared database back exactly as it was before stage3a_APPLY.sql.
--
-- Safety: refuses to run if ANY Office Lunch order exists (genuine or test), so it can never
-- delete a customer order. Test-order clean-up, if ever needed, is a separate step that you
-- approve with exact order numbers.
-- =====================================================================================

begin;
set local lock_timeout = '10s';
set local statement_timeout = '120s';

do $guard$
declare genuine int; test int;
begin
  if to_regclass('public.ol_settings') is null then
    raise exception 'ROLLBACK STOPPED: Stage 3a is not installed (ol_settings not found). Nothing changed.';
  end if;
  select count(*) filter (where not is_test), count(*) filter (where is_test) into genuine, test
    from public.orders where order_type = 'office_lunch';
  if genuine > 0 then
    raise exception 'ROLLBACK STOPPED: % genuine Office Lunch order(s) exist. Customer orders are never deleted by rollback. Nothing changed.', genuine;
  end if;
  if test > 0 then
    raise exception 'ROLLBACK STOPPED: % Office Lunch test order(s) exist. Remove them first in a separately approved step. Nothing changed.', test;
  end if;
  if exists (select 1 from public.payments p join public.ol_checkout_days cd on cd.order_id = p.order_id) then
    raise exception 'ROLLBACK STOPPED: payment lines linked to Office Lunch exist. Nothing changed.';
  end if;
end $guard$;

-- 1. Guards on existing tables
drop trigger ol_orders_guard on public.orders;
drop trigger ol_payments_guard on public.payments;

-- 2. Order-type rule back to exactly its previous four values
alter table public.orders drop constraint orders_order_type_check;
alter table public.orders add constraint orders_order_type_check
  check (order_type in ('menu', 'weekend', 'special', 'event'));

-- 3. New tables (children first; no CASCADE, so nothing outside Office Lunch can be dropped)
drop table public.ol_order_diners;
drop table public.ol_order_meals;
drop table public.ol_checkout_days;
drop table public.ol_checkouts;
drop table public.ol_time_windows;
drop table public.ol_delivery_postcodes;
drop table public.ol_delivery_zones;
drop table public.ol_date_meal_status;
drop table public.ol_date_overrides;
drop table public.ol_day_dishes;
drop table public.ol_day_meals;
drop table public.ol_day_templates;
drop table public.ol_meal_types;
drop table public.ol_settings;

-- 4. New functions
drop function public.ol_place_checkout(jsonb, uuid);
drop function public.ol_customer_can_cancel(uuid);
drop function public.ol_public_menu(date, date);
drop function public.ol_public_settings();
drop function public.ol_report_counts(date, date);
drop function public.ol_payments_guard();
drop function public.ol_orders_guard();
drop function public.ol_frozen();
drop function public.ol_window_guard();
drop function public.ol_date_lock();
drop function public.ol_publish_guard();
drop function public.ol_menu_ready(uuid);
drop function public.ol_touch();
drop function public.ol_deadline(date);
drop function public.ol_rotation_week(date);

-- 5. Confirm nothing of Office Lunch remains
do $post$
begin
  if exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname like 'ol\_%')
     or exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'ol\_%')
     or exists (select 1 from pg_trigger where tgname like 'ol\_%') then
    raise exception 'ROLLBACK POST-CHECK failed: an ol_ object remains';
  end if;
  if (select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.orders'::regclass and conname = 'orders_order_type_check')
     <> $$CHECK ((order_type = ANY (ARRAY['menu'::text, 'weekend'::text, 'special'::text, 'event'::text])))$$ then
    raise exception 'ROLLBACK POST-CHECK failed: order-type rule not restored exactly';
  end if;
end $post$;

commit;
