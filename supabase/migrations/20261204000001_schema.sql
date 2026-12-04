-- Taste of Serendip: core schema
-- All money values are stored as integer pence (GBP). NULL price = "Price to be confirmed".

create extension if not exists pgcrypto;

-- ---------- Enums ----------
create type public.app_role as enum ('admin', 'staff');
create type public.fulfilment_type as enum ('collection', 'delivery');
create type public.order_status as enum (
  'new', 'accepted', 'preparing', 'ready_for_collection',
  'out_for_delivery', 'completed', 'cancelled', 'refunded'
);
create type public.payment_status as enum (
  'awaiting_payment', 'paid', 'pay_on_collection', 'failed', 'expired', 'refunded', 'partially_refunded'
);
create type public.payment_method as enum ('card', 'pay_on_collection');
create type public.discount_type as enum ('percentage', 'fixed');
create type public.allergen_presence as enum ('contains', 'may_contain');

-- ---------- Updated-at helper ----------
create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- ---------- Profiles & roles ----------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.app_role not null,
  created_at timestamptz not null default now(),
  unique (user_id, role)
);

create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
$$;

create or replace function public.is_staff(_user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role in ('admin','staff'))
$$;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name) values (new.id, new.raw_user_meta_data->>'full_name')
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- Menu ----------
create table public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  description text,
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.menu_items (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.categories(id) on delete restrict,
  name text not null,
  slug text not null unique,
  description text,
  ingredients text,
  base_price_pence int check (base_price_pence is null or base_price_pence >= 0),
  image_url text,
  dietary_labels text[] not null default '{}',
  dietary_verified boolean not null default false,
  allergens_verified boolean not null default false,
  allergen_notes text,
  spice_level smallint check (spice_level between 0 and 3),
  is_available boolean not null default true,
  is_featured boolean not null default false,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index menu_items_category_idx on public.menu_items(category_id, sort_order);

create table public.menu_item_images (
  id uuid primary key default gen_random_uuid(),
  menu_item_id uuid not null references public.menu_items(id) on delete cascade,
  storage_path text not null,
  public_url text not null,
  alt_text text,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
create index menu_item_images_item_idx on public.menu_item_images(menu_item_id);

create table public.item_variants (
  id uuid primary key default gen_random_uuid(),
  menu_item_id uuid not null references public.menu_items(id) on delete cascade,
  name text not null,
  price_pence int check (price_pence is null or price_pence >= 0),
  is_default boolean not null default false,
  is_available boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
create index item_variants_item_idx on public.item_variants(menu_item_id);

create table public.item_extras (
  id uuid primary key default gen_random_uuid(),
  menu_item_id uuid not null references public.menu_items(id) on delete cascade,
  name text not null,
  price_pence int check (price_pence is null or price_pence >= 0),
  kind text not null default 'extra' check (kind in ('extra','accompaniment')),
  max_quantity int not null default 5 check (max_quantity between 1 and 20),
  is_available boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
create index item_extras_item_idx on public.item_extras(menu_item_id);

create table public.allergens (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  sort_order int not null default 0
);

create table public.item_allergens (
  menu_item_id uuid not null references public.menu_items(id) on delete cascade,
  allergen_id uuid not null references public.allergens(id) on delete cascade,
  presence public.allergen_presence not null default 'contains',
  primary key (menu_item_id, allergen_id)
);

-- ---------- Opening hours & closures ----------
create table public.opening_hours (
  day_of_week smallint primary key check (day_of_week between 0 and 6), -- 0 = Sunday
  opens_at time,
  closes_at time,
  is_closed boolean not null default true,
  updated_at timestamptz not null default now(),
  check (is_closed or (opens_at is not null and closes_at is not null and closes_at > opens_at))
);

create table public.holiday_closures (
  id uuid primary key default gen_random_uuid(),
  closure_date date not null unique,
  reason text,
  created_at timestamptz not null default now()
);

-- ---------- Delivery ----------
create table public.delivery_zones (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  delivery_fee_pence int not null default 0 check (delivery_fee_pence >= 0),
  min_order_pence int not null default 0 check (min_order_pence >= 0),
  free_delivery_over_pence int check (free_delivery_over_pence is null or free_delivery_over_pence >= 0),
  is_active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Postcode rule = a UK "outward code" (e.g. G1, G12, G41). Matching is on the outward code of the customer's postcode.
create table public.delivery_postcodes (
  id uuid primary key default gen_random_uuid(),
  zone_id uuid not null references public.delivery_zones(id) on delete cascade,
  outward_code text not null unique check (outward_code = upper(outward_code) and outward_code ~ '^[A-Z]{1,2}[0-9][0-9A-Z]?$'),
  created_at timestamptz not null default now()
);
create index delivery_postcodes_zone_idx on public.delivery_postcodes(zone_id);

create table public.time_slots (
  id uuid primary key default gen_random_uuid(),
  fulfilment public.fulfilment_type not null,
  day_of_week smallint not null check (day_of_week between 0 and 6),
  slot_start time not null,
  slot_end time not null,
  max_orders int not null default 5 check (max_orders > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  check (slot_end > slot_start),
  unique (fulfilment, day_of_week, slot_start)
);

-- ---------- Discounts ----------
create table public.discount_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code = upper(code) and length(code) between 3 and 30),
  description text,
  discount_type public.discount_type not null,
  value int not null check (value > 0),
  min_order_pence int not null default 0 check (min_order_pence >= 0),
  starts_at timestamptz,
  expires_at timestamptz,
  max_uses int check (max_uses is null or max_uses > 0),
  uses_count int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  check (discount_type <> 'percentage' or value <= 100)
);

-- ---------- Orders ----------
create sequence public.order_number_seq start 1001;

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique,
  user_id uuid references auth.users(id) on delete set null,
  idempotency_key text not null unique,
  tracking_token_hash text not null,
  customer_name text not null,
  customer_email text not null,
  customer_phone text not null,
  fulfilment public.fulfilment_type not null,
  scheduled_date date not null,
  slot_start time not null,
  slot_end time not null,
  time_slot_id uuid references public.time_slots(id) on delete set null,
  address_line1 text,
  address_line2 text,
  city text,
  postcode text,
  delivery_zone_id uuid references public.delivery_zones(id) on delete set null,
  delivery_instructions text,
  order_notes text,
  items_subtotal_pence int not null check (items_subtotal_pence >= 0),
  extras_total_pence int not null default 0 check (extras_total_pence >= 0),
  delivery_fee_pence int not null default 0 check (delivery_fee_pence >= 0),
  discount_pence int not null default 0 check (discount_pence >= 0),
  total_pence int not null check (total_pence >= 0),
  discount_code_id uuid references public.discount_codes(id) on delete set null,
  discount_code text,
  payment_method public.payment_method not null,
  payment_status public.payment_status not null,
  status public.order_status not null default 'new',
  stripe_session_id text unique,
  confirmation_email_sent_at timestamptz,
  marketing_consent boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (fulfilment = 'collection' or (address_line1 is not null and postcode is not null))
);
create index orders_created_idx on public.orders(created_at desc);
create index orders_status_idx on public.orders(status);
create index orders_slot_idx on public.orders(scheduled_date, fulfilment, slot_start);
create index orders_user_idx on public.orders(user_id);

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  menu_item_id uuid references public.menu_items(id) on delete set null,
  variant_id uuid references public.item_variants(id) on delete set null,
  item_name text not null,
  variant_name text,
  unit_price_pence int not null check (unit_price_pence >= 0),
  quantity int not null check (quantity between 1 and 50),
  extras_per_unit_pence int not null default 0,
  line_total_pence int not null check (line_total_pence >= 0),
  special_instructions text check (special_instructions is null or length(special_instructions) <= 300)
);
create index order_items_order_idx on public.order_items(order_id);
create index order_items_menu_item_idx on public.order_items(menu_item_id);

create table public.order_item_extras (
  id uuid primary key default gen_random_uuid(),
  order_item_id uuid not null references public.order_items(id) on delete cascade,
  extra_id uuid references public.item_extras(id) on delete set null,
  name text not null,
  unit_price_pence int not null check (unit_price_pence >= 0),
  quantity int not null check (quantity between 1 and 20)
);
create index order_item_extras_item_idx on public.order_item_extras(order_item_id);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  provider text not null default 'stripe',
  stripe_session_id text,
  stripe_payment_intent_id text,
  amount_pence int not null,
  currency text not null default 'gbp',
  status text not null,
  stripe_event_id text,
  created_at timestamptz not null default now()
);
create index payments_order_idx on public.payments(order_id);

-- Processed Stripe webhook events (prevents double-processing)
create table public.stripe_events (
  id text primary key,
  type text not null,
  processed_at timestamptz not null default now()
);

create table public.order_status_history (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  status public.order_status not null,
  note text,
  changed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index order_status_history_order_idx on public.order_status_history(order_id, created_at);

-- ---------- Settings, content, marketing ----------
create table public.restaurant_settings (
  id smallint primary key default 1 check (id = 1),
  business_name text not null default 'Taste of Serendip',
  tagline text default 'One Island. Many Cultures. One Unforgettable Food Journey.',
  contact_phone text,
  contact_email text,
  address text,
  whatsapp_number text,
  instagram_url text,
  facebook_url text,
  tiktok_url text,
  hero_image_url text,
  online_ordering_enabled boolean not null default false,
  kitchen_closed boolean not null default false,
  kitchen_closed_message text,
  collection_enabled boolean not null default true,
  delivery_enabled boolean not null default true,
  online_payments_enabled boolean not null default true,
  pay_on_collection_enabled boolean not null default false,
  min_collection_order_pence int not null default 0,
  order_lead_minutes int not null default 45 check (order_lead_minutes >= 0),
  max_days_ahead int not null default 3 check (max_days_ahead between 0 and 14),
  halal_statement_enabled boolean not null default false,
  halal_statement_text text,
  allergen_notice text default 'Please tell us about any allergies before you order. Our kitchen handles all 14 major allergens, so we cannot guarantee any dish is completely free from allergens.',
  updated_at timestamptz not null default now()
);

create table public.site_pages (
  slug text primary key,
  title text not null,
  body text not null default '',
  is_draft boolean not null default true,
  updated_at timestamptz not null default now()
);

create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  customer_name text not null,
  rating smallint not null check (rating between 1 and 5),
  body text not null,
  source text,
  is_published boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.newsletter_subscribers (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  consent_text text not null,
  consented_at timestamptz not null default now(),
  unsubscribed_at timestamptz
);

-- ---------- Triggers ----------
create trigger trg_profiles_updated before update on public.profiles for each row execute function public.set_updated_at();
create trigger trg_categories_updated before update on public.categories for each row execute function public.set_updated_at();
create trigger trg_menu_items_updated before update on public.menu_items for each row execute function public.set_updated_at();
create trigger trg_zones_updated before update on public.delivery_zones for each row execute function public.set_updated_at();
create trigger trg_orders_updated before update on public.orders for each row execute function public.set_updated_at();
create trigger trg_settings_updated before update on public.restaurant_settings for each row execute function public.set_updated_at();
create trigger trg_pages_updated before update on public.site_pages for each row execute function public.set_updated_at();
create trigger trg_hours_updated before update on public.opening_hours for each row execute function public.set_updated_at();

-- Record every order status change automatically
create or replace function public.log_order_status()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into public.order_status_history(order_id, status, note, changed_by)
    values (new.id, new.status, 'Order placed', auth.uid());
  elsif new.status is distinct from old.status then
    insert into public.order_status_history(order_id, status, changed_by)
    values (new.id, new.status, auth.uid());
  end if;
  return new;
end $$;
create trigger trg_orders_status_log after insert or update of status on public.orders
  for each row execute function public.log_order_status();

-- Generate a readable order number, e.g. TOS-241204-1001
create or replace function public.next_order_number()
returns text language sql security definer set search_path = public as $$
  select 'TOS-' || to_char(now() at time zone 'Europe/London', 'YYMMDD') || '-' || nextval('public.order_number_seq')::text
$$;
revoke execute on function public.next_order_number() from public, anon, authenticated;

-- Atomically consume a discount code use (called by the checkout server function only)
create or replace function public.consume_discount(_id uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare ok boolean;
begin
  update public.discount_codes set uses_count = uses_count + 1
   where id = _id and (max_uses is null or uses_count < max_uses)
  returning true into ok;
  return coalesce(ok, false);
end $$;
revoke execute on function public.consume_discount(uuid) from public, anon, authenticated;
