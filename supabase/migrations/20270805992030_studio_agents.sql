-- #99203 (lab): an Agent's hand in the Studio. Its tools reach gtmworks with their Company's Engine key and the profile
-- they run in; the server maps that to one Agent and calls these as the service, naming the Agent, so what an Agent made
-- carries its own name. An Agent writes, sends for review, leaves a note and adds a post's counts. It never approves and
-- never publishes: neither act is here to call.
create or replace function public.agents_of_profile(asked text) returns table(agent_id uuid, company_id uuid, slug text)
language sql stable security definer set search_path='' as $$
 select a.id,a.company_id,c.slug from public.hermes_agents a join public.companies c on c.id=a.company_id
 where asked ~ '^[a-zA-Z0-9_-]{1,100}$' and a.profile=asked;
$$;

create or replace function public.agent_posts(c uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(public.post_json(p) order by p.at nulls last,p.created_at),'[]'::jsonb)
  from (select q.* from public.posts q where q.company_id=c and q.archived_at is null and (q.at is null or q.at>now()-interval '400 days') order by q.updated_at desc limit 2000) p;
$$;

create or replace function public.agent_post_save(c uuid, agent uuid, post uuid, new_content jsonb, new_at timestamptz, expected integer) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.hermes_agents a where a.id=agent and a.company_id=c) then raise exception 'postNotAllowed' using errcode='42501'; end if;
 return public.post_json(public.post_put(c,null,agent,false,post,new_content,new_at,expected));
end $$;

create or replace function public.agent_post_act(c uuid, agent uuid, post uuid, act text, note text) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.hermes_agents a where a.id=agent and a.company_id=c) or act not in ('send','note') then raise exception 'postNotAllowed' using errcode='42501'; end if;
 return public.post_json(public.post_do(c,null,agent,post,act,note,null,null));
end $$;

create or replace function public.agent_post_count(c uuid, agent uuid, post uuid, new_numbers jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare held public.posts;
begin
 if not exists(select 1 from public.hermes_agents a where a.id=agent and a.company_id=c) then raise exception 'postNotAllowed' using errcode='42501'; end if;
 if new_numbers is null or jsonb_typeof(new_numbers)<>'object' or exists(select 1 from jsonb_each(new_numbers) e
  where e.key not in ('reach','likes','comments','saves','shares','clicks') or jsonb_typeof(e.value)<>'number' or (e.value#>>'{}')::numeric not between 0 and 1000000000) then
  raise exception 'postInvalid' using errcode='22023'; end if;
 update public.posts p set numbers=p.numbers||new_numbers,updated_at=now(),revision=p.revision+1 where p.id=post and p.company_id=c and p.status='published' returning * into held;
 if held.id is null then raise exception 'postMoved' using errcode='22023'; end if;
 perform public.post_note(held,'numbers',null,agent,null);
 return public.post_json(held);
end $$;

-- What was said about a post, for the Agent that changes it: the notes and the changes asked, newest first.
create or replace function public.agent_post_notes(c uuid, post uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('kind',e.kind,'note',e.note,'by',coalesce(p.name,a.name),'at',e.created_at) order by e.id desc),'[]'::jsonb)
  from (select * from public.post_events x where x.post_id=post and x.company_id=c and x.note is not null order by x.id desc limit 20) e
  left join public.people p on p.id=e.person_id left join public.hermes_agents a on a.id=e.agent_id;
$$;

revoke all on function public.agents_of_profile(text), public.agent_posts(uuid), public.agent_post_save(uuid,uuid,uuid,jsonb,timestamptz,integer),
 public.agent_post_act(uuid,uuid,uuid,text,text), public.agent_post_count(uuid,uuid,uuid,jsonb), public.agent_post_notes(uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function public.agents_of_profile(text), public.agent_posts(uuid), public.agent_post_save(uuid,uuid,uuid,jsonb,timestamptz,integer),
 public.agent_post_act(uuid,uuid,uuid,text,text), public.agent_post_count(uuid,uuid,uuid,jsonb), public.agent_post_notes(uuid,uuid) to service_role;
