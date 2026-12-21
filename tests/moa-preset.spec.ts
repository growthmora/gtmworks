import { test, expect, freshSeed, laneRunAsync, laneRowsAsync } from './fresh-seed';
import { laneHermes } from './lane-hermes';
import { giveSharedSpace } from './shared-space';
import { signIn } from './sign-in';
import { mkdirSync } from 'node:fs';

// The Models slice of #3707: Settings › Models' Mixture of Agents (docs/engine-probes/models.md M4). An Administrator picks
// each adviser and the model that combines their answers from the models the Company's Providers offer, and applies the
// preset to every Agent's profile at once, each Agent written one Activity log row. A model the Agents hold that is no
// longer offered stays named; the same model twice is refused before anything is sent. No other Role reads or changes it.
// Screenshots for the delivery record are written to design/compare/3707 when DELIVERY_SHOTS is set.
const company='10000000-0000-0000-0000-000000000001';
const hex=company.replaceAll('-','');
const co=`co-${hex}`; const writer='ag-e9380000000000000000000000000002';
const [lead,writing]=['e9380000-0000-0000-0000-000000000001','e9380000-0000-0000-0000-000000000002'];
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 const profile=()=>({soul:'',provider:'openai-codex',model:'gpt-5.5',key:fake.settings.key,config:{},credentials:{},env:{}});
 await giveSharedSpace(fake,company,profile());
 fake.settings.profiles.set(co,profile()); fake.settings.profiles.set(writer,profile());
 fake.settings.defaultCredentials['openai-codex']='codex-token-playwright-moa-0123';
 fake.settings.defaultCredentials.anthropic='claude-token-playwright-moa-0123';
 fake.settings.subscriptionModels['openai-codex']=['gpt-5.5'];
 fake.settings.subscriptionModels.anthropic=['claude-opus-4-6','claude-sonnet-4-6'];
 await laneRunAsync(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
   ('${lead}','${company}','e9380000-0000-0000-0000-000000000011','Lead',true,'${co}'),
   ('${writing}','${company}','e9380000-0000-0000-0000-000000000012','Writer',false,'${writer}');
  insert into public.agent_profiles(agent_id,company_id) values ('${writing}','${company}');
  insert into public.company_profiles(company_id,profile,tools_confirmed,skills_shared) values ('${company}','${co}',true,true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,skills_shared=true;
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });
const presetOf=(profile:string)=>{ const preset=fake.settings.profiles.get(profile)?.config?.moa?.presets?.default;
 return preset?`${preset.reference_models.map((one:{provider:string,model:string})=>`${one.provider}/${one.model}`).join(' + ')} → ${preset.aggregator.provider}/${preset.aggregator.model}`:null; };
const chosen='openai-codex/gpt-5.5 + anthropic/claude-sonnet-4-6 → anthropic/claude-opus-4-6';

test('an Administrator applies the advisers and the combiner every Agent asks, from the models the Providers offer, and each Agent written is logged',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/settings?section=models');
 const head=page.getByRole('button',{name:/^Mixture of Agents/});
 // Every profile holds the Engine's own preset: two advisers, one not offered by the Company's Providers.
 await expect(head).toContainText('2 advisers, combined by anthropic/claude-opus-4.8',{timeout:30000});
 await head.click();
 const row=page.getByRole('region',{name:/^Mixture of Agents/});
 const second=row.getByRole('combobox',{name:'Adviser 2'});
 await expect(second).toHaveValue('openrouter/deepseek/deepseek-v4-pro');
 await expect(second.getByRole('option',{name:'deepseek/deepseek-v4-pro (not offered now)'})).toHaveCount(1);
 await expect(row.getByRole('combobox',{name:'Adviser 1'}).getByRole('option')).toHaveText(['gpt-5.5','claude-opus-4-6','claude-sonnet-4-6']);
 // The same model twice is refused before anything is sent.
 await second.selectOption({label:'gpt-5.5'});
 await expect(row.getByRole('alert')).toHaveText('Each adviser must be a different model.');
 const save=row.getByRole('button',{name:'Apply to every agent'});
 await expect(save).toBeDisabled();
 await second.selectOption({label:'claude-sonnet-4-6'});
 await row.getByRole('combobox',{name:'Combines their answers'}).selectOption({label:'claude-opus-4-6'});
 await save.click();
 await expect(page.getByText('Mixture of Agents applied to every agent.')).toBeVisible();
 await expect.poll(()=>[presetOf(co),presetOf(writer)]).toEqual([chosen,chosen]);
 await expect(head).toContainText('2 advisers, combined by claude-opus-4-6');
 await expect.poll(async()=>(await laneRowsAsync<{agent:string,new:string}>(`select agent_id::text as agent,details->>'new' as new
  from public.company_log where company_id='${company}' and action='agent_setting_changed' and details->>'setting'='moa_preset' order by agent_id`)))
  .toEqual([{agent:lead,new:chosen},{agent:writing,new:chosen}]);
 // A third adviser added and taken away leaves the preset as it was, and a model no Provider offers is never applied.
 await row.getByRole('button',{name:'Add an adviser'}).click();
 await expect(row.getByRole('combobox',{name:'Adviser 3'})).toBeVisible();
 await row.getByRole('button',{name:'Remove adviser 3'}).click();
 await expect(save).toBeDisabled();
 const refused=await page.request.post('/api/moa',{data:{company,value:'openai-codex/gpt-5.5 → openrouter/anthropic/claude-opus-4.8'}});
 expect([refused.status(),(await refused.json()).error]).toEqual([400,'moaNotEnabled']);
 await expect.poll(()=>presetOf(writer)).toBe(chosen);
});

test('a Manager reads that an Administrator sets it, and the route refuses their read and their apply',async({page})=>{
 await signIn(page,'manager@example.com','/c/rs-learning/settings?section=models');
 const head=page.getByRole('button',{name:/^Mixture of Agents/});
 await expect(head).toContainText('Only an Administrator chooses the agents’ Mixture of Agents.',{timeout:30000});
 await head.click();
 await expect(page.getByRole('combobox',{name:'Adviser 1'})).toHaveCount(0);
 expect((await page.request.get(`/api/moa?company=${company}`)).status()).toBe(403);
 expect((await page.request.post('/api/moa',{data:{company,value:chosen}})).status()).toBe(403);
 expect(presetOf(co)).toBe(chosen);
});

// Defined only when asked for (DELIVERY_SHOTS=1), as no test is skipped from inside it.
if(process.env.DELIVERY_SHOTS) test('the delivery screenshots',async({browser})=>{
 mkdirSync('design/compare/3707',{recursive:true});
 // A Viewer has no Settings › Models (lib/settings-sections.mjs), so the Roles that reach it are pictured.
 for(const [role,email] of [['admin','omar@example.com'],['manager','manager@example.com'],['contributor','reviewer@example.com']]) for(const width of [1440,390]) {
  const context=await browser.newContext({viewport:{width,height:width===390?844:900},colorScheme:'dark',hasTouch:width<768});
  const page=await context.newPage();
  await signIn(page,email,'/c/rs-learning/settings?section=models');
  const head=page.getByRole('button',{name:/^Mixture of Agents/});
  await head.click({timeout:30000});
  // An Administrator's editor is pictured down to its button; every other Role's row is its one line.
  const end=page.getByRole('button',{name:'Apply to every agent'});
  await (await end.count()?end:head).scrollIntoViewIfNeeded();
  await page.evaluate(()=>document.fonts.ready.then(()=>undefined));
  await page.screenshot({path:`design/compare/3707/settings-models-moa-preset-${role}-${width}.png`});
  await context.close();
 }
});
