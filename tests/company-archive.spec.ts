import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { companyProfile } from '../lib/agent-toolsets.mjs';

// #3912: an Administrator sets auto-archive once for the whole Company: After 12 hours writes sessions.auto_archive,
// sessions.auto_archive_days (0.5) and sessions.min_interval_hours (1) into every Agent's profile, each with the
// Activity log's existing archive row, and says when some Agents are set differently. A Conversation idle past 12 hours
// reads as archived after the Engine's sweep, which the test triggers (no fixed wait). A Manager reads the Company
// control with no change and the server refuses their save.
const company='10000000-0000-0000-0000-000000000001';
const owner='20000000-0000-0000-0000-000000000001';
const mainProfile=companyProfile(company);
const lead=randomUUID(); const writer=randomUUID(); const ads=randomUUID(); const seo=randomUUID();
const agentProfile=(id:string)=>`ag-${id.replaceAll('-','')}`;
const profiles=[mainProfile,agentProfile(writer),agentProfile(ads),agentProfile(seo)];
let fake:Awaited<ReturnType<typeof laneHermes>>;
test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.configDefaults={...fake.settings.configDefaults,sessions:{auto_archive:false,auto_archive_days:3,min_interval_hours:24,retention_days:90}};
 const profile=(config:object)=>({soul:'',provider:'auto',model:'',key:fake.settings.key,config,credentials:{}});
 // Two Agents are off and two archive after 7 days: the Company control reads Off and says two Agents are set differently.
 fake.settings.profiles.set(mainProfile,profile({sessions:{auto_archive:false,auto_archive_days:3,min_interval_hours:24}}));
 fake.settings.profiles.set(agentProfile(writer),profile({sessions:{auto_archive:true,auto_archive_days:7,min_interval_hours:24}}));
 fake.settings.profiles.set(agentProfile(ads),profile({sessions:{auto_archive:true,auto_archive_days:7,min_interval_hours:24}}));
 fake.settings.profiles.set(agentProfile(seo),profile({sessions:{auto_archive:false,auto_archive_days:3,min_interval_hours:24}}));
 await laneRunAsync(`do $$ begin
  update public.people set language='en' where id in ('${owner}','20000000-0000-0000-0000-000000000002');
  insert into public.agent_profiles(agent_id,company_id,tools_confirmed) values
   ('${writer}','${company}',true),('${ads}','${company}',true),('${seo}','${company}',true);
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
   ('${lead}','${company}','${randomUUID()}','Lead',true,'${mainProfile}'),
   ('${writer}','${company}','${randomUUID()}','Writer',false,'${agentProfile(writer)}'),
   ('${ads}','${company}','${randomUUID()}','Ads',false,'${agentProfile(ads)}'),
   ('${seo}','${company}','${randomUUID()}','SEO',false,'${agentProfile(seo)}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${mainProfile}',true)
   on conflict (company_id) do update set tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

const sessionsOf=(profile:string)=>fake.settings.profiles.get(profile)?.config?.sessions;
const companyPage=(email:string,page:Page)=>signIn(page,email,'/c/rs-learning/settings?section=company');

test('an Administrator sets After 12 hours: the control counts the two Agents set differently, every profile holds the three keys, and each Agent gets one archive row', async({page})=>{
 await companyPage('omar@example.com',page);
 const settings=page.getByRole('main',{name:'Settings'});
 const select=settings.locator('#co-archive');
 await expect(settings.getByText('Auto-archive conversations')).toBeVisible();
 await expect(select).toHaveValue('off');
 await expect(settings.locator('#co-archive-differ')).toHaveText('2 Agents are set differently');
 const answered=page.waitForResponse(response=>response.request().method()==='POST'&&new URL(response.url()).pathname==='/api/agent-settings');
 await select.selectOption('0.5');
 expect((await answered).status()).toBe(200);
 await expect(page.locator('.toast')).toContainText('Auto-archive saved for every Agent');
 await expect(select).toHaveValue('0.5');
 await expect(settings.locator('#co-archive-differ')).toHaveCount(0);
 for(const profile of profiles) expect(sessionsOf(profile),profile).toEqual({auto_archive:true,auto_archive_days:0.5,min_interval_hours:1});
 const logged=await laneRowsAsync<{row:{agent:string,old:string,new:string,actor:string}}>(`select jsonb_build_object('agent',details->>'agent_name','old',details->>'old','new',details->>'new','actor',actor_id) as row
  from public.company_log where company_id='${company}' and action='agent_setting_changed' and details->>'field'='archive' order by id`);
 expect(logged.map(row=>row.row)).toEqual([
  {agent:'Lead',old:'off',new:'0.5',actor:owner},{agent:'Ads',old:'7',new:'0.5',actor:owner},
  {agent:'SEO',old:'off',new:'0.5',actor:owner},{agent:'Writer',old:'7',new:'0.5',actor:owner}]);
});

test('a Conversation idle past 12 hours reads as archived after the Engine\'s sweep, which the test triggers, without waiting a fixed time', async({page})=>{
 test.setTimeout(120000);
 // The 12 hours the Administrator saved in the test before this one, set here so this test holds alone too.
 for(const profile of profiles) {
  const held=fake.settings.profiles.get(profile)!;
  held.config={...held.config,sessions:{...(held.config.sessions??{}),auto_archive:true,auto_archive_days:0.5,min_interval_hours:1}};
 }
 const now=Math.floor(Date.now()/1000);
 const made:{id:string,session:string,words:string}[]=[];
 for(const [words,at] of [['Idle twelve-hour brief',now-13*3600],['Fresh brief',now-3600]] as const) {
  const id=randomUUID(); const session=`gtmworks-${id}`;
  fake.settings.sessions.set(session,{profile:mainProfile,messages:[{role:'user',content:words,timestamp:at},{role:'assistant',content:'Done.',timestamp:Number(at)+1}]});
  fake.settings.sessionTitles.set(`${mainProfile}:${session}`,String(words));
  await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,created_at) values ('${id}','${company}','${owner}','${lead}','Lead','${session}',now()-interval '1 day')`);
  made.push({id,session,words:String(words)});
 }
 const [idle,fresh]=made;
 // One tick of the Engine's housekeeping: only the idle session is marked; no clock wait is needed.
 fake.sweepStaleSessions();
 expect(fake.settings.archivedSessions.has(`${mainProfile}:${idle.session}`)).toBe(true);
 expect(fake.settings.archivedSessions.has(`${mainProfile}:${fresh.session}`)).toBe(false);
 await signIn(page,'omar@example.com','/c/rs-learning/conversations?tab=archived');
 await expect(page.locator('.cv-list')).toContainText(idle.words,{timeout:20000});
 await expect(page.locator('.cv-list')).not.toContainText(fresh.words);
 await page.goto('/c/rs-learning/conversations');
 await expect(page.locator('.cv-list')).toContainText(fresh.words,{timeout:20000});
 await expect(page.locator('.cv-body')).not.toContainText(idle.words);
});

test('a Manager reads the Company control with no change and the server refuses their save', async({page})=>{
 await companyPage('manager@example.com',page);
 const settings=page.getByRole('main',{name:'Settings'});
 const fact=settings.locator('#co-archive[data-fact="true"]');
 await expect(fact).toContainText('After 12 hours');
 await expect(settings.locator('select#co-archive')).toHaveCount(0);
 await expect(settings.locator('#co-archive-readonly')).toHaveText('Only an Administrator changes auto-archive for the Company.');
 const refused=await page.request.post('/api/agent-settings',{data:{company,setting:'archive',value:'7'}});
 expect(refused.status()).toBe(403);
 expect(await refused.json()).toEqual({error:'settingNotAllowed'});
 for(const profile of profiles) expect(sessionsOf(profile),profile).toEqual({auto_archive:true,auto_archive_days:0.5,min_interval_hours:1});
});
