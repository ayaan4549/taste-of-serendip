-- =====================================================================
-- STAGE 2 - PART A: Weekend feasts 1 curry + 2 vegetables (PROPOSED - NOT YET RUN)
-- Needs separate written approval before it is run.
-- Run as ONE transaction. Any failed safety check stops everything
-- and nothing is changed.
--
-- What the live website sees:
--   * Live site code never reads fixed_includes, feast_choice_groups
--     or feast_choice_options, so steps 1, A2, A3 and A4 are invisible to
--     live customers.
--   * The two new Muslim & Malay sizes are added SWITCHED OFF, so neither
--     site shows them. (Muslim & Malay now has a £14.99 base price, so a
--     switched-on size with no price of its own would show at £14.99.)
--     Their curry and vegetable groups apply only to those new sizes, so
--     the current four sizes keep working exactly as now until Part B.
--   * Part B (switch sizes over) is a SEPARATE file, for go-live day.
--   * menu_items.includes (the "Includes" lists the live site shows)
--     is NOT changed. The preview uses the new fixed_includes instead.
-- =====================================================================
begin;

-- ---------- STEP 1: schema (additive, one new optional column) ----------
alter table public.weekend_menus add column if not exists fixed_includes text[];
comment on column public.weekend_menus.fixed_includes is
  'Fixed items included with every feast (rice, sambol...). Null = use menu_items.includes.';

-- ---------- SAFETY CHECKS (stop if anything is unexpected) ----------
do $$
declare n int;
begin
  -- C1. The three feasts exist, with the expected names, and are weekend set menus
  select count(*) into n from menu_items m join weekend_menus w on w.menu_item_id = m.id
  where (m.id, m.name) in (('61d97780-fb62-464f-9860-031050a28d22'::uuid, 'Ceylon Home Feast'),
                           ('d9d851ff-b762-4049-aa30-0be37cdcd99d'::uuid, 'Muslim & Malay Heritage Feast'),
                           ('243caffb-013c-4ff5-9397-f840ca811119'::uuid, 'Family Weekend Feast'));
  if n <> 3 then raise exception 'C1 failed: expected the 3 feasts, found %', n; end if;

  -- C2. The four old Muslim & Malay sizes exist, belong to that feast, and are all currently on
  select count(*) into n from item_variants
  where menu_item_id = 'd9d851ff-b762-4049-aa30-0be37cdcd99d' and is_available
    and (id, name) in (('329bec2e-7cba-4a3f-a6ea-bc5a5ce2f16c'::uuid, 'Individual · spiced beef curry'),
                       ('95991949-e317-4346-99e5-9a302660b9fa'::uuid, 'Individual · babath curry'),
                       ('bb4dddda-ca76-4edb-aa1c-f76aa537d585'::uuid, 'Family portion · spiced beef curry'),
                       ('7f79b647-3e30-4bdd-83a0-f62ed7a8112a'::uuid, 'Family portion · babath curry'));
  if n <> 4 then raise exception 'C2 failed: expected 4 old Muslim & Malay sizes, found %', n; end if;
  select count(*) into n from item_variants where menu_item_id = 'd9d851ff-b762-4049-aa30-0be37cdcd99d';
  if n <> 4 then raise exception 'C2 failed: Muslim & Malay has % sizes, expected exactly 4', n; end if;

  -- C3. Default size is exactly one: "Individual · spiced beef curry"
  select count(*) into n from item_variants where menu_item_id = 'd9d851ff-b762-4049-aa30-0be37cdcd99d' and is_default;
  if n <> 1 or not exists (select 1 from item_variants where id = '329bec2e-7cba-4a3f-a6ea-bc5a5ce2f16c' and is_default)
    then raise exception 'C3 failed: default-size conflict on Muslim & Malay'; end if;

  -- C4. No size already called "Individual" or "Family portion" on Muslim & Malay
  if exists (select 1 from item_variants where menu_item_id = 'd9d851ff-b762-4049-aa30-0be37cdcd99d'
             and lower(name) in ('individual', 'family portion'))
    then raise exception 'C4 failed: a plain Individual/Family size already exists'; end if;

  -- C5. No duplicate groups: none of the 3 feasts already has a curry or vegetable group
  if exists (select 1 from feast_choice_groups
             where menu_item_id in ('61d97780-fb62-464f-9860-031050a28d22', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', '243caffb-013c-4ff5-9397-f840ca811119')
               and (lower(heading) like '%curry%' or lower(heading) like '%vegetable%'))
    then raise exception 'C5 failed: a curry or vegetable group already exists on one of the feasts'; end if;

  -- C6. None of the new record IDs is already in use (no duplicate rows)
  if exists (select 1 from item_variants where id in ('eeb03470-e503-40e2-94a2-2d53bc3af87b', '5a9e8d58-f79c-4248-8c4f-c18bb038e854'))
     or exists (select 1 from feast_choice_groups where id in ('c5578314-84a7-4d39-be8f-2f442021fa77', '0b67b857-f58e-4672-ae44-5598d36e0ea6', 'b6ed7885-5ddf-40b5-ac10-5697a9866b45', 'fe5f1cfa-0f55-46df-9f1f-899a31cb710e', '22627757-5e8b-4941-8e06-f6aba7c12857', '4b3853ba-1efd-4e48-9fcf-a646a6ff4f1c'))
     or exists (select 1 from feast_choice_options where id in ('ee50a926-bf21-4b78-ac6b-fcacdb9c5d77', 'a65ffda6-60fe-4690-b5b9-40270e64c2d9', '08581642-ec32-417d-a788-43fc0228a6e5', '4260731f-7f62-472e-89c4-aa46e7dca344', 'ff1515ec-c765-4e0a-b6f9-3c048e2c5ca3', '0488f499-5b4e-4cbe-9d6b-86560a3d4043', '720da553-b65a-4f4e-9056-99b43f0ce438', '73c66a40-3148-49a9-b1b8-7cee7ac0259a', 'bb5ed09d-d930-4857-abd1-076c4427d24b', '327b015f-106a-48c1-90b4-828340f2b58d'))
    then raise exception 'C6 failed: a new record ID already exists'; end if;

  -- C7. fixed_includes not already set (nothing to overwrite)
  if exists (select 1 from weekend_menus where menu_item_id in ('61d97780-fb62-464f-9860-031050a28d22', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', '243caffb-013c-4ff5-9397-f840ca811119') and fixed_includes is not null)
    then raise exception 'C7 failed: fixed inclusions already set'; end if;

  -- C8. The four current Muslim & Malay sizes still carry the prices you set (this script never changes prices)
  if (select string_agg(coalesce(price_pence::text, 'none'), '/' order by sort_order) from item_variants where menu_item_id = 'd9d851ff-b762-4049-aa30-0be37cdcd99d') is distinct from '799/799/799/1499'
    then raise exception 'C8 failed: Muslim & Malay size prices are not 7.99/7.99/7.99/14.99 - stop and review'; end if;

  -- C9. No order has ever used the old Muslim & Malay sizes (informational: they are retired, not deleted)
  select count(*) into n from order_items where variant_id in ('329bec2e-7cba-4a3f-a6ea-bc5a5ce2f16c', '95991949-e317-4346-99e5-9a302660b9fa', 'bb4dddda-ca76-4edb-aa1c-f76aa537d585', '7f79b647-3e30-4bdd-83a0-f62ed7a8112a');
  raise notice 'C9: % past order lines use the old sizes (kept either way)', n;

  -- C10. Ceylon prices are what we expect (this script never touches them)
  if (select price_pence from item_variants where id = '7d4b2f3d-316d-41c9-8ffc-3d62539d30b2') is distinct from 1499
     or (select price_pence from item_variants where id = 'fb414f69-07f2-4903-8cd1-a65b3353a39c') is distinct from 5500
    then raise exception 'C10 failed: Ceylon prices are not 14.99 / 55.00'; end if;
end $$;

-- ---------- PART A: additions only (exact IDs) ----------
-- A1. Two new Muslim & Malay sizes: NO price and SWITCHED OFF (invisible on both sites until Part B)
insert into item_variants (id, menu_item_id, name, price_pence, is_default, is_available, sort_order) values
  ('eeb03470-e503-40e2-94a2-2d53bc3af87b', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', 'Individual',     null, false, false, 4),
  ('5a9e8d58-f79c-4248-8c4f-c18bb038e854', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', 'Family portion', null, false, false, 5);

-- A2. Two groups per feast
--     Muslim & Malay groups apply ONLY to its two new sizes (variant_ids), so they
--     take effect when Part B switches those sizes on.
insert into feast_choice_groups (id, menu_item_id, heading, min_choices, max_choices, sort_order, variant_ids) values
  ('c5578314-84a7-4d39-be8f-2f442021fa77', '61d97780-fb62-464f-9860-031050a28d22', 'Choose 1 Curry',            1, 1, 1, null),
  ('0b67b857-f58e-4672-ae44-5598d36e0ea6', '61d97780-fb62-464f-9860-031050a28d22', 'Choose 2 Vegetable Dishes', 2, 2, 2, null),
  ('b6ed7885-5ddf-40b5-ac10-5697a9866b45', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', 'Choose 1 Curry',            1, 1, 1, array['eeb03470-e503-40e2-94a2-2d53bc3af87b', '5a9e8d58-f79c-4248-8c4f-c18bb038e854']::uuid[]),
  ('fe5f1cfa-0f55-46df-9f1f-899a31cb710e', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', 'Choose 2 Vegetable Dishes', 2, 2, 2, array['eeb03470-e503-40e2-94a2-2d53bc3af87b', '5a9e8d58-f79c-4248-8c4f-c18bb038e854']::uuid[]),
  ('22627757-5e8b-4941-8e06-f6aba7c12857', '243caffb-013c-4ff5-9397-f840ca811119', 'Choose 1 Curry',            1, 1, 1, null),
  ('4b3853ba-1efd-4e48-9fcf-a646a6ff4f1c', '243caffb-013c-4ff5-9397-f840ca811119', 'Choose 2 Vegetable Dishes', 2, 2, 2, null);

-- A3. Curry options, all included (0p). Meat and poultry stay hidden until halal supply is confirmed.
insert into feast_choice_options (id, group_id, name, kind, premium_pence, halal_verified, is_available, sort_order) values
  -- Ceylon Home Feast
  ('ee50a926-bf21-4b78-ac6b-fcacdb9c5d77', 'c5578314-84a7-4d39-be8f-2f442021fa77', 'Chicken curry', 'poultry', 0, false, false, 1),
  ('a65ffda6-60fe-4690-b5b9-40270e64c2d9', 'c5578314-84a7-4d39-be8f-2f442021fa77', 'Beef curry',    'meat',    0, false, false, 2),
  ('08581642-ec32-417d-a788-43fc0228a6e5', 'c5578314-84a7-4d39-be8f-2f442021fa77', 'Fish curry',    'fish',    0, false, true,  3),
  -- Muslim & Malay Heritage Feast
  ('4260731f-7f62-472e-89c4-aa46e7dca344', 'b6ed7885-5ddf-40b5-ac10-5697a9866b45', 'Chicken curry', 'poultry', 0, false, false, 1),
  ('ff1515ec-c765-4e0a-b6f9-3c048e2c5ca3', 'b6ed7885-5ddf-40b5-ac10-5697a9866b45', 'Beef curry',    'meat',    0, false, false, 2),
  ('0488f499-5b4e-4cbe-9d6b-86560a3d4043', 'b6ed7885-5ddf-40b5-ac10-5697a9866b45', 'Fish curry',    'fish',    0, false, true,  3),
  ('720da553-b65a-4f4e-9056-99b43f0ce438', 'b6ed7885-5ddf-40b5-ac10-5697a9866b45', 'Babath curry',  'meat',    0, false, false, 4),
  -- Family Weekend Feast (fish OFF until you enable it)
  ('73c66a40-3148-49a9-b1b8-7cee7ac0259a', '22627757-5e8b-4941-8e06-f6aba7c12857', 'Chicken curry', 'poultry', 0, false, false, 1),
  ('bb5ed09d-d930-4857-abd1-076c4427d24b', '22627757-5e8b-4941-8e06-f6aba7c12857', 'Beef curry',    'meat',    0, false, false, 2),
  ('327b015f-106a-48c1-90b4-828340f2b58d', '22627757-5e8b-4941-8e06-f6aba7c12857', 'Fish curry',    'fish',    0, false, false, 3);

-- A4. Fixed inclusions (new column only; menu_items.includes is left exactly as it is)
update weekend_menus set fixed_includes = array['Fragrant Sri Lankan rice', 'Pol sambol', 'Papadam']
  where menu_item_id = '61d97780-fb62-464f-9860-031050a28d22' and fixed_includes is null;
update weekend_menus set fixed_includes = array['Fragrant yellow rice', 'Malay-style achcharu', 'Coconut sambol', 'Papadam', 'Coconut toffee']
  where menu_item_id = 'd9d851ff-b762-4049-aa30-0be37cdcd99d' and fixed_includes is null;
update weekend_menus set fixed_includes = array['Sri Lankan rice', 'Pol sambol', 'Papadam', 'Watalappam']
  where menu_item_id = '243caffb-013c-4ff5-9397-f840ca811119' and fixed_includes is null;

-- ---------- AFTER-CHECKS (undo everything if the result is not exactly right) ----------
do $$
begin
  if (select count(*) from item_variants where menu_item_id = 'd9d851ff-b762-4049-aa30-0be37cdcd99d') <> 6 then raise exception 'After-check: expected 6 Muslim & Malay sizes (4 retired + 2 new)'; end if;
  if (select count(*) from item_variants where menu_item_id = 'd9d851ff-b762-4049-aa30-0be37cdcd99d' and is_available) <> 4 then raise exception 'After-check: the 4 current sizes must still be on, and the new ones off'; end if;
  if (select count(*) from item_variants where menu_item_id = 'd9d851ff-b762-4049-aa30-0be37cdcd99d' and is_default) <> 1
     or not exists (select 1 from item_variants where id = '329bec2e-7cba-4a3f-a6ea-bc5a5ce2f16c' and is_default) then raise exception 'After-check: default size changed'; end if;
  if (select string_agg(coalesce(price_pence::text, 'none'), '/' order by sort_order) from item_variants where menu_item_id = 'd9d851ff-b762-4049-aa30-0be37cdcd99d') <> '799/799/799/1499/none/none' then raise exception 'After-check: Muslim & Malay prices changed'; end if;
  if (select count(*) from feast_choice_groups where menu_item_id in ('61d97780-fb62-464f-9860-031050a28d22', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', '243caffb-013c-4ff5-9397-f840ca811119')) <> 6 then raise exception 'After-check: expected 6 groups'; end if;
  if (select count(*) from feast_choice_options o join feast_choice_groups g on g.id = o.group_id where g.menu_item_id in ('61d97780-fb62-464f-9860-031050a28d22', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', '243caffb-013c-4ff5-9397-f840ca811119')) <> 10 then raise exception 'After-check: expected 10 curry options'; end if;
  if exists (select 1 from feast_choice_options where kind in ('meat', 'poultry') and is_available and not halal_verified) then raise exception 'After-check: halal rule broken'; end if;
  if (select price_pence from item_variants where id = '7d4b2f3d-316d-41c9-8ffc-3d62539d30b2') <> 1499 or (select price_pence from item_variants where id = 'fb414f69-07f2-4903-8cd1-a65b3353a39c') <> 5500 then raise exception 'After-check: Ceylon prices changed'; end if;
end $$;

commit;
