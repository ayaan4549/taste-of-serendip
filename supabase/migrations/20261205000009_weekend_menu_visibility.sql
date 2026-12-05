-- Unpublished weekend set menus are hidden from the public menu via a flag on the dish (kept in step by trigger).
alter table public.menu_items add column hidden_from_menu boolean not null default false;
comment on column public.menu_items.hidden_from_menu is 'True while the dish is an unpublished weekend set menu. Maintained by trigger from weekend_menus.is_published.';

create or replace function public.sync_weekend_days()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    update public.menu_items set available_days = null, hidden_from_menu = false where id = old.menu_item_id;
    return old;
  end if;
  update public.menu_items set available_days = new.days, hidden_from_menu = not new.is_published where id = new.menu_item_id;
  return new;
end $$;
revoke execute on function public.sync_weekend_days() from public, anon, authenticated;

create or replace trigger trg_weekend_days after insert or update of days, is_published, menu_item_id or delete on public.weekend_menus
  for each row execute function public.sync_weekend_days();

update public.menu_items m set hidden_from_menu = not w.is_published from public.weekend_menus w where w.menu_item_id = m.id;
