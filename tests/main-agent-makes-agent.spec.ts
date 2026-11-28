import { test, expect, freshSeed, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn, openNavigation } from './sign-in';
import { toolConfig } from '../lib/agent-toolsets.mjs';

// #885 (spec #865): an Owner asks the main Agent for a new Agent in a Conversation and gets it. gtmworks marks the
// Conversation's session as an Owner's for the main Agent's plugin before its Run starts; the main Agent calls the
// plugin's tool, which makes the Agent's profile in the Engine (the wire fake plays it, tests/fake-hermes.mjs
// agentAsks); gtmworks sees the call end in the Run's events, reads the Engine's profiles and adds the Agent it lacks,
// and the page draws it in the sidebar and the Agents list with no reload. The new Agent answers its first message, the
// Activity log names the Owner, and it is shown to Members by the rule that picks their Agents.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const rows=(sql:string)=>{ const read=JSON.parse(query(sql)) as Record<string,unknown>[]|{rows:Record<string,unknown>[]}; return Array.isArray(read)?read:read.rows; };
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const manager='20000000-0000-0000-0000-000000000002';
const profile=`co-${company.replaceAll('-','')}`;
const lead=randomUUID();
const faye=randomUUID();
const asked={name:'SEO',speciality:'Writes the blog for search.',instructions:'You write RS Learning\'s blog for search.'};
let fake:Awaited<ReturnType<typeof laneHermes>>;
const idOf=(made:string)=>made.slice(3).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/,'$1-$2-$3-$4-$5');

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'Lead the team.',provider:'auto',model:'',key:fake.settings.key,config:toolConfig({profile}),credentials:{}});
 // The main Agent's profile holds gtmworks's plugin, loaded (the worker places it on a self-hosted install, #884).
 fake.settings.fileBytes.set(`/opt/data/profiles/${profile}/plugins/gtmworks/dashboard/plugin_api.py`,{body:Buffer.from('# plugin route\n')});
 fake.settings.pluginsLoaded.set(profile,'gtmworks plugin.');
 fake.settings.agentAsks=input=>/an agent for (the )?blog/i.test(input)?asked:null;
 query(`update public.people set language='en' where id in ('${omar}','${manager}')`);
 query(`do $$ begin
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values
   ('${lead}','${company}','${randomUUID()}','Lead','General',true,'${profile}'),
   ('${faye}','${company}','${randomUUID()}','Faye','Writes the posts.',false,'${profile}');
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

const send=async(page:Page,text:string)=>{ const box=page.getByLabel('Message',{exact:true}); await box.fill(text); await box.press('Enter'); };
const tile=(page:Page,name:string)=>page.locator('.sidebar .agent-tile:not(.agent-tile--new)').filter({hasText:name});
let made='';

test('an Owner\'s ask makes an Agent that appears in the sidebar and the Agents list with its Look, with no reload, and answers its first message',async({page})=>{
 test.setTimeout(180000);
 await signIn(page,'omar@example.com',`/c/rs-learning/chat/${lead}`);
 await send(page,'Make me an agent for the blog');
 await expect(page).toHaveURL(/\/c\/rs-learning\/conversations\/[0-9a-f-]{36}$/,{timeout:30000});
 // A mark on the page's own window, which a reload would take away.
 await page.evaluate(()=>{ (window as unknown as {kept?:boolean}).kept=true; });
 await expect(page.locator('.msg[data-author=agent]').last()).toContainText('Reply to: Make me an agent for the blog',{timeout:30000});
 expect(fake.settings.agentsMade).toHaveLength(1);
 made=fake.settings.agentsMade[0];
 const agent=idOf(made);
 // The Engine made it with the instructions it was given.
 expect(fake.settings.profiles.get(made)?.soul).toBe(asked.instructions);
 await openNavigation(page);
 await expect(tile(page,'SEO')).toHaveAccessibleName(/^SEO · (New · )?Writes the blog for search\. · /);
 await expect(page.locator(`.sidebar .agent-tile[data-agent="${agent}"] .face`)).toBeVisible();
 expect(await page.evaluate(()=>(window as unknown as {kept?:boolean}).kept),'the page was never loaded again').toBe(true);
 expect(rows(`select row(a.name,a.speciality,a.requested_by,(select count(*) from public.agent_looks l where l.agent_id=a.id))::text as made from public.hermes_agents a where a.id='${agent}'`)[0]?.made)
  .toBe(`(SEO,"Writes the blog for search.",${omar},1)`);

 await page.goto('/c/rs-learning/settings?section=agents');
 await expect(page.locator(`#sov-ag-${agent}`)).toContainText('SEO');

 // The new Agent answers at once.
 await page.goto(`/c/rs-learning/chat/${agent}`);
 await send(page,'Hello SEO');
 await expect(page.locator('.msg[data-author=agent]').last()).toContainText('Reply to: Hello SEO',{timeout:30000});
 expect(fake.settings.runs.at(-1)?.profile).toBe(made);
});

test('the Activity log says the Owner made the Agent through the main Agent',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/log');
 await expect(page.locator('.log-page')).toContainText('made the agent through the main agent');
 expect(rows(`select row(actor_id,action)::text as line from public.company_log where agent_id='${idOf(made)}'`).map(row=>row.line)).toEqual([`(${omar},agent_made_by_main)`]);
});

test('only the Owner\'s Conversation with the main Agent is marked as an Owner\'s; another Agent\'s ask makes nothing',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',`/c/rs-learning/chat/${faye}`);
 // Faye runs on the main Agent's profile here, so her Run is offered the tool too, and it refuses her session.
 await send(page,'Make me an agent for the blog posts');
 await expect(page.locator('.msg[data-author=agent]').last()).toContainText('Reply to: Make me an agent for the blog posts',{timeout:30000});
 const sessions=rows(`select person_id,agent_id,hermes_session_id from public.conversations where company_id='${company}' and hermes_session_id is not null`);
 const marked=[...(fake.settings.ownerSessions.get(profile)?.keys()??[])];
 expect(marked).toEqual(sessions.filter(row=>row.agent_id===lead).map(row=>row.hermes_session_id));
 expect(marked).not.toContain(sessions.find(row=>row.agent_id===faye)?.hermes_session_id);
 expect(fake.settings.agentsMade,'nothing more was made').toHaveLength(1);
});

test('the new Agent is shown to a Member only once it is picked for them, as any Agent is',async({page})=>{
 await signIn(page,'manager@example.com','/c/rs-learning/home');
 await openNavigation(page);
 await expect(tile(page,'Lead')).toBeVisible();
 await expect(tile(page,'SEO')).toHaveCount(0);
 query(`insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${manager}','${idOf(made)}')`);
 await page.reload();
 await openNavigation(page);
 await expect(tile(page,'SEO')).toBeVisible();
});
