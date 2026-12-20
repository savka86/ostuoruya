-- Separate ledger. No photo, customer name, checkout URL, or credentials.
begin;
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
create table public.ost_engine (
 singleton boolean primary key default true check(singleton),
 digest text not null check (digest ~ '^[0-9a-f]{64}$')
);
insert into public.ost_engine (digest) values ('__SERVER_DIGEST__');
revoke all on public.ost_engine from public,anon,authenticated;
grant select on public.ost_engine to anon;
alter table public.ost_engine enable row level security;
create policy bound_backend on public.ost_engine for select to anon
using (digest=(select ost_private.fingerprint('x-book-engine')));
create function ost_private.is_engine() returns boolean language sql stable security invoker
set search_path='' as $$select exists(select 1 from public.ost_engine where singleton)$$;
revoke all on function ost_private.is_engine() from public,authenticated;
grant execute on function ost_private.is_engine() to anon;

create table public.ost_sales (
 id uuid primary key,
 book smallint not null check(book between 0 and 4),
 receipt_hash text not null unique check(receipt_hash ~ '^[0-9a-f]{64}$'),
 input_hash text not null check(input_hash ~ '^[0-9a-f]{64}$'),
 bucket text not null,
 amount integer not null default 50000 check(amount=50000),
 total smallint generated always as (case book when 3 then 28 when 4 then 10 else 9 end) stored,
 phase text not null default 'opening' check(phase in ('opening','waiting','running','ready','void','review','refunded')),
 file_id text, payment_id text unique, paid_at timestamptz, ready_at timestamptz,
 created_at timestamptz not null default now(), due_at timestamptz not null default now(),
 lease_until timestamptz not null default now(), lease uuid, ticket uuid not null default gen_random_uuid(),
 problem text,
 check(phase not in ('running','ready') or (payment_id is not null and paid_at is not null)),
 check(phase <> 'running' or file_id is not null),
 check(phase <> 'ready' or ready_at is not null)
);
create index ost_due on public.ost_sales(due_at) where phase in ('running','waiting');
create index ost_bucket on public.ost_sales(bucket,created_at);
create table public.ost_pages (
 sale uuid not null references public.ost_sales(id),
 page smallint not null check(page between 0 and 28),
 state text not null default 'reserved' check(state in ('reserved','pending','done','review')),
 request_id text unique check(request_id ~ '^[a-zA-Z0-9_-]{3,160}$'),
 created_at timestamptz not null default now(),
 primary key(sale,page),
 check(state not in ('pending','done') or request_id is not null)
);
revoke all on public.ost_sales,public.ost_pages from public,anon,authenticated;
grant select,insert,update on public.ost_sales,public.ost_pages to anon;
alter table public.ost_sales enable row level security;
alter table public.ost_pages enable row level security;
create policy only_engine on public.ost_sales for all to anon
using ((select ost_private.is_engine())) with check ((select ost_private.is_engine()));
create policy only_engine on public.ost_pages for all to anon
using ((select ost_private.is_engine())) with check ((select ost_private.is_engine())
 and exists(select from public.ost_sales s where s.id=sale and s.phase='running' and s.paid_at is not null
 and page<=case s.book when 3 then 28 when 4 then 9 else 8 end and not(s.book=3 and page=27)));

-- Serialize simultaneous checkouts. Reserve a minimum budget on the existing Polza balance,
-- including the other checkouts that have not yet settled. Amounts in kopecks.
create function public.ost_checkout(p_id uuid,p_book integer,p_receipt text,p_input text,p_bucket text,
 p_funds bigint,p_unit integer) returns text language plpgsql security invoker set search_path='' as $$
declare needed int; held bigint;
begin
 if not ost_private.is_engine() then raise exception 'Forbidden';end if;
 perform pg_advisory_xact_lock(1094814);
 if exists(select from public.ost_sales where id=p_id) then return 'existing';end if;
 if (select count(*) from public.ost_sales where bucket=p_bucket and created_at>now()-interval '10 minutes')>=5 then return 'slow';end if;
 needed:=case p_book when 3 then 28 when 4 then 10 else 9 end;
 select coalesce(sum(total),0) into held from public.ost_sales
 where (phase in ('opening','waiting') and created_at>now()-interval '25 minutes') or phase='running';
 if p_unit<1 or p_funds < (held+needed)*p_unit then return 'funds';end if;
 insert into public.ost_sales(id,book,receipt_hash,input_hash,bucket) values(p_id,p_book,p_receipt,p_input,p_bucket);
 return 'created';
end$$;
revoke all on function public.ost_checkout(uuid,integer,text,text,text,bigint,integer) from public,authenticated;
grant execute on function public.ost_checkout(uuid,integer,text,text,text,bigint,integer) to anon;

-- Only the database can schedule this internal call. Each per-order ticket is private.
create function ost_private.dispatch_books() returns integer language plpgsql security invoker set search_path='' as $$
declare r record; dispatched integer:=0;
begin
 update public.ost_sales set phase='void',file_id=null where phase='opening' and created_at<now()-interval '23 hours';
 update public.ost_sales set file_id=null where file_id is not null and created_at<now()-interval '24 hours' and phase not in ('running');
 for r in select id,ticket from public.ost_sales
 where phase in ('running','waiting') and due_at<=now() and lease_until<=now()
 order by due_at limit 20 for update skip locked
 loop
  perform net.http_post(url:='https://ostuoruya.vercel.app/api/worker',
    headers:='{"Content-Type":"application/json"}'::jsonb,
    body:=jsonb_build_object('id',r.id,'ticket',r.ticket), timeout_milliseconds:=56000);
  dispatched:=dispatched+1;
 end loop;
 return dispatched;
end$$;
revoke all on function ost_private.dispatch_books() from public,anon,authenticated;
select cron.schedule('ostuoruya-automatic-books','* * * * *','select ost_private.dispatch_books()');
create or replace function ost_private.start_book() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform net.http_post(url:='https://ostuoruya.vercel.app/api/worker',
  headers:='{"Content-Type":"application/json"}'::jsonb,
  body:=jsonb_build_object('id',new.id,'ticket',new.ticket),timeout_milliseconds:=56000);
 return new;
exception when others then
 -- A temporary networking fault must not discard a confirmed payment. Cron will pick it up.
 return new;
end$$;
revoke all on function ost_private.start_book() from public,anon,authenticated;
create trigger ost_sale_paid after update of phase on public.ost_sales for each row
when (old.phase='waiting' and new.phase='running' and new.paid_at is not null)
execute function ost_private.start_book();
alter table public.ost_sales alter column lease_until set default '-infinity';
alter table public.ost_sales alter column due_at set default '-infinity';

notify pgrst,'reload schema';
commit;
