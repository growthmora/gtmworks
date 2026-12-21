-- #3910: the Conversations panel groups a second time (Then by) and folds each inner group, so the sidebar view keeps
-- Then by and the folded inner groups. Only the Conversations' choices change; the rest of sidebar_view_fits stays as
-- #3908 left it. A non-Administrator's read still drops Group by Person and now drops Then by Person too, and a Then by
-- that would match the Group it became.

create or replace function public.sidebar_view_fits(view jsonb) returns boolean
language plpgsql immutable set search_path='' as $$
declare
 fields constant jsonb := '{"conversations":["sort","group","rows","unread","agents","everyone","people","labels","then","folded"],"projects":["sort","agents","order"],"sections":["order","hidden","folded"]}';
 choices constant jsonb := '{"conversations":{"sort":["activity","created","name"],"group":["day","status","agent","person","project","none"],"rows":["one","two"]},"projects":{"sort":["activity","name","manual"]}}';
 extra_groups constant jsonb := '["label"]';
 lists constant jsonb := '{"conversations":{"agents":null,"people":null},"projects":{"agents":null,"order":null},"sections":{"order":["agents","projects","conversations","addons","more"],"hidden":["agents","projects","conversations","addons","more"],"folded":["agents","projects","conversations"]}}';
 extra_lists constant jsonb := '{"conversations":{"labels":null}}';
 then_lists constant jsonb := '{"conversations":{"folded":null}}';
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
  if part='conversations' and value ? 'then' and not ((coalesce(choices->'conversations'->'group','[]'::jsonb) || extra_groups) @> jsonb_build_array(value->'then')) then return false; end if;
  if part='conversations' and value ? 'unread' and jsonb_typeof(value->'unread')<>'boolean' then return false; end if;
  if part='conversations' and value ? 'everyone' and jsonb_typeof(value->'everyone')<>'boolean' then return false; end if;
  for field in select jsonb_object_keys(coalesce(lists->part,'{}'::jsonb) || coalesce(extra_lists->part,'{}'::jsonb) || coalesce(then_lists->part,'{}'::jsonb)) loop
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

-- The signed-in Member's view in the Company with its revision; a non-Administrator reads Group by Person as By day,
-- the People filter dropped, Then by Person dropped, and a Then by matching the Group it became as None.
create or replace function public.sidebar_view_kept(c uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select case when auth.uid() is not null and public.is_member(c) then coalesce(
  (select jsonb_build_object('view',
    case when public.is_company_owner(c) or not (v.view ? 'conversations') then v.view
     else jsonb_set(v.view,'{conversations}', (
       (v.view->'conversations') - 'everyone' - 'people'
       || case when v.view->'conversations'->>'group'='person' then '{"group":"day"}'::jsonb else '{}'::jsonb end
       || case when (v.view->'conversations') ? 'then' and (
            v.view->'conversations'->>'then'='person'
            or v.view->'conversations'->>'then' = coalesce(case when v.view->'conversations'->>'group'='person' then 'day' else v.view->'conversations'->>'group' end, 'day')
           ) then '{"then":"none"}'::jsonb else '{}'::jsonb end
      ))
    end,'revision',v.revision)
   from public.sidebar_views v where v.company_id=c and v.person_id=auth.uid()),
  jsonb_build_object('view','{}'::jsonb,'revision',0)) end;
$$;
