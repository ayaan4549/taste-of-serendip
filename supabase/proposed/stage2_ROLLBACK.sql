-- =====================================================================
-- ROLLBACK of stage2_APPLY.sql (revision 5). PROPOSED - NOT YET RUN.
-- Needs separate approval. Runs as ONE transaction.
--
-- Removes exactly what Stage 2 added (by ID) and clears the three
-- "included with every feast" lists. Touches no size, extra, price,
-- feast record, Includes list, price history or audit history.
-- STOPS without changing anything if any order has used one of the
-- new choices (deleting them would remove order history).
-- Note: also removes any vegetable options you add later in these six groups.
-- =====================================================================
begin;

create temp table _before on commit drop as
  select 'size' k, id, name, price_pence, is_default, is_available from item_variants
   where menu_item_id in ('61d97780-fb62-464f-9860-031050a28d22', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', '243caffb-013c-4ff5-9397-f840ca811119')
  union all
  select 'extra', id, name, price_pence, null, is_available from item_extras
   where menu_item_id in ('61d97780-fb62-464f-9860-031050a28d22', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', '243caffb-013c-4ff5-9397-f840ca811119');
create temp table _includes on commit drop as select id, includes from menu_items
  where id in ('61d97780-fb62-464f-9860-031050a28d22', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', '243caffb-013c-4ff5-9397-f840ca811119');
create temp table _history on commit drop as
  select r.id,
         (select count(*) from admin_audit_log a where a.record_id::text = r.id::text) as audit_lines,
         (select count(*) from selling_price_history h where h.target_id = r.id) as price_lines
    from (select id from _before union all select id from _includes) r;

do $$
declare n int;
begin
  select count(*) into n from order_item_choices
   where group_id in ('c5578314-84a7-4d39-be8f-2f442021fa77', '0b67b857-f58e-4672-ae44-5598d36e0ea6', 'b6ed7885-5ddf-40b5-ac10-5697a9866b45', 'fe5f1cfa-0f55-46df-9f1f-899a31cb710e', '22627757-5e8b-4941-8e06-f6aba7c12857', '4b3853ba-1efd-4e48-9fcf-a646a6ff4f1c')
      or option_id in (select id from feast_choice_options where group_id in ('c5578314-84a7-4d39-be8f-2f442021fa77', '0b67b857-f58e-4672-ae44-5598d36e0ea6', 'b6ed7885-5ddf-40b5-ac10-5697a9866b45', 'fe5f1cfa-0f55-46df-9f1f-899a31cb710e', '22627757-5e8b-4941-8e06-f6aba7c12857', '4b3853ba-1efd-4e48-9fcf-a646a6ff4f1c'));
  if n > 0 then raise exception 'Stopped: % order choice(s) use these groups - switch the groups off instead of deleting', n; end if;
end $$;

delete from feast_choice_options where group_id in ('c5578314-84a7-4d39-be8f-2f442021fa77', '0b67b857-f58e-4672-ae44-5598d36e0ea6', 'b6ed7885-5ddf-40b5-ac10-5697a9866b45', 'fe5f1cfa-0f55-46df-9f1f-899a31cb710e', '22627757-5e8b-4941-8e06-f6aba7c12857', '4b3853ba-1efd-4e48-9fcf-a646a6ff4f1c');
delete from feast_choice_groups where id in ('c5578314-84a7-4d39-be8f-2f442021fa77', '0b67b857-f58e-4672-ae44-5598d36e0ea6', 'b6ed7885-5ddf-40b5-ac10-5697a9866b45', 'fe5f1cfa-0f55-46df-9f1f-899a31cb710e', '22627757-5e8b-4941-8e06-f6aba7c12857', '4b3853ba-1efd-4e48-9fcf-a646a6ff4f1c');
update weekend_menus set fixed_includes = null
 where menu_item_id in ('61d97780-fb62-464f-9860-031050a28d22', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', '243caffb-013c-4ff5-9397-f840ca811119');

do $$
begin
  if exists (select 1 from feast_choice_groups where menu_item_id in ('61d97780-fb62-464f-9860-031050a28d22', 'd9d851ff-b762-4049-aa30-0be37cdcd99d', '243caffb-013c-4ff5-9397-f840ca811119'))
    then raise exception 'Check: groups remain'; end if;
  if exists ((select * from _before) except
             (select 'size', id, name, price_pence, is_default, is_available from item_variants
              union all select 'extra', id, name, price_pence, null, is_available from item_extras))
    then raise exception 'Check: a size or extra changed'; end if;
  if exists (select 1 from _includes i join menu_items m on m.id = i.id where m.includes is distinct from i.includes)
    then raise exception 'Check: an Includes list changed'; end if;
  -- no size, extra or feast record gained audit or price-history entries
  -- (clearing the three "included" lists is itself recorded in the audit log, as it should be)
  if exists (select 1 from _history h where h.audit_lines <> (select count(*) from admin_audit_log a where a.record_id::text = h.id::text)
                                       or h.price_lines <> (select count(*) from selling_price_history p where p.target_id = h.id))
    then raise exception 'Check: audit or price history of a size, extra or feast changed'; end if;
end $$;

commit;
