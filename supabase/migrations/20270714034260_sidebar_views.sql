-- #3426: each person's own view of the sidebar in a Company, kept on the server so the laptop and the phone show the
-- same: how their Conversations are sorted, grouped and filtered, how their projects are sorted, filtered and ordered by
-- hand, and which sections show, in which order, folded or not (lib/sidebar.mjs sidebarView reads it whole). About
-- people (ADR 0033): a person's own arrangement, which the Engine, keeping no person, has no place for.
--
-- Only adds (ADR 0023): the previous release reads nothing of this table and draws the sidebar's default.

create table public.sidebar_views (
 company_id uuid not null references public.companies(id) on delete cascade,
 person_id uuid not null references public.people(id) on delete cascade,
 view jsonb not null default '{}' check (jsonb_typeof(view) = 'object' and octet_length(view::text) <= 65536),
 changed_at timestamptz not null default now(),
 primary key (person_id, company_id)
);
create index sidebar_views_company on public.sidebar_views (company_id);
comment on table public.sidebar_views is 'Each person''s own view of the sidebar in a Company (#3426): sort, group and filter of their Conversations and projects, and the sections shown, ordered and folded.';

-- Read and written by the two functions below only, each as the signed-in Member for their own row.
alter table public.sidebar_views enable row level security;
revoke all on table public.sidebar_views from anon, authenticated, service_role;

-- The signed-in Member's view in the Company, or null: none kept, or not a Member.
create function public.sidebar_view(c uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select v.view from public.sidebar_views v where v.company_id=c and v.person_id=auth.uid() and public.is_member(c);
$$;
revoke all on function public.sidebar_view(uuid) from public, anon, authenticated, service_role;
grant execute on function public.sidebar_view(uuid) to authenticated;

-- The signed-in Member keeps their view in the Company; null puts the default back (Reset view). Any Member, a Viewer
-- too, since everyone reads the sidebar. False for one who is not a Member of the Company.
create function public.set_sidebar_view(c uuid, chosen jsonb) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.is_member(c) then return false; end if;
 if chosen is null then
  delete from public.sidebar_views where company_id=c and person_id=auth.uid();
 else
  insert into public.sidebar_views(company_id, person_id, view, changed_at) values (c, auth.uid(), chosen, now())
   on conflict (person_id, company_id) do update set view=excluded.view, changed_at=excluded.changed_at;
 end if;
 return true;
end $$;
revoke all on function public.set_sidebar_view(uuid,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.set_sidebar_view(uuid,jsonb) to authenticated;
