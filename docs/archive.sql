-- Optional one-time export for the closed, unpaid legacy workshop only.
-- Run via psql on the approved RU node with a read-only account.
begin transaction isolation level repeatable read read only;
do $$
begin
 if exists(select from public.ost_sales) or exists(select from public.ost_pages)
    or exists(select from public.ost_orders where phase not in ('waiting','draft','cancelled'))
    or exists(select from public.ost_jobs where issued or provider_id is not null)
    then raise exception 'Review active orders before export'; end if;
end $$;
select json_build_object(
 'drafts',coalesce((select json_agg(q) from
  (select id,book,price_rub,phase,created_at from public.ost_orders order by created_at,id) q),'[]'::json),
 'jobs',coalesce((select json_agg(q) from
  (select order_id,book,page,state,created_at from public.ost_jobs order by created_at,order_id,page) q),'[]'::json)
);
commit;
