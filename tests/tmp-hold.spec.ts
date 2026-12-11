import { test, expect, freshSeed, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { appOrigin } from './lane.mjs';
import { appByKey, appConfig } from '../lib/app-catalogue.mjs';

// #158, the "+" menu's Connect apps, and #1095: no Role is offered a model for a Conversation any more, and a Conversation
// that held one of its own runs on its Agent's model. RS Learning, worked as a team, runs on its own profile in a fake
// Engine whose Turns answer as the pinned release's do (#1511); Lead, its main Agent, keeps that profile, signed in to Anthropic with
// an OpenRouter key, and one app (Klaviyo) connected. No Role has New channel since Channels were switched off (#922);
// Connect apps counts the connected apps and opens the apps sheet over the page (#202).
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const rows=(sql:string)=>{ const out=JSON.parse(query(sql)); return (Array.isArray(out)?out:out.rows) as Record<string,unknown>[]; };
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const manager='20000000-0000-0000-0000-000000000002';
const contributor='20000000-0000-0000-0000-000000000003';
const profile=`co-${company.replaceAll('-','')}`;
const lead=randomUUID();
const inUse=randomUUID();
// The management listener is on port 9119 beside the Engine's address, as in the install, on a loopback address of
// this file's own on each lane.
let fake:Awaited<ReturnType<typeof fakeHermes>>;

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({browser},testInfo)=>{
 // A retry starts from the seed again: Lead and its Connection below are inserted once per run of this file.
 freshSeed(testInfo);
 fake=await laneHermes();
 const klaviyo={url:'https://mcp.klaviyo.example/mcp',auth:'oauth',...appConfig(appByKey('klaviyo')!,`${appOrigin}/api/apps/callback/klaviyo`).mcp_servers.klaviyo};
 fake.settings.profiles.set(profile,{soul:'',provider:'anthropic',model:'claude-opus-4-6',key:fake.settings.key,config:{mcp_servers:{klaviyo}},credentials:{anthropic:'signed-in'},env:{OPENROUTER_API_KEY:'set'}} as never);
 // The Company holds the OpenRouter key in its shared space too, as a key set writes it, so it is one of the Company's
 // Providers and its models are offered (#620).
 fake.settings.profiles.set(`cs-${company.replaceAll('-','')}`,{soul:'',provider:'openrouter',model:'openai/gpt-5.5',key:fake.settings.key,config:{},credentials:{},env:{OPENROUTER_API_KEY:'set'}} as never);
 fake.settings.appTokens.add(`${profile}:klaviyo`);
 fake.settings.sessions.set(`gtmworks-${inUse}`,{profile,messages:[{role:'user',content:'Plan the week',timestamp:1},{role:'assistant',content:'Reply to: Plan the week',timestamp:2}]});
 query(`update public.people set language='en' where id in ('${omar}','${manager}','${contributor}')`);
 query(`update public.companies set work_mode='team' where id='${company}'`);
 const page=await browser.newPage();
 try {
  await signIn(page,'omar@example.com','/c/rs-learning/home');
  const connection=randomUUID();
  query(`do $$ begin
   insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values ('${lead}','${company}','${connection}','Lead','General',true,'${profile}');
   -- Its profile already shares the Company's Skills folder, so a Run does not wait for that (the shared space below).
   insert into public.company_profiles(company_id,profile,tools_confirmed,skills_shared) select id,'${profile}',true,true from public.companies where id='${company}'
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false,skills_shared=true;
   -- The Company's shared space, where its keys are written, so the OpenRouter key is one of its Providers (#620).
   insert into public.company_shared_spaces(company_id,folder) values ('${company}','/opt/data/profiles/cs-${company.replaceAll('-','')}/skills') on conflict do nothing;
   insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${manager}','${lead}'),('${company}','${contributor}','${lead}');
   -- The Company is in use (a Manager wrote to Lead), so Lead's chat is the empty chat these tests open, not the
   -- first Conversation Lead opens on a new Company (#434).
   insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${inUse}','${company}','${manager}','${lead}','Lead','gtmworks-${inUse}');
  end $$;`);
 } finally { await page.close(); }
});
test.afterAll(async()=>{ await fake?.close(); });

const plus=(page:Page)=>page.locator('.composer .composer__btn[aria-haspopup="menu"]');
const menu=(page:Page)=>page.getByRole('menu');
const field=(page:Page)=>page.locator('.composer__input');
// A Conversation with Lead, begun from Lead's empty chat; its page is open when this returns.
async function conversationWith(page:Page,first:string) {
 await page.goto(`/c/rs-learning/chat/${lead}`);
 await field(page).fill(first);
 await field(page).press('Enter');
 await page.waitForURL(/\/conversations\/[0-9a-f-]{36}$/);
 return page.url().split('/').pop()!;
}
// What the Engine holds of a Conversation's session (#883): every private Conversation's message is a Turn on the Engine's
// chat socket (#1511), which names no provider and no model of its own (#1095), so it runs on the session's profile. The
// person's messages on the session, in order, and the live session the Engine runs them on (its profile and model).
const storedOf=(conversation:string)=>String(rows(`select hermes_session_id from public.conversations where id='${conversation}'`)[0]?.hermes_session_id);
const sentIn=(conversation:string)=>(fake.settings.sessions.get(storedOf(conversation))?.messages??[]).filter(message=>message.role==='user').map(message=>message.content);
const liveOf=(conversation:string)=>([...fake.settings.chat.live.values()] as {stored:string,profile:string,model:string}[]).find(chat=>chat.stored===storedOf(conversation));

// TEMPORARY reproduction (#1907): the fake Engine answers from this worker, so a blocking call here leaves an app test the
// server already sent unanswered past its 10 s bound; the Engine's queue of tests is then held for 40 s.
const countOf=(page:Page)=>page.locator('#btn-apps .sb-apps__n');
test('a worker blocked 12 s while an app test is in flight holds the next page\'s count at 0',async({page})=>{
 test.setTimeout(240000);
 let blocked=false;
 fake.settings.managedDelay=(method:string,path:string)=>{
  if(!blocked&&method==='POST'&&/\/api\/mcp\/servers\/klaviyo\/test/.test(path)) { blocked=true; console.log(`HOLD block begins ${Date.now()%1e6}`); execFileSync('sleep',['12']); console.log(`HOLD block ends ${Date.now()%1e6}`); }
  return null;
 };
 const began=Date.now();
 await signIn(page,'omar@example.com',`/c/rs-learning/chat/${lead}`);
 await expect.poll(()=>blocked,{timeout:90000}).toBe(true);
 const answers:string[]=[];
 await page.waitForTimeout(13000);
 // A new page, as the next test's: its count against the clock.
 const next=await page.context().newPage();
 const opened=Date.now();
 await next.goto(`/c/rs-learning/chat/${lead}`);
 let shown=-1;
 try { await expect(countOf(next)).toHaveText('1 connected',{timeout:70000}); shown=Date.now()-opened; } catch { shown=-2; }
 console.log(`HOLD the next page's count read "1 connected" ${shown} ms after it opened (${Date.now()-began} ms after the first page); -2 means never in 70 s; last text ${await countOf(next).textContent().catch(()=>'')}`);
});
