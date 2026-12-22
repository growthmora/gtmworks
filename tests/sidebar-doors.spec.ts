import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { showPanel, signIn } from './sign-in';

// #2080 (spec #2076, ADR 0041 items 1 to 3): the doors to an Agent. Pressing its face in the sidebar, or its row in the
// Agents list, opens its Team chat; "Chats" opens the main Agent's; the pen in the Team chat's header and the pen on its
// face open a new private Conversation with it, and the pen at the top of the sidebar stays a new private Conversation
// with the main Agent. The sidebar has no Team chat section, and "All conversations" and the recent chats list private
// Conversations only. A Viewer gets no pen.
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const mainProfile=`co-${company.replaceAll('-','')}`;
const profileOf=(id:string)=>id===lead?mainProfile:`ag-${id.replaceAll('-','')}`;
let fake:Awaited<ReturnType<typeof laneHermes>>;
let lead='';
let reach='';
let fresh='';
const sidebar=(page:Page)=>page.locator('.sidebar');
const tile=(page:Page,name:string)=>sidebar(page).locator('.agent-tile:not(.agent-tile--new)').filter({hasText:name});
const pen=(page:Page,name:string)=>page.getByRole('link',{name:`New private conversation with ${name}`});

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 await laneRunAsync(`update public.people set name=case id when '${omar}' then 'Omar' else name end,language='en' where id='${omar}'`);
 await laneRunAsync(`update public.hermes_agents set is_default=false where company_id='${company}' and is_default`);
 await laneRunAsync(`insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${mainProfile}',true)
  on conflict (company_id) do update set tools_confirmed=true,tools_pending=false`);
 lead=randomUUID(); reach=randomUUID(); fresh=randomUUID();
 await laneRunAsync(`do $$ begin
  insert into public.agent_profiles(agent_id,company_id,tools_confirmed) values ('${reach}','${company}',true),('${fresh}','${company}',true);
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
   ('${lead}','${company}','${randomUUID()}','Mona',true,'${profileOf(lead)}'),
   ('${reach}','${company}','${randomUUID()}','Reach',false,'${profileOf(reach)}');
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile,requested_by,created_at) values
   ('${fresh}','${company}','${randomUUID()}','Fresh',false,'${profileOf(fresh)}','${omar}',now());
 end $$;`);
 for(const id of [lead,reach,fresh]) fake.settings.profiles.set(profileOf(id),{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
});
test.afterAll(async()=>{ await fake?.close(); });

test('a face, a row of the Agents list and Chats open the Team chat; the pens open a new private Conversation',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com','/c/rs-learning/work/kanban'); await showPanel(page);
 // One list of Agents: no section of Team chats.
 await expect(tile(page,'Reach')).toBeVisible();
 await expect(page.locator('#sb-team')).toHaveCount(0);
 await expect(sidebar(page).getByRole('heading',{name:/Team chats/})).toHaveCount(0);
 // The face opens its Team chat, which has the pen beside the Agent's name and the line that the team reads it.
 await tile(page,'Reach').click();
 await expect(page).toHaveURL(`/c/rs-learning/team/${reach}`);
 await expect(page.locator('main .chat__h').filter({hasText:'Team chat with Reach'})).toBeVisible();
 await expect(page.getByText('Everyone who works with Reach reads this chat.')).toBeVisible();
 await expect(tile(page,'Reach')).toHaveAttribute('aria-current','true');
 // The header's pen opens a new private Conversation with that Agent.
 await page.locator('.chat__top').getByRole('link',{name:'New private conversation with Reach'}).click();
 await expect(page).toHaveURL(`/c/rs-learning/chat/${reach}`);
 await expect(page.locator('.chat .empty-chat h2')).toHaveText('Reach');
 // The pen on a face, under the pointer, does the same for another Agent.
 await tile(page,'Mona').hover();
 await expect(pen(page,'Mona')).toBeVisible();
 await pen(page,'Mona').click();
 await expect(page).toHaveURL(`/c/rs-learning/chat/${lead}`);
 // The pen at the top of the side panel is still a new private Conversation with the main Agent (the Work page opens
 // with its panel folded, #3701, and Numbers has none (lab), so it is pressed from Today).
 await page.goto('/c/rs-learning/home');
 await sidebar(page).locator('.sb-icons').getByRole('link',{name:'New chat'}).click();
 await expect(page).toHaveURL('/c/rs-learning/chat');
 // The rail's Chats opens the main Agent's Team chat.
 await page.locator('.shell-rail [data-place="chats"]').click();
 await expect(page).toHaveURL(`/c/rs-learning/team/${lead}`);
 await expect(page.locator('main .chat__h').filter({hasText:'Team chat with Mona'})).toBeVisible();
 await expect(page.locator('.shell-rail [aria-current="page"]')).toHaveAttribute('data-place','chats');
 // The Agents place (#3707): its tile opens the Agent's page, whose Talk opens the Agent's chat.
 await page.goto('/c/rs-learning/agents');
 await page.getByRole('main').getByRole('list',{name:'Agents'}).getByRole('link',{name:/^Reach/}).click();
 await expect(page).toHaveURL(`/c/rs-learning/agents/${reach}`);
 await page.getByRole('link',{name:'Talk to Reach'}).click();
 await expect(page).toHaveURL(`/c/rs-learning/chat/${reach}`);
});

test('All conversations and the recent chats list private Conversations only',async({page})=>{
 test.setTimeout(120000);
 fake.settings.reply=(input:string)=>`Reply to: ${input}`;
 await signIn(page,'omar@example.com',`/c/rs-learning/team/${lead}`);
 // A message in the Team chat makes no row in the person's lists, in the sidebar or in All conversations.
 const box=page.getByLabel('Message',{exact:true});
 await box.fill('Said to the team'); await box.press('Enter');
 await expect(page.locator('.msg[data-author=person]').filter({hasText:'Said to the team'})).toBeVisible();
 await expect(page.locator('.msg[data-author=agent]').filter({hasText:'Said to the team'})).toBeVisible({timeout:20000});
 await page.goto('/c/rs-learning/conversations');
 await expect(page.locator('main')).toBeVisible();
 await expect(page.getByText('Said to the team')).toHaveCount(0);
 await expect(sidebar(page).locator('#sb-recent .thread-item')).toHaveCount(0);
 // A private Conversation with the same Agent, started from the pen, is the only one listed.
 await page.goto(`/c/rs-learning/team/${lead}`);
 await pen(page,'Mona').first().click();
 await expect(page).toHaveURL(`/c/rs-learning/chat/${lead}`);
 await box.fill('Said in private'); await box.press('Enter');
 await expect(page).toHaveURL(/\/c\/rs-learning\/conversations\/[0-9a-f-]{36}$/);
 await expect(sidebar(page).locator('#sb-recent .thread-item')).toHaveCount(1);
 await expect(sidebar(page).locator('#sb-recent .thread-item')).toContainText('Said in private');
 await page.goto('/c/rs-learning/conversations');
 await expect(page.locator('main').getByText('Said in private').first()).toBeVisible();
 await expect(page.getByText('Said to the team')).toHaveCount(0);
});

test('opening an Agent made at the Member\'s request, by its face, takes its New mark away',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com','/c/rs-learning/work/kanban'); await showPanel(page);
 await expect(tile(page,'Fresh').locator('.agent-tile__new')).toHaveText('New');
 const opened=page.waitForResponse(response=>response.url().endsWith('/api/agent-opened')&&response.ok());
 await tile(page,'Fresh').click();
 await expect(page).toHaveURL(`/c/rs-learning/team/${fresh}`);
 expect(await (await opened).json()).toEqual({opened:true});
 await page.reload();
 await expect(tile(page,'Fresh')).toBeVisible();
 await expect(tile(page,'Fresh').locator('.agent-tile__new')).toHaveCount(0);
});

test('a Viewer sees the faces, the Team chat and no pen anywhere',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'viewer@example.com','/c/rs-learning/work/kanban'); await showPanel(page);
 await expect(tile(page,'Mona')).toBeVisible();
 await expect(tile(page,'Mona')).toHaveAttribute('href',`/c/rs-learning/team/${lead}`);
 await expect(pen(page,'Mona')).toHaveCount(0);
 await tile(page,'Mona').click();
 await expect(page).toHaveURL(`/c/rs-learning/team/${lead}`);
 await expect(page.locator('main .chat__h').filter({hasText:'Team chat with Mona'})).toBeVisible();
 await expect(page.getByRole('link',{name:/^New private conversation with/})).toHaveCount(0);
});
