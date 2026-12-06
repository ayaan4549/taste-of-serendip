-- Weekend Feasts: configurable choice groups per feast (additive only).
-- Nothing is deleted or overwritten. Existing feast records, IDs, sizes and prices are untouched.

-- 1. Feast-level settings on the existing weekend_menus rows
alter table public.weekend_menus
  add column if not exists pricing_mode text not null default 'per_feast' check (pricing_mode in ('per_feast', 'per_person')),
  add column if not exists price_per_person_pence integer check (price_per_person_pence is null or price_per_person_pence >= 0),
  add column if not exists min_people integer check (min_people is null or min_people >= 1),
  add column if not exists max_people integer check (max_people is null or max_people >= 1),
  add column if not exists max_per_order integer check (max_per_order is null or max_per_order >= 1),
  add column if not exists halal_confirmed_at timestamptz,
  add column if not exists halal_confirmed_by uuid references auth.users(id) on delete set null;

alter table public.weekend_menus drop constraint if exists weekend_menus_people_range;
alter table public.weekend_menus add constraint weekend_menus_people_range
  check (min_people is null or max_people is null or min_people <= max_people);

-- 2. How many people each size serves
alter table public.item_variants
  add column if not exists serves integer check (serves is null or serves >= 1);

-- 3. Optional halal certification details on suppliers (Food Costing, admin only)
alter table public.suppliers
  add column if not exists halal_certified boolean not null default false,
  add column if not exists halal_cert_body text,
  add column if not exists halal_cert_expires date;

-- 4. Choice groups (belong to ONE feast)
create table if not exists public.feast_choice_groups (
  id uuid primary key default gen_random_uuid(),
  menu_item_id uuid not null references public.menu_items(id) on delete cascade,
  heading text not null check (length(trim(heading)) between 1 and 80),
  help_text text check (help_text is null or length(help_text) <= 200),
  min_choices integer not null default 1 check (min_choices >= 0 and min_choices <= 20),
  max_choices integer not null default 1 check (max_choices >= 1 and max_choices <= 20),
  allow_repeats boolean not null default false,
  variant_ids uuid[],               -- null = applies to every size of this feast
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint feast_choice_groups_range check (min_choices <= max_choices)
);
create index if not exists feast_choice_groups_item on public.feast_choice_groups(menu_item_id);

-- Only weekend set menus can have choice groups
create or replace function public.feast_group_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from weekend_menus w where w.menu_item_id = new.menu_item_id) then
    raise exception 'Choice groups can only be added to weekend set menus.';
  end if;
  if new.variant_ids is not null and exists (
    select 1 from unnest(new.variant_ids) v(id)
    where not exists (select 1 from item_variants iv where iv.id = v.id and iv.menu_item_id = new.menu_item_id)) then
    raise exception 'A size chosen for this group does not belong to this feast.';
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists feast_group_guard on public.feast_choice_groups;
create trigger feast_group_guard before insert or update on public.feast_choice_groups
  for each row execute function public.feast_group_guard();

-- 5. Options inside a group
create table if not exists public.feast_choice_options (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.feast_choice_groups(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 80),
  description text check (description is null or length(description) <= 200),
  kind text not null default 'other' check (kind in ('base', 'vegetarian', 'vegan', 'fish', 'seafood', 'poultry', 'meat', 'other')),
  premium_pence integer not null default 0 check (premium_pence >= 0 and premium_pence <= 100000),
  linked_menu_item_id uuid references public.menu_items(id) on delete set null,  -- for allergens/costing only
  halal_verified boolean not null default false,
  halal_note text check (halal_note is null or length(halal_note) <= 200),
  is_available boolean not null default true,
  daily_limit integer check (daily_limit is null or daily_limit >= 1),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Meat and poultry can only be offered once halal supply is confirmed
  constraint feast_option_halal check (kind not in ('meat', 'poultry') or not is_available or halal_verified)
);
create index if not exists feast_choice_options_group on public.feast_choice_options(group_id);
create index if not exists feast_choice_options_link on public.feast_choice_options(linked_menu_item_id);

-- No pork or pork-derived items, in name or description
create or replace function public.feast_option_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (coalesce(new.name, '') || ' ' || coalesce(new.description, ''))
     ~* '\m(pork|pig|bacon|ham|hams|lard|gammon|prosciutto|pancetta|chorizo|salami|pepperoni|porchetta|crackling)\M' then
    raise exception 'All feasts are pork-free: this option mentions a pork product.';
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists feast_option_guard on public.feast_choice_options;
create trigger feast_option_guard before insert or update on public.feast_choice_options
  for each row execute function public.feast_option_guard();

-- 6. Snapshot of each choice on an order line (never changes after ordering)
create table if not exists public.order_item_choices (
  id uuid primary key default gen_random_uuid(),
  order_item_id uuid not null references public.order_items(id) on delete cascade,
  group_id uuid references public.feast_choice_groups(id) on delete set null,
  option_id uuid references public.feast_choice_options(id) on delete set null,
  group_heading text not null,
  option_name text not null,
  kind text,
  premium_pence integer not null default 0,
  quantity integer not null default 1 check (quantity >= 1),
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists order_item_choices_item on public.order_item_choices(order_item_id);
create index if not exists order_item_choices_option on public.order_item_choices(option_id);
create index if not exists order_item_choices_group on public.order_item_choices(group_id);

-- 7. Access
alter table public.feast_choice_groups enable row level security;
alter table public.feast_choice_options enable row level security;
alter table public.order_item_choices enable row level security;

create policy "public read published" on public.feast_choice_groups for select to anon, authenticated
  using ((is_active and exists (select 1 from weekend_menus w where w.menu_item_id = feast_choice_groups.menu_item_id and w.is_published))
         or is_staff((select auth.uid())));
create policy "admin insert" on public.feast_choice_groups for insert to authenticated with check (has_role((select auth.uid()), 'admin'));
create policy "admin update" on public.feast_choice_groups for update to authenticated using (has_role((select auth.uid()), 'admin')) with check (has_role((select auth.uid()), 'admin'));
create policy "admin delete" on public.feast_choice_groups for delete to authenticated using (has_role((select auth.uid()), 'admin'));

create policy "public read published" on public.feast_choice_options for select to anon, authenticated
  using (exists (select 1 from feast_choice_groups g join weekend_menus w on w.menu_item_id = g.menu_item_id
                 where g.id = feast_choice_options.group_id and g.is_active and w.is_published)
         or is_staff((select auth.uid())));
create policy "admin insert" on public.feast_choice_options for insert to authenticated with check (has_role((select auth.uid()), 'admin'));
create policy "admin update" on public.feast_choice_options for update to authenticated using (has_role((select auth.uid()), 'admin')) with check (has_role((select auth.uid()), 'admin'));
create policy "admin delete" on public.feast_choice_options for delete to authenticated using (has_role((select auth.uid()), 'admin'));

-- Order choices are written only by server functions (service role); customers read their own, staff read all
create policy "own order item choices read" on public.order_item_choices for select to authenticated
  using (exists (select 1 from order_items oi join orders o on o.id = oi.order_id
                 where oi.id = order_item_choices.order_item_id
                   and (o.user_id = (select auth.uid()) or is_staff((select auth.uid())))));

-- Halal confirmation can only be set by an admin, and records who did it
create or replace function public.weekend_halal_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.halal_confirmed_at is distinct from old.halal_confirmed_at then
    if new.halal_confirmed_at is not null then
      new.halal_confirmed_at := now();
      new.halal_confirmed_by := auth.uid();
    else
      new.halal_confirmed_by := null;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists weekend_halal_stamp on public.weekend_menus;
create trigger weekend_halal_stamp before update on public.weekend_menus
  for each row execute function public.weekend_halal_stamp();

revoke execute on function public.feast_group_guard() from public, anon, authenticated;
revoke execute on function public.feast_option_guard() from public, anon, authenticated;
revoke execute on function public.weekend_halal_stamp() from public, anon, authenticated;
