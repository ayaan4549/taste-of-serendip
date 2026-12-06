-- =====================================================================
-- STAGE 1: test the new format on the hidden QA TEST SET MENU only
-- (PROPOSED - NOT YET RUN). Needs separate approval.
-- The QA TEST SET MENU is hidden from the menu on both sites
-- (hidden_from_menu = true), so customers never see it.
-- Changes no real feast. Old QA groups are switched off, not deleted.
-- =====================================================================
begin;

-- Optional new column (also part of Stage 2). The live site never reads it.
alter table public.weekend_menus add column if not exists fixed_includes text[];

do $$
begin
  if not exists (select 1 from menu_items where id = '60907e45-2c35-440e-910f-c4be226c1f6e' and name = 'QA TEST SET MENU' and hidden_from_menu)
    then raise exception 'S1 failed: QA TEST SET MENU missing or not hidden from customers'; end if;
  if exists (select 1 from feast_choice_groups where id in ('4a29a4b7-87f5-4cf9-9a2b-86114a5e7450', '710033f5-f301-4371-9d6e-4a31c1e6d511'))
     or exists (select 1 from feast_choice_groups where menu_item_id = '60907e45-2c35-440e-910f-c4be226c1f6e' and is_active and lower(heading) in ('qa choose 1 curry', 'qa choose 2 vegetable dishes'))
    then raise exception 'S1 failed: QA curry/vegetable groups already exist'; end if;
end $$;

-- Switch off the earlier QA test groups (kept, not deleted)
update feast_choice_groups set is_active = false where menu_item_id = '60907e45-2c35-440e-910f-c4be226c1f6e';

insert into feast_choice_groups (id, menu_item_id, heading, min_choices, max_choices, sort_order) values
  ('4a29a4b7-87f5-4cf9-9a2b-86114a5e7450', '60907e45-2c35-440e-910f-c4be226c1f6e', 'QA Choose 1 Curry',            1, 1, 10),
  ('710033f5-f301-4371-9d6e-4a31c1e6d511', '60907e45-2c35-440e-910f-c4be226c1f6e', 'QA Choose 2 Vegetable Dishes', 2, 2, 11);

insert into feast_choice_options (id, group_id, name, kind, premium_pence, halal_verified, halal_note, is_available, sort_order) values
  ('89498c96-3d5c-4e1e-838c-8cd8a8b30215', '4a29a4b7-87f5-4cf9-9a2b-86114a5e7450', 'QA Chicken curry', 'poultry', 0, true, 'QA test only - not a real supplier', true, 1),
  ('9f6ef4e6-5ed7-4039-a688-a08bfc5a1567', '4a29a4b7-87f5-4cf9-9a2b-86114a5e7450', 'QA Beef curry',    'meat',    0, true, 'QA test only - not a real supplier', true, 2),
  ('57d9fe9f-bc4a-4449-905e-63d8c79092d6', '4a29a4b7-87f5-4cf9-9a2b-86114a5e7450', 'QA Fish curry',    'fish',    0, false, null, true, 3),
  ('d4b02f9f-59fa-439d-a74d-9f7c6734a98a', '4a29a4b7-87f5-4cf9-9a2b-86114a5e7450', 'QA Babath curry',  'meat',    150, true, 'QA test only - not a real supplier', true, 4),
  ('56fbb46e-ea99-49e3-a92d-cf68b14711f5', '710033f5-f301-4371-9d6e-4a31c1e6d511', 'QA Dhal curry',    'vegetarian', 0, false, null, true, 1),
  ('c95bb473-e0c2-4907-9ddb-fdce424b894e', '710033f5-f301-4371-9d6e-4a31c1e6d511', 'QA Beetroot curry','vegetarian', 0, false, null, true, 2),
  ('d3cf7a20-bfca-4614-bd2f-2a4083376a35', '710033f5-f301-4371-9d6e-4a31c1e6d511', 'QA Green bean curry','vegan',   0, false, null, true, 3);

update weekend_menus set fixed_includes = array['QA rice', 'QA sambol', 'QA papadam']
 where menu_item_id = '60907e45-2c35-440e-910f-c4be226c1f6e';

commit;

-- ---------------- ROLLBACK for Stage 1 (run separately if needed) ----------------
-- begin;
-- do $$ begin
--   if exists (select 1 from order_item_choices where group_id in ('4a29a4b7-87f5-4cf9-9a2b-86114a5e7450', '710033f5-f301-4371-9d6e-4a31c1e6d511'))
--     then raise exception 'Stopped: an order uses these QA groups'; end if;
-- end $$;
-- delete from feast_choice_options where group_id in ('4a29a4b7-87f5-4cf9-9a2b-86114a5e7450', '710033f5-f301-4371-9d6e-4a31c1e6d511');
-- delete from feast_choice_groups where id in ('4a29a4b7-87f5-4cf9-9a2b-86114a5e7450', '710033f5-f301-4371-9d6e-4a31c1e6d511');
-- update feast_choice_groups set is_active = true where menu_item_id = '60907e45-2c35-440e-910f-c4be226c1f6e';
-- update weekend_menus set fixed_includes = null where menu_item_id = '60907e45-2c35-440e-910f-c4be226c1f6e';
-- commit;
