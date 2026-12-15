-- #3465: a Manager no longer hides an Agent from themselves. Settings › Members drew a Manager the Agent switches on their
-- own row, and one tap hid an Agent from them with no way back but an Administrator; the table promised "a Manager has no
-- control on an Administrator's row or their own" (#774). The table now draws no switch there, and set_agent_visible
-- refuses a caller's own row (42501, as guard_member refuses a Manager's own Role), so the rule holds when the database
-- is called directly too. About people: what a Member may see and who may change it (ADR 0033).
--
-- Only changes (ADR 0023): set_agent_visible keeps its signature, its grants and every refusal it had, and gains one.
create or replace function public.set_agent_visible(c uuid, person uuid, agent uuid, visible boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
 -- A Manager never changes their own row (guard_member's ownGrantsUnchangeable, #774): not which Agents they see either.
 -- An Administrator's own row is refused above, so a caller whose own row is this one is never one who may change it.
 if person=auth.uid() then raise exception 'ownAgentsUnchangeable' using errcode='42501'; end if;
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
