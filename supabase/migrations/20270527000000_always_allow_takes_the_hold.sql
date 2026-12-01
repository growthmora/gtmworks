-- #1125: an Always allow pressed in a Conversation is handed to the Engine only under the Agent's hold, the very one a
-- revoke of a standing permission takes (agent_permission_revokes, ADR 0036's note of 2026-11-29). The Engine's settings
-- route replaces the whole list and has no versioned write, so a revoke must never read and write the list while an
-- Always allow of the same Agent may land: the Conversation's permit route (lib/conversation-steer.ts) takes the hold
-- before it delivers and keeps it until the Engine answered. A revoke then waits for the delivery (begin_permission_revoke
-- answers false while it holds), and an Always allow pressed while a revoke holds is refused, nothing delivered or
-- recorded, and the person tries again in a moment. Allow once and Don't allow write no list and take no hold.
--
-- No table or column is added (ADR 0036 item 3): a delivery is one more holder of the row a revoke holds. Nothing is
-- dropped; the previous release keeps calling what it called (ADR 0023).

-- Takes the hold of the Conversation's Agent for an Always allow by its own person, who may send one: the time the hold
-- lasts until when taken, null while another holds it (a revoke, or another Always allow being delivered). A minute is
-- far past the Engine's ten seconds to answer; a delivery whose outcome is unknown leaves its hold to end by itself.
create function public.begin_permission_delivery(c uuid, conversation uuid) returns timestamptz
language plpgsql security definer set search_path='' as $$
declare chat public.conversations; taken timestamptz;
begin
 select * into chat from public.conversations v where v.id=conversation and v.company_id=c and v.person_id=auth.uid() and v.agent_id is not null;
 if not found or not public.is_member(c) or not ('always'=any(public.permission_choices(c))) then
  raise exception 'conversationNotAllowed' using errcode='42501';
 end if;
 insert into public.agent_permission_revokes as h(agent_id,company_id,held_by,held_until) values(chat.agent_id,c,auth.uid(),now()+interval '60 seconds')
  on conflict (agent_id) do update set company_id=excluded.company_id,held_by=excluded.held_by,held_until=excluded.held_until where h.held_until<=now()
  returning h.held_until into taken;
 return taken;
end $$;
revoke all on function public.begin_permission_delivery(uuid,uuid) from public,anon,service_role;
grant execute on function public.begin_permission_delivery(uuid,uuid) to authenticated;

-- Ends the hold one delivery took, named by the time it lasts until: a hold the caller took since, or anyone else's,
-- is left as it is.
create function public.end_permission_delivery(c uuid, conversation uuid, held timestamptz) returns void
language sql security definer set search_path='' as $$
 delete from public.agent_permission_revokes h using public.conversations v
  where v.id=conversation and v.company_id=c and v.person_id=auth.uid()
   and h.agent_id=v.agent_id and h.company_id=c and h.held_by=auth.uid() and h.held_until=held;
$$;
revoke all on function public.end_permission_delivery(uuid,uuid,timestamptz) from public,anon,service_role;
grant execute on function public.end_permission_delivery(uuid,uuid,timestamptz) to authenticated;
