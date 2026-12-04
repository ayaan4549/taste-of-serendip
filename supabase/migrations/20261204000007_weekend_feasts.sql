-- Weekend Feasts: set menus that can only be ordered for certain days (e.g. Saturday & Sunday).
alter table public.menu_items
  add column available_days smallint[] check (available_days is null or available_days <@ array[0,1,2,3,4,5,6]::smallint[]),
  add column includes text[] not null default '{}';
comment on column public.menu_items.available_days is 'Days of the week this dish can be ordered for (0 = Sunday … 6 = Saturday). NULL = every day.';
comment on column public.menu_items.includes is 'What a set menu includes, one entry per line.';

insert into public.categories (name, slug, description, sort_order)
values ('Weekend Feasts', 'weekend-feasts', 'The Weekend Sri Lankan Feast: bring the flavours of Sri Lanka to your weekend. Saturday and Sunday only. Weekend orders subject to availability; advance ordering recommended.', 0)
on conflict (slug) do nothing;

with c as (select id from public.categories where slug = 'weekend-feasts')
insert into public.menu_items (category_id, name, slug, description, includes, available_days, sort_order, is_featured)
select c.id, v.name, v.slug, v.descr, v.inc, array[0,6]::smallint[], v.ord, true from c, (values
 ('Ceylon Home Feast', 'ceylon-home-feast', 'A traditional Sri Lankan meal.',
   array['Fragrant Sri Lankan rice','Chicken curry','Parippu (dhal curry)','Seasonal vegetable curry','Pol sambol','Papadam','Traditional dessert: Watalappam'], 1),
 ('Muslim & Malay Heritage Feast', 'muslim-malay-heritage-feast', 'A celebration of Sri Lankan Muslim home cooking.',
   array['Fragrant yellow rice','Sri Lankan spiced beef curry, or babath curry as an alternative','Malay-style achcharu','Coconut sambol','Papadam','Coconut toffee'], 2),
 ('Family Weekend Feast', 'family-weekend-feast', 'A sharing selection for the whole family.',
   array['Sri Lankan rice','Chicken curry','Beef curry','Dhal curry','Vegetable curry','Pol sambol','Papadam','Watalappam'], 3)
) as v(name, slug, descr, inc, ord)
on conflict (slug) do nothing;

-- Curry choice for the Muslim & Malay feast (prices to be set by the owner)
insert into public.item_variants (menu_item_id, name, price_pence, is_default, sort_order)
select id, x.name, null, x.def, x.ord from public.menu_items, (values ('With spiced beef curry', true, 0), ('With babath curry', false, 1)) as x(name, def, ord)
where slug = 'muslim-malay-heritage-feast';

-- Let customers order up to a week ahead so they can pre-order for the coming weekend
update public.restaurant_settings set max_days_ahead = 7 where id = 1 and max_days_ahead < 7;
