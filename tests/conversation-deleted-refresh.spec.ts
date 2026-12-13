import { test, expect, laneRunAsync } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #3028 (from PR #2991): a Conversation open in the page is deleted with its Agent, and the sidebar's poll refreshes the page
// onto it (`router.refresh()`, app/sidebar-live.tsx). The page draws Page not found, and nothing reaches the browser as an
// uncaught error, nor the server's log as a `client_error` (React's #441, the server's `notFound()` read back on Next 16).
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';

test('a Conversation deleted with its Agent while open draws Page not found on the next refresh, with no client error',async({page})=>{
 const fake=await laneHermes();
 const [lead,agent,conversation]=[randomUUID(),randomUUID(),randomUUID()]; const session=`gtmworks-${conversation}`;
 const main=`co-${company.replaceAll('-','')}`; const profile=`ag-${agent.replaceAll('-','')}`;
 const path=`/c/rs-learning/conversations/${conversation}`;
 const start=Math.floor(Date.now()/1000)-600;
 for(const name of [main,profile]) fake.settings.profiles.set(name,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 fake.settings.sessions.set(session,{profile,messages:[{role:'user',content:'Plan the launch week',timestamp:start},{role:'assistant',content:'Here is the plan.',finish_reason:'stop',timestamp:start+30}]});
 await laneRunAsync(`do $$ begin
  set local session_replication_role=replica;
  update public.people set language='en' where id='${omar}';
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
   ('${lead}','${company}','${randomUUID()}','Lead',true,'${main}'),('${agent}','${company}','${randomUUID()}','Ads',false,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${main}',true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true;
  insert into public.company_profile_keepers(company_id,agent_id) values ('${company}','${lead}') on conflict (company_id) do update set agent_id=excluded.agent_id;
  insert into public.agent_profiles(agent_id,company_id,tools_confirmed) values ('${agent}','${company}',true);
  insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${agent}','Ads','${session}');
  set local session_replication_role=origin;
 end $$;`);
 const raised:string[]=[]; page.on('pageerror',error=>raised.push(error.message));
 const reported:string[]=[]; page.on('request',request=>{ if(request.url().endsWith('/api/client-errors')&&request.method()==='POST') reported.push(request.postData()??''); });
 try {
  await signIn(page,'omar@example.com',path);
  await expect(page.getByText('Here is the plan.')).toBeVisible({timeout:20000});
  await laneRunAsync(`do $$ begin delete from public.conversations where id='${conversation}'; delete from public.hermes_agents where id='${agent}'; end $$;`);
  // The sidebar's poll (every 5 s) finds the list changed and refreshes the page onto the Conversation that is gone.
  await expect(page.getByRole('heading',{name:'Page not found'})).toBeVisible({timeout:20000});
  // What the refresh raised is raised as it draws; the reports it would send are sent by then.
  await page.waitForLoadState('networkidle');
  expect(raised,'no uncaught error in the page').toEqual([]);
  expect(reported,'no client error sent to the server').toEqual([]);
 } finally {
  await page.goto('about:blank').catch(()=>{});
  await fake.close();
  await laneRunAsync(`do $$ begin delete from public.conversations where id='${conversation}'; delete from public.hermes_agents where id='${agent}'; end $$;`);
 }
});
