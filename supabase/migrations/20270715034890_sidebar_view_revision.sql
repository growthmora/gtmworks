-- #3489, #3490: a person's sidebar view (#3426) is kept with a revision, so two browsers of one person never put back
-- each other's older choices, and the database keeps only choices the sidebar knows.
--
-- #3489: each browser read the view once and then kept the whole view on every change, replacing whatever was kept: a
-- change in a tab opened before another browser's save put that browser's older choices back, and could bring back a
-- view another browser's Reset view had removed. Now each row has a revision, raised by every write; the new
-- set_sidebar_view(c, chosen, revision) writes only over the revision the browser built on, and otherwise answers the
-- view kept now, on which the browser makes its change again (app/sidebar-view.tsx). Reset view keeps the row, its view
-- emptied ({} is the default), so its revision goes on rising and a tab that read before it is answered the reset view.
--
-- #3490: set_sidebar_view kept any JSON object, so a Member calling it straight through PostgREST kept keys and lists
-- the sidebar does not know. Now sidebar_views.view is checked against the sidebar's own choices (lib/sidebar.mjs
-- sidebarView): only conversations, projects and sections, each with its known fields and values, and lists of at most
-- 200 strings of 1 to 200 characters. A view may name only some of them: what it leaves out is the default's.
--
-- Only adds (ADR 0023): the previous release calls sidebar_view(c) and set_sidebar_view(c, chosen), which keep their
-- signatures and meaning (sidebar_view still answers null for none kept and after Reset view); its writes raise the
-- revision too, so a tab of this release is told of them. The check is `not valid`: a view kept before it is still
-- read (and every read normalizes it), and the next write of that row is checked.

alter table public.sidebar_views add column revision bigint not null default 0;

-- Whether a view holds only the sidebar's own choices (lib/sidebar.mjs sidebarView): the check on sidebar_views.view.
-- Each test in turn, so a part of the wrong type is refused before it is read as its type.
create function public.sidebar_view_fits(view jsonb) returns boolean
language plpgsql immutable set search_path='' as $$
declare
 fields constant jsonb := '{"conversations":["sort","group","unread","agents"],"projects":["sort","agents","order"],"sections":["order","hidden","folded"]}';
 choices constant jsonb := '{"conversations":{"sort":["activity","created","name"],"group":["day","agent","project","none"]},"projects":{"sort":["activity","name","manual"]}}';
 lists constant jsonb := '{"conversations":{"agents":null},"projects":{"agents":null,"order":null},"sections":{"order":["agents","projects","conversations","addons","more"],"hidden":["agents","projects","conversations","addons","more"],"folded":["agents","projects","conversations"]}}';
 part text; field text; value jsonb; item jsonb;
begin
 if view is null or jsonb_typeof(view)<>'object' then return false; end if;
 for part, value in select * from jsonb_each(view) loop
  if not fields ? part or jsonb_typeof(value)<>'object' then return false; end if;
  for field in select jsonb_object_keys(value) loop
   if not fields->part ? field then return false; end if;
  end loop;
  for field in select jsonb_object_keys(coalesce(choices->part,'{}')) loop
   if value ? field and not choices->part->field @> jsonb_build_array(value->field) then return false; end if;
  end loop;
  if part='conversations' and value ? 'unread' and jsonb_typeof(value->'unread')<>'boolean' then return false; end if;
  for field in select jsonb_object_keys(lists->part) loop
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
revoke all on function public.sidebar_view_fits(jsonb) from public, anon, authenticated, service_role;

alter table public.sidebar_views add constraint sidebar_views_view_fits check (public.sidebar_view_fits(view)) not valid;

-- The previous release's read: unchanged, but a view emptied by Reset view is none kept, as before.
create or replace function public.sidebar_view(c uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select nullif(v.view,'{}') from public.sidebar_views v where v.company_id=c and v.person_id=auth.uid() and public.is_member(c);
$$;

-- The signed-in Member's view in the Company with its revision: {"view": …, "revision": n}, the view {} and the
-- revision 0 when none was ever kept; null for one who is not a Member.
create function public.sidebar_view_kept(c uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select case when auth.uid() is not null and public.is_member(c) then coalesce(
  (select jsonb_build_object('view',v.view,'revision',v.revision) from public.sidebar_views v where v.company_id=c and v.person_id=auth.uid()),
  jsonb_build_object('view','{}'::jsonb,'revision',0)) end;
$$;
revoke all on function public.sidebar_view_kept(uuid) from public, anon, authenticated, service_role;
grant execute on function public.sidebar_view_kept(uuid) to authenticated;

-- The previous release's write: unchanged for it, but every write raises the revision, and Reset view empties the view
-- in place of removing the row, so the revision never starts over.
create or replace function public.set_sidebar_view(c uuid, chosen jsonb) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.is_member(c) then return false; end if;
 insert into public.sidebar_views as v (company_id, person_id, view, revision, changed_at) values (c, auth.uid(), coalesce(chosen,'{}'), 1, now())
  on conflict (person_id, company_id) do update set view=excluded.view, revision=v.revision+1, changed_at=excluded.changed_at;
 return true;
end $$;

-- The signed-in Member keeps their view in the Company over the revision they built it on; null is Reset view. Kept:
-- {"kept": true, "revision": the new one}. Kept since by another browser: {"kept": false, "view": …, "revision": n},
-- the view kept now, and nothing is written. Null for one who is not a Member. Any Member, a Viewer too.
create function public.set_sidebar_view(c uuid, chosen jsonb, revision bigint) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 kept bigint;
begin
 if auth.uid() is null or not public.is_member(c) then return null; end if;
 -- A first write has a row to compare with: none kept is the revision 0.
 insert into public.sidebar_views (company_id, person_id) values (c, auth.uid()) on conflict (person_id, company_id) do nothing;
 -- Two writes over one revision: the row's lock makes the second wait, and it then finds the revision raised.
 update public.sidebar_views v set view=coalesce(chosen,'{}'), revision=v.revision+1, changed_at=now()
  where v.company_id=c and v.person_id=auth.uid() and v.revision=set_sidebar_view.revision
  returning v.revision into kept;
 if kept is not null then return jsonb_build_object('kept',true,'revision',kept); end if;
 return (select jsonb_build_object('kept',false,'view',v.view,'revision',v.revision) from public.sidebar_views v where v.company_id=c and v.person_id=auth.uid());
end $$;
revoke all on function public.set_sidebar_view(uuid,jsonb,bigint) from public, anon, authenticated, service_role;
grant execute on function public.set_sidebar_view(uuid,jsonb,bigint) to authenticated;
