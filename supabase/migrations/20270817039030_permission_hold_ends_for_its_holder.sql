-- #3903: an Administrator answers a Permission request in any Conversation, and begin_permission_delivery holds the Agent for
-- them, but its end still asked that the Conversation be their own, so their hold stood until its minute ran out: the next
-- Always allow, or taking one away, was refused as being changed right now. A hold is its holder's, whoever's Conversation it is for.
create or replace function public.end_permission_delivery(c uuid, conversation uuid, held timestamp with time zone) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
 delete from public.agent_permission_revokes h using public.conversations v
  where v.id=conversation and v.company_id=c
   and h.agent_id=v.agent_id and h.company_id=c and h.held_by=auth.uid() and h.held_until=held;
$$;
