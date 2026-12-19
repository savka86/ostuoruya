-- Fresh project, run once. Supply the hash of the owner's random proof privately.
begin;
create schema if not exists ost_private;
revoke all on schema ost_private from public, anon, authenticated;
grant usage on schema ost_private to anon;

create table public.ost_studio (
 id boolean primary key default true check(id),
 proof_digest text not null check (proof_digest ~ '^[0-9a-f]{64}$')
);
insert into public.ost_studio(proof_digest) values ('__PROOF_DIGEST__');
alter table public.ost_studio enable row level security;
revoke all on public.ost_studio from anon, authenticated, public;
grant select on public.ost_studio to anon;

create function ost_private.fingerprint(h text) returns text language sql stable security invoker
set search_path = '' as $$
 select encode(sha256(convert_to(nullif(current_setting('request.headers',true),'')::jsonb ->> h,'UTF8')),'hex')
$$;
create policy proof_only on public.ost_studio for select to anon
using (proof_digest=(select ost_private.fingerprint('x-studio-proof')));
create function ost_private.is_owner() returns boolean language sql stable security invoker
set search_path = '' as $$ select exists(select 1 from public.ost_studio where id) $$;
revoke all on function ost_private.fingerprint(text),ost_private.is_owner() from public, authenticated;
grant execute on function ost_private.fingerprint(text),ost_private.is_owner() to anon;

create table public.ost_orders (
 id uuid primary key default gen_random_uuid(),
 book smallint not null check (book between 0 and 4),
 price_rub integer not null default 500 check (price_rub=500),
 phase text not null default 'waiting' check (phase in ('draft','waiting','paid','ready','cancelled')),
 receipt_hash text unique check (receipt_hash is null or receipt_hash ~ '^[0-9a-f]{64}$'),
 created_at timestamptz not null default now(), unique(id,book)
);
alter table public.ost_orders enable row level security;
revoke all on public.ost_orders from public,anon,authenticated;
grant select,insert(id,book,phase,receipt_hash),update(phase) on public.ost_orders to anon;
create policy order_read on public.ost_orders for select to anon
using ((select ost_private.is_owner()) or receipt_hash=(select ost_private.fingerprint('x-book-receipt')));
create policy order_new on public.ost_orders for insert to anon
with check (((select ost_private.is_owner()) and phase='draft' and receipt_hash is null)
 or (phase='waiting' and (select length(nullif(current_setting('request.headers',true),'')::jsonb ->> 'x-book-receipt'))=64
 and receipt_hash=(select ost_private.fingerprint('x-book-receipt'))));
create policy owner_sets_phase on public.ost_orders for update to anon
using ((select ost_private.is_owner())) with check ((select ost_private.is_owner()));
create index ost_order_time on public.ost_orders(created_at desc);

create table public.ost_jobs (
 order_id uuid not null,
 book smallint not null,
 page smallint not null check (page>=0 and page<=case book when 3 then 28 when 4 then 9 else 8 end and not(book=3 and page=27)),
 attempt uuid not null unique,
 provider_id text check(provider_id ~ '^[A-Za-z0-9_-]{3,160}$'),
 state text not null default 'reserved' check(state in ('reserved','accepted','unknown','rejected','failed','complete')),
 issued boolean not null default false check(not issued or (state='complete' and provider_id is not null)),
 created_at timestamptz not null default now(),
 primary key(order_id,page),
 foreign key(order_id,book) references public.ost_orders(id,book)
);
create index ost_jobs_order_book on public.ost_jobs(order_id,book);
alter table public.ost_jobs enable row level security;
revoke all on public.ost_jobs from public,anon,authenticated;
grant select,insert(order_id,book,page,attempt,provider_id,state),update(provider_id,state,issued) on public.ost_jobs to anon;
create policy jobs_read on public.ost_jobs for select to anon
using ((select ost_private.is_owner()) or (issued and exists (select 1 from public.ost_orders o where o.id=order_id and o.phase='ready')));
create policy owner_starts on public.ost_jobs for insert to anon
with check ((select ost_private.is_owner()) and exists(select 1 from public.ost_orders o where o.id=order_id and o.phase in ('draft','paid')));
create policy owner_updates on public.ost_jobs for update to anon
using ((select ost_private.is_owner()) and not issued) with check ((select ost_private.is_owner()));

-- Publish only the pages explicitly approved by the owner; commit the order and list together.
create function public.ost_issue(p_order uuid,p_pages smallint[]) returns boolean language plpgsql
security invoker set search_path='' as $$
begin
 if not ost_private.is_owner() then raise exception 'Forbidden'; end if;
 perform 1 from public.ost_orders where id=p_order and phase='paid' for update;
 if not found then raise exception 'Order not paid'; end if;
 if cardinality(p_pages) is null or cardinality(p_pages)>29 then raise exception 'Bad list'; end if;
 if (select count(*) from public.ost_jobs where order_id=p_order and page=any(p_pages) and state='complete' and provider_id is not null)<>cardinality(p_pages)
 then raise exception 'Missing result'; end if;
 update public.ost_jobs set issued=true where order_id=p_order and page=any(p_pages);
 update public.ost_orders set phase='ready' where id=p_order;
 return true;
end $$;
revoke all on function public.ost_issue(uuid,smallint[]) from public,authenticated;
grant execute on function public.ost_issue(uuid,smallint[]) to anon;
notify pgrst,'reload schema';
commit;
