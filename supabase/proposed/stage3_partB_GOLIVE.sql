-- =====================================================================
-- STAGE 3 - PART B: switch Muslim & Malay to Individual / Family sizes
-- (PROPOSED - NOT YET RUN). For GO-LIVE DAY only, at the same time as
-- the preview code goes live. Needs separate approval.
-- No deletes: the four old sizes are switched off and kept with their
-- IDs and prices for order history.
-- =====================================================================
begin;

do $$
begin
  -- B-C1. Part A must already have run (new sizes exist, switched off, belong to Muslim & Malay)
  if (select count(*) from item_variants where menu_item_id = 'd9d851ff-b762-4049-aa30-0be37cdcd99d' and not is_available
        and id in ('eeb03470-e503-40e2-94a2-2d53bc3af87b', '5a9e8d58-f79c-4248-8c4f-c18bb038e854')) <> 2
    then raise exception 'B-C1 failed: run Part A first'; end if;
  -- B-C2. The four old sizes exist, are on, and the original default is unchanged
  if (select count(*) from item_variants where is_available and id in ('329bec2e-7cba-4a3f-a6ea-bc5a5ce2f16c', '95991949-e317-4346-99e5-9a302660b9fa', 'bb4dddda-ca76-4edb-aa1c-f76aa537d585', '7f79b647-3e30-4bdd-83a0-f62ed7a8112a')) <> 4
     or not exists (select 1 from item_variants where id = '329bec2e-7cba-4a3f-a6ea-bc5a5ce2f16c' and is_default)
    then raise exception 'B-C2 failed: old sizes not in the expected state'; end if;
  -- B-C3. The new sizes must have prices you have entered (this script never sets prices)
  if exists (select 1 from item_variants where id in ('eeb03470-e503-40e2-94a2-2d53bc3af87b', '5a9e8d58-f79c-4248-8c4f-c18bb038e854') and price_pence is null)
    then raise exception 'B-C3 failed: enter prices for the new Individual and Family sizes first'; end if;
  -- B-C4. The Muslim & Malay curry group exists with at least one offerable curry
  if not exists (select 1 from feast_choice_options o join feast_choice_groups g on g.id = o.group_id
                 where g.id = 'b6ed7885-5ddf-40b5-ac10-5697a9866b45' and o.is_available and (o.kind not in ('meat', 'poultry') or o.halal_verified))
    then raise exception 'B-C4 failed: no curry can be chosen on Muslim & Malay yet'; end if;
end $$;

update item_variants set is_available = false, is_default = false
 where id in ('329bec2e-7cba-4a3f-a6ea-bc5a5ce2f16c', '95991949-e317-4346-99e5-9a302660b9fa',
              'bb4dddda-ca76-4edb-aa1c-f76aa537d585', '7f79b647-3e30-4bdd-83a0-f62ed7a8112a');
update item_variants set is_available = true, is_default = (id = 'eeb03470-e503-40e2-94a2-2d53bc3af87b')
 where id in ('eeb03470-e503-40e2-94a2-2d53bc3af87b', '5a9e8d58-f79c-4248-8c4f-c18bb038e854');

do $$
begin
  if (select count(*) from item_variants where menu_item_id = 'd9d851ff-b762-4049-aa30-0be37cdcd99d' and is_available) <> 2 then raise exception 'After-check: expected 2 sizes on'; end if;
  if (select count(*) from item_variants where menu_item_id = 'd9d851ff-b762-4049-aa30-0be37cdcd99d' and is_default) <> 1 then raise exception 'After-check: default-size conflict'; end if;
  if (select count(*) from item_variants where menu_item_id = 'd9d851ff-b762-4049-aa30-0be37cdcd99d') <> 6 then raise exception 'After-check: a size is missing'; end if;
end $$;

commit;
