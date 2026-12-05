-- PROPOSED (not applied): Event Catering & Bulk Orders. Additive only.

-- 1. A fourth order category
alter table public.orders drop constraint if exists orders_order_type_check;
alter table public.orders add constraint orders_order_type_check
  check (order_type in ('menu','weekend','special','event'));

-- 2. Event details reuse the special-order details table (same approval/quote/payment engine)
alter table public.special_order_details
  add column packaging_notes text,            -- e.g. "individually wrapped", "disposable trays"
  add column estimated_total_pence int;       -- shown to the customer only when every line has an admin price

-- 3. Which dishes can be ordered in bulk, and how
alter table public.menu_items add column bulk_enabled boolean not null default false;

create table public.bulk_options (
  id uuid primary key default gen_random_uuid(),
  menu_item_id uuid not null references public.menu_items(id) on delete cascade,
  unit text not null check (unit in ('piece','portion','tray','platter')),
  label text not null,                        -- e.g. "Large tray (serves 15-20)"
  servings_estimate int check (servings_estimate is null or servings_estimate > 0),
  price_pence int check (price_pence is null or price_pence >= 0),   -- empty = "quote on request"
  min_qty int not null default 1 check (min_qty > 0),
  max_qty int check (max_qty is null or max_qty >= min_qty),
  prep_notice_hours int check (prep_notice_hours is null or prep_notice_hours between 0 and 2160),
  is_active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index bulk_options_item_idx on public.bulk_options(menu_item_id, sort_order);
alter table public.bulk_options enable row level security;
create policy "public read active" on public.bulk_options for select to anon, authenticated using (is_active or public.is_staff((select auth.uid())));
create policy "admin insert" on public.bulk_options for insert to authenticated with check (public.has_role((select auth.uid()), 'admin'));
create policy "admin update" on public.bulk_options for update to authenticated using (public.has_role((select auth.uid()), 'admin')) with check (public.has_role((select auth.uid()), 'admin'));
create policy "admin delete" on public.bulk_options for delete to authenticated using (public.has_role((select auth.uid()), 'admin'));
create trigger trg_bulk_options_updated before update on public.bulk_options for each row execute function public.set_updated_at();
create trigger trg_audit after insert or update or delete on public.bulk_options for each row execute function public.audit_row();

-- 4. Units carried through the quote and the kitchen sheet ("100 pieces", "3 large trays")
alter table public.quote_lines add column bulk_option_id uuid references public.bulk_options(id) on delete set null, add column unit text;
alter table public.order_items add column unit text;

-- 5. Event settings
alter table public.restaurant_settings
  add column event_orders_enabled boolean not null default true,
  add column event_notice_hours int not null default 72 check (event_notice_hours between 0 and 2160),
  add column event_max_days int not null default 180 check (event_max_days between 1 and 730),
  add column event_max_per_day int check (event_max_per_day is null or event_max_per_day > 0),
  add column event_max_guests_per_day int check (event_max_guests_per_day is null or event_max_guests_per_day > 0),
  add column event_intro text;

-- 6. Blocked dates can also apply to event catering only
alter table public.holiday_closures drop constraint if exists holiday_closures_applies_to_check;
alter table public.holiday_closures add constraint holiday_closures_applies_to_check
  check (applies_to in ('all','regular','special','event'));
