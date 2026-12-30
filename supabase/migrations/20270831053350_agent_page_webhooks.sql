-- #5335: a webhook an Administrator adds, switches or deletes on an Agent's page (app/api/agent-webhooks/route.ts) is a row of the
-- Activity log, as the same act done in a chat is (#5330, record_main_agent_webhook). A webhook is a public address that starts
-- an Agent's work. The webhook and its secret are the Engine's; the row holds its name and which act it was.
--
-- This step only adds a function and its grant (ADR 0023): the previous release never calls it and reads the log as it did. No
-- table, column or row of anyone's is dropped.

-- One act the Engine already carried out, by the signed-in Administrator. `change` is the key the app gave this one act: a write
-- tried again after a lost answer finds the row the first try wrote and writes nothing.
create function public.log_webhook_change(c uuid, agent uuid, did text, webhook text, change uuid) returns void
 language plpgsql security definer set search_path='' as $$
declare named text;
begin
 if not public.is_company_owner(c) then raise exception 'webhookNotAllowed' using errcode='42501'; end if;
 if change is null or did is null or did not in ('made','switched_off','switched_on','deleted')
  or webhook is null or webhook !~ '^[a-z0-9][a-z0-9_-]{0,63}$' then raise exception 'webhookInvalid' using errcode='22023'; end if;
 select a.name into named from public.hermes_agents a where a.id=log_webhook_change.agent and a.company_id=c;
 if not found then raise exception 'webhookAgentUnknown' using errcode='P0002'; end if;
 perform pg_advisory_xact_lock(hashtextextended('webhook_change:'||change::text,0));
 if exists(select 1 from public.company_log g where g.company_id=c and g.agent_id=log_webhook_change.agent and g.details->>'change'=change::text) then return; end if;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
  values(c,auth.uid(),public.log_actor_kind(c,auth.uid()),(select p.name from public.people p where p.id=auth.uid()),
   'agent',log_webhook_change.agent,'agent_webhook_'||did,
   jsonb_strip_nulls(jsonb_build_object('agent_name',named,'webhook',case when public.secret_like(webhook) then null else webhook end,
    'withheld',case when public.secret_like(webhook) then true end,'change',change)),
   'hermes_agent_audit',nextval('public.agent_log_ids'),now());
end $$;
revoke all on function public.log_webhook_change(uuid,uuid,text,text,uuid) from public, anon, service_role;
grant execute on function public.log_webhook_change(uuid,uuid,text,text,uuid) to authenticated;
