import { test, expect, laneRunAsync, laneRowsAsync } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { signIn } from './sign-in';
import { laneHermes } from './lane-hermes';

// An Agent's Learning tab around its Skills (#3707 slice 2; design-reference-layout/app/agent-memory.js): what it learned
// and when, teaching it through a chat's own commands, its Skill bundles and the curator that tidies its Skills, the
// Engine's own (docs/engine-probes/memory-learning.md). An Administrator or a Manager pauses, resumes and runs the curator,
// as /curator in a chat allows a Manager (#3736), each act one Company log row; a Viewer reads it all and is offered
// nothing that teaches or changes the Agent.
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const manager='20000000-0000-0000-0000-000000000002';
const viewer='20000000-0000-0000-0000-000000000004';

let fake:Awaited<ReturnType<typeof laneHermes>>;
test.beforeEach(async()=>{ fake=await laneHermes(); });
test.afterEach(async()=>{ await fake?.close(); });

async function scout() {
 const id=randomUUID(); const profile=`ag-${id.replaceAll('-','')}`;
 await laneRunAsync(`do $$ begin
  insert into public.agent_profiles(agent_id,company_id) values ('${id}','${company}');
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${id}','${company}','${randomUUID()}','Scout',false,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','co-'||replace('${company}','-',''),true)
   on conflict (company_id) do update set tools_confirmed=true,tools_pending=false;
 end $$;`);
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{},display_name:'Scout'});
 // What the Engine says it learned, and when (epoch seconds): a Skill it made, a note, and one about a person.
 fake.settings.learnedSkills.set(profile,new Set(['weekly-report']));
 fake.settings.memory.set(profile,{memory:['Drafts go to Mona by 4 PM.'],profile:['Karim prefers short replies.']});
 fake.settings.learnedAt.set(`${profile}:weekly-report`,Date.UTC(2026,10,2,9)/1000);
 fake.settings.learnedAt.set(`${profile}:memory:memory:0`,Date.UTC(2026,11,1,9)/1000);
 return {id,profile};
}
// The curator's acts in the Company log, oldest first, with who made them (#3736).
const logged=async(agent:string)=>(await laneRowsAsync<{action:string,actor:string}>(`select action,actor_id::text as actor from public.company_log where company_id='${company}' and agent_id='${agent}' and action like 'curator_%' order by created_at,id`));

test('an Administrator reads what an Agent learned, teaches it through a chat, and pauses, resumes and runs its curator',async({page})=>{
 const {id,profile}=await scout();
 try {
  await signIn(page,'omar@example.com',`/c/rs-learning/agents/${id}/learning`);
  const panel=page.getByRole('tabpanel',{name:'Learning'});
  // Newest first, a step with no time last.
  const journey=panel.getByRole('list',{name:'What it learned, and when'}).getByRole('listitem');
  await expect(journey).toHaveCount(3);
  await expect(journey.nth(0)).toContainText('Saved a note · Dec 1, 2026');
  await expect(journey.nth(0)).toContainText('Drafts go to Mona by 4 PM.');
  await expect(journey.nth(1)).toContainText('Made a Skill on its own · Nov 2, 2026');
  await expect(journey.nth(2)).toContainText('Noted about a person');

  // /refine needs a chat to review: none yet, then the person's own last chat with the Agent.
  await expect(panel.getByRole('button',{name:'Open my last chat'})).toBeDisabled();
  const chat=randomUUID();
  await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,last_message_at) values ('${chat}','${company}','${omar}','${id}','Scout',now())`);
  await page.reload();
  await expect(panel.getByRole('link',{name:'Open my last chat'})).toHaveAttribute('href',`/c/rs-learning/conversations/${chat}?say=refine`);
  await expect(panel.getByRole('link',{name:'List Scout’s bundles in a chat'})).toHaveAttribute('href',`/c/rs-learning/chat/${id}?say=bundles`);
  // /refine is written in that chat's box, and the address loses it.
  await panel.getByRole('link',{name:'Open my last chat'}).click();
  await expect(page).toHaveURL(new RegExp(`/c/rs-learning/conversations/${chat}$`));
  await expect(page.getByRole('textbox',{name:'Message'})).toHaveValue('/refine');
  await page.goto(`/c/rs-learning/agents/${id}/learning`);
  // /learn opens a new chat with the command in its box, for the person to send.
  const make=panel.getByRole('button',{name:'Make the Skill'});
  await expect(make).toBeDisabled();
  await panel.getByLabel('Make a Skill from').fill('https://example.com/style-guide');
  await make.click();
  await expect(page).toHaveURL(new RegExp(`/c/rs-learning/chat/${id}$`));
  await expect(page.getByRole('textbox',{name:'Message'})).toHaveValue('/learn https://example.com/style-guide');
  expect(fake.settings.runs.length).toBe(0);

  // The curator: the Engine's own state and thresholds.
  await page.goto(`/c/rs-learning/agents/${id}/learning`);
  const curator=panel.getByRole('region',{name:'Tidying Skills'});
  await expect(curator.getByRole('definition').first()).toHaveText('On');
  await expect(curator).toContainText('Every 7 days, when the Agent is idle');
  await expect(curator).toContainText('Not yet');
  await expect(curator).toContainText('Stale after 14 days, archived after 30');
  await curator.getByRole('button',{name:'Pause'}).click();
  await expect(curator.getByRole('button',{name:'Resume'})).toBeVisible();
  await expect(curator.getByRole('definition').first()).toHaveText('Paused');
  expect(fake.settings.curator.get(profile)?.paused).toBe(true);
  await curator.getByRole('button',{name:'Resume'}).click();
  await expect(curator.getByRole('button',{name:'Pause'})).toBeVisible();
  expect(fake.settings.curator.get(profile)?.paused).toBe(false);
  await curator.getByRole('button',{name:'Run now'}).click();
  await expect(page.getByText('Tidying Skills started.',{exact:false})).toBeVisible();
  await expect(curator).not.toContainText('Not yet');
  // Each act is one row of the Company log.
  await expect.poll(()=>logged(id)).toEqual(['curator_paused','curator_resumed','curator_run'].map(action=>({action,actor:omar})));
 } finally { await laneRunAsync(`delete from public.hermes_agents where id='${id}'`); }
});

// #3736: the same person who may pause the curator with /curator in a chat may do it from the tab.
test('a Manager pauses, resumes and runs an Agent\'s curator from its Learning tab, each act one Company log row',async({page})=>{
 const {id,profile}=await scout();
 await laneRunAsync(`insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${manager}','${id}')`);
 try {
  await signIn(page,'manager@example.com',`/c/rs-learning/agents/${id}/learning`);
  const curator=page.getByRole('tabpanel',{name:'Learning'}).getByRole('region',{name:'Tidying Skills'});
  await expect(curator.getByText('Only a Manager or an Administrator pauses or runs it.')).toHaveCount(0);
  await curator.getByRole('button',{name:'Pause'}).click();
  await expect(curator.getByRole('definition').first()).toHaveText('Paused');
  expect(fake.settings.curator.get(profile)?.paused).toBe(true);
  await curator.getByRole('button',{name:'Resume'}).click();
  await expect(curator.getByRole('definition').first()).toHaveText('On');
  expect(fake.settings.curator.get(profile)?.paused).toBe(false);
  await curator.getByRole('button',{name:'Run now'}).click();
  await expect(page.getByText('Tidying Skills started.',{exact:false})).toBeVisible();
  // A resume of a curator already running asks the Engine nothing and logs nothing.
  const resumed=await page.request.post('/api/agent-learning',{data:{company,agent:id,action:'resume'},headers:{'Content-Type':'application/json',Origin:new URL(page.url()).origin}});
  expect(await resumed.json()).toEqual({state:'resumed'});
  await expect.poll(()=>logged(id)).toEqual(['curator_paused','curator_resumed','curator_run'].map(action=>({action,actor:manager})));
  // The Activity log says what the Manager did.
  await page.goto('/c/rs-learning/log');
  await expect(page.getByText(/paused Tidying Skills for Scout/).first()).toBeVisible();
 } finally {
  await laneRunAsync(`delete from public.member_agent_access where person_id='${manager}' and agent_id='${id}'`);
  await laneRunAsync(`delete from public.hermes_agents where id='${id}'`);
 }
});

test('a Viewer reads what an Agent learned and its curator, and is offered nothing that teaches or changes it',async({page})=>{
 const {id,profile}=await scout();
 await laneRunAsync(`insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${viewer}','${id}')`);
 try {
  await signIn(page,'viewer@example.com',`/c/rs-learning/agents/${id}/learning`);
  const panel=page.getByRole('tabpanel',{name:'Learning'});
  await expect(panel.getByRole('list',{name:'What it learned, and when'}).getByRole('listitem')).toHaveCount(3);
  await expect(panel.getByRole('heading',{name:'Teach it now'})).toHaveCount(0);
  await expect(panel.getByRole('heading',{name:'Skill bundles'})).toHaveCount(0);
  const curator=panel.getByRole('region',{name:'Tidying Skills'});
  await expect(curator.getByRole('button',{name:'Pause'})).toBeDisabled();
  await expect(curator.getByRole('button',{name:'Run now'})).toBeDisabled();
  await expect(curator.getByText('Only a Manager or an Administrator pauses or runs it.')).toBeVisible();
  // Asked directly, the server refuses, and the Engine's curator is not changed.
  for(const action of ['pause','run']) {
   const answer=await page.request.post('/api/agent-learning',{data:{company,agent:id,action},headers:{'Content-Type':'application/json',Origin:new URL(page.url()).origin}});
   expect(answer.status(),action).toBe(403);
  }
  expect(fake.settings.curator.get(profile)?.paused??false).toBe(false);
  expect(fake.settings.managementRequests.some(request=>request.method==='POST'&&request.path?.startsWith('/api/curator/run'))).toBe(false);
 } finally {
  await laneRunAsync(`delete from public.member_agent_access where person_id='${viewer}' and agent_id='${id}'`);
  await laneRunAsync(`delete from public.hermes_agents where id='${id}'`);
 }
});
