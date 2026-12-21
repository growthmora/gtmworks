-- #3996: an edit of the Company knowledge keeps the text before and after it, in the Company's own log, readable only
-- by people who may read that knowledge. The Engine keeps no history of the shared Skill's text; gtmworks's
-- company_audit and company_log are about people and what they changed, so the two versions live beside the log row:
-- company_knowledge_edits is readable by an active Owner, Manager or Contributor (never a Viewer), and older edits have
-- no row, which the Activity log says plainly.
create table public.company_knowledge_edits (
 id bigint generated always as identity primary key,
 audit_id bigint not null unique references public.company_audit(id) on delete cascade,
 company_id uuid not null references public.companies(id) on delete cascade,
 part text not null check (part = any(public.company_knowledge_parts())),
 old_text text not null check (char_length(old_text) <= 20000),
 new_text text not null check (char_length(new_text) <= 20000),
 created_at timestamp with time zone not null default now()
);
create index company_knowledge_edits_company on public.company_knowledge_edits(company_id);
alter table public.company_knowledge_edits enable row level security;
create function public.can_read_knowledge(c uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.members where company_id=c and person_id=auth.uid() and removed_at is null and role in ('owner','manager','contributor'));
$$;
alter function public.can_read_knowledge(uuid) owner to postgres;
revoke all on function public.can_read_knowledge(uuid) from public,anon,service_role;
grant execute on function public.can_read_knowledge(uuid) to authenticated;
create policy company_knowledge_edits_read on public.company_knowledge_edits for select to authenticated using (public.is_member(company_id) and public.can_read_knowledge(company_id));
revoke all on public.company_knowledge_edits from public,anon,authenticated,service_role;
grant select on public.company_knowledge_edits to authenticated;

-- The new form takes both versions (empty text for a cleared page). The previous form stays for callers of the old
-- release and writes the same audit row with no text kept.
create function public.log_company_knowledge(c uuid, part text, cleared boolean, old_text text, new_text text) returns void
language plpgsql security definer set search_path='' as $$
declare audit bigint;
begin
 if not public.can_manage_company(c) then raise exception 'companyKnowledgeNotAllowed' using errcode='42501'; end if;
 if log_company_knowledge.part is null or array_position(public.company_knowledge_parts(),log_company_knowledge.part) is null or cleared is null then raise exception 'companyKnowledgeInvalid' using errcode='22023'; end if;
 if (old_text is null) <> (new_text is null) then raise exception 'companyKnowledgeInvalid' using errcode='22023'; end if;
 if length(coalesce(old_text,'')) > 20000 or length(coalesce(new_text,'')) > 20000 then raise exception 'companyKnowledgeTooLong' using errcode='22023'; end if;
 if public.secret_like(coalesce(new_text,'')) then raise exception 'companyKnowledgeSecret' using errcode='22023'; end if;
 insert into public.company_audit(company_id,actor_id,action,knowledge_part,knowledge_cleared)
  values (c,auth.uid(),'company_knowledge_changed',log_company_knowledge.part,cleared) returning id into audit;
 if old_text is not null then
  insert into public.company_knowledge_edits(audit_id,company_id,part,old_text,new_text)
   values (audit,c,log_company_knowledge.part,old_text,new_text);
 end if;
end $$;
revoke all on function public.log_company_knowledge(uuid,text,boolean,text,text) from public,anon,service_role;
grant execute on function public.log_company_knowledge(uuid,text,boolean,text,text) to authenticated;

create or replace function public.log_company_knowledge(c uuid, part text, cleared boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not public.can_manage_company(c) then raise exception 'companyKnowledgeNotAllowed' using errcode='42501'; end if;
 if log_company_knowledge.part is null or array_position(public.company_knowledge_parts(),log_company_knowledge.part) is null or cleared is null then raise exception 'companyKnowledgeInvalid' using errcode='22023'; end if;
 perform public.log_company_knowledge(c,part,cleared,null::text,null::text);
end $$;
revoke all on function public.log_company_knowledge(uuid,text,boolean) from public,anon,service_role;
grant execute on function public.log_company_knowledge(uuid,text,boolean) to authenticated;
