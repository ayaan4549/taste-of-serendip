-- =====================================================================================
-- Taste of Serendip · Office Lunch · Stage 3a ADD-ON: menu catalogue management (PROPOSED)
-- Prepared 7 Dec 2026 for review. NOT RUN on the shared Supabase database.
-- Runs only AFTER stage3a_APPLY.sql. Reversible with stage3a_addon_menu_catalogue_ROLLBACK.sql.
--
-- What this adds (all Office Lunch only, all reversible):
--   M1. A photo for each meal and each side dish (the day already has one).
--   M2. New or copied dishes ALWAYS start unapproved, whoever inserts them; changing only a
--       photo does not clear approval; reordering the two vegetable dishes keeps approval.
--   M3. Mark a single side dish (rice, a vegetable, dessert) unavailable on one date.
--   M4. Customers' menu shows meal/dish photos and dishes marked unavailable that day.
--   M5. Move a menu to another slot of the four-week rotation (swapping if the slot is taken),
--       or take it out of the rotation, in one safe step. Published menus can't be moved.
--   M6. Swap the order of the two vegetable dishes without losing their approval.
--   M7. Audit history also records calendar changes (closed days, sold out, unavailable dishes),
--       and which meal type a price change was for.
--
-- It does NOT: touch any existing non-Office-Lunch table, function, order or setting; publish
-- anything; create menus, dishes or orders; change prices; change checkout or payments.
-- =====================================================================================

begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';

do $pre$
begin
  if to_regclass('public.ol_day_templates') is null or to_regprocedure('public.ol_public_menu(date,date)') is null then
    raise exception 'PRE-FLIGHT M1 failed: Stage 3a is not installed';
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'ol_day_meals' and column_name = 'photo_path')
     or to_regclass('public.ol_date_dish_status') is not null then
    raise exception 'PRE-FLIGHT M2 failed: the menu catalogue add-on is already installed';
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.ol_day_dishes'::regclass and conname = 'ol_day_dishes_template_id_role_key' and not condeferrable) then
    raise exception 'PRE-FLIGHT M3 failed: ol_day_dishes_template_id_role_key is not as expected';
  end if;
end $pre$;

-- M1. Photos per meal and per dish (stored under office-lunch/ in the existing menu-images bucket).
alter table public.ol_day_meals add column photo_path text check (photo_path is null or photo_path like 'office-lunch/%');
alter table public.ol_day_dishes add column photo_path text check (photo_path is null or photo_path like 'office-lunch/%');

-- M6 needs the "one dish per role" rule to be checkable at the end of a statement.
alter table public.ol_day_dishes drop constraint ol_day_dishes_template_id_role_key;
alter table public.ol_day_dishes add constraint ol_day_dishes_template_id_role_key unique (template_id, role) deferrable initially immediate;

-- M2. Approval rules (replaces Stage 3a's ol_touch; same behaviour plus the three points above).
create or replace function public.ol_touch() returns trigger language plpgsql set search_path = public as $$
declare keep constant text[] := array['recipe_ok','ingredients_ok','allergens_ok','portion_ok','veg_recipe_ok','veg_ingredients_ok','veg_preparation_ok',
                                      'approved_by','approved_at','updated_at','is_offered','price_pence','costing_recipe_id','description','photo_path'];
begin
  new.updated_at := now();
  if tg_table_name in ('ol_day_meals', 'ol_day_dishes') then
    if tg_op = 'INSERT'
       or (current_setting('ol.keep_signoff', true) is distinct from 'on' and (to_jsonb(new) - keep) is distinct from (to_jsonb(old) - keep)) then
      new.recipe_ok := false; new.ingredients_ok := false; new.allergens_ok := false; new.portion_ok := false;
      new.veg_recipe_ok := false; new.veg_ingredients_ok := false; new.veg_preparation_ok := false;
      new.approved_by := null; new.approved_at := null;
    end if;
  end if;
  return new;
end $$;
create trigger ol_touch_insert before insert on public.ol_day_meals for each row execute function public.ol_touch();
create trigger ol_touch_insert before insert on public.ol_day_dishes for each row execute function public.ol_touch();

-- M3. A side dish unavailable on one date (meal types already have ol_date_meal_status).
create table public.ol_date_dish_status (
  service_date date not null check (extract(isodow from service_date) between 1 and 5),
  role text not null check (role in ('rice', 'vegetable_1', 'vegetable_2', 'dessert')),
  unavailable boolean not null default true,
  note text check (note is null or length(note) <= 200),
  updated_at timestamptz not null default now(),
  primary key (service_date, role)
);
alter table public.ol_date_dish_status enable row level security;
revoke all on public.ol_date_dish_status from public, anon, authenticated;
grant select, insert, update, delete on public.ol_date_dish_status to authenticated;
grant all on public.ol_date_dish_status to service_role;
create policy "ol staff read" on public.ol_date_dish_status for select to authenticated using (public.is_staff((select auth.uid())));
create policy "ol admin insert" on public.ol_date_dish_status for insert to authenticated with check (public.has_role((select auth.uid()), 'admin'));
create policy "ol admin update" on public.ol_date_dish_status for update to authenticated using (public.has_role((select auth.uid()), 'admin')) with check (public.has_role((select auth.uid()), 'admin'));
create policy "ol admin delete" on public.ol_date_dish_status for delete to authenticated using (public.has_role((select auth.uid()), 'admin'));
create trigger ol_touch before update on public.ol_date_dish_status for each row execute function public.ol_touch();
create trigger ol_date_lock before insert or update or delete on public.ol_date_dish_status for each row execute function public.ol_date_lock();

-- M7. Audit for tables without an id column (the existing audit function would record no
--     record id): date tables get "date · item", meal types get their code (e.g. chicken).
create function public.ol_audit_keyed() returns trigger language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); o jsonb; n jsonb; diff jsonb := '{}'::jsonb; k text; r jsonb;
begin
  if uid is null then return coalesce(new, old); end if;
  o := case when tg_op <> 'INSERT' then to_jsonb(old) end; n := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(n) loop
      if k <> 'updated_at' and (o -> k) is distinct from (n -> k) then diff := diff || jsonb_build_object(k, jsonb_build_object('from', o -> k, 'to', n -> k)); end if;
    end loop;
    if diff = '{}'::jsonb then return new; end if;
  else diff := coalesce(n, o); end if;
  r := coalesce(n, o);
  insert into public.admin_audit_log (actor, actor_email, action, table_name, record_id, changes)
  values (uid, (select email from auth.users where id = uid), lower(tg_op), tg_table_name,
          coalesce(r ->> 'code', concat_ws(' · ', r ->> 'service_date', coalesce(r ->> 'meal_type', r ->> 'role'))), diff);
  return coalesce(new, old);
end $$;
create trigger trg_audit after insert or update or delete on public.ol_date_overrides for each row execute function public.ol_audit_keyed();
create trigger trg_audit after insert or update or delete on public.ol_date_meal_status for each row execute function public.ol_audit_keyed();
create trigger trg_audit after insert or update or delete on public.ol_date_dish_status for each row execute function public.ol_audit_keyed();
drop trigger trg_audit on public.ol_meal_types;
create trigger trg_audit after insert or update or delete on public.ol_meal_types for each row execute function public.ol_audit_keyed();

-- M4. Customers' menu (replaces Stage 3a's ol_public_menu; identical apart from photos per
--     meal/dish, dish unavailability, and dishes listed rice → vegetables → dessert).
create or replace function public.ol_public_menu(_from date, _to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s public.ol_settings; d date; t uuid; out jsonb := '[]'; staff boolean := coalesce(public.is_staff(auth.uid()), false);
        st text; ov public.ol_date_overrides;
begin
  select * into s from public.ol_settings where id = 1;
  if not s.ordering_enabled and not staff then return jsonb_build_object('available', false, 'days', '[]'::jsonb); end if;
  if _to < _from or _to - _from > 31 then raise exception 'OL_RANGE: choose up to 31 days.' using errcode = 'P0001'; end if;
  for d in select g::date from generate_series(_from, _to, interval '1 day') g where extract(isodow from g) between 1 and 5 loop
    select * into ov from public.ol_date_overrides where service_date = d;
    t := null; st := 'open';
    if ov.is_closed or exists (select 1 from public.holiday_closures h where h.closure_date = d and h.applies_to = 'all') then st := 'closed';
    else
      t := coalesce(ov.template_id, (select id from public.ol_day_templates where kind = 'rotation' and week = public.ol_rotation_week(d) and weekday = extract(isodow from d)));
      if t is not null and not exists (select 1 from public.ol_day_templates where id = t and is_published) then t := null; end if;
      if now() >= public.ol_deadline(d) then st := 'ordering_closed';
      elsif d > (now() at time zone 'Europe/London')::date + s.days_ahead then st := 'too_far_ahead';
      elsif t is null then st := 'unavailable'; end if;
    end if;
    out := out || jsonb_build_array(jsonb_build_object(
      'date', d, 'status', st, 'deadline', public.ol_deadline(d), 'rotation_week', public.ol_rotation_week(d),
      'menu', case when t is null then null else (
        select jsonb_build_object('title', tp.title, 'description', tp.description, 'photo_path', tp.photo_path,
          'meals', coalesce((select jsonb_agg(jsonb_build_object(
              'meal_type', m.meal_type, 'name', mt.name, 'main_dish', m.main_dish_name, 'description', m.description,
              'price_pence', coalesce(m.price_pence, mt.default_price_pence), 'allergens', m.allergens,
              'halal_note', case when s.halal_wording_enabled then mt.halal_note end,
              'sold_out', coalesce(ms.sold_out, false), 'photo_path', m.photo_path) order by mt.sort_order)
            from public.ol_day_meals m join public.ol_meal_types mt on mt.code = m.meal_type and mt.is_active
            left join public.ol_date_meal_status ms on ms.service_date = d and ms.meal_type = m.meal_type
            where m.template_id = t and m.is_offered), '[]'::jsonb),
          'dishes', coalesce((select jsonb_agg(jsonb_build_object('role', x.role, 'name', x.name, 'allergens', x.allergens, 'photo_path', x.photo_path,
              'unavailable', coalesce(ds.unavailable, false), 'note', case when ds.unavailable then ds.note end)
              order by array_position(array['rice','vegetable_1','vegetable_2','dessert'], x.role))
            from public.ol_day_dishes x left join public.ol_date_dish_status ds on ds.service_date = d and ds.role = x.role
            where x.template_id = t), '[]'::jsonb))
        from public.ol_day_templates tp where tp.id = t) end));
  end loop;
  return jsonb_build_object('available', true, 'preview', not s.ordering_enabled, 'days', out);
end $$;

-- M5. Move a menu to a rotation slot (swap if taken), or out of the rotation (_week null).
create function public.ol_move_menu(_template uuid, _week integer, _weekday integer) returns void
language plpgsql security definer set search_path = public as $$
declare src public.ol_day_templates; other public.ol_day_templates;
begin
  if not coalesce(public.has_role(auth.uid(), 'admin'), false) then raise exception 'OL_ADMIN_ONLY: only an administrator can move menus.' using errcode = 'P0001'; end if;
  if (_week is null) <> (_weekday is null) or (_week is not null and (_week not between 1 and 4 or _weekday not between 1 and 5)) then
    raise exception 'OL_SLOT: choose week 1-4 and Monday-Friday.' using errcode = 'P0001';
  end if;
  select * into src from public.ol_day_templates where id = _template for update;
  if not found then raise exception 'OL_NOT_FOUND: that menu no longer exists.' using errcode = 'P0001'; end if;
  if _week is not null then
    select * into other from public.ol_day_templates where kind = 'rotation' and week = _week and weekday = _weekday and id <> _template for update;
  end if;
  if src.is_published or coalesce(other.is_published, false) then
    raise exception 'OL_PUBLISHED: unpublish the menus involved before moving them.' using errcode = 'P0001';
  end if;
  if _week is null then
    update public.ol_day_templates set kind = 'special', week = null, weekday = null where id = src.id;
    return;
  end if;
  if other.id is not null then
    update public.ol_day_templates set kind = 'special', week = null, weekday = null where id = other.id;
  end if;
  update public.ol_day_templates set kind = 'rotation', week = _week, weekday = _weekday where id = src.id;
  if other.id is not null and src.kind = 'rotation' then
    update public.ol_day_templates set kind = 'rotation', week = src.week, weekday = src.weekday where id = other.id;
  end if;
end $$;

-- M6. Swap vegetable dish 1 and 2 (display order only; approvals are kept).
create function public.ol_swap_vegetables(_template uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(public.has_role(auth.uid(), 'admin'), false) then raise exception 'OL_ADMIN_ONLY: only an administrator can change menus.' using errcode = 'P0001'; end if;
  set constraints public.ol_day_dishes_template_id_role_key deferred;
  perform set_config('ol.keep_signoff', 'on', true);
  update public.ol_day_dishes set role = case role when 'vegetable_1' then 'vegetable_2' else 'vegetable_1' end
   where template_id = _template and role in ('vegetable_1', 'vegetable_2');
  perform set_config('ol.keep_signoff', 'off', true);
  set constraints public.ol_day_dishes_template_id_role_key immediate;
end $$;

revoke all on function public.ol_move_menu(uuid, integer, integer), public.ol_swap_vegetables(uuid), public.ol_audit_keyed() from public, anon;
revoke all on function public.ol_audit_keyed() from authenticated;
grant execute on function public.ol_move_menu(uuid, integer, integer), public.ol_swap_vegetables(uuid) to authenticated;

commit;
