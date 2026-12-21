-- #3906: the Conversations panel's rows can be one line or two, so the sidebar view accepts Rows one or two.
-- Only the Conversations' fields and choices change; the rest of sidebar_view_fits stays as #3905 left it.

create or replace function public.sidebar_view_fits(view jsonb) returns boolean
language plpgsql immutable set search_path='' as $$
declare
 fields constant jsonb := '{"conversations":["sort","group","rows","unread","agents","everyone","people"],"projects":["sort","agents","order"],"sections":["order","hidden","folded"]}';
 choices constant jsonb := '{"conversations":{"sort":["activity","created","name"],"group":["day","status","agent","person","project","none"],"rows":["one","two"]},"projects":{"sort":["activity","name","manual"]}}';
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
