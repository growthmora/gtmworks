import { test, expect, laneRunAsync, laneRowsAsync } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { signIn } from './sign-in';
import { laneHermes } from './lane-hermes';

// An Agent's Memory tab past its notes (#3707 slice 2; design-reference-layout/app/agent-memory.js): how its memory works
// and its long-term memory, the Engine's own (docs/engine-probes/memory-learning.md). An Administrator changes each key
// and uses a provider once the Engine says it is ready; a Viewer reads them and is offered no control that changes them.
const company='10000000-0000-0000-0000-000000000001';
const viewer='20000000-0000-0000-0000-000000000004';
const fixture=JSON.parse(readFileSync('tests/engine-schema.json','utf8'));

let fake:Awaited<ReturnType<typeof laneHermes>>;
test.beforeEach(async()=>{
 fake=await laneHermes();
 fake.settings.configDefaults=fixture.defaults;
 fake.settings.configSchema={fields:fixture.schema,category_order:[]};
});
test.afterEach(async()=>{ await fake?.close(); });

async function scout() {
 const id=randomUUID(); const profile=`ag-${id.replaceAll('-','')}`;
 await laneRunAsync(`do $$ begin
  insert into public.agent_profiles(agent_id,company_id) values ('${id}','${company}');
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${id}','${company}','${randomUUID()}','Scout',false,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','co-'||replace('${company}','-',''),true)
   on conflict (company_id) do update set tools_confirmed=true,tools_pending=false;
 end $$;`);
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{},display_name:'Scout'});
 return {id,profile};
}
const memoryOf=(profile:string)=>fake.settings.profiles.get(profile)?.config?.memory??{};

test('an Administrator changes how an Agent\'s memory works and gives it a long-term memory once it is ready',async({page})=>{
 const {id,profile}=await scout();
 try {
  await signIn(page,'omar@example.com',`/c/rs-learning/agents/${id}/memory`);
  const panel=page.getByRole('tabpanel',{name:'Memory'});
  await expect(panel.getByRole('heading',{name:'How its memory works'})).toBeVisible();
  // What the Engine holds, its own defaults on a fresh profile.
  await expect(panel.getByRole('switch',{name:'Keep notes'})).toHaveAttribute('aria-checked','true');
  const people=panel.getByRole('switch',{name:'Remember people'});
  await expect(people).toHaveAttribute('aria-checked','true');
  await expect(panel.getByRole('radiogroup',{name:'Notes space'}).getByRole('radio',{name:'Normal'})).toHaveAttribute('aria-checked','true');
  await expect(panel.getByLabel('Reminds itself to save what it learned')).toHaveValue('10');
  // Each change is written to the Agent's own profile and read back.
  await people.click();
  await expect(people).toHaveAttribute('aria-checked','false');
  await expect.poll(()=>memoryOf(profile).user_profile_enabled).toBe(false);
  await panel.getByRole('radiogroup',{name:'Notes space'}).getByRole('radio',{name:'Large'}).click();
  await expect.poll(()=>memoryOf(profile).memory_char_limit).toBe(4400);
  await expect(panel.getByRole('radiogroup',{name:'Notes space'}).getByRole('radio',{name:'Large'})).toHaveAttribute('aria-checked','true');
  await panel.getByLabel('Reminds itself to save what it learned').selectOption({label:'Never; only when asked'});
  await expect.poll(()=>memoryOf(profile).nudge_interval).toBe(0);
  // One Company log row names each change.
  const logged=async(settings:string)=>(await laneRowsAsync<{n:number}>(`select count(*)::int as n from public.company_log where company_id='${company}' and agent_id='${id}' and details->>'setting' in (${settings})`))[0]?.n;
  await expect.poll(()=>logged(`'memory.user_profile_enabled','memory.memory_char_limit','memory.nudge_interval'`)).toBe(3);

  // Long-term memory: the built-in notes in use, ByteRover unable to run here, RetainDB waiting for its key.
  const providers=panel.getByRole('radiogroup',{name:'Long-term memory'});
  await expect(providers.getByRole('radio',{name:/^Built-in notes only/})).toHaveAttribute('aria-checked','true');
  await expect(providers.getByRole('radio',{name:/^byterover/})).toBeDisabled();
  await expect(providers.getByRole('radio',{name:/^byterover/})).toContainText('Can’t run on this install');
  await providers.getByRole('radio',{name:/^retaindb/}).click();
  const setup=panel.getByRole('form',{name:'Set up retaindb'});
  await expect(setup.getByText(/^Api Key: not set yet/)).toBeVisible();
  await expect(setup.getByRole('link',{name:'Open Tools’ keys › Memory'})).toHaveAttribute('href','/c/rs-learning/settings?section=tools#tk-group-memory');
  await expect(setup.getByLabel('Base Url')).toHaveValue('https://api.retaindb.com');
  await setup.getByLabel('Project').fill('acme');
  await setup.getByRole('button',{name:'Test, then use it'}).click();
  // Without its key the Engine keeps the project but does not use it.
  await expect(panel.getByRole('alert')).toHaveText('It isn’t ready yet: set its key in Tools’ keys first.');
  await expect.poll(()=>memoryOf(profile).provider??'').toBe('');
  // Once Tools' keys holds its key, the same press uses it.
  fake.settings.memoryKeysSet.add('retaindb');
  await setup.getByRole('button',{name:'Test, then use it'}).click();
  await expect(providers.getByRole('radio',{name:/^retaindb/})).toHaveAttribute('aria-checked','true');
  await expect(providers.getByRole('radio',{name:/^retaindb/})).toContainText('In use');
  expect(memoryOf(profile).provider).toBe('retaindb');
  expect(fake.settings.memoryProviderValues.get(profile)?.retaindb?.project).toBe('acme');
  // And back to the built-in notes alone with one press.
  await providers.getByRole('radio',{name:/^Built-in notes only/}).click();
  await expect(providers.getByRole('radio',{name:/^Built-in notes only/})).toHaveAttribute('aria-checked','true');
  expect(memoryOf(profile).provider).toBe('');
  // Each provider change is one row too: to RetainDB, and back.
  await expect.poll(()=>logged(`'memory.provider'`)).toBe(2);
 } finally { await laneRunAsync(`delete from public.hermes_agents where id='${id}'`); }
});

test('a Viewer reads how an Agent\'s memory works and its long-term memory, and can change neither',async({page})=>{
 const {id,profile}=await scout();
 await laneRunAsync(`insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${viewer}','${id}')`);
 fake.settings.memoryKeysSet.add('retaindb');
 try {
  await signIn(page,'viewer@example.com',`/c/rs-learning/agents/${id}/memory`);
  const panel=page.getByRole('tabpanel',{name:'Memory'});
  await expect(panel.getByRole('switch',{name:'Keep notes'})).toHaveAttribute('aria-checked','true');
  await expect(panel.getByRole('switch',{name:'Keep notes'})).toBeDisabled();
  await expect(panel.getByRole('radiogroup',{name:'Notes space'}).getByRole('radio',{name:'Large'})).toBeDisabled();
  await expect(panel.getByLabel('Reminds itself to save what it learned')).toBeDisabled();
  await expect(panel.getByText('Only an Administrator changes how its memory works.')).toBeVisible();
  await expect(panel.getByRole('radiogroup',{name:'Long-term memory'}).getByRole('radio',{name:/^retaindb/})).toBeDisabled();
  // Asked directly, the server refuses both writes and a provider's fields, and the Engine is not changed.
  for(const [path,body] of [['/api/agent-settings',{company,agent:id,setting:'memory.memory_enabled',value:false}],['/api/agent-memory-settings',{company,agent:id,provider:'retaindb'}]] as const) {
   const answer=await page.request.post(path,{data:body,headers:{'Content-Type':'application/json',Origin:new URL(page.url()).origin}});
   expect(answer.status(),path).toBe(403);
  }
  expect((await page.request.get(`/api/agent-memory-settings?company=${company}&agent=${id}&provider=retaindb`)).status()).toBe(403);
  expect(memoryOf(profile).memory_enabled).toBeUndefined();
  expect(memoryOf(profile).provider).toBeUndefined();
 } finally {
  await laneRunAsync(`delete from public.member_agent_access where person_id='${viewer}' and agent_id='${id}'`);
  await laneRunAsync(`delete from public.hermes_agents where id='${id}'`);
 }
});
