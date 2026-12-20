-- Optional data for representative design comparisons (design/COMPARE.md, "Representative captures"): the
-- reference's five Agents in RS Learning, Lead the main one, and which Agents each Member sees. No chat is seeded:
-- a Conversation's messages are its Engine session's (ADR 0033), and the comparison tool runs no Engine, so a chat
-- screen is set up by hand against an Engine that holds the session instead.
-- The old board's Cards and their files left with its tables (#1296). Nothing applies it automatically; load it by hand
-- into a throwaway local database only. Fixed ids (scripts/design-compare-lib.mjs, fixture); running it again adds nothing.
-- The connections point nowhere and hold no key: they are never called.
begin;

-- Refuse every database but the seeded local one: it must hold the seed's Omar and its RS Learning, by their fixed ids,
-- which no real installation has. The whole file is one transaction, so a refusal writes nothing.
do $$ begin
 if not exists(select 1 from auth.users where id='20000000-0000-0000-0000-000000000001' and email='omar@example.com')
  or not exists(select 1 from public.companies where id='10000000-0000-0000-0000-000000000001' and slug='rs-learning') then
  raise exception 'design-compare fixture: only for the seeded local database (supabase/seed.sql)';
 end if;
end $$;

-- Lead is the main Agent unless the company already has one. Lead made Ads for Omar. SEO & Content is made from the
-- ready-made SEO content writer (#170).
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,created_at,requested_by,apps,requester_opened_at,template,profile)
select ('61000000-0000-0000-0000-00000000000'||x.n)::uuid,'10000000-0000-0000-0000-000000000001',('60000000-0000-0000-0000-00000000000'||x.n)::uuid,
 x.name,x.n=1 and not exists(select 1 from public.hermes_agents where company_id='10000000-0000-0000-0000-000000000001' and is_default),
 x.made,case when x.made is not null then '20000000-0000-0000-0000-000000000001'::uuid end,x.apps,x.made+interval '2 minutes',x.template,'compare-'||x.n
from (values (1,'Lead',null::timestamptz,null::text[],null::text),(2,'Ads','2026-10-10T11:03:00Z',array['Meta Ads','Google Ads','GA4'],null),
 (3,'SEO & Content',null,null,'writer'),(4,'Analyst',null,null,null),(5,'Critic',null,null,null)) x(n,name,made,apps,template)
on conflict (id) do nothing;

-- Which Agents each Member sees (#15), as in the reference's ACCESS: the Manager every Agent, the first Contributor Ads
-- and Analyst, the Viewer SEO & Content, Analyst and Critic.
insert into public.member_agent_access(company_id,person_id,agent_id)
select '10000000-0000-0000-0000-000000000001',('20000000-0000-0000-0000-00000000000'||x.person)::uuid,('61000000-0000-0000-0000-00000000000'||x.n)::uuid
from (values (2,2),(2,3),(2,4),(2,5),(3,2),(3,4),(4,3),(4,4),(4,5)) x(person,n)
on conflict do nothing;

-- A board and an openable card at stable addresses for the two layout captures.
insert into plan_board.boards(id,company_id,name,made_by,visibility)
values ('61000000-0000-0000-0000-000000000011','10000000-0000-0000-0000-000000000001',
 'Content plan','20000000-0000-0000-0000-000000000001','company')
on conflict (id) do nothing;

insert into plan_board.lists(id,company_id,board_id,name,position,created_by)
select '61000000-0000-0000-0000-000000000012',company_id,id,'Brief & Copy',1024,made_by
from plan_board.boards where id='61000000-0000-0000-0000-000000000011'
on conflict (id) do nothing;

insert into plan_board.cards(id,company_id,board_id,list_id,name,position,created_by)
select '61000000-0000-0000-0000-000000000013',company_id,board_id,id,'Launch brief',1024,created_by
from plan_board.lists where id='61000000-0000-0000-0000-000000000012'
on conflict (id) do nothing;

commit;
