-- Food costing, recipes and selling-price management (ADMIN ONLY). Additive: no existing data is changed.

create or replace function public.costing_is_admin() returns boolean
language sql stable security definer set search_path = public as $$ select public.has_role((select auth.uid()), 'admin') $$;

-- Suppliers ---------------------------------------------------------------
create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120),
  contact_name text, phone text, email text, notes text,
  is_active boolean not null default true,
  is_sample boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index suppliers_name_key on public.suppliers (lower(name));

-- Ingredients -------------------------------------------------------------
create table public.ingredients (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120),
  category text,
  base_unit text not null check (base_unit in ('g','ml','each')),
  density_g_per_ml numeric(8,4) check (density_g_per_ml is null or density_g_per_ml > 0),
  costing_basis text not null default 'preferred' check (costing_basis in ('preferred','cheapest','latest')),
  preferred_supplier_id uuid references public.suppliers(id) on delete set null,
  notes text,
  is_active boolean not null default true,
  is_sample boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index ingredients_name_key on public.ingredients (lower(name));

-- Ingredient prices: APPEND-ONLY history ---------------------------------
create table public.ingredient_prices (
  id uuid primary key default gen_random_uuid(),
  ingredient_id uuid not null references public.ingredients(id) on delete restrict,
  supplier_id uuid references public.suppliers(id) on delete restrict,
  purchase_price_pence integer not null check (purchase_price_pence >= 0),
  purchase_qty numeric(12,4) not null check (purchase_qty > 0),
  purchase_unit text not null,
  pack_contents numeric(12,4) check (pack_contents is null or pack_contents > 0),
  base_qty numeric(14,4) not null check (base_qty > 0),
  cost_per_base_unit numeric(18,8) generated always as (purchase_price_pence::numeric / base_qty) stored,
  product_code text,
  effective_date date not null default current_date,
  notes text,
  recorded_by uuid default auth.uid(),
  recorded_by_email text,
  created_at timestamptz not null default now()
);
create index ingredient_prices_lookup on public.ingredient_prices (ingredient_id, supplier_id, effective_date desc, created_at desc);

create or replace function public.ingredient_prices_append_only() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' then raise exception 'Ingredient prices cannot be edited. Record a new price instead.'; end if;
  if tg_op = 'DELETE' and not exists (select 1 from public.ingredients i where i.id = old.ingredient_id and i.is_sample) then
    raise exception 'Ingredient price history cannot be deleted.';
  end if;
  return old;
end $$;
create trigger trg_prices_append_only before update or delete on public.ingredient_prices for each row execute function public.ingredient_prices_append_only();

-- Recipes -----------------------------------------------------------------
create table public.recipes (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120),
  kind text not null default 'dish' check (kind in ('dish','sub_recipe')),
  yield_qty numeric(12,3) not null check (yield_qty > 0),
  yield_unit text not null check (yield_unit in ('portion','piece','tray','platter','g','ml','each')),
  batch_label text,
  wastage_pct numeric(5,2) not null default 0 check (wastage_pct >= 0 and wastage_pct <= 90),
  labour_minutes numeric(8,2) not null default 0 check (labour_minutes >= 0),
  labour_staff numeric(5,2) not null default 1 check (labour_staff > 0),
  labour_rate_pence integer check (labour_rate_pence is null or labour_rate_pence >= 0),
  packaging_per_unit_pence numeric(10,2) not null default 0 check (packaging_per_unit_pence >= 0),
  energy_per_batch_pence integer not null default 0 check (energy_per_batch_pence >= 0),
  water_per_batch_pence integer not null default 0 check (water_per_batch_pence >= 0),
  other_fixed_per_batch_pence integer not null default 0 check (other_fixed_per_batch_pence >= 0),
  overhead_mode text not null default 'percent' check (overhead_mode in ('percent','fixed','none')),
  overhead_pct numeric(5,2) check (overhead_pct is null or (overhead_pct >= 0 and overhead_pct < 100)),
  overhead_fixed_pence integer not null default 0 check (overhead_fixed_pence >= 0),
  scale_mode text not null default 'proportional' check (scale_mode in ('proportional','whole_batches')),
  instructions text, notes text,
  version integer not null default 1,
  is_active boolean not null default true,
  is_sample boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table public.recipe_lines (
  id uuid primary key default gen_random_uuid(),
  recipe_id uuid not null references public.recipes(id) on delete cascade,
  ingredient_id uuid references public.ingredients(id) on delete restrict,
  sub_recipe_id uuid references public.recipes(id) on delete restrict,
  quantity numeric(12,4) not null check (quantity > 0),
  unit text not null,
  notes text,
  sort_order integer not null default 0,
  check ((ingredient_id is null) <> (sub_recipe_id is null)),
  check (sub_recipe_id is null or sub_recipe_id <> recipe_id)
);
create index recipe_lines_recipe on public.recipe_lines (recipe_id, sort_order);

-- Refuse sub-recipe loops (A uses B uses A)
create or replace function public.recipe_lines_no_cycles() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.sub_recipe_id is null then return new; end if;
  if exists (
    with recursive tree(id) as (
      select new.sub_recipe_id
      union
      select l.sub_recipe_id from public.recipe_lines l join tree t on l.recipe_id = t.id where l.sub_recipe_id is not null
    ) select 1 from tree where id = new.recipe_id
  ) then raise exception 'A recipe cannot use itself as a sub-recipe (directly or indirectly).'; end if;
  return new;
end $$;
create trigger trg_recipe_lines_no_cycles before insert or update on public.recipe_lines for each row execute function public.recipe_lines_no_cycles();

-- Bump recipe version when it or its lines change
create or replace function public.recipes_bump_version() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_table_name = 'recipes' then
    if (to_jsonb(new) - 'version' - 'updated_at') is distinct from (to_jsonb(old) - 'version' - 'updated_at') then
      new.version := old.version + 1; new.updated_at := now();
    end if;
    return new;
  end if;
  update public.recipes set version = version + 1, updated_at = now() where id = coalesce(new.recipe_id, old.recipe_id);
  return coalesce(new, old);
end $$;
create trigger trg_recipes_version before update on public.recipes for each row execute function public.recipes_bump_version();
create trigger trg_recipe_lines_version after insert or update or delete on public.recipe_lines for each row execute function public.recipes_bump_version();

-- Settings (one row) + full history --------------------------------------
create table public.costing_settings (
  id integer primary key default 1 check (id = 1),
  labour_rate_pence integer check (labour_rate_pence is null or labour_rate_pence >= 0),
  overhead_pct numeric(5,2) not null default 0 check (overhead_pct >= 0 and overhead_pct < 100),
  target_food_cost_pct numeric(5,2) not null default 30 check (target_food_cost_pct > 0 and target_food_cost_pct < 100),
  target_margin_pct numeric(5,2) not null default 60 check (target_margin_pct >= 0 and target_margin_pct < 100),
  min_margin_pct numeric(5,2) not null default 0 check (min_margin_pct >= 0 and min_margin_pct < 100),
  round_to_pence integer not null default 1 check (round_to_pence in (1,5,10,50,100)),
  alert_threshold_pct numeric(5,2) not null default 5 check (alert_threshold_pct >= 0),
  vat_registered boolean not null default false,
  vat_rate_pct numeric(5,2) not null default 20 check (vat_rate_pct >= 0 and vat_rate_pct < 100),
  prices_include_vat boolean not null default true,
  vat_effective_from date,
  vat_number text,
  values_confirmed boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
insert into public.costing_settings (id) values (1);

create table public.costing_settings_history (
  id bigint generated always as identity primary key,
  settings jsonb not null,
  changed_by uuid, changed_by_email text,
  changed_at timestamptz not null default now()
);
create or replace function public.costing_settings_log() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now(); new.updated_by := auth.uid();
  insert into public.costing_settings_history (settings, changed_by, changed_by_email)
  values (to_jsonb(new), auth.uid(), (select email from auth.users where id = auth.uid()));
  return new;
end $$;
create trigger trg_costing_settings_log before update on public.costing_settings for each row execute function public.costing_settings_log();

-- Links from menu dishes / options / catering sizes to recipes ------------
create table public.price_links (
  id uuid primary key default gen_random_uuid(),
  target_type text not null check (target_type in ('menu_item','variant','bulk_option')),
  target_id uuid not null,
  recipe_id uuid not null references public.recipes(id) on delete restrict,
  units_per_sale numeric(12,4) not null default 1 check (units_per_sale > 0),
  extra_packaging_pence numeric(10,2) not null default 0 check (extra_packaging_pence >= 0),
  pricing_method text not null default 'margin' check (pricing_method in ('food_cost','margin','manual')),
  target_pct numeric(5,2) check (target_pct is null or (target_pct >= 0 and target_pct < 100)),
  manual_price_pence integer check (manual_price_pence is null or manual_price_pence >= 0),
  bulk_tiers jsonb not null default '[]'::jsonb,
  notes text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (target_type, target_id)
);

-- Frozen recipe cost breakdowns: APPEND-ONLY -----------------------------
create table public.recipe_cost_snapshots (
  id uuid primary key default gen_random_uuid(),
  recipe_id uuid not null references public.recipes(id) on delete cascade,
  recipe_version integer not null,
  reason text not null,
  quantity numeric(12,3) not null,
  total_cost_pence integer not null,
  food_cost_pence integer not null,
  cost_per_unit_pence numeric(14,4) not null,
  breakdown jsonb not null,
  settings jsonb not null,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index recipe_cost_snapshots_recipe on public.recipe_cost_snapshots (recipe_id, created_at desc);

-- Frozen order/quote costs: APPEND-ONLY ----------------------------------
create table public.order_cost_snapshots (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  event text not null check (event in ('accepted','quote_sent','quote_saved','manual')),
  lines jsonb not null,
  total_price_pence integer not null,
  total_cost_pence integer,
  profit_pence integer,
  margin_pct numeric(7,2),
  uncosted_lines integer not null default 0,
  settings jsonb not null,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index order_cost_snapshots_order on public.order_cost_snapshots (order_id, created_at desc);

-- Selling-price history for dishes, options and catering sizes -----------
create table public.selling_price_history (
  id bigint generated always as identity primary key,
  target_type text not null check (target_type in ('menu_item','variant','bulk_option')),
  target_id uuid not null,
  target_name text,
  old_price_pence integer, new_price_pence integer,
  cost_per_sale_pence numeric(14,4), margin_pct numeric(7,2),
  source text not null default 'edit',
  note text,
  changed_by uuid, changed_by_email text,
  changed_at timestamptz not null default now()
);
create index selling_price_history_target on public.selling_price_history (target_type, target_id, changed_at desc);

create or replace function public.log_selling_price() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  oldp integer; newp integer; ttype text; tname text;
begin
  if tg_table_name = 'menu_items' then ttype := 'menu_item'; newp := new.base_price_pence; oldp := case when tg_op = 'UPDATE' then old.base_price_pence end; tname := new.name;
  elsif tg_table_name = 'item_variants' then ttype := 'variant'; newp := new.price_pence; oldp := case when tg_op = 'UPDATE' then old.price_pence end; tname := new.name;
  else ttype := 'bulk_option'; newp := new.price_pence; oldp := case when tg_op = 'UPDATE' then old.price_pence end; tname := new.label;
  end if;
  if tg_op = 'UPDATE' and oldp is not distinct from newp then return new; end if;
  insert into public.selling_price_history (target_type, target_id, target_name, old_price_pence, new_price_pence, cost_per_sale_pence, margin_pct, source, note, changed_by, changed_by_email)
  values (ttype, new.id, tname, oldp, newp,
    nullif(current_setting('costing.cost', true), '')::numeric, nullif(current_setting('costing.margin', true), '')::numeric,
    coalesce(nullif(current_setting('costing.source', true), ''), case when tg_op = 'INSERT' then 'created' else 'edit' end),
    nullif(current_setting('costing.note', true), ''),
    auth.uid(), (select email from auth.users where id = auth.uid()));
  return new;
end $$;
create trigger trg_selling_price_history after insert or update of base_price_pence on public.menu_items for each row execute function public.log_selling_price();
create trigger trg_selling_price_history after insert or update of price_pence on public.item_variants for each row execute function public.log_selling_price();
create trigger trg_selling_price_history after insert or update of price_pence on public.bulk_options for each row execute function public.log_selling_price();

-- Record the current prices as the starting point of the history
insert into public.selling_price_history (target_type, target_id, target_name, new_price_pence, source)
select 'menu_item', id, name, base_price_pence, 'baseline' from public.menu_items
union all select 'variant', id, name, price_pence, 'baseline' from public.item_variants
union all select 'bulk_option', id, label, price_pence, 'baseline' from public.bulk_options;

-- Admin-only: apply a selling price from the costing screen, recording its cost and margin
create or replace function public.apply_selling_price(_target_type text, _target_id uuid, _price_pence integer, _cost numeric, _margin numeric, _note text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'Only administrators can change selling prices.'; end if;
  if _price_pence is null or _price_pence < 0 then raise exception 'Enter a valid price.'; end if;
  perform set_config('costing.cost', coalesce(_cost::text, ''), true);
  perform set_config('costing.margin', coalesce(round(_margin, 2)::text, ''), true);
  perform set_config('costing.source', 'costing_apply', true);
  perform set_config('costing.note', coalesce(_note, ''), true);
  if _target_type = 'menu_item' then update public.menu_items set base_price_pence = _price_pence where id = _target_id;
  elsif _target_type = 'variant' then update public.item_variants set price_pence = _price_pence where id = _target_id;
  elsif _target_type = 'bulk_option' then update public.bulk_options set price_pence = _price_pence where id = _target_id;
  else raise exception 'Unknown price type.'; end if;
  if not found then raise exception 'Item not found.'; end if;
end $$;
revoke all on function public.apply_selling_price(text, uuid, integer, numeric, numeric, text) from public, anon;
grant execute on function public.apply_selling_price(text, uuid, integer, numeric, numeric, text) to authenticated;

-- Estimated vs actual production -----------------------------------------
create table public.production_runs (
  id uuid primary key default gen_random_uuid(),
  recipe_id uuid not null references public.recipes(id) on delete restrict,
  produced_on date not null default current_date,
  planned_qty numeric(12,3) not null check (planned_qty > 0),
  actual_qty numeric(12,3) check (actual_qty is null or actual_qty >= 0),
  estimated jsonb not null,
  estimated_total_pence integer not null,
  estimated_food_pence integer not null,
  actual_ingredient_cost_pence integer check (actual_ingredient_cost_pence is null or actual_ingredient_cost_pence >= 0),
  actual_labour_minutes numeric(8,2) check (actual_labour_minutes is null or actual_labour_minutes >= 0),
  actual_other_cost_pence integer check (actual_other_cost_pence is null or actual_other_cost_pence >= 0),
  order_id uuid references public.orders(id) on delete set null,
  notes text,
  is_sample boolean not null default false,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

-- Alerts -------------------------------------------------------------------
create table public.cost_alerts (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('ingredient_price','margin_below_target','below_cost','below_minimum')),
  ingredient_id uuid references public.ingredients(id) on delete cascade,
  recipe_id uuid references public.recipes(id) on delete cascade,
  target_type text, target_id uuid,
  message text not null,
  old_value numeric, new_value numeric,
  created_at timestamptz not null default now(),
  resolved_at timestamptz, resolved_by uuid
);
create index cost_alerts_open on public.cost_alerts (created_at desc) where resolved_at is null;

-- Row level security: administrators only, everywhere ---------------------
do $$
declare t text;
begin
  foreach t in array array['suppliers','ingredients','recipes','recipe_lines','costing_settings','price_links','production_runs','cost_alerts'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "admin all" on public.%I for all to authenticated using (public.costing_is_admin()) with check (public.costing_is_admin())', t);
  end loop;
  -- append-only tables: admins can read and add, never change or remove
  foreach t in array array['ingredient_prices','recipe_cost_snapshots','order_cost_snapshots','selling_price_history','costing_settings_history'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "admin read" on public.%I for select to authenticated using (public.costing_is_admin())', t);
  end loop;
  foreach t in array array['ingredient_prices','recipe_cost_snapshots','order_cost_snapshots'] loop
    execute format('create policy "admin insert" on public.%I for insert to authenticated with check (public.costing_is_admin())', t);
  end loop;
  foreach t in array array['suppliers','ingredients','recipes','recipe_lines','price_links','production_runs'] loop
    execute format('create trigger trg_audit after insert or update or delete on public.%I for each row execute function public.audit_row()', t);
  end loop;
end $$;
revoke all on public.suppliers, public.ingredients, public.ingredient_prices, public.recipes, public.recipe_lines, public.costing_settings,
  public.costing_settings_history, public.price_links, public.recipe_cost_snapshots, public.order_cost_snapshots, public.selling_price_history,
  public.production_runs, public.cost_alerts from anon;
