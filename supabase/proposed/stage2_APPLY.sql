-- =====================================================================
-- STAGE 2 (revision 5, rebuilt against the database as at 13:04, 6 Dec 2026)
-- 1 curry + 2 vegetables on all three feasts.
-- PROPOSED - NOT YET RUN. Needs separate written approval.
-- Runs as ONE transaction: any failed check stops everything, nothing changes.
--
-- ADDS ONLY: 6 choice groups, 10 curry options, and the "included with every
-- feast" list (weekend_menus.fixed_includes, read only by the preview code).
--
-- NEVER CHANGES: any size (record, ID, name, price, default, on/off), any extra
-- (including the 3 Ceylon £8.99 curry extras and the 3 Muslim & Malay extras),
-- any feast record, menu_items.includes (the lists the live site shows),
-- price history, the audit log, recipes or orders.
--
-- Vegetable groups start EMPTY, so no feast can be completed through the new
-- system until you add and switch on at least 2 vegetables for that feast.
-- The live site's code does not read any of these tables.
-- =====================================================================
begin;

-- ---------- PROTECTION SNAPSHOT (compared again at the end) ----------
create temp table _sizes on commit drop as
  select id, menu_item_id, name, price_pence, is_default, is_available, sort_order, serves from item_variants
   where menu_item_id in ('61d97780-fb62-464f-9860-031050a28d22', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', '243caffb-013c-4ff5-9397-f840ca811119');
create temp table _extras on commit drop as
  select id, menu_item_id, name, price_pence, kind, max_quantity, is_available, sort_order from item_extras
   where menu_item_id in ('61d97780-fb62-464f-9860-031050a28d22', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', '243caffb-013c-4ff5-9397-f840ca811119');
create temp table _items on commit drop as
  select id, name, base_price_pence, is_available, sort_order, hidden_from_menu, includes from menu_items
   where id in ('61d97780-fb62-464f-9860-031050a28d22', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', '243caffb-013c-4ff5-9397-f840ca811119');
create temp table _history on commit drop as
  select r.id,
         (select count(*) from admin_audit_log a where a.record_id::text = r.id::text) as audit_lines,
         (select count(*) from selling_price_history h where h.target_id = r.id) as price_lines
    from (select id from _sizes union all select id from _extras union all select id from _items) r;

-- ---------- SAFETY CHECKS ----------
do $$
declare n int;
begin
  -- C1. The three feasts exist, with the expected names, as published weekend set menus
  select count(*) into n from menu_items m join weekend_menus w on w.menu_item_id = m.id
   where (m.id, m.name) in (('61d97780-fb62-464f-9860-031050a28d22'::uuid, 'Ceylon Home Feast'),
                            ('d9d851ff-b762-4049-aa30-0be37cdcd99d'::uuid, 'Muslim & Malay Heritage Feast'),
                            ('243caffb-013c-4ff5-9397-f840ca811119'::uuid, 'Family Weekend Feast'));
  if n <> 3 then raise exception 'C1 failed: expected the 3 feasts, found %', n; end if;

  -- C2. The sizes are exactly today's 5 (IDs, names, prices, defaults, all switched on)
  select count(*) into n from item_variants
   where is_available and (id, menu_item_id, name, price_pence, is_default) in (
     ('7d4b2f3d-316d-41c9-8ffc-3d62539d30b2'::uuid, '61d97780-fb62-464f-9860-031050a28d22'::uuid, 'Individual', 1499, true),
     ('fb414f69-07f2-4903-8cd1-a65b3353a39c'::uuid, '61d97780-fb62-464f-9860-031050a28d22'::uuid, 'Family portion 4', 5500, false),
     ('329bec2e-7cba-4a3f-a6ea-bc5a5ce2f16c'::uuid, 'd9d851ff-b762-4049-aa30-0be37cdcd99d'::uuid, 'Heritage Feast Set menu (Per Person 1)', 1499, true),
     ('bb4dddda-ca76-4edb-aa1c-f76aa537d585'::uuid, 'd9d851ff-b762-4049-aa30-0be37cdcd99d'::uuid, 'Family portion · Heritage Feast Set menu (people 4)', 5500, false),
     ('fe9eb329-d079-43e3-b6de-ec2e2d769342'::uuid, '243caffb-013c-4ff5-9397-f840ca811119'::uuid, 'Family portion', 5500, true));
  if n <> 5 then raise exception 'C2 failed: sizes differ from the expected 5 (found % matching)', n; end if;
  select count(*) into n from _sizes;
  if n <> 5 then raise exception 'C2 failed: the feasts have % sizes, expected exactly 5', n; end if;

  -- C3. Exactly one default size per feast
  if exists (select menu_item_id from _sizes group by menu_item_id having count(*) filter (where is_default) <> 1)
    then raise exception 'C3 failed: default-size conflict'; end if;

  -- C4. The extras are exactly today's 6 (IDs, names, prices, switched on)
  select count(*) into n from item_extras
   where is_available and (id, name, price_pence) in (
     ('8355f92a-3ca9-49fd-8c15-5102a25a5a4e'::uuid, 'Beef Curry', 899),
     ('d332dfab-f9ed-40f2-bf39-e38fda43e180'::uuid, 'Chicken Curry', 899),
     ('6ffd1749-2220-44bc-86aa-620b07d60c3a'::uuid, 'Fish Curry', 899),
     ('b4dad8ae-bd4d-4ce4-b69d-0d1ff586abe6'::uuid, 'Individual · spiced beef curry', 899),
     ('90c6c8e6-0caf-4c99-93a2-8bde2ef4e36f'::uuid, 'Individual · babath curry', 899),
     ('393fbbce-fbb4-46ef-9e9d-c0e25cf8e00e'::uuid, 'Family portion · spiced beef curry', 899));
  if n <> 6 or (select count(*) from _extras) <> 6 then raise exception 'C4 failed: extras differ from the expected 6'; end if;

  -- C5. No choice groups on the feasts yet, and none of the new IDs is in use
  if exists (select 1 from feast_choice_groups where menu_item_id in ('61d97780-fb62-464f-9860-031050a28d22', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', '243caffb-013c-4ff5-9397-f840ca811119'))
    then raise exception 'C5 failed: a feast already has choice groups'; end if;
  if exists (select 1 from feast_choice_groups where id in ('c5578314-84a7-4d39-be8f-2f442021fa77', '0b67b857-f58e-4672-ae44-5598d36e0ea6', 'b6ed7885-5ddf-40b5-ac10-5697a9866b45', 'fe5f1cfa-0f55-46df-9f1f-899a31cb710e', '22627757-5e8b-4941-8e06-f6aba7c12857', '4b3853ba-1efd-4e48-9fcf-a646a6ff4f1c'))
     or exists (select 1 from feast_choice_options where id in ('ee50a926-bf21-4b78-ac6b-fcacdb9c5d77', 'a65ffda6-60fe-4690-b5b9-40270e64c2d9', '08581642-ec32-417d-a788-43fc0228a6e5', '4260731f-7f62-472e-89c4-aa46e7dca344', 'ff1515ec-c765-4e0a-b6f9-3c048e2c5ca3', '0488f499-5b4e-4cbe-9d6b-86560a3d4043', '720da553-b65a-4f4e-9056-99b43f0ce438', '73c66a40-3148-49a9-b1b8-7cee7ac0259a', 'bb5ed09d-d930-4857-abd1-076c4427d24b', '327b015f-106a-48c1-90b4-828340f2b58d'))
    then raise exception 'C5 failed: a new record ID already exists'; end if;

  -- C6. "Included with every feast" not yet set (nothing to overwrite)
  if exists (select 1 from weekend_menus where menu_item_id in ('61d97780-fb62-464f-9860-031050a28d22', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', '243caffb-013c-4ff5-9397-f840ca811119') and fixed_includes is not null)
    then raise exception 'C6 failed: fixed inclusions already set'; end if;

  -- C7. The current Includes lists are the ones the fixed lists below are based on
  if (select includes from menu_items where id = '61d97780-fb62-464f-9860-031050a28d22') is distinct from array['Fragrant Sri Lankan rice', 'Chicken curry', 'Parippu (dhal curry)', 'Seasonal vegetable curry', 'Pol sambol', 'Papadam']
     or (select includes from menu_items where id = 'd9d851ff-b762-4049-aa30-0be37cdcd99d') is distinct from array['Fragrant yellow rice', 'Sri Lankan spiced beef curry, or babath curry as an alternative', 'Malay-style achcharu', 'Coconut sambol', 'Papadam']
     or (select includes from menu_items where id = '243caffb-013c-4ff5-9397-f840ca811119') is distinct from array['Sri Lankan rice', 'Chicken curry', 'Beef curry', 'Dhal curry', 'Vegetable curry', 'Pol sambol', 'Papadam', 'Watalappam']
    then raise exception 'C7 failed: an Includes list has changed since this script was written - review first'; end if;
end $$;

-- ---------- ADDITIONS (exact IDs) ----------
-- 1. Two groups per feast. variant_ids = null means "every size of this feast", so on
--    Muslim & Malay both current sizes (Per Person £14.99 and Family people 4 £55.00) get them.
insert into feast_choice_groups (id, menu_item_id, heading, min_choices, max_choices, sort_order, variant_ids) values
  ('c5578314-84a7-4d39-be8f-2f442021fa77', '61d97780-fb62-464f-9860-031050a28d22', 'Choose 1 Curry',            1, 1, 1, null),
  ('0b67b857-f58e-4672-ae44-5598d36e0ea6', '61d97780-fb62-464f-9860-031050a28d22', 'Choose 2 Vegetable Dishes', 2, 2, 2, null),
  ('b6ed7885-5ddf-40b5-ac10-5697a9866b45', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', 'Choose 1 Curry',            1, 1, 1, null),
  ('fe5f1cfa-0f55-46df-9f1f-899a31cb710e', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', 'Choose 2 Vegetable Dishes', 2, 2, 2, null),
  ('22627757-5e8b-4941-8e06-f6aba7c12857', '243caffb-013c-4ff5-9397-f840ca811119', 'Choose 1 Curry',            1, 1, 1, null),
  ('4b3853ba-1efd-4e48-9fcf-a646a6ff4f1c', '243caffb-013c-4ff5-9397-f840ca811119', 'Choose 2 Vegetable Dishes', 2, 2, 2, null);

-- 2. Curry options, all included in the price (0p). Meat and poultry are hidden from
--    customers until you tick "Halal-verified supplier confirmed" and switch them on.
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
  -- Family Weekend Feast (fish OFF until you switch it on)
  ('73c66a40-3148-49a9-b1b8-7cee7ac0259a', '22627757-5e8b-4941-8e06-f6aba7c12857', 'Chicken curry', 'poultry', 0, false, false, 1),
  ('bb5ed09d-d930-4857-abd1-076c4427d24b', '22627757-5e8b-4941-8e06-f6aba7c12857', 'Beef curry',    'meat',    0, false, false, 2),
  ('327b015f-106a-48c1-90b4-828340f2b58d', '22627757-5e8b-4941-8e06-f6aba7c12857', 'Fish curry',    'fish',    0, false, false, 3);

-- 3. "Included with every feast" (new column only; menu_items.includes is not touched)
update weekend_menus set fixed_includes = array['Fragrant Sri Lankan rice', 'Pol sambol', 'Papadam']
 where menu_item_id = '61d97780-fb62-464f-9860-031050a28d22' and fixed_includes is null;
update weekend_menus set fixed_includes = array['Fragrant yellow rice', 'Malay-style achcharu', 'Coconut sambol', 'Papadam']
 where menu_item_id = 'd9d851ff-b762-4049-aa30-0be37cdcd99d' and fixed_includes is null;
update weekend_menus set fixed_includes = array['Sri Lankan rice', 'Pol sambol', 'Papadam', 'Watalappam']
 where menu_item_id = '243caffb-013c-4ff5-9397-f840ca811119' and fixed_includes is null;

-- ---------- AFTER-CHECKS (undo everything if not exactly right) ----------
do $$
begin
  if exists ((select * from _sizes) except (select id, menu_item_id, name, price_pence, is_default, is_available, sort_order, serves from item_variants))
     or (select count(*) from item_variants where menu_item_id in ('61d97780-fb62-464f-9860-031050a28d22', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', '243caffb-013c-4ff5-9397-f840ca811119')) <> 5
    then raise exception 'After-check: a size changed, or a size was added'; end if;
  if exists ((select * from _extras) except (select id, menu_item_id, name, price_pence, kind, max_quantity, is_available, sort_order from item_extras))
     or (select count(*) from item_extras where menu_item_id in ('61d97780-fb62-464f-9860-031050a28d22', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', '243caffb-013c-4ff5-9397-f840ca811119')) <> 6
    then raise exception 'After-check: an extra changed'; end if;
  if exists ((select * from _items) except (select id, name, base_price_pence, is_available, sort_order, hidden_from_menu, includes from menu_items))
    then raise exception 'After-check: a feast record or Includes list changed'; end if;
  if exists (select 1 from _history h where h.audit_lines <> (select count(*) from admin_audit_log a where a.record_id::text = h.id::text)
                                       or h.price_lines <> (select count(*) from selling_price_history p where p.target_id = h.id))
    then raise exception 'After-check: audit or price history changed'; end if;
  -- each feast: exactly one "1 curry" group and one "2 vegetables" group, covering all its sizes
  if (select count(*) from feast_choice_groups where menu_item_id in ('61d97780-fb62-464f-9860-031050a28d22', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', '243caffb-013c-4ff5-9397-f840ca811119')
        and variant_ids is null and is_active
        and ((heading = 'Choose 1 Curry' and min_choices = 1 and max_choices = 1) or (heading = 'Choose 2 Vegetable Dishes' and min_choices = 2 and max_choices = 2))) <> 6
    then raise exception 'After-check: groups not as expected'; end if;
  if (select count(*) from feast_choice_options o join feast_choice_groups g on g.id = o.group_id
       where g.menu_item_id in ('61d97780-fb62-464f-9860-031050a28d22', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', '243caffb-013c-4ff5-9397-f840ca811119')) <> 10
    then raise exception 'After-check: expected 10 curry options and no vegetables yet'; end if;
  if exists (select 1 from feast_choice_options where kind in ('meat', 'poultry') and is_available and not halal_verified)
    then raise exception 'After-check: halal rule broken'; end if;
end $$;

commit;
