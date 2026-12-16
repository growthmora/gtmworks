import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { giveSharedSpace } from './shared-space';

// #2705, on the app: Settings › Providers says first whether the Agents can answer, then the connected accounts, then the
// models and settings as closed rows, and fits a phone. RS Learning holds one ChatGPT subscription and a Claude one on its
// Engine; Lead and the Critic run on ChatGPT. Each state is what the Engine says: every account working (all answering,
// with Check now); ChatGPT out of usage until its reset, read from the Engine's pool (`last_status`) and its
// /api/model/options (`limit.resets_at`): both Agents stopped, the reason and the back time, Open the ChatGPT account, and
// Continue them on a Claude model, which applies the Fallback model to every Agent with Undo; with it applied, they are on
// it until ChatGPT is back, and Let them wait takes it off again; the Engine's pool unread: not sure, with Try again. At
// 390 px, with every row closed, the page is under 2500 px tall. Screenshots for the delivery record are written to
// design/compare/2705 when DELIVERY_SHOTS is set.
const company='10000000-0000-0000-0000-000000000001';
const hex=company.replaceAll('-','');
const co=`co-${hex}`;
const omar='20000000-0000-0000-0000-000000000001';
const lead=randomUUID(); const critic=randomUUID();
const criticProfile=`ag-${critic.replaceAll('-','')}`;
const back=()=>new Date(Date.now()+2*3600e3).toISOString();
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 const profile=()=>({soul:'',provider:'openai-codex',model:'gpt-5.5',key:fake.settings.key,config:{},credentials:{}});
 await giveSharedSpace(fake,company,profile());
 fake.settings.profiles.set(co,profile());
 fake.settings.profiles.set(criticProfile,profile());
 fake.settings.defaultCredentials['openai-codex']='codex-token-playwright-answering-0123';
 fake.settings.defaultCredentials.anthropic='claude-token-playwright-answering-0123';
 fake.settings.subscriptionModels['openai-codex']=['gpt-5.5'];
 fake.settings.subscriptionModels.anthropic=['claude-opus-4-6','claude-sonnet-4-6'];
 fake.settings.defaultPool['openai-codex']=[{id:'c0dex1',label:'said@example.com',auth_type:'oauth',source:'device_code',priority:0,access_token:'codex-token-playwright-answering-0123'}];
 fake.settings.defaultPool.anthropic=[{id:'c1aude',label:'team@example.com',auth_type:'oauth',source:'claude_code',priority:0,access_token:'claude-token-playwright-answering-0123'}];
 await laneRunAsync(`update public.people set language='en' where id='${omar}'`);
 await laneRunAsync(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${co}');
  insert into public.agent_profiles(agent_id,company_id,tools_confirmed,skills_shared) values ('${critic}','${company}',true,true);
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${critic}','${company}','${randomUUID()}','Critic',false,'${criticProfile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed,skills_shared) values ('${company}','${co}',true,true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false,skills_shared=true;
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

const models='/c/rs-learning/settings?section=models';
const heading=(page:Page)=>page.locator('#md-status-h');
const line=(page:Page)=>page.locator('#md-status-line');
const agentRows=(page:Page)=>page.locator('#md-status .pvs-agent').evaluateAll(found=>found.map(row=>(row as HTMLElement).innerText.replace(/\s+/g,' ').trim()));
const accountRows=(page:Page)=>page.locator('#md-providers .pv-row').evaluateAll(found=>found.map(row=>(row as HTMLElement).innerText.replace(/\s+/g,' ').trim()));
const chainAt=(profile:string)=>fake.settings.profiles.get(profile)?.config?.fallback_providers??[];
// The Engine's word that ChatGPT ran out until its reset: its pool marks the account exhausted, its model options carry the reset.
function outOfUsage(until:string|null) {
 for(const row of fake.settings.defaultPool['openai-codex']) row.last_status=until?'exhausted':null;
 if(until) fake.settings.providerLimits['openai-codex']=until; else delete fake.settings.providerLimits['openai-codex'];
}
async function open(page:Page) {
 await page.goto(models);
 await expect(heading(page)).toBeVisible({timeout:30000});
}

test('every account working: all agents are answering, last check and Check now, each Agent answering', async({page})=>{
 await signIn(page,'omar@example.com',models);
 await expect(heading(page)).toHaveText('All agents are answering',{timeout:30000});
 await expect(line(page)).toContainText('Last check');
 await expect(page.locator('#md-status-check')).toHaveText('Check now');
 expect((await agentRows(page)).sort()).toEqual(['Critic Answering · gpt-5.5','Lead Answering · gpt-5.5']);
 await expect.poll(()=>accountRows(page),{timeout:30000}).toEqual(['ChatGPT Working','Claude Working','Add an account']);
 await expect(page.locator('#md-status .pvs-card')).toHaveAttribute('data-state','all');
});

test('ChatGPT out of usage: both stopped, the reason and the back time; Continue applies the Fallback model and Undo takes it back; Let them wait takes it off', async({page})=>{
 outOfUsage(back());
 await signIn(page,'omar@example.com',models);
 await expect(heading(page)).toHaveText('Two agents aren’t answering',{timeout:30000});
 await expect(line(page)).toContainText('The ChatGPT subscription hit its limit and is back at');
 await expect(line(page)).toContainText('There’s no fallback model to continue on.');
 // Stopped first, each saying until when.
 expect(await agentRows(page)).toEqual([expect.stringMatching(/^(Lead|Critic) Stopped until /),expect.stringMatching(/^(Lead|Critic) Stopped until /)]);
 await expect.poll(()=>accountRows(page)).toEqual([expect.stringMatching(/^ChatGPT Hit its limit · back at /),'Claude Working','Add an account']);

 // Open the ChatGPT account: its row opens in place, with when it is back and the Agents on it now.
 const openAccount=page.locator('#md-status-open');
 await expect(openAccount).toHaveText('Open the ChatGPT account');
 await openAccount.click();
 const row=page.locator('#pv-row-sub-openai-codex-c0dex1');
 await expect(row).toHaveAttribute('aria-expanded','true');
 const detail=page.locator('#pv-d-sub-openai-codex-c0dex1');
 await expect(detail).toContainText('Lead');
 await expect(detail).toContainText('Critic');

 // Continue them on a Claude model: the Fallback model is applied to every Agent, and the status says they are on it.
 const continued=page.locator('#md-status-continue');
 await expect(continued).toHaveText(/^Continue them on claude-[a-z0-9-]+ until it’s back$/);
 const model=(await continued.innerText()).match(/on (claude-[a-z0-9-]+) until/)![1];
 const answered=page.waitForResponse(response=>response.request().method()==='POST'&&new URL(response.url()).pathname==='/api/fallback-model');
 await continued.click();
 expect((await answered).status()).toBe(200);
 await expect.poll(()=>[chainAt(co),chainAt(criticProfile)]).toEqual([[{provider:'anthropic',model}],[{provider:'anthropic',model}]]);
 await expect(heading(page)).toHaveText('All agents are answering');
 await expect(line(page)).toHaveText(new RegExp(`^Two of them are on ${model} until ChatGPT is back at `));
 await expect(page.locator('#md-fallback-value')).toHaveText(model);
 expect(await agentRows(page)).toEqual([expect.stringContaining(`Answering · ${model} for now`),expect.stringContaining(`Answering · ${model} for now`)]);

 // Undo gives every Agent back the None it held.
 const undo=page.locator('.toast').getByRole('button',{name:'Undo'});
 await undo.click();
 await expect.poll(()=>[chainAt(co),chainAt(criticProfile)]).toEqual([[],[]]);
 await expect(heading(page)).toHaveText('Two agents aren’t answering');

 // Continue again, then Let them wait without a fallback: None again, and they stop.
 await page.locator('#md-status-continue').click();
 await expect(page.locator('#md-status-wait')).toHaveText('Let them wait without a fallback');
 await page.locator('#md-status-wait').click();
 await expect.poll(()=>[chainAt(co),chainAt(criticProfile)]).toEqual([[],[]]);
 await expect(heading(page)).toHaveText('Two agents aren’t answering');
 // A reload reads the Engine again: still stopped, nothing kept by the page.
 await open(page);
 await expect(heading(page)).toHaveText('Two agents aren’t answering');
 outOfUsage(null);
});

test('the Engine\'s pool unread: not sure the agents are answering, the last answer, and Try again reads it again', async({page})=>{
 fake.settings.poolFail=true;
 await signIn(page,'omar@example.com',models);
 await expect(heading(page)).toHaveText('We’re not sure the agents are answering',{timeout:30000});
 await expect(page.locator('#md-status-retry')).toHaveText('Try again');
 fake.settings.poolFail=false;
 await page.locator('#md-status-retry').click();
 await expect(heading(page)).toHaveText('All agents are answering',{timeout:30000});
});

test('on a phone every row is closed and shows its value, the page is under 2500 px, and Remove names the Agents that stop', async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await signIn(page,'omar@example.com',models);
 await expect(heading(page)).toHaveText('All agents are answering',{timeout:30000});
 await expect.poll(()=>accountRows(page),{timeout:30000}).toEqual(['ChatGPT Working','Claude Working','Add an account']);
 // Every row closed, each showing its value.
 await expect(page.locator('#md-providers .pv-row[aria-expanded="true"]')).toHaveCount(0);
 await expect(page.locator('.md-row__head[aria-expanded="true"]')).toHaveCount(0);
 await expect(page.locator('#md-default-value')).toHaveText('gpt-5.5');
 await expect(page.locator('#md-fallback-value')).toHaveText('None');
 const tall=await page.evaluate(()=>{ const main=document.querySelector('.sov-main'); return Math.max(main?.scrollHeight??0,document.documentElement.scrollHeight); });
 expect(tall).toBeLessThan(2500);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

 // Remove asks first and names the Agents that stop answering.
 const row=page.locator('#pv-row-sub-openai-codex-c0dex1');
 await row.click();
 await page.locator('#pv-d-sub-openai-codex-c0dex1').getByRole('button',{name:/Remove/}).click();
 const asked=page.locator('dialog.cf-dlg');
 await expect(asked).toContainText('Lead');
 await expect(asked).toContainText('Critic');
 await asked.getByRole('button',{name:'Cancel'}).click();
 await expect(page.locator('#pv-row-sub-openai-codex-c0dex1')).toBeVisible();
 expect(fake.settings.defaultPool['openai-codex']).toHaveLength(1);

 // The last row opens Add an account: a search and a grid of logos.
 await page.getByRole('button',{name:'Add an account'}).click();
 const add=page.locator('.pv-add');
 await expect(add.getByRole('searchbox')).toBeVisible();
 await add.getByRole('searchbox').fill('open');
 await expect(add.getByRole('button',{name:/^OpenRouter/})).toBeVisible();
});

// #3406: every Agent's profile holds its own copy of a key, and the Engine marks it out only in the pool of the profile whose
// run hit the limit; the shared space runs no model, so its pool stays unmarked. Lead's own pool found the OpenRouter key
// out until its reset, the Critic's was never hit: Lead is stopped until then, the Critic answers, and the screen never says
// all agents are answering.
test('a key out in Lead\'s own pool alone: Lead stopped until its reset, the Critic answering, not "all answering"', async({page})=>{
 const space=`cs-${hex}`; const until=back();
 const kept=[co,criticProfile,space].map(name=>[name,{...fake.settings.profiles.get(name)!}] as const);
 for(const name of [co,criticProfile,space]) Object.assign(fake.settings.profiles.get(name)!,{provider:'openrouter',model:'kimi-k2',env:{OPENROUTER_API_KEY:'sk-or-playwright-answering-0123'}});
 const key=(id:string,last_status:string|null)=>({id,label:id,auth_type:'api_key' as const,source:'env:OPENROUTER_API_KEY',priority:0,access_token:`sk-or-${id}-0123456789`,last_status});
 fake.settings.profilePools.set(space,{openrouter:[key('space',null)]});
 fake.settings.profilePools.set(co,{openrouter:[key('lead','exhausted')]});
 fake.settings.profileLimits.set(co,{openrouter:until});
 fake.settings.profilePools.set(criticProfile,{openrouter:[key('critic',null)]});
 try {
  await signIn(page,'omar@example.com',models);
  await expect(heading(page)).toHaveText('One agent isn’t answering',{timeout:30000});
  await expect.poll(()=>agentRows(page),{timeout:30000}).toEqual([expect.stringMatching(/^Lead Stopped until /),'Critic Answering · kimi-k2']);
  await expect(line(page)).toContainText('The OpenRouter key hit its limit and is back at');
 } finally {
  for(const [name,profile] of kept) fake.settings.profiles.set(name,profile);
  for(const name of [co,criticProfile,space]) { fake.settings.profilePools.delete(name); fake.settings.profileLimits.delete(name); }
 }
});

// The delivery record's screenshots: 390 and 1440, English and Arabic, light and dark, with ChatGPT out of usage so the
// status, the accounts and the rows all show.
// Defined only when asked for (DELIVERY_SHOTS=1), as no test is skipped from inside it.
if(process.env.DELIVERY_SHOTS) test('the delivery screenshots', async({page})=>{
 outOfUsage(back());
 mkdirSync('design/compare/2705',{recursive:true});
 await signIn(page,'omar@example.com',models);
 for(const language of ['en','ar'] as const) {
  await laneRunAsync(`update public.people set language='${language}' where id='${omar}'`);
  for(const theme of ['light','dark'] as const) for(const width of [390,1440]) {
   await page.emulateMedia({colorScheme:theme});
   await page.setViewportSize({width,height:width===390?844:900});
   await open(page);
   await expect(page.locator('#md-status .pvs-card')).toHaveAttribute('data-state','stopped');
   // Settings is a window over the page that scrolls inside itself: the window is made as tall as the section, so the
   // picture holds all of it.
   const tall=await page.evaluate(()=>{ const main=document.querySelector('.sov-main'); return main?main.scrollHeight-main.clientHeight:0; });
   await page.setViewportSize({width,height:(width===390?844:900)+tall});
   // Drawn in its own fonts, with every logo loaded.
   await page.evaluate(()=>document.fonts.ready.then(()=>undefined));
   await expect.poll(()=>page.locator('.sov img.tool-logo').evaluateAll(images=>images.every(image=>(image as HTMLImageElement).complete))).toBe(true);
   await page.screenshot({path:`design/compare/2705/after-${language}-${theme}-${width}.png`});
  }
 }
 await laneRunAsync(`update public.people set language='en' where id='${omar}'`);
 outOfUsage(null);
});
