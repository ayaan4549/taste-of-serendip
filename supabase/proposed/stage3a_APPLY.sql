-- =====================================================================================
-- Taste of Serendip · Office Lunch Set Menu · Stage 3a database migration (PROPOSED)
-- Prepared 6 Dec 2026 for review. NOT RUN on the shared Supabase database.
--
-- What this does (all additive, all reversible with stage3a_ROLLBACK.sql):
--   A. Pre-flight checks: stops without changing anything if the shared database is not
--      exactly as expected.
--   B. 14 new tables, all named ol_..., with row level security switched on.
--   C. New functions, all named ol_..., with execute rights restricted.
--      Revision 2 (6 Dec, 21:20 review): read locks so admin changes can't alter a checkout mid-way; caller id
--      from the verified session; Office Lunch orders refused until the older checkout is retired.
--   D. Two Office Lunch-only guard triggers on existing tables (orders, payments).
--      They return immediately for every order that is not an Office Lunch order.
--   E. One existing rule widened: orders.order_type also accepts 'office_lunch'.
--   F. Starting rows: the single Office Lunch settings row (every switch OFF) and the
--      four meal types at the agreed prices. No menus, zones, windows or orders.
--
-- It does NOT: edit or delete any existing row; change any existing setting; change any
-- existing function; add any value to a fixed database type (enum); touch holiday_closures,
-- Stripe, opening hours, time slots or delivery zones; create any order.
-- =====================================================================================

begin;
set local lock_timeout = '10s';       -- never wait long behind a busy table
set local statement_timeout = '120s';

-- -------------------------------------------------------------------------------------
-- A. PRE-FLIGHT CHECKS (read-only; any failure stops the whole migration)
-- -------------------------------------------------------------------------------------
do $pre$
declare d text;
begin
  -- A1. The order-type rule must be exactly today's four values.
  select pg_get_constraintdef(oid) into d from pg_constraint
   where conrelid = 'public.orders'::regclass and conname = 'orders_order_type_check';
  if d is distinct from $$CHECK ((order_type = ANY (ARRAY['menu'::text, 'weekend'::text, 'special'::text, 'event'::text])))$$ then
    raise exception 'PRE-FLIGHT A1 failed: orders_order_type_check is not as expected: %', coalesce(d, '(missing)');
  end if;
  -- A2. No Office Lunch object may exist yet.
  if exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname like 'ol\_%') then
    raise exception 'PRE-FLIGHT A2 failed: a table, view or sequence named ol_... already exists';
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'ol\_%') then
    raise exception 'PRE-FLIGHT A2 failed: a function named ol_... already exists';
  end if;
  -- A3. No order may already use the new type.
  if exists (select 1 from public.orders where order_type = 'office_lunch') then
    raise exception 'PRE-FLIGHT A3 failed: office_lunch orders already exist';
  end if;
  -- A4. Values the design relies on must exist.
  if not ('unpaid' = any (enum_range(null::public.payment_status)::text[])) then raise exception 'PRE-FLIGHT A4 failed: payment status unpaid missing'; end if;
  if not ('confirmed' = any (enum_range(null::public.order_status)::text[])) then raise exception 'PRE-FLIGHT A4 failed: order status confirmed missing'; end if;
  if enum_range(null::public.payment_method)::text[] <> array['card','pay_on_collection'] then raise exception 'PRE-FLIGHT A4 failed: payment_method list changed'; end if;
  if to_regprocedure('public.is_staff(uuid)') is null or to_regprocedure('public.has_role(uuid,public.app_role)') is null or to_regprocedure('public.next_order_number()') is null then
    raise exception 'PRE-FLIGHT A4 failed: is_staff, has_role or next_order_number missing';
  end if;
  if to_regclass('public.recipes') is null then raise exception 'PRE-FLIGHT A4 failed: recipes table missing'; end if;
  -- A5. Trigger names used below must be free.
  if exists (select 1 from pg_trigger where tgname in ('ol_orders_guard', 'ol_payments_guard')) then
    raise exception 'PRE-FLIGHT A5 failed: an ol_ trigger already exists';
  end if;
end $pre$;

-- -------------------------------------------------------------------------------------
-- B. NEW TABLES
-- -------------------------------------------------------------------------------------

-- B1. Settings: exactly one row. Every switch starts OFF. Values you configure later (D1, D3,
--     D4, D12) start blank.
create table public.ol_settings (
  id smallint primary key default 1 check (id = 1),
  rotation_start_monday date check (rotation_start_monday is null or extract(isodow from rotation_start_monday) = 1),
  deadline_time time not null default '17:00',
  days_ahead integer not null default 14 check (days_ahead between 1 and 56),          -- D2: two weeks ahead
  ordering_enabled boolean not null default false,                                       -- A9: OFF until you approve
  delivery_enabled boolean not null default false,
  collection_enabled boolean not null default false,
  pay_on_collection_enabled boolean not null default false,
  pay_on_delivery_enabled boolean not null default false,                                -- A10: OFF by default
  card_enabled boolean not null default false constraint ol_settings_card_stays_off check (not card_enabled), -- A2: no card until the Stripe stage
  halal_wording_enabled boolean not null default false,                                  -- A4
  daily_meal_capacity integer check (daily_meal_capacity is null or daily_meal_capacity > 0),            -- D4 later
  max_meals_per_day_per_order integer check (max_meals_per_day_per_order is null or max_meals_per_day_per_order between 1 and 500), -- D12 later
  collection_address text check (collection_address is null or length(collection_address) <= 300),
  collection_instructions text check (collection_instructions is null or length(collection_instructions) <= 500),
  duplicate_warning_minutes integer not null default 15 check (duplicate_warning_minutes between 0 and 240),
  -- Point 6 / A11: no Office Lunch order of any kind (not even an admin test) until you confirm the older
  -- live checkout has been retired after the preview replaces the live site.
  legacy_checkout_retired boolean not null default false,
  legacy_checkout_retired_at timestamptz,
  legacy_checkout_retired_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint ol_settings_legacy_first check (not ordering_enabled or legacy_checkout_retired),
  constraint ol_settings_legacy_recorded check (not legacy_checkout_retired or (legacy_checkout_retired_at is not null and legacy_checkout_retired_by is not null))
);
comment on table public.ol_settings is 'Office Lunch: the single settings row. Independent of restaurant_settings (A3).';

-- B2. Meal types and their default prices (A6).
create table public.ol_meal_types (
  code text primary key check (code in ('vegetarian', 'chicken', 'fish', 'beef')),
  name text not null check (length(trim(name)) between 1 and 60),
  default_price_pence integer not null check (default_price_pence >= 0),
  food_type text not null check (food_type in ('vegetarian', 'poultry', 'fish', 'meat')),
  halal_note text check (halal_note is null or length(halal_note) <= 200),   -- never shown while halal wording is OFF
  sort_order integer not null default 0,
  is_active boolean not null default true,
  updated_at timestamptz not null default now()
);

-- B3. Daily menus: 20 rotation menus (week 1-4 x Mon-Fri) plus one-off special menus.
create table public.ol_day_templates (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'rotation' check (kind in ('rotation', 'special')),
  week smallint check (week between 1 and 4),
  weekday smallint check (weekday between 1 and 5),
  title text not null check (length(trim(title)) between 1 and 120),
  description text check (description is null or length(description) <= 1000),
  photo_path text check (photo_path is null or photo_path like 'office-lunch/%'),
  is_published boolean not null default false,                                   -- A7, A19: drafts
  published_at timestamptz,
  published_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ol_day_templates_kind_slots check ((kind = 'rotation') = (week is not null and weekday is not null))
);
create unique index ol_day_templates_one_per_slot on public.ol_day_templates (week, weekday) where kind = 'rotation';

-- B4. Each day's four meal options (main dish per meal type), with portion and sign-off (A17, A19).
create table public.ol_day_meals (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.ol_day_templates (id) on delete cascade,
  meal_type text not null references public.ol_meal_types (code),
  main_dish_name text not null check (length(trim(main_dish_name)) between 1 and 120),
  description text check (description is null or length(description) <= 500),
  portion_amount numeric(8,2) check (portion_amount is null or portion_amount > 0),
  portion_unit text check (portion_unit is null or portion_unit in ('g', 'ml', 'piece', 'serving')),
  recipe text check (recipe is null or length(recipe) <= 10000),
  ingredients text check (ingredients is null or length(ingredients) <= 4000),
  allergens text[] not null default '{}',
  price_pence integer check (price_pence is null or price_pence >= 0),          -- blank = default price
  is_offered boolean not null default false,
  recipe_ok boolean not null default false,
  ingredients_ok boolean not null default false,
  allergens_ok boolean not null default false,
  portion_ok boolean not null default false,
  veg_recipe_ok boolean not null default false,        -- A18: three vegetarian checks
  veg_ingredients_ok boolean not null default false,
  veg_preparation_ok boolean not null default false,
  approved_by uuid,
  approved_at timestamptz,
  costing_recipe_id uuid references public.recipes (id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (template_id, meal_type)
);

-- B5. Each day's rice, two vegetable dishes and dessert, with portion and sign-off.
create table public.ol_day_dishes (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.ol_day_templates (id) on delete cascade,
  role text not null check (role in ('rice', 'vegetable_1', 'vegetable_2', 'dessert')),
  name text not null check (length(trim(name)) between 1 and 120),
  menu_item_id uuid references public.menu_items (id) on delete set null,
  portion_amount numeric(8,2) check (portion_amount is null or portion_amount > 0),
  portion_unit text check (portion_unit is null or portion_unit in ('g', 'ml', 'piece', 'serving')),
  recipe text check (recipe is null or length(recipe) <= 10000),
  ingredients text check (ingredients is null or length(ingredients) <= 4000),
  allergens text[] not null default '{}',
  recipe_ok boolean not null default false,
  ingredients_ok boolean not null default false,
  allergens_ok boolean not null default false,
  portion_ok boolean not null default false,
  veg_recipe_ok boolean not null default false,
  veg_ingredients_ok boolean not null default false,
  veg_preparation_ok boolean not null default false,
  approved_by uuid,
  approved_at timestamptz,
  costing_recipe_id uuid references public.recipes (id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (template_id, role)
);

-- B6. Single-date changes: closed, menu swap, own deadline, own capacity. Office Lunch-only
--     closures live here, NOT in holiday_closures (the older live checkout treats every
--     holiday_closures row as closing evening ordering too).
create table public.ol_date_overrides (
  service_date date primary key check (extract(isodow from service_date) between 1 and 5),
  is_closed boolean not null default false,
  template_id uuid references public.ol_day_templates (id) on delete restrict,
  custom_deadline timestamptz,
  capacity_meals integer check (capacity_meals is null or capacity_meals >= 0),
  note text check (note is null or length(note) <= 300),
  updated_at timestamptz not null default now(),
  constraint ol_date_overrides_closed_or_swap check (not (is_closed and template_id is not null))
);

-- B7. Single-date meal status: sold out or capped.
create table public.ol_date_meal_status (
  service_date date not null check (extract(isodow from service_date) between 1 and 5),
  meal_type text not null references public.ol_meal_types (code),
  sold_out boolean not null default false,
  max_quantity integer check (max_quantity is null or max_quantity >= 0),
  updated_at timestamptz not null default now(),
  primary key (service_date, meal_type)
);

-- B8. Office delivery zones (separate from the evening delivery_zones, A3). Minimum per zone,
--     either meals or pence of food value (A15).
create table public.ol_delivery_zones (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 80),
  fee_pence integer not null default 0 check (fee_pence >= 0),                 -- charged once per delivery day
  minimum_type text check (minimum_type in ('meals', 'value')),
  minimum_amount integer check (minimum_amount is null or minimum_amount > 0),  -- meals, or pence
  is_active boolean not null default false,
  sort_order integer not null default 0,
  updated_at timestamptz not null default now(),
  constraint ol_delivery_zones_minimum_pair check ((minimum_type is null) = (minimum_amount is null))
);

-- B9. Postcode districts for each Office Lunch zone (a district belongs to one zone).
create table public.ol_delivery_postcodes (
  district text primary key check (district ~ '^[A-Z]{1,2}[0-9][0-9A-Z]?$'),
  zone_id uuid not null references public.ol_delivery_zones (id) on delete cascade
);

-- B10. Delivery and collection windows with their capacity.
create table public.ol_time_windows (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('delivery', 'collection')),
  start_time time not null,
  end_time time not null,
  weekdays smallint[] not null default '{1,2,3,4,5}' check (weekdays <@ array[1,2,3,4,5]::smallint[] and cardinality(weekdays) > 0),
  max_meals integer check (max_meals is null or max_meals > 0),
  is_active boolean not null default false,
  updated_at timestamptz not null default now(),
  constraint ol_time_windows_order check (end_time > start_time)
);

-- B11. One customer checkout covering one or more weekdays. Written only by ol_place_checkout.
create table public.ol_checkouts (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  idempotency_key text not null unique check (length(idempotency_key) between 16 and 100),
  basket_fingerprint text not null check (length(basket_fingerprint) between 16 and 128),
  is_test boolean not null default false,
  user_id uuid references auth.users (id) on delete set null,
  customer_name text not null check (length(trim(customer_name)) between 1 and 100),
  customer_email text not null check (customer_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  customer_phone text not null check (length(customer_phone) between 6 and 30),
  business_name text check (business_name is null or length(business_name) <= 120),
  fulfilment public.fulfilment_type not null,
  payment_choice text not null check (payment_choice in ('pay_on_collection', 'pay_on_delivery', 'card')),
  zone_id uuid references public.ol_delivery_zones (id) on delete restrict,
  address_line1 text, address_line2 text, city text, postcode text,
  delivery_instructions text check (delivery_instructions is null or length(delivery_instructions) <= 500),
  collection_notes text check (collection_notes is null or length(collection_notes) <= 500),
  total_pence integer not null default 0 check (total_pence >= 0),
  created_at timestamptz not null default now(),
  -- The exact choice is stored here (D16) and can never be the wrong one for the fulfilment (point 1).
  constraint ol_checkouts_choice_matches check (
    (payment_choice <> 'pay_on_delivery' or fulfilment = 'delivery') and
    (payment_choice <> 'pay_on_collection' or fulfilment = 'collection')),
  constraint ol_checkouts_delivery_address check (fulfilment = 'collection' or (address_line1 is not null and postcode is not null and zone_id is not null and business_name is not null)),
  constraint ol_checkouts_test_email check (not is_test or customer_email like '%@example.invalid')
);
create index ol_checkouts_email_recent on public.ol_checkouts (lower(customer_email), created_at desc);

-- B12. One row per daily order: links the order to its checkout and booked window.
create table public.ol_checkout_days (
  order_id uuid primary key references public.orders (id) on delete cascade,
  checkout_id uuid not null references public.ol_checkouts (id) on delete cascade,
  service_date date not null,
  window_id uuid not null references public.ol_time_windows (id) on delete restrict,
  meals integer not null check (meals > 0),
  food_value_pence integer not null check (food_value_pence >= 0),
  delivery_fee_pence integer not null default 0 check (delivery_fee_pence >= 0),
  payment_choice text not null check (payment_choice in ('pay_on_collection', 'pay_on_delivery', 'card')),
  unique (checkout_id, service_date)
);
create index ol_checkout_days_date on public.ol_checkout_days (service_date, window_id);

-- B13. A frozen copy of each meal line as ordered (menu, portions, allergens, price).
create table public.ol_order_meals (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  checkout_id uuid not null references public.ol_checkouts (id) on delete cascade,
  service_date date not null,
  rotation_week smallint,
  template_id uuid references public.ol_day_templates (id) on delete set null,
  menu_title text not null,
  meal_type text not null,
  meal_name text not null,
  main_dish_name text not null,
  main_portion text,
  sides jsonb not null default '[]',              -- rice, vegetables, dessert: name, portion, allergens
  allergens text[] not null default '{}',
  unit_price_pence integer not null check (unit_price_pence >= 0),
  quantity integer not null check (quantity between 1 and 500),
  line_total_pence integer not null check (line_total_pence >= 0),
  created_at timestamptz not null default now()
);
create index ol_order_meals_order on public.ol_order_meals (order_id);
create index ol_order_meals_date on public.ol_order_meals (service_date, meal_type);

-- B14. Optional name per meal ("Sarah - Chicken").
create table public.ol_order_diners (
  id uuid primary key default gen_random_uuid(),
  order_meal_id uuid not null references public.ol_order_meals (id) on delete cascade,
  seat_no integer not null check (seat_no >= 1),
  diner_name text not null check (length(trim(diner_name)) between 1 and 60),
  unique (order_meal_id, seat_no)
);

-- -------------------------------------------------------------------------------------
-- C. FUNCTIONS
-- -------------------------------------------------------------------------------------

-- C1. Rotation week for a date (1-4), or null before the start Monday / not configured.
create function public.ol_rotation_week(_d date) returns smallint
language sql stable set search_path = public as $$
  select case when s.rotation_start_monday is null or _d < s.rotation_start_monday then null
              else (((_d - s.rotation_start_monday) / 7) % 4 + 1)::smallint end
    from public.ol_settings s where s.id = 1
$$;

-- C2. Ordering deadline for a service date: a date override, else deadline time on the
--     previous weekday (Monday -> Friday), Europe/London.
create function public.ol_deadline(_d date) returns timestamptz
language sql stable set search_path = public as $$
  select coalesce(
    (select o.custom_deadline from public.ol_date_overrides o where o.service_date = _d),
    ((case when extract(isodow from _d) = 1 then _d - 3 else _d - 1 end)::timestamp
       + (select s.deadline_time from public.ol_settings s where s.id = 1)) at time zone 'Europe/London')
$$;

-- C3. Keep updated_at fresh; reset sign-off whenever recipe content changes (approval always
--     refers to the current content).
create function public.ol_touch() returns trigger language plpgsql set search_path = public as $$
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

-- C4. Publishing guard (A19): a menu can be published only when every offered meal and every
--     dish has recipe, ingredients, allergens and portion approved; the Vegetarian meal only
--     when it and all four dishes pass the three vegetarian checks (A18).
create function public.ol_menu_ready(_template uuid) returns text
language plpgsql stable set search_path = public as $$
declare r record;
begin
  if not exists (select 1 from public.ol_day_meals where template_id = _template and is_offered) then return 'No meal type is offered.'; end if;
  if (select count(*) from public.ol_day_dishes where template_id = _template) < 4 then return 'Rice, two vegetables and dessert are all needed.'; end if;
  for r in select main_dish_name n from public.ol_day_meals where template_id = _template and is_offered
             and not (recipe_ok and ingredients_ok and allergens_ok and portion_ok and portion_amount is not null and portion_unit is not null) loop
    return format('%s is not fully approved (recipe, ingredients, allergens and portion).', r.n);
  end loop;
  for r in select name n from public.ol_day_dishes where template_id = _template
             and not (recipe_ok and ingredients_ok and allergens_ok and portion_ok and portion_amount is not null and portion_unit is not null) loop
    return format('%s is not fully approved (recipe, ingredients, allergens and portion).', r.n);
  end loop;
  if exists (select 1 from public.ol_day_meals where template_id = _template and is_offered and meal_type = 'vegetarian') then
    if exists (select 1 from public.ol_day_meals where template_id = _template and meal_type = 'vegetarian' and not (veg_recipe_ok and veg_ingredients_ok and veg_preparation_ok))
       or exists (select 1 from public.ol_day_dishes where template_id = _template and not (veg_recipe_ok and veg_ingredients_ok and veg_preparation_ok)) then
      return 'The Vegetarian meal needs the three vegetarian checks on its main and all four dishes.';
    end if;
  end if;
  return null;
end $$;

create function public.ol_publish_guard() returns trigger language plpgsql set search_path = public as $$
declare problem text; t uuid;
begin
  if tg_table_name = 'ol_day_templates' then
    new.updated_at := now();
    if new.is_published and not coalesce(old.is_published, false) then
      problem := public.ol_menu_ready(new.id);
      if problem is not null then raise exception 'OL_NOT_READY: %', problem using errcode = 'P0001'; end if;
      new.published_at := now(); new.published_by := auth.uid();
    end if;
    return new;
  end if;
  -- An edit to a meal or dish of a published menu must leave it publishable; otherwise the
  -- menu is taken off sale automatically (unpublished) rather than showing unapproved food.
  t := coalesce(new.template_id, old.template_id);
  if exists (select 1 from public.ol_day_templates where id = t and is_published) and public.ol_menu_ready(t) is not null then
    update public.ol_day_templates set is_published = false where id = t;
  end if;
  return null;
end $$;

-- C5. Overlap guard for time windows of the same kind on a shared weekday.
create function public.ol_window_guard() returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  if exists (select 1 from public.ol_time_windows w
              where w.id <> new.id and w.kind = new.kind and w.weekdays && new.weekdays
                and w.start_time < new.end_time and new.start_time < w.end_time) then
    raise exception 'OL_WINDOW_OVERLAP: this window overlaps another % window on the same day.', new.kind using errcode = 'P0001';
  end if;
  return new;
end $$;

-- C5b. Single-date changes (closed, swap, sold out, cap, deadline, capacity) take the same per-date lock as
--      checkouts, so an admin change and a checkout for the same date happen one after the other.
create function public.ol_date_lock() returns trigger language plpgsql set search_path = public as $$
declare d date;
begin
  foreach d in array array_remove(array[(case when tg_op <> 'INSERT' then old.service_date end), (case when tg_op <> 'DELETE' then new.service_date end)], null) loop
    perform pg_advisory_xact_lock(20300, d - date '2000-01-01');
  end loop;
  return coalesce(new, old);
end $$;

-- C6. Order copies can never be edited once written.
create function public.ol_frozen() returns trigger language plpgsql set search_path = public as $$
begin
  raise exception 'OL_FROZEN: order copies cannot be changed after they are saved.' using errcode = 'P0001';
end $$;

-- C7. Guard on the existing orders table, Office Lunch rows only (returns at once otherwise).
--     - Office Lunch never uses the older 'pay_on_collection' payment status (older reports
--       count it as a completed sale).
--     - D18: an Office Lunch order cannot be marked completed while money is owed.
create function public.ol_orders_guard() returns trigger language plpgsql set search_path = public as $$
begin
  if new.order_type is distinct from 'office_lunch' then return new; end if;
  if tg_op = 'UPDATE' and old.order_type is distinct from 'office_lunch' then
    raise exception 'OL_TYPE: an existing order cannot be changed into an Office Lunch order.' using errcode = 'P0001';
  end if;
  if new.payment_status = 'pay_on_collection' then
    raise exception 'OL_PAYMENT_STATUS: Office Lunch orders stay "unpaid" until staff record the money.' using errcode = 'P0001';
  end if;
  if new.status = 'completed' and (tg_op = 'INSERT' or old.status is distinct from 'completed')
     and new.amount_paid_pence < new.total_pence then
    raise exception 'OL_UNPAID: record the payment before marking this Office Lunch order completed.' using errcode = 'P0001';
  end if;
  return new;
end $$;

-- C8. Guard on the existing payments table: no payment line, of any kind, for an Office Lunch
--     test order (A1, A20). Every other order is unaffected.
create function public.ol_payments_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.orders o where o.id = new.order_id and o.order_type = 'office_lunch' and o.is_test) then
    raise exception 'OL_TEST_PAYMENT: test orders cannot have payments recorded.' using errcode = 'P0001';
  end if;
  return new;
end $$;

-- C9. Office Lunch count for the existing Reports page, using exactly admin_report_v2's filter
--     (placed in the period, Europe/London date, not test, confirmed to completed).
create function public.ol_report_counts(_from date, _to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff(auth.uid()) then raise exception 'not authorised'; end if;
  return jsonb_build_object('office_lunch_orders',
    (select count(*) from public.orders
      where (created_at at time zone 'Europe/London')::date between _from and _to and not is_test
        and order_type = 'office_lunch'
        and status::text in ('confirmed','preparing','ready_for_collection','out_for_delivery','completed')));
end $$;

-- C10. Customer-facing settings (no internal values).
create function public.ol_public_settings() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'available', s.ordering_enabled or coalesce(public.is_staff(auth.uid()), false),
    'ordering_enabled', s.ordering_enabled,
    'deadline_time', to_char(s.deadline_time, 'HH24:MI'),
    'days_ahead', s.days_ahead,
    'delivery', s.delivery_enabled and s.pay_on_delivery_enabled,          -- A10: no delivery without a delivery payment method
    'collection', s.collection_enabled and s.pay_on_collection_enabled,
    'pay_on_collection', s.pay_on_collection_enabled,
    'pay_on_delivery', s.pay_on_delivery_enabled,
    'collection_address', s.collection_address,
    'collection_instructions', s.collection_instructions)
  from public.ol_settings s where s.id = 1
$$;

-- C11. Customer-facing menu for a date range (max 31 days). Only published menus; nothing at
--      all while the Office Lunch switch is OFF, except for staff previewing (A8, A9).
--      Recipes, ingredient lists and sign-off details are never returned.
create function public.ol_public_menu(_from date, _to date) returns jsonb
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

-- C12. Place a whole checkout, all-or-nothing (A5), with per-date locks (A13).
--      Called only by the office-lunch server function (service role). It recalculates every
--      price itself and ignores any price sent by a browser.
--      _caller is the signed-in user's id, taken by the server function from the verified session (never from
--      the order data). It decides user_id, and whether a test order is allowed (administrators only).
create function public.ol_place_checkout(_p jsonb, _caller uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s public.ol_settings; ck public.ol_checkouts; existing public.ol_checkouts;
  test boolean := coalesce((_p->>'is_test')::boolean, false);
  is_admin boolean := _caller is not null and public.has_role(_caller, 'admin');
  ful public.fulfilment_type; choice text := _p->>'payment_choice';
  zone public.ol_delivery_zones; v_district text; pc text;
  dday jsonb; dmeal jsonb; d date; dates date[]; t uuid; tp public.ol_day_templates; ov public.ol_date_overrides;
  w public.ol_time_windows; m record; ms public.ol_date_meal_status;
  qty int; day_meals int; day_value int; fee int; cap int; used int; grand int := 0;
  oid uuid; onum text; result jsonb := '[]'; sides jsonb; om_id uuid; nm text; seat int;
  dup text; priced jsonb := '{}';
begin
  perform set_config('lock_timeout', '5s', true);   -- any wait (repeat key, date lock) gives up after 5 seconds
  if test and not is_admin then
    raise exception 'OL_TEST_NOT_ALLOWED: test orders can only be placed by an administrator.' using errcode = 'P0001'; end if;
  if _caller is not null and not exists (select 1 from auth.users where id = _caller) then
    raise exception 'OL_CALLER: unknown account.' using errcode = 'P0001'; end if;
  -- Read lock on the settings row: an admin settings change waits until this checkout is finished.
  select * into s from public.ol_settings where id = 1 for share;
  if not s.legacy_checkout_retired then
    raise exception 'OL_LEGACY_ACTIVE: Office Lunch orders are not possible until the older checkout has been retired.' using errcode = 'P0001'; end if;
  -- 1. Repeat of an earlier checkout? Return it (or refuse if the basket differs).
  select * into existing from public.ol_checkouts where idempotency_key = _p->>'idempotency_key';
  if found then
    if existing.basket_fingerprint <> _p->>'basket_fingerprint' then
      raise exception 'OL_KEY_REUSED: this checkout was already placed with a different basket.' using errcode = 'P0001';
    end if;
    return jsonb_build_object('already_submitted', true, 'reference', existing.reference, 'checkout_id', existing.id, 'total_pence', existing.total_pence,
      'days', (select jsonb_agg(jsonb_build_object('date', cd.service_date, 'order_id', o.id, 'order_number', o.order_number, 'total_pence', o.total_pence) order by cd.service_date)
                 from public.ol_checkout_days cd join public.orders o on o.id = cd.order_id where cd.checkout_id = existing.id));
  end if;

  -- 2. Switches and choices.
  if not s.ordering_enabled and not test then raise exception 'OL_OFF: Office Lunch ordering is not open.' using errcode = 'P0001'; end if;
  ful := (_p->>'fulfilment')::public.fulfilment_type;
  if ful = 'delivery' and not (s.delivery_enabled and s.pay_on_delivery_enabled) then
    raise exception 'OL_NO_DELIVERY: delivery is not available.' using errcode = 'P0001'; end if;   -- A10
  if ful = 'collection' and not (s.collection_enabled and s.pay_on_collection_enabled) then
    raise exception 'OL_NO_COLLECTION: collection is not available.' using errcode = 'P0001'; end if;
  if choice is distinct from (case when ful = 'delivery' then 'pay_on_delivery' else 'pay_on_collection' end) then
    raise exception 'OL_PAYMENT_CHOICE: choose % for this order.', case when ful = 'delivery' then 'Pay on Delivery' else 'Pay on Collection' end using errcode = 'P0001'; end if;
  if s.daily_meal_capacity is null then raise exception 'OL_NOT_CONFIGURED: daily capacity is not set.' using errcode = 'P0001'; end if;
  if ful = 'delivery' then
    pc := upper(regexp_replace(coalesce(_p#>>'{address,postcode}', ''), '\s', '', 'g'));
    if pc !~ '^[A-Z]{1,2}[0-9][0-9A-Z]?[0-9][A-Z]{2}$' then raise exception 'OL_POSTCODE: please enter a valid UK postcode.' using errcode = 'P0001'; end if;
    v_district := left(pc, length(pc) - 3);
    select z.* into zone from public.ol_delivery_postcodes p join public.ol_delivery_zones z on z.id = p.zone_id where p.district = v_district and z.is_active for share of z;
    if not found then raise exception 'OL_OUT_OF_AREA: we don''t deliver Office Lunch to % yet.', v_district using errcode = 'P0001'; end if;
  end if;

  -- 3. Possible duplicate (new tab, same email, same dates, recent): warn unless confirmed.
  select array_agg(distinct (x->>'date')::date order by (x->>'date')::date) into dates from jsonb_array_elements(_p->'days') x;
  if dates is null or cardinality(dates) <> jsonb_array_length(_p->'days') then raise exception 'OL_DAYS: each day may appear once.' using errcode = 'P0001'; end if;
  if s.duplicate_warning_minutes > 0 and not coalesce((_p->>'confirm_duplicate')::boolean, false) then
    select c.reference into dup from public.ol_checkouts c join public.ol_checkout_days cd on cd.checkout_id = c.id
     where lower(c.customer_email) = lower(_p#>>'{customer,email}') and c.is_test = test
       and c.created_at > now() - make_interval(mins => s.duplicate_warning_minutes) and cd.service_date = any (dates)
       and exists (select 1 from public.orders o where o.id = cd.order_id and o.status::text <> 'cancelled') limit 1;
    if dup is not null then raise exception 'OL_POSSIBLE_DUPLICATE: you placed % for these dates a few minutes ago.', dup using errcode = 'P0001'; end if;
  end if;

  -- 4. Claim the one-time key first: a simultaneous repeat waits here for the first one.
  --    If the first one saved, this one returns the first one's result instead of a second order.
  begin
  insert into public.ol_checkouts (reference, idempotency_key, basket_fingerprint, is_test, user_id, customer_name, customer_email, customer_phone,
     business_name, fulfilment, payment_choice, zone_id, address_line1, address_line2, city, postcode, delivery_instructions, collection_notes)
  values ('OL-' || to_char(now() at time zone 'Europe/London', 'YYMMDD') || '-' || upper(substr(md5(gen_random_uuid()::text), 1, 6)),
     _p->>'idempotency_key', _p->>'basket_fingerprint', test, _caller,          -- never taken from the order data
     trim(_p#>>'{customer,name}'), lower(trim(_p#>>'{customer,email}')), trim(_p#>>'{customer,phone}'), nullif(trim(_p#>>'{customer,business_name}'), ''),
     ful, choice, zone.id, nullif(trim(_p#>>'{address,line1}'), ''), nullif(trim(_p#>>'{address,line2}'), ''), nullif(trim(_p#>>'{address,city}'), ''),
     case when ful = 'delivery' then left(pc, length(pc) - 3) || ' ' || right(pc, 3) end,
     nullif(trim(_p#>>'{address,instructions}'), ''), nullif(trim(_p->>'collection_notes'), ''))
  returning * into ck;
  exception when unique_violation then
    if exists (select 1 from public.ol_checkouts where idempotency_key = _p->>'idempotency_key') then
      return public.ol_place_checkout(_p, _caller);   -- now finds the saved checkout in step 1 and returns it
    end if;
    raise;
  end;

  -- 5. Lock every date of the checkout, in date order (A13). Waits at most 5 seconds.
  foreach d in array dates loop
    perform pg_advisory_xact_lock(20300, d - date '2000-01-01');
  end loop;

  -- 6. Each day: re-check everything under the lock, then write its order.
  for dday in select x from jsonb_array_elements(_p->'days') x order by (x->>'date')::date loop
    d := (dday->>'date')::date;
    if extract(isodow from d) not between 1 and 5 then raise exception 'OL_WEEKEND: % is not a weekday.', d using errcode = 'P0001'; end if;
    if d > (now() at time zone 'Europe/London')::date + s.days_ahead then raise exception 'OL_TOO_FAR: % is too far ahead.', d using errcode = 'P0001'; end if;
    if now() >= public.ol_deadline(d) then raise exception 'OL_DEADLINE: ordering for % has closed.', to_char(d, 'Dy DD Mon') using errcode = 'P0001'; end if;
    select * into ov from public.ol_date_overrides where service_date = d;
    if ov.is_closed or exists (select 1 from public.holiday_closures h where h.closure_date = d and h.applies_to = 'all') then
      raise exception 'OL_CLOSED: we are closed on %.', to_char(d, 'Dy DD Mon') using errcode = 'P0001'; end if;
    t := coalesce(ov.template_id, (select id from public.ol_day_templates where kind = 'rotation' and week = public.ol_rotation_week(d) and weekday = extract(isodow from d)));
    select * into tp from public.ol_day_templates where id = t and is_published for share;
    if not found then raise exception 'OL_NO_MENU: there is no menu on sale for %.', to_char(d, 'Dy DD Mon') using errcode = 'P0001'; end if;

    select * into w from public.ol_time_windows where id = (dday->>'window_id')::uuid and is_active and kind = ful::text and extract(isodow from d)::smallint = any (weekdays) for share;
    if not found then raise exception 'OL_WINDOW: please choose an available time for %.', to_char(d, 'Dy DD Mon') using errcode = 'P0001'; end if;

    day_meals := 0; day_value := 0; priced := '{}';
    for dmeal in select y from jsonb_array_elements(dday->'meals') y loop
      qty := (dmeal->>'quantity')::int;
      if qty is null or qty < 1 or qty > 500 then raise exception 'OL_QUANTITY: quantities must be between 1 and 500.' using errcode = 'P0001'; end if;
      select dm.*, mt.name mt_name, coalesce(dm.price_pence, mt.default_price_pence) price into m
        from public.ol_day_meals dm join public.ol_meal_types mt on mt.code = dm.meal_type and mt.is_active
       where dm.template_id = t and dm.meal_type = dmeal->>'meal_type' and dm.is_offered
         for share of dm, mt;   -- price and availability cannot change until this checkout is finished
      if not found then raise exception 'OL_MEAL: % is not available on %.', dmeal->>'meal_type', to_char(d, 'Dy DD Mon') using errcode = 'P0001'; end if;
      select * into ms from public.ol_date_meal_status where service_date = d and meal_type = m.meal_type;
      if ms.sold_out then raise exception 'OL_SOLD_OUT: % is sold out on %.', m.mt_name, to_char(d, 'Dy DD Mon') using errcode = 'P0001'; end if;
      if ms.max_quantity is not null and not test then
        select coalesce(sum(om.quantity), 0) into used from public.ol_order_meals om join public.orders o on o.id = om.order_id
         where om.service_date = d and om.meal_type = m.meal_type and not o.is_test
           and o.status::text in ('confirmed','preparing','ready_for_collection','out_for_delivery','completed');
        if used + qty > ms.max_quantity then raise exception 'OL_MEAL_FULL: only % % left on %.', greatest(ms.max_quantity - used, 0), m.mt_name, to_char(d, 'Dy DD Mon') using errcode = 'P0001'; end if;
      end if;
      if jsonb_array_length(coalesce(dmeal->'names', '[]')) > qty then raise exception 'OL_NAMES: more names than meals.' using errcode = 'P0001'; end if;
      day_meals := day_meals + qty; day_value := day_value + qty * m.price;
      priced := priced || jsonb_build_object(m.meal_type, m.price);   -- the exact validated price, reused when writing
    end loop;
    if day_meals = 0 then raise exception 'OL_EMPTY_DAY: % has no meals.', to_char(d, 'Dy DD Mon') using errcode = 'P0001'; end if;
    if s.max_meals_per_day_per_order is not null and day_meals > s.max_meals_per_day_per_order then
      raise exception 'OL_ORDER_LIMIT: up to % meals per day per order.', s.max_meals_per_day_per_order using errcode = 'P0001'; end if;

    -- Capacity (genuine orders only, counted fresh under the lock).
    cap := coalesce(ov.capacity_meals, s.daily_meal_capacity);
    select coalesce(sum(om.quantity), 0) into used from public.ol_order_meals om join public.orders o on o.id = om.order_id
     where om.service_date = d and not o.is_test and o.status::text in ('confirmed','preparing','ready_for_collection','out_for_delivery','completed');
    if used + day_meals > cap then raise exception 'OL_FULL: only % meals left on %.', greatest(cap - used, 0), to_char(d, 'Dy DD Mon') using errcode = 'P0001'; end if;
    if w.max_meals is not null then
      select coalesce(sum(cd.meals), 0) into used from public.ol_checkout_days cd join public.orders o on o.id = cd.order_id
       where cd.service_date = d and cd.window_id = w.id and not o.is_test and o.status::text in ('confirmed','preparing','ready_for_collection','out_for_delivery','completed');
      if used + day_meals > w.max_meals then raise exception 'OL_WINDOW_FULL: only % meals left in the % time on %.', greatest(w.max_meals - used, 0), to_char(w.start_time, 'HH24:MI'), to_char(d, 'Dy DD Mon') using errcode = 'P0001'; end if;
    end if;

    -- Delivery minimum, checked for this day on its own (A15), and the day's fee.
    fee := 0;
    if ful = 'delivery' then
      fee := zone.fee_pence;
      if zone.minimum_type = 'meals' and day_meals < zone.minimum_amount then
        raise exception 'OL_MINIMUM: % needs at least % meals for delivery.', to_char(d, 'Dy DD Mon'), zone.minimum_amount using errcode = 'P0001'; end if;
      if zone.minimum_type = 'value' and day_value < zone.minimum_amount then
        raise exception 'OL_MINIMUM: % needs at least £% of food for delivery.', to_char(d, 'Dy DD Mon'), to_char(zone.minimum_amount / 100.0, 'FM999990.00') using errcode = 'P0001'; end if;
    end if;

    -- Write the day's order (status confirmed, payment unpaid: D5, A20).
    insert into public.orders (order_number, user_id, idempotency_key, tracking_token_hash, customer_name, customer_email, customer_phone,
       fulfilment, scheduled_date, slot_start, slot_end, address_line1, address_line2, city, postcode, delivery_instructions, order_notes,
       items_subtotal_pence, delivery_fee_pence, total_pence, payment_method, payment_status, status, order_type, is_test, confirmed_at)
    values (public.next_order_number(), ck.user_id, ck.idempotency_key || ':' || d, encode(extensions.digest(gen_random_uuid()::text, 'sha256'), 'hex'),
       ck.customer_name, ck.customer_email, ck.customer_phone, ful, d, w.start_time, w.end_time,
       ck.address_line1, ck.address_line2, ck.city, ck.postcode, ck.delivery_instructions, nullif(trim(dday->>'notes'), ''),
       day_value, fee, day_value + fee, 'pay_on_collection'::public.payment_method,   -- D16: general field = pay in person; exact choice in ol_checkouts
       'unpaid', 'confirmed', 'office_lunch', test, now())
    returning id, order_number into oid, onum;

    insert into public.ol_checkout_days (order_id, checkout_id, service_date, window_id, meals, food_value_pence, delivery_fee_pence, payment_choice)
    values (oid, ck.id, d, w.id, day_meals, day_value, fee, choice);

    select coalesce(jsonb_agg(jsonb_build_object('role', x.role, 'name', x.name, 'portion', x.portion_amount::text || ' ' || x.portion_unit, 'allergens', x.allergens) order by x.role), '[]')
      into sides from public.ol_day_dishes x where x.template_id = t;

    for dmeal in select y from jsonb_array_elements(dday->'meals') y loop
      qty := (dmeal->>'quantity')::int;
      select dm.*, mt.name mt_name, (priced->>dm.meal_type)::int price into m
        from public.ol_day_meals dm join public.ol_meal_types mt on mt.code = dm.meal_type where dm.template_id = t and dm.meal_type = dmeal->>'meal_type';
      if m.price is null then raise exception 'OL_INTERNAL: validated price missing.' using errcode = 'P0001'; end if;
      insert into public.ol_order_meals (order_id, checkout_id, service_date, rotation_week, template_id, menu_title, meal_type, meal_name, main_dish_name,
         main_portion, sides, allergens, unit_price_pence, quantity, line_total_pence)
      values (oid, ck.id, d, tp.week, t, tp.title, m.meal_type, m.mt_name, m.main_dish_name, m.portion_amount::text || ' ' || m.portion_unit, sides,
         (select coalesce(array_agg(distinct a), '{}') from (select unnest(m.allergens) a union select unnest(x.allergens) from public.ol_day_dishes x where x.template_id = t) u),
         m.price, qty, qty * m.price)
      returning id into om_id;
      seat := 0;
      for nm in select trim(v) from jsonb_array_elements_text(coalesce(dmeal->'names', '[]')) v loop
        seat := seat + 1;
        if nm <> '' then insert into public.ol_order_diners (order_meal_id, seat_no, diner_name) values (om_id, seat, left(nm, 60)); end if;
      end loop;
      -- One line in the existing order_items table (its live limit is 10,000 per line; Office Lunch allows 500).
      insert into public.order_items (order_id, item_name, variant_name, unit_price_pence, quantity, line_total_pence)
      values (oid, 'Office Lunch · ' || m.mt_name, m.main_dish_name, m.price, qty, qty * m.price);
    end loop;

    grand := grand + day_value + fee;
    result := result || jsonb_build_array(jsonb_build_object('date', d, 'order_id', oid, 'order_number', onum, 'total_pence', day_value + fee));
  end loop;

  -- 7. Money check: the total the customer saw must equal the total just written.
  if (_p->>'expected_total_pence')::int is distinct from grand then
    raise exception 'OL_PRICE_CHANGED: the total is now £%. Please review your order.', to_char(grand / 100.0, 'FM999990.00') using errcode = 'P0001';
  end if;
  -- Consistency proof: every daily order total = its meal lines + its fee, and the checkout total = the days.
  if exists (select 1 from public.ol_checkout_days cd join public.orders o on o.id = cd.order_id
              where cd.checkout_id = ck.id and (o.total_pence <> cd.food_value_pence + cd.delivery_fee_pence
                 or cd.food_value_pence <> (select sum(line_total_pence) from public.ol_order_meals om where om.order_id = o.id)
                 or o.items_subtotal_pence <> (select sum(line_total_pence) from public.order_items oi where oi.order_id = o.id))) then
    raise exception 'OL_INTERNAL: totals do not add up; nothing saved.' using errcode = 'P0001'; end if;
  update public.ol_checkouts set total_pence = grand where id = ck.id;
  return jsonb_build_object('already_submitted', false, 'reference', ck.reference, 'checkout_id', ck.id, 'total_pence', grand, 'days', result);
end $$;

-- C13. Can the customer still cancel this Office Lunch order? (used by customer-order, D11)
create function public.ol_customer_can_cancel(_order uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select o.order_type = 'office_lunch' and o.status = 'confirmed' and o.amount_paid_pence = 0 and now() < public.ol_deadline(o.scheduled_date)
                     from public.orders o where o.id = _order), false)
$$;

-- -------------------------------------------------------------------------------------
-- Triggers
-- -------------------------------------------------------------------------------------
create trigger ol_touch before update on public.ol_settings for each row execute function public.ol_touch();
create trigger ol_touch before update on public.ol_meal_types for each row execute function public.ol_touch();
create trigger ol_touch before update on public.ol_day_meals for each row execute function public.ol_touch();
create trigger ol_touch before update on public.ol_day_dishes for each row execute function public.ol_touch();
create trigger ol_touch before update on public.ol_date_overrides for each row execute function public.ol_touch();
create trigger ol_touch before update on public.ol_date_meal_status for each row execute function public.ol_touch();
create trigger ol_touch before update on public.ol_delivery_zones for each row execute function public.ol_touch();
create trigger ol_publish_guard before insert or update on public.ol_day_templates for each row execute function public.ol_publish_guard();
create trigger ol_publish_recheck after insert or update or delete on public.ol_day_meals for each row execute function public.ol_publish_guard();
create trigger ol_publish_recheck after insert or update or delete on public.ol_day_dishes for each row execute function public.ol_publish_guard();
create trigger ol_window_guard before insert or update on public.ol_time_windows for each row execute function public.ol_window_guard();
create trigger ol_date_lock before insert or update or delete on public.ol_date_overrides for each row execute function public.ol_date_lock();
create trigger ol_date_lock before insert or update or delete on public.ol_date_meal_status for each row execute function public.ol_date_lock();
create trigger ol_frozen before update on public.ol_order_meals for each row execute function public.ol_frozen();
create trigger ol_frozen before update on public.ol_order_diners for each row execute function public.ol_frozen();
create trigger ol_frozen before update on public.ol_checkout_days for each row execute function public.ol_frozen();
-- Existing tables (Office Lunch rows only):
create trigger ol_orders_guard before insert or update on public.orders for each row execute function public.ol_orders_guard();
create trigger ol_payments_guard before insert on public.payments for each row execute function public.ol_payments_guard();
-- Audit trail for settings and menu edits, using the existing audit function:
create trigger trg_audit after insert or update or delete on public.ol_settings for each row execute function public.audit_row();
create trigger trg_audit after insert or update or delete on public.ol_meal_types for each row execute function public.audit_row();
create trigger trg_audit after insert or update or delete on public.ol_day_templates for each row execute function public.audit_row();
create trigger trg_audit after insert or update or delete on public.ol_day_meals for each row execute function public.audit_row();
create trigger trg_audit after insert or update or delete on public.ol_day_dishes for each row execute function public.audit_row();
create trigger trg_audit after insert or update or delete on public.ol_delivery_zones for each row execute function public.audit_row();
create trigger trg_audit after insert or update or delete on public.ol_time_windows for each row execute function public.audit_row();

-- -------------------------------------------------------------------------------------
-- E. EXISTING RULE WIDENED: orders.order_type also accepts 'office_lunch'.
--    Added as NOT VALID, then validated: validation only reads existing rows, changes none,
--    and does not block normal reading or writing of orders while it runs.
-- -------------------------------------------------------------------------------------
alter table public.orders drop constraint orders_order_type_check;
alter table public.orders add constraint orders_order_type_check
  check (order_type in ('menu', 'weekend', 'special', 'event', 'office_lunch')) not valid;
alter table public.orders validate constraint orders_order_type_check;

-- -------------------------------------------------------------------------------------
-- Security: row level security on every new table; staff read, administrators change
-- settings and menus; nobody writes orders directly (only ol_place_checkout).
-- -------------------------------------------------------------------------------------
do $sec$
declare t text;
begin
  foreach t in array array['ol_settings','ol_meal_types','ol_day_templates','ol_day_meals','ol_day_dishes','ol_date_overrides','ol_date_meal_status',
                           'ol_delivery_zones','ol_delivery_postcodes','ol_time_windows','ol_checkouts','ol_checkout_days','ol_order_meals','ol_order_diners'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('create policy "ol staff read" on public.%I for select to authenticated using (public.is_staff((select auth.uid())))', t);
  end loop;
  -- Administrators edit settings, menus, availability, zones and windows (not orders).
  foreach t in array array['ol_meal_types','ol_day_templates','ol_day_meals','ol_day_dishes','ol_date_overrides','ol_date_meal_status',
                           'ol_delivery_zones','ol_delivery_postcodes','ol_time_windows'] loop
    execute format('grant insert, update, delete on public.%I to authenticated', t);
    execute format('create policy "ol admin insert" on public.%I for insert to authenticated with check (public.has_role((select auth.uid()), ''admin''))', t);
    execute format('create policy "ol admin update" on public.%I for update to authenticated using (public.has_role((select auth.uid()), ''admin'')) with check (public.has_role((select auth.uid()), ''admin''))', t);
    execute format('create policy "ol admin delete" on public.%I for delete to authenticated using (public.has_role((select auth.uid()), ''admin''))', t);
  end loop;
  grant update on public.ol_settings to authenticated;
  create policy "ol admin update" on public.ol_settings for update to authenticated
    using (public.has_role((select auth.uid()), 'admin')) with check (public.has_role((select auth.uid()), 'admin'));
end $sec$;

-- Function rights: nothing callable by the public except the two customer-facing readers.
revoke all on function public.ol_rotation_week(date), public.ol_deadline(date), public.ol_touch(), public.ol_menu_ready(uuid),
  public.ol_publish_guard(), public.ol_window_guard(), public.ol_date_lock(), public.ol_frozen(), public.ol_orders_guard(), public.ol_payments_guard(),
  public.ol_report_counts(date, date), public.ol_public_settings(), public.ol_public_menu(date, date), public.ol_place_checkout(jsonb, uuid),
  public.ol_customer_can_cancel(uuid) from public, anon, authenticated;
grant execute on function public.ol_place_checkout(jsonb, uuid), public.ol_customer_can_cancel(uuid), public.ol_deadline(date), public.ol_rotation_week(date) to service_role;
grant execute on function public.ol_public_settings(), public.ol_public_menu(date, date) to anon, authenticated, service_role;
grant execute on function public.ol_report_counts(date, date), public.ol_menu_ready(uuid), public.ol_deadline(date), public.ol_rotation_week(date) to authenticated;

-- -------------------------------------------------------------------------------------
-- F. STARTING ROWS (new tables only)
-- -------------------------------------------------------------------------------------
insert into public.ol_settings (id) values (1);   -- every switch OFF, values blank
insert into public.ol_meal_types (code, name, default_price_pence, food_type, sort_order) values
  ('vegetarian', 'Vegetarian', 749, 'vegetarian', 1),
  ('chicken',    'Chicken',    949, 'poultry',    2),
  ('fish',       'Fish',       949, 'fish',       3),
  ('beef',       'Beef',       999, 'meat',       4);

-- -------------------------------------------------------------------------------------
-- Post-checks (inside the same transaction; any failure undoes everything above)
-- -------------------------------------------------------------------------------------
do $post$
begin
  if (select count(*) from pg_tables where schemaname = 'public' and tablename like 'ol\_%') <> 14 then raise exception 'POST-CHECK: expected 14 ol_ tables'; end if;
  if exists (select 1 from pg_tables where schemaname = 'public' and tablename like 'ol\_%' and not rowsecurity) then raise exception 'POST-CHECK: RLS off on an ol_ table'; end if;
  if (select legacy_checkout_retired or ordering_enabled or delivery_enabled or collection_enabled or pay_on_collection_enabled or pay_on_delivery_enabled or card_enabled or halal_wording_enabled from public.ol_settings) then
    raise exception 'POST-CHECK: a switch is ON'; end if;
  if (select string_agg(code || '=' || default_price_pence, ',' order by sort_order) from public.ol_meal_types) <> 'vegetarian=749,chicken=949,fish=949,beef=999' then
    raise exception 'POST-CHECK: prices not as agreed'; end if;
  if has_function_privilege('anon', 'public.ol_place_checkout(jsonb,uuid)', 'execute') or has_function_privilege('authenticated', 'public.ol_place_checkout(jsonb,uuid)', 'execute') then
    raise exception 'POST-CHECK: ol_place_checkout callable by the public'; end if;
end $post$;

commit;
