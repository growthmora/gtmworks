import { test, expect, freshSeed, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #620 (spec #611), #939 (spec #935), on the app: RS Learning holds two Providers of one kind, its Claude subscription (on
// its Engine's root profile) and an Anthropic key (in its shared space), each offering Claude Opus and Claude Sonnet. It
// was updated from a release that kept a switch for each model: the database still says Sonnet is off on both. A model
// has no switch now: the Providers list draws none, and the chat's "+" menu, Lead's model choice and the Fallback model
// each offer Sonnet again, once, with Claude's mark. A model no Provider lists is refused by both writers. A Manager
// reads each Provider's models, and the route that changed a switch is gone.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const rows=(sql:string)=>{ const out=JSON.parse(query(sql)); return (Array.isArray(out)?out:out.rows) as Record<string,unknown>[]; };
const company='10000000-0000-0000-0000-000000000001';
const hex=company.replaceAll('-','');
const space=`cs-${hex}`; const co=`co-${hex}`;
const omar='20000000-0000-0000-0000-000000000001'; const manager='20000000-0000-0000-0000-000000000002';
const lead=randomUUID();
const models=['claude-opus-4-6','claude-sonnet-4-6'];
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 const profile=()=>({soul:'',provider:'anthropic',model:'claude-opus-4-6',key:fake.settings.key,config:{},credentials:{},env:{ANTHROPIC_API_KEY:'sk-ant-playwright-test-only-0123456789'}});
 fake.settings.profiles.set(space,profile());
 fake.settings.profiles.set(co,profile());
 fake.settings.defaultCredentials.anthropic='test-only-claude-oauth';
 fake.settings.subscriptionModels.anthropic=models;
 fake.settings.providerModels.anthropic=models;
 query(`update public.people set language='en' where id in ('${omar}','${manager}')`);
 query(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead','General',true,'${co}');
  insert into public.company_profiles(company_id,profile,tools_confirmed,skills_shared) values ('${company}','${co}',true,true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false,skills_shared=true;
  -- The Company's shared space, where its keys are written (company_key_profiles names it).
  insert into public.company_shared_spaces(company_id,folder) values ('${company}','/opt/data/profiles/${space}/skills') on conflict do nothing;
  insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${manager}','${lead}');
  -- The previous release's switches: Sonnet off on both Providers. Kept with their rows, never read (#939).
  insert into public.company_provider_models(company_id,entry,model,enabled) values
   ('${company}','sub-anthropic','claude-sonnet-4-6',false),('${company}','key-anthropic','claude-sonnet-4-6',false);
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

const field=(page:Page)=>page.locator('.composer__input');
const plus=(page:Page)=>page.locator('.composer .composer__btn[aria-haspopup="menu"]');
async function conversation(page:Page) {
 await page.goto(`/c/rs-learning/chat/${lead}`);
 await field(page).fill('Plan the launch');
 await field(page).press('Enter');
 await page.waitForURL(/\/conversations\/[0-9a-f-]{36}$/);
 return page.url();
}
// The chat's "+" menu: each model choice it offers, and whether each draws Claude's mark.
async function chatPicks(page:Page,at:string) {
 await page.goto(at);
 await expect(async()=>{ await plus(page).click(); await expect(page.getByRole('menu').getByRole('menuitemradio').first()).toBeVisible({timeout:2000}); }).toPass({timeout:30000});
 const items=page.getByRole('menu').getByRole('menuitemradio');
 const picks=await items.evaluateAll(nodes=>nodes.map(node=>({text:(node as HTMLElement).innerText.replace(/\s+/g,' ').trim(),claude:!!node.querySelector('.tool-tile svg path[fill="#D97757"]')})));
 await page.keyboard.press('Escape');
 return picks;
}
// Lead's own model choice on its Settings page, with the same marks.
async function agentPicks(page:Page) {
 await page.goto(`/c/rs-learning/settings?agent=${lead}`);
 const group=page.getByRole('radiogroup',{name:/Lead/});
 await expect(group.getByRole('radio').first()).toBeVisible();
 return group.getByRole('radio').evaluateAll(nodes=>nodes.map(node=>({text:(node as HTMLElement).innerText.replace(/\s+/g,' ').trim(),claude:!!node.querySelector('.tool-tile svg path[fill="#D97757"]')})));
}
// The Fallback model's choices on Settings, after its "None".
async function fallbackPicks(page:Page) {
 await page.goto('/c/rs-learning/settings?section=models');
 const group=page.locator('#md-fallback [role="radiogroup"]');
 await expect(group.getByRole('radio').nth(1)).toBeVisible({timeout:30000});
 return (await group.getByRole('radio').evaluateAll(nodes=>nodes.map(node=>(node as HTMLElement).innerText.replace(/\s+/g,' ').trim()))).slice(1);
}
const offered=(picks:{text:string,claude:boolean}[])=>picks.map(pick=>pick.text.split(' ')[0]);
// One Provider's details on Settings, opened from its row.
async function details(page:Page,entry:string) {
 await page.goto('/c/rs-learning/settings?section=models');
 await expect(async()=>{ await page.locator(`#pv-row-${entry}`).click(); await expect(page.locator(`#pv-d-${entry}`)).toBeVisible({timeout:2000}); }).toPass({timeout:30000});
 return page.locator(`#pv-d-${entry}-models`);
}
const switches=()=>rows(`select entry,model,enabled from public.company_provider_models where company_id='${company}' order by entry,model`);
const before=[{entry:'key-anthropic',model:'claude-sonnet-4-6',enabled:false},{entry:'sub-anthropic',model:'claude-sonnet-4-6',enabled:false}];

// One test per screen (#665): they run in order and share the conversation.
let chat='';
test.describe('every model a switched-on Provider lists is offered once, with its mark, though the database says it was switched off',()=>{
 test('each Provider lists both models with no switch beside them', async({page},testInfo)=>{
  await signIn(page,'omar@example.com','/c/rs-learning/home');
  chat=await conversation(page);
  for(const entry of ['sub-anthropic','key-anthropic']) {
   const list=await details(page,entry);
   await expect(list.getByRole('listitem')).toHaveText([/^\s*claude-opus-4-6\s*$/,/^\s*claude-sonnet-4-6\s*$/]);
   // The Provider keeps its own switch (#619); its models have none.
   await expect(list.getByRole('switch')).toHaveCount(0);
   await expect(page.locator(`#pv-d-${entry}`).getByRole('switch',{name:/^claude-/})).toHaveCount(0);
  }
  await page.screenshot({path:testInfo.outputPath('provider-models-no-switch.png')});
 });

 test('the chat\'s "+" menu, Lead\'s model choice and the Fallback model each offer both, once, with Claude\'s mark', async({page},testInfo)=>{
  await signIn(page,'omar@example.com','/c/rs-learning/home');
  const picks=await chatPicks(page,chat);
  expect(offered(picks)).toEqual(models);
  expect(picks.every(pick=>pick.claude)).toBe(true);
  const own=await agentPicks(page);
  expect(offered(own)).toEqual(models);
  expect(own.every(pick=>pick.claude)).toBe(true);
  await page.screenshot({path:testInfo.outputPath('agent-picker-both.png')});
  expect((await fallbackPicks(page)).map(text=>text.split(' ')[0])).toEqual(models);
  // Chosen in the chat, Sonnet is kept on the Conversation.
  const picked=await page.request.post('/api/conversations',{data:{company,conversation:chat.split('/').pop(),intent:'model',choice:{provider:'anthropic',model:'claude-sonnet-4-6'}}});
  expect(picked.status()).toBe(200);
  expect(switches()).toEqual(before);
 });

 test('a model no Provider lists is refused by both writers, and the Engine is never asked to change a model', async({page})=>{
  await signIn(page,'omar@example.com','/c/rs-learning/home');
  const picked=await page.request.post('/api/conversations',{data:{company,conversation:chat.split('/').pop(),intent:'model',choice:{provider:'anthropic',model:'claude-haiku-9'}}});
  expect([picked.status(),(await picked.json()).error]).toEqual([409,'conversationModelNotEnabled']);
  const written=await page.request.post('/api/agent-settings',{data:{company,agent:lead,setting:'model',value:'anthropic/claude-haiku-9'}});
  expect([written.status(),(await written.json()).error]).toEqual([409,'settingModelNotEnabled']);
  expect(fake.settings.profiles.get(co)?.model).toBe('claude-opus-4-6');
 });
});

test('a Manager reads each Provider\'s models, and no route changes a model\'s switch', async({page})=>{
 await signIn(page,'manager@example.com','/c/rs-learning/settings?section=models');
 const list=await details(page,'sub-anthropic');
 await expect(list.getByRole('listitem')).toHaveText([/^\s*claude-opus-4-6\s*$/,/^\s*claude-sonnet-4-6\s*$/]);
 await expect(page.getByRole('switch',{name:/ on Claude$/})).toHaveCount(0);
 const refused=await page.request.post('/api/provider-models',{data:{company,entry:'sub-anthropic',model:'claude-sonnet-4-6',enabled:true}});
 expect(refused.status()).toBe(404);
 expect(switches()).toEqual(before);
});
