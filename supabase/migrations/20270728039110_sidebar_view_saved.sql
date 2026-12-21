-- #3911: the Conversations panel's saved views. About people (ADR 0033): a person's own arrangement of their list, per
-- Company, kept in public.sidebar_views with the rest of their view (#3426), at most 20, each holding a name and the
-- Conversations choices it was saved with. sidebar_view_fits accepts them and keeps #3910's Then by and folded inner
-- groups; the rest of the function stays as #3910 left it.

create or replace function public.sidebar_view_fits(view jsonb) returns boolean
language plpgsql immutable set search_path='' as $$
declare
 fields constant jsonb := '{"conversations":["sort","group","rows","unread","agents","everyone","people","labels","then","folded"],"projects":["sort","agents","order"],"sections":["order","hidden","folded"]}';
 saved_fields constant jsonb := '["sort","group","then","rows","unread","agents","everyone","people","labels"]';
 choices constant jsonb := '{"conversations":{"sort":["activity","created","name"],"group":["day","status","agent","person","project","none"],"rows":["one","two"]},"projects":{"sort":["activity","name","manual"]}}';
 extra_groups constant jsonb := '["label"]';
 lists constant jsonb := '{"conversations":{"agents":null,"people":null},"projects":{"agents":null,"order":null},"sections":{"order":["agents","projects","conversations","addons","more"],"hidden":["agents","projects","conversations","addons","more"],"folded":["agents","projects","conversations"]}}';
 extra_lists constant jsonb := '{"conversations":{"labels":null}}';
 then_lists constant jsonb := '{"conversations":{"folded":null}}';
 part text; field text; value jsonb; item jsonb; entry jsonb; saved jsonb;
begin
 if view is null or jsonb_typeof(view)<>'object' then return false; end if;
 for part, value in select * from jsonb_each(view) loop
  if part='saved' then
   if jsonb_typeof(value)<>'array' or jsonb_array_length(value)>20 then return false; end if;
   for entry in select jsonb_array_elements(value) loop
    if jsonb_typeof(entry)<>'object' or entry - 'id' - 'name' - 'conversations' <> '{}'::jsonb then return false; end if;
    if jsonb_typeof(entry->'id')<>'string' or char_length(entry->>'id') not between 1 and 100 then return false; end if;
    if jsonb_typeof(entry->'name')<>'string' or char_length(entry->>'name') not between 1 and 60 then return false; end if;
    saved:=entry->'conversations';
    if saved is null or jsonb_typeof(saved)<>'object' then return false; end if;
    for field in select jsonb_object_keys(saved) loop
     if not saved_fields ? field then return false; end if;
    end loop;
    for field in select jsonb_object_keys(coalesce(choices->'conversations','{}')) loop
     if saved ? field and not (case when field='group' then (choices->'conversations'->field) || extra_groups else choices->'conversations'->field end) @> jsonb_build_array(saved->field) then return false; end if;
    end loop;
    if saved ? 'then' and not ((coalesce(choices->'conversations'->'group','[]'::jsonb) || extra_groups) @> jsonb_build_array(saved->'then')) then return false; end if;
    if saved ? 'unread' and jsonb_typeof(saved->'unread')<>'boolean' then return false; end if;
    if saved ? 'everyone' and jsonb_typeof(saved->'everyone')<>'boolean' then return false; end if;
    for field in select jsonb_object_keys(coalesce(lists->'conversations','{}'::jsonb) || coalesce(extra_lists->'conversations','{}'::jsonb)) loop
     continue when not saved ? field;
     if jsonb_typeof(saved->field)<>'array' or jsonb_array_length(saved->field)>200 then return false; end if;
     for item in select jsonb_array_elements(saved->field) loop
      if jsonb_typeof(item)<>'string' or char_length(item#>>'{}') not between 1 and 200 then return false; end if;
     end loop;
    end loop;
   end loop;
   continue;
  end if;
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
