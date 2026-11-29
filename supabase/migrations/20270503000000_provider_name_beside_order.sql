-- #940 (spec #935; GLOSSARY: Provider): a Provider's record is one row, its place in the order, its switch and its
-- name. The name moves from provider_names beside the order and the switch (provider_order), with the names an install
-- holds copied once. This release reads and writes names only here, through name_provider; a removed Provider takes its
-- name with its place and its switch (forget_provider_order deletes the row).
--
-- This row and the worker's "Provider accounts" loop are the written exception to ADR 0036 item 3
-- (docs/adr/0036-the-move-onto-hermes-ends-at-a-count.md, Exceptions to item 3): the pinned Engine keeps no "held but not used"
-- state, reorders its pool from its command line only, and takes no name at a sign-in.
--
-- Only adds (ADR 0023): provider_names, its rows and rename_provider stay for the previous release, which reads that
-- table and calls rename_provider. rename_provider now also keeps the name here, so a name given while the previous
-- release still serves reads the same after the update. order_providers and switch_provider keep their arguments and
-- meaning, and now also say the row was ordered; provider_accounts_work answers the same shape from this one row.

-- `ordered`: the Administrator placed or switched this Provider at some time. A row made only to keep a name is not ordered, so a
-- Company whose Administrator only named its Providers keeps the Engine's own order. Every row before this one was ordered.
alter table public.provider_order
 add column name text check (name is null or (name=btrim(name) and char_length(name) between 1 and 60 and name !~ '[[:cntrl:]]')),
 add column named_by uuid references public.people(id) on delete set null,
 add column named_at timestamptz,
 add column ordered boolean not null default true;

insert into public.provider_order(company_id,provider,account,ordered,name,named_by,named_at)
 select n.company_id,n.provider,n.account,false,n.name,n.named_by,n.named_at from public.provider_names n
 on conflict on constraint provider_order_pkey do update set name=excluded.name,named_by=excluded.named_by,named_at=excluded.named_at;

-- The Administrator names a Provider, or gives back its kind's name with an empty one. Checked here for every call: a Manager,
-- any other Member and a person outside the Company change nothing. A row kept only for a name goes with the name.
create function public.name_provider(c uuid, provider text, account text, name text) returns void
language plpgsql security definer set search_path='' as $$
declare given text := btrim(coalesce(name,''));
begin
 if not public.is_company_owner(c) then raise exception 'providerNotAllowed' using errcode='42501'; end if;
 if coalesce(provider,'') !~ '^[a-z0-9][a-z0-9._-]{0,63}$' or coalesce(account,'') !~ '^[A-Za-z0-9_-]{1,64}$'
  or char_length(given)>60 or given ~ '[[:cntrl:]]' then
  raise exception 'providerNameInvalid' using errcode='22023';
 end if;
 if given='' then
  delete from public.provider_order p where p.company_id=c and p.provider=name_provider.provider and p.account=name_provider.account and not p.ordered;
  update public.provider_order p set name=null,named_by=auth.uid(),named_at=now()
   where p.company_id=c and p.provider=name_provider.provider and p.account=name_provider.account;
  return;
 end if;
 insert into public.provider_order(company_id,provider,account,ordered,name,named_by,named_at)
  values (c,name_provider.provider,name_provider.account,false,given,auth.uid(),now())
  on conflict on constraint provider_order_pkey do update set name=excluded.name,named_by=excluded.named_by,named_at=excluded.named_at;
end $$;
revoke all on function public.name_provider(uuid,text,text,text) from public,anon,service_role;
grant execute on function public.name_provider(uuid,text,text,text) to authenticated;

-- The previous release's rename (#618), as it was, and the name kept beside the order too.
create or replace function public.rename_provider(c uuid, provider text, account text, name text) returns void
language plpgsql security definer set search_path='' as $$
declare given text := btrim(coalesce(name,''));
begin
 if not public.is_company_owner(c) then raise exception 'providerNotAllowed' using errcode='42501'; end if;
 perform public.name_provider(c,rename_provider.provider,rename_provider.account,rename_provider.name);
 if given='' then
  delete from public.provider_names p where p.company_id=c and p.provider=rename_provider.provider and p.account=rename_provider.account;
  return;
 end if;
 insert into public.provider_names(company_id,provider,account,name,named_by)
  values (c,rename_provider.provider,rename_provider.account,given,auth.uid())
  on conflict on constraint provider_names_pkey do update set name=excluded.name,named_by=excluded.named_by,named_at=now();
end $$;

-- 20270415999800's, with the row now said to be ordered when a name alone had made it.
create or replace function public.order_providers(c uuid, entries jsonb) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not public.is_company_owner(c) then raise exception 'providerNotAllowed' using errcode='42501'; end if;
 -- One order at a time per Company: a second call waits and applies its whole list to the first one's rows, so two
 -- Providers never end in one place.
 perform pg_advisory_xact_lock(hashtextextended('provider_order:'||c::text,0));
 if jsonb_typeof(entries) is distinct from 'array' or jsonb_array_length(entries) not between 1 and 64
  or exists(select 1 from jsonb_array_elements(entries) e where jsonb_typeof(e) is distinct from 'object'
   or coalesce(e->>'provider','') !~ '^[a-z0-9][a-z0-9._-]{0,63}$' or coalesce(e->>'account','') !~ '^[A-Za-z0-9_-]{1,64}$')
  or (select count(distinct (e->>'provider',e->>'account')) from jsonb_array_elements(entries) e)<>jsonb_array_length(entries) then
  raise exception 'providerOrderInvalid' using errcode='22023';
 end if;
 update public.provider_order p set place=null,changed_by=auth.uid(),changed_at=now()
  where p.company_id=c and p.place is not null
   and not exists(select 1 from jsonb_array_elements(entries) e where e->>'provider'=p.provider and e->>'account'=p.account);
 insert into public.provider_order(company_id,provider,account,place,changed_by)
  select c,e->>'provider',e->>'account',(n-1)::int,auth.uid() from jsonb_array_elements(entries) with ordinality as x(e,n)
  on conflict on constraint provider_order_pkey do update set place=excluded.place,ordered=true,changed_by=excluded.changed_by,changed_at=now()
   where provider_order.place is distinct from excluded.place or not provider_order.ordered;
end $$;

-- 20270415999800's, the same.
create or replace function public.switch_provider(c uuid, provider text, account text, turned_on boolean) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if not public.is_company_owner(c) then raise exception 'providerNotAllowed' using errcode='42501'; end if;
 if turned_on is null or coalesce(provider,'') !~ '^[a-z0-9][a-z0-9._-]{0,63}$' or coalesce(account,'') !~ '^[A-Za-z0-9_-]{1,64}$' then
  raise exception 'providerOrderInvalid' using errcode='22023';
 end if;
 insert into public.provider_order(company_id,provider,account,enabled,changed_by)
  values (c,switch_provider.provider,switch_provider.account,turned_on,auth.uid())
  on conflict on constraint provider_order_pkey do update set enabled=excluded.enabled,ordered=true,changed_by=excluded.changed_by,changed_at=now();
 return turned_on;
end $$;

-- 20270417100002's, read from the one row: every Company that has an Engine, with its Providers' places, switches and
-- names, so the Engine takes its accounts in the Administrator's order and skips one switched off, and a move reads under the
-- names the Administrator gave. No credential is here.
create or replace function public.provider_accounts_work() returns table(company_id uuid, accounts jsonb)
language sql stable security definer set search_path='' as $$
 select c.id,coalesce((select jsonb_agg(jsonb_build_object('provider',o.provider,'account',o.account,'ordered',o.ordered,'place',o.place,'enabled',o.enabled,'name',o.name)
   order by o.provider,o.account)
  from public.provider_order o where o.company_id=c.id),'[]'::jsonb)
 from public.companies c where c.engine_id is not null order by c.id;
$$;
