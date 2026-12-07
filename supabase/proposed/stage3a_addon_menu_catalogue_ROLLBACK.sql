-- =====================================================================================
-- Taste of Serendip · Office Lunch · Stage 3a ADD-ON rollback (PROPOSED, NOT RUN)
-- Undoes stage3a_addon_menu_catalogue_APPLY.sql and puts Stage 3a back exactly as approved.
-- Stops without changing anything if dish photos or dish-availability entries have been saved,
-- so no menu information is lost by accident.
-- =====================================================================================
begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';

do $pre$
declare photos int; statuses int;
begin
  if to_regclass('public.ol_date_dish_status') is null then raise exception 'ROLLBACK STOPPED: the add-on is not installed'; end if;
  select (select count(*) from public.ol_day_meals where photo_path is not null) + (select count(*) from public.ol_day_dishes where photo_path is not null) into photos;
  select count(*) into statuses from public.ol_date_dish_status;
  if photos > 0 or statuses > 0 then
    raise exception 'ROLLBACK STOPPED: % dish photo(s) and % dish availability entr(ies) are saved; remove them first', photos, statuses;
  end if;
end $pre$;

drop function public.ol_move_menu(uuid, integer, integer);
drop function public.ol_swap_vegetables(uuid);
drop trigger trg_audit on public.ol_date_overrides;
drop trigger trg_audit on public.ol_date_meal_status;
drop trigger trg_audit on public.ol_meal_types;
create trigger trg_audit after insert or update or delete on public.ol_meal_types for each row execute function public.audit_row();
drop table public.ol_date_dish_status;
drop function public.ol_audit_keyed();
drop trigger ol_touch_insert on public.ol_day_meals;
drop trigger ol_touch_insert on public.ol_day_dishes;
alter table public.ol_day_dishes drop constraint ol_day_dishes_template_id_role_key;
alter table public.ol_day_dishes add constraint ol_day_dishes_template_id_role_key unique (template_id, role);
alter table public.ol_day_meals drop column photo_path;
alter table public.ol_day_dishes drop column photo_path;

-- Stage 3a's original functions, copied unchanged from stage3a_APPLY.sql:
create or replace function public.ol_touch() returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  if tg_table_name in ('ol_day_meals', 'ol_day_dishes') and tg_op = 'UPDATE' then
    if (to_jsonb(new) - array['recipe_ok','ingredients_ok','allergens_ok','portion_ok','veg_recipe_ok','veg_ingredients_ok','veg_preparation_ok','approved_by','approved_at','updated_at','is_offered','price_pence','costing_recipe_id','description'])
       is distinct from
       (to_jsonb(old) - array['recipe_ok','ingredients_ok','allergens_ok','portion_ok','veg_recipe_ok','veg_ingredients_ok','veg_preparation_ok','approved_by','approved_at','updated_at','is_offered','price_pence','costing_recipe_id','description']) then
      new.recipe_ok := false; new.ingredients_ok := false; new.allergens_ok := false; new.portion_ok := false;
      new.veg_recipe_ok := false; new.veg_ingredients_ok := false; new.veg_preparation_ok := false;
      new.approved_by := null; new.approved_at := null;
    end if;
  end if;
  return new;
end $$;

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
              'sold_out', coalesce(ms.sold_out, false)) order by mt.sort_order)
            from public.ol_day_meals m join public.ol_meal_types mt on mt.code = m.meal_type and mt.is_active
            left join public.ol_date_meal_status ms on ms.service_date = d and ms.meal_type = m.meal_type
            where m.template_id = t and m.is_offered), '[]'::jsonb),
          'dishes', coalesce((select jsonb_agg(jsonb_build_object('role', x.role, 'name', x.name, 'allergens', x.allergens) order by x.role)
            from public.ol_day_dishes x where x.template_id = t), '[]'::jsonb))
        from public.ol_day_templates tp where tp.id = t) end));
  end loop;
  return jsonb_build_object('available', true, 'preview', not s.ordering_enabled, 'days', out);
end $$;

commit;
