-- Give a discount use back when an unpaid card order expires or fails (server-only)
create or replace function public.release_discount(_id uuid)
returns void language sql security definer set search_path = public as $$
  update public.discount_codes set uses_count = greatest(uses_count - 1, 0) where id = _id
$$;
revoke execute on function public.release_discount(uuid) from public, anon, authenticated;
