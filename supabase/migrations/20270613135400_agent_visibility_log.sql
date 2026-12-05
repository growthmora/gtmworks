-- #1354: an Administrator or a Manager showing an Agent to a Member, or hiding it, in Settings › Members (or by opening
-- an Agent a Member asked for) is one line of the Members change log (member_audit) and so one line of the Activity log
-- (company_log, through member_audit_company_log): who changed it, for whom, which Agent and when. It is about people
-- (what a Member may see and who changed it, ADR 0033): Hermes keeps no Members, so the line is gtmworks's own.
--
-- The line names the Agent by its id, and both logs read it only where the Agent is shown to the reader: a Member does
-- not learn the name of an Agent hidden from them from either log (#15). A line with no Agent reads as before.
-- A switch that changes nothing (an Agent already shown, shown again) writes no line.
--
-- Only adds (ADR 0023): a column the previous release never names, and set_agent_visible with its signature and refusals.
alter table public.member_audit add column if not exists agent_id uuid;
comment on column public.member_audit.agent_id is 'The Agent a SHOW_AGENT or HIDE_AGENT line names (#1354), so the line reads only for a Member that Agent is shown to.';
alter policy audit_read on public.member_audit using (public.is_member(company_id) and public.can_see_agent(company_id,agent_id));

create or replace function public.log_member_action(action text) returns text language sql immutable set search_path='' as $$
 select case action when 'INSERT' then 'member_added' when 'UPDATE' then 'member_changed' when 'DELETE' then 'member_removed'
  when 'GRANT_AGENT' then 'agent_granted' when 'REVOKE_AGENT' then 'agent_revoked'
  when 'SHOW_AGENT' then 'agent_shown' when 'HIDE_AGENT' then 'agent_hidden' else lower(action) end;
$$;

create or replace function public.log_member_details(person_name text, before_data jsonb, after_data jsonb) returns jsonb language sql immutable set search_path='' as $$
 select jsonb_strip_nulls(jsonb_build_object(
  'person_name',person_name,
  'old_role',before_data->>'role',
  'new_role',after_data->>'role',
  'agent_name',coalesce(after_data,before_data)->>'agent_name',
  'changed',case when before_data is not null and after_data is not null then
   (select coalesce(jsonb_agg(k order by k),'[]'::jsonb) from jsonb_object_keys(after_data) k where before_data->k is distinct from after_data->k) end));
$$;

create or replace function public.log_member_change() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,person_id,agent_id,action,details,source,source_id,created_at)
  values(new.company_id,new.actor_id,public.log_actor_kind(new.company_id,new.actor_id),coalesce(new.actor_name,(select name from public.people where id=new.actor_id)),
   'member',new.person_id,new.agent_id,public.log_member_action(new.action),public.log_member_details(new.person_name,new.before_data,new.after_data),'member_audit',new.id,new.created_at)
  on conflict (source,source_id) do nothing;
 return null;
end;
$$;
revoke all on function public.log_member_change() from public,anon,authenticated,service_role;

create or replace function public.set_agent_visible(c uuid, person uuid, agent uuid, visible boolean) returns void
 language plpgsql security definer set search_path='' as $$
declare chosen public.hermes_agents; target public.members; changed integer; named jsonb;
begin
 if visible is null or not public.can_manage_company(c) then raise exception 'agentVisibilityNotAllowed' using errcode='42501'; end if;
 -- A Manager changes only the Agents they see themselves; one hidden from them is not found here either.
 select * into chosen from public.hermes_agents where id=agent and company_id=c and public.agent_visible_to(c,auth.uid(),agent);
 if not found then raise exception 'agentNotFound' using errcode='P0002'; end if;
 if chosen.is_default then raise exception 'mainAgentShownToAll' using errcode='42501'; end if;
 select * into target from public.members where company_id=c and person_id=person and removed_at is null;
 if not found then raise exception 'memberNotFound' using errcode='P0002'; end if;
 if target.role='owner' then raise exception 'ownerSeesEveryAgent' using errcode='42501'; end if;
 if visible then insert into public.member_agent_access(company_id,person_id,agent_id) values(c,person,agent) on conflict do nothing;
 else delete from public.member_agent_access where company_id=c and person_id=person and agent_id=agent;
 end if;
 get diagnostics changed = row_count;
 if changed>0 then
  -- The line keeps the Member's Role then: what a Member was at a time is read from their latest line before it
  -- (was_company_owner_at, record_main_agent_setting, record_main_agent_app), and a line with no Role would read as
  -- the Role they hold now.
  named:=jsonb_build_object('agent_id',agent,'agent_name',chosen.name,'role',target.role);
  insert into public.member_audit(company_id,actor_id,actor_name,person_id,person_name,agent_id,action,before_data,after_data)
   values(c,auth.uid(),(select name from public.people where id=auth.uid()),person,(select name from public.people where id=person),agent,
    case when visible then 'SHOW_AGENT' else 'HIDE_AGENT' end,
    case when not visible then named end,case when visible then named end);
 end if;
end;
$$;
revoke all on function public.set_agent_visible(uuid,uuid,uuid,boolean) from public,anon,service_role;
grant execute on function public.set_agent_visible(uuid,uuid,uuid,boolean) to authenticated;
