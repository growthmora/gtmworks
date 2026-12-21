-- #3904: an Administrator's Conversations panel filters by People (Me, Everyone or chosen people) and groups by Person.
-- The sidebar view keeps those choices on the server with the rest (#3426), so the database check accepts them; a
-- non-Administrator's stored person choice is dropped when read (sidebar_view_kept), so a demoted Administrator's old
-- choice no longer changes their list. Only the sidebar's own choices fit; the rest is unchanged.

create or replace function public.sidebar_view_fits(view jsonb) returns boolean
language plpgsql immutable set search_path='' as $$
declare
 fields constant jsonb := '{"conversations":["sort","group","unread","agents","everyone","people"],"projects":["sort","agents","order"],"sections":["order","hidden","folded"]}';
 choices constant jsonb := '{"conversations":{"sort":["activity","created","name"],"group":["day","agent","person","project","none"]},"projects":{"sort":["activity","name","manual"]}}';
 lists constant jsonb := '{"conversations":{"agents":null,"people":null},"projects":{"agents":null,"order":null},"sections":{"order":["agents","projects","conversations","addons","more"],"hidden":["agents","projects","conversations","addons","more"],"folded":["agents","projects","conversations"]}}';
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
  if part='conversations' and value ? 'everyone' and jsonb_typeof(value->'everyone')<>'boolean' then return false; end if;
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

-- The signed-in Member's view in the Company with its revision: {"view": …, "revision": n}, the view {} and the
-- revision 0 when none was ever kept; null for one who is not a Member. For a non-Administrator the People choice and
-- Group by Person are dropped from what is read (#3904).
create or replace function public.sidebar_view_kept(c uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select case when auth.uid() is not null and public.is_member(c) then coalesce(
  (select jsonb_build_object('view',
    case when public.is_company_owner(c) or not (v.view ? 'conversations') then v.view
     else jsonb_set(v.view,'{conversations}',((v.view->'conversations') - 'everyone' - 'people')
      || case when v.view->'conversations'->>'group'='person' then '{"group":"day"}'::jsonb else '{}'::jsonb end)
    end,'revision',v.revision)
   from public.sidebar_views v where v.company_id=c and v.person_id=auth.uid()),
  jsonb_build_object('view','{}'::jsonb,'revision',0)) end;
$$;
