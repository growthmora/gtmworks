-- #3401: Cancel on an Invite link past its 7 days marks it cancelled again, as before #3425, so a join already on its way
-- cannot finish through it: claim_invite_link locks the row, then refuses a link with cancelled_at. It still answers
-- `ended` and writes no log row, since the link had already stopped working for anyone opening it. Answers CodeRabbit's
-- review of #3425, which found that leaving an ended link unmarked let such a join go on.
-- Same signature and answer, so the previous app version runs against it unchanged.
create or replace function public.cancel_invite_link(c uuid, link uuid) returns jsonb
language plpgsql security definer set search_path='' as $function$
declare stopped public.company_links; found_link public.company_links;
begin
 if c is null or not public.is_company_owner(c) then raise exception 'inviteLinkNotAllowed' using errcode='42501'; end if;
 update public.company_links set cancelled_at=now()
  where id=link and company_id=c and kind='invite' and used_at is null and cancelled_at is null
  returning * into stopped;
 if not found then
  select * into found_link from public.company_links where id=link and company_id=c and kind='invite';
  if found_link.used_at is not null then
   return jsonb_build_object('outcome','used','name',coalesce((select name from public.people where id=found_link.used_by),found_link.label));
  end if;
  return jsonb_build_object('outcome','ended');
 end if;
 if stopped.ends_at<=now() then return jsonb_build_object('outcome','ended'); end if;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,action,details,source,source_id,created_at)
  values(c,auth.uid(),public.log_actor_kind(c,auth.uid()),(select name from public.people where id=auth.uid()),'member','invite_link_cancelled',
   jsonb_build_object('label',stopped.label,'role',stopped.role,'private','managers'),'company_links',nextval('public.company_link_log_seq'),now());
 return jsonb_build_object('outcome','cancelled');
end $function$;
revoke all on function public.cancel_invite_link(uuid,uuid) from public,anon,service_role;
grant execute on function public.cancel_invite_link(uuid,uuid) to authenticated;
