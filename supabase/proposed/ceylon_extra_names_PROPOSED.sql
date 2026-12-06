-- =====================================================================
-- PROPOSED - NOT YET RUN. Separate from Stage 2; needs its own approval.
-- Renames the three Ceylon paid extras so customers can see they are
-- ADDITIONAL curries, not the included one. Changes the name only:
-- same records, IDs, £8.99 prices, maximum of 3, switched on.
--
--   Beef Curry     ->  Extra Beef Curry     (8355f92a-3ca9-49fd-8c15-5102a25a5a4e)
--   Chicken Curry  ->  Extra Chicken Curry  (d332dfab-f9ed-40f2-bf39-e38fda43e180)
--   Fish Curry     ->  Extra Fish Curry     (6ffd1749-2220-44bc-86aa-620b07d60c3a)
--
-- Note: this is the customer-facing name, so it shows on the LIVE menu too as
-- soon as it runs. Past orders keep the name they were placed with.
-- The audit log will record each rename (that is its job).
-- =====================================================================
begin;
do $$
begin
  if (select count(*) from item_extras where menu_item_id = '61d97780-fb62-464f-9860-031050a28d22' and price_pence = 899 and (id, name) in (
        ('8355f92a-3ca9-49fd-8c15-5102a25a5a4e'::uuid, 'Beef Curry'),
        ('d332dfab-f9ed-40f2-bf39-e38fda43e180'::uuid, 'Chicken Curry'),
        ('6ffd1749-2220-44bc-86aa-620b07d60c3a'::uuid, 'Fish Curry'))) <> 3
    then raise exception 'Stopped: the three Ceylon extras are not as expected'; end if;
end $$;
update item_extras set name = 'Extra Beef Curry'    where id = '8355f92a-3ca9-49fd-8c15-5102a25a5a4e' and name = 'Beef Curry';
update item_extras set name = 'Extra Chicken Curry' where id = 'd332dfab-f9ed-40f2-bf39-e38fda43e180' and name = 'Chicken Curry';
update item_extras set name = 'Extra Fish Curry'    where id = '6ffd1749-2220-44bc-86aa-620b07d60c3a' and name = 'Fish Curry';
do $$
begin
  if (select count(*) from item_extras where price_pence = 899 and max_quantity = 3 and is_available and name in ('Extra Beef Curry', 'Extra Chicken Curry', 'Extra Fish Curry')
        and id in ('8355f92a-3ca9-49fd-8c15-5102a25a5a4e', 'd332dfab-f9ed-40f2-bf39-e38fda43e180', '6ffd1749-2220-44bc-86aa-620b07d60c3a')) <> 3
    then raise exception 'After-check failed'; end if;
end $$;
commit;

-- ROLLBACK (run separately if needed):
-- begin;
-- update item_extras set name = 'Beef Curry'    where id = '8355f92a-3ca9-49fd-8c15-5102a25a5a4e' and name = 'Extra Beef Curry';
-- update item_extras set name = 'Chicken Curry' where id = 'd332dfab-f9ed-40f2-bf39-e38fda43e180' and name = 'Extra Chicken Curry';
-- update item_extras set name = 'Fish Curry'    where id = '6ffd1749-2220-44bc-86aa-620b07d60c3a' and name = 'Extra Fish Curry';
-- commit;
