import { test, expect } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { signIn } from './sign-in';
import { laneHermes } from './lane-hermes';

// The Agents place (#3707; design-reference-layout: app/agents.js): the rail's Agents lists the Agents a person works
// with, and each opens its page with nine tabs at their own addresses. A Viewer sees only the Agents they work with, reads
// every tab, and is offered no control that changes an Agent.
const company='10000000-0000-0000-0000-000000000001';
const viewer='20000000-0000-0000-0000-000000000004';
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const tabs=['Activity','Tasks','Files','Memory','Routines','Tools','Learning','Log','Settings'];

let fake:Awaited<ReturnType<typeof laneHermes>>;
test.beforeEach(async()=>{ fake=await laneHermes(); });
test.afterEach(async()=>{ await fake?.close(); });

function agents(...names:string[]) {
 const made=names.map(name=>({name,id:randomUUID()}));
 query(`do $$ begin
  insert into public.agent_profiles(agent_id,company_id) values ${made.map(row=>`('${row.id}','${company}')`).join(',')};
  insert into public.hermes_agents(id,company_id,name,is_default,profile) values ${made.map(row=>`('${row.id}','${company}','${row.name}',false,'ag-${row.id.replaceAll('-','')}')`).join(',')};
 end $$;`);
 return made;
}
const cleanup=(rows:{id:string}[])=>query(`delete from public.hermes_agents where id in (${rows.map(row=>`'${row.id}'`).join(',')})`);

test('the rail\'s Agents lists the Agents; a tile opens the Agent\'s page, whose nine tabs each have their address and the keys move between them',async({page})=>{
 const made=agents('Scout');
 const [scout]=made;
 try {
  await signIn(page,'omar@example.com','/c/rs-learning/chat');
  await page.locator('.shell-rail [data-place="agents"]').click();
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
  // An Administrator reaches every Engine setting of the Agent from its Settings tab.
  await page.goto(`/c/rs-learning/agents/${scout.id}/settings`);
  await page.getByRole('link',{name:'Every Engine setting of Scout'}).click();
  await expect(page).toHaveURL(`/c/rs-learning/agents/${scout.id}/settings?view=advanced`);
  // A tab that does not exist, or an Agent of no page, is not found.
  expect((await page.request.get(`/c/rs-learning/agents/${scout.id}/nope`)).status()).toBe(404);
  expect((await page.request.get(`/c/rs-learning/agents/${randomUUID()}`)).status()).toBe(404);
 } finally { cleanup(made); }
});

test('a Viewer sees only the Agents they work with, reads their pages, and is offered nothing that changes them',async({page})=>{
 const made=agents('Shown','Hidden');
 const [shown,hidden]=made;
 query(`insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${viewer}','${shown.id}')`);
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
 } finally { query(`delete from public.member_agent_access where person_id='${viewer}' and agent_id='${shown.id}'`); cleanup(made); }
});
