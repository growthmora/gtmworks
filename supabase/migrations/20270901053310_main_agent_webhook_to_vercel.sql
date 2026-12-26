-- #5331: the main Agent puts a webhook's secret, and its address, into a Vercel project for an Administrator
-- (lib/engine/gtmworks-plugin/vercel_env.py). The plugin records an act for each variable written, or that may be, and gtmworks writes the Activity
-- log's row from it, with the Administrator as its actor (lib/agent-acts.mjs). The row names the webhook, the project, the variable
-- and its environments, and never holds a value: the secret is the Engine's, and Vercel's once sent.
--
-- This step only adds a function and its grant (ADR 0023): the previous release never calls it and reads the log as it did. No
-- table, column or row of anyone's is dropped.

-- One variable written, once however often the plugin's record is read: `act` is the plugin's own id for it. `agent` null is the
-- Company's main Agent. `project` has its team before it, `team/project`, when one was
-- named. `did` says which of the two went there, and whether Vercel took it
-- or gave no answer after it was sent (unsure).
create function public.record_main_agent_webhook_sent(c uuid, act text, actor uuid, agent uuid, webhook text, did text, project text,
  variable text, environments text[], acted_at double precision) returns boolean
 language plpgsql security definer set search_path='' as $$
declare held public.hermes_agents; hidden boolean;
begin
 if c is null or act is null or act !~ '^[0-9a-f]{32}$' or webhook is null or webhook !~ '^[a-z0-9][a-z0-9_-]{0,63}$'
  or did is null or did not in ('secret_sent','address_sent','secret_unsure','address_unsure')
  or project is null or project !~ '^([A-Za-z0-9][A-Za-z0-9._-]{0,99}/)?[A-Za-z0-9][A-Za-z0-9._-]{0,99}$' or variable is null or variable !~ '^[A-Za-z][A-Za-z0-9_]{0,99}$'
  or coalesce(cardinality(environments),0)=0 or not environments <@ array['production','preview','development']
  then raise exception 'webhookInvalid' using errcode='22023'; end if;
 select * into held from public.hermes_agents a where a.company_id=c
  and case when record_main_agent_webhook_sent.agent is null then a.is_default else a.id=record_main_agent_webhook_sent.agent end;
 if not found then raise exception 'webhookAgentUnknown' using errcode='P0002'; end if;
 -- A Conversation's live read and the slow pass can read the same act at once: one decision, one row.
 perform pg_advisory_xact_lock(hashtextextended('main_agent_webhook:'||act,0));
 if exists(select 1 from public.company_log g
   where g.company_id=c and g.source='hermes_agent_audit' and g.details ? 'act' and g.details->>'act'=act) then return false; end if;
 if not public.was_company_owner_at(c,actor,acted_at) then raise exception 'webhookNotAllowed' using errcode='42501'; end if;
 -- It already happened, so a name that looks like a credential is left out of the row and the act is not.
 hidden=public.secret_like(webhook) or public.secret_like(project) or public.secret_like(variable);
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
  values(c,actor,public.log_actor_kind(c,actor),(select name from public.people where id=actor),
   'agent',held.id,'agent_webhook_'||did,
   jsonb_strip_nulls(jsonb_build_object('agent_name',held.name,'webhook',case when public.secret_like(webhook) then null else webhook end,
    'project',case when public.secret_like(project) then null else project end,
    'variable',case when public.secret_like(variable) then null else variable end,
    'environments',to_jsonb(environments),'withheld',case when hidden then true end,'act',act)),
   'hermes_agent_audit',nextval('public.agent_log_ids'),now());
 return true;
end $$;
revoke all on function public.record_main_agent_webhook_sent(uuid,text,uuid,uuid,text,text,text,text,text[],double precision) from public, anon, authenticated;
grant execute on function public.record_main_agent_webhook_sent(uuid,text,uuid,uuid,text,text,text,text,text[],double precision) to service_role;
