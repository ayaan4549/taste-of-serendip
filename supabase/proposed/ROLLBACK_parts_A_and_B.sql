-- =====================================================================
-- FULL ROLLBACK of Stage 2 Part A and (if it ran) Stage 3 Part B
-- Revision 4. PROPOSED - NOT YET RUN. Needs separate approval.
-- Runs as ONE transaction.
--
-- Restores every size's on/off and default setting exactly as recorded
-- in feast_setup_backup before Part A (and before Part B, if it ran),
-- then removes everything Part A added, by exact ID.
-- Never changes a price. The £14.99 Per Person size is never touched
-- unless Part B changed it, and Part B never does.
-- History protection: if any order has used a new size, group or
-- option, it STOPS without changing anything.
-- =====================================================================
begin;

create temp table _prices on commit drop as
  select id, price_pence from item_variants
   where menu_item_id in ('61d97780-fb62-464f-9860-031050a28d22', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', '243caffb-013c-4ff5-9397-f840ca811119')
     and id not in ('eeb03470-e503-40e2-94a2-2d53bc3af87b', '5a9e8d58-f79c-4248-8c4f-c18bb038e854')
  union all
  select id, price_pence from item_extras where menu_item_id in ('61d97780-fb62-464f-9860-031050a28d22', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', '243caffb-013c-4ff5-9397-f840ca811119');
create temp table _perperson on commit drop as select
  (select row(name, price_pence, is_default, is_available, sort_order)::text from item_variants where id = 'e4c8c9aa-dfd2-4f27-a516-98a09b7d7e32') as fingerprint,
  (select count(*) from selling_price_history where target_id = 'e4c8c9aa-dfd2-4f27-a516-98a09b7d7e32') as price_history,
  (select count(*) from admin_audit_log where record_id::text = 'e4c8c9aa-dfd2-4f27-a516-98a09b7d7e32') as audit_entries;
create temp table _includes on commit drop as select id, includes from menu_items
  where id in ('61d97780-fb62-464f-9860-031050a28d22', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', '243caffb-013c-4ff5-9397-f840ca811119');

do $$
declare n int;
begin
  -- R0. Stop if any order refers to records being removed
  select count(*) into n from order_items where variant_id in ('eeb03470-e503-40e2-94a2-2d53bc3af87b', '5a9e8d58-f79c-4248-8c4f-c18bb038e854');
  if n > 0 then raise exception 'R0 stopped: % order line(s) use the new sizes - switch them off instead of deleting', n; end if;
  select count(*) into n from order_item_choices
   where group_id in ('c5578314-84a7-4d39-be8f-2f442021fa77', '0b67b857-f58e-4672-ae44-5598d36e0ea6', 'b6ed7885-5ddf-40b5-ac10-5697a9866b45', 'fe5f1cfa-0f55-46df-9f1f-899a31cb710e', '22627757-5e8b-4941-8e06-f6aba7c12857', '4b3853ba-1efd-4e48-9fcf-a646a6ff4f1c')
      or option_id in (select id from feast_choice_options where group_id in ('c5578314-84a7-4d39-be8f-2f442021fa77', '0b67b857-f58e-4672-ae44-5598d36e0ea6', 'b6ed7885-5ddf-40b5-ac10-5697a9866b45', 'fe5f1cfa-0f55-46df-9f1f-899a31cb710e', '22627757-5e8b-4941-8e06-f6aba7c12857', '4b3853ba-1efd-4e48-9fcf-a646a6ff4f1c'));
  if n > 0 then raise exception 'R0 stopped: % order choice(s) use the new groups or options - switch them off instead', n; end if;
  -- R1. The backup taken before Part A must exist
  if not exists (select 1 from feast_setup_backup where stage = 'before_part_A')
    then raise exception 'R1 stopped: no backup from before Part A'; end if;
end $$;

-- 1. Restore on/off and default settings of the ORIGINAL sizes from the earliest backup
--    (before Part A). Part A changed none of them, so this undoes Part B if it ran.
--    Only sizes whose settings actually differ are touched, so the £14.99 Per Person
--    size (never changed) gets no new audit or history entries.
update item_variants v set is_available = b.is_available, is_default = b.is_default
  from (select distinct on (variant_id) variant_id, is_available, is_default
          from feast_setup_backup where stage = 'before_part_A' order by variant_id, id) b
 where v.id = b.variant_id
   and (v.is_available is distinct from b.is_available or v.is_default is distinct from b.is_default);

-- 2. Remove the curry/vegetable options and groups added by Part A (exact IDs).
--    This also removes any vegetable options you add later in those six groups.
delete from feast_choice_options where group_id in ('c5578314-84a7-4d39-be8f-2f442021fa77', '0b67b857-f58e-4672-ae44-5598d36e0ea6', 'b6ed7885-5ddf-40b5-ac10-5697a9866b45', 'fe5f1cfa-0f55-46df-9f1f-899a31cb710e', '22627757-5e8b-4941-8e06-f6aba7c12857', '4b3853ba-1efd-4e48-9fcf-a646a6ff4f1c');
delete from feast_choice_groups where id in ('c5578314-84a7-4d39-be8f-2f442021fa77', '0b67b857-f58e-4672-ae44-5598d36e0ea6', 'b6ed7885-5ddf-40b5-ac10-5697a9866b45', 'fe5f1cfa-0f55-46df-9f1f-899a31cb710e', '22627757-5e8b-4941-8e06-f6aba7c12857', '4b3853ba-1efd-4e48-9fcf-a646a6ff4f1c');

-- 3. Remove the two new sizes (exact IDs)
delete from item_variants where id in ('eeb03470-e503-40e2-94a2-2d53bc3af87b', '5a9e8d58-f79c-4248-8c4f-c18bb038e854');

-- 4. Remove the fixed inclusions from the three feasts. The column stays, because the
--    Stage 1 QA test also uses it (remove it with the QA cleanup if you wish).
update weekend_menus set fixed_includes = null
 where menu_item_id in ('61d97780-fb62-464f-9860-031050a28d22', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', '243caffb-013c-4ff5-9397-f840ca811119');

-- 5. Confirm the original state is back
do $$
begin
  -- every original size's on/off and default matches the backup from before Part A
  if exists (
    select 1 from (select distinct on (variant_id) variant_id, is_available, is_default from feast_setup_backup where stage = 'before_part_A' order by variant_id, id) b
    left join item_variants v on v.id = b.variant_id
    where v.id is null or v.is_available is distinct from b.is_available or v.is_default is distinct from b.is_default)
    then raise exception 'Check: a size was not restored exactly'; end if;
  if exists (select 1 from item_variants where id in ('eeb03470-e503-40e2-94a2-2d53bc3af87b', '5a9e8d58-f79c-4248-8c4f-c18bb038e854'))
    then raise exception 'Check: new sizes remain'; end if;
  if exists (select 1 from feast_choice_groups where menu_item_id in ('61d97780-fb62-464f-9860-031050a28d22', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', '243caffb-013c-4ff5-9397-f840ca811119'))
    then raise exception 'Check: feast groups remain'; end if;
  -- no price and no Includes list changed during the rollback
  if exists (select 1 from _prices p left join (select id, price_pence from item_variants union all select id, price_pence from item_extras) x on x.id = p.id
              where x.id is null or x.price_pence is distinct from p.price_pence)
    then raise exception 'Check: a price changed'; end if;
  if exists (select 1 from _includes i join menu_items m on m.id = i.id where m.includes is distinct from i.includes)
    then raise exception 'Check: an Includes list changed'; end if;
  -- the £14.99 Per Person size record and its history are exactly as before the rollback
  if (select row(name, price_pence, is_default, is_available, sort_order)::text from item_variants where id = 'e4c8c9aa-dfd2-4f27-a516-98a09b7d7e32') is distinct from (select fingerprint from _perperson)
     or (select count(*) from selling_price_history where target_id = 'e4c8c9aa-dfd2-4f27-a516-98a09b7d7e32') <> (select price_history from _perperson)
     or (select count(*) from admin_audit_log where record_id::text = 'e4c8c9aa-dfd2-4f27-a516-98a09b7d7e32') <> (select audit_entries from _perperson)
    then raise exception 'Check: the Per Person size or its history changed'; end if;
end $$;

-- 6. Remove the backup table last (everything is restored)
drop table public.feast_setup_backup;

commit;
-- Note: the price-history log keeps a line saying the two new sizes were added
-- with no price. That log is a permanent record by design, so it stays.
