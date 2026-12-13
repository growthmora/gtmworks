import { test, expect, freshSeed, type Locator, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { laneHermes } from './lane-hermes';
import { giveSharedSpace } from './shared-space';
import { signIn } from './sign-in';
import { hydrated } from './hydrated';
import { openRow } from './settings-row';
import { settled } from './settled';
import { readFile } from 'node:fs/promises';
import { serverLogOf } from './lane.mjs';

// #29, on the app: the Owner gives a provider key, applies the Company's default model to every Agent (#938: written to
// each Agent's profile, never the shared space, nothing stored) and chooses one Agent's own, and reads every Agent's
// sub-agent settings (#1055: every Agent has them, and no page draws a switch); each Engine write names the profile it
// belongs to and is logged. A Manager and a Contributor read every value with no control, and the server refuses them too.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const company='10000000-0000-0000-0000-000000000001';
const hex=company.replaceAll('-','');
const space=`cs-${hex}`; const co=`co-${hex}`; const lead='e9100000-0000-0000-0000-000000000001'; const writer='e9100000-0000-0000-0000-000000000002'; const writerProfile=`ag-${writer.replaceAll('-','')}`;
const key='sk-ant-playwright-never-drawn-0123456789abcdef';
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 const profile=(provider:string,model:string)=>({soul:'',provider,model,key:fake.settings.key,config:{},credentials:{},env:{OPENROUTER_API_KEY:key}});
 await giveSharedSpace(fake,company,profile('openrouter','openai/gpt-5.5'));
 fake.settings.profiles.set(co,profile('openrouter','openai/gpt-5.5'));
 fake.settings.profiles.set(writerProfile,profile('openrouter','openai/gpt-5.5'));
 // The Engine's schema and defaults for the sub-agent settings, as the pinned release serves them (#125).
 fake.settings.configDefaults={delegation:{model:'',provider:'',max_concurrent_children:10,reasoning_effort:'',max_spawn_depth:1}};
 fake.settings.configSchema={fields:{
  'delegation.model':{type:'string'},'delegation.provider':{type:'string'},
  'delegation.max_concurrent_children':{type:'number'},'delegation.max_spawn_depth':{type:'number'},
  'delegation.reasoning_effort':{type:'select',options:['','minimal','low','medium','high','xhigh','max','ultra']},
 },category_order:[]};
 query(`do $$ begin
  insert into public.agent_profiles(agent_id,company_id,tools_confirmed) values ('${writer}','${company}',true);
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
   ('e9100000-0000-0000-0000-000000000001','${company}','e9100000-0000-0000-0000-000000000011','Lead',true,'${co}'),
   ('${writer}','${company}','e9100000-0000-0000-0000-000000000012','Writer',false,'${writerProfile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed,skills_shared) values ('${company}','${co}',true,true);
  -- The Manager and the Contributor are shown the Writer, so they read its own model and switch (#15).
  insert into public.member_agent_access(company_id,person_id,agent_id) values
   ('${company}','20000000-0000-0000-0000-000000000002','${writer}'),
   ('${company}','20000000-0000-0000-0000-000000000003','${writer}');
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

const language=(sql:string)=>query(sql);
const openModels=(page:Page,email:string)=>signIn(page,email,'/c/rs-learning/settings?section=models');
// "Give a key" opens the field; a click before React has hydrated does nothing, so it is repeated until the field opens.
const openKeyField=(row:Locator)=>expect(async()=>{
 if(!await row.locator('#mdl-key-anthropic-value').count()) await row.getByRole('button',{name:'Give a key'}).click();
 await expect(row.locator('#mdl-key-anthropic-value')).toBeVisible({timeout:2000});
}).toPass({timeout:30000});

test('the Owner gives a provider key and the Engine holds it; the page never draws it', async({page})=>{
 language(`update public.people set language='en' where id='20000000-0000-0000-0000-000000000001'`);
 await openModels(page,'omar@example.com');
 // A provider with no key is connected from the list's last row, Add an account, a dialog with a grid of logos (#617, #2705).
 await expect(async()=>{ await page.locator('#pv-row-add').click(); await expect(page.locator('.pv-add')).toBeVisible({timeout:2000}); }).toPass({timeout:30000});
 await page.locator('#pv-add-key-anthropic').click();
 const row=page.locator('#mdl-key-row-anthropic');
 await expect(row.locator('#mdl-key-anthropic-state')).toHaveText('No key yet');
 await openKeyField(row);
 await page.locator('#mdl-key-anthropic-value').fill(key);
 await row.getByRole('button',{name:'Save key'}).click();
 // The key is then a Provider of its own, whose details open in the row's place, with no field left.
 await expect(page.locator('#pv-d-key-anthropic #mdl-key-anthropic-state')).toHaveText('A key is set');
 await expect(page.locator('#mdl-key-anthropic-value')).toHaveCount(0);
 expect(fake.settings.profiles.get(space)?.env?.ANTHROPIC_API_KEY).toBe(key);
 expect(await page.content()).not.toContain(key);
 expect(await page.content()).not.toContain(key.slice(-6));
});

// The Administrator opens the Default model's row and picks a model: it is applied to every Agent at once, with Undo
// (#938, #2705).
async function applyDefault(page:Page,name:RegExp) {
 const head=page.locator('#md-default-head');
 await hydrated(head);
 if(await head.getAttribute('aria-expanded')!=='true') await head.click();
 const answered=page.waitForResponse(response=>response.request().method()==='POST'&&new URL(response.url()).pathname==='/api/agent-settings');
 const choice=page.locator('#md-default-body').getByRole('radio',{name});
 await choice.click();
 await expect(choice).toHaveAttribute('aria-checked','true');
 expect((await answered).status()).toBe(200);
}
// A model is shown by its own name, never the Engine's provider/model id (#2700): the Agent's row holds that name, and
// a Reasoning level after it when the profile sets one.
// The provider and model a profile holds, as the Engine keeps them: the page names only the model, so each save is
// checked here for its provider too (#2939).
const heldAt=(profile:string)=>{ const held=fake.settings.profiles.get(profile); return held&&`${held.provider}/${held.model}`; };
const shownAs=(model:string)=>new RegExp(`^${model.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}( · .+)?$`);
const storedChoices=()=>JSON.parse(query(`select coalesce((select model_choice from public.agent_profiles where agent_id='${writer}'),'-') as writer,coalesce((select model_choice from public.company_profiles where company_id='${company}'),'-') as lead`))[0];

test('the Owner applies the Company default and chooses one Agent\'s own model, each read back and logged', async({page})=>{
 language(`update public.people set language='en' where id='20000000-0000-0000-0000-000000000001'`);
 await openModels(page,'omar@example.com');
 // The model rows are drawn by the same section that holds the switch: a click before React has hydrated them does
 // nothing, so the default model is chosen only once it has its handlers.
 await hydrated(page.locator('[id^="mdl-sub-"]').first());
 // The key given above gave both Agents a model of its own: one for all, read from their profiles, which the row's value
 // names when every Agent holds it (#2705).
 await expect(page.locator('#md-default-value')).toHaveText(/\S/);
 await expect(page.locator('#md-default-held')).toHaveCount(0);
 // OpenRouter's entry (`anthropic/claude-opus-4.6`), not Anthropic's own `claude-opus-4-6` the same test's key adds.
 await applyDefault(page,/^anthropic\/claude-opus-4\.6/);
 await expect.poll(()=>heldAt(co)).toBe('openrouter/anthropic/claude-opus-4.6');
 await expect.poll(()=>heldAt(writerProfile)).toBe('openrouter/anthropic/claude-opus-4.6');
 expect(fake.settings.profiles.get(space)?.model,'the shared space holds no model for Agents to follow').toBe('openai/gpt-5.5');
 await expect(page.locator('#md-default-value')).toHaveText('anthropic/claude-opus-4.6');
 // #2997: the Writer's own choices are read once the Owner reaches for its picker, not with the section's first read.
 // Each agent's own model is in its closed row.
 await openRow(page,'each');
 const writerModel=page.getByRole('combobox',{name:'Model for Writer'});
 await writerModel.hover();
 await writerModel.selectOption({label:'openai/gpt-5.5'});
 await expect.poll(()=>heldAt(writerProfile)).toBe('openrouter/openai/gpt-5.5');
 // The page shows the model the Agent's profile holds at once (#661), and the log row is there once its "Saving" goes.
 await expect(page.locator(`#mdl-agent-${writer}-model`)).toHaveText(shownAs('openai/gpt-5.5'));
 await expect(page.locator(`#mdl-agent-${writer}-saving`)).toHaveCount(0);
 await expect(page.locator('#md-default-held')).toHaveText('A different model from anthropic/claude-opus-4.6 on 1 of the two agents.');
 expect(storedChoices(),'no choice is stored').toEqual({writer:'-',lead:'-'});
 const rows=JSON.parse(query(`select details->>'setting' as setting from public.company_log where source='hermes_agent_audit' and action='agent_setting_changed' order by id`)) as {setting:string}[];
 expect(rows.filter(row=>row.setting==='model').length).toBeGreaterThanOrEqual(3);
 await expect(page.getByRole('dialog',{name:'Settings'})).not.toContainText('Follows the default');
});

test('the Owner changes the main Agent\'s model from its own page; it stays until the default is applied again', async({page})=>{
 language(`update public.people set language='en' where id='20000000-0000-0000-0000-000000000001'`);
 // #425: Lead keeps the Company's `co-` profile, and that profile is its own (ADR 0016).
 await signIn(page,'omar@example.com',`/c/rs-learning/settings?agent=${lead}`);
 const models=page.getByRole('radiogroup',{name:/Lead/});
 await expect(models).toBeVisible();
 await expect(async()=>{
  await models.getByRole('radio',{name:/^openai\/gpt-5\.5/}).click();
  await expect.poll(()=>heldAt(co),{timeout:3000}).toBe('openrouter/openai/gpt-5.5');
 }).toPass({timeout:30000});
 expect(storedChoices()).toEqual({writer:'-',lead:'-'});
 // Lead now runs on what the Writer runs on; the default applied again writes over both, naming them first.
 await page.goto('/c/rs-learning/settings?section=models');
 await hydrated(page.locator('[id^="mdl-sub-"]').first());
 await expect(page.locator(`#mdl-agent-${lead}-model`)).toHaveText(shownAs('openai/gpt-5.5'));
 await applyDefault(page,/^anthropic\/claude-opus-4\.6/);
 await expect.poll(()=>heldAt(co)).toBe('openrouter/anthropic/claude-opus-4.6');
 await expect.poll(()=>heldAt(writerProfile)).toBe('openrouter/anthropic/claude-opus-4.6');
 await expect(page.locator(`#mdl-agent-${lead}-model`)).toHaveText(shownAs('anthropic/claude-opus-4.6'));
 expect(fake.settings.profiles.get(space)?.model).toBe('openai/gpt-5.5');
});

test('no Agent draws a sub-agents switch, every Agent has the Engine\'s sub-agent settings, and an old cached write changes nothing', async({page,browser})=>{
 language(`update public.people set language='en' where id in ('20000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000004')`);
 await openModels(page,'omar@example.com');
 await hydrated(page.locator('[id^="mdl-sub-"]').first());
 // #1055: every Agent has sub-agents, so no page draws the switch that turned them on for one.
 await expect(page.getByRole('switch',{name:'Sub-agents'})).toHaveCount(0);
 await expect(page.locator(`#mdl-sub-${writer}`)).toHaveCount(0);
 await expect(page.locator(`#mdl-sub-${writer}-state`)).toHaveCount(0);
 // The Engine's sub-agent settings wait in Each agent's closed row (#2705), under Advanced, closed until the Owner opens
 // it (#614), for every Agent.
 await openRow(page,'each');
 const advanced=page.locator(`#mdl-sub-${writer}-advanced`);
 await expect(advanced).not.toHaveAttribute('open');
 await expect(advanced.getByLabel('Sub-agent effort')).toBeHidden();
 await advanced.getByText('Advanced',{exact:true}).click();
 await expect(advanced.getByLabel('Sub-agent effort')).toBeVisible();
 await expect(advanced.getByText('The agent engine’s default is 10 at once.')).toBeVisible();
 // A Manager sees the same settings and no control, and an old cached page's switch write changes nothing.
 const manager=await browser.newContext(); const reader=await manager.newPage();
 await openModels(reader,'manager@example.com');
 await expect(reader.getByRole('switch',{name:'Sub-agents'})).toHaveCount(0);
 await expect(reader.locator(`#mdl-sub-${writer}-advanced`)).toHaveCount(1);
 // A real per-Agent setting is refused by the server's Owner check, not only by the page.
 const refused=await reader.request.post('/api/agent-settings',{data:{company,agent:writer,setting:'delegation.max_concurrent_children',value:4}});
 expect(refused.status()).toBe(403);
 // An old cached page's switch write is also refused, and changes nothing: the setting is gone (400), even for the Owner.
 const stale=await page.request.post('/api/agent-settings',{data:{company,agent:writer,setting:'subagents',value:false}});
 expect(stale.status()).toBe(400);
 await manager.close();
 // A Contributor reads the key states and the models, with no control. A Viewer has no company section at all
 // (#26 and the reference's sovSecs keep "Subscription and models" from a Viewer), and settings-overlay.spec proves that.
 const contributor=await browser.newContext(); const see=await contributor.newPage();
 await openModels(see,'reviewer@example.com');
 // The section's parts arrive in streamed segments that hydrate into place: wait for the key row to be shown.
 await expect(async()=>{ await see.locator('#pv-row-key-anthropic').click(); await expect(see.locator('#mdl-key-row-anthropic')).toBeVisible({timeout:2000}); }).toPass({timeout:30000});
 await expect(see.locator('#mdl-key-anthropic-state')).toHaveText('A key is set');
 await expect(see.getByRole('button',{name:'Save key'})).toHaveCount(0);
 await expect(see.getByRole('combobox',{name:'Model for Writer'})).toHaveCount(0);
 await expect(see.locator('#mdl-agent-'+writer+'-model')).toHaveText(shownAs('anthropic/claude-opus-4.6'));
 await contributor.close();
});

test('every provider and subscription shows its logo from the install, in both themes', async({page},testInfo)=>{
 language(`update public.people set language='en' where id='20000000-0000-0000-0000-000000000001'`);
 const origin=new URL(testInfo.project.use.baseURL!).origin;
 const outside:string[]=[];
 page.on('request',request=>{ if(request.resourceType()==='image'&&new URL(request.url()).origin!==origin) outside.push(request.url()); });
 await openModels(page,'omar@example.com');
 for(const theme of ['light','dark'] as const) {
  await page.emulateMedia({colorScheme:theme});
  if(theme==='dark') { language(`update public.people set language='ar' where id='20000000-0000-0000-0000-000000000001'`); await page.reload(); }
  // What is not connected yet, in Add an account behind the list's last row (#617, #2705): each subscription and provider a
  // tile with its mark beside its name (the mark is the name's picture, so it is not read out again).
  const add=page.locator('.pv-add');
  await expect(async()=>{ await page.locator('#pv-row-add').click(); await expect(add).toBeVisible({timeout:2000}); }).toPass({timeout:30000});
  const tiles=add.locator('.pv-add__tile');
  await expect(tiles.first()).toBeVisible();
  for(const tile of await tiles.all()) {
   await expect(tile.locator('.tool-tile')).toBeVisible();
   await expect(tile.locator('.pv-add__name')).not.toBeEmpty();
  }
  await expect.poll(()=>add.locator('img.tool-logo').evaluateAll(images=>images.length>0&&images.every(image=>(image as HTMLImageElement).complete&&(image as HTMLImageElement).naturalWidth>0))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(add).toHaveCount(0);
  // A held one shows its mark in its row, beside its name.
  const held=page.locator('.pv-row[id^="pv-row-key-"], .pv-row[id^="pv-row-sub-"]');
  for(const row of await held.all()) await expect(row.locator('.tool-tile .tool-logo')).toBeVisible();
  await page.locator('#md-providers').scrollIntoViewIfNeeded();
  await testInfo.attach(`models-${theme}`,{body:await page.screenshot({fullPage:true}),contentType:'image/png'});
 }
 expect(outside).toEqual([]);
});

// #661: a model choice shows at once. With the Engine's write held back 3 s, the chosen row is marked and says "Saving"
// within 150 ms of the click, nothing goes grey, and once the Engine answers the row is confirmed with no read of the
// page: neither the chat behind the window nor any other settings section is read again.
const writerPage=(page:Page)=>signIn(page,'omar@example.com',`/c/rs-learning/settings?agent=${writer}`);
const modelRow=(page:Page,model:string)=>page.getByRole('radiogroup',{name:/Writer/}).getByRole('radio',{name:new RegExp(`^${model.replaceAll('.','\\.').replaceAll('/','\\/')}`)});
// Clicks the row in the page itself and times, frame by frame, how long until it is marked and says Saving.
const markedWithin=(page:Page,model:string)=>page.evaluate(model=>new Promise<number>(resolve=>{
 const row=document.getElementById(`set-model-openrouter-${model}`)!;
 const start=performance.now(); row.click();
 const check=()=>{ if(row.getAttribute('aria-checked')==='true'&&row.querySelector('.is-saving')) resolve(performance.now()-start); else requestAnimationFrame(check); };
 check();
}),model);
// Every page read the router makes (an RSC request), from the moment it is started.
const pageReads=(page:Page)=>{ const reads:string[]=[]; page.on('request',request=>{ if(request.headers()['rsc']==='1'||request.url().includes('_rsc=')) reads.push(request.url()); }); return reads; };
// A link reads its page only when pointed at, focused or touched (lib/link.tsx), so nothing should be read once the page
// is drawn: wait until no read has started for 2 s, so only reads after the save are counted.
async function prefetchesSettled(reads:string[]) {
 let seen=-1;
 await expect.poll(()=>{ const now=reads.length; const still=now===seen; seen=now; return still; },{timeout:30000,intervals:[2000]}).toBe(true);
 return reads.length;
}

test('a model choice is marked and says Saving at once while the Engine writes it, then is confirmed with no page read', async({page})=>{
 language(`update public.people set language='en' where id='20000000-0000-0000-0000-000000000001'`);
 const reads=pageReads(page);
 await writerPage(page);
 const before=fake.settings.profiles.get(writerProfile)?.model;
 const next=before==='openai/gpt-5.5'?'anthropic/claude-opus-4.6':'openai/gpt-5.5';
 await expect(modelRow(page,before!)).toHaveAttribute('aria-checked','true');
 // A click before React has hydrated the rows does nothing.
 await hydrated(page.locator('#set-model [role=radio]').first());
 const drawn=await prefetchesSettled(reads);
 fake.settings.modelWriteDelay=3000;
 try {
  expect(await markedWithin(page,next)).toBeLessThan(150);
  await expect(page.locator('#set-model-saving')).toHaveText('Saving…');
  await expect(page.locator('#set-model [role=radio]:disabled')).toHaveCount(0);
  await expect(modelRow(page,before!)).toHaveAttribute('aria-checked','false');
  // Confirmed once the Engine answers and the route has read the model back: the mark stays and Saving goes.
  await expect(page.locator('#set-model-saving')).toHaveCount(0,{timeout:10000});
  await expect(modelRow(page,next)).toHaveAttribute('aria-checked','true');
  expect(fake.settings.profiles.get(writerProfile)?.model).toBe(next);
  // The page's parts read nothing more once the save is confirmed: the Agent's page says it has settled.
  await settled(page.locator('#sov-agent-panel'),'the Agent page');
  expect(reads.slice(drawn),'no page is read again after the save').toEqual([]);
 } finally { fake.settings.modelWriteDelay=0; }
 // The save's steps are one line of the web log (docs/production-logs.md: agent_setting_saved), the Engine's 3 s in its
 // write step, and no value in it.
 const saved=async()=>(await readFile(serverLogOf(),'utf8').catch(()=>'')).split('\n').filter(entry=>entry.includes('"agent_setting_saved"')&&entry.includes(company)).map(entry=>JSON.parse(entry.slice(entry.indexOf('{'))) as {setting:string,status:number,ms:Record<string,number>}).find(entry=>entry.ms.engineWrite>=3000);
 await expect.poll(saved).toMatchObject({setting:'model',status:200});
 const steps=(await saved())!.ms;
 expect(Object.keys(steps)).toEqual(expect.arrayContaining(['signIn','allowed','queue','owner','reads','engineWrite','record','done']));
 expect(JSON.stringify(await saved())).not.toContain(next);
 // Opened again, the page reads what the Engine holds.
 await page.reload();
 await expect(modelRow(page,next)).toHaveAttribute('aria-checked','true');
});

test('a model save the Engine refuses puts the row back on the old model and says why', async({page})=>{
 language(`update public.people set language='en' where id='20000000-0000-0000-0000-000000000001'`);
 await writerPage(page);
 const before=fake.settings.profiles.get(writerProfile)?.model??'';
 const next=before==='openai/gpt-5.5'?'anthropic/claude-opus-4.6':'openai/gpt-5.5';
 await hydrated(page.locator('#set-model [role=radio]').first());
 fake.settings.modelWriteDelay=1000; fake.settings.failStep='model';
 try {
  await modelRow(page,next).click();
  await expect(page.locator('#set-model-saving')).toHaveText('Saving…');
  await expect(page.locator('#set-model').getByRole('alert')).toHaveText('Couldn’t save that model. Try again.',{timeout:10000});
  await expect(modelRow(page,before)).toHaveAttribute('aria-checked','true');
  await expect(modelRow(page,next)).toHaveAttribute('aria-checked','false');
  await expect(page.locator('#set-model-saving')).toHaveCount(0);
 } finally { fake.settings.modelWriteDelay=0; fake.settings.failStep=''; }
 expect(fake.settings.profiles.get(writerProfile)?.model).toBe(before);
});
