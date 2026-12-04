import { test, expect, freshSeed, type Page, laneRowsAsync } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { profileConfig } from '../lib/agent-toolsets.mjs';

// #938 (spec #935), on the app: the default model and the learning mode are applied to every Agent, and no Agent follows
// the Company. RS Learning was updated from a release that stored each Agent's choice: the database still says the Critic
// chose Claude Opus and "Asks first", while its profile runs on ChatGPT and learns on its own, as Lead's does. The update
// writes nothing to the Engine, and every Agent's page shows what its profile holds. An Administrator then applies Claude
// Sonnet as the default model, and "Asks first" as the learning mode, after a confirmation that names each Agent written
// over: every Agent's profile holds each, each Agent's page shows each, the Company's shared space is never written and no
// choice is stored. The Critic set alone to another model is counted as differing and keeps it until the next apply
// writes over it. An Agent the main Agent makes starts with the main Agent's model and learning mode (the worker's own
// path is company-profiles.test.mjs's). A Manager reads both and cannot apply either.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const rows=<T,>(sql:string)=>{ const out=JSON.parse(query(sql)); return (Array.isArray(out)?out:out.rows) as T[]; };
const fixture=JSON.parse(readFileSync('tests/engine-schema.json','utf8'));
const company='10000000-0000-0000-0000-000000000001';
const hex=company.replaceAll('-','');
const space=`cs-${hex}`; const co=`co-${hex}`;
const omar='20000000-0000-0000-0000-000000000001'; const manager='20000000-0000-0000-0000-000000000002';
const lead=randomUUID(); const critic=randomUUID();
const criticProfile=`ag-${critic.replaceAll('-','')}`;
const idOf=(made:string)=>made.slice(3).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/,'$1-$2-$3-$4-$5');
const sonnet='anthropic/claude-sonnet-4-6'; const gpt='openai-codex/gpt-5.5';
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.configDefaults=fixture.defaults;
 fake.settings.configSchema={fields:fixture.schema,category_order:[]};
 const profile=(config:object={})=>({soul:'',provider:'openai-codex',model:'gpt-5.5',key:fake.settings.key,config,credentials:{}});
 fake.settings.profiles.set(space,profile());
 fake.settings.profiles.set(co,profile());
 fake.settings.profiles.set(criticProfile,profile(profileConfig(criticProfile)));
 // The main Agent's profile holds gtmworks's plugin, loaded, so it makes an Agent when the Administrator asks (#885).
 fake.settings.fileBytes.set(`/opt/data/profiles/${co}/plugins/gtmworks/dashboard/plugin_api.py`,{body:Buffer.from('# plugin route\n')});
 fake.settings.pluginsLoaded.set(co,'gtmworks plugin.');
 fake.settings.agentAsks=input=>/an agent for the newsletter/i.test(input)?{name:'Writer',speciality:'Writes the newsletter.',instructions:'You write the newsletter.'}:null;
 fake.settings.defaultCredentials['openai-codex']='codex-token-playwright-apply-0123';
 fake.settings.defaultCredentials.anthropic='claude-token-playwright-apply-0123';
 fake.settings.subscriptionModels['openai-codex']=['gpt-5.5'];
 fake.settings.subscriptionModels.anthropic=['claude-opus-4-6','claude-sonnet-4-6'];
 query(`update public.people set language='en' where id in ('${omar}','${manager}')`);
 // The previous release's stored choices: the Critic "chose" Opus and "Asks first", which its profile does not hold.
 query(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead','General',true,'${co}');
  insert into public.agent_profiles(agent_id,company_id,tools_confirmed,skills_shared,model_choice,learning_mode_choice) values ('${critic}','${company}',true,true,'anthropic/claude-opus-4-6','ask');
  insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values ('${critic}','${company}','${randomUUID()}','Critic','Reviews',false,'${criticProfile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed,skills_shared) values ('${company}','${co}',true,true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false,skills_shared=true;
  insert into public.company_shared_spaces(company_id,folder) values ('${company}','/opt/data/profiles/${space}/skills') on conflict do nothing;
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

const modelAt=(profile:string)=>{ const found=fake.settings.profiles.get(profile); return found?`${found.provider}/${found.model}`:null; };
const approvalsAt=(profile:string)=>{ const config=fake.settings.profiles.get(profile)?.config??{}; return [config.memory?.write_approval??false,config.skills?.write_approval??false]; };
// Every Engine write of a model or a config that holds a write approval, since `from`.
const settingWrites=(from:number)=>fake.settings.managementRequests.slice(from).filter(request=>request.method==='PUT'&&(String(request.path).endsWith('/model')||
 (String(request.path).startsWith('/api/config')&&JSON.stringify(request.body??{}).includes('write_approval'))));
const stored=()=>rows<{model:string|null,learning:string|null}>(`select model_choice as model,learning_mode_choice as learning from public.agent_profiles where agent_id='${critic}'`)[0];
// An Agent's page shows its profile's model and learning mode, as facts or its own control.
async function agentPage(page:Page,agent:string) {
 await page.goto(`/c/rs-learning/settings?section=agents&agent=${agent}`);
 const learning=page.locator('#set-learning-val');
 await expect(learning).not.toHaveText('',{timeout:30000});
 return {model:page.locator('#set-model'),learning};
}
// A control does nothing until React hydrated it: wait until it has its handlers.
const hydrated=(page:Page,id:string)=>page.waitForFunction(id=>{ const element=document.getElementById(id); return !!element&&Object.getOwnPropertyNames(element).some(name=>name.startsWith('__reactProps$')); },id);
// The Administrator picks a value and presses the section's Apply; the confirmation names the Agents written over.
async function apply(page:Page,{choice,button,over}:{choice:string,button:string,over:string[]}) {
 await expect(page.locator(`#${choice}`)).toBeVisible({timeout:30000});
 await hydrated(page,choice);
 await page.locator(`#${choice}`).click();
 await expect(page.locator(`#${choice}`)).toHaveAttribute('aria-checked','true');
 await page.locator(`#${button}`).click();
 const dialog=page.locator('dialog.cf-dlg');
 await expect(dialog).toBeVisible();
 expect(await dialog.locator('.cf-row').allTextContents()).toEqual(over);
 const answered=page.waitForResponse(response=>response.request().method()==='POST'&&new URL(response.url()).pathname==='/api/agent-settings');
 await dialog.getByRole('button',{name:'Apply to every agent'}).click();
 expect((await answered).status()).toBe(200);
}

test('after the update every Agent\'s page shows the model and mode its profile holds, and nothing was written', async({page},testInfo)=>{
 const from=fake.settings.managementRequests.length;
 // The worker keeps running its passes meanwhile; none of them writes a stored choice back.
 await page.waitForTimeout(12000);
 await signIn(page,'omar@example.com','/c/rs-learning/settings?section=models');
 await expect(page.locator('#md-default-held')).toHaveText(`Every agent runs on ${gpt}.`,{timeout:30000});
 for(const agent of [lead,critic]) {
  const shown=await agentPage(page,agent);
  await expect(shown.model.getByRole('radio',{name:/^gpt-5\.5/})).toHaveAttribute('aria-checked','true');
  await expect(shown.learning).toHaveText('Learns on its own');
 }
 await testInfo.attach('agent-page-after-update',{body:await page.locator('#set-h-thinks').screenshot(),contentType:'image/png'});
 await page.goto('/c/rs-learning/settings?section=learning');
 await expect(page.locator('#ln-co-held')).toHaveText('Every agent: Learns on its own.',{timeout:30000});
 expect(settingWrites(from),'the update writes nothing to the Engine').toEqual([]);
 expect([modelAt(criticProfile),approvalsAt(criticProfile)]).toEqual([gpt,[false,false]]);
 // No screen says an Agent follows the Company, in either language.
 for(const language of ['en','ar']) {
  query(`update public.people set language='${language}' where id='${omar}'`);
  for(const at of ['/c/rs-learning/settings?section=models','/c/rs-learning/settings?section=learning',`/c/rs-learning/settings?section=agents&agent=${critic}`]) {
   await page.goto(at);
   await expect(page.locator('.dp-sec').first()).toBeVisible({timeout:30000});
   await page.waitForLoadState('networkidle');
   const text=await page.locator('body').innerText();
   for(const said of ['Follows the default','Follow the company','ماشي على الافتراضي','زي الشركة']) expect(text,`${at} in ${language}`).not.toContain(said);
  }
 }
 query(`update public.people set language='en' where id='${omar}'`);
});

test('an Administrator applies a default model, then a learning mode, and each Agent\'s page shows each; nothing is stored', async({page},testInfo)=>{
 await signIn(page,'omar@example.com','/c/rs-learning/settings?section=models');
 await apply(page,{choice:'mdl-def-anthropic-claude-sonnet-4-6',button:'md-default-apply',over:['Lead','Critic']});
 await expect(page.getByText('Default model applied to every agent.')).toBeVisible();
 await expect(page.locator('#md-default-held')).toHaveText(`Every agent runs on ${sonnet}.`);
 await testInfo.attach('default-model-applied',{body:await page.locator('#md-default').screenshot(),contentType:'image/png'});
 for(const profile of [co,criticProfile]) expect(modelAt(profile),profile).toBe(sonnet);
 expect(modelAt(space),'the shared space holds no model for Agents to follow').toBe(gpt);

 await page.goto('/c/rs-learning/settings?section=learning');
 await apply(page,{choice:'ln-co-ask',button:'ln-co-apply',over:['Lead','Critic']});
 await expect(page.getByText('Learning mode applied to every agent.')).toBeVisible();
 await expect(page.locator('#ln-co-held')).toHaveText('Every agent: Asks first.');
 await testInfo.attach('learning-mode-applied',{body:await page.locator('#ln-co').screenshot(),contentType:'image/png'});
 for(const profile of [co,criticProfile]) expect(approvalsAt(profile),profile).toEqual([true,true]);
 expect(approvalsAt(space),'the shared space holds no mode for Agents to follow').toEqual([false,false]);

 for(const agent of [lead,critic]) {
  const shown=await agentPage(page,agent);
  await expect(shown.model.getByRole('radio',{name:/^claude-sonnet-4-6/})).toHaveAttribute('aria-checked','true');
  await expect(shown.learning).toHaveText('Asks first');
 }
 // The stored choices stay as the previous release left them, unread.
 expect(stored()).toEqual({model:'anthropic/claude-opus-4-6',learning:'ask'});
 // Each Agent written is one Activity row per setting it changed.
 const logged=rows<{agent:string,setting:string}>(`select a.name as agent,l.details->>'setting' as setting from public.company_log l join public.hermes_agents a on a.id=l.agent_id
  where l.company_id='${company}' and l.action='agent_setting_changed' order by l.id`);
 expect(logged.map(row=>`${row.agent}:${row.setting}`)).toEqual(['Lead:model','Critic:model','Lead:memory.write_approval','Lead:skills.write_approval','Critic:memory.write_approval','Critic:skills.write_approval']);
});

test('an Agent set alone to another model is counted as differing and keeps it until an apply is confirmed', async({page},testInfo)=>{
 await signIn(page,'omar@example.com',`/c/rs-learning/settings?section=agents&agent=${critic}`);
 const models=page.locator('#set-model');
 await expect(models.getByRole('radio',{name:/^gpt-5\.5/})).toBeVisible({timeout:30000});
 await expect(async()=>{
  await models.getByRole('radio',{name:/^gpt-5\.5/}).click();
  await expect.poll(()=>modelAt(criticProfile),{timeout:3000}).toBe(gpt);
 }).toPass({timeout:30000});
 // It stays as set: a while later, and after a read of the page, nothing wrote it back.
 await page.waitForTimeout(12000);
 expect(modelAt(criticProfile)).toBe(gpt);
 expect(modelAt(co)).toBe(sonnet);
 await page.goto('/c/rs-learning/settings?section=models');
 await expect(page.locator('#md-default-held')).toHaveText(`1 of 2 agents run on a different model from ${sonnet}.`,{timeout:30000});
 await testInfo.attach('default-model-one-differs',{body:await page.locator('#md-default').screenshot(),contentType:'image/png'});
 // Cancel writes nothing; an apply confirmed writes over it.
 await hydrated(page,'md-default-apply');
 await page.locator('#md-default-apply').click();
 const dialog=page.locator('dialog.cf-dlg');
 await expect(dialog).toContainText('1 agents run on another model. Applying writes over it:');
 expect(await dialog.locator('.cf-row').allTextContents()).toEqual(['Critic']);
 await dialog.getByRole('button',{name:'Cancel'}).click();
 await expect(dialog).toHaveCount(0);
 expect(modelAt(criticProfile)).toBe(gpt);
 await apply(page,{choice:'mdl-def-anthropic-claude-sonnet-4-6',button:'md-default-apply',over:['Critic']});
 await expect(page.locator('#md-default-held')).toHaveText(`Every agent runs on ${sonnet}.`);
 expect(modelAt(criticProfile)).toBe(sonnet);
});

test('a new Agent the main Agent makes starts with the main Agent\'s model and learning mode, and its page shows both', async({page})=>{
 await signIn(page,'omar@example.com',`/c/rs-learning/chat/${lead}`);
 const field=page.locator('.composer__input');
 await field.fill('Make me an agent for the newsletter');
 await field.press('Enter');
 await expect.poll(()=>fake.settings.agentsMade.length,{timeout:30000}).toBe(1);
 const writerProfile=fake.settings.agentsMade[0]; const writer=idOf(writerProfile);
 expect([modelAt(writerProfile),approvalsAt(writerProfile)]).toEqual([sonnet,[true,true]]);
 await expect.poll(async()=>(await laneRowsAsync(`select 1 from public.hermes_agents where id='${writer}'`)).length,{timeout:30000}).toBe(1);
 // Its page shows both. (A profile the worker makes for an Agent's row is company-profiles.test.mjs's: the suite's
 // worker is not self-hosted.)
 const shown=await agentPage(page,writer);
 await expect(shown.learning).toHaveText('Asks first');
 await expect(shown.model.getByRole('radio',{name:/^claude-sonnet-4-6/})).toHaveAttribute('aria-checked','true');
});

test('a Manager reads the default model and the learning mode with no control, and cannot apply either', async({page})=>{
 await signIn(page,'manager@example.com','/c/rs-learning/settings?section=models');
 const section=page.locator('#md-default');
 await expect(page.locator('#md-default-held')).toHaveText(`Every agent runs on ${sonnet}.`,{timeout:30000});
 await expect(section.getByRole('radio')).toHaveCount(0);
 await expect(section.getByRole('button',{name:'Apply to every agent'})).toHaveCount(0);
 const from=fake.settings.managementRequests.length;
 const refused=await page.evaluate(async company=>Promise.all([{setting:'model',value:'openai-codex/gpt-5.5'},{mode:'auto'}].map(async body=>
  (await fetch('/api/agent-settings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,...body})})).status)),company);
 expect(refused).toEqual([403,403]);
 expect(settingWrites(from)).toEqual([]);
 await page.goto('/c/rs-learning/settings?section=learning');
 await expect(page.locator('#ln-co-held')).toHaveText('Every agent: Asks first.',{timeout:30000});
 await expect(page.locator('#ln-co-apply')).toHaveCount(0);
 await expect(page.getByText('Only an Administrator changes how the agents learn.')).toBeVisible();
});
