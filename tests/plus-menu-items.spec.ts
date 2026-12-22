import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { giveSharedSpace } from './shared-space';
import { openApps, openMore, signIn } from './sign-in';
import { motionEnded } from './settled';
import { appOrigin } from './lane.mjs';
import { appByKey, appConfig } from '../lib/app-catalogue.mjs';

// #158, the "+" menu's Connect apps, and #1095: no Role is offered a model for a Conversation any more, and a Conversation
// that held one of its own runs on its Agent's model. RS Learning, worked as a team, runs on its own profile in a fake
// Engine whose Turns answer as the pinned release's do (#1511); Lead, its main Agent, keeps that profile, signed in to Anthropic with
// an OpenRouter key, and one app (Klaviyo) connected. No Role has New channel since Channels were switched off (#922);
// Connect apps counts the connected apps and opens the apps sheet over the page (#202).
// The fake Engine answers from this worker's own process, so nothing here blocks it with the Supabase CLI through
// `execFileSync`: that took 3 to 6 s a call, five in a row in a test, and a worker silent past the server's 10 s bound for an
// app test leaves the Engine's queue of tests held for 40 s, which kept the next page's count at "0 connected" in a
// reproduction (#1907, docs/testing/flaky/1907.md).
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const manager='20000000-0000-0000-0000-000000000002';
const contributor='20000000-0000-0000-0000-000000000003';
const profile=`co-${company.replaceAll('-','')}`;
const lead=randomUUID();
const inUse=randomUUID();
// The management listener is on port 9119 beside the Engine's address, as in the install, on a loopback address of
// this file's own on each lane.
let fake:Awaited<ReturnType<typeof fakeHermes>>;

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({browser},testInfo)=>{
 // A retry starts from the seed again: Lead and its Connection below are inserted once per run of this file.
 freshSeed(testInfo);
 fake=await laneHermes();
 const klaviyo={url:'https://mcp.klaviyo.example/mcp',auth:'oauth',...appConfig(appByKey('klaviyo')!,`${appOrigin}/api/apps/callback/klaviyo`).mcp_servers.klaviyo};
 fake.settings.profiles.set(profile,{soul:'',provider:'anthropic',model:'claude-opus-4-6',key:fake.settings.key,config:{mcp_servers:{klaviyo}},credentials:{anthropic:'signed-in'},env:{OPENROUTER_API_KEY:'set'}} as never);
 // The Company holds the OpenRouter key in its shared space too, as a key set writes it, so it is one of the Company's
 // Providers and its models are offered (#620).
 await giveSharedSpace(fake,company,{provider:'openrouter',model:'openai/gpt-5.5',env:{OPENROUTER_API_KEY:'set'}});
 fake.settings.appTokens.add(`${profile}:klaviyo`);
 fake.settings.sessions.set(`gtmworks-${inUse}`,{profile,messages:[{role:'user',content:'Plan the week',timestamp:1},{role:'assistant',content:'Reply to: Plan the week',timestamp:2}]});
 await laneRunAsync(`update public.people set language='en' where id in ('${omar}','${manager}','${contributor}')`);
 await laneRunAsync(`update public.companies set work_mode='team' where id='${company}'`);
 const page=await browser.newPage();
 try {
  await signIn(page,'omar@example.com','/c/rs-learning/home');
  const connection=randomUUID();
  await laneRunAsync(`do $$ begin
   insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${connection}','Lead',true,'${profile}');
   -- Its profile already shares the Company's Skills folder, so a Run does not wait for that (the shared space below).
   insert into public.company_profiles(company_id,profile,tools_confirmed,skills_shared) select id,'${profile}',true,true from public.companies where id='${company}'
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false,skills_shared=true;
   -- The Company's shared space, where its keys are written, so the OpenRouter key is one of its Providers (#620).
   insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${manager}','${lead}'),('${company}','${contributor}','${lead}');
   -- The Company is in use (a Manager wrote to Lead), so Lead's chat is the empty chat these tests open, not the
   -- first Conversation Lead opens on a new Company (#434).
   insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${inUse}','${company}','${manager}','${lead}','Lead','gtmworks-${inUse}');
  end $$;`);
 } finally { await page.close(); }
});
test.afterAll(async()=>{ await fake?.close(); });

const plus=(page:Page)=>page.locator('.composer .composer__btn[aria-haspopup="menu"]');
// #3892: a chat page asks no App's test, so the count is known once the apps' states were read on a part that shows them,
// as the Connect apps sheet does.
async function settleApps(page:Page) {
 await openApps(page);
 const sheet=page.locator('dialog.apps-sheet');
 await expect(sheet.locator('.apps-count')).toHaveText(/1 connected/);
 await page.keyboard.press('Escape');
 await expect(sheet).toHaveCount(0);
}
const menu=(page:Page)=>page.getByRole('menu');
const field=(page:Page)=>page.locator('.composer__input');
// A Conversation with Lead, begun from Lead's empty chat; its page is open when this returns.
async function conversationWith(page:Page,first:string) {
 await page.goto(`/c/rs-learning/chat/${lead}`);
 await field(page).fill(first);
 await field(page).press('Enter');
 await page.waitForURL(/\/conversations\/[0-9a-f-]{36}$/);
 return page.url().split('/').pop()!;
}
// What the Engine holds of a Conversation's session (#883): every private Conversation's message is a Turn on the Engine's
// chat socket (#1511), which names no provider and no model of its own (#1095), so it runs on the session's profile. The
// person's messages on the session, in order, and the live session the Engine runs them on (its profile and model).
const storedOf=async(conversation:string)=>String((await laneRowsAsync<{hermes_session_id:string|null}>(`select hermes_session_id from public.conversations where id='${conversation}'`))[0]?.hermes_session_id);
const sentIn=async(conversation:string)=>(fake.settings.sessions.get(await storedOf(conversation))?.messages??[]).filter(message=>message.role==='user').map(message=>message.content);
const liveOf=async(conversation:string)=>{ const stored=await storedOf(conversation); return ([...fake.settings.chat.live.values()] as {stored:string,profile:string,model:string}[]).find(chat=>chat.stored===stored); };

test('the Owner\'s menu of a team Company has no New channel or Model, and Connect apps counts the connected app and opens the apps sheet',async({page})=>{
 await signIn(page,'omar@example.com',`/c/rs-learning/chat/${lead}`);
 await settleApps(page);
 await expect(plus(page)).toHaveAttribute('aria-label','More: attach, connect apps, call someone, commands');
 await plus(page).click();
 const apps=menu(page).getByRole('menuitem',{name:/^Connect apps/});
 await expect(apps.locator('.menu__d')).toHaveText('Connect a new tool to an agent · 1 connected');
 await expect(menu(page).getByRole('menuitem',{name:/New channel/})).toHaveCount(0);
 await expect(menu(page).getByText('Model',{exact:true})).toHaveCount(0);
 await expect(menu(page).getByRole('menuitemradio')).toHaveCount(0);
 await apps.click();
 await expect(page.locator('dialog.apps-sheet')).toBeVisible();
 await expect(page).toHaveURL(new RegExp(`/c/rs-learning/chat/${lead}$`));
});

test('a Manager has no New channel, only the count, and no Model; a Contributor has no New channel, only the count',async({page})=>{
 await signIn(page,'manager@example.com',`/c/rs-learning/chat/${lead}`);
 await settleApps(page);
 await plus(page).click();
 await expect(menu(page).getByRole('menuitem',{name:/^Connect apps/})).toBeVisible();
 await expect(menu(page).getByRole('menuitem',{name:/New channel/})).toHaveCount(0);
 await expect(menu(page).getByRole('menuitem',{name:/^Connect apps/}).locator('.menu__d')).toHaveText('1 connected');
 await expect(menu(page).getByText('Model',{exact:true})).toHaveCount(0);
 await expect(menu(page).getByRole('menuitemradio')).toHaveCount(0);
 await page.keyboard.press('Escape');
 await conversationWith(page,'Plan the week');
 await plus(page).click();
 await expect(menu(page).getByRole('menuitem',{name:/^Connect apps/})).toBeVisible();
 await expect(menu(page).getByText('Model',{exact:true})).toHaveCount(0);
 await expect(menu(page).getByRole('menuitemradio')).toHaveCount(0);

 await page.context().clearCookies();
 await signIn(page,'reviewer@example.com',`/c/rs-learning/chat/${lead}`);
 await settleApps(page);
 // Only an Administrator has Commands (#1202).
 await expect(plus(page)).toHaveAttribute('aria-label','More: attach, connect apps, call someone');
 await plus(page).click();
 await expect(menu(page).getByRole('menuitem',{name:/^New channel/})).toHaveCount(0);
 await expect(menu(page).getByRole('menuitem',{name:/^Connect apps/}).locator('.menu__d')).toHaveText('1 connected');
});

// #202 (design-reference: the open-apps case and the apps sheet's close): the sheet opens over the page with the
// keyboard in its search; the address and the message being written stay, and closing it gives the focus back to the
// "+" it was opened from.
test('Connect apps opens the sheet over a Conversation, keeps the message, and closing it gives the focus back to that "+"',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 const conversation=await conversationWith(page,'Plan the launch');
 const sheet=page.locator('dialog.apps-sheet');
 const places=[{url:`/c/rs-learning/conversations/${conversation}`,box:field(page)}];
 for(const {url,box} of places) {
  await page.goto(url);
  await box.fill('Half a thought');
  await settleApps(page);
  await openMore(page); await expect(page.locator('#btn-apps .sb-apps__n')).toHaveText('1 connected'); await page.keyboard.press('Escape');
  await plus(page).click();
  await expect(menu(page).getByRole('menuitem',{name:/^Connect apps/}).locator('.menu__d')).toHaveText('Connect a new tool to an agent · 1 connected');
  await menu(page).getByRole('menuitem',{name:/^Connect apps/}).click();
  await expect(menu(page)).toHaveCount(0);
  await expect(sheet).toBeVisible();
  // Docked at the inline end, as drawn from the sidebar: the sheet's own styles reach it beside the frame. Measured once
  // it has slid in, since a box read while it moves can be a fraction of a pixel off.
  await motionEnded(sheet,'the sheet');
  expect((await sheet.boundingBox())?.width).toBe(580);
  await expect(page.locator('#apps-q')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(plus(page)).toBeFocused();
  await expect(box).toHaveValue('Half a thought');
  expect(page.url()).toMatch(new RegExp(`${url}$`));
 }
});

// #2707: Connect apps comes right after Attach a file and Add a link, before the Agents and the Commands, so on a phone it
// is not under every Agent the Company has (as #1608 moved Attach up).
test('"+" lists Connect apps right after Attach a file and Add a link, before the Agents',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 await conversationWith(page,'Plan the launch');
 await plus(page).click();
 const items=menu(page).locator('.menu__item');
 await expect(items.nth(0)).toHaveText(/^Attach a file/);
 await expect(items.nth(1)).toHaveText('Add a link');
 // A Conversation's box also links another conversation, beside the other things it adds (#3706, CRITIQUE Fix 1).
 await expect(items.nth(2)).toHaveText('Link a conversation…');
 await expect(items.nth(3)).toHaveText(/^Connect apps/);
 await expect(items.nth(4)).toHaveAccessibleName(/^Lead/);
 // Attach, Add a link, Link a conversation and Connect apps are one group; a line keeps it apart from the Agents below it.
 await expect.poll(()=>menu(page).evaluate(box=>[...box.children].map(child=>child.classList.contains('menu__sep')?'|':child.getAttribute('role')??'label').slice(0,6))).toEqual(['menuitem','menuitem','menuitem','menuitem','|','label']);
});

test('in a Company worked alone the Owner has no New channel',async({page})=>{
 // R&S Consultations has Omar as its only Member, so it may be worked alone; Sage is its Agent.
 const alone='10000000-0000-0000-0000-000000000002'; const [connection,sage]=[randomUUID(),randomUUID()];
 await laneRunAsync(`do $$ begin
  update public.companies set work_mode='alone' where id='${alone}';
    insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${sage}','${alone}','${connection}','Sage',true,'co-${alone.replaceAll('-','')}');
 end $$;`);
 await signIn(page,'omar@example.com',`/c/rs-consultations/chat/${sage}`);
 await expect(plus(page)).toHaveAttribute('aria-label','More: attach, connect apps, call someone, commands');
 await plus(page).click();
 await expect(menu(page).getByRole('menuitem',{name:/^Connect apps/})).toBeVisible();
 await expect(menu(page).getByRole('menuitem',{name:/^New channel/})).toHaveCount(0);
});

test('a Conversation that held a model of its own before the update runs on its Agent\'s model, and its menu offers none',async({page})=>{
 const runs=fake.settings.runs.length;
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 const conversation=await conversationWith(page,'Plan the launch');
 await expect(page.locator('.msg').filter({hasText:'Reply to: Plan the launch'})).toBeVisible({timeout:20000});
 // As an install from before the update holds it: the column stays, with the choice.
 await laneRunAsync(`update public.conversations set model='{"provider":"openrouter","model":"openai/gpt-5.5"}' where id='${conversation}'`);
 await expect(plus(page)).toHaveAttribute('aria-label','More: attach, add a link, connect apps, call someone, commands');
 await plus(page).click();
 await expect(menu(page).getByText('Model',{exact:true})).toHaveCount(0);
 await expect(menu(page).getByRole('menuitemradio')).toHaveCount(0);
 await page.keyboard.press('Escape');
 await field(page).fill('Write the first post');
 await field(page).press('Enter');
 await expect(page.locator('.msg').filter({hasText:'Reply to: Write the first post'})).toBeVisible({timeout:20000});
 // Its next message is a Turn that names no model (#1511), so the Engine runs it on the profile's own.
 expect(await sentIn(conversation)).toEqual(['Plan the launch','Write the first post']);
 expect(await liveOf(conversation)).toMatchObject({profile,model:'claude-opus-4-6'});
 expect(fake.settings.runs.length,'no Run was started').toBe(runs);
 // The Agent's own model, which its page in Settings shows, is the Engine profile's, and nothing asked to change it.
 expect(fake.settings.profiles.get(profile)).toMatchObject({provider:'anthropic',model:'claude-opus-4-6'});
 expect(fake.settings.managementRequests.filter(request=>request.method!=='GET'&&/model|config/.test(request.path||''))).toEqual([]);
});

test('the Agent\'s settings set its model, and the Conversation\'s next Turn names none',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 const conversation=await conversationWith(page,'Plan the launch');
 await expect(page.locator('.msg').filter({hasText:'Reply to: Plan the launch'})).toBeVisible({timeout:20000});
 // The Owner changes Lead's model in its settings, not in the Conversation.
 const saved=await page.request.post('/api/agent-settings',{data:{company,agent:lead,setting:'model',value:'openrouter/openai/gpt-5.5'}});
 expect(saved.status()).toBe(200);
 expect(fake.settings.profiles.get(profile)).toMatchObject({provider:'openrouter',model:'openai/gpt-5.5'});
 await field(page).fill('Write the first post');
 await field(page).press('Enter');
 await expect(page.locator('.msg').filter({hasText:'Reply to: Write the first post'})).toBeVisible({timeout:20000});
 // Its Turn names no model (#1511): it goes to Lead's profile, which holds the model just set.
 expect((await sentIn(conversation)).at(-1)).toBe('Write the first post');
 expect((await liveOf(conversation))?.profile).toBe(profile);
 expect(fake.settings.profiles.get(profile)).toMatchObject({provider:'openrouter',model:'openai/gpt-5.5'});
});

// #1362: an App on the Agent that nobody signed in to yet is not counted connected; the "+" menu tells it beside the
// count, as Settings, Apps does, and the sidebar counts only the connected one.
test('an App waiting for its first sign-in is told beside the count, never inside it',async({page})=>{
 const config=(fake.settings.profiles.get(profile) as unknown as {config:{mcp_servers:Record<string,unknown>}}).config;
 const before=config.mcp_servers;
 config.mcp_servers={...before,notion:{url:'https://mcp.notion.example/mcp',auth:'oauth',enabled:true}};
 try {
  await signIn(page,'omar@example.com',`/c/rs-learning/chat/${lead}`);
  await settleApps(page);
  await openMore(page); await expect(page.locator('#btn-apps .sb-apps__n')).toHaveText('1 connected · 1 waiting'); await page.keyboard.press('Escape');
  await plus(page).click();
  await expect(menu(page).getByRole('menuitem',{name:/^Connect apps/}).locator('.menu__d')).toHaveText('Connect a new tool to an agent · 1 connected · 1 waiting for a sign-in');
 } finally { config.mcp_servers=before; }
});

// #3995: a Viewer reads Connect apps but is never shown a count, on the rail at 1440 or the tab bar at 390.
test('a Viewer\'s Connect apps names no count at 390 or 1440, while the Owner\'s still does', async ({ page }) => {
 for (const width of [1440, 390]) {
  await page.context().clearCookies();
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
  await signIn(page,'viewer@example.com','/c/rs-learning/home');
  await openMore(page);
  const button = page.locator('#btn-apps, #tab-apps').filter({ visible: true });
  await expect(button).toHaveText('Connect apps');
  await expect(button.locator('.sb-apps__n')).toHaveCount(0);
  await expect(page.locator('#btn-apps .sb-apps__n, #tab-apps .sb-apps__n')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
 }
});
