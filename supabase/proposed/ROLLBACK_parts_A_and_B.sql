-- =====================================================================
-- FULL ROLLBACK of feast_curry_setup_APPLY.sql (PROPOSED - NOT YET RUN)
-- Puts everything back exactly as it was before the setup script.
-- Needs separate approval before it is run. Runs as ONE transaction.
--
-- History protection: if any order has used one of the new sizes,
-- groups or options, this script STOPS without changing anything.
-- Deleting them would remove history, so they would be switched off instead.
-- =====================================================================
begin;

do $$
declare n int;
begin
  -- R0. Stop if any order refers to the records being removed
  select count(*) into n from order_items where variant_id in ('eeb03470-e503-40e2-94a2-2d53bc3af87b', '5a9e8d58-f79c-4248-8c4f-c18bb038e854');
  if n > 0 then raise exception 'R0 stopped: % order line(s) use the new sizes - switch them off instead of deleting', n; end if;
  select count(*) into n from order_item_choices
   where group_id in ('c5578314-84a7-4d39-be8f-2f442021fa77', '0b67b857-f58e-4672-ae44-5598d36e0ea6', 'b6ed7885-5ddf-40b5-ac10-5697a9866b45', 'fe5f1cfa-0f55-46df-9f1f-899a31cb710e', '22627757-5e8b-4941-8e06-f6aba7c12857', '4b3853ba-1efd-4e48-9fcf-a646a6ff4f1c')
      or option_id in (select id from feast_choice_options where group_id in ('c5578314-84a7-4d39-be8f-2f442021fa77', '0b67b857-f58e-4672-ae44-5598d36e0ea6', 'b6ed7885-5ddf-40b5-ac10-5697a9866b45', 'fe5f1cfa-0f55-46df-9f1f-899a31cb710e', '22627757-5e8b-4941-8e06-f6aba7c12857', '4b3853ba-1efd-4e48-9fcf-a646a6ff4f1c'));
  if n > 0 then raise exception 'R0 stopped: % order choice(s) use the new groups or options - switch them off instead', n; end if;

  -- R1. The four old sizes must still exist (they were only switched off)
  select count(*) into n from item_variants where id in ('329bec2e-7cba-4a3f-a6ea-bc5a5ce2f16c', '95991949-e317-4346-99e5-9a302660b9fa', 'bb4dddda-ca76-4edb-aa1c-f76aa537d585', '7f79b647-3e30-4bdd-83a0-f62ed7a8112a');
  if n <> 4 then raise exception 'R1 stopped: expected the 4 old sizes, found %', n; end if;
end $$;

-- 1. Remove the curry options and groups added by the setup (exact IDs).
--    This also removes any vegetable options you added in those six groups since.
delete from feast_choice_options where group_id in ('c5578314-84a7-4d39-be8f-2f442021fa77', '0b67b857-f58e-4672-ae44-5598d36e0ea6', 'b6ed7885-5ddf-40b5-ac10-5697a9866b45', 'fe5f1cfa-0f55-46df-9f1f-899a31cb710e', '22627757-5e8b-4941-8e06-f6aba7c12857', '4b3853ba-1efd-4e48-9fcf-a646a6ff4f1c');
delete from feast_choice_groups where id in ('c5578314-84a7-4d39-be8f-2f442021fa77', '0b67b857-f58e-4672-ae44-5598d36e0ea6', 'b6ed7885-5ddf-40b5-ac10-5697a9866b45', 'fe5f1cfa-0f55-46df-9f1f-899a31cb710e', '22627757-5e8b-4941-8e06-f6aba7c12857', '4b3853ba-1efd-4e48-9fcf-a646a6ff4f1c');

-- 2. Restore the four old sizes and the original default exactly:
--    "Individual · spiced beef curry" was the only default; all four were available.
update item_variants set is_available = true,
       is_default = (id = '329bec2e-7cba-4a3f-a6ea-bc5a5ce2f16c')
 where id in ('329bec2e-7cba-4a3f-a6ea-bc5a5ce2f16c', '95991949-e317-4346-99e5-9a302660b9fa', 'bb4dddda-ca76-4edb-aa1c-f76aa537d585', '7f79b647-3e30-4bdd-83a0-f62ed7a8112a');

-- 3. Remove the two new sizes (exact IDs)
delete from item_variants where id in ('eeb03470-e503-40e2-94a2-2d53bc3af87b', '5a9e8d58-f79c-4248-8c4f-c18bb038e854');

-- 4. Remove the fixed inclusions, then the column itself
update weekend_menus set fixed_includes = null
 where menu_item_id in ('61d97780-fb62-464f-9860-031050a28d22', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', '243caffb-013c-4ff5-9397-f840ca811119');
alter table public.weekend_menus drop column if exists fixed_includes;

-- 5. Confirm everything is back to the original state.
--    The original "Includes" lists were never changed by the setup; this proves it.
do $$
begin
  if (select count(*) from item_variants where menu_item_id = 'd9d851ff-b762-4049-aa30-0be37cdcd99d') <> 4 then raise exception 'Check: Muslim & Malay should have its original 4 sizes'; end if;
  if (select count(*) from item_variants where menu_item_id = 'd9d851ff-b762-4049-aa30-0be37cdcd99d' and is_available) <> 4 then raise exception 'Check: all 4 original sizes should be available'; end if;
  if not exists (select 1 from item_variants where id = '329bec2e-7cba-4a3f-a6ea-bc5a5ce2f16c' and is_default)
     or (select count(*) from item_variants where menu_item_id = 'd9d851ff-b762-4049-aa30-0be37cdcd99d' and is_default) <> 1 then raise exception 'Check: original default not restored'; end if;
  if exists (select 1 from feast_choice_groups where menu_item_id in ('61d97780-fb62-464f-9860-031050a28d22', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', '243caffb-013c-4ff5-9397-f840ca811119')) then raise exception 'Check: feast groups remain'; end if;
  if (select includes from menu_items where id = '61d97780-fb62-464f-9860-031050a28d22') is distinct from array['Fragrant Sri Lankan rice', 'Chicken curry', 'Parippu (dhal curry)', 'Seasonal vegetable curry', 'Pol sambol', 'Papadam']
     or (select includes from menu_items where id = '243caffb-013c-4ff5-9397-f840ca811119') is distinct from array['Sri Lankan rice', 'Chicken curry', 'Beef curry', 'Dhal curry', 'Vegetable curry', 'Pol sambol', 'Papadam', 'Watalappam']
     or (select includes from menu_items where id = 'd9d851ff-b762-4049-aa30-0be37cdcd99d') is distinct from array['Fragrant yellow rice', 'Sri Lankan spiced beef curry, or babath curry as an alternative', 'Malay-style achcharu', 'Coconut sambol', 'Papadam', 'Coconut toffee']
    then raise exception 'Check: original Includes lists differ'; end if;
end $$;

commit;
-- Note: the price-history log keeps a line saying the two new sizes were added
-- with no price. That log is a permanent record by design, so it stays.
