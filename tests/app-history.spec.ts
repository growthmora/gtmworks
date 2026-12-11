import { test, expect, freshSeed, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { appOrigin } from './lane.mjs';

// #2519: an App's page says who added it to the Company and when, and who last signed it in, from the Activity log's own
// rows (company_log) read with the reader's session: an App with no row reads "Unknown", an App the main Agent gave an
// Agent as it was made says so, and a reader is told only what the Activity log's policy lets them read.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const manager='20000000-0000-0000-0000-000000000002';
const profile=`co-${company.replaceAll('-','')}`;
const lead='e9260000-0000-0000-0000-000000000001';
const writer='e9260000-0000-0000-0000-000000000002';
const writerProfile=`ag-${writer.replaceAll('-','')}`;
let fake:Awaited<ReturnType<typeof laneHermes>>;
const installed=(key:string)=>({url:`https://mcp.${key}.example/mcp`,auth:'oauth',enabled:true,oauth:{redirect_uri:`${appOrigin}/api/apps/callback/${key}`}});

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.bundledPlugin=true;
 // Klaviyo and Airtable are signed in and work; Notion was given and waits for its sign-in.
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,credentials:{},
  config:{mcp_servers:{klaviyo:installed('klaviyo'),airtable:installed('airtable'),notion:installed('notion')}}});
 fake.settings.profiles.set(writerProfile,{soul:'',provider:'auto',model:'',key:fake.settings.key,credentials:{},config:{mcp_servers:{notion:installed('notion')}}});
 fake.settings.appTokens.add(`${profile}:klaviyo`);
 fake.settings.appTokens.add(`${profile}:airtable`);
 query(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
   ('${lead}','${company}','e9260000-0000-0000-0000-000000000011','Lead',true,'${profile}'),
   ('${writer}','${company}','e9260000-0000-0000-0000-000000000012','Writer',false,'${writerProfile}');
  insert into public.agent_profiles(agent_id,company_id,tools_confirmed) values ('${writer}','${company}',true);
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true);
  -- Klaviyo: added by a sign-in of the Administrator, then signed in again by the Manager, as finish_app_sign_in writes.
  insert into public.company_audit(company_id,actor_id,action,app,agent_id,created_at) values
   ('${company}','${omar}','app_connected','klaviyo','${lead}','2026-11-28T09:00:00Z'),
   ('${company}','${manager}','app_connected','klaviyo','${lead}','2026-12-03T15:30:00Z');
  -- Notion: given to Writer by the main Agent as Writer was made, for the Administrator, as record_main_agent_app writes.
  insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
   values ('${company}','${omar}','person','عمر','company','${writer}','app_connected',
    jsonb_build_object('app','notion','agent_name','Writer','given',true,'waiting',true,'act','00000000000000000000000000002519'),
    'hermes_agent_audit',nextval('public.agent_log_ids'),'2026-12-01T10:00:00Z');
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

const language=(person:string,said:'en'|'ar')=>query(`update public.people set language='${said}' where id='${person}'`);
const openApp=async(page:Page,app:string)=>{
 await page.goto(`/c/rs-learning/settings?section=apps&app=${app}`);
 await expect(page.locator('.app-kv')).toBeVisible();
};

for(const [width,height] of [[390,844],[1440,900]]) test(`at ${width}, each App's page says who added it and who signed it in, or that it is unknown, in English and Arabic`,async({page})=>{
 await page.setViewportSize({width,height});
 language(omar,'en');
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 await openApp(page,'klaviyo');
 await expect(page.locator('#app-added')).toHaveText(/^عمر · .+$/);
 await expect(page.locator('#app-added time')).toHaveAttribute('datetime','2026-11-28T09:00:00+00:00');
 await expect(page.locator('#app-signed-in')).toHaveText(/^مدير · .+$/);
 await expect(page.locator('#app-signed-in time')).toHaveAttribute('datetime','2026-12-03T15:30:00+00:00');
 await expect(page.locator('.app-kv dt')).toContainText(['Added by','Signed in by']);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
 await page.screenshot({path:test.info().outputPath(`app-history-en-${width}.png`)});

 // Given as an Agent was made: named as the log row names it, and nobody signed it in yet.
 await openApp(page,'notion');
 await expect(page.locator('#app-added')).toHaveText(/^عمر had the main Agent give it to Writer · .+$/);
 // "Nobody yet" is said only of an App its test found waiting; until then it reads checking, and a test the Engine
 // fails under load is asked again 3 s and 10 s later, past the assertion's own wait (#2809).
 await expect(page.locator('.sheet__meta .badge')).toHaveText('Waits for a sign-in',{timeout:45_000});
 await expect(page.locator('#app-signed-in')).toHaveText('Nobody yet');

 // Added before the log began: unknown, never a guess.
 await openApp(page,'airtable');
 await expect(page.locator('#app-added')).toHaveText('Unknown');
 await expect(page.locator('#app-signed-in')).toHaveText('Unknown');

 language(omar,'ar');
 await openApp(page,'klaviyo');
 await expect(page.locator('.app-kv dt')).toContainText(['ضافه','سجّل الدخول']);
 await expect(page.locator('#app-added')).toHaveText(/^عمر · .+$/);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
 await page.screenshot({path:test.info().outputPath(`app-history-ar-${width}.png`)});
 await openApp(page,'notion');
 await expect(page.locator('#app-added')).toHaveText(/^عمر خلّى الوكيل الرئيسي يديه لـ Writer · .+$/);
 await expect(page.locator('.sheet__meta .badge')).toHaveText('مستني الدخول',{timeout:45_000});
 await expect(page.locator('#app-signed-in')).toHaveText('لسه محدش');
 await openApp(page,'airtable');
 await expect(page.locator('#app-added')).toHaveText('مش معروف');
 language(omar,'en');
});

// Only an Administrator opens an App's page, but the read is the Apps route's, which every Member may call: it is told
// what the Activity log's policy lets that reader read. A Viewer is not shown Writer, so the row of Notion given to
// Writer is not theirs to read, and the route names nobody for it; Klaviyo's rows, about no hidden Agent, are.
test('a reader is told only what the Activity log lets them read',async({browser})=>{
 const page=await browser.newPage();
 try {
  await signIn(page,'viewer@example.com','/c/rs-learning/home');
  const read=async(app:string)=>{ const answer=await page.request.get(`/api/company-apps?company=${company}&history=${app}`); expect(answer.status()).toBe(200); return (await answer.json()).history; };
  expect(await read('klaviyo')).toEqual({added:{by:'عمر',at:'2026-11-28T09:00:00+00:00'},connected:{by:'مدير',at:'2026-12-03T15:30:00+00:00'}});
  expect(await read('notion')).toEqual({added:null,connected:null});
  // The Administrator, who is shown every Agent, reads the give.
  const owner=await browser.newPage();
  try {
   await signIn(owner,'omar@example.com','/c/rs-learning/home');
   const answer=await owner.request.get(`/api/company-apps?company=${company}&history=notion`);
   expect((await answer.json()).history.added).toEqual({by:'عمر',at:'2026-12-01T10:00:00+00:00',given:{agent:'Writer'}});
  } finally { await owner.close(); }
 } finally { await page.close(); }
});
