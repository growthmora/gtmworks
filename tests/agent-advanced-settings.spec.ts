import { test, expect, freshSeed, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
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
 fake.settings.profiles.set(co,profile());
 fake.settings.profiles.set(writerProfile,profile());
 fake.settings.configSchema=schema;
 query(`do $$ begin
  insert into public.agent_profiles(agent_id,company_id,tools_confirmed) values ('${writer}','${company}',true);
  insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values
   ('${lead}','${company}','e9110000-0000-0000-0000-000000000011','Lead','General',true,'${co}'),
   ('${writer}','${company}','e9110000-0000-0000-0000-000000000012','Writer','Writing',false,'${writerProfile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${co}',true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','20000000-0000-0000-0000-000000000002','${writer}');
 end $$;`);
});
test.afterEach(()=>{ fake.settings.managedDelay=null; query(`update public.people set language='en' where id='${owner}'`); });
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
 await expect(row(page,'agent.service_tier').locator('.adv-val')).toHaveText('auto');
 await row(page,'agent.service_tier').locator('.adv-choices summary').click();
 await expect(row(page,'agent.service_tier').locator('.adv-choices .panel-row__d')).toHaveText('—, fast, auto');
 // A setting with a control elsewhere shows here too, with its real value; one only the Engine names shows as well.
 await expect(row(page,'model').locator('.adv-val')).toHaveText('openai/gpt-5.5');
 await expect(row(page,'zeta.made_up_for_1211').locator('.adv-val')).toHaveText('42');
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
