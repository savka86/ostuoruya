-- Freeze writes by legacy web clients only. Existing records, owner access and read policies remain unchanged.
do $$
begin
  if exists(select from public.ost_sales) or exists(select from public.ost_pages)
    or exists(select from public.ost_orders where phase not in ('waiting','draft','cancelled'))
    or exists(select from public.ost_jobs where issued or provider_id is not null)
    then raise exception 'Reconcile existing work before closing legacy intake'; end if;
end $$;
create policy ost_v5_stop_insert on public.ost_orders as restrictive for insert to anon,authenticated with check (false);
create policy ost_v5_stop_update on public.ost_orders as restrictive for update to anon,authenticated using (false) with check (false);
create policy ost_v5_stop_insert on public.ost_sales as restrictive for insert to anon,authenticated with check (false);
create policy ost_v5_stop_update on public.ost_sales as restrictive for update to anon,authenticated using (false) with check (false);
create policy ost_v5_stop_insert on public.ost_jobs as restrictive for insert to anon,authenticated with check (false);
create policy ost_v5_stop_update on public.ost_jobs as restrictive for update to anon,authenticated using (false) with check (false);
create policy ost_v5_stop_insert on public.ost_pages as restrictive for insert to anon,authenticated with check (false);
create policy ost_v5_stop_update on public.ost_pages as restrictive for update to anon,authenticated using (false) with check (false);
