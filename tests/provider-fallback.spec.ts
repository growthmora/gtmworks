import { test, expect, freshSeed, type Page, laneRowsAsync } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { hydrated } from './hydrated';
import { profileConfig } from '../lib/agent-toolsets.mjs';
import { workerPasses } from './server-time';

// #622 (spec #611), on the app: RS Learning holds two ChatGPT subscriptions and a Claude one on its Engine, and Lead runs
// on ChatGPT. Both ChatGPT accounts have run out. With the Fallback model at None, the default, a message to Lead asks
// both ChatGPT accounts and never Claude, and the chat says once that Lead is out of access, with nothing left waiting.
// #937 (spec #935): the Fallback model is applied to every Agent, and nothing is stored. The Administrator picks Claude
// Sonnet and it is applied at once, with Undo (#2705): every Agent's profile holds it, each
// Agent's page shows it, no row keeps it, and each Agent written is one Activity row. The same request then completes on
// Claude once, and an Agent made afterwards starts with the main Agent's Fallback model and completes on it too. One
// Agent's profile changed straight in the Engine stays changed (no loop writes it back), the section says one Agent
// differs, and the next pick writes over it. Once Claude runs out as well, a request asks it once,
// never loops, and the chat again says once that the request waits for the reset. A Manager reads it and cannot apply.
// #644: each request the Fallback model answered is one entry in the Company's Activity, by gtmworks, naming the model
// it was to run on and the one that answered; a request with None, or one the Fallback model could not answer, logs none.
// Each message is a Turn on the Engine's chat socket (#1511), whose model calls and fallbacks the fake records by the
// Conversation's Engine session. A Turn that asked every account it could and found none with usage ends on the Engine's
// rate limit, and the chat says it is sent again at the reset (#1493); one that finds every account already run out ends
// at once on the usage-limit line, and the chat says Lead is out of access, naming the accounts (#642, #731).
// The page names a model by its own name ("claude-sonnet-4-6"), never the Engine's provider/model id (#2700); what the
// Engine and Activity hold stays the id (#3003).
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const company='10000000-0000-0000-0000-000000000001';
const hex=company.replaceAll('-','');
const space=`cs-${hex}`; const co=`co-${hex}`;
const omar='20000000-0000-0000-0000-000000000001'; const manager='20000000-0000-0000-0000-000000000002';
const lead=randomUUID(); const critic=randomUUID();
// The Writer is made later by the main Agent's tool (#885): its id and profile are known once it is made.
let writer=''; let writerProfile='';
const criticProfile=`ag-${critic.replaceAll('-','')}`;
const sonnet={provider:'anthropic',model:'claude-sonnet-4-6'};
const opus={provider:'anthropic',model:'claude-opus-4-6'};
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 const profile=()=>({soul:'',provider:'openai-codex',model:'gpt-5.5',key:fake.settings.key,config:{},credentials:{}});
 fake.settings.profiles.set(space,profile());
 fake.settings.profiles.set(co,profile());
 // The Critic's own profile holds the fixed tools every Agent gets; the Writer's is made later, by the worker.
 fake.settings.profiles.set(criticProfile,{...profile(),config:profileConfig(criticProfile)});
 // The main Agent's profile holds gtmworks's plugin, loaded, so it makes an Agent when the Administrator asks (#885).
 fake.settings.fileBytes.set(`/opt/data/profiles/${co}/plugins/gtmworks/dashboard/plugin_api.py`,{body:Buffer.from('# plugin route\n')});
 fake.settings.pluginsLoaded.set(co,'gtmworks plugin.');
 fake.settings.defaultCredentials['openai-codex']='codex-token-playwright-fallback-first-0123';
 fake.settings.defaultCredentials.anthropic='claude-token-playwright-fallback-0123';
 fake.settings.subscriptionModels['openai-codex']=['gpt-5.5'];
 fake.settings.subscriptionModels.anthropic=['claude-opus-4-6','claude-sonnet-4-6'];
 fake.settings.defaultPool['openai-codex']=[
  {id:'c0dex1',label:'said@example.com',auth_type:'oauth',source:'device_code',priority:0,access_token:'codex-token-playwright-fallback-first-0123'},
  {id:'c0dex2',label:'omar@example.com',auth_type:'oauth',source:'manual:device_code',priority:1,access_token:'codex-token-playwright-fallback-second-0123'}];
 fake.settings.defaultPool.anthropic=[{id:'c1aude',label:'team@example.com',auth_type:'oauth',source:'claude_code',priority:0,access_token:'claude-token-playwright-fallback-0123'}];
 // Both ChatGPT accounts have no quota left; Claude has.
 fake.settings.outOfQuota=new Set(['c0dex1','c0dex2']);
 // The Administrator named the second ChatGPT account (#618), in its one row beside its place and switch (#940); the first reads
 // under its kind's name.
 query(`insert into public.provider_order(company_id,provider,account,ordered,name) values ('${company}','openai-codex','c0dex2',false,'Omar’s ChatGPT') on conflict do nothing`);
 query(`update public.people set language='en' where id in ('${omar}','${manager}')`);
 query(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${co}');
  insert into public.agent_profiles(agent_id,company_id,tools_confirmed,skills_shared) values ('${critic}','${company}',true,true);
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${critic}','${company}','${randomUUID()}','Critic',false,'${criticProfile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed,skills_shared) values ('${company}','${co}',true,true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false,skills_shared=true;
  insert into public.company_shared_spaces(company_id,folder) values ('${company}','/opt/data/profiles/${space}/skills') on conflict do nothing;
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

const field=(page:Page)=>page.locator('.composer__input');
const callsOf=(session:string)=>fake.settings.modelCalls.filter(call=>call.run===session).map(call=>`${call.provider}:${call.account}`);
// The model calls of one Turn: any ChatGPT account still holding quota first, then Claude exactly once, last.
const onFallback=(session:string)=>{ const calls=callsOf(session); expect(calls.at(-1)).toBe('anthropic:c1aude'); expect(calls.slice(0,-1).every(call=>call.startsWith('openai-codex:'))).toBe(true); };
const fallbacksOf=(session:string)=>fake.settings.fallbacks.filter(entry=>entry.run===session).map(entry=>`${entry.provider}/${entry.model}`);
const chainAt=(profile:string)=>fake.settings.profiles.get(profile)?.config?.fallback_providers;
const moves=()=>laneRowsAsync<{actor_kind:string,actor_id:string|null,details:Record<string,string>}>(
 `select actor_kind,actor_id,details from public.company_log where company_id='${company}' and action='fallback_model_used' order by id`);
const moved={actor_kind:'system',actor_id:null,details:{from_provider:'openai-codex',from_model:'gpt-5.5',to_provider:'anthropic',to_model:'claude-sonnet-4-6'}};
// The Activity rows of the Fallback model applied to an Agent, in order: the Agent's name and the value written.
const applied=()=>laneRowsAsync<{agent:string,old:string|null,new:string|null}>(
 `select a.name as agent,l.details->>'old' as old,l.details->>'new' as new from public.company_log l join public.hermes_agents a on a.id=l.agent_id
  where l.company_id='${company}' and l.action='agent_setting_changed' and l.details->>'setting'='fallback_model' order by l.id`);
// What the row says the Agents hold now, read from their profiles: its value, and a line when some hold another.
const held=(page:Page)=>page.locator('#md-fallback-held');
const value=(page:Page)=>page.locator('#md-fallback-value');
// Models and settings are closed rows (#2705): the Fallback model's opens in place.
async function openFallback(page:Page) {
 const head=page.locator('#md-fallback-head');
 await expect(head).toBeVisible({timeout:30000});
 await hydrated(head);
 if(await head.getAttribute('aria-expanded')!=='true') await head.click();
 await expect(head).toHaveAttribute('aria-expanded','true');
}
// An Agent's page shows the Fallback model its profile holds, as a fact.
async function agentFallback(page:Page,agent:string) {
 await page.goto(`/c/rs-learning/settings?section=agents&agent=${agent}`);
 return page.locator('#set-fallback-val');
}
// The Administrator opens the row and picks a model: it is applied to every Agent at once (#2705).
async function apply(page:Page,id:string) {
 await openFallback(page);
 const choice=page.locator(`#${id}`);
 await expect(choice).toBeVisible({timeout:30000});
 // A click before React hydrated the radio does nothing: wait until it has its handlers.
 await hydrated(choice);
 const answered=page.waitForResponse(response=>response.request().method()==='POST'&&new URL(response.url()).pathname==='/api/fallback-model');
 await choice.click();
 await expect(choice).toHaveAttribute('aria-checked','true');
 expect((await answered).status()).toBe(200);
}
// A message to an Agent from its empty chat, as one Turn: the Engine session of the Conversation it made, once the
// Turn's model has read the message.
async function send(page:Page,agent:string,text:string) {
 const before=fake.settings.chat.prompts.length;
 await page.goto(`/c/rs-learning/chat/${agent}`);
 await field(page).fill(text);
 await field(page).press('Enter');
 await page.waitForURL(/\/conversations\/[0-9a-f-]{36}$/);
 const conversation=page.url().split('/').at(-1);
 await expect.poll(()=>fake.settings.chat.prompts.slice(before).filter(prompt=>prompt===text).length,{timeout:30000}).toBe(1);
 const [row]=await laneRowsAsync<{hermes_session_id:string|null}>(`select hermes_session_id from public.conversations where id='${conversation}'`);
 return String(row?.hermes_session_id);
}
// The chat's one line for a Turn that asked every account it could and found none with usage: it ended on the Engine's
// rate limit, whose reset is days away, so it says the allowance ran out and names the day, and the retry at the reset
// waits for the person's press (#1493, #1511, #2520), with nothing else waiting and no reply.
async function limitedUntilReset(page:Page) {
 const line=page.locator('.convo-status[data-outcome="rate-limit"]');
 await expect(line).toHaveCount(1,{timeout:30000});
 await expect(line).toContainText('ran out of its allowance');
 await expect(line.getByRole('button',{name:'Retry when it resets'})).toBeVisible();
 await expect(page.locator('.convo-status[data-outcome="retry-at"]')).toHaveCount(0);
 await expect(page.locator('.thinking.convo-status')).toHaveCount(0);
 await expect(page.locator('.msg[data-author=agent]').filter({hasText:'Reply to:'})).toHaveCount(0);
 return Date.parse(String(await line.locator('time').first().getAttribute('datetime')));
}
// The chat's one out-of-access line, with nothing left waiting and no reply drawn: the Turn's end and its cause are the
// Engine's (#883, #1511), read by the page.
async function outOfAccess(page:Page) {
 const line=page.locator('.convo-status[role="alert"]');
 await expect(line).toHaveCount(1,{timeout:30000});
 await expect(line).toHaveAttribute('data-outcome','no-access');
 await expect(line).toContainText('Lead could not reply: every account it can use has run out of usage for now.');
 await expect(line.getByRole('link',{name:'Add an account or choose a fallback model in Providers'})).toBeVisible();
 await expect(page.locator('.thinking.convo-status')).toHaveCount(0);
 await expect(page.locator('.msg[data-author=agent]').filter({hasText:'Reply to:'})).toHaveCount(0);
}
// When the line says the usage resets, from its time's own stamp.
const resetsAt=async(page:Page)=>Date.parse(String(await page.locator('.convo-status[role="alert"] time').getAttribute('datetime')));

test('with None, a request that ran out of every ChatGPT account asks no other kind of provider and says so once', async({page},testInfo)=>{
 await signIn(page,'omar@example.com','/c/rs-learning/settings?section=models');
 // What the Agents hold, read from their profiles: None for all, the closed row's value.
 await expect(value(page)).toHaveText('None',{timeout:30000});
 await expect(held(page)).toHaveCount(0);
 await openFallback(page);
 const group=page.getByRole('radiogroup',{name:'Fallback model'});
 await expect(group.getByRole('radio',{name:/None/})).toHaveAttribute('aria-checked','true',{timeout:30000});
 await expect(group.getByRole('radio')).toHaveCount(4);
 await testInfo.attach('fallback-none',{body:await page.locator('#md-fallback').screenshot(),contentType:'image/png'});

 const session=await send(page,lead,'Plan the launch');
 // #642: the Engine's rate limit named when the usage resets (in 120h 58m, as measured): the Turn is sent again then, once
 // the person presses Retry (#2520).
 const at=await limitedUntilReset(page);
 expect(Math.abs(at-Date.now()-(120*60+58)*60_000)).toBeLessThan(5*60_000);
 // Both ChatGPT accounts were asked once each; Claude never was, and no fallback was walked.
 expect(callsOf(session)).toEqual(['openai-codex:c0dex1','openai-codex:c0dex2']);
 expect(fallbacksOf(session)).toEqual([]);
 expect(fake.settings.modelCalls.some(call=>call.provider==='anthropic')).toBe(false);
 expect(await moves()).toEqual([]);
 await testInfo.attach('chat-out-of-access',{body:await page.screenshot({fullPage:true}),contentType:'image/png'});
 // #642: the next message, with both accounts already marked exhausted, makes no model call: the Engine fails it at once
 // with its usage-limit line, and the chat says Lead is out of access, with when the usage resets (~121h), not "could
 // not finish". #731: the Engine's pool marked both ChatGPT accounts exhausted, so the line names them as Settings ›
 // Providers does: the first by its kind's name, the second by the name the Owner gave it.
 const again=await send(page,lead,'Plan it again');
 await outOfAccess(page);
 expect(callsOf(again)).toEqual([]);
 await expect(page.locator('.convo-status[role="alert"] time')).toContainText('The usage resets on');
 expect(Math.abs(await resetsAt(page)-Date.now()-121*3600_000)).toBeLessThan(5*60_000);
 await expect(page.locator('.convo-status[role="alert"]')).toContainText('ChatGPT and Omar’s ChatGPT ran out of usage.');
 await expect(page.getByText('Send the message again to retry.')).toHaveCount(0);
 await testInfo.attach('chat-out-of-usage-again',{body:await page.locator('.convo-status[role="alert"]').screenshot(),contentType:'image/png'});
});

test('an Administrator\'s pick of Claude Sonnet is applied to every Agent at once, each Agent\'s page shows it and nothing is stored', async({page},testInfo)=>{
 await signIn(page,'omar@example.com','/c/rs-learning/settings?section=models');
 await apply(page,'mdl-fb-anthropic-claude-sonnet-4-6');
 await expect(page.getByText('Fallback model applied to every agent.')).toBeVisible();
 await expect(page.getByRole('button',{name:'Undo'})).toBeVisible();
 await expect(page.locator('#md-fallback-saved')).toBeVisible();
 await expect(value(page)).toHaveText('claude-sonnet-4-6');
 await expect(held(page)).toHaveCount(0);
 // Every profile holds it, nothing keeps it, and each Agent written is one Activity row.
 expect(chainAt(co)).toEqual([sonnet]);
 expect(chainAt(criticProfile)).toEqual([sonnet]);
 expect(await laneRowsAsync(`select 1 from public.company_fallback_models where company_id='${company}'`)).toEqual([]);
 expect(await applied()).toEqual([{agent:'Lead',old:null,new:'anthropic/claude-sonnet-4-6'},{agent:'Critic',old:null,new:'anthropic/claude-sonnet-4-6'}]);
 // A reload reads it again from the profiles, and each Agent's page shows it.
 await page.reload();
 await expect(value(page)).toHaveText('claude-sonnet-4-6',{timeout:30000});
 await openFallback(page);
 await expect(page.getByRole('radiogroup',{name:'Fallback model'}).locator('#mdl-fb-anthropic-claude-sonnet-4-6')).toHaveAttribute('aria-checked','true');
 await testInfo.attach('fallback-sonnet',{body:await page.locator('#md-fallback').screenshot(),contentType:'image/png'});
 for(const agent of [lead,critic]) await expect(await agentFallback(page,agent)).toHaveText('claude-sonnet-4-6',{timeout:30000});
 await testInfo.attach('agent-fallback',{body:await page.locator('#set-h-thinks').screenshot(),contentType:'image/png'});
});

test('with Claude Sonnet applied, the same request completes on it once, for Lead and for an Agent made later', async({page},testInfo)=>{
 // The Agents as the apply above leaves them, so this test also runs alone (`flaky-repeat`, #2722): when no apply ran,
 // Lead's and the Critic's profiles are given Claude Sonnet here; after it, they hold what it wrote.
 if(!chainAt(co)) for(const profile of [co,criticProfile]) fake.settings.profiles.get(profile)!.config.fallback_providers=[sonnet];
 await signIn(page,'omar@example.com',`/c/rs-learning/chat/${lead}`);
 const session=await send(page,lead,'Write the teaser');
 await expect(page.locator('.turn--agent').filter({hasText:'Reply to: Write the teaser'})).toHaveCount(1,{timeout:30000});
 // Only once the ChatGPT accounts had run out did the request move to Claude, through the fallback, once.
 onFallback(session);
 expect(fallbacksOf(session)).toEqual(['anthropic/claude-sonnet-4-6']);
 await expect(page.locator('.convo-status[role="alert"]')).toHaveCount(0);
 await testInfo.attach('chat-fallback-reply',{body:await page.screenshot({fullPage:true}),contentType:'image/png'});
 // The move is one entry in Activity, by gtmworks, from Lead's own model to the one that answered; the chat says nothing of it.
 await expect.poll(()=>moves(),{timeout:30000}).toEqual([moved]);
 await page.goto('/c/rs-learning/log');
 const entry=page.locator('.lgp-body .lg-row').filter({hasText:'answered a request with the Fallback model'});
 await expect(entry).toHaveCount(1);
 await expect(entry).toContainText('gtmworks');
 await expect(entry).toContainText('gpt-5.5');
 await expect(entry).toContainText('claude-sonnet-4-6');
 await testInfo.attach('activity-fallback-move',{body:await page.screenshot({fullPage:true}),contentType:'image/png'});

 // An Agent the main Agent makes now starts with the main Agent's Fallback model (#937). Its ask is a Turn of Lead's
 // that calls the plugin's make tool (#1485), which the Fallback model answers too, and is logged as a move.
 const asked=await send(page,lead,'Make me an agent for the newsletter\nCALL gtmworks_make_agent {"name":"Writer","speciality":"Writes the newsletter.","instructions":"You write the newsletter."}\nREPLY Writer is ready.');
 await expect(page.locator('.turn--agent').filter({hasText:'Writer is ready.'})).toHaveCount(1,{timeout:30000});
 onFallback(asked);
 expect(fake.settings.agentsMade).toHaveLength(1);
 writerProfile=fake.settings.agentsMade[0];
 writer=writerProfile.slice(3).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/,'$1-$2-$3-$4-$5');
 expect(chainAt(writerProfile)).toEqual([sonnet]);
 await expect.poll(async()=>(await laneRowsAsync(`select 1 from public.hermes_agents where id='${writer}'`)).length,{timeout:30000}).toBe(1);
 await expect(await agentFallback(page,writer)).toHaveText('claude-sonnet-4-6',{timeout:30000});
 const written=await send(page,writer,'Draft the email');
 await expect(page.locator('.turn--agent').filter({hasText:'Reply to: Draft the email'})).toHaveCount(1,{timeout:30000});
 onFallback(written);
 expect(fallbacksOf(written)).toEqual(['anthropic/claude-sonnet-4-6']);
 await expect.poll(()=>moves(),{timeout:30000}).toEqual([moved,moved,moved]);
});

test('one Agent changed straight in the Engine stays changed, the row says it differs, and a pick writes over it', async({page},testInfo)=>{
 // The Agents as the tests above leave them, so this test also runs alone (`flaky-repeat`, #2676): Lead and the Writer the
 // main Agent made hold Claude Sonnet. When no test above ran, the Writer is made here and both are given it; after them,
 // the check below still reads what their apply left.
 if(!writer||!(await laneRowsAsync(`select 1 from public.hermes_agents where id='${writer}'`)).length) {
  writer=randomUUID(); writerProfile=`ag-${writer.replaceAll('-','')}`;
  fake.settings.profiles.set(writerProfile,{soul:'',provider:'openai-codex',model:'gpt-5.5',key:fake.settings.key,config:profileConfig(writerProfile),credentials:{}});
  query(`do $$ begin
   insert into public.agent_profiles(agent_id,company_id,tools_confirmed,skills_shared) values ('${writer}','${company}',true,true);
   insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${writer}','${company}','${randomUUID()}','Writer',false,'${writerProfile}');
  end $$;`);
  for(const profile of [co,writerProfile]) fake.settings.profiles.get(profile)!.config.fallback_providers=[sonnet];
 }
 fake.settings.profiles.get(criticProfile)!.config.fallback_providers=[opus];
 // No loop writes it back: two passes of the worker later it still holds what the Engine was given.
 await workerPasses();
 expect(chainAt(criticProfile)).toEqual([opus]);
 expect(chainAt(co)).toEqual([sonnet]);
 await signIn(page,'omar@example.com','/c/rs-learning/settings?section=models');
 await expect(held(page)).toHaveText('A different fallback model from claude-sonnet-4-6 on 1 of 3 agents.',{timeout:30000});
 await expect(await agentFallback(page,critic)).toHaveText('claude-opus-4-6',{timeout:30000});
 await page.goto('/c/rs-learning/settings?section=models');
 await openFallback(page);
 await expect(held(page)).toBeVisible({timeout:30000});
 await testInfo.attach('fallback-one-differs',{body:await page.locator('#md-fallback').screenshot(),contentType:'image/png'});
 const before=(await applied()).length;
 // Picking the model most of them hold writes over the one that differs.
 await apply(page,'mdl-fb-anthropic-claude-sonnet-4-6');
 await expect(held(page)).toHaveCount(0);
 await expect(value(page)).toHaveText('claude-sonnet-4-6');
 expect(chainAt(criticProfile)).toEqual([sonnet]);
 // Only the Agent written is logged: the others already held it.
 expect((await applied()).slice(before)).toEqual([{agent:'Critic',old:'anthropic/claude-opus-4-6',new:'anthropic/claude-sonnet-4-6'}]);
});

test('once the Fallback model runs out too, a request asks it once, never loops, and says so once', async({page})=>{
 fake.settings.outOfQuota.add('c1aude');
 await signIn(page,'omar@example.com',`/c/rs-learning/chat/${lead}`);
 const session=await send(page,lead,'Plan the webinar');
 // Claude was asked once and ran out too: the Turn ended on the rate limit, sent again only at its reset, and only once the
 // person presses Retry (#2520).
 await limitedUntilReset(page);
 expect(callsOf(session)).toEqual(['anthropic:c1aude']);
 expect(fallbacksOf(session)).toEqual(['anthropic/claude-sonnet-4-6']);
 // Two passes of the worker later the request is still one Turn, with one line and no reply.
 await workerPasses();
 expect(fake.settings.chat.prompts.filter(prompt=>prompt==='Plan the webinar')).toHaveLength(1);
 expect(callsOf(session)).toHaveLength(1);
 await page.reload();
 await limitedUntilReset(page);
 // No model answered it: no move is logged.
 expect(await moves()).toHaveLength(3);
});

test('a Manager reads the Fallback model with no control, and cannot apply one', async({page})=>{
 await signIn(page,'manager@example.com','/c/rs-learning/settings?section=models');
 const section=page.locator('#md-fallback');
 await expect(value(page)).toHaveText('claude-sonnet-4-6',{timeout:30000});
 await openFallback(page);
 await expect(section.getByRole('radio')).toHaveCount(0);
 await expect(section).toContainText('Only an Administrator changes a model.');
 await expect(await agentFallback(page,lead)).toHaveText('claude-sonnet-4-6',{timeout:30000});
 const logged=(await applied()).length;
 const refused=await page.evaluate(async company=>(await fetch('/api/fallback-model',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,value:null})})).status,company);
 expect(refused).toBe(403);
 for(const profile of [co,criticProfile,writerProfile]) expect(chainAt(profile)).toEqual([sonnet]);
 expect(await applied()).toHaveLength(logged);
 for(const at of ['/c/rs-learning/settings?section=models']) {
  await page.goto(at);
  const html=await page.content();
  for(const secret of ['codex-token-playwright','claude-token-playwright']) expect(html).not.toContain(secret);
 }
});
