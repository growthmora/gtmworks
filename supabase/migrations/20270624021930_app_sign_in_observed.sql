-- #2193: a Turn's read of an App sign-in keeps this Turn's only while the open sign-in it observed is still the open
-- one. The observation and the replace are one step here, under the same transaction lock the Apps screen's own start
-- takes, so a sign-in started in between is never replaced by an older answer, and a refusal opens no row. The
-- 4-argument start keeps its behaviour and its callers: a sign-in a person starts by hand still replaces their earlier
-- open one. Nothing existing is rewritten; the previous app version runs unchanged.
create function public.start_app_sign_in(c uuid, app_key text, flow text, agent uuid, observed_flow text, observed_at timestamptz) returns boolean
language plpgsql security definer set search_path='' as $$
declare current public.company_app_sign_ins;
begin
 if not public.is_company_owner(c) then raise exception 'appsNotAllowed' using errcode='42501'; end if;
 if coalesce(app_key,'') !~ '^[a-z][a-z0-9_-]{0,63}$' or coalesce(flow,'') !~ '^[A-Za-z0-9_-]{8,128}$' then raise exception 'appsInvalid' using errcode='22023'; end if;
 if not exists(select 1 from public.company_app_agents(c) x where x.agent=start_app_sign_in.agent and x.own) then raise exception 'appsAgentNotOwn' using errcode='42501'; end if;
 -- One start of this person's sign-ins for this App at a time, so the row the read observed is still the open one when
 -- it is replaced; the 4- and 3-argument starts below take the same lock.
 perform pg_advisory_xact_lock(hashtextextended('app_sign_in:'||auth.uid()::text||':'||app_key,0));
 -- The newest open row the read could see: the table's read policy shows only a Company's Owners, as the person's own
 -- session does. A row in a Company they no longer own is replaced as the old start replaced it, never a reason to refuse.
 select s.* into current from public.company_app_sign_ins s
  where s.started_by=auth.uid() and s.app=app_key and s.finished_at is null and public.is_company_owner(s.company_id)
  order by s.started_at desc, s.id desc limit 1 for update;
 -- Another sign-in started after the read: it is the newest one, and this answer never replaces it. None open (the
 -- observed one finished meanwhile): this Turn's is kept, as the old start kept it.
 if current.id is not null and (current.flow_id is distinct from observed_flow or current.started_at is distinct from observed_at) then return false; end if;
 delete from public.company_app_sign_ins s where s.started_by=auth.uid() and s.app=app_key and s.finished_at is null;
 insert into public.company_app_sign_ins(company_id,app,flow_id,started_by,agent_id) values (c,app_key,flow,auth.uid(),start_app_sign_in.agent);
 return true;
end $$;
revoke all on function public.start_app_sign_in(uuid,text,text,uuid,text,timestamptz) from public,anon,service_role;
grant execute on function public.start_app_sign_in(uuid,text,text,uuid,text,timestamptz) to authenticated;

-- The Apps screen's own start: a sign-in a person starts by hand still replaces their earlier open one. It takes the
-- same lock so a Turn's observed replace never meets it halfway; its signature and behaviour are otherwise unchanged.
create or replace function public.start_app_sign_in(c uuid, app_key text, flow text, agent uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not public.is_company_owner(c) then raise exception 'appsNotAllowed' using errcode='42501'; end if;
 if coalesce(app_key,'') !~ '^[a-z][a-z0-9_-]{0,63}$' or coalesce(flow,'') !~ '^[A-Za-z0-9_-]{8,128}$' then raise exception 'appsInvalid' using errcode='22023'; end if;
 if not exists(select 1 from public.company_app_agents(c) x where x.agent=start_app_sign_in.agent and x.own) then raise exception 'appsAgentNotOwn' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended('app_sign_in:'||auth.uid()::text||':'||app_key,0));
 delete from public.company_app_sign_ins s where s.started_by=auth.uid() and s.app=app_key and s.finished_at is null;
 insert into public.company_app_sign_ins(company_id,app,flow_id,started_by,agent_id) values (c,app_key,flow,auth.uid(),start_app_sign_in.agent);
end $$;

-- The previous release's own start, kept for a previous app version that still calls it: its three arguments and its
-- replacement behaviour stay; it takes the same lock so it cannot write between a Turn's observed check and its replace
-- either.
create or replace function public.start_app_sign_in(c uuid, app_key text, flow text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not public.is_company_owner(c) then raise exception 'appsNotAllowed' using errcode='42501'; end if;
 if coalesce(app_key,'') !~ '^[a-z][a-z0-9_-]{0,63}$' or coalesce(flow,'') !~ '^[A-Za-z0-9_-]{8,128}$' then raise exception 'appsInvalid' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended('app_sign_in:'||auth.uid()::text||':'||app_key,0));
 delete from public.company_app_sign_ins s where s.started_by=auth.uid() and s.app=app_key and s.finished_at is null;
 insert into public.company_app_sign_ins(company_id,app,flow_id,started_by) values (c,app_key,flow,auth.uid());
end $$;
