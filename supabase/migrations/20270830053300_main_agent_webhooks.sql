-- #5330: the main Agent makes, changes, switches off and on, tests and deletes a webhook for an Administrator, and that
-- Administrator copies its secret once (lib/engine/gtmworks-plugin/webhook_tool.py, webhook_secrets.py). The plugin records each
-- act, and gtmworks writes the Activity log's row from it, with the Administrator as its actor (lib/agent-acts.mjs). The webhook,
-- its secret, tools, filters and Runs are the Engine's; the row holds its name and what kind of act it was.
--
-- This step only adds a function and its grant (ADR 0023): the previous release never calls it and reads the log as it did. No
-- table, column or row of anyone's is dropped.

-- One act, written once however often the plugin's record is read: `act` is the plugin's own id for it. `agent` null is the
-- Company's main Agent. `did` is the kind of act, and `detail` its power, what changed or what a test came to, in the plugin's
-- own words, never a person's.
create function public.record_main_agent_webhook(c uuid, act text, actor uuid, agent uuid, webhook text, did text, detail text,
  acted_at double precision) returns boolean
 language plpgsql security definer set search_path='' as $$
declare held public.hermes_agents;
begin
 if c is null or act is null or act !~ '^[0-9a-f]{32}$' then raise exception 'webhookInvalid' using errcode='22023'; end if;
 if webhook is null or webhook !~ '^[a-z0-9][a-z0-9_-]{0,63}$' then raise exception 'webhookInvalid' using errcode='22023'; end if;
 if did is null or did not in ('made','changed','switched_off','switched_on','tested','deleted','secret_copied')
  or coalesce(detail,'') !~ '^[a-z_]{0,20}(,[a-z_]{1,20}){0,9}$' then raise exception 'webhookInvalid' using errcode='22023'; end if;
 select * into held from public.hermes_agents a
  where a.company_id=c and case when record_main_agent_webhook.agent is null then a.is_default else a.id=record_main_agent_webhook.agent end;
 if not found then raise exception 'webhookAgentUnknown' using errcode='P0002'; end if;
 -- A Conversation's live read and the slow pass can read the same act at once: one decision, one row.
 perform pg_advisory_xact_lock(hashtextextended('main_agent_webhook:'||act,0));
 if exists(select 1 from public.company_log g
   where g.company_id=c and g.source='hermes_agent_audit' and g.details ? 'act' and g.details->>'act'=act) then return false; end if;
 if not public.was_company_owner_at(c,actor,acted_at) then raise exception 'webhookNotAllowed' using errcode='42501'; end if;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
  values(c,actor,public.log_actor_kind(c,actor),(select name from public.people where id=actor),
   'agent',held.id,'agent_webhook_'||did,
   jsonb_strip_nulls(jsonb_build_object('agent_name',held.name,'webhook',case when public.secret_like(webhook) then null else webhook end,
    'withheld',case when public.secret_like(webhook) then true end,'detail',nullif(detail,''),'act',act)),
   'hermes_agent_audit',nextval('public.agent_log_ids'),now());
 return true;
end $$;
revoke all on function public.record_main_agent_webhook(uuid,text,uuid,uuid,text,text,text,double precision) from public, anon, authenticated;
grant execute on function public.record_main_agent_webhook(uuid,text,uuid,uuid,text,text,text,double precision) to service_role;
