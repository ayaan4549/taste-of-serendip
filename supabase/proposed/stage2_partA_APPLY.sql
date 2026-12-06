-- =====================================================================
-- STAGE 2 - PART A (revision 4): 1 curry + 2 vegetables on the three feasts
-- PROPOSED - NOT YET RUN. Needs separate written approval.
-- Runs as ONE transaction. Any failed check stops everything and
-- nothing is changed.
--
-- Never changes: any price, any existing size, any default size, the
-- "Heritage Feast Set menu (Per Person 1)" size, the Ceylon "Beef Curry"
-- extra, recipes, orders, or menu_items.includes (the lists the live site shows).
--
-- Live site: its code never reads fixed_includes, feast_choice_groups,
-- feast_choice_options or feast_setup_backup. The two new Muslim & Malay
-- sizes are added SWITCHED OFF, so neither site shows them.
-- =====================================================================
begin;

-- ---------- STEP 1: additive schema ----------
alter table public.weekend_menus add column if not exists fixed_includes text[];   -- already added by Stage 1
create table if not exists public.feast_setup_backup (                              -- records size settings so the rollback can restore them exactly
  id bigserial primary key,
  stage text not null,
  variant_id uuid not null,
  menu_item_id uuid not null,
  name text not null,
  price_pence integer,
  is_default boolean not null,
  is_available boolean not null,
  sort_order integer not null,
  recorded_at timestamptz not null default now()
);
alter table public.feast_setup_backup enable row level security;                   -- no policies: not readable or writable from the website
revoke all on public.feast_setup_backup from anon, authenticated;

-- ---------- PROTECTION SNAPSHOT (compared again at the end) ----------
create temp table _protect on commit drop as
  select 'size'  as kind, v.id, v.menu_item_id, v.name, v.price_pence, v.is_default, v.is_available, v.sort_order, v.serves
    from item_variants v where v.menu_item_id in ('61d97780-fb62-464f-9860-031050a28d22', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', '243caffb-013c-4ff5-9397-f840ca811119')
  union all
  select 'extra', e.id, e.menu_item_id, e.name, e.price_pence, null, e.is_available, e.sort_order, e.max_quantity
    from item_extras e where e.menu_item_id in ('61d97780-fb62-464f-9860-031050a28d22', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', '243caffb-013c-4ff5-9397-f840ca811119')
  union all
  select 'dish', m.id, m.id, m.name, m.base_price_pence, null, m.is_available, m.sort_order, null
    from menu_items m where m.id in ('61d97780-fb62-464f-9860-031050a28d22', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', '243caffb-013c-4ff5-9397-f840ca811119');
create temp table _perperson_history on commit drop as select
  (select count(*) from selling_price_history where target_id = 'e4c8c9aa-dfd2-4f27-a516-98a09b7d7e32') as price_history,
  (select count(*) from admin_audit_log where record_id::text = 'e4c8c9aa-dfd2-4f27-a516-98a09b7d7e32') as audit_entries;
create temp table _includes on commit drop as select id, includes from menu_items
  where id in ('61d97780-fb62-464f-9860-031050a28d22', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', '243caffb-013c-4ff5-9397-f840ca811119');

-- ---------- SAFETY CHECKS ----------
do $$
declare n int;
begin
  -- C1. The three feasts exist, with the expected names, as weekend set menus
  select count(*) into n from menu_items m join weekend_menus w on w.menu_item_id = m.id
   where (m.id, m.name) in (('61d97780-fb62-464f-9860-031050a28d22'::uuid, 'Ceylon Home Feast'),
                            ('d9d851ff-b762-4049-aa30-0be37cdcd99d'::uuid, 'Muslim & Malay Heritage Feast'),
                            ('243caffb-013c-4ff5-9397-f840ca811119'::uuid, 'Family Weekend Feast'));
  if n <> 3 then raise exception 'C1 failed: expected the 3 feasts, found %', n; end if;

  -- C2. Muslim & Malay has exactly its 5 current sizes, all switched on
  select count(*) into n from item_variants
   where menu_item_id = 'd9d851ff-b762-4049-aa30-0be37cdcd99d' and is_available
     and (id, name) in (('329bec2e-7cba-4a3f-a6ea-bc5a5ce2f16c'::uuid, 'Individual · spiced beef curry'),
                        ('95991949-e317-4346-99e5-9a302660b9fa'::uuid, 'Individual · babath curry'),
                        ('bb4dddda-ca76-4edb-aa1c-f76aa537d585'::uuid, 'Family portion · spiced beef curry'),
                        ('7f79b647-3e30-4bdd-83a0-f62ed7a8112a'::uuid, 'Family portion · babath curry'),
                        ('e4c8c9aa-dfd2-4f27-a516-98a09b7d7e32'::uuid, 'Heritage Feast Set menu (Per Person 1)'));
  if n <> 5 then raise exception 'C2 failed: expected the 5 current Muslim & Malay sizes, found %', n; end if;
  select count(*) into n from item_variants where menu_item_id = 'd9d851ff-b762-4049-aa30-0be37cdcd99d';
  if n <> 5 then raise exception 'C2 failed: Muslim & Malay has % sizes, expected exactly 5', n; end if;

  -- C3. Exactly one default size, and it is the £14.99 "Heritage Feast Set menu (Per Person 1)"
  select count(*) into n from item_variants where menu_item_id = 'd9d851ff-b762-4049-aa30-0be37cdcd99d' and is_default;
  if n <> 1 or not exists (select 1 from item_variants where id = 'e4c8c9aa-dfd2-4f27-a516-98a09b7d7e32' and is_default)
    then raise exception 'C3 failed: default-size conflict on Muslim & Malay'; end if;

  -- C4. No size already called "Individual" or "Family portion" on Muslim & Malay
  if exists (select 1 from item_variants where menu_item_id = 'd9d851ff-b762-4049-aa30-0be37cdcd99d' and lower(trim(name)) in ('individual', 'family portion'))
    then raise exception 'C4 failed: a plain Individual/Family size already exists'; end if;

  -- C5. No duplicate groups on the three feasts
  if exists (select 1 from feast_choice_groups
              where menu_item_id in ('61d97780-fb62-464f-9860-031050a28d22', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', '243caffb-013c-4ff5-9397-f840ca811119')
                and (lower(heading) like '%curry%' or lower(heading) like '%vegetable%'))
    then raise exception 'C5 failed: a curry or vegetable group already exists on one of the feasts'; end if;

  -- C6. None of the new record IDs is in use (no duplicate rows or options)
  if exists (select 1 from item_variants where id in ('eeb03470-e503-40e2-94a2-2d53bc3af87b', '5a9e8d58-f79c-4248-8c4f-c18bb038e854'))
     or exists (select 1 from feast_choice_groups where id in ('c5578314-84a7-4d39-be8f-2f442021fa77', '0b67b857-f58e-4672-ae44-5598d36e0ea6', 'b6ed7885-5ddf-40b5-ac10-5697a9866b45', 'fe5f1cfa-0f55-46df-9f1f-899a31cb710e', '22627757-5e8b-4941-8e06-f6aba7c12857', '4b3853ba-1efd-4e48-9fcf-a646a6ff4f1c'))
     or exists (select 1 from feast_choice_options where id in ('ee50a926-bf21-4b78-ac6b-fcacdb9c5d77', 'a65ffda6-60fe-4690-b5b9-40270e64c2d9', '08581642-ec32-417d-a788-43fc0228a6e5', '4260731f-7f62-472e-89c4-aa46e7dca344', 'ff1515ec-c765-4e0a-b6f9-3c048e2c5ca3', '0488f499-5b4e-4cbe-9d6b-86560a3d4043', '720da553-b65a-4f4e-9056-99b43f0ce438', '73c66a40-3148-49a9-b1b8-7cee7ac0259a', 'bb5ed09d-d930-4857-abd1-076c4427d24b', '327b015f-106a-48c1-90b4-828340f2b58d'))
    then raise exception 'C6 failed: a new record ID already exists'; end if;

  -- C7. Fixed inclusions not already set on the three feasts (nothing to overwrite)
  if exists (select 1 from weekend_menus where menu_item_id in ('61d97780-fb62-464f-9860-031050a28d22', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', '243caffb-013c-4ff5-9397-f840ca811119') and fixed_includes is not null)
    then raise exception 'C7 failed: fixed inclusions already set'; end if;

  -- C8. Current prices are exactly as you set them (the script never changes prices)
  if (select string_agg(coalesce(price_pence::text, 'none'), '/' order by sort_order, id) from item_variants where menu_item_id = 'd9d851ff-b762-4049-aa30-0be37cdcd99d') is distinct from '799/799/799/1499/1499'
    then raise exception 'C8 failed: Muslim & Malay prices are not 7.99/7.99/7.99/14.99/14.99'; end if;
  if (select price_pence from item_variants where id = '7d4b2f3d-316d-41c9-8ffc-3d62539d30b2') is distinct from 1499
     or (select price_pence from item_variants where id = 'fb414f69-07f2-4903-8cd1-a65b3353a39c') is distinct from 5500
    then raise exception 'C8 failed: Ceylon prices are not 14.99 / 55.00'; end if;
  if (select price_pence from item_variants where id = 'fe9eb329-d079-43e3-b6de-ec2e2d769342') is distinct from 5500
    then raise exception 'C8 failed: Family Weekend price is not 55.00'; end if;

  -- C9. Informational: past orders using any Muslim & Malay size (kept either way)
  select count(*) into n from order_items where menu_item_id = 'd9d851ff-b762-4049-aa30-0be37cdcd99d';
  raise notice 'C9: % past order lines for Muslim & Malay', n;
end $$;

-- ---------- BACKUP: size settings before any change ----------
insert into feast_setup_backup (stage, variant_id, menu_item_id, name, price_pence, is_default, is_available, sort_order)
select 'before_part_A', id, menu_item_id, name, price_pence, is_default, is_available, sort_order
  from item_variants where menu_item_id in ('61d97780-fb62-464f-9860-031050a28d22', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', '243caffb-013c-4ff5-9397-f840ca811119');

-- ---------- PART A: additions only (exact IDs) ----------
-- A1. Two new Muslim & Malay sizes: NO price, SWITCHED OFF, not default (sort after the 5 existing sizes)
insert into item_variants (id, menu_item_id, name, price_pence, is_default, is_available, sort_order) values
  ('eeb03470-e503-40e2-94a2-2d53bc3af87b', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', 'Individual',     null, false, false, 5),
  ('5a9e8d58-f79c-4248-8c4f-c18bb038e854', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', 'Family portion', null, false, false, 6);

-- A2. Two groups per feast. Muslim & Malay groups apply to the £14.99 Per Person size
--     and the two new sizes (listed in the GROUP's variant_ids; the size records
--     themselves are not edited). The 4 curry-specific sizes keep working as now.
--     Note: from this point the preview site asks for 1 curry + 2 vegetables on the
--     Per Person size; the live site's code ignores choice groups.
insert into feast_choice_groups (id, menu_item_id, heading, min_choices, max_choices, sort_order, variant_ids) values
  ('c5578314-84a7-4d39-be8f-2f442021fa77', '61d97780-fb62-464f-9860-031050a28d22', 'Choose 1 Curry',            1, 1, 1, null),
  ('0b67b857-f58e-4672-ae44-5598d36e0ea6', '61d97780-fb62-464f-9860-031050a28d22', 'Choose 2 Vegetable Dishes', 2, 2, 2, null),
  ('b6ed7885-5ddf-40b5-ac10-5697a9866b45', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', 'Choose 1 Curry',            1, 1, 1, array['e4c8c9aa-dfd2-4f27-a516-98a09b7d7e32', 'eeb03470-e503-40e2-94a2-2d53bc3af87b', '5a9e8d58-f79c-4248-8c4f-c18bb038e854']::uuid[]),
  ('fe5f1cfa-0f55-46df-9f1f-899a31cb710e', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', 'Choose 2 Vegetable Dishes', 2, 2, 2, array['e4c8c9aa-dfd2-4f27-a516-98a09b7d7e32', 'eeb03470-e503-40e2-94a2-2d53bc3af87b', '5a9e8d58-f79c-4248-8c4f-c18bb038e854']::uuid[]),
  ('22627757-5e8b-4941-8e06-f6aba7c12857', '243caffb-013c-4ff5-9397-f840ca811119', 'Choose 1 Curry',            1, 1, 1, null),
  ('4b3853ba-1efd-4e48-9fcf-a646a6ff4f1c', '243caffb-013c-4ff5-9397-f840ca811119', 'Choose 2 Vegetable Dishes', 2, 2, 2, null);

-- A3. Curry options, all included (0p). Meat and poultry stay hidden until halal supply is confirmed.
insert into feast_choice_options (id, group_id, name, kind, premium_pence, halal_verified, is_available, sort_order) values
  ('ee50a926-bf21-4b78-ac6b-fcacdb9c5d77', 'c5578314-84a7-4d39-be8f-2f442021fa77', 'Chicken curry', 'poultry', 0, false, false, 1),
  ('a65ffda6-60fe-4690-b5b9-40270e64c2d9', 'c5578314-84a7-4d39-be8f-2f442021fa77', 'Beef curry',    'meat',    0, false, false, 2),
  ('08581642-ec32-417d-a788-43fc0228a6e5', 'c5578314-84a7-4d39-be8f-2f442021fa77', 'Fish curry',    'fish',    0, false, true,  3),
  ('4260731f-7f62-472e-89c4-aa46e7dca344', 'b6ed7885-5ddf-40b5-ac10-5697a9866b45', 'Chicken curry', 'poultry', 0, false, false, 1),
  ('ff1515ec-c765-4e0a-b6f9-3c048e2c5ca3', 'b6ed7885-5ddf-40b5-ac10-5697a9866b45', 'Beef curry',    'meat',    0, false, false, 2),
  ('0488f499-5b4e-4cbe-9d6b-86560a3d4043', 'b6ed7885-5ddf-40b5-ac10-5697a9866b45', 'Fish curry',    'fish',    0, false, true,  3),
  ('720da553-b65a-4f4e-9056-99b43f0ce438', 'b6ed7885-5ddf-40b5-ac10-5697a9866b45', 'Babath curry',  'meat',    0, false, false, 4),
  ('73c66a40-3148-49a9-b1b8-7cee7ac0259a', '22627757-5e8b-4941-8e06-f6aba7c12857', 'Chicken curry', 'poultry', 0, false, false, 1),
  ('bb5ed09d-d930-4857-abd1-076c4427d24b', '22627757-5e8b-4941-8e06-f6aba7c12857', 'Beef curry',    'meat',    0, false, false, 2),
  ('327b015f-106a-48c1-90b4-828340f2b58d', '22627757-5e8b-4941-8e06-f6aba7c12857', 'Fish curry',    'fish',    0, false, false, 3);  -- Family Weekend: fish off until you switch it on

-- A4. Fixed inclusions (new column only)
update weekend_menus set fixed_includes = array['Fragrant Sri Lankan rice', 'Pol sambol', 'Papadam']
 where menu_item_id = '61d97780-fb62-464f-9860-031050a28d22' and fixed_includes is null;
update weekend_menus set fixed_includes = array['Fragrant yellow rice', 'Malay-style achcharu', 'Coconut sambol', 'Papadam', 'Coconut toffee']
 where menu_item_id = 'd9d851ff-b762-4049-aa30-0be37cdcd99d' and fixed_includes is null;
update weekend_menus set fixed_includes = array['Sri Lankan rice', 'Pol sambol', 'Papadam', 'Watalappam']
 where menu_item_id = '243caffb-013c-4ff5-9397-f840ca811119' and fixed_includes is null;

-- ---------- AFTER-CHECKS ----------
do $$
begin
  -- Every existing size, extra and dish is exactly as before (prices, defaults, on/off, order, names)
  if exists (
    (select kind, id, name, price_pence, is_default, is_available, sort_order, serves from _protect)
    except
    (select 'size', v.id, v.name, v.price_pence, v.is_default, v.is_available, v.sort_order, v.serves from item_variants v
     union all select 'extra', e.id, e.name, e.price_pence, null, e.is_available, e.sort_order, e.max_quantity from item_extras e
     union all select 'dish', m.id, m.name, m.base_price_pence, null, m.is_available, m.sort_order, null from menu_items m)
  ) then raise exception 'After-check: an existing size, extra or dish changed'; end if;
  if exists (select 1 from _includes i join menu_items m on m.id = i.id where m.includes is distinct from i.includes)
    then raise exception 'After-check: an Includes list changed'; end if;
  -- The £14.99 Per Person size: unchanged and still the only default
  if not exists (select 1 from item_variants where id = 'e4c8c9aa-dfd2-4f27-a516-98a09b7d7e32' and name = 'Heritage Feast Set menu (Per Person 1)' and price_pence = 1499 and is_default and is_available)
     or (select count(*) from item_variants where menu_item_id = 'd9d851ff-b762-4049-aa30-0be37cdcd99d' and is_default) <> 1
    then raise exception 'After-check: the Per Person size or default changed'; end if;
  -- Its price history and audit history are untouched (no new entries)
  if (select count(*) from selling_price_history where target_id = 'e4c8c9aa-dfd2-4f27-a516-98a09b7d7e32') <> (select price_history from _perperson_history)
     or (select count(*) from admin_audit_log where record_id::text = 'e4c8c9aa-dfd2-4f27-a516-98a09b7d7e32') <> (select audit_entries from _perperson_history)
    then raise exception 'After-check: Per Person size history changed'; end if;
  -- Muslim & Malay choices apply to exactly: Per Person, new Individual, new Family (never the 4 curry-specific sizes)
  if exists (select 1 from feast_choice_groups where id in ('b6ed7885-5ddf-40b5-ac10-5697a9866b45', 'fe5f1cfa-0f55-46df-9f1f-899a31cb710e')
              and not (variant_ids @> array['e4c8c9aa-dfd2-4f27-a516-98a09b7d7e32', 'eeb03470-e503-40e2-94a2-2d53bc3af87b', '5a9e8d58-f79c-4248-8c4f-c18bb038e854']::uuid[] and cardinality(variant_ids) = 3))
    then raise exception 'After-check: Muslim & Malay group sizes wrong'; end if;
  -- Exactly what was added
  if (select count(*) from item_variants where menu_item_id = 'd9d851ff-b762-4049-aa30-0be37cdcd99d') <> 7
     or (select count(*) from item_variants where menu_item_id = 'd9d851ff-b762-4049-aa30-0be37cdcd99d' and is_available) <> 5
    then raise exception 'After-check: expected 7 sizes, 5 switched on'; end if;
  if (select count(*) from feast_choice_groups where menu_item_id in ('61d97780-fb62-464f-9860-031050a28d22', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', '243caffb-013c-4ff5-9397-f840ca811119')) <> 6
    then raise exception 'After-check: expected 6 groups'; end if;
  if (select count(*) from feast_choice_options o join feast_choice_groups g on g.id = o.group_id
       where g.menu_item_id in ('61d97780-fb62-464f-9860-031050a28d22', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', '243caffb-013c-4ff5-9397-f840ca811119')) <> 10
    then raise exception 'After-check: expected 10 curry options'; end if;
  if exists (select 1 from feast_choice_options where kind in ('meat', 'poultry') and is_available and not halal_verified)
    then raise exception 'After-check: halal rule broken'; end if;
end $$;

commit;
