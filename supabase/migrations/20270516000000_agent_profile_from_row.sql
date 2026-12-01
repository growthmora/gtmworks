-- #1097 (spec #1089): an Agent's profile is named once, in its own row. hermes_agents.profile already names it; the
-- table agent_profiles named it a second time, with set-up flags and choices no product code reads. The functions that
-- read that table read the Agent's row instead, through one function that answers "which profile is this Agent's own".
-- The record that a Company's first profile was made (company_profiles) keeps its profile and the mark of the start-time
-- soul upgrade; its set-up flags and its model, sub-agent and learning-mode choices are switched off. An Agent's
-- `template` is switched off with its readers: its only writer is a function nothing calls.
--
-- This first step only adds (ADR 0023): the previous release keeps every function it calls with its shape and meaning
-- until the cutover (20270516000001_agent_profile_from_row_cutover.sql), which moves the readers onto the Agent's row,
-- stops writing agent_profiles and the flags, and gives a made Agent its Look without its template. Nothing is dropped
-- and no row is changed: agent_profiles, its columns, company_profiles' switched-off columns and hermes_agents.template
-- stay until their removal spec (ADR 0036 item 6).

-- The Agent's own profile, from its row: the profile named from its id (ADR 0016), or null when it runs on its Company's
-- profile, as the main Agent does, or is not this Company's. Every function that asks which profile is an Agent's own
-- reads it here.
create function public.agent_own_profile(c uuid, agent uuid) returns text
 language sql stable security definer set search_path='' as $$
 select a.profile from public.hermes_agents a
 where a.id=agent and a.company_id=c and a.profile=public.agent_engine_profile(a.id);
$$;
revoke all on function public.agent_own_profile(uuid,uuid) from public,anon,authenticated;

-- The temperament each ready-made role gives its Agent's face (#697), by the role's key.
create function public.agent_role_mood(role text) returns text
 language sql immutable set search_path='' as $$
 select case role when 'meta' then 'energetic' when 'hook' then 'caring' when 'writer' then 'dreamy'
  when 'numbers' then 'neat' when 'coder' then 'calm' end;
$$;
revoke all on function public.agent_role_mood(text) from public,anon,authenticated;

-- The Look an Agent would be given now: the colour its Company's faces use least, and its role's temperament or else the
-- temperament they use least. A role is the gallery's (lib/role-templates.mjs); an Agent is made with none.
create function public.agent_role_look(c uuid, role text) returns table(colour text, temperament text)
 language sql stable security definer set search_path='' as $$
 with used as (select l.colour,l.temperament from public.agent_looks l where l.company_id=c and public.agent_look_in_use(l))
 select
  (select o.k from unnest(public.agent_look_choices('colour')) with ordinality o(k,n)
    order by (select count(*) from used u where u.colour=o.k),o.k='indigo',o.n limit 1),
  coalesce(public.agent_role_mood(role),
   (select o.k from unnest(public.agent_look_choices('temperament')) with ordinality o(k,n)
     order by (select count(*) from used u where u.temperament=o.k),o.n limit 1));
$$;
revoke all on function public.agent_role_look(uuid,text) from public,anon,authenticated;

-- The face each ready-made role's Agent would have now, for the gallery (#697). This release's app reads it; the
-- previous release keeps ready_made_looks.
create function public.ready_role_looks(c uuid, roles text[]) returns table(role text, shape text, colour text, temperament text)
 language sql stable security definer set search_path='' as $$
 select r.k,'circle',a.colour,a.temperament from unnest(roles) r(k) cross join lateral public.agent_role_look(c,r.k) a
 where public.is_member(c);
$$;
revoke all on function public.ready_role_looks(uuid,text[]) from public,anon;
grant execute on function public.ready_role_looks(uuid,text[]) to authenticated;

-- A new Agent's Look, once: the main Agent's is the Company's own indigo and calm; any other gets the colour and the
-- temperament its Company's faces use least. The cutover's trigger gives it.
create function public.give_new_agent_look(c uuid, agent uuid, main boolean) returns void
 language plpgsql security definer set search_path='' as $$
declare hue text; mood text;
begin
 perform pg_advisory_xact_lock(hashtextextended('agent_looks:'||c::text,0));
 if exists(select 1 from public.agent_looks l where l.agent_id=agent) then return; end if;
 if main then hue:='indigo'; mood:='calm';
 else select a.colour,a.temperament into hue,mood from public.agent_role_look(c,null) a;
 end if;
 insert into public.agent_looks(agent_id,company_id,auto_shape,auto_colour,auto_temperament) values(agent,c,'circle',hue,mood);
end $$;
revoke all on function public.give_new_agent_look(uuid,uuid,boolean) from public,anon,authenticated;
