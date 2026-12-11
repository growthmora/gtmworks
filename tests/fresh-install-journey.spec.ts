import { test, expect, type Page } from './offline-browser';
import { localQuery, localStatement, resetFirstRun } from '../scripts/first-run-db.mjs';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { agency, engineName } from './ui-words.mjs';

// #329: the whole journey on a fresh install, as a person who just ran the one-line install walks it. It starts from an
// empty install as first-run.spec.ts does, in the same project (after every seeded test), and puts the seed back after.
// The Engine is the fake one (tests/fake-hermes.mjs) on a loopback address of this file's own, its management listener
// on 9119 beside it as in the install. The browser suite runs without the bundled Engine, so the worker's step that
// gives the new Company its profile and Lead is done through the same database function (attach_company_profile).
const code=process.env.SETUP_CODE!;
const owner={name:'Journey owner',email:'journey-owner@example.test',company:'Journey Company',password:'journey-owner-password'};
let fake:Awaited<ReturnType<typeof fakeHermes>>;

test.use({actionTimeout:15000});
test.beforeAll(async({baseURL})=>{
 resetFirstRun(baseURL);
 fake=await laneHermes();
 // The install's plugin arrives with the Engine (#1056): an app write asks it to reload the profile (#2253).
 fake.settings.bundledPlugin=true;
 // A tool that asks before it acts, as a plugin's pre_tool_call hook does on the Engine's socket (#1511).
 fake.settings.chat.tools.set('clean_exports',{approval:()=>({command:'rm -r /srv/exports',description:'delete the old exports',pattern_key:'clean_exports'}),run:()=>({cleaned:true})});
});
test.afterAll(async({baseURL})=>{ await fake?.close(); resetFirstRun(baseURL,true); });

// Everything a person can read or hear on the page (as tests/engine-name.spec.ts reads it).
const readable=(page:Page)=>page.evaluate(()=>[document.title,document.body.innerText,
 ...[...document.querySelectorAll('[aria-label],[placeholder],[title],[alt]')].flatMap(element=>['aria-label','placeholder','title','alt'].map(name=>element.getAttribute(name)||''))].join('\n'));
// The page in `language` names neither the Engine nor an agency (the words: tests/ui-words.mjs).
async function wordsAreOwn(page:Page,language:'en'|'ar',path:string) {
 await expect(page.locator('html')).toHaveAttribute('lang',language);
 const text=await readable(page);
 expect(text.length,`${language} ${path}`).toBeGreaterThan(0);
 expect(text,`${language} ${path}`).not.toMatch(engineName);
 expect(text,`${language} ${path}`).not.toMatch(agency[language]);
}
const field=(page:Page)=>page.locator('.composer__input');
const plus=(page:Page)=>page.locator('.composer .composer__btn[aria-haspopup="menu"]');

test('a fresh install walks from the setup link to sign-in, Lead, the board, Agents, a decided permission request and a connected app, never naming the Engine or an agency',async({page,baseURL})=>{
 test.setTimeout(300000);
 await page.setViewportSize({width:1440,height:900});
 const visited=new Set<string>();
 const seen=()=>visited.add(new URL(page.url()).pathname);

 // 1. The setup link opens first run, which creates the Owner with a password. Its page and the sign-in page are read
 // in both languages while they are on the path: after setup, first run is gone, and a signed-in person skips sign-in.
 for(const language of ['ar','en'] as const) for(const path of [`/sign-in?language=${language}`,`/first-run?language=${language}#code=${code}`]) {
  await page.goto(path);
  await expect(page.getByRole('button',{name:/^(Sign in|Create and sign in|تسجيل الدخول|إنشاء وتسجيل الدخول)$/})).toBeVisible();
  await wordsAreOwn(page,language,path);
 }
 await page.getByLabel('Your name').fill(owner.name);
 await page.getByLabel('Email').fill(owner.email);
 await page.getByLabel('Password',{exact:true}).fill(owner.password);
 await page.getByLabel('Confirm password').fill(owner.password);
 await page.getByLabel('First company name').fill(owner.company);
 await page.getByRole('button',{name:'Create and sign in'}).click();
 await expect(page).toHaveURL(/\/c\/journey-company-[a-f0-9]{8}\/home$/);
 const slug=new URL(page.url()).pathname.split('/')[2];
 const [{id:company,profile}]=localQuery(`select id,public.company_engine_profile(id) profile from public.companies`,baseURL);
 // The worker's step: the Company's own profile in the Engine, and Lead on it.
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 localStatement(`insert into public.company_profiles(company_id,profile,tools_confirmed,tools_pending,skills_shared) select id,public.company_engine_profile(id),true,false,true from public.companies`,baseURL);
 expect(localQuery(`select public.attach_company_profile('${company}') attached`,baseURL)).toEqual([{attached:true}]);

 // 2. Signed out, the Owner signs in with that email and password, answers alone, and lands in one Conversation with Lead.
 await page.context().clearCookies();
 await signIn(page,owner.email,'/sign-in',owner.password);
 seen();
 await expect(page).toHaveURL(`/c/${slug}/home`);
 const question=page.getByRole('dialog',{name:'Will you work alone or with a team?'});
 await question.getByRole('radio',{name:'Alone'}).check();
 await question.getByRole('button',{name:'Open the workspace'}).click();
 await expect(page).toHaveURL(new RegExp(`/c/${slug}/conversations/[0-9a-f-]{36}$`));
 const conversation=new URL(page.url()).pathname;
 seen();
 await expect(page.locator('#sb-recent .thread-item')).toHaveCount(1);
 await expect(page.locator('#sb-recent .thread-item')).toHaveAttribute('aria-current','true');
 await expect(page.locator('[data-lead-line]')).toBeVisible();

 // 3. A message to Lead gets the Engine's reply in the same Conversation.
 await field(page).fill('Plan the launch');
 await field(page).press('Enter');
 await expect(page.locator('.msg').filter({hasText:'Reply to: Plan the launch'})).toBeVisible({timeout:20000});
 await expect(page).toHaveURL(conversation);

 // 4. The Kanban board, from the sidebar: the Company's Engine's own Kanban board (#2154) with its eight columns, empty on a
 // new Engine, naming Lead; Agents with Lead as main; Lead's details.
 await page.locator('.sidebar').getByRole('link',{name:'Kanban board',exact:true}).click();
 await expect(page).toHaveURL(`/c/${slug}/work/kanban`);
 await expect(page.locator('#board-cols > .col .col__name')).toHaveText(['Triage','Todo','Scheduled','Ready','Running','Blocked','Review','Done']);
 await expect(page.locator('.board-bare')).toContainText('The board is empty for now. Once you ask Lead for an agent');
 seen();
 // The sidebar's Agents: Lead alone, marked as main; the Agents page, from the account menu's sections, lists it.
 const agents=page.locator('.sidebar section[aria-labelledby="lbl-agents"]');
 await expect(agents.getByRole('heading',{name:'Agents'})).toBeVisible();
 const leadTile=agents.locator('.agent-tile:not(.agent-tile--new)');
 await expect(leadTile).toHaveCount(1);
 await expect(leadTile).toHaveAccessibleName(/^Team chat with Lead · Main · /);
 await expect(leadTile.locator('.agent-tile__main')).toHaveText('Main');
 await page.locator('.sidebar #btn-me').click();
 await page.getByRole('menu').getByRole('menuitem',{name:'Agents',exact:true}).click();
 await expect(page).toHaveURL(`/c/${slug}/agents`);
 await expect(page.getByRole('heading',{level:1,name:'Agents'})).toBeVisible();
 await expect(page.locator('.company-hermes-agents').getByText('Lead',{exact:true})).toBeVisible();
 seen();
 await page.locator('.sidebar').getByRole('link',{name:'New private conversation with Lead'}).click();
 const details=page.getByRole('complementary',{name:'Details: Lead',exact:true});
 await expect(details).toBeVisible();
 seen();
 await expect(details.locator('.dp-label')).toContainText(['Latest activity']);
 await expect(details.locator('.dp-tools').getByRole('heading',{name:'Connected tools'})).toBeVisible();

 // 5. Lead asks before an action, and the Owner decides it from its card in the Conversation, which is Lead's Engine
 // session (#878, #883): Allow once reaches the Turn, which goes on. The request is the Turn's own, kept nowhere in
 // gtmworks, so it is not an item of "Waiting on you"; that page and Numbers are on the path all the same.
 // #2072: a decided card is the live Turn's alone and leaves the thread with its end (#878), so the Turn is held after
 // its Step until the outcome is read, then let go once it reached the hold, as conversation-steer.spec.ts does (#1947).
 await page.goto(conversation);
 await field(page).fill('Clean up the exports\nCALL clean_exports {}\nHOLD\nREPLY Reply to: Clean up the exports');
 await field(page).press('Enter');
 const request=page.locator('[id^="permission-"]');
 await expect(request.getByRole('button')).toHaveText(['Don’t allow','Always allow','For the rest of this conversation','Allow once'],{timeout:20000});
 await expect(request).toContainText('delete the old exports');
 await request.getByRole('button',{name:'Allow once'}).click();
 await expect(request.locator('.card__outcome')).toContainText('Allowed once');
 const held=([...fake.settings.chat.live.values()] as {live:string,prompt?:string}[]).find(chat=>chat.prompt?.startsWith('Clean up the exports'))!;
 await expect.poll(()=>fake.settings.chat.release(held.live),{timeout:20000}).toBe(true);
 await expect(page.locator('.msg[data-author=agent]:not([data-live])').filter({hasText:'Reply to: Clean up the exports'})).toBeVisible({timeout:20000});
 await page.locator('.sidebar .sb-count[href$="/approvals"]').click();
 await expect(page).toHaveURL(`/c/${slug}/approvals`);
 seen();
 await page.locator('.sidebar').getByRole('link',{name:'Numbers',exact:true}).click();
 await expect(page).toHaveURL(`/c/${slug}/numbers`);
 seen();

 // 6. The Owner connects an app from "Connect apps" in the "+" menu, which opens the sheet over the chat with the typed
 // message kept; Lead's "Connected tools" lists it as Connected, and the log has one row for it. (Lead asking for an app
 // in its reply was the old Conversation record's ask_for_app, gone with #883.)
 await page.context().route(/^https:\/\/auth\.[a-z-]+\.example\//,route=>{
  const asking=new URL(route.request().url());
  return route.fulfill({status:302,headers:{location:`${asking.searchParams.get('redirect_uri')}?code=vendor-code&state=${asking.searchParams.get('state')}&scope=all`}});
 });
 await page.goto(conversation);
 await field(page).fill('Half a thought');
 await plus(page).click();
 await page.getByRole('menu').getByRole('menuitem',{name:/^Connect apps/}).click();
 const sheet=page.locator('dialog.apps-sheet');
 await expect(sheet).toBeVisible();
 await expect(page).toHaveURL(conversation);
 await expect(page.locator('#apps-q')).toBeFocused();
 await sheet.getByRole('button',{name:'Connect Amplitude'}).click();
 const [vendor]=await Promise.all([page.waitForEvent('popup'),sheet.getByRole('button',{name:'Connect',exact:true}).click()]);
 // The vendor's window comes back to gtmworks once it has signed in, and the sheet reads the app connected.
 await expect(vendor).toHaveURL(new RegExp(`/c/${slug}/settings\\?section=apps&app=amplitude$`),{timeout:20000});
 await vendor.close();
 await expect(sheet.locator('.sheet__meta .badge')).toHaveText('Connected',{timeout:20000});
 await page.keyboard.press('Escape');
 await expect(sheet).toHaveCount(0);
 await expect(page).toHaveURL(conversation);
 await expect(field(page)).toHaveValue('Half a thought');
 await page.locator('.sidebar').getByRole('link',{name:'New private conversation with Lead'}).click();
 await expect(details.locator('.dp-tools .panel-row').filter({hasText:'Amplitude'}).locator('.panel-row__meta')).toHaveText('Connected');
 await page.locator('.sidebar').getByRole('link',{name:'Activity log',exact:true}).click();
 await expect(page).toHaveURL(`/c/${slug}/log`);
 seen();
 await expect(page.locator('.lgp-body .lg-row').filter({hasText:'Amplitude'})).toHaveCount(1);
 // Escape from the sheet, opened from "+", gives the focus back to "+".
 await page.goto(conversation);
 await plus(page).click();
 await page.getByRole('menu').getByRole('menuitem',{name:/^Connect apps/}).click();
 await expect(sheet).toBeVisible();
 await page.keyboard.press('Escape');
 await expect(sheet).toHaveCount(0);
 await expect(plus(page)).toBeFocused();

 // 7. No page on the path names the Engine or an agency, in English or in Arabic.
 for(const language of ['en','ar'] as const) {
  localStatement(`update public.people set language='${language}'`,baseURL);
  for(const path of visited) {
   await page.goto(path);
   await wordsAreOwn(page,language,path);
  }
  // What opens over a page is read too: Lead's details panel, the "+" menu, and the apps sheet it opens.
  await page.goto(conversation);
  await page.locator('.sidebar').getByRole('link',{name:language==='en'?'New private conversation with Lead':'محادثة خاصة جديدة مع Lead'}).click();
  await expect(page.getByRole('complementary',{name:language==='en'?'Details: Lead':'تفاصيل Lead',exact:true})).toBeVisible();
  await wordsAreOwn(page,language,`${conversation} (Lead's details)`);
  await page.goto(conversation);
  await plus(page).click();
  const menu=page.getByRole('menu');
  await expect(menu.getByRole('menuitem',{name:language==='en'?/^Connect apps/:/^ربط التطبيقات/})).toBeVisible();
  await wordsAreOwn(page,language,`${conversation} (the "+" menu)`);
  await menu.getByRole('menuitem',{name:language==='en'?/^Connect apps/:/^ربط التطبيقات/}).click();
  await expect(page.locator('dialog.apps-sheet')).toBeVisible();
  await wordsAreOwn(page,language,`${conversation} (the apps sheet)`);
 }
});
