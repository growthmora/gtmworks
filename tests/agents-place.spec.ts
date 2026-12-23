import { test, expect, laneRunAsync } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { signIn } from './sign-in';
import { laneHermes } from './lane-hermes';
import { asAdmin } from './slow-reads';

// The Agents place (#3707; design-reference-layout: app/agents.js): the rail's Agents lists the Agents a person works
// with, and each opens its page with nine tabs at their own addresses. A Viewer sees only the Agents they work with, reads
// every tab, and is offered no control that changes an Agent.
const company='10000000-0000-0000-0000-000000000001';
const viewer='20000000-0000-0000-0000-000000000004';
const tabs=['Activity','Tasks','Files','Memory','Routines','Tools','Learning','Log','Settings'];

let fake:Awaited<ReturnType<typeof laneHermes>>;
test.beforeEach(async()=>{ fake=await laneHermes(); });
test.afterEach(async()=>{ await fake?.close(); });

async function agents(...names:string[]) {
 const made=names.map(name=>({name,id:randomUUID()}));
 await laneRunAsync(`do $$ begin
  insert into public.agent_profiles(agent_id,company_id) values ${made.map(row=>`('${row.id}','${company}')`).join(',')};
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ${made.map(row=>`('${row.id}','${company}','${randomUUID()}','${row.name}',false,'ag-${row.id.replaceAll('-','')}')`).join(',')};
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','co-'||replace('${company}','-',''),true)
   on conflict (company_id) do update set tools_confirmed=true,tools_pending=false;
 end $$;`);
 return made;
}
const cleanup=async(rows:{id:string}[])=>await laneRunAsync(`delete from public.hermes_agents where id in (${rows.map(row=>`'${row.id}'`).join(',')})`);

test('the rail\'s Agents lists the Agents; a tile opens the Agent\'s page, whose nine tabs each have their address and the keys move between them',async({page})=>{
 const made=await agents('Scout');
 const [scout]=made;
 // The Engine keeps the Agent's profile, so its Name can be saved.
 fake.settings.profiles.set(`ag-${scout.id.replaceAll('-','')}`,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{},display_name:'Scout'});
 try {
  await signIn(page,'omar@example.com','/c/rs-learning/chat');
  await page.getByRole('navigation',{name:'Navigation'}).getByRole('link',{name:'Agents',exact:true}).click();
  await expect(page).toHaveURL('/c/rs-learning/agents');
  await expect(page.getByRole('heading',{level:1,name:'Agents'})).toBeVisible();
  const list=page.getByRole('main').getByRole('list',{name:'Agents'});
  // Each tile names its Agent and its state; only the main Agent is marked Main.
  await expect(list.getByRole('link',{name:/^Scout/})).toContainText('Idle');
  await expect(list.getByRole('link',{name:/^Scout/})).not.toContainText('Main');
  await list.getByRole('link',{name:/^Scout/}).click();
  await expect(page).toHaveURL(`/c/rs-learning/agents/${scout.id}`);
  await expect(page.getByRole('heading',{level:2,name:'Scout'})).toBeVisible();
  const tablist=page.getByRole('tablist',{name:'Scout’s page'});
  await expect(tablist.getByRole('tab')).toHaveText(tabs);
  await expect(tablist.getByRole('tab',{name:'Activity'})).toHaveAttribute('aria-selected','true');
  await expect(page.getByRole('tabpanel',{name:'Activity'})).toContainText('Latest activity');
  // The arrow keys, Home and End move between the tabs, each at its own address.
  await tablist.getByRole('tab',{name:'Activity'}).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(`/c/rs-learning/agents/${scout.id}/tasks`);
  await expect(tablist.getByRole('tab',{name:'Tasks'})).toBeFocused();
  await page.keyboard.press('End');
  await expect(page).toHaveURL(`/c/rs-learning/agents/${scout.id}/settings`);
  await expect(page.getByRole('tabpanel',{name:'Settings'})).toContainText('Identity');
  await page.keyboard.press('Home');
  await expect(page).toHaveURL(`/c/rs-learning/agents/${scout.id}`);
  // Tools names what is held for every Agent, with the decision that holds it.
  await tablist.getByRole('tab',{name:'Tools'}).click();
  const tools=page.getByRole('tabpanel',{name:'Tools'});
  await expect(tools.getByText('Browser toolset: off; the Agent’s screen stands in for it (ADR 0042).')).toBeVisible();
  await expect(tools.getByText('Per-app tool filters: none; every App gives all its tools (ADR 0021).')).toBeVisible();
  // Log opens the activity log filtered to the Agent.
  await tablist.getByRole('tab',{name:'Log'}).click();
  await expect(page.getByRole('tabpanel',{name:'Log'}).getByRole('link',{name:'Open the activity log'})).toHaveAttribute('href',`/c/rs-learning/log?who=t:${scout.id}`);
  // The log's closing line is on the first screen of a short log: an icon with no size once pushed it a page down (#4074).
  await expect(page.getByRole('tabpanel',{name:'Log'}).getByText('Nothing in the log is ever deleted, not even by an Administrator.')).toBeInViewport();
  // A changed Name shows the save bar; Save writes it to the Engine and the bar goes.
  await page.goto(`/c/rs-learning/agents/${scout.id}/settings`);
  const bar=page.getByRole('region',{name:'Save settings'});
  await expect(bar).toBeHidden();
  // What the Tools and Learning tabs and the page's own bar hold is not drawn here again (#4074).
  await expect(page.getByRole('heading',{name:'Tools and skills'})).toHaveCount(0);
  await expect(page.getByRole('link',{name:'Talk to Scout'})).toHaveCount(1);
  await page.getByRole('tabpanel',{name:'Settings'}).getByRole('textbox',{name:'Name',exact:true}).fill('Scout Two');
  await expect(bar).toContainText('You have unsaved changes');
  await bar.getByRole('button',{name:'Save',exact:true}).click();
  await expect(bar).toBeHidden();
  await expect(page.getByRole('heading',{level:2,name:'Scout Two'})).toBeVisible();
  // An Administrator reaches every Engine setting of the Agent from its Settings tab.
  await page.getByRole('link',{name:'Every Engine setting of Scout Two'}).click();
  await expect(page).toHaveURL(`/c/rs-learning/agents/${scout.id}/settings?view=advanced`);
  // On a phone the nine tabs scroll on their own: the page itself never scrolls sideways.
  await page.setViewportSize({width:390,height:844});
  await page.goto(`/c/rs-learning/agents/${scout.id}`);
  const main=page.getByRole('main');
  await expect(main.getByRole('tablist',{name:'Scout Two’s page'})).toBeVisible();
  expect(await main.evaluate(node=>node.scrollWidth-node.clientWidth)).toBeLessThanOrEqual(0);
  // A tab that does not exist, or an Agent of no page, is not found.
  expect((await page.request.get(`/c/rs-learning/agents/${scout.id}/nope`)).status()).toBe(404);
  expect((await page.request.get(`/c/rs-learning/agents/${randomUUID()}`)).status()).toBe(404);
 } finally { await cleanup(made); }
});

// #4130: an old Agent address in Settings opens the Agent's own Settings, Memory or Advanced settings, and an old Tools
// or Skills fragment opens the tab that holds it now, focused at that part.
// Every tile shows the same part, whether its Agent's profile is still on the Engine: each asked the server for it by
// itself, and the page's read of the Engine waited for the last of them (#4320).
test('the Agents list asks once for what every tile shows, and reads the Engine for it once',async({page})=>{
 const made=await agents('Scout','Writer','Reader');
 try {
  const asked={kept:0,engine:0};
  page.on('request',request=>{ const url=new URL(request.url()); if(url.searchParams.get('part')==='presence') asked[url.searchParams.has('kept')?'kept':'engine']++; });
  await signIn(page,'omar@example.com','/c/rs-learning/agents');
  // The profiles were never made on the Engine, so the read's answer is drawn on every tile.
  await expect(page.getByRole('main').getByRole('list',{name:'Agents'}).locator('[data-missing]')).toHaveCount(3);
  expect(asked).toEqual({kept:1,engine:1});
 } finally { await cleanup(made); }
});

test('old Settings addresses for an Agent open its own Settings, Memory and Advanced settings and its Tools and Learning parts',async({page})=>{
 const made=await agents('Scout');
 const [scout]=made;
 try {
  await signIn(page,'omar@example.com','/c/rs-learning/home');
  await page.goto(`/c/rs-learning/settings?section=agents&agent=${scout.id}`);
  await expect(page).toHaveURL(`/c/rs-learning/agents/${scout.id}/settings`);
  await expect(page.locator('#agt-settings')).toHaveAttribute('aria-selected','true');
  await page.goto(`/c/rs-learning/settings?agent=${scout.id}&tab=memory`);
  await expect(page).toHaveURL(`/c/rs-learning/agents/${scout.id}/memory`);
  await expect(page.locator('#agt-memory')).toHaveAttribute('aria-selected','true');
  await page.goto(`/c/rs-learning/settings?agent=${scout.id}&tab=advanced`);
  await expect(page).toHaveURL(`/c/rs-learning/agents/${scout.id}/settings?view=advanced`);
  await expect(page.locator('#adv-q')).toBeVisible();
  await page.goto(`/c/rs-learning/settings?agent=${scout.id}#set-h-tools`);
  await expect(page).toHaveURL(`/c/rs-learning/agents/${scout.id}/tools#set-h-tools`);
  await expect(page.locator('#set-h-tools')).toBeFocused();
  await page.goto(`/c/rs-learning/settings?agent=${scout.id}#set-h-skills`);
  await expect(page).toHaveURL(`/c/rs-learning/agents/${scout.id}/learning#set-h-skills`);
  await expect(page.locator('#set-h-skills')).toBeFocused();
 } finally { await cleanup(made); }
});

test('a Viewer sees only the Agents they work with, reads their pages, and is offered nothing that changes them',async({page})=>{
 const made=await agents('Shown','Hidden');
 const [shown,hidden]=made;
 await laneRunAsync(`insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${viewer}','${shown.id}')`);
 try {
  await signIn(page,'viewer@example.com','/c/rs-learning/agents');
  const list=page.getByRole('main').getByRole('list',{name:'Agents'});
  await expect(list.getByRole('link',{name:/^Shown/})).toBeVisible();
  await expect(list.getByRole('link',{name:/^Hidden/})).toHaveCount(0);
  await expect(page.getByRole('link',{name:/for an agent/})).toHaveCount(0);
  // An Agent they don't work with has no page for them, even at its address.
  expect((await page.request.get(`/c/rs-learning/agents/${hidden.id}`)).status()).toBe(404);
  await page.goto(`/c/rs-learning/agents/${shown.id}/settings`);
  await expect(page.getByRole('link',{name:'Talk to Shown'})).toHaveCount(0);
  const settings=page.getByRole('tabpanel',{name:'Settings'});
  await expect(settings.getByText('Agent settings are changed by Administrators and Managers only.')).toBeVisible();
  await expect(settings.getByRole('textbox')).toHaveCount(0);
  await expect(page.getByRole('link',{name:'Every Engine setting of Shown'})).toHaveCount(0);
  // Its Files tab keeps the Library for Managers and up.
  await page.getByRole('tab',{name:'Files'}).click();
  await expect(page.getByRole('tabpanel',{name:'Files'}).getByRole('button',{name:/Add/})).toHaveCount(0);
 } finally { await laneRunAsync(`delete from public.member_agent_access where person_id='${viewer}' and agent_id='${shown.id}'`); await cleanup(made); }
});

test('Numbers and the Activity log show a Viewer only the Agents they work with',async({page})=>{
 const made=await agents('Shown','Hidden');
 const [shown]=made;
 const source=370700;
 await laneRunAsync(`insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${viewer}','${shown.id}')`);
 // Each Agent did one thing an hour ago, as the Engine's audit writes it.
 await asAdmin(`insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at) values
  ${made.map((row,n)=>`('${company}','${row.id}','agent','${row.name}','agent','${row.id}','agent_changed','{"agent_name":"${row.name}"}','hermes_agent_audit',${source+n},now()-interval '1 hour')`).join(',')};`);
 try {
  await signIn(page,'viewer@example.com','/c/rs-learning/log');
  const log=page.getByRole('main');
  await expect(log.getByText('Shown changed the agent “Shown”').first()).toBeVisible();
  await expect(log.getByText(/Hidden/)).toHaveCount(0);
  // Who offers the Agents they work with, not the one kept from them.
  await expect(page.getByRole('combobox',{name:'Who'}).getByRole('option',{name:/Shown/}).first()).toBeAttached();
  await expect(page.getByRole('combobox',{name:'Who'}).getByRole('option',{name:/Hidden/})).toHaveCount(0);
  await page.goto('/c/rs-learning/numbers');
  const numbers=page.getByRole('main');
  await expect(numbers.getByText('Shown changed the agent “Shown”').first()).toBeVisible();
  await expect(numbers.getByText(/Hidden/)).toHaveCount(0);
 } finally {
  await asAdmin(`delete from public.company_log where source='hermes_agent_audit' and source_id between ${source} and ${source+1};`);
  await laneRunAsync(`delete from public.member_agent_access where person_id='${viewer}' and agent_id='${shown.id}'`);
  await cleanup(made);
 }
});
