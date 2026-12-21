-- #3908: a person's own coloured labels on their Conversations, to group and filter by. About people (ADR 0033): a
-- person's own arrangement of their list, per Company, which the Engine keeps no place for. The pinned Engine's session
-- list has no tags or labels (v0.23.0 hermes_state_schema.py sessions, gateway/platforms/api_server.py
-- _handle_patch_session: title, archived and desktop flags only), so gtmworks keeps them. A deleted Conversation's
-- marks go with it, a deleted label's marks with it; the person's labels and marks are theirs alone.

create table public.conversation_labels (
    id uuid primary key default gen_random_uuid(),
    company_id uuid not null references public.companies(id) on delete cascade,
    person_id uuid not null references public.people(id) on delete cascade,
    name text not null,
    color text not null,
    created_at timestamptz not null default now(),
    constraint conversation_labels_name_check check (char_length(name) between 1 and 60),
    constraint conversation_labels_color_check check (color in ('indigo','violet','sky','teal','jade','rose','dusk','slate')),
    constraint conversation_labels_id_company_key unique (id, company_id)
);
create index conversation_labels_person on public.conversation_labels (company_id, person_id);
comment on table public.conversation_labels is 'Each person''s own coloured labels on their Conversations in a Company (#3908): a name and one of the faces'' eight colours, kept for them alone.';

create table public.conversation_label_marks (
    label_id uuid not null,
    conversation_id uuid not null,
    company_id uuid not null,
    created_at timestamptz not null default now(),
    primary key (label_id, conversation_id),
    foreign key (label_id, company_id) references public.conversation_labels(id, company_id) on delete cascade,
    foreign key (conversation_id, company_id) references public.conversations(id, company_id) on delete cascade
);
create index conversation_label_marks_conversation on public.conversation_label_marks (company_id, conversation_id);
comment on table public.conversation_label_marks is 'Which of a person''s own labels a Conversation is under (#3908), as many as they choose; follows the label and the Conversation when either is deleted.';

alter table public.conversation_labels enable row level security;
alter table public.conversation_label_marks enable row level security;
revoke all on table public.conversation_labels from public, anon, authenticated, service_role;
revoke all on table public.conversation_label_marks from public, anon, authenticated, service_role;

-- The signed-in Member's own labels and marks in the Company, as {"labels":[{id,name,color}], "marks":{conversation:[label]}},
-- or null for one who is not a Member. Another person's labels are never read; marks on a Conversation the reader may not
-- open are left out.
create or replace function public.conversation_labels_read(c uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select case when auth.uid() is not null and public.is_member(c) then jsonb_build_object(
  'labels', coalesce((
   select jsonb_agg(jsonb_build_object('id',l.id,'name',l.name,'color',l.color) order by l.created_at,l.id)
   from public.conversation_labels l where l.company_id=c and l.person_id=auth.uid()), '[]'::jsonb),
  'marks', coalesce((
   select jsonb_object_agg(per.conversation_id::text, per.label_ids)
   from (
    select m.conversation_id, jsonb_agg(m.label_id order by l.created_at,l.id) as label_ids
    from public.conversation_label_marks m
    join public.conversation_labels l on l.id=m.label_id and l.company_id=m.company_id
    where m.company_id=c and l.person_id=auth.uid() and public.conversation_can_act(c,m.conversation_id,auth.uid())
    group by m.conversation_id) per), '{}'::jsonb)
 ) else null end;
$$;

-- A new label of the signed-in Member in the Company: its name, two to sixty characters, and one of the eight colours.
create or replace function public.make_conversation_label(c uuid, name text, color text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare clean text; made public.conversation_labels;
begin
 if auth.uid() is null or not public.is_member(c) then raise exception 'conversationLabelNotAllowed' using errcode='42501'; end if;
 clean:=btrim(regexp_replace(coalesce($2,''),'\s+',' ','g'));
 if char_length(clean) not between 1 and 60 or $3 is null or $3 not in ('indigo','violet','sky','teal','jade','rose','dusk','slate') then
  raise exception 'conversationLabelInvalid' using errcode='22023';
 end if;
 insert into public.conversation_labels(company_id,person_id,name,color) values (c,auth.uid(),clean,$3) returning * into made;
 return jsonb_build_object('id',made.id,'name',made.name,'color',made.color);
end $$;

-- One of the signed-in Member's own labels renamed; null for a label that is not theirs (or is gone).
create or replace function public.rename_conversation_label(c uuid, label uuid, name text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare clean text; made public.conversation_labels;
begin
 if auth.uid() is null or not public.is_member(c) then raise exception 'conversationLabelNotAllowed' using errcode='42501'; end if;
 clean:=btrim(regexp_replace(coalesce($3,''),'\s+',' ','g'));
 if char_length(clean) not between 1 and 60 then raise exception 'conversationLabelInvalid' using errcode='22023'; end if;
 update public.conversation_labels l set name=clean where l.id=$2 and l.company_id=c and l.person_id=auth.uid() returning * into made;
 if not found then return null; end if;
 return jsonb_build_object('id',made.id,'name',made.name,'color',made.color);
end $$;

-- One of the signed-in Member's own labels deleted, with its marks; false for a label that is not theirs.
create or replace function public.delete_conversation_label(c uuid, label uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.is_member(c) then raise exception 'conversationLabelNotAllowed' using errcode='42501'; end if;
 delete from public.conversation_labels l where l.id=$2 and l.company_id=c and l.person_id=auth.uid();
 return found;
end $$;

-- Put a Conversation the signed-in Member may open under one of their own labels, or take it off; false when the label
-- is not theirs or the Conversation is not one they may open (another's, unless an Administrator).
create or replace function public.set_conversation_label(c uuid, label uuid, conversation uuid, marked boolean) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.is_member(c) then raise exception 'conversationLabelNotAllowed' using errcode='42501'; end if;
 if $4 is null then raise exception 'conversationLabelInvalid' using errcode='22023'; end if;
 if not exists(select 1 from public.conversation_labels l where l.id=$2 and l.company_id=c and l.person_id=auth.uid()) then return false; end if;
 if not public.conversation_can_act(c,$3,auth.uid()) then return false; end if;
 if $4 then
  insert into public.conversation_label_marks(company_id,label_id,conversation_id) values (c,$2,$3) on conflict do nothing;
 else
  delete from public.conversation_label_marks m where m.label_id=$2 and m.conversation_id=$3;
 end if;
 return true;
end $$;

-- #3908: the Conversations panel groups by label and filters by labels, so the sidebar view accepts Group by label and
-- a labels list. Only the Conversations' choices change; the rest of sidebar_view_fits stays as #3906 left it.
create or replace function public.sidebar_view_fits(view jsonb) returns boolean
language plpgsql immutable set search_path='' as $$
declare
 fields constant jsonb := '{"conversations":["sort","group","rows","unread","agents","everyone","people","labels"],"projects":["sort","agents","order"],"sections":["order","hidden","folded"]}';
 choices constant jsonb := '{"conversations":{"sort":["activity","created","name"],"group":["day","status","agent","person","project","none"],"rows":["one","two"]},"projects":{"sort":["activity","name","manual"]}}';
 extra_groups constant jsonb := '["label"]';
 lists constant jsonb := '{"conversations":{"agents":null,"people":null},"projects":{"agents":null,"order":null},"sections":{"order":["agents","projects","conversations","addons","more"],"hidden":["agents","projects","conversations","addons","more"],"folded":["agents","projects","conversations"]}}';
 extra_lists constant jsonb := '{"conversations":{"labels":null}}';
 part text; field text; value jsonb; item jsonb;
begin
 if view is null or jsonb_typeof(view)<>'object' then return false; end if;
 for part, value in select * from jsonb_each(view) loop
  if not fields ? part or jsonb_typeof(value)<>'object' then return false; end if;
  for field in select jsonb_object_keys(value) loop
   if not fields->part ? field then return false; end if;
  end loop;
  for field in select jsonb_object_keys(coalesce(choices->part,'{}')) loop
   if value ? field and not (case when part='conversations' and field='group' then (choices->part->field) || extra_groups else choices->part->field end) @> jsonb_build_array(value->field) then return false; end if;
  end loop;
  if part='conversations' and value ? 'unread' and jsonb_typeof(value->'unread')<>'boolean' then return false; end if;
  if part='conversations' and value ? 'everyone' and jsonb_typeof(value->'everyone')<>'boolean' then return false; end if;
  for field in select jsonb_object_keys(coalesce(lists->part,'{}'::jsonb) || coalesce(extra_lists->part,'{}'::jsonb)) loop
   continue when not value ? field;
   if jsonb_typeof(value->field)<>'array' or jsonb_array_length(value->field)>200 then return false; end if;
   for item in select jsonb_array_elements(value->field) loop
    if jsonb_typeof(item)<>'string' or char_length(item#>>'{}') not between 1 and 200 then return false; end if;
    if jsonb_typeof(lists->part->field)='array' and not lists->part->field @> jsonb_build_array(item) then return false; end if;
   end loop;
  end loop;
 end loop;
 return true;
end $$;

revoke all on function public.conversation_labels_read(uuid) from public, anon, authenticated, service_role;
grant execute on function public.conversation_labels_read(uuid) to authenticated;
revoke all on function public.make_conversation_label(uuid,text,text) from public, anon, authenticated, service_role;
grant execute on function public.make_conversation_label(uuid,text,text) to authenticated;
revoke all on function public.rename_conversation_label(uuid,uuid,text) from public, anon, authenticated, service_role;
grant execute on function public.rename_conversation_label(uuid,uuid,text) to authenticated;
revoke all on function public.delete_conversation_label(uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function public.delete_conversation_label(uuid,uuid) to authenticated;
revoke all on function public.set_conversation_label(uuid,uuid,uuid,boolean) from public, anon, authenticated, service_role;
grant execute on function public.set_conversation_label(uuid,uuid,uuid,boolean) to authenticated;
