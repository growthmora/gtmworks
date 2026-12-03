begin;
create extension if not exists pgtap with schema extensions;
select plan(8);
-- The old board's part of this test left with its tables (#1296).
-- #476 (decision 0057 point 8): in a channel, any Agent of the channel hands a job to any other Agent of the Company, in
-- the channel or not. RS Learning has three Agents: Lead (the main one, on the Company's profile), Ads and Writer (each on
-- its own). The "launch" team channel holds the Manager (2), the Contributor (3) and the Viewer (4), not the Owner (1)
-- nor Member 5, and Writer alone of the Agents. Aleem has an Agent of its own, Critic, which is never a target here.
insert into public.agent_profiles(agent_id,company_id,tools_confirmed,skills_shared) values
 ('a4760000-0000-0000-0000-000000000012','10000000-0000-0000-0000-000000000001',true,true),
 ('a4760000-0000-0000-0000-000000000013','10000000-0000-0000-0000-000000000001',true,true),
 ('a4760000-0000-0000-0000-000000000031','10000000-0000-0000-0000-000000000003',true,true);
insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile,instructions) values('a4760000-0000-0000-0000-000000000011','10000000-0000-0000-0000-000000000001','f4760000-0000-0000-0000-000000000011','Lead','Runs the team',true,'co-10000000000000000000000000000001','Lead the team.'),
 ('a4760000-0000-0000-0000-000000000012','10000000-0000-0000-0000-000000000001','f4760000-0000-0000-0000-000000000012','Ads','Meta ads and their numbers',false,'ag-a4760000000000000000000000000012','Run the Meta ads.'),
 ('a4760000-0000-0000-0000-000000000013','10000000-0000-0000-0000-000000000001','f4760000-0000-0000-0000-000000000013','Writer','Posts and articles',false,'ag-a4760000000000000000000000000013','Write the posts.'),
 ('a4760000-0000-0000-0000-000000000031','10000000-0000-0000-0000-000000000003','f4760000-0000-0000-0000-000000000031','Critic','Reviews',false,'ag-a4760000000000000000000000000031','Review.');
insert into public.company_profiles(company_id,profile,skills_shared,tools_confirmed) values
 ('10000000-0000-0000-0000-000000000001','co-10000000000000000000000000000001',true,true);
insert into public.channels(id,company_id,kind,name,created_by,create_key) values
 ('c4760000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','team','launch','20000000-0000-0000-0000-000000000002','e4760000-0000-0000-0000-000000000001');
insert into public.channel_people(channel_id,company_id,person_id,added_by) values
 ('c4760000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000002'),
 ('c4760000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000002'),
 ('c4760000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000004','20000000-0000-0000-0000-000000000002');
insert into public.channel_agents(channel_id,company_id,agent_id,added_by) values
 ('c4760000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','a4760000-0000-0000-0000-000000000013','20000000-0000-0000-0000-000000000002');
-- The channel's members were given Writer, the channel's Agent, as a team working with it is; none of them sees Ads.
insert into public.member_agent_access(company_id,person_id,agent_id) values
 ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','a4760000-0000-0000-0000-000000000013'),
 ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','a4760000-0000-0000-0000-000000000013'),
 ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000004','a4760000-0000-0000-0000-000000000013');

-- The Contributor's and the Viewer's messages to Writer, each with its Run.
insert into public.channel_messages(company_id,channel_id,author,person_id,author_name,body,send_key) values
 ('10000000-0000-0000-0000-000000000001','c4760000-0000-0000-0000-000000000001','person','20000000-0000-0000-0000-000000000003','مراجع','@Writer write the launch post',gen_random_uuid()),
 ('10000000-0000-0000-0000-000000000001','c4760000-0000-0000-0000-000000000001','person','20000000-0000-0000-0000-000000000004','مشاهد','@Writer write it all',gen_random_uuid());
select set_config('test.writer',(select id::text from public.channel_messages where body='@Writer write the launch post'),true);
select set_config('test.viewer',(select id::text from public.channel_messages where body='@Writer write it all'),true);
insert into public.channel_runs(message_id,ordinal,company_id,channel_id,agent_id,agent_name,session,input,run_id,profile,attempts,attempted_at)
 select id,1,'10000000-0000-0000-0000-000000000001','c4760000-0000-0000-0000-000000000001','a4760000-0000-0000-0000-000000000013','Writer',gen_random_uuid(),body,
  case when body='@Writer write the launch post' then 'run-writer' else 'run-viewer' end,'ag-a4760000000000000000000000000013',1,now()
 from public.channel_messages where channel_id='c4760000-0000-0000-0000-000000000001';

-- Who may hand over: a writer of the channel talking to its Agent, not only the main one.
select is(public.channel_can_hand_over('c4760000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','a4760000-0000-0000-0000-000000000013'),true,'a Contributor of the channel talking to Writer, not the main Agent, may hand over');
select is(public.channel_can_hand_over('c4760000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000004','a4760000-0000-0000-0000-000000000013'),false,'a Viewer may not');
select is(public.channel_can_hand_over('c4760000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','a4760000-0000-0000-0000-000000000013'),false,'nor the Owner, who is not in the channel');

-- The tool's targets for Writer's Run: the Company's other two Agents with their jobs, though neither is in the channel.
select is((select string_agg(name||': '||job,' | ') from public.channel_handover_targets(current_setting('test.writer')::bigint)),
 'Ads: Meta ads and their numbers | Lead: Runs the team','Writer''s Run is told the Company''s other Agents, outside the channel, with their jobs, never itself nor another Company''s');
select is(public.channel_handover_agents(current_setting('test.writer')::bigint),array['Ads','Lead'],'and the previous app version''s list names the same');
select is((select count(*)::int from public.channel_handover_targets(current_setting('test.viewer')::bigint)),0,'a Viewer''s Run is told none');
set local role service_role;
select ok(public.pin_channel_run(current_setting('test.writer')::bigint,
 '{"show_draft":"{\"name\":\"show_draft\"}","hand_to_agent":"{\"name\":\"hand_to_agent\"}"}'::jsonb)->>'tools' like '%"hand_to_agent"%','Writer''s channel Run is offered the handover, pinned with it');
reset role;

-- Grants: the target list is the worker's alone.
select is(has_function_privilege('service_role','public.channel_handover_targets(bigint)','execute')
 and not has_function_privilege('authenticated','public.channel_handover_targets(bigint)','execute')
 and not has_function_privilege('anon','public.channel_handover_targets(bigint)','execute'),true,'the target list is the service role''s alone');
select * from finish();
rollback;
