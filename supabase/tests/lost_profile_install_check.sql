begin;
create extension if not exists pgtap with schema extensions;
select plan(3);
set local session_replication_role=replica;
-- The update's own check (#1058) refuses an Agent that has no profile of its own. A current install has one Agent on its
-- Company's profile, the keeper, even after an Owner makes another Agent main; a second one there, or one on the old
-- shared `default` profile, is an install this release cannot move.
insert into public.company_engines(id,address,key_encrypted) values ('e1058000-0000-4000-8000-000000000001','http://engine:8642','cipher');
insert into public.companies(id,slug,name,engine_id) values ('10000000-0000-4000-8000-000000000058','lost-profile','Lost profile','e1058000-0000-4000-8000-000000000001');
insert into public.hermes_agents(id,company_id,profile,name,speciality,is_default) values
 ('a1058000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000058','co-'||replace('10000000-0000-4000-8000-000000000058','-',''),'Old main','General',false),
 ('a1058000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000058','ag-a1058000000040008000000000000002','New main','General',true),
 ('a1058000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000058','ag-a1058000000040008000000000000003','Other','General',false);
select is((/* old profile agents */ select case when to_regclass('public.hermes_agents') is null then 0 else
  (select count(*) from (select company_id from public.hermes_agents a
    where to_jsonb(a)->>'profile'='co-'||replace(a.company_id::text,'-','') group by company_id having count(*)>1) x)
  + (select count(*) from public.hermes_agents a
     where coalesce(to_jsonb(a)->>'profile','')<>'' and to_jsonb(a)->>'profile'<>'co-'||replace(a.company_id::text,'-','')
      and to_jsonb(a)->>'profile' !~ '^ag-[0-9a-f]{32}$')
  + (select count(*) from (select company_id from public.hermes_agents a
     where to_jsonb(a)->>'profile' is null group by company_id having count(*)>1) x) end)::int,0,
 'a changed main Agent leaves only the keeper on the Company profile');
insert into public.hermes_agents(id,company_id,profile,name,speciality,is_default) values
 ('a1058000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000058','co-'||replace('10000000-0000-4000-8000-000000000058','-',''),'Second on the Company profile','General',false);
select is((select count(*) from (select company_id from public.hermes_agents a
 where to_jsonb(a)->>'profile'='co-'||replace(a.company_id::text,'-','') group by company_id having count(*)>1) x)::int,1,
 'a second Agent on the Company profile is refused');
delete from public.hermes_agents where id='a1058000-0000-4000-8000-000000000004';
update public.hermes_agents set profile='default' where id='a1058000-0000-4000-8000-000000000001';
select is((select count(*) from public.hermes_agents a
 where coalesce(to_jsonb(a)->>'profile','')<>'' and to_jsonb(a)->>'profile'<>'co-'||replace(a.company_id::text,'-','')
  and to_jsonb(a)->>'profile' !~ '^ag-[0-9a-f]{32}$')::int,1,
 'an Agent on the old shared profile is refused');
select * from finish();
rollback;
