-- #3401: Cancel on an Invite link answers what happened, so an Administrator is never told a link "was cancelled" when
-- its Person had already joined with it. cancel_invite_link returns {"outcome":"cancelled"} when it stopped the link,
-- {"outcome":"used","name":<the Member's name>} when the link was already spent, and {"outcome":"ended"} when it was
-- already cancelled, past its 7 days, or is no link of this Company. Only a cancel that stopped the link is logged.
-- A link past its end is no longer marked cancelled nor logged: it had already stopped working.
-- The return type changes from void, so the function is dropped and made again; the previous app version calls it and
-- reads no answer, so it runs against this unchanged.
drop function public.cancel_invite_link(uuid,uuid);
create function public.cancel_invite_link(c uuid, link uuid) returns jsonb
language plpgsql security definer set search_path='' as $function$
declare stopped public.company_links; found_link public.company_links;
begin
 if c is null or not public.is_company_owner(c) then raise exception 'inviteLinkNotAllowed' using errcode='42501'; end if;
 update public.company_links set cancelled_at=now()
  where id=link and company_id=c and kind='invite' and used_at is null and cancelled_at is null and ends_at>now()
  returning * into stopped;
 if not found then
  select * into found_link from public.company_links where id=link and company_id=c and kind='invite';
  if found_link.used_at is not null then
   return jsonb_build_object('outcome','used','name',coalesce((select name from public.people where id=found_link.used_by),found_link.label));
  end if;
  return jsonb_build_object('outcome','ended');
 end if;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,action,details,source,source_id,created_at)
  values(c,auth.uid(),public.log_actor_kind(c,auth.uid()),(select name from public.people where id=auth.uid()),'member','invite_link_cancelled',
   jsonb_build_object('label',stopped.label,'role',stopped.role,'private','managers'),'company_links',nextval('public.company_link_log_seq'),now());
 return jsonb_build_object('outcome','cancelled');
end $function$;
revoke all on function public.cancel_invite_link(uuid,uuid) from public,anon,service_role;
grant execute on function public.cancel_invite_link(uuid,uuid) to authenticated;
