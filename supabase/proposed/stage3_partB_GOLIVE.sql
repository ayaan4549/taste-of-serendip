-- =====================================================================
-- STAGE 3 - PART B (revision 4): switch Muslim & Malay to Individual / Family
-- PROPOSED - NOT YET RUN. GO-LIVE DAY only, together with the preview
-- code going live. Needs separate approval.
--
-- * The 4 curry-specific sizes are switched OFF (kept with IDs, prices
--   and history; never deleted).
-- * The new Individual and Family sizes are switched ON. They must have
--   prices you have entered first. This script never sets prices.
-- * The £14.99 "Heritage Feast Set menu (Per Person 1)" size is NOT
--   touched: it stays on, at £14.99, and stays the default size. It already
--   has the curry and vegetable choices from Part A.
-- =====================================================================
begin;

create temp table _protect on commit drop as
  select id, name, price_pence, is_default, is_available, sort_order, serves from item_variants
   where menu_item_id in ('61d97780-fb62-464f-9860-031050a28d22', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', '243caffb-013c-4ff5-9397-f840ca811119')
     and id not in ('329bec2e-7cba-4a3f-a6ea-bc5a5ce2f16c', '95991949-e317-4346-99e5-9a302660b9fa', 'bb4dddda-ca76-4edb-aa1c-f76aa537d585', '7f79b647-3e30-4bdd-83a0-f62ed7a8112a',
                    'eeb03470-e503-40e2-94a2-2d53bc3af87b', '5a9e8d58-f79c-4248-8c4f-c18bb038e854');

do $$
declare n int;
begin
  -- B-C1. Part A has run: the new sizes exist, belong to Muslim & Malay, and are off
  if (select count(*) from item_variants where menu_item_id = 'd9d851ff-b762-4049-aa30-0be37cdcd99d' and not is_available and not is_default
        and id in ('eeb03470-e503-40e2-94a2-2d53bc3af87b', '5a9e8d58-f79c-4248-8c4f-c18bb038e854')) <> 2
    then raise exception 'B-C1 failed: run Part A first'; end if;
  -- B-C2. The four old sizes exist and are on
  if (select count(*) from item_variants where is_available and menu_item_id = 'd9d851ff-b762-4049-aa30-0be37cdcd99d'
        and id in ('329bec2e-7cba-4a3f-a6ea-bc5a5ce2f16c', '95991949-e317-4346-99e5-9a302660b9fa', 'bb4dddda-ca76-4edb-aa1c-f76aa537d585', '7f79b647-3e30-4bdd-83a0-f62ed7a8112a')) <> 4
    then raise exception 'B-C2 failed: the 4 old sizes are not all on'; end if;
  -- B-C3. None of the four old sizes is the default (switching off a default would leave a conflict)
  if exists (select 1 from item_variants where is_default and id in ('329bec2e-7cba-4a3f-a6ea-bc5a5ce2f16c', '95991949-e317-4346-99e5-9a302660b9fa', 'bb4dddda-ca76-4edb-aa1c-f76aa537d585', '7f79b647-3e30-4bdd-83a0-f62ed7a8112a'))
    then raise exception 'B-C3 failed: an old size is the default - choose another default first'; end if;
  -- B-C4. The new sizes have prices you have entered
  if exists (select 1 from item_variants where id in ('eeb03470-e503-40e2-94a2-2d53bc3af87b', '5a9e8d58-f79c-4248-8c4f-c18bb038e854') and price_pence is null)
    then raise exception 'B-C4 failed: enter prices for the new Individual and Family sizes first'; end if;
  -- B-C5. At least one curry can actually be chosen on Muslim & Malay
  if not exists (select 1 from feast_choice_options o where o.group_id = 'b6ed7885-5ddf-40b5-ac10-5697a9866b45' and o.is_available and (o.kind not in ('meat', 'poultry') or o.halal_verified))
    then raise exception 'B-C5 failed: no curry can be chosen on Muslim & Malay yet'; end if;
  -- B-C6. At least two vegetables can be chosen on Muslim & Malay
  if (select count(*) from feast_choice_options o where o.group_id = 'fe5f1cfa-0f55-46df-9f1f-899a31cb710e' and o.is_available) < 2
    then raise exception 'B-C6 failed: add at least 2 vegetable dishes to Muslim & Malay first'; end if;
  -- B-C7. Informational: past orders on the four sizes (they are kept either way)
  select count(*) into n from order_items where variant_id in ('329bec2e-7cba-4a3f-a6ea-bc5a5ce2f16c', '95991949-e317-4346-99e5-9a302660b9fa', 'bb4dddda-ca76-4edb-aa1c-f76aa537d585', '7f79b647-3e30-4bdd-83a0-f62ed7a8112a');
  raise notice 'B-C7: % past order lines use the four sizes being switched off (kept)', n;
end $$;

-- Backup of the exact settings before this change (used by the rollback)
insert into feast_setup_backup (stage, variant_id, menu_item_id, name, price_pence, is_default, is_available, sort_order)
select 'before_part_B', id, menu_item_id, name, price_pence, is_default, is_available, sort_order
  from item_variants where menu_item_id = 'd9d851ff-b762-4049-aa30-0be37cdcd99d';

update item_variants set is_available = false
 where id in ('329bec2e-7cba-4a3f-a6ea-bc5a5ce2f16c', '95991949-e317-4346-99e5-9a302660b9fa', 'bb4dddda-ca76-4edb-aa1c-f76aa537d585', '7f79b647-3e30-4bdd-83a0-f62ed7a8112a');
update item_variants set is_available = true
 where id in ('eeb03470-e503-40e2-94a2-2d53bc3af87b', '5a9e8d58-f79c-4248-8c4f-c18bb038e854');

do $$
begin
  if exists ((select * from _protect) except
             (select id, name, price_pence, is_default, is_available, sort_order, serves from item_variants))
    then raise exception 'After-check: a size that should not change has changed'; end if;
  if not exists (select 1 from item_variants where id = 'e4c8c9aa-dfd2-4f27-a516-98a09b7d7e32' and price_pence = 1499 and is_default and is_available)
    then raise exception 'After-check: the Per Person size changed'; end if;
  if (select count(*) from item_variants where menu_item_id = 'd9d851ff-b762-4049-aa30-0be37cdcd99d' and is_available) <> 3
    then raise exception 'After-check: expected 3 sizes on (Per Person, Individual, Family)'; end if;
  if (select count(*) from item_variants where menu_item_id = 'd9d851ff-b762-4049-aa30-0be37cdcd99d' and is_default) <> 1
    then raise exception 'After-check: default-size conflict'; end if;
  if (select count(*) from item_variants where menu_item_id = 'd9d851ff-b762-4049-aa30-0be37cdcd99d') <> 7
    then raise exception 'After-check: a size is missing'; end if;
end $$;

commit;
