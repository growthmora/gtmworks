-- #99202: the Studio's posts (lab/opus-5-6-20x, an experiment with no ticket; 99202 stands in for one). A post is one
-- thing the Company will say in public: its words, its slides, its channels, its day, where it stands, who made it, who
-- approved exactly which words, when and where it went out, and what it brought back. The Engine has no such record, and
-- a post is the Company's own, like its Brand (99201). `content` is one JSON value lib/studio/posts.mjs cleans on every
-- way in; what the database decides by has its own column. Approving and publishing are always a person's.

create table public.posts (
    id uuid primary key,
    company_id uuid not null references public.companies(id) on delete cascade,
    content jsonb not null,
    status text not null default 'draft',
    at timestamptz,
    revision integer not null default 1,
    maker_person uuid references public.people(id) on delete set null,
    maker_agent uuid references public.hermes_agents(id) on delete set null,
    decided_by uuid references public.people(id) on delete set null,
    decided_at timestamptz,
    decided_note text,
    published_at timestamptz,
    published_url text,
    numbers jsonb not null default '{}'::jsonb,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    archived_at timestamptz,
    constraint posts_id_company_key unique (id, company_id),
    constraint posts_status_check check (status in ('idea','draft','review','changes','approved','published')),
    constraint posts_content_check check (jsonb_typeof(content) = 'object' and octet_length(content::text) <= 80000),
    constraint posts_numbers_check check (jsonb_typeof(numbers) = 'object' and octet_length(numbers::text) <= 2000),
    constraint posts_published_check check ((status = 'published') = (published_at is not null)),
    constraint posts_url_check check (published_url is null or (char_length(published_url) <= 2000 and published_url ~ '^https?://'))
);
create index posts_company_at on public.posts (company_id, at);
create index posts_company_updated on public.posts (company_id, updated_at);
comment on table public.posts is 'A Company''s posts (lab): words, slides, channels, day, standing, maker, who approved it, where it went out and what it brought back.';

create table public.post_events (
    id bigint generated always as identity primary key,
    post_id uuid not null,
    company_id uuid not null,
    kind text not null,
    person_id uuid references public.people(id) on delete set null,
    agent_id uuid references public.hermes_agents(id) on delete set null,
    note text,
    content jsonb,
    at timestamptz,
    created_at timestamptz not null default now(),
    foreign key (post_id, company_id) references public.posts(id, company_id) on delete cascade,
    constraint post_events_kind_check check (kind in ('made','edited','moved','sent','approved','changes','back','published','unpublished','note','archived','restored','numbers')),
    constraint post_events_note_check check (note is null or char_length(note) <= 4000)
);
create index post_events_post on public.post_events (post_id, id);
comment on table public.post_events is 'What happened to each post (lab), in order, with who did it: its words as they stood after each edit and at each approval, so any of them can be read again and put back.';

alter table public.posts enable row level security;
alter table public.post_events enable row level security;
revoke all on table public.posts from public, anon, authenticated, service_role;
revoke all on table public.post_events from public, anon, authenticated, service_role;

insert into storage.buckets(id,name,public,file_size_limit) values ('studio','studio',false,52428800) on conflict (id) do nothing;

-- One post as every reader gets it.
create or replace function public.post_json(p public.posts) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',p.id,'content',p.content,'status',p.status,'at',p.at,'revision',p.revision,
  'person',p.maker_person,'agent',p.maker_agent,'decidedBy',p.decided_by,'decidedAt',p.decided_at,'note',p.decided_note,
  'publishedAt',p.published_at,'url',p.published_url,'numbers',p.numbers,'created',p.created_at,'updated',p.updated_at,'archived',p.archived_at);
$$;

-- What a post's history gains. Edits by one hand within a quarter of an hour are one line, holding the words as they ended.
create or replace function public.post_note(p public.posts, kind text, person uuid, agent uuid, note text) returns void
language plpgsql security definer set search_path='' as $$
declare last public.post_events; words jsonb;
begin
 words:=case when $2 in ('made','edited','sent','approved') then p.content end;
 if $2 in ('edited','moved') then
  select * into last from public.post_events e where e.post_id=p.id order by e.id desc limit 1;
  if last.id is not null and last.person_id is not distinct from person and last.agent_id is not distinct from agent
   and last.created_at>now()-interval '15 minutes' and (last.kind=$2 or ($2='edited' and last.kind='made')) then
   update public.post_events e set content=coalesce(words,e.content),at=p.at,created_at=case when e.kind='made' then e.created_at else now() end where e.id=last.id;
   return;
  end if;
 end if;
 insert into public.post_events(post_id,company_id,kind,person_id,agent_id,note,content,at) values (p.id,p.company_id,$2,person,agent,note,words,p.at);
end $$;

-- A post made or changed, by a person or an Agent, over the revision they read. The words of an approved post changed by
-- anyone who may not approve go back to review: what is approved is always exactly what a person approved.
create or replace function public.post_put(c uuid, person uuid, agent uuid, approver boolean, post uuid, new_content jsonb, new_at timestamptz, expected integer) returns public.posts
language plpgsql security definer set search_path='' as $$
declare held public.posts; said boolean; edited boolean; moved boolean;
begin
 if post is null or new_content is null or jsonb_typeof(new_content)<>'object' then raise exception 'postInvalid' using errcode='22023'; end if;
 said:=coalesce(btrim(new_content->>'caption'),'')<>'' or coalesce(jsonb_array_length(case when jsonb_typeof(new_content->'slides')='array' then new_content->'slides' end),0)>0;
 select * into held from public.posts p where p.id=post for update;
 if held.id is null then
  insert into public.posts(id,company_id,content,status,at,maker_person,maker_agent)
   values (post,c,new_content,case when said then 'draft' else 'idea' end,new_at,person,agent) returning * into held;
  perform public.post_note(held,'made',person,agent,null);
  return held;
 end if;
 if held.company_id<>c then raise exception 'postNotAllowed' using errcode='42501'; end if;
 if expected is distinct from held.revision then raise exception 'postChanged' using errcode='40001'; end if;
 if held.archived_at is not null then raise exception 'postArchived' using errcode='22023'; end if;
 edited:=new_content<>held.content; moved:=new_at is distinct from held.at;
 if not edited and not moved then return held; end if;
 if held.status='published' then raise exception 'postPublished' using errcode='22023'; end if;
 update public.posts p set content=new_content,at=new_at,revision=p.revision+1,updated_at=now(),
  status=case when p.status='idea' and said then 'draft' when p.status='draft' and not said then 'idea'
   when p.status='approved' and edited and not approver then 'review' else p.status end,
  decided_by=case when p.status='approved' and edited and not approver then null else p.decided_by end,
  decided_at=case when p.status='approved' and edited and not approver then null else p.decided_at end
  where p.id=post returning * into held;
 perform public.post_note(held,case when edited then 'edited' else 'moved' end,person,agent,null);
 return held;
end $$;

-- One act on a post. Who may do it is checked by the caller's own function; what may follow what is checked here.
create or replace function public.post_do(c uuid, person uuid, agent uuid, post uuid, act text, note text, url text, expected integer) returns public.posts
language plpgsql security definer set search_path='' as $$
declare held public.posts; said text; kind text;
begin
 said:=nullif(btrim(coalesce(note,'')),'');
 if char_length(coalesce(said,''))>4000 then raise exception 'postNoteLong' using errcode='22023'; end if;
 select * into held from public.posts p where p.id=post and p.company_id=c for update;
 if held.id is null then raise exception 'postNotAllowed' using errcode='42501'; end if;
 -- An approval is of the words the approver read, and no others.
 if expected is not null and expected<>held.revision and act in ('approve','changes','publish') then raise exception 'postChanged' using errcode='40001'; end if;
 if act='note' then
  if said is null then raise exception 'postNoteEmpty' using errcode='22023'; end if;
  update public.posts p set updated_at=now() where p.id=post returning * into held;
  perform public.post_note(held,'note',person,agent,said);
  return held;
 end if;
 if act='restore' then
  update public.posts p set archived_at=null,updated_at=now(),revision=p.revision+1 where p.id=post and p.archived_at is not null returning * into held;
  if held.id is null then raise exception 'postMoved' using errcode='22023'; end if;
  perform public.post_note(held,'restored',person,agent,said);
  return held;
 end if;
 if held.archived_at is not null then raise exception 'postArchived' using errcode='22023'; end if;
 if act='archive' then
  update public.posts p set archived_at=now(),updated_at=now(),revision=p.revision+1 where p.id=post returning * into held; kind:='archived';
 elsif act='send' and held.status in ('draft','changes') then
  update public.posts p set status='review',decided_by=null,decided_at=null,decided_note=null,updated_at=now(),revision=p.revision+1 where p.id=post returning * into held; kind:='sent';
 elsif act='approve' and held.status in ('draft','review','changes') then
  update public.posts p set status='approved',decided_by=person,decided_at=now(),decided_note=null,updated_at=now(),revision=p.revision+1 where p.id=post returning * into held; kind:='approved';
 elsif act='changes' and held.status in ('review','approved') then
  if said is null then raise exception 'postNoteEmpty' using errcode='22023'; end if;
  update public.posts p set status='changes',decided_by=person,decided_at=now(),decided_note=said,updated_at=now(),revision=p.revision+1 where p.id=post returning * into held; kind:='changes';
 elsif act='back' and held.status in ('review','approved','changes') then
  update public.posts p set status='draft',decided_by=null,decided_at=null,decided_note=null,updated_at=now(),revision=p.revision+1 where p.id=post returning * into held; kind:='back';
 elsif act='publish' and held.status='approved' then
  update public.posts p set status='published',published_at=now(),published_url=nullif(btrim(coalesce(url,'')),''),at=coalesce(p.at,now()),updated_at=now(),revision=p.revision+1 where p.id=post returning * into held; kind:='published';
 elsif act='unpublish' and held.status='published' then
  update public.posts p set status='approved',published_at=null,published_url=null,updated_at=now(),revision=p.revision+1 where p.id=post returning * into held; kind:='unpublished';
 else raise exception 'postMoved' using errcode='22023';
 end if;
 perform public.post_note(held,kind,person,agent,said);
 return held;
end $$;

-- ---- what a signed-in person reaches ----
create or replace function public.can_publish_posts(c uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.members m where m.company_id=c and m.person_id=auth.uid() and m.removed_at is null and (m.role in ('owner','manager') or (m.role='contributor' and m.grant_publishing)));
$$;

-- The Company's posts, as {"stamp", "posts"}: `posts` is null when nothing changed since the stamp the reader holds.
create or replace function public.posts_read(c uuid, since text default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare mark text;
begin
 if auth.uid() is null or not public.is_member(c) then return null; end if;
 select coalesce(extract(epoch from max(p.updated_at))::text,'0')||':'||count(*) into mark from public.posts p where p.company_id=c;
 if since is not distinct from mark then return jsonb_build_object('stamp',mark,'posts',null); end if;
 return jsonb_build_object('stamp',mark,'posts',coalesce((select jsonb_agg(public.post_json(p) order by p.at nulls last,p.created_at)
  from (select q.* from public.posts q where q.company_id=c and (q.archived_at is null or q.archived_at>now()-interval '30 days')
   and (q.at is null or q.at>now()-interval '400 days') order by q.updated_at desc limit 2000) p),'[]'::jsonb));
end $$;

create or replace function public.post_save(c uuid, post uuid, new_content jsonb, new_at timestamptz, expected integer) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.conversation_can_write(c) then raise exception 'postNotAllowed' using errcode='42501'; end if;
 return public.post_json(public.post_put(c,auth.uid(),null,public.can_manage_company(c),post,new_content,new_at,expected));
end $$;

create or replace function public.post_act(c uuid, post uuid, act text, note text default null, url text default null, expected integer default null) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.conversation_can_write(c) then raise exception 'postNotAllowed' using errcode='42501'; end if;
 if act in ('approve','changes') and not public.can_manage_company(c) then raise exception 'postNotAllowed' using errcode='42501'; end if;
 if act in ('publish','unpublish') and not public.can_publish_posts(c) then raise exception 'postNotAllowed' using errcode='42501'; end if;
 return public.post_json(public.post_do(c,auth.uid(),null,post,act,note,url,expected));
end $$;

-- What a published post brought back, as its people read it on the channel: whole numbers of a few names.
create or replace function public.post_count(c uuid, post uuid, new_numbers jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare held public.posts;
begin
 if auth.uid() is null or not public.conversation_can_write(c) then raise exception 'postNotAllowed' using errcode='42501'; end if;
 if new_numbers is null or jsonb_typeof(new_numbers)<>'object' or exists(select 1 from jsonb_each(new_numbers) e
  where e.key not in ('reach','likes','comments','saves','shares','clicks') or jsonb_typeof(e.value)<>'number' or (e.value#>>'{}')::numeric not between 0 and 1000000000) then
  raise exception 'postInvalid' using errcode='22023'; end if;
 update public.posts p set numbers=new_numbers,updated_at=now(),revision=p.revision+1 where p.id=post and p.company_id=c and p.status='published' returning * into held;
 if held.id is null then raise exception 'postMoved' using errcode='22023'; end if;
 perform public.post_note(held,'numbers',auth.uid(),null,null);
 return public.post_json(held);
end $$;

create or replace function public.post_history(c uuid, post uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select case when auth.uid() is null or not public.is_member(c) then null else coalesce(
  (select jsonb_agg(jsonb_build_object('id',e.id,'kind',e.kind,'person',e.person_id,'agent',e.agent_id,'note',e.note,'content',e.content,'postAt',e.at,'at',e.created_at) order by e.id desc)
   from (select * from public.post_events x where x.post_id=post and x.company_id=c order by x.id desc limit 200) e),'[]'::jsonb) end;
$$;

revoke all on function public.post_json(public.posts), public.post_note(public.posts,text,uuid,uuid,text), public.post_put(uuid,uuid,uuid,boolean,uuid,jsonb,timestamptz,integer),
 public.post_do(uuid,uuid,uuid,uuid,text,text,text,integer), public.can_publish_posts(uuid), public.posts_read(uuid,text), public.post_save(uuid,uuid,jsonb,timestamptz,integer),
 public.post_act(uuid,uuid,text,text,text,integer), public.post_count(uuid,uuid,jsonb), public.post_history(uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function public.can_publish_posts(uuid), public.posts_read(uuid,text), public.post_save(uuid,uuid,jsonb,timestamptz,integer),
 public.post_act(uuid,uuid,text,text,text,integer), public.post_count(uuid,uuid,jsonb), public.post_history(uuid,uuid) to authenticated;
