-- #1135 (spec #1124): the main Agent gives an App it has to another Agent for an Administrator, and a new Agent starts
-- with the main Agent's Apps; each App given is in the Activity log with that Administrator's name, as if the App had
-- been turned on for that Agent in Settings. The plugin inside the Engine records the act (lib/engine/gtmworks-plugin/
-- acts.py) and gtmworks reads it and asks for the one row here (lib/agent-acts.mjs). The row is the app_connected row the
-- Apps screen writes, with the Administrator as the actor, marked as given and, for an App with a browser sign-in, as
-- waiting for that Agent's own sign-in; the sign-in itself, once finished, is logged by finish_app_sign_in as any other.
--
-- This step only adds: a function and its grant. No table, column or row changes, and the previous release never calls it.

-- One App given, written once however often the plugin's record is read: `act` is the plugin's own id for it. The actor
-- is the Administrator whose marked session asked: with `acted_at`, the role they held then; without it, an active Owner
-- now (as record_main_agent_setting). `waiting` says the App waits for a sign-in. No key's name or value is passed.
create function public.record_main_agent_app(c uuid, act text, actor uuid, agent uuid, app_key text, waiting boolean,
  acted_at double precision default null) returns boolean
 language plpgsql security definer set search_path='' as $$
begin
 if c is null or act is null or act !~ '^[0-9a-f]{32}$' then raise exception 'appsInvalid' using errcode='22023'; end if;
 if coalesce(app_key,'') !~ '^[a-z][a-z0-9_-]{0,63}$' or waiting is null then raise exception 'appsInvalid' using errcode='22023'; end if;
 if not exists(select 1 from public.hermes_agents a where a.id=agent and a.company_id=c)
  then raise exception 'appsAgentUnknown' using errcode='P0002'; end if;
 -- A Conversation's live read and the slow pass can read the same act at once: one decision, one row.
 perform pg_advisory_xact_lock(hashtextextended('main_agent_app:'||act,0));
 if exists(select 1 from public.company_log g
   where g.company_id=c and g.source='hermes_agent_audit' and g.details ? 'act' and g.details->>'act'=act) then return false; end if;
 if actor is null or not exists(select 1 from public.members m where m.company_id=c and m.person_id=actor)
  then raise exception 'appsNotAllowed' using errcode='42501'; end if;
 if acted_at is null then
  if not exists(select 1 from public.members m
    where m.company_id=c and m.person_id=actor and m.role='owner' and m.removed_at is null)
   then raise exception 'appsNotAllowed' using errcode='42501'; end if;
 else
  if coalesce(
    (select coalesce(a.after_data->>'role',a.before_data->>'role') from public.member_audit a
      where a.company_id=c and a.person_id=actor and a.created_at <= to_timestamp(acted_at)
      order by a.created_at desc, a.id desc limit 1),
    (select m.role::text from public.members m where m.company_id=c and m.person_id=actor)
  ) <> 'owner'
   or exists(select 1 from public.members m where m.company_id=c and m.person_id=actor
     and m.removed_at is not null and m.removed_at <= to_timestamp(acted_at))
   then raise exception 'appsNotAllowed' using errcode='42501'; end if;
 end if;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
  values(c,actor,public.log_actor_kind(c,actor),(select name from public.people where id=actor),
   'company',agent,'app_connected',
   jsonb_build_object('app',app_key,'agent_name',(select name from public.hermes_agents where id=agent),'given',true,'act',act)
    ||case when waiting then jsonb_build_object('waiting',true) else '{}'::jsonb end,
   'hermes_agent_audit',nextval('public.agent_log_ids'),now());
 return true;
end $$;
revoke all on function public.record_main_agent_app(uuid,text,uuid,uuid,text,boolean,double precision) from public, anon, authenticated;
grant execute on function public.record_main_agent_app(uuid,text,uuid,uuid,text,boolean,double precision) to service_role;
