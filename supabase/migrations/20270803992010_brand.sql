-- #99201: the Brand of a Company, kept as versions (lab/opus-5-6-20x, an experiment with no ticket; 99201 stands in for
-- one). One JSON kit: voice, words, rules, palette, pillars, offerings, key dates and rhythm (lib/studio/brand.mjs cleans
-- it on every way in). Every save is a new row, so an old voice is never lost and can be put back. It is the Company's own
-- marketing record, which the Engine keeps no place for; the Agents read it as the shared Skill gtmworks writes from it.

create table public.brand_versions (
    company_id uuid not null references public.companies(id) on delete cascade,
    version integer not null,
    kit jsonb not null,
    person_id uuid references public.people(id) on delete set null,
    created_at timestamptz not null default now(),
    primary key (company_id, version),
    constraint brand_versions_version_check check (version > 0),
    constraint brand_versions_kit_check check (jsonb_typeof(kit) = 'object' and octet_length(kit::text) <= 120000)
);
comment on table public.brand_versions is 'Each saved version of a Company''s Brand kit (lab): voice, words, rules, palette, pillars, offerings, key dates and rhythm, with who saved it. The newest is the one in force.';
alter table public.brand_versions enable row level security;
revoke all on table public.brand_versions from public, anon, authenticated, service_role;

-- The Brand in force: {version, kit, by, at}; version 0 and a null kit before the first save; null for no Member.
create or replace function public.brand_read(c uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select case when auth.uid() is null or not public.is_member(c) then null else coalesce(
  (select jsonb_build_object('version',b.version,'kit',b.kit,'by',p.name,'at',b.created_at)
   from public.brand_versions b left join public.people p on p.id=b.person_id
   where b.company_id=c order by b.version desc limit 1),
  jsonb_build_object('version',0,'kit',null,'by',null,'at',null)) end;
$$;

-- The versions kept, newest first, each with its kit, so one can be read beside today's and put back.
create or replace function public.brand_history(c uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select case when auth.uid() is null or not public.is_member(c) then null else coalesce(
  (select jsonb_agg(jsonb_build_object('version',v.version,'kit',v.kit,'by',v.name,'at',v.created_at) order by v.version desc)
   from (select b.version,b.kit,b.created_at,p.name from public.brand_versions b left join public.people p on p.id=b.person_id
         where b.company_id=c order by b.version desc limit 30) v), '[]'::jsonb) end;
$$;

-- A new version, by an Administrator or a Manager, over the version they read; one saved meanwhile refuses it.
create or replace function public.brand_save(c uuid, new_kit jsonb, expected integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare held integer;
begin
 if auth.uid() is null or not public.can_manage_company(c) then raise exception 'brandNotAllowed' using errcode='42501'; end if;
 if new_kit is null or jsonb_typeof(new_kit)<>'object' then raise exception 'brandInvalid' using errcode='22023'; end if;
 perform 1 from public.companies where id=c for update;
 select coalesce(max(version),0) into held from public.brand_versions where company_id=c;
 if expected is distinct from held then raise exception 'brandChanged' using errcode='40001'; end if;
 insert into public.brand_versions(company_id,version,kit,person_id) values (c,held+1,new_kit,auth.uid());
 return public.brand_read(c);
end $$;

-- The kit in force for the server's own work: an Agent's tools and an outside assistant's.
create or replace function public.brand_of(c uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select b.kit from public.brand_versions b where b.company_id=c order by b.version desc limit 1;
$$;

revoke all on function public.brand_read(uuid), public.brand_history(uuid), public.brand_save(uuid,jsonb,integer), public.brand_of(uuid) from public, anon, authenticated, service_role;
grant execute on function public.brand_read(uuid), public.brand_history(uuid), public.brand_save(uuid,jsonb,integer) to authenticated;
grant execute on function public.brand_of(uuid) to service_role;
