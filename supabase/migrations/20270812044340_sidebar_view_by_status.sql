-- #4434: the side panel's list opens by status, on two lines. A stored view is always written whole, so one on the old
-- default (by day, one line, no second group) cannot be told from a choice: each is moved once, and by day can be chosen
-- again. Any other stored grouping, and every saved view, stays. The revision goes up, so a page left open over the update
-- makes its next change on the moved view instead of putting the old one back (#3489). A view with neither choice stored
-- reads as the default already and is left as it is; so is one so near the most a view may hold (sidebar_views_view_check,
-- 65,536 bytes) that the longer word would not fit, which its person can move themselves.
update public.sidebar_views set
 view=jsonb_set(view,'{conversations}',(view->'conversations')||'{"group":"status","rows":"two"}'::jsonb),
 revision=revision+1
where view->'conversations' ?| array['group','rows']
 and coalesce(view->'conversations'->>'group','day')='day'
 and coalesce(view->'conversations'->>'rows','one')='one'
 and coalesce(view->'conversations'->>'then','none')='none'
 and octet_length(jsonb_set(view,'{conversations}',(view->'conversations')||'{"group":"status","rows":"two"}'::jsonb)::text)<=65536;

-- A Group by Person kept by someone who is no longer an Administrator falls back to the default, which is now by status.
create or replace function public.sidebar_view_kept(c uuid) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
 select case when auth.uid() is not null and public.is_member(c) then coalesce(
  (select jsonb_build_object('view',
    case when public.is_company_owner(c) or not (v.view ? 'conversations') then v.view
     else jsonb_set(v.view,'{conversations}', (
       (v.view->'conversations') - 'everyone' - 'people'
       || case when v.view->'conversations'->>'group'='person' then '{"group":"status"}'::jsonb else '{}'::jsonb end
       || case when (v.view->'conversations') ? 'then' and (
            v.view->'conversations'->>'then'='person'
            or v.view->'conversations'->>'then' = coalesce(case when v.view->'conversations'->>'group'='person' then 'status' else v.view->'conversations'->>'group' end, 'status')
           ) then '{"then":"none"}'::jsonb else '{}'::jsonb end
      ))
    end,'revision',v.revision)
   from public.sidebar_views v where v.company_id=c and v.person_id=auth.uid()),
  jsonb_build_object('view','{}'::jsonb,'revision',0)) end;
$$;
