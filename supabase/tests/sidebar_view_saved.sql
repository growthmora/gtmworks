begin;
create extension if not exists pgtap with schema extensions;
select plan(6);
-- #3911: the sidebar view accepts up to 20 saved Conversations views, each with a name and the Conversations choices
-- it was saved with; a malformed saved entry, more than 20 or an unknown choice is refused.

select ok(public.sidebar_view_fits('{"saved":[{"id":"v1","name":"Inbox","conversations":{"sort":"name","group":"status","rows":"two","unread":true,"agents":["a"],"everyone":true,"people":[],"labels":["l"]}}]}'::jsonb),'a saved view holds every Conversations choice');
select ok(public.sidebar_view_fits('{"saved":[]}'::jsonb),'no saved views fits too');
select ok(not public.sidebar_view_fits('{"saved":[{"id":"v1","name":"","conversations":{}}]}'::jsonb),'a saved view needs a name');
select ok(not public.sidebar_view_fits('{"saved":[{"id":"v1","name":"Bad","conversations":{"sort":"bogus"}}]}'::jsonb),'an unknown sort is refused');
select ok(not public.sidebar_view_fits('{"saved":[{"id":"v1","name":"Bad","conversations":{},"extra":true}]}'::jsonb),'an unknown saved field is refused');
select ok(not public.sidebar_view_fits(jsonb_build_object('saved',(select jsonb_agg(jsonb_build_object('id','v'||n,'name','View '||n,'conversations','{}'::jsonb)) from generate_series(1,21) n))),'at most 20 saved views');
reset role; select * from finish();
rollback;
