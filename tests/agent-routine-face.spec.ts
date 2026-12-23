import { test, expect, freshSeed } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { everyLoop, moveServerClockOn, workerPasses } from './server-time';

// #1035 (spec #1032): a running Routine is still its Agent's work, but the worker no longer copies it into a table every
// 15 seconds. The web server reads which Routines each Agent's profile of a Company runs now from the fake Engine when
// the sidebar's poll asks, holds the answer in memory, and the poll answers at once with what is held; an Agent's face
// shows working while one of its Routines runs and stops once it ends, and with nobody polling the Engine is asked
// nothing. RS Learning: Owner (omar@); Ads runs on a profile of its own. The Engine is the fake.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const company='10000000-0000-0000-0000-000000000001';
const [lead,ads]=[randomUUID(),randomUUID()];
const companyProfile=`co-${company.replaceAll('-','')}`, adsProfile=`ag-${ads.replaceAll('-','')}`;
const routine='cc00000000c1';
let fake:Awaited<ReturnType<typeof laneHermes>>;
const job={id:routine,name:'Ads summary',prompt:'Summarise the ads.',skills:[],skill:null,schedule:{kind:'cron',expr:'0 9 * * *',display:'0 9 * * *'},schedule_display:'0 9 * * *',
 repeat:{times:null,completed:0},enabled:true,state:'scheduled',paused_at:null,paused_reason:null,created_at:'2026-11-20T08:00:00Z',
 next_run_at:'2026-12-01T09:00:00.000Z',last_run_at:null,last_status:null,last_error:null,deliver:'local',origin:null,timezone:'UTC'};
// The one run that makes Ads working, and the first test ends: one start time, so both act on the same fake session.
const runStart=new Date(Date.now()-60_000);
const runAt=(active:boolean)=>fake.settings.sessions.set(`cron_${routine}_${runStart.getTime()}`,{profile:adsProfile,started_at:runStart.getTime()/1000,
 ...(active?{active:true}:{ended_at:runStart.getTime()/1000+1}),messages:[]});
// A profile's Routines with their runs (#4510), asked by itself or in the one call for every Agent; or the list alone.
const isRoutineRead=(path:unknown)=>/^\/api\/(plugins\/gtmworks\/routine-week|cron\/jobs)/.test(String(path));
const cronReads=()=>fake.settings.managed.filter(request=>isRoutineRead(request.path)).length+fake.settings.batchedReads.filter(isRoutineRead).length;
const tile=(page:import('@playwright/test').Page)=>page.locator(`.sidebar .agent-tile[data-agent="${ads}"] .face`);

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({browser},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 for(const name of [companyProfile,adsProfile]) fake.settings.profiles.set(name,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 fake.settings.cron.set(companyProfile,[]);
 fake.settings.cron.set(adsProfile,[job]);
 // Ads' Routine runs now: a cron session of its profile with no end, as the Engine lists a run still going.
 runAt(true);
 query(`update public.people set language='en' where id::text like '20000000%'`);
 const page=await browser.newPage();
 try {
  await signIn(page,'omar@example.com','/c/rs-learning/home');
  query(`do $$ begin
   set local session_replication_role=replica;
   insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
    ('${lead}','${company}','${randomUUID()}','Lead',true,'${companyProfile}'),
    ('${ads}','${company}','${randomUUID()}','Ads',false,'${adsProfile}');
   insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${companyProfile}',true)
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true;
   insert into public.agent_profiles(agent_id,company_id) values ('${ads}','${company}');
   set local session_replication_role=origin;
  end $$;`);
 } finally { await page.close(); }
});
test.afterAll(async()=>{ await fake?.close(); });

test('a Routine the Engine lists as running shows its Agent working in the sidebar, and stops once it ends',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 // The sidebar's poll asks for a read behind its answer; the next poll carries what the Engine said.
 await expect(tile(page)).toHaveAttribute('data-state','working',{timeout:30000});
 // The run ends: the next read no longer names it, and the face stops working.
 runAt(false);
 await expect(tile(page)).toHaveAttribute('data-state','idle',{timeout:30000});
});

test('the sidebar\'s poll answers at once while the Engine\'s Routine read is held for five seconds',async({page})=>{
 test.setTimeout(120000);
 // The page's own poll must not start the read: the timed request below is the first eligible poll, so it starts it.
 await page.route('**/api/sidebar**',route=>route.abort());
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 let held=false, heldAt=0;
 const hold=(path:unknown)=>{ if(!isRoutineRead(path)) return null; if(!held) { held=true; heldAt=Date.now(); } return 5000; };
 fake.settings.managedDelay=(method,path)=>method==='GET'?hold(path):null; fake.settings.batchedDelay=hold;
 try {
  // The server's clock moves past the held answer's 15 seconds, so it is due for a read.
  await moveServerClockOn(16000);
  const started=Date.now();
  const response=await page.request.get(`/api/sidebar?company=${company}&person=20000000-0000-0000-0000-000000000001`);
  const respondedAt=Date.now();
  expect(response.status()).toBe(200);
  const body=await response.json() as {agents?:Record<string,string>};
  expect(body.agents,'the poll carries the Agents with the Engine held').toHaveProperty(ads);
  expect(respondedAt-started,'the poll waited on the Engine').toBeLessThan(3000);
  // The read may start after the answer (it looks the Engine up first): it is still the request's own read, and the
  // answer came back before that read's five-second hold ended.
  await expect.poll(()=>held,{timeout:10000}).toBe(true);
  expect(respondedAt-heldAt,'the poll returned while the Engine read was still held').toBeLessThan(5000);
 } finally { fake.settings.managedDelay=null; fake.settings.batchedDelay=null; await page.unroute('**/api/sidebar**'); }
});

test('with no browser polling, the fake Engine is asked for no Routine',async({page})=>{
 test.setTimeout(300000);
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 await page.close();
 // The worker has no "Running Routines" loop, and no page is left to poll: past the 15-second refresh window, a whole
 // pass of every loop of the worker asks nothing. The slowest passes once a minute, so the wait also spans four of the
 // 15-second windows a web-server timer would run on: moving the server's clock fires none of its timers.
 await moveServerClockOn(16000);
 await workerPasses();
 const before=cronReads();
 expect(before,'the polls before it did ask for the Routines').toBeGreaterThan(0);
 await moveServerClockOn(16000);
 await workerPasses(everyLoop(),2,150000);
 expect(cronReads(),'a Routine read with nobody polling').toBe(before);
});
