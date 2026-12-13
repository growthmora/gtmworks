import { test, expect, freshSeed, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { giveSharedSpace } from './shared-space';
import { holdManaged } from './hold-managed';
import { signIn } from './sign-in';
import { hydrated } from './hydrated';
import { dropKept } from './drop-kept';
import { i18n } from '../lib/i18n.mjs';

// Settings → Models part by part (#791, ADR 0030): each part the Engine backs is its own read after the section is drawn.
// RS Learning's Engine holds an Anthropic key and its models. The Engine's sign-in read is held until the test lets it go:
// the section opens at once with speech-to-text, and the Providers list and the model choices say they are being read
// until it lands. It is held by a promise, never for a fixed time: ten seconds outlasted the read's own five (wire.mjs),
// so it never landed, and the model choices drew only while unread Providers still offered nothing (#3016, #2965).
// A part whose read then fails keeps its last good read and says it is read again; with none it shows its own line.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const company='10000000-0000-0000-0000-000000000001';
const hex=company.replaceAll('-','');
const co=`co-${hex}`;
const omar='20000000-0000-0000-0000-000000000001';
const lead=randomUUID();
const models=['claude-opus-4-6','claude-sonnet-4-6'];
let fake:Awaited<ReturnType<typeof laneHermes>>;
const en=i18n('en').t, ar=i18n('ar').t;
const signInRead=(method:string,path:string)=>method==='GET'&&/^\/api\/credentials\/pool(\?|$)/.test(path);
// The model choices' own read: the profiles and the model each runs on (the offers' reads only narrow the choices).
const modelsRead=(method:string,path:string)=>method==='GET'&&/^\/api\/profiles(\?|$)/.test(path);

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 // An Engine without gtmworks's plugin, the one this file was written for: each part is its own read of the Engine, so
 // one held read holds one part. With the plugin the reads go in one call (#2478), which the hold does not reach (#2939).
 fake.settings.bundledPlugin=false;
 const profile=()=>({soul:'',provider:'anthropic',model:'claude-opus-4-6',key:fake.settings.key,config:{},credentials:{},env:{ANTHROPIC_API_KEY:'sk-ant-playwright-test-only-0123456789'}});
 await giveSharedSpace(fake,company,profile());
 fake.settings.profiles.set(co,profile());
 fake.settings.providerModels.anthropic=models;
 query(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${co}');
  insert into public.company_profiles(company_id,profile,tools_confirmed,skills_shared) values ('${company}','${co}',true,true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false,skills_shared=true;
 end $$;`);
});
test.afterEach(()=>{ fake.settings.managedDelay=null; fake.settings.managedFail=null; query(`update public.people set language='en' where id='${omar}'`); });
test.afterAll(async()=>{ await fake?.close(); });

// Models and settings are closed rows (#2705): each is `#md-<name>`, opened by its head. The server draws the head before
// React has hydrated it, and a click before then is lost: the row stayed closed on two runs of 2026-12-13 (#2720). So the
// head is clicked once it is hydrated (tests/hydrated.ts, #1418).
const row=(page:Page,id:string)=>page.locator(`#md-${id}`);
const openRow=async(page:Page,id:string)=>{ const head=page.locator(`#md-${id}-head`); await expect(head).toBeVisible({timeout:15000}); await hydrated(head); if(await head.getAttribute('aria-expanded')!=='true') await head.click(); await expect(head).toHaveAttribute('aria-expanded','true'); };

for(const [language,t] of [['en',en],['ar',ar]] as const) for(const width of [1440,390]) {
 test(`with the sign-in read held, the section opens at once and the other parts fill in (${language}, ${width})`,async({page},testInfo)=>{
  query(`update public.people set language='${language}' where id='${omar}'`);
  await page.setViewportSize({width,height:900});
  await signIn(page,'omar@example.com','/c/rs-learning/home');
  // What an earlier open left in the web process's memory is dropped: this open is a first read (#2477).
  await dropKept(page,company,lead);
  const engine=holdManaged(fake,signInRead);
  try {
  const opened=Date.now();
  await page.goto('/c/rs-learning/settings?section=models');
  // The part the held read does not back fills in long before it answers; the Providers list and the model choices
  // (whose offers read the same accounts) each say they are being read.
  await expect(row(page,'voice')).toBeVisible({timeout:6000});
  const reading=page.locator('.sov .panel-empty',{hasText:t('settingsPartReading')});
  await expect(reading).toHaveCount(2);
  await expect.poll(()=>engine.held(),'the sign-in read is asked for and held').toBeGreaterThan(0);
  expect(Date.now()-opened,'the section did not wait for the held read').toBeLessThan(9000);
  await reading.first().scrollIntoViewIfNeeded();
  // The picture of the loading part goes into the report (#791: Arabic and English at 1440 and 390).
  await testInfo.attach(`models-part-reading-${language}-${width}`,{body:await page.screenshot(),contentType:'image/png'});
  // The held read lands and each part takes its line's place. A loaded machine that let the first read pass its own
  // deadline before the release sees it asked again (settings-part-read.tsx), and that read lands.
  engine.release();
  await expect(reading).toHaveCount(0,{timeout:20000});
  await expect(page.locator('#md-providers, section[aria-labelledby="md-h-pv"]').first()).toBeVisible();
  await expect(row(page,'default')).toBeVisible({timeout:20000});
  await expect(page.locator('.sov .panel-empty',{hasText:t('settingsModelsUnread')})).toHaveCount(0);
  } finally { engine.release(); }
 });
}

test('the models screen says what makes the Company\'s images and applies the ChatGPT sign-in to every Agent',async({page})=>{
 fake.settings.defaultCredentials['openai-codex']='test-codex-token';
 try {
  await page.setViewportSize({width:1440,height:900});
  await signIn(page,'omar@example.com','/c/rs-learning/settings?section=models');
  const images=row(page,'images');
  await openRow(page,'images');
  // The Engine's own row is the ChatGPT sign-in, named in gtmworks's words, and the picker starts on it.
  const chatgpt=images.getByRole('radio',{name:en('settingsImagesChatgpt')});
  await expect(chatgpt).toHaveAttribute('aria-checked','true');
  // A pick is applied to every Agent at once (#2705), and the closed row says what they make images with afterwards.
  await chatgpt.click();
  await expect(page.locator('#md-images-value')).toHaveText(en('settingsImagesChatgpt'),{timeout:15000});
  await expect(page.locator('#md-images-saved')).toBeVisible();
  // A Company with no sign-in has no row to offer, and the screen says what would add one.
  delete fake.settings.defaultCredentials['openai-codex'];
  await page.reload();
  await openRow(page,'images');
  await expect(row(page,'images')).toContainText(en('settingsImagesNoBackend'),{timeout:15000});
 } finally { delete fake.settings.defaultCredentials['openai-codex']; }
});

test('a part whose read fails keeps its last good read and says it is read again; with none it shows its own line',async({page})=>{
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'omar@example.com','/c/rs-learning/settings?section=models');
 const choices=row(page,'default');
 await expect(choices).toBeVisible({timeout:15000});
 // The model choices stop answering; the section is opened again from another section, in the same visit.
 fake.settings.managedFail=(method,path)=>modelsRead(method,path)?500:null;
 await page.locator('#sov-nav-account').click();
 await expect(page).toHaveURL(/section=account/);
 await page.locator('#sov-nav-models').click();
 await expect(page).toHaveURL(/section=models/);
 await expect(choices).toBeVisible();
 await expect(page.getByRole('status').filter({hasText:en('settingsPartReadAgain')})).toBeVisible({timeout:15000});
 // A new visit shows the last good read the web process kept, still saying it is read again (#2477); once a save has
 // dropped that too, there is no good read anywhere, and the choices show their own line while the other parts stay.
 await page.reload();
 await expect(choices).toBeVisible();
 await expect(page.getByRole('status').filter({hasText:en('settingsPartReadAgain')})).toBeVisible({timeout:15000});
 await dropKept(page,company,lead);
 await page.reload();
 await expect(page.locator('.sov .panel-empty',{hasText:en('settingsModelsUnread')})).toBeVisible({timeout:15000});
 await expect(row(page,'voice')).toBeVisible();
 // The Engine answers again and the choices come back without a reload.
 fake.settings.managedFail=null;
 await expect(choices).toBeVisible({timeout:20000});
});

// #1262: the models of Hermes's side jobs. The side jobs are the ones the Engine's description publishes, a made-up one
// among them; an Administrator picks a model for one of them, applied at once (#2705), and every Agent's profile holds it, read from the Engine,
// with one Activity row per key changed; the others stay the Engine's and are never written. A side job's key or address
// is refused by the route, and a Member who is not an Administrator is offered no control and refused by the route.
const sideJob=(job:string,words:string)=>Object.fromEntries(['provider','model','base_url','api_key'].map(part=>[`auxiliary.${job}.${part}`,
 {type:'string',description:`Auxiliary → ${words} → ${part==='base_url'?'Base Url':part==='api_key'?'Api Key':part[0].toUpperCase()+part.slice(1)}`,category:'auxiliary'}]));
test('an Administrator picks a model for a side job the Engine describes, every Agent holds it, and the route refuses the rest',async({page})=>{
  // Each side job: its key, the Engine's words for it, and the name the screen gives it.
 const jobs=[['vision','Vision',en('settingsSideJob_vision')],['title_generation','Title Generation',en('settingsSideJob_title_generation')],['made_up_job','Made Up Job','Made Up Job']];
 fake.settings.configSchema={fields:Object.assign({},...jobs.map(([job,words])=>sideJob(job,words))),category_order:[]};
 fake.settings.configDefaults={auxiliary:Object.fromEntries(jobs.map(([job])=>[job,{provider:'auto',model:'',base_url:'',api_key:''}]))};
 const auxiliary=()=>fake.settings.profiles.get(co)?.config?.auxiliary;
 try {
  await page.setViewportSize({width:1440,height:900});
  await signIn(page,'omar@example.com','/c/rs-learning/settings?section=models');
  const side=row(page,'jobs');
  await openRow(page,'jobs');
  // A side job gtmworks names is shown in its words, never the Engine's (#2700); one it does not name keeps the Engine's.
  for(const [,words,name] of jobs) {
   await expect(side.getByRole('group',{name,exact:true})).toBeVisible();
   if(words!==name) await expect(side.getByRole('group',{name:words,exact:true})).toHaveCount(0);
  }
  await expect(page.locator('#md-job-vision-model')).toHaveValue('');
  await expect(page.locator('#md-jobs-value')).toHaveText(en('settingsSideJobsAllOwn'));
  // The pick is applied to every Agent at once (#2705), with the job's own Saved tick.
  const vision=side.getByRole('group',{name:jobs[0][2],exact:true});
  await vision.getByRole('combobox').selectOption('anthropic/claude-sonnet-4-6');
  await expect(vision.getByText(en('settingsSavedTick'))).toBeVisible({timeout:15000});
  await expect.poll(auxiliary,{timeout:15000}).toEqual({vision:{provider:'anthropic',model:'claude-sonnet-4-6'}});
  // Read again from the Engine, the screen shows the same; the side jobs left alone still say the Engine chooses.
  await page.reload();
  await openRow(page,'jobs');
  await expect(page.locator('#md-job-vision-model')).toHaveValue('anthropic/claude-sonnet-4-6',{timeout:15000});
  await expect(page.locator('#md-job-made_up_job-model')).toHaveValue('');
  await expect(page.locator('#md-jobs-value')).toHaveText(en('settingsSideJobsOwn','1','3'));
  // The Activity log holds who changed it and each value before and after.
  const logged=JSON.parse(query(`select coalesce(jsonb_agg(jsonb_build_object('actor',actor_id,'agent',agent_id,'setting',details->>'setting','old',details->'old','new',details->'new') order by id),'[]') as rows
   from public.company_log where company_id='${company}' and action='agent_setting_changed' and details->>'setting' like 'auxiliary.vision.%'`))[0].rows as {actor:string,agent:string,setting:string,old:unknown,new:unknown}[];
  expect(logged.every(row=>row.agent===lead)).toBe(true);
  expect(logged.map(row=>[row.actor,row.setting,row.old,row.new])).toEqual([
   [omar,'auxiliary.vision.provider','auto','anthropic'],[omar,'auxiliary.vision.model','','claude-sonnet-4-6']]);
  // A side job's key or address is not written from here, whichever way the route is asked.
  const writes=()=>fake.settings.managementRequests.filter(request=>request.method==='PUT').length;
  const before=writes();
  for(const data of [{company,sideJob:'vision.base_url',value:'anthropic/claude-sonnet-4-6'},{company,sideJob:'vision.api_key',value:'anthropic/claude-sonnet-4-6'}]) {
   const refused=await page.request.post('/api/agent-settings',{data});
   expect([refused.status(),await refused.json()]).toEqual([400,{error:'settingUnknown'}]);
  }
  for(const setting of ['auxiliary.vision.base_url','auxiliary.vision.api_key']) {
   const refused=await page.request.post('/api/agent-settings',{data:{company,setting,value:'http://elsewhere.example/v1',every:true}});
   expect([refused.status(),await refused.json()]).toEqual([403,{error:'settingNotAllowed'}]);
  }
  expect(writes()).toBe(before);
  // A Member who is not an Administrator reads each side job with no control, and the route refuses them.
  const manager=await page.context().browser()!.newContext();
  const other=await manager.newPage();
  try {
   await other.setViewportSize({width:1440,height:900});
   await signIn(other,'manager@example.com','/c/rs-learning/settings?section=models');
   await expect(other.locator('#md-job-vision-value')).toHaveText('claude-sonnet-4-6',{timeout:15000});
   await expect(row(other,'jobs').locator('select, .set-actions button')).toHaveCount(0);
   const refused=await other.request.post('/api/agent-settings',{data:{company,sideJob:'vision',value:null}});
   expect(refused.status()).toBe(403);
  } finally { await manager.close(); }
  expect(writes()).toBe(before);
  expect(auxiliary()).toEqual({vision:{provider:'anthropic',model:'claude-sonnet-4-6'}});
 } finally {
  fake.settings.configSchema={fields:{},category_order:[]}; fake.settings.configDefaults={};
  const lead=fake.settings.profiles.get(co); if(lead) delete lead.config.auxiliary;
 }
});
