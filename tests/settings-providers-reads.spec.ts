import { test, expect, freshSeed, laneRunAsync } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { giveSharedSpace } from './shared-space';
import { signIn } from './sign-in';

// #2997: Settings › Subscription and models judges each part's read in its own shape. An Owner whose model choices
// cannot be read (the Company's shared space not recorded yet, #3020) still sees each Agent's model and its sub-agent
// limit, and only the pickers say their choices are unread; a stopped Engine's answer replaces the Providers list read
// before, and says the Engine is not running.
const company='10000000-0000-0000-0000-000000000001';
const hex=company.replaceAll('-','');
const space=`cs-${hex}`; const co=`co-${hex}`;
const lead=randomUUID();
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 const profile=(config:object={})=>({soul:'',provider:'anthropic',model:'claude-opus-4-6',key:fake.settings.key,config,credentials:{},env:{ANTHROPIC_API_KEY:'sk-ant-playwright-test-only-0123456789'}});
 fake.settings.profiles.set(space,profile());
 fake.settings.profiles.set(co,profile({delegation:{max_concurrent_children:4}}));
 fake.settings.providerModels.anthropic=['claude-opus-4-6','claude-sonnet-4-6'];
 // The Company's main Agent and its own profile, as the worker leaves them; its shared space is not recorded yet.
 await laneRunAsync(`do $$ begin
  update public.people set language='en' where id='20000000-0000-0000-0000-000000000001';
  update public.hermes_agents set is_default=false where company_id='${company}' and is_default;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${co}');
  insert into public.company_profiles(company_id,profile,tools_confirmed,skills_shared) values ('${company}','${co}',true,true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false,skills_shared=true;
  delete from public.company_shared_spaces where company_id='${company}';
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

test('an Owner whose model choices cannot be read sees each Agent\'s model and sub-agent limit, and the pickers say their choices are unread',async({page})=>{
 await signIn(page,'omar@example.com','/c/pq-learning/settings?section=models');
 const row=page.locator(`#mdl-agent-${lead}`);
 await expect(row.locator(`#mdl-agent-${lead}-model`)).toContainText('claude-opus-4-6',{timeout:30000});
 await expect(page.locator('#md-default .md-choices-unread')).toHaveText('Couldn’t read the model choices right now. Try again'); await expect(page.locator('#md-default .md-choices-unread').getByRole('button',{name:'Try again',includeHidden:true})).toHaveCount(1);
 await expect(page.locator('#md-default [role=radio]')).toHaveCount(0);
 // The sub-agent limit its profile holds, which an Owner's unread choices used to hide (#3020), in Each agent's row (#2705).
 const advanced=page.locator(`#mdl-sub-${lead}-advanced`);
 await page.locator('#md-each-head').click();
 await expect(page.locator('#md-each-head')).toHaveAttribute('aria-expanded','true');
 await advanced.getByText('Advanced',{exact:true}).click();
 await expect(page.locator(`#mdl-sub-${lead}-max_concurrent_children`)).toHaveValue('4');
 // Its own picker read its choices once reached for: unread too, and said so.
 await expect(page.locator(`#mdl-sub-${lead}-model option[value="-unread"]`)).toHaveCount(1);
});

test('a ChatGPT account connected while the shared space\'s key pool fails shows at once, and only the keys\' quota is read again',async({page})=>{
 // The shared space is recorded now, so the Company's key is listed.
 await giveSharedSpace(null,company);
 await signIn(page,'omar@example.com','/c/pq-learning/settings?section=models');
 await expect(page.locator('#pv-row-key-anthropic')).toBeVisible({timeout:30000});
 await expect(page.locator('[id^="pv-row-sub-openai-codex"]')).toHaveCount(0);
 // An account is connected on the root while the pool of the shared space, which holds the key, does not answer, nor the
 // main Agent's own, which the quota is read from too since #3406: the quota is then unread as a whole (#3437).
 fake.settings.defaultCredentials['openai-codex']='test-only-codex-token';
 fake.settings.defaultPool['openai-codex']=[{id:'c0dex1',label:'omar@example.com',auth_type:'oauth',source:'manual:device_code',priority:0,access_token:'test-only-codex-token'}];
 fake.settings.poolFailAt.add(space); fake.settings.poolFailAt.add(co);
 try {
  await page.goto('/c/pq-learning/settings?section=models');
  await expect(page.locator('#pv-row-sub-openai-codex-c0dex1')).toBeVisible({timeout:30000});
  // The account's details are inline with its row, without opening it.
  await expect(page.locator('#pv-d-sub-openai-codex-c0dex1')).toBeVisible();
  // Connected, so it draws no Status of its own (#4465).
  await expect(page.locator('#sub-openai-codex-c0dex1-state')).toHaveCount(0);
  await expect(page.locator('#pv-read-again')).toBeVisible();
  // The pool answers again: the quota is read, and the list stops saying it is read again.
  fake.settings.poolFailAt.delete(space); fake.settings.poolFailAt.delete(co);
  await expect(page.locator('#pv-read-again')).toHaveCount(0,{timeout:45000});
  await expect(page.locator('#pv-row-sub-openai-codex-c0dex1')).toBeVisible();
  await expect(page.locator('#pv-d-sub-openai-codex-c0dex1')).toBeVisible();
 } finally { fake.settings.poolFailAt.delete(space); fake.settings.poolFailAt.delete(co); }
});

test('a stopped Engine\'s answer replaces the Providers list read before, and says the Engine is not running',async({page})=>{
 // The shared space is recorded now, so the Company's key is listed.
 await giveSharedSpace(null,company);
 await signIn(page,'omar@example.com','/c/pq-learning/settings?section=models');
 await expect(page.locator('#pv-row-key-anthropic')).toBeVisible({timeout:30000});
 await expect(page.locator('#sub-no-engine')).toHaveCount(0);
 // The Engine stops: both its listeners refuse the connection, as a stopped container's do (#3006).
 await fake.stop();
 try {
  // The page draws at once with the list the web process kept, and the new read replaces it.
  await page.goto('/c/pq-learning/settings?section=models');
  await expect(page.locator('#sub-no-engine')).toHaveText('The Agents’ Engine isn’t running. The install owner can start it from the server.',{timeout:30000});
  await expect(page.locator('#md-providers').getByRole('button')).toHaveCount(0);
  await expect(page.locator('#pv-read-again')).toHaveCount(0);
 } finally { await fake.start(); }
 // The same in one visit: the list this browser itself kept (the section opened again from another) is replaced too.
 await page.goto('/c/pq-learning/settings?section=models');
 await expect(page.locator('#pv-row-key-anthropic')).toBeVisible({timeout:30000});
 await expect(page.locator('#sub-no-engine')).toHaveCount(0);
 await fake.stop();
 try {
  await page.locator('#sov-nav-account').click();
  await expect(page).toHaveURL(/section=account/);
  await page.locator('#sov-nav-models').click();
  await expect(page).toHaveURL(/section=models/);
  await expect(page.locator('#sub-no-engine')).toBeVisible({timeout:30000});
  await expect(page.locator('#pv-row-key-anthropic')).toHaveCount(0);
  await expect(page.locator('#pv-read-again')).toHaveCount(0);
 } finally { await fake.start(); }
});

test('a sign-in read whose sign-ins the Engine did not answer is never kept: the web process still answers the last good one',async({page})=>{
 await giveSharedSpace(null,company);
 await signIn(page,'omar@example.com','/c/pq-learning/settings?section=models');
 await expect(page.locator('#pv-row-key-anthropic')).toBeVisible({timeout:30000});
 const part=`/api/settings-parts?company=${company}&part=signIns`;
 const keptNow=async()=>(await page.request.get(`${part}&kept=1`)).json() as Promise<{kept?:boolean,data?:{signIns?:unknown}}>;
 await expect.poll(async()=>(await keptNow()).data?.signIns??null,{timeout:15000}).not.toBeNull();
 // The root's sign-ins stop answering: the read that follows has them unknown (#2610), and says it is partial.
 fake.settings.managedFail=(method,path)=>method==='GET'&&path.startsWith('/api/providers/oauth')&&!path.includes('profile=')?500:null;
 try {
  const fresh=await (await page.request.get(part)).json() as {partial?:boolean,data?:{signIns?:unknown}};
  expect(fresh.data?.signIns).toBeNull();
  expect(fresh.partial).toBe(true);
  const after=await keptNow();
  expect(after.kept).toBe(true);
  expect(after.data?.signIns).not.toBeNull();
 } finally { fake.settings.managedFail=null; }
});
