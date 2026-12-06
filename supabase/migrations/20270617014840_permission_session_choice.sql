-- #1484: "For the rest of this Conversation" (the Engine's `session` choice on a Turn on its socket) is sent by whoever
-- may answer a Permission request; "Always allow" stays with an Administrator (owner) or a Manager.
create or replace function public.permission_choices(c uuid) returns text[]
 language sql stable security definer set search_path to ''
 as $$
 select coalesce((select case when m.role in ('owner','manager') then array['once','session','always','deny'] when m.role='contributor' then array['once','session','deny'] end
  from public.members m where m.company_id=c and m.person_id=auth.uid() and m.removed_at is null),'{}'::text[]);
$$;
