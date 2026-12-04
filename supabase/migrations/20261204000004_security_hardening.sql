-- Anonymous visitors only ever need published reviews; role helpers are not callable anonymously.
drop policy "public read published" on public.reviews;
create policy "anon read published" on public.reviews for select to anon using (is_published);
create policy "auth read reviews" on public.reviews for select to authenticated using (is_published or public.is_staff((select auth.uid())));
revoke execute on function public.has_role(uuid, public.app_role) from public, anon;
revoke execute on function public.is_staff(uuid) from public, anon;
grant execute on function public.has_role(uuid, public.app_role) to authenticated;
grant execute on function public.is_staff(uuid) to authenticated;
