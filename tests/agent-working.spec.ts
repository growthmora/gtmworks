import { test, expect, laneRunAsync, laneRowsAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { signIn } from './sign-in';
import { laneHermes } from './lane-hermes';

// The Models slice of #3707 on an Agent's Settings tab (design-reference-layout/app/agent-settings.js): its personality,
// its time zone, and how it keeps a long chat or job going (compression, prompt caching, the longest tool output it
// reads, the loop stop). Each is the Engine's own key of the Agent's profile, written by an Administrator and logged
// once; every other Role reads them.
const company='10000000-0000-0000-0000-000000000001';
const manager='20000000-0000-0000-0000-000000000002';
const viewer='20000000-0000-0000-0000-000000000004';
const fixture=JSON.parse(readFileSync('tests/engine-schema.json','utf8'));

let fake:Awaited<ReturnType<typeof laneHermes>>;
test.beforeEach(async()=>{
 fake=await laneHermes();
 fake.settings.configDefaults=fixture.defaults;
 fake.settings.configSchema={fields:fixture.schema,category_order:[]};
});
test.afterEach(async()=>{ await fake?.close(); });

async function scout(config:object={}) {
 const id=randomUUID(); const profile=`ag-${id.replaceAll('-','')}`; const name=`Scout ${id.slice(0,4)}`;
 await laneRunAsync(`do $$ begin
  insert into public.agent_profiles(agent_id,company_id) values ('${id}','${company}');
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${id}','${company}','${randomUUID()}','${name}',false,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','co-'||replace('${company}','-',''),true)
   on conflict (company_id) do update set tools_confirmed=true,tools_pending=false;
 end $$;`);
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config,credentials:{},display_name:name});
 return {id,profile,name};
}
const configOf=(profile:string)=>fake.settings.profiles.get(profile)?.config??{};
const access=(person:string,agent:string)=>laneRunAsync(`insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${person}','${agent}') on conflict do nothing`);
const logged=(agent:string)=>laneRowsAsync<{setting:string,new:unknown}>(`select details->>'setting' as setting,details->'new' as new
 from public.company_log where company_id='${company}' and agent_id='${agent}' and action='agent_setting_changed' order by id`);
const groupOf=(page:Page)=>page.getByRole('tabpanel',{name:'Settings'}).getByRole('region',{name:'Personality and context'});

test('an Administrator sets an Agent\'s personality, time zone and context settings, the Engine keeps each, and each is logged once',async({page})=>{
 const {id,profile}=await scout();
 await signIn(page,'omar@example.com',`/c/rs-learning/agents/${id}/settings`);
 const group=groupOf(page);
 await expect(group.getByRole('heading',{name:'Personality',exact:true})).toBeVisible();
 // The Engine's own defaults on a fresh profile.
 const people=group.getByRole('radiogroup',{name:'Personality'});
 await expect(people.getByRole('radio',{name:/None/})).toHaveAttribute('aria-checked','true');
 await expect(people.getByRole('radio')).toHaveCount(7);
 await expect(group.getByRole('combobox',{name:'Its time zone'})).toHaveValue('');
 await expect(group.getByRole('switch',{name:'Compress long chats'})).toHaveAttribute('aria-checked','true');
 await expect(group.getByRole('combobox',{name:'Compress when a chat’s context is this full'})).toHaveValue('0.5');
 await expect(group.getByRole('combobox',{name:'Reuse the start of its prompt'})).toHaveValue('5m');
 await expect(group.getByRole('combobox',{name:'Longest tool output it reads'})).toHaveValue('50000');
 await expect(group.getByRole('switch',{name:'Stop a job that repeats a failing step'})).toHaveAttribute('aria-checked','false');

 await people.getByRole('radio',{name:/Concise/}).click();
 await expect.poll(()=>configOf(profile).display?.personality).toBe('concise');
 await expect(people.getByRole('radio',{name:/Concise/})).toHaveAttribute('aria-checked','true');
 await group.getByRole('combobox',{name:'Its time zone'}).selectOption('Africa/Cairo');
 await expect.poll(()=>configOf(profile).timezone).toBe('Africa/Cairo');
 await group.getByRole('combobox',{name:'Compress when a chat’s context is this full'}).selectOption({label:'85% full'});
 await expect.poll(()=>configOf(profile).compression?.threshold).toBe(0.85);
 await group.getByRole('combobox',{name:'Reuse the start of its prompt'}).selectOption('1h');
 await expect.poll(()=>configOf(profile).prompt_caching?.cache_ttl).toBe('1h');
 await group.getByRole('combobox',{name:'Longest tool output it reads'}).selectOption('20000');
 await expect.poll(()=>configOf(profile).tool_output?.max_bytes).toBe(20000);
 await group.getByRole('switch',{name:'Stop a job that repeats a failing step'}).click();
 await expect.poll(()=>configOf(profile).tool_loop_guardrails?.hard_stop_enabled).toBe(true);
 // Compression off holds its threshold where it was, unchangeable until it is on again.
 await group.getByRole('switch',{name:'Compress long chats'}).click();
 await expect.poll(()=>configOf(profile).compression?.enabled).toBe(false);
 await expect(group.getByRole('combobox',{name:'Compress when a chat’s context is this full'})).toBeDisabled();

 // A reload reads back what the Engine holds.
 await page.reload();
 const again=groupOf(page);
 await expect(again.getByRole('radiogroup',{name:'Personality'}).getByRole('radio',{name:/Concise/})).toHaveAttribute('aria-checked','true');
 await expect(again.getByRole('combobox',{name:'Its time zone'})).toHaveValue('Africa/Cairo');
 await expect(again.getByRole('combobox',{name:'Reuse the start of its prompt'})).toHaveValue('1h');

 await expect.poll(async()=>(await logged(id)).map(row=>[row.setting,row.new])).toEqual([
  ['display.personality','concise'],['timezone','Africa/Cairo'],['compression.threshold',0.85],['prompt_caching.cache_ttl','1h'],
  ['tool_output.max_bytes',20000],['tool_loop_guardrails.hard_stop_enabled',true],['compression.enabled',false]]);
});

test('a personality given another way is drawn as its own choice; a Manager and a Viewer read every value and change nothing',async({page})=>{
 const {id,profile}=await scout({display:{personality:'pirate'},timezone:'Asia/Riyadh',prompt_caching:{cache_ttl:'auto'}});
 await access(manager,id); await access(viewer,id);
 for(const who of ['manager@example.com','viewer@example.com']) {
  await signIn(page,who,`/c/rs-learning/agents/${id}/settings`);
  const group=groupOf(page);
  const people=group.getByRole('radiogroup',{name:'Personality'});
  await expect(people.getByRole('radio',{name:/pirate/})).toHaveAttribute('aria-checked','true');
  await expect(people.getByRole('radio',{name:/pirate/})).toContainText('Given in a chat with /personality.');
  for(const radio of await people.getByRole('radio').all()) await expect(radio).toBeDisabled();
  await expect(group.getByRole('combobox',{name:'Its time zone'})).toHaveValue('Asia/Riyadh');
  await expect(group.getByRole('combobox',{name:'Its time zone'})).toBeDisabled();
  await expect(group.getByRole('combobox',{name:'Reuse the start of its prompt'})).toHaveValue('auto');
  await expect(group.getByRole('switch',{name:'Compress long chats'})).toBeDisabled();
  await expect(group.getByText('Only an Administrator changes its personality, time zone and context settings.')).toBeVisible();
  const asked=await page.request.post('/api/agent-settings',{data:{company,agent:id,setting:'display.personality',value:'concise'}});
  expect(asked.status(),who).toBe(403);
  await page.context().clearCookies();
 }
 // An Administrator's value outside the Engine's bounds is refused before any write.
 await signIn(page,'omar@example.com',`/c/rs-learning/agents/${id}/settings`);
 for(const [setting,value] of [['display.personality','captain'],['compression.threshold',0.2],['prompt_caching.cache_ttl','2h'],['tool_output.max_bytes',0]] as const) {
  const asked=await page.request.post('/api/agent-settings',{data:{company,agent:id,setting,value}});
  expect(asked.status(),setting).toBe(400);
 }
 expect(configOf(profile)).toEqual({display:{personality:'pirate'},timezone:'Asia/Riyadh',prompt_caching:{cache_ttl:'auto'}});
 expect(await logged(id)).toEqual([]);
});
