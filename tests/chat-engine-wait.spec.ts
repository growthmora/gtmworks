import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { doorOf } from './doors';
import { isEngineRead } from './fake-hermes.mjs';
import { holdManaged } from './hold-managed';
import { giveSharedSpace } from './shared-space';
import { serverLogOf } from './lane.mjs';
import { motionEnded } from './settled';
import { signIn } from './sign-in';
import { asAdmin, holdReads } from './slow-reads';

// An Agent's new chat never waits on the Engine (#4909, ADR 0030). The fake Engine holds every read until the test lets it
// go: the chat is drawn and typed in while they are held, for an Agent and for the main one of a Company past its first
// Conversation, and the provider's limit and the no-model line take their place above the box once it answers.
const company='10000000-0000-0000-0000-000000000001';
const hex=company.replaceAll('-','');
const space=`cs-${hex}`; const co=`co-${hex}`;
const lead=randomUUID(), other=randomUUID();
const key={ANTHROPIC_API_KEY:'sk-ant-playwright-test-only-0123456789'};
let fake:Awaited<ReturnType<typeof laneHermes>>;
let held:ReturnType<typeof holdManaged>|undefined;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 const profile=()=>({soul:'',provider:'anthropic',model:'claude-opus-4-6',key:fake.settings.key,config:{},credentials:{},env:{...key}});
 await giveSharedSpace(fake,company,profile());
 fake.settings.profiles.set(co,profile()); fake.settings.profiles.set('ads',profile());
 await laneRunAsync(`do $$ begin
  update public.hermes_agents set is_default=false where company_id='${company}' and is_default;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
   ('${lead}','${company}','${randomUUID()}','Lead',true,'${co}'),('${other}','${company}','${randomUUID()}','Ads helper',false,'ads');
  insert into public.company_profiles(company_id,profile,tools_confirmed,skills_shared) values ('${company}','${co}',true,true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id)
   values ('${randomUUID()}','${company}','20000000-0000-0000-0000-000000000001','${lead}','Lead','${randomUUID()}');
 end $$;`);
});
test.afterEach(()=>{ held?.release(); });
test.afterAll(async()=>{ await fake?.close(); });

const box=(page:Page)=>page.getByLabel('Message',{exact:true});
const limitLine=(page:Page,where:'composer'|'gallery')=>page.locator(`.provider-limit--${where}`);
const noModel=(page:Page)=>page.locator('.composer-area [data-no-model]');
// The page's own read of the limit, not its question to the web process for the last one kept.
const isLimitRead=(request:{url():string})=>/\/api\/settings-parts\?.*part=providerLimits/.test(request.url())&&!request.url().includes('kept=1');
const isModelRead=(request:{url():string})=>/\/api\/settings-parts\?.*part=hasModel/.test(request.url());
const resets=()=>new Date(Date.now()+2*3600*1000).toISOString();
// Signs in on a page that is no chat, then holds the Engine.
async function heldFor(page:Page,email:string) {
 await signIn(page,email,'/c/pq-learning/settings?section=account');
 return held=holdManaged(fake,(method,path)=>isEngineRead({method,path}));
}

for(const [name,address] of [['an Agent',`/c/pq-learning/chat/${other}`],['the main Agent','/c/pq-learning/chat']] as const) test(`with the Engine held, the new chat of ${name} is drawn and typed in, and the limit line comes once it answers`,async({page})=>{
 fake.settings.providerLimits.anthropic=resets();
 const engine=await heldFor(page,'omar@example.com');
 const asked=page.waitForRequest(isLimitRead,{timeout:20000}); asked.catch(()=>{});
 let answered=false; page.on('response',response=>{ answered||=isLimitRead(response.request()); });
 await page.goto(address);
 await box(page).fill('Plan the launch');
 // The drawn page asks for the line itself and has no answer yet, so the box waited for none; nothing stands in its place.
 await asked; expect(answered).toBe(false);
 await expect.poll(engine.held).toBeGreaterThan(0);
 await expect(limitLine(page,'composer')).toHaveCount(0); await expect(noModel(page)).toHaveCount(0);
 const at=await box(page).boundingBox();
 engine.release();
 await expect(limitLine(page,'composer')).toContainText('The Agents are at the provider’s limit until',{timeout:40000});
 // What was typed, its focus and its place stay.
 await expect(box(page)).toBeFocused(); await expect(box(page)).toHaveValue('Plan the launch');
 expect(await box(page).boundingBox()).toEqual(at);
 await expect(noModel(page)).toHaveCount(0);
});

test('with the Engine held, the ready-made gallery opens and is searched, and its limit line comes once it answers',async({page})=>{
 fake.settings.providerLimits.anthropic=resets();
 const engine=await heldFor(page,'omar@example.com');
 await page.goto('/c/pq-learning/chat?new=ready',{waitUntil:'commit'});
 const search=page.getByRole('searchbox',{name:'Search ready-made agents'});
 await search.fill('SEO');
 await expect(page.locator('.tpl')).toHaveCount(1);
 await expect(limitLine(page,'gallery')).toHaveCount(0);
 await motionEnded(page.getByRole('dialog'),'the gallery');
 const at=await search.boundingBox();
 engine.release();
 await expect(limitLine(page,'gallery')).toContainText('The Agents are at the provider’s limit until',{timeout:40000});
 await expect(search).toBeFocused(); await expect(search).toHaveValue('SEO');
 expect(await search.boundingBox()).toEqual(at);
 // The roles asked for are read by now, so the card adds its role.
 await expect(page.locator('.tpl').getByRole('button',{name:/^Add /})).toBeEnabled();
});

test('a Company with no model says so once the Engine answers',async({page})=>{
 for(const profile of [space,co,'ads']) Object.assign(fake.settings.profiles.get(profile)!,{provider:'auto',model:'',env:{}});
 const engine=await heldFor(page,'manager@example.com');
 await page.goto('/c/pq-learning/chat');
 await box(page).fill('Plan the launch');
 await expect.poll(engine.held).toBeGreaterThan(0);
 await expect(noModel(page)).toHaveCount(0); await expect(limitLine(page,'composer')).toHaveCount(0);
 engine.release();
 await expect(noModel(page)).toContainText('This company has no AI subscription or model key connected yet',{timeout:40000});
 await expect(box(page)).toBeFocused(); await expect(box(page)).toHaveValue('Plan the launch');
});

// #4942: an Owner's own empty Conversation with the main Agent, where first run lands, reads the same line the same way.
test('with the Engine held, an empty Conversation with the main Agent is drawn and typed in, and says there is no model once it answers',async({page})=>{
 const empty=randomUUID();
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name) values ('${empty}','${company}','20000000-0000-0000-0000-000000000001','${lead}','Lead')`);
 const engine=await heldFor(page,'omar@example.com');
 const asked=page.waitForRequest(isModelRead,{timeout:20000}); asked.catch(()=>{});
 let answered=false; page.on('response',response=>{ answered||=isModelRead(response.request()); });
 await page.goto(`/c/pq-learning/conversations/${empty}?first=alone`,{waitUntil:'commit'});
 await box(page).fill('Plan the launch');
 // The drawn page asks whether there is a model itself and has no answer yet, so the box waited for none.
 await asked; expect(answered).toBe(false);
 await expect.poll(engine.held).toBeGreaterThan(0);
 await expect(noModel(page)).toHaveCount(0);
 const at=await box(page).boundingBox();
 engine.release();
 await expect(noModel(page)).toContainText('This company has no AI subscription or model key connected yet',{timeout:40000});
 await expect(box(page)).toBeFocused(); await expect(box(page)).toHaveValue('Plan the launch');
 expect(await box(page).boundingBox()).toEqual(at);
 // First run's flag leaves the address, and nothing said that all is set.
 await expect(page).toHaveURL(`/c/pq-learning/conversations/${empty}`);
 await expect(page.getByText(/All set\./)).toHaveCount(0);
});

test('an Engine that never answers leaves the chat open and typed in, with neither line',async({page})=>{
 fake.settings.providerLimits.anthropic=resets();
 const engine=await heldFor(page,'manager@example.com');
 await page.goto('/c/pq-learning/chat');
 await box(page).fill('Plan the launch');
 // Both lines are asked for and held to the end of the test; the page is whole without them.
 await expect.poll(engine.held).toBeGreaterThan(1);
 await box(page).press('End'); await page.keyboard.type(' now');
 await expect(box(page)).toBeFocused(); await expect(box(page)).toHaveValue('Plan the launch now');
 await expect(page.getByRole('status').filter({hasText:'Opening page'})).toHaveCount(0);
 await expect(noModel(page)).toHaveCount(0); await expect(limitLine(page,'composer')).toHaveCount(0);
});

test('a new chat\'s address opens the details on the tab it names, whose reads the page does not wait for',async({page})=>{
 await signIn(page,'omar@example.com','/c/pq-learning/settings?section=account');
 // Of this page's reads only the details' own ask for the Company's log, so the lock holds them alone.
 const reads=await holdReads('company_log');
 const waiting=async()=>Number((await asAdmin("copy (select count(*) from pg_locks where locktype='advisory' and not granted) to stdout;")).trim());
 try {
  await page.goto(`/c/pq-learning/chat/${other}?tab=memory`,{waitUntil:'commit'});
  await box(page).fill('Plan the launch');
  await expect(page.locator('#dp-tab-memory')).toHaveAttribute('aria-selected','true');
  await expect(page.locator('#dp-tab-activity')).toHaveAttribute('aria-selected','false');
  await expect(page.locator('#dp-panel')).toBeEmpty();
  expect(await waiting(),'the details are still being read').toBeGreaterThan(0);
  reads.letGo();
  await expect(page.locator('#dp-panel')).not.toBeEmpty();
  await expect(page.locator('#dp-tab-memory')).toHaveAttribute('aria-selected','true');
  await expect(box(page)).toHaveValue('Plan the launch');
 } finally { await reads.stop(); }
});

test('a new chat\'s opening writes its step times to the web log',async({page})=>{
 const from=(await readFile(serverLogOf(),'utf8').catch(()=>'')).length;
 await signIn(page,'omar@example.com','/c/pq-learning/chat');
 await expect(box(page)).toBeVisible();
 const lines=async()=>(await readFile(serverLogOf(),'utf8').catch(()=>'')).slice(from).split('\n').filter(entry=>entry.includes('"new_chat_opened"'))
  .map(entry=>JSON.parse(entry.slice(entry.indexOf('{'))) as {company:string,render:string,ms:Record<string,number>});
 // The Device app opens no page of the server's, so its opening writes none (docs/production-logs.md).
 if(await doorOf(page.context())==='device') return expect(await lines()).toEqual([]);
 await expect.poll(async()=>(await lines()).find(entry=>entry.company===company&&entry.render==='open'),{timeout:10000}).toMatchObject({ms:{frame:expect.any(Number),opening:expect.any(Number),reads:expect.any(Number),firstByte:expect.any(Number),done:expect.any(Number)}});
});
