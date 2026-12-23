import { test, expect, freshSeed, laneRunAsync, laneRowsAsync, type Page } from './fresh-seed';
import type { Route } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { dropKept } from './drop-kept';
import { openApps, signIn } from './sign-in';

// #3042: Settings › Apps and the Connect apps sheet tell only what is true. RS Learning has Lead, its main Agent on the
// Company's profile, and Writer on a profile of its own, in the fake Engine.
// - An app whose own test has not answered yet waits for nothing from the person: it is listed under Connected, and moves
//   to Waiting for you only once its test says it waits.
// - An Add whose Activity log line could not be written says the server was added and its line is missing, never "not
//   added"; the Apps are read again; the next Add writes that line once, and an ordinary repeated Add writes none.
// - A preset (Odoo) added for Lead and Writer, Writer failing, keeps each Agent's outcome when the list read after the Add
//   turns its card into the added server's own.
// - A preset (Open Design) whose Activity line could not be written becomes the App's own page, which has no Add for an
//   Agent that has it on: the outcome's Write the line writes it there, once (#3111).
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
const lead=randomUUID();
const writer=randomUUID();
const writerProfile=`ag-${writer.replaceAll('-','')}`;
let fake:Awaited<ReturnType<typeof fakeHermes>>;
test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({browser},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 // Klaviyo is signed in to; Notion is on and nobody signed in to it yet, so its test says it waits. Set before any page
 // reads the list: the sidebar's count read at the sign-in below is kept by the web process (#2498), and a list kept
 // from before they were on would be drawn first.
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{mcp_servers:{
  klaviyo:{url:'https://mcp.klaviyo.example/mcp',auth:'oauth',enabled:true},
  notion:{url:'https://mcp.notion.example/mcp',auth:'oauth',enabled:true}}},credentials:{}});
 fake.settings.appTokens.add(`${profile}:klaviyo`);
 fake.settings.profiles.set(writerProfile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await laneRunAsync(`update public.people set language='en' where id='${omar}'`);
 const page=await browser.newPage();
 try {
  await signIn(page,'omar@example.com','/c/rs-learning/home');
  await laneRunAsync(`do $$ begin
   insert into public.agent_profiles(agent_id,company_id) values ('${writer}','${company}');
   insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
    ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}'),
    ('${writer}','${company}','${randomUUID()}','Writer',false,'${writerProfile}');
   insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  end $$;`);
  // The web process keeps each app's test by the Engine's address and the profile, which other files share: one an earlier
  // file's page asked would say Notion waits before this file's own test answers (#4486). A save drops it.
  await dropKept(page,company,lead);
 } finally { await page.close(); }
});
test.afterAll(async()=>{ await fake?.close(); });

const sheetOf=(page:Page)=>page.locator('dialog.apps-sheet');
const groupOf=(page:Page,name:RegExp)=>sheetOf(page).locator('.apps-sec').filter({has:page.getByRole('heading',{level:4,name})});
// The Company's Activity log lines saying an App was turned on.
const lines=async(app:string)=>(await laneRowsAsync<{n:number}>(`select count(*)::int as n from public.company_log where company_id='${company}' and action='app_connected' and details->>'app'='${app}'`))[0]?.n;

test('Connect apps lists an app still being checked under Connected, and moves it to Waiting for you only when its test says it waits',async({page})=>{
 // Each app's own test is held, as a slow Engine holds it.
 const held:Route[]=[]; let open=false;
 await page.route(url=>url.pathname==='/api/company-apps'&&url.searchParams.has('test'),route=>{ if(open) void route.continue(); else held.push(route); });
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 await openApps(page);
 const card=(name:string)=>sheetOf(page).locator('.app-card').filter({has:page.getByRole('heading',{level:5,name,exact:true})});
 await expect(card('Notion').locator('.app__state')).toHaveText('Checking…');
 await expect(card('Klaviyo').locator('.app__state')).toHaveText('Checking…');
 await expect(groupOf(page,/^Connected/).locator('.app__name')).toHaveText(['Klaviyo','Notion']);
 await expect(groupOf(page,/^Waiting for you/),'nothing waits for the person while the tests run').toHaveCount(0);
 await expect(groupOf(page,/^Connected/).locator('.apps-sec__h .num'),'the Connected count is held back').toHaveCount(0);
 open=true;
 for(const route of held.splice(0)) await route.continue();
 await expect(groupOf(page,/^Waiting for you/).locator('.app__name')).toHaveText(['Notion']);
 await expect(groupOf(page,/^Waiting for you/).locator('.apps-sec__h .num'),'the Waiting count counts only the app that waits').toHaveText('1');
 await expect(groupOf(page,/^Connected/).locator('.app__name')).toHaveText(['Klaviyo']);
 await expect(groupOf(page,/^Connected/).locator('.apps-sec__h .num')).toHaveText('1');
});

test('an Add whose Activity line could not be written says added with its line missing, and Add again writes the line once',async({page})=>{
 const fn='public.record_app_connected(uuid,text,uuid,text[],text)';
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 await openApps(page);
 const sheet=sheetOf(page);
 await expect(sheet.locator('#apps-own')).toBeVisible();
 await sheet.locator('#apps-own').click();
 await sheet.locator('#own-name').fill('Lost Line CRM');
 await sheet.locator('#own-kind').selectOption('none');
 await sheet.locator('#own-url').fill('https://lost-line.example/mcp');
 await laneRunAsync(`revoke execute on function ${fn} from authenticated`);
 try {
  const readAgain=page.waitForRequest(request=>{ const url=new URL(request.url()); return request.method()==='GET'&&url.pathname==='/api/company-apps'&&!['test','history','kept','agent'].some(name=>url.searchParams.has(name)); });
  await sheet.locator('#own-add').click();
  await expect(sheet.locator(`#own-result-${lead}`)).toContainText('Lead: added');
  await expect(sheet.locator(`#own-result-log-${lead}`)).toHaveText('Its line in the Activity log wasn’t written. Press Write the line to write it for Lead.');
  await readAgain;
  await expect(sheet.locator(`#own-result-${lead}`)).not.toContainText('not added');
 } finally { await laneRunAsync(`grant execute on function ${fn} to authenticated`); }
 expect(await lines('lost-line-crm')).toBe(0);
 expect(fake.settings.profiles.get(profile)!.config.mcp_servers?.['lost-line-crm']?.enabled,'the server is on').toBe(true);
 await sheet.locator('#own-add').click();
 await expect(sheet.locator(`#own-result-${lead}`)).toHaveText('Lead: had it already; its line in the Activity log is written now');
 expect(await lines('lost-line-crm')).toBe(1);
 await sheet.locator('#own-add').click();
 await expect(sheet.locator(`#own-result-${lead}`)).toHaveText('Lead: had it already, left as it was');
 expect(await lines('lost-line-crm'),'an ordinary repeated Add writes no line').toBe(1);
});

test('a preset added for two Agents, one failing, keeps each Agent\'s outcome as its card becomes the added server\'s',async({page})=>{
 fake.settings.serverCreateFail.add(`${writerProfile}:odoo`);
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 await page.goto('/c/rs-learning/settings?section=apps');
 await page.locator('#apps-q').fill('odoo');
 await expect(page.locator('.app__name')).toHaveText(['Odoo']);
 await page.getByRole('link',{name:'Connect Odoo'}).click();
 await expect(page.locator('#sov-h')).toHaveText('Connect Odoo');
 await page.getByRole('textbox',{name:'Value 1'}).fill('odoo-api-key');
 await page.locator(`#own-pick-${writer}`).click();
 await expect(page.locator(`#own-pick-${writer}`)).toHaveAttribute('aria-checked','true');
 await page.locator('#own-add').click();
 // The list read after the Add holds the server under Odoo's name: the form gives way to the App's own page.
 await expect(page.getByRole('heading',{level:4,name:'Who uses it'})).toBeVisible();
 await expect(page.locator(`#own-result-${writer}`)).toHaveText('Writer: not added');
 await expect(page.locator(`#own-result-${lead}`)).toContainText('Lead: added');
 await expect(page.locator('#own-results-open'),'the page is that App\'s already').toHaveCount(0);
});

test('a preset whose Activity line could not be written is finished from the App page it became',async({page})=>{
 const fn='public.record_app_connected(uuid,text,uuid,text[],text)';
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 await page.goto('/c/rs-learning/settings?section=apps');
 await page.locator('#apps-q').fill('open design');
 await expect(page.locator('.app__name')).toHaveText(['Open Design']);
 await page.getByRole('link',{name:'Connect Open Design'}).click();
 await expect(page.locator('#sov-h')).toHaveText('Connect Open Design');
 await expect(page.locator(`#own-pick-${lead}`)).toHaveAttribute('aria-checked','true');
 await laneRunAsync(`revoke execute on function ${fn} from authenticated`);
 try {
  await page.locator('#own-add').click();
  // The list read after the Add holds the server under the preset's name: the form gives way to the App's own page.
  await expect(page.getByRole('heading',{level:4,name:'Who uses it'})).toBeVisible();
  await expect(page.locator(`#own-result-log-${lead}`)).toHaveText('Its line in the Activity log wasn’t written. Press Write the line to write it for Lead.');
 } finally { await laneRunAsync(`grant execute on function ${fn} to authenticated`); }
 expect(await lines('open-design')).toBe(0);
 expect(fake.settings.profiles.get(profile)!.config.mcp_servers?.['open-design']?.enabled,'the server is on').toBe(true);
 await expect(page.locator('#own-add'),'the App page has no Add').toHaveCount(0);
 await page.locator(`#own-result-write-${lead}`).click();
 await expect(page.locator(`#own-result-log-${lead}`)).toHaveText('Its line in the Activity log is written now.');
 await expect(page.locator(`#own-result-write-${lead}`)).toHaveCount(0);
 expect(await lines('open-design'),'the missing line is written once').toBe(1);
 const [{later}]=await laneRowsAsync<{later:boolean}>(`select (details->>'recorded_later')::boolean as later from public.company_log where company_id='${company}' and action='app_connected' and details->>'app'='open-design'`);
 expect(later,'marked as written later').toBe(true);
});
