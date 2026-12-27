-- #5403 (ADR 0098): the Activity log says which Administrator added, changed or removed one of the Company's saved sign-ins in
-- Settings, and for which site. Never the name, never the password: the Engine's own vault keeps those and gtmworks keeps none.
-- Written by the server alone, once it checked the Administrator and the Engine did it (lib/saved-sign-ins.mjs), beside the row of
-- one saved in a chat (#5402), whose `change` makes a write tried again one row.
create function public.log_sign_in_change(c uuid, person uuid, act text, site text, change uuid) returns void
 language plpgsql security definer set search_path='' as $$
begin
 if person is null or not exists(select 1 from public.members m where m.company_id=c and m.person_id=person and m.removed_at is null
   and m.role='owner') then raise exception 'signInNotAllowed' using errcode='42501'; end if;
 if act is null or act not in ('added','changed','removed') or change is null or site is null or site !~ '^https?://[^/?#@[:space:]]{1,255}$' then
  raise exception 'signInUnknown' using errcode='22023'; end if;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,action,details,source,source_id,created_at)
  values(c,person,public.log_actor_kind(c,person),(select p.name from public.people p where p.id=person),'company','sign_in_'||act,
   jsonb_build_object('site',site,'change',change),'sign_in',nextval('public.agent_log_ids'),now())
  on conflict do nothing;
end $$;
comment on function public.log_sign_in_change(uuid,uuid,text,text,uuid) is
 'One Activity row of a saved sign-in an Administrator added, changed or removed in Settings: who, what was done and the site, never the name or the password (#5403); the server''s alone.';
revoke all on function public.log_sign_in_change(uuid,uuid,text,text,uuid) from public,anon,authenticated;
grant execute on function public.log_sign_in_change(uuid,uuid,text,text,uuid) to service_role;
