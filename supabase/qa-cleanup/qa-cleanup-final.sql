-- FINAL cleanup of temporary QA test records, steps 1-6 only (2026-12-05). NOT YET RUN: awaiting owner approval.
-- Removes exactly 11 rows. Keeps "QA Test Zone" and its ZZ99 postcode untouched.
-- Backup of every row: qa-records-backup-2026-12-05.json

begin;

do $$
declare n int;
begin
  -- Safety check: stop if any order refers to a QA record (0 orders exist today)
  if exists (select 1 from public.order_items where menu_item_id in ('6a446891-0a09-47a3-b295-26c9d8ceb12a','60907e45-2c35-440e-910f-c4be226c1f6e'))
     or exists (select 1 from public.orders where discount_code_id = 'b5c2fe3f-bc70-41ba-b96b-528f2c745477'
                or time_slot_id in ('90ff6f22-d729-4753-8a58-71726b145e6f','51d3f687-e8da-4224-923e-9bde2c90964e','e1ba1364-df8a-4bab-86b5-d04d635f2f1e','bce1902b-2a38-4bca-87f7-aca2b65fae2f')) then
    raise exception 'STOPPED: a real order refers to a QA record. Nothing was changed.';
  end if;

  -- 1. QATEST10 discount code (1 row)
  delete from public.discount_codes
   where id = 'b5c2fe3f-bc70-41ba-b96b-528f2c745477' and code = 'QATEST10';
  get diagnostics n = row_count; if n <> 1 then raise exception 'STOPPED at step 1: expected 1 row, got %', n; end if;

  -- 2. Weekend settings of QA TEST SET MENU (1 row)
  delete from public.weekend_menus
   where id = 'a8f4760b-f3b1-464a-a63e-9aebe748e12a' and menu_item_id = '60907e45-2c35-440e-910f-c4be226c1f6e';
  get diagnostics n = row_count; if n <> 1 then raise exception 'STOPPED at step 2: expected 1 row, got %', n; end if;

  -- 3. Portions of QA TEST DISH: Regular, Large (2 rows)
  delete from public.item_variants
   where id in ('820bb2ab-0758-4863-8009-0cd0c71ec8a7','c0b95a3b-55af-43af-a4e1-1520cf81a94e')
     and menu_item_id = '6a446891-0a09-47a3-b295-26c9d8ceb12a';
  get diagnostics n = row_count; if n <> 2 then raise exception 'STOPPED at step 3: expected 2 rows, got %', n; end if;

  -- 4. "QA Extra" add-on (1 row)
  delete from public.item_extras
   where id = 'fb10a917-3883-4171-8493-c0a1b0cd2e6e' and menu_item_id = '6a446891-0a09-47a3-b295-26c9d8ceb12a' and name = 'QA Extra';
  get diagnostics n = row_count; if n <> 1 then raise exception 'STOPPED at step 4: expected 1 row, got %', n; end if;

  -- 5. The two hidden QA dishes (2 rows)
  delete from public.menu_items
   where id in ('6a446891-0a09-47a3-b295-26c9d8ceb12a','60907e45-2c35-440e-910f-c4be226c1f6e')
     and slug in ('qa-test-dish','qa-test-set-menu') and name like 'QA TEST %';
  get diagnostics n = row_count; if n <> 2 then raise exception 'STOPPED at step 5: expected 2 rows, got %', n; end if;

  -- 6. The four test time slots (4 rows)
  delete from public.time_slots
   where id in ('90ff6f22-d729-4753-8a58-71726b145e6f','51d3f687-e8da-4224-923e-9bde2c90964e','e1ba1364-df8a-4bab-86b5-d04d635f2f1e','bce1902b-2a38-4bca-87f7-aca2b65fae2f')
     and slot_start = '18:00' and slot_end = '18:30' and max_orders = 3;
  get diagnostics n = row_count; if n <> 4 then raise exception 'STOPPED at step 6: expected 4 rows, got %', n; end if;

  -- Final check: the QA delivery zone and postcode must still be there
  if (select count(*) from public.delivery_zones where id = '835fcd09-0ac1-4875-945e-80a7d9f070c5') <> 1
     or (select count(*) from public.delivery_postcodes where id = 'b1a74c3f-9b35-4d1e-9209-e30076804c0a') <> 1 then
    raise exception 'STOPPED: delivery zone or postcode missing. Nothing was changed.';
  end if;
end $$;

commit;
