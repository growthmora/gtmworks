import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { hydrated } from './hydrated';

// #2704: Connect apps opened from an Agent's own chat is for that Agent. RS Learning has Lead, its main Agent on the
// Company's profile, and board-watch on a profile of its own. From board-watch's chat, "+" › Connect apps opens the sheet
// for board-watch: the own-tool form and an App opened from the list both start with board-watch ticked under "Who gets
// access", Lead not. Opened from the sidebar, for no Agent, they start with the main Agent ticked as before.
// #2706: "Add your own tool" sits beside the sheet's search for an Administrator, so the form is one press away without
// scrolling, on a phone and on a desktop; a Member who is not one has no such button.
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const manager='20000000-0000-0000-0000-000000000002';
const profile=`co-${company.replaceAll('-','')}`;
const lead=randomUUID();
const watch=randomUUID();
const watchProfile=`ag-${watch.replaceAll('-','')}`;
let fake:Awaited<ReturnType<typeof fakeHermes>>;
test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({browser},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 fake.settings.profiles.set(watchProfile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await laneRunAsync(`update public.people set language='en' where id in ('${omar}','${manager}')`);
 const page=await browser.newPage();
 try {
  await signIn(page,'omar@example.com','/c/rs-learning/home');
  await laneRunAsync(`do $$ begin
   insert into public.agent_profiles(agent_id,company_id) values ('${watch}','${company}');
   insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
    ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}'),
    ('${watch}','${company}','${randomUUID()}','board-watch',false,'${watchProfile}');
   insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
   insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${manager}','${lead}');
  end $$;`);
 } finally { await page.close(); }
});
test.afterAll(async()=>{ await fake?.close(); });

const sheetOf=(page:Page)=>page.locator('dialog.apps-sheet');
const plus=(page:Page)=>page.locator('.composer .composer__btn[aria-haspopup="menu"]');
async function openFromChat(page:Page,agent:string) {
 await page.goto(`/c/rs-learning/chat/${agent}`);
 await hydrated(plus(page));
 await plus(page).click();
 await page.getByRole('menu').getByRole('menuitem',{name:/^Connect apps/}).click();
 await expect(sheetOf(page).locator('.app-card').first()).toBeVisible();
}

test('Connect apps opened from board-watch\'s chat ticks board-watch in the own-tool form and in an App opened from the list',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 await openFromChat(page,watch);
 const sheet=sheetOf(page);
 await sheet.locator('#apps-own').click();
 await expect(sheet.locator('#apps-title')).toHaveText('Your own tool (MCP)');
 await expect(sheet.locator(`#own-pick-${watch}`)).toHaveAttribute('aria-checked','true');
 await expect(sheet.locator(`#own-pick-${lead}`)).toHaveAttribute('aria-checked','false');
 // Back to the list, then an App: the sheet still holds the Agent it was opened for.
 await sheet.locator('#apps-back').click();
 await sheet.locator('#app-btn-klaviyo').click();
 await expect(sheet.locator(`#app-pick-${watch}`)).toHaveAttribute('aria-checked','true');
 await expect(sheet.locator(`#app-pick-${lead}`)).toHaveAttribute('aria-checked','false');
 // The form reached from the list's own card is the same form, for the same Agent.
 await sheet.locator('#apps-back').click();
 await sheet.locator('#apps-q').fill('own tool');
 await sheet.locator('#app-btn-own').click();
 await expect(sheet.locator(`#own-pick-${watch}`)).toHaveAttribute('aria-checked','true');
});

test('opened from the sidebar, for no Agent, the own-tool form ticks the main Agent',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 await hydrated(page.locator('#btn-apps'));
 await page.locator('#btn-apps').click();
 const sheet=sheetOf(page);
 await expect(sheet.locator('.app-card').first()).toBeVisible();
 await sheet.locator('#apps-own').click();
 await expect(sheet.locator(`#own-pick-${lead}`)).toHaveAttribute('aria-checked','true');
 await expect(sheet.locator(`#own-pick-${watch}`)).toHaveAttribute('aria-checked','false');
});

for(const [label,viewport] of [['a phone',{width:390,height:844}],['a desktop',{width:1440,height:900}]] as const) {
 test(`an Administrator reaches the own-tool form from the sheet's header without scrolling, on ${label}`,async({page})=>{
  await page.setViewportSize(viewport);
  await signIn(page,'omar@example.com','/c/rs-learning/home');
  await openFromChat(page,lead);
  const sheet=sheetOf(page);
  const button=sheet.locator('#apps-own');
  await expect(button).toHaveText('Add your own tool');
  await expect(button).toBeInViewport({ratio:1});
  expect(await sheet.locator('.apps-body').evaluate(body=>body.scrollTop)).toBe(0);
  await button.click();
  await expect(sheet.locator('#own-name')).toBeVisible();
  await expect(sheet.locator('#apps-back')).toBeFocused();
  // The card stays at the list's end too.
  await sheet.locator('#apps-back').click();
  await expect(sheet.locator('#app-btn-own')).toHaveCount(1);
 });
}

test('a Member who is not an Administrator has no "Add your own tool" in the header',async({page})=>{
 await signIn(page,'manager@example.com','/c/rs-learning/home');
 await hydrated(page.locator('#btn-apps'));
 await page.locator('#btn-apps').click();
 await expect(sheetOf(page).locator('.app-card').first()).toBeVisible();
 await expect(sheetOf(page).locator('#apps-own')).toHaveCount(0);
});

// #3042: the line under the sheet's title says what is true. No hand step exists (#1088); the Agents' rule
// (lib/agent-toolsets.mjs publishingRule) is that they publish or spend only when a member in the conversation asks for
// that exact thing. Read in English, then in Egyptian Arabic.
test('the sheet\'s line under its title says an Agent publishes or spends only when a member asks, in English and in Arabic',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 await hydrated(page.locator('#btn-apps'));
 await page.locator('#btn-apps').click();
 const sub=sheetOf(page).locator('.apps-sub');
 await expect(sub).toHaveText('For each app, you choose which agents use it. An agent publishes or spends, with any app, only when a member asks for that exact thing in its conversation.');
 await laneRunAsync(`update public.people set language='ar' where id='${omar}'`);
 try {
  await page.goto('/c/rs-learning/home');
  await hydrated(page.locator('#btn-apps'));
  await page.locator('#btn-apps').click();
  await expect(sub).toHaveText('كل تطبيق بتختار مين من الوكلاء يستخدمه. والوكيل مش بينشر ولا بيصرف بأي تطبيق غير لما عضو يطلب منه الحاجة دي بالظبط في المحادثة.');
  await expect(sub).not.toContainText('بيتسلّملك');
 } finally { await laneRunAsync(`update public.people set language='en' where id='${omar}'`); }
});
