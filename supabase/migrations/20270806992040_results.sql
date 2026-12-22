-- #99204 (lab): what the marketing brought in, kept by day and channel, so Numbers has figures before any app is connected:
-- a person pastes a sheet or types a day, and an Agent that can read an ads account keeps them each morning. One row is one
-- channel's day; a figure nobody gave stays null and is never read as zero. Every keep remembers what it replaced, so any
-- one of them can be taken back.
create table public.results (
 company_id uuid not null references public.companies(id) on delete cascade,
 day date not null, channel text not null check (channel=btrim(channel) and char_length(channel) between 1 and 60),
 spend numeric(14,2) check (spend>=0), leads integer check (leads>=0), sales integer check (sales>=0), revenue numeric(14,2) check (revenue>=0),
 reach bigint check (reach>=0), clicks bigint check (clicks>=0),
 keep_id uuid not null, primary key (company_id,day,channel));
create table public.result_keeps (
 id uuid primary key, company_id uuid not null references public.companies(id) on delete cascade,
 person_id uuid references public.people(id) on delete set null, agent_id uuid references public.hermes_agents(id) on delete set null,
 source text not null check (source in ('pasted','typed','agent')), rows integer not null, first_day date not null, last_day date not null,
 before jsonb not null, undone_at timestamptz, created_at timestamptz not null default now());
create index result_keeps_company on public.result_keeps(company_id,created_at desc);
create table public.result_goals (
 company_id uuid primary key references public.companies(id) on delete cascade,
 goals jsonb not null default '{}'::jsonb, currency text not null default '' check (currency ~ '^([A-Z]{3})?$'), updated_at timestamptz not null default now());
comment on table public.results is 'What the marketing brought in: one row a channel a day.';
comment on table public.result_keeps is 'Each time figures were kept, by whom, and what they replaced, so it can be undone.';
comment on table public.result_goals is 'A Company''s goals for a month and the currency its figures are in.';
alter table public.results enable row level security; alter table public.result_keeps enable row level security; alter table public.result_goals enable row level security;
revoke all on public.results, public.result_keeps, public.result_goals from public, anon, authenticated;

create or replace function public.results_json(c uuid, since date) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object(
  'rows',coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('day',r.day,'channel',r.channel,'spend',r.spend,'leads',r.leads,'sales',r.sales,'revenue',r.revenue,'reach',r.reach,'clicks',r.clicks)) order by r.day,r.channel)
   from public.results r where r.company_id=c and r.day>=coalesce(since,current_date-200)),'[]'::jsonb),
  'goals',coalesce((select g.goals from public.result_goals g where g.company_id=c),'{}'::jsonb),
  'currency',coalesce((select g.currency from public.result_goals g where g.company_id=c),''),
  'keeps',coalesce((select jsonb_agg(jsonb_build_object('id',k.id,'person',k.person_id,'agent',k.agent_id,'source',k.source,'rows',k.rows,'first',k.first_day,'last',k.last_day,'at',k.created_at,'undone',k.undone_at is not null) order by k.created_at desc)
   from (select * from public.result_keeps x where x.company_id=c order by x.created_at desc limit 12) k),'[]'::jsonb));
$$;

-- Figures kept: each row replaces only the figures it gives. The same keep sent twice is kept once.
create or replace function public.results_put(c uuid, person uuid, agent uuid, source text, keep uuid, new_rows jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare replaced jsonb; bad boolean; first_one date; last_one date; many integer;
begin
 if keep is null or new_rows is null or jsonb_typeof(new_rows)<>'array' or jsonb_array_length(new_rows) not between 1 and 5000 then raise exception 'resultsInvalid' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended('results:'||c::text,0));
 if exists(select 1 from public.result_keeps k where k.id=keep) then return; end if;
 create temporary table if not exists new_results (day date, channel text, spend numeric, leads integer, sales integer, revenue numeric, reach bigint, clicks bigint) on commit drop;
 truncate pg_temp.new_results;
 begin
  insert into pg_temp.new_results select r.day,btrim(r.channel),r.spend,r.leads,r.sales,r.revenue,r.reach,r.clicks
   from jsonb_to_recordset(new_rows) as r(day date,channel text,spend numeric,leads integer,sales integer,revenue numeric,reach bigint,clicks bigint);
 exception when data_exception then raise exception 'resultsInvalid' using errcode='22023'; end;
 select bool_or(n.day is null or n.channel is null or n.day>current_date+1 or n.day<current_date-1500 or coalesce(n.spend,n.leads,n.sales,n.revenue,n.reach,n.clicks) is null),min(n.day),max(n.day),count(*)
  into bad,first_one,last_one,many from pg_temp.new_results n;
 if bad or many<>(select count(*) from (select distinct n.day,n.channel from pg_temp.new_results n) d) then raise exception 'resultsInvalid' using errcode='22023'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('day',n.day,'channel',n.channel,'was',case when r.day is null then null else to_jsonb(r)-'company_id' end)),'[]'::jsonb) into replaced
  from pg_temp.new_results n left join public.results r on r.company_id=c and r.day=n.day and r.channel=n.channel;
 insert into public.result_keeps(id,company_id,person_id,agent_id,source,rows,first_day,last_day,before) values (keep,c,person,agent,source,many,first_one,last_one,replaced);
 insert into public.results as r(company_id,day,channel,spend,leads,sales,revenue,reach,clicks,keep_id)
  select c,n.day,n.channel,n.spend,n.leads,n.sales,n.revenue,n.reach,n.clicks,keep from pg_temp.new_results n
  on conflict (company_id,day,channel) do update set spend=coalesce(excluded.spend,r.spend),leads=coalesce(excluded.leads,r.leads),sales=coalesce(excluded.sales,r.sales),
   revenue=coalesce(excluded.revenue,r.revenue),reach=coalesce(excluded.reach,r.reach),clicks=coalesce(excluded.clicks,r.clicks),keep_id=excluded.keep_id;
exception when check_violation or numeric_value_out_of_range then raise exception 'resultsInvalid' using errcode='22023';
end $$;

create or replace function public.results_read(c uuid, since date) returns jsonb
language sql stable security definer set search_path='' as $$
 select case when auth.uid() is null or not public.is_member(c) then null else public.results_json(c,since) end;
$$;
create or replace function public.results_save(c uuid, source text, keep uuid, new_rows jsonb, new_currency text) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.conversation_can_write(c) then raise exception 'resultsNotAllowed' using errcode='42501'; end if;
 if source is null or source not in ('pasted','typed') or coalesce(new_currency,'') !~ '^([A-Z]{3})?$' then raise exception 'resultsInvalid' using errcode='22023'; end if;
 perform public.results_put(c,auth.uid(),null,source,keep,new_rows);
 if coalesce(new_currency,'')<>'' then
  insert into public.result_goals(company_id,currency) values (c,new_currency) on conflict (company_id) do update set currency=excluded.currency,updated_at=now(); end if;
 return public.results_json(c,null);
end $$;

-- The newest keep taken back, then the one before it: every row it changed returns to what it was.
create or replace function public.results_undo(c uuid, keep uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare held public.result_keeps;
begin
 if auth.uid() is null or not public.conversation_can_write(c) then raise exception 'resultsNotAllowed' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended('results:'||c::text,0));
 select * into held from public.result_keeps k where k.id=keep and k.company_id=c and k.undone_at is null for update;
 if held.id is null or exists(select 1 from public.result_keeps k where k.company_id=c and k.undone_at is null and k.created_at>held.created_at) then raise exception 'resultsGone' using errcode='22023'; end if;
 delete from public.results r using jsonb_array_elements(held.before) b
  where r.company_id=c and r.keep_id=keep and r.day=(b->>'day')::date and r.channel=b->>'channel' and jsonb_typeof(b->'was')='null';
 update public.results r set spend=w.spend,leads=w.leads,sales=w.sales,revenue=w.revenue,reach=w.reach,clicks=w.clicks,keep_id=w.keep_id
  from jsonb_array_elements(held.before) b, jsonb_populate_record(null::public.results,nullif(b->'was','null'::jsonb)) w
  where r.company_id=c and r.keep_id=keep and r.day=(b->>'day')::date and r.channel=b->>'channel' and jsonb_typeof(b->'was')='object';
 update public.result_keeps set undone_at=now(),before='[]'::jsonb where id=keep;
 return public.results_json(c,null);
end $$;

create or replace function public.result_goals_save(c uuid, new_goals jsonb, new_currency text) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.can_manage_company(c) then raise exception 'resultsNotAllowed' using errcode='42501'; end if;
 if new_goals is null or jsonb_typeof(new_goals)<>'object' or coalesce(new_currency,'') !~ '^([A-Z]{3})?$' or exists(select 1 from jsonb_each(new_goals) e
  where e.key not in ('spend','leads','sales','revenue') or jsonb_typeof(e.value)<>'number' or (e.value#>>'{}')::numeric not between 0 and 1000000000) then raise exception 'resultsInvalid' using errcode='22023'; end if;
 insert into public.result_goals(company_id,goals,currency) values (c,new_goals,coalesce(new_currency,''))
  on conflict (company_id) do update set goals=excluded.goals,currency=excluded.currency,updated_at=now();
 return public.results_json(c,null);
end $$;

create or replace function public.agent_results_read(c uuid, since date) returns jsonb
language sql stable security definer set search_path='' as $$ select public.results_json(c,since); $$;
create or replace function public.agent_results_save(c uuid, agent uuid, keep uuid, new_rows jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.hermes_agents a where a.id=agent and a.company_id=c) then raise exception 'resultsNotAllowed' using errcode='42501'; end if;
 perform public.results_put(c,null,agent,'agent',keep,new_rows);
 return jsonb_build_object('kept',jsonb_array_length(new_rows));
end $$;

revoke all on function public.results_json(uuid,date), public.results_put(uuid,uuid,uuid,text,uuid,jsonb), public.results_read(uuid,date), public.results_save(uuid,text,uuid,jsonb,text),
 public.results_undo(uuid,uuid), public.result_goals_save(uuid,jsonb,text), public.agent_results_read(uuid,date), public.agent_results_save(uuid,uuid,uuid,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.results_read(uuid,date), public.results_save(uuid,text,uuid,jsonb,text), public.results_undo(uuid,uuid), public.result_goals_save(uuid,jsonb,text) to authenticated;
grant execute on function public.agent_results_read(uuid,date), public.agent_results_save(uuid,uuid,uuid,jsonb) to service_role;
