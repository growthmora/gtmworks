import { test, expect, freshSeed, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { hydrated } from './hydrated';
import { i18n } from '../lib/i18n.mjs';

// #1211, on the app: an Administrator opens an Agent's Advanced settings and reads every setting the Engine publishes for
// its profile, grouped in the Engine's order, with Hermes's own words; the frame is drawn while the Engine's read is
// held. A setting only the Engine's description names is drawn; a search leaves only what matches; the refused families
// are left out with one line; a held key says why; a list says gtmworks cannot edit it yet. A Manager is offered no tab,
// and the route refuses them.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const company='10000000-0000-0000-0000-000000000001';
const hex=company.replaceAll('-','');
const co=`co-${hex}`;
// The Company's shared space, which the worker records for every Company (shared_skills): it holds the Company's keys, so
// without it the Providers' access is unread and an Owner's Models screen is too (#2965, #3020).
const space=`cs-${hex}`;
const lead='e9110000-0000-0000-0000-000000000001';
const writer='e9110000-0000-0000-0000-000000000002';
const writerProfile=`ag-${writer.replaceAll('-','')}`;
const owner='20000000-0000-0000-0000-000000000001';
const en=i18n('en').t; const ar=i18n('ar').t;
let fake:Awaited<ReturnType<typeof laneHermes>>;

// A description as the pinned Engine serves one (docs/engine-probes/settings-schema.md), with one setting no gtmworks
// code names.
const schema={category_order:['general','agent','memory'],fields:{
 'model':{type:'string',description:'Default model (e.g. anthropic/claude-sonnet-4.6)',category:'general'},
 'fallback_providers':{type:'list',description:'Fallback Providers',category:'general'},
 'agent.service_tier':{type:'select',description:'Fast mode: fast = always, auto = first N seconds of each turn',category:'agent',options:['','fast','auto']},
 'memory.memory_enabled':{type:'boolean',description:'Memory → Memory Enabled',category:'memory'},
 'zeta.made_up_for_1211':{type:'number',description:'A setting only the Engine knows',category:'zeta'},
 'bot_desktop.auto_start':{type:'boolean',description:'Bot Desktop → Auto Start',category:'bot_desktop'},
 'terminal.cwd':{type:'string',description:'Terminal → Cwd',category:'terminal'},
 'auxiliary.vision.api_key':{type:'string',description:'Auxiliary → Vision → Api Key',category:'auxiliary'},
}};
const config={model:'openai/gpt-5.5',fallback_providers:['openrouter'],agent:{service_tier:'auto'},memory:{memory_enabled:false},
 zeta:{made_up_for_1211:42},bot_desktop:{auto_start:true},terminal:{cwd:'/work/x'},auxiliary:{vision:{api_key:'sk-playwright-never-drawn-1211'}}};

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 const profile=()=>({soul:'',provider:'openrouter',model:'openai/gpt-5.5',key:fake.settings.key,config:structuredClone(config),credentials:{}});
 fake.settings.profiles.set(space,profile());
 fake.settings.profiles.set(co,profile());
 fake.settings.profiles.set(writerProfile,profile());
 fake.settings.configSchema=schema;
 query(`do $$ begin
  insert into public.agent_profiles(agent_id,company_id,tools_confirmed) values ('${writer}','${company}',true);
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
   ('${lead}','${company}','e9110000-0000-0000-0000-000000000011','Lead',true,'${co}'),
   ('${writer}','${company}','e9110000-0000-0000-0000-000000000012','Writer',false,'${writerProfile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${co}',true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.company_shared_spaces(company_id,folder) values ('${company}','/opt/data/profiles/${space}/skills') on conflict do nothing;
  insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','20000000-0000-0000-0000-000000000002','${writer}');
 end $$;`);
});
test.afterEach(()=>{ fake.settings.managedDelay=null; fake.settings.staleConfig=false; query(`update public.people set language='en' where id='${owner}'`); });
test.afterAll(async()=>{ await fake?.close(); });

const advanced=`/c/rs-learning/settings?agent=${writer}&tab=advanced`;
const rows=(page:Page)=>page.locator('.adv-row');
// Sign-in returns to the first parameter of an address only, so the tab's address is opened once signed in.
const openAdvanced=async(page:Page,email:string)=>{ await signIn(page,email,'/c/rs-learning/settings?section=account'); await page.goto(advanced); };
const row=(page:Page,key:string)=>page.locator(`.adv-row[data-key="${key}"]`);

test('an Administrator reads every setting the Engine publishes, the frame first, in the Engine\'s order and words', async({page})=>{
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'omar@example.com','/c/rs-learning/settings?section=account');
 // Every read of the Engine is held until the frame is on the page (ADR 0030).
 let release=()=>{}; const gate=new Promise<void>(resolve=>{ release=resolve; }); let held=0;
 fake.settings.managedDelay=method=>{ if(method!=='GET') return null; held++; return gate; };
 await page.goto(advanced);
 await expect(page.locator('#sov-tab-advanced')).toHaveAttribute('aria-selected','true');
 await expect(page.locator('#adv-q')).toBeVisible();
 await expect(page.locator('#adv-left-out')).toHaveText(en('advancedLeftOut'));
 await expect(page.locator('.sov').getByText(en('settingsPartReading'),{exact:true})).toBeVisible();
 await expect.poll(()=>held,'the Engine read is asked for and held').toBeGreaterThan(0);
 await expect(rows(page)).toHaveCount(0);
 release();
 // The named categories in the Engine's order, then the rest alphabetically, as its own dashboard draws them.
 await expect(page.locator('.adv-cat h5')).toHaveText(['general','agent','memory','bot_desktop','zeta'],{timeout:30000});
 await expect(row(page,'agent.service_tier').locator('.adv-desc')).toHaveText('Fast mode: fast = always, auto = first N seconds of each turn');
 // A choice setting is editable (#1212): its value is the control's.
 await expect(row(page,'agent.service_tier').locator('select')).toHaveValue('auto');
 await row(page,'agent.service_tier').locator('.adv-choices summary').click();
 await expect(row(page,'agent.service_tier').locator('.adv-choices .panel-row__d')).toHaveText('—, fast, auto');
 // A setting with a control elsewhere shows here too, with its real value; one only the Engine names shows as well.
 await expect(row(page,'model').locator('input')).toHaveValue('openai/gpt-5.5');
 await expect(row(page,'zeta.made_up_for_1211').locator('input')).toHaveValue('42');
 // The refused families are not drawn, and their values never reach the page.
 await expect(row(page,'terminal.cwd')).toHaveCount(0);
 await expect(row(page,'auxiliary.vision.api_key')).toHaveCount(0);
 expect(await page.content()).not.toContain('sk-playwright-never-drawn-1211');
 // A held key says why; a list says gtmworks cannot edit it yet.
 await expect(row(page,'bot_desktop.auto_start').locator('.adv-held')).toHaveText(`${en('advancedHeld')}: ${en('heldScreen')}`);
 await expect(row(page,'fallback_providers').locator('.adv-shape')).toHaveText(en('advancedNotEditable'));
 await expect(row(page,'fallback_providers').locator('.adv-val')).toHaveText('["openrouter"]');
 // Nothing was written to any profile's settings.
 expect(fake.settings.managementRequests.filter(request=>request.method!=='GET'&&/^\/api\/(config|env)/.test(request.path??''))).toEqual([]);
});

test('a search by a word of a name or a description leaves only the matching settings', async({page})=>{
 await openAdvanced(page,'omar@example.com');
 await expect(rows(page)).toHaveCount(6,{timeout:30000});
 await page.locator('#adv-q').fill('fast mode');
 await expect(rows(page)).toHaveCount(1);
 await expect(row(page,'agent.service_tier')).toBeVisible();
 await page.locator('#adv-q').fill('made_up');
 await expect(rows(page)).toHaveCount(1);
 await expect(row(page,'zeta.made_up_for_1211')).toBeVisible();
 await page.locator('#adv-q').fill('nothing like it');
 await expect(page.locator('#adv-none')).toHaveText(en('advancedNone'));
});

test('in Arabic the screen\'s words are Arabic and a setting\'s name and description stay as Hermes writes them, left to right', async({page})=>{
 query(`update public.people set language='ar' where id='${owner}'`);
 await openAdvanced(page,'omar@example.com');
 await expect(page.locator('#sov-tab-advanced')).toHaveText(ar('settingsTabAdvanced'));
 await expect(page.locator('#adv-left-out')).toHaveText(ar('advancedLeftOut'));
 const service=row(page,'agent.service_tier');
 await expect(service.locator('.adv-key')).toHaveText('agent.service_tier',{timeout:30000});
 await expect(service.locator('.adv-key')).toHaveAttribute('dir','ltr');
 await expect(service.locator('.adv-desc')).toHaveText('Fast mode: fast = always, auto = first N seconds of each turn');
 await expect(service.locator('.adv-desc')).toHaveAttribute('dir','ltr');
});

test('the Settings tab\'s last group is More, so only the Advanced settings tab says Advanced', async({page})=>{
 await signIn(page,'omar@example.com',`/c/rs-learning/settings?agent=${writer}`);
 await expect(page.locator('#set-g-advanced')).toHaveText(en('settingsGroupMore'));
 await expect(page.locator('#sov-agent-panel').getByText(en('settingsAdvanced'),{exact:true})).toHaveCount(0);
 await page.locator('#sov-tab-advanced').click();
 await expect(page).toHaveURL(new RegExp(`tab=advanced`));
 await expect(page.locator('#adv-q')).toBeVisible();
});

test('a Manager is offered no Advanced settings tab, its address opens Settings, and the route refuses them', async({page})=>{
 await openAdvanced(page,'manager@example.com');
 await expect(page.locator('#sov-tab-settings')).toHaveAttribute('aria-selected','true');
 await expect(page.locator('#sov-tab-advanced')).toHaveCount(0);
 await expect(page.locator('#adv-q')).toHaveCount(0);
 const answer=await page.request.get(`/api/agent-advanced-settings?company=${company}&agent=${writer}`);
 expect(answer.status()).toBe(403);
 expect(await answer.text()).not.toContain('made_up_for_1211');
});

// #1212: an Administrator changes a setting on the tab through the one write path for an Engine setting and sees the value
// the Engine kept. The four settings gtmworks's registry knows and draws nowhere are the text, number, yes/no and choice.
const editable={...schema,fields:{...schema.fields,
 'display.personality':{type:'string',description:'Display → Personality',category:'display'},
 'memory.memory_char_limit':{type:'number',description:'Memory → Memory Char Limit',category:'memory'},
 'memory.write_approval':{type:'boolean',description:'Memory → Write Approval',category:'memory'},
 'timezone':{type:'select',description:'IANA timezone (e.g. America/New_York). Blank uses the system timezone.',category:'general',options:['','Africa/Cairo','Europe/London']},
}};
const writerConfig=()=>fake.settings.profiles.get(writerProfile)!.config;
const startWith=(extra:Record<string,unknown>)=>{ fake.settings.configSchema=editable; fake.settings.profiles.get(writerProfile)!.config={...structuredClone(config),...extra}; };
const settingRows=(keys:string[])=>JSON.parse(query(`select coalesce(jsonb_agg(jsonb_build_object('setting',details->>'setting','old',details->'old','new',details->'new','agent',agent_id,'name',details->>'agent_name','actor',actor_id) order by id),'[]') as rows
 from public.company_log where action='agent_setting_changed' and agent_id='${writer}' and details->>'setting' in (${keys.map(key=>`'${key}'`).join(',')})`))[0].rows;
const puts=()=>fake.settings.managementRequests.filter(request=>request.method==='PUT'&&/^\/api\/config/.test(request.path??'')).length;

test('an Administrator changes a text, a number, a yes/no and a choice setting, sees the value the Engine kept, and each is one Activity log row', async({page})=>{
 startWith({display:{personality:''},memory:{memory_enabled:false,memory_char_limit:2200},timezone:''});
 const four=['display.personality','memory.memory_char_limit','memory.memory_enabled','timezone'];
 const before=settingRows(four).length;
 await openAdvanced(page,'omar@example.com');
 await row(page,'display.personality').locator('input').fill('pirate',{timeout:30000});
 await row(page,'display.personality').locator('input').press('Enter');
 await expect(page.locator('.toast')).toContainText(en('advancedSaved','display.personality','pirate'));
 await row(page,'memory.memory_char_limit').locator('input').fill('3100');
 await row(page,'memory.memory_char_limit').locator('input').press('Enter');
 // Each save is waited for before the next is made: the Activity log's rows are in the order the saves finished, so two
 // saves in flight at once could log the two in either order (#1705).
 await expect(page.locator('.toast')).toContainText(en('advancedSaved','memory.memory_char_limit','3100'));
 await row(page,'memory.memory_enabled').getByRole('switch').click();
 await expect(row(page,'memory.memory_enabled').getByRole('switch')).toHaveAttribute('aria-checked','true');
 await expect(page.locator('.toast')).toContainText(en('advancedSaved','memory.memory_enabled','true'));
 await row(page,'timezone').locator('select').selectOption('Africa/Cairo');
 await expect(page.locator('.toast')).toContainText(en('advancedSaved','timezone','Africa/Cairo'));
 // Each value is the Engine's: held in the Agent's own profile, and drawn again from the Engine's read once reloaded.
 await expect.poll(()=>[writerConfig().display?.personality,writerConfig().memory?.memory_char_limit,writerConfig().memory?.memory_enabled,writerConfig().timezone])
  .toEqual(['pirate',3100,true,'Africa/Cairo']);
 await page.reload();
 await expect(row(page,'display.personality').locator('input')).toHaveValue('pirate',{timeout:30000});
 await expect(row(page,'memory.memory_char_limit').locator('input')).toHaveValue('3100');
 await expect(row(page,'memory.memory_enabled').getByRole('switch')).toHaveAttribute('aria-checked','true');
 await expect(row(page,'timezone').locator('select')).toHaveValue('Africa/Cairo');
 // One row per kept change: the Administrator, the setting, the Agent and the value before and after.
 expect(settingRows(four).slice(before)).toEqual([
  {setting:'display.personality',old:'',new:'pirate',agent:writer,name:'Writer',actor:owner},
  {setting:'memory.memory_char_limit',old:2200,new:3100,agent:writer,name:'Writer',actor:owner},
  {setting:'memory.memory_enabled',old:false,new:true,agent:writer,name:'Writer',actor:owner},
  {setting:'timezone',old:'',new:'Africa/Cairo',agent:writer,name:'Writer',actor:owner},
 ]);
});

test('a value outside a setting\'s choices is refused with why and nothing is written; a write the Engine did not keep is shown as not kept and leaves no row', async({page})=>{
 // The profile holds a time zone the Engine's description does not offer: the tab shows it, and choosing it again is refused.
 startWith({timezone:'Mars/Olympus_Mons',display:{personality:'concise'}});
 await openAdvanced(page,'omar@example.com');
 const zone=row(page,'timezone');
 await expect(zone.locator('select')).toHaveValue('Mars/Olympus_Mons',{timeout:30000});
 await zone.locator('select').selectOption('Europe/London');
 await expect(page.locator('.toast')).toContainText(en('advancedSaved','timezone','Europe/London'));
 const written=puts(); const rowsBefore=settingRows(['timezone','display.personality']).length;
 await zone.locator('select').selectOption('Mars/Olympus_Mons');
 await expect(zone.locator('.adv-err')).toHaveText(en('advancedNotAChoice'));
 await expect(zone.locator('select')).toHaveAttribute('aria-describedby',(await zone.locator('.adv-err').getAttribute('id'))!);
 await expect(zone.locator('select')).toHaveValue('Europe/London');
 // A wrong type asked for directly is refused the same way, with the problem named.
 const wrong=await page.request.post('/api/agent-settings',{data:{company,agent:writer,setting:'memory.memory_char_limit',value:'many'}});
 expect([wrong.status(),await wrong.json()]).toEqual([400,{error:'settingInvalid',problem:'type'}]);
 expect(puts()).toBe(written);
 expect(writerConfig().timezone).toBe('Europe/London');
 // The Engine answers the write and keeps nothing: the row says so and goes back to the value before it.
 fake.settings.staleConfig=true;
 const personality=row(page,'display.personality').locator('input');
 await personality.fill('pirate');
 await personality.press('Enter');
 await expect(row(page,'display.personality').locator('.adv-err')).toHaveText(en('advancedNotKept'));
 await expect(personality).toHaveValue('concise');
 expect(writerConfig().display.personality).toBe('concise');
 expect(settingRows(['timezone','display.personality']).length).toBe(rowsBefore);
});

test('a refused family and a held key asked for directly are refused by the route, and a Member who is not an Administrator is refused', async({page})=>{
 startWith({});
 await openAdvanced(page,'omar@example.com');
 await expect(row(page,'bot_desktop.auto_start').locator('.adv-held')).toBeVisible({timeout:30000});
 await expect(row(page,'bot_desktop.auto_start').getByRole('switch')).toHaveCount(0);
 const written=puts();
 const family=await page.request.post('/api/agent-settings',{data:{company,agent:writer,setting:'auxiliary.vision.api_key',value:'sk-playwright-1212'}});
 expect([family.status(),await family.json()]).toEqual([403,{error:'settingNotAllowed'}]);
 const held=await page.request.post('/api/agent-settings',{data:{company,agent:writer,setting:'bot_desktop.auto_start',value:false}});
 expect([held.status(),await held.json()]).toEqual([409,{error:'settingHeld'}]);
 expect(puts()).toBe(written);
 const manager=await page.context().browser()!.newContext();
 const other=await manager.newPage();
 try {
  await signIn(other,'manager@example.com','/c/rs-learning/settings?section=account');
  const refused=await other.request.post('/api/agent-settings',{data:{company,agent:writer,setting:'display.personality',value:'pirate'}});
  expect(refused.status()).toBe(403);
 } finally { await manager.close(); }
 expect(puts()).toBe(written);
 expect(writerConfig().display?.personality).not.toBe('pirate');
});

test('a setting with a control elsewhere still changes from its own screen, and the change shows on the tab', async({page})=>{
 // The sub-agents' limit is drawn on the Models screen (#1055); the learning mode was this case's example until every
 // Agent learned by itself (#1483), and its two write approvals now read as held on the tab.
 startWith({delegation:{max_concurrent_children:3}});
 fake.settings.configSchema={...editable,fields:{...editable.fields,'delegation.max_concurrent_children':{type:'number',description:'Delegation → Max Concurrent Children',category:'delegation'}}};
 await signIn(page,'omar@example.com','/c/rs-learning/settings?section=models');
 const limit=page.locator(`#mdl-sub-${writer}-max_concurrent_children`);
 await expect(limit).toHaveValue('3',{timeout:30000});
 await hydrated(limit);
 // It waits in Each agent's closed row (#2705), under the Agent's sub-agent Advanced, closed until opened (#614).
 await page.locator('#md-each-head').click();
 await page.locator(`#mdl-sub-${writer}-advanced`).getByText('Advanced',{exact:true}).click();
 await expect(limit).toBeVisible();
 await limit.fill('4');
 await limit.blur();
 await expect.poll(()=>writerConfig().delegation?.max_concurrent_children).toBe(4);
 await page.goto(advanced);
 await expect(row(page,'delegation.max_concurrent_children').locator('input')).toHaveValue('4',{timeout:30000});
});

// #1213 (ADR 0036 item 8): once a change is kept, the row offers to apply that value to every Agent of the Company: one
// act through the Company-wide apply, nothing stored. Each Agent's profile in the Engine holds the value, each Agent's tab
// reads it, each Agent written is one Activity log row with the value before and after, and an Agent whose write is not
// kept is named while the others keep theirs.
const leadConfig=()=>fake.settings.profiles.get(co)!.config;
const leadRows=(key:string)=>JSON.parse(query(`select coalesce(jsonb_agg(jsonb_build_object('old',details->'old','new',details->'new','actor',actor_id) order by id),'[]') as rows
 from public.company_log where action='agent_setting_changed' and agent_id='${lead}' and details->>'setting'='${key}'`))[0].rows;
test('an Administrator applies a setting just changed to every Agent, each Agent\'s tab reads it, and an Agent not written is named', async({page})=>{
 startWith({display:{personality:'concise'}});
 fake.settings.profiles.get(co)!.config={...structuredClone(config),display:{personality:'warm'}};
 const before=leadRows('display.personality').length;
 await openAdvanced(page,'omar@example.com');
 const personality=row(page,'display.personality');
 await expect(personality.locator('.adv-every')).toHaveCount(0,{timeout:30000});
 await personality.locator('input').fill('pirate');
 await personality.locator('input').press('Enter');
 await expect(page.locator('.toast')).toContainText(en('advancedSaved','display.personality','pirate'));
 await personality.getByRole('button',{name:en('advancedApplyEvery')}).click();
 await expect(page.locator('.toast')).toContainText(en('advancedAppliedEvery','display.personality','pirate'));
 await expect(personality.locator('.adv-every')).toHaveCount(0);
 expect([leadConfig().display?.personality,writerConfig().display?.personality]).toEqual(['pirate','pirate']);
 expect(leadRows('display.personality').slice(before)).toEqual([{old:'warm',new:'pirate',actor:owner}]);
 // The main Agent's own tab reads its value from the Engine.
 await page.goto(`/c/rs-learning/settings?agent=${lead}&tab=advanced`);
 await expect(row(page,'display.personality').locator('input')).toHaveValue('pirate',{timeout:30000});
 // One Agent's write is not kept: it is named, applying again is still offered, and the other Agent holds the new value.
 fake.settings.configWriteFail.add(co);
 try {
  await page.goto(advanced);
  const again=row(page,'display.personality');
  await again.locator('input').fill('stoic',{timeout:30000});
  await again.locator('input').press('Enter');
  await again.getByRole('button',{name:en('advancedApplyEvery')}).click();
  await expect(again.locator('.adv-err')).toHaveText(en('settingsApplyNotWritten','Lead'));
  await expect(again.getByRole('button',{name:en('advancedApplyEvery')})).toBeVisible();
  expect([leadConfig().display?.personality,writerConfig().display?.personality]).toEqual(['pirate','stoic']);
 } finally { fake.settings.configWriteFail.delete(co); }
});

test('a refused family, a held key and a Member who is not an Administrator are refused by the route when applied to every Agent', async({page})=>{
 startWith({});
 await openAdvanced(page,'omar@example.com');
 await expect(row(page,'bot_desktop.auto_start').locator('.adv-held')).toBeVisible({timeout:30000});
 const written=puts();
 const family=await page.request.post('/api/agent-settings',{data:{company,setting:'auxiliary.vision.api_key',value:'sk-playwright-1213',every:true}});
 expect([family.status(),await family.json()]).toEqual([403,{error:'settingNotAllowed'}]);
 const held=await page.request.post('/api/agent-settings',{data:{company,setting:'bot_desktop.auto_start',value:false,every:true}});
 expect([held.status(),await held.json()]).toEqual([409,{error:'settingHeld'}]);
 const wrong=await page.request.post('/api/agent-settings',{data:{company,setting:'memory.memory_char_limit',value:'many',every:true}});
 expect([wrong.status(),await wrong.json()]).toEqual([400,{error:'settingInvalid',problem:'type'}]);
 const withAgent=await page.request.post('/api/agent-settings',{data:{company,agent:writer,setting:'display.personality',value:'x',every:true}});
 expect(withAgent.status()).toBe(400);
 expect(puts()).toBe(written);
 const manager=await page.context().browser()!.newContext();
 const other=await manager.newPage();
 try {
  await signIn(other,'manager@example.com','/c/rs-learning/settings?section=account');
  const refused=await other.request.post('/api/agent-settings',{data:{company,setting:'display.personality',value:'pirate',every:true}});
  expect(refused.status()).toBe(403);
 } finally { await manager.close(); }
 expect(puts()).toBe(written);
});
