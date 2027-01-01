import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page, type Locator } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { unnamedRefusal } from './fake-hermes-app-sign-ins.mjs';
import { laneHermes } from './lane-hermes';
import { openApps, openMore, signIn } from './sign-in';
import { appOrigin } from './lane.mjs';
import { dropKept } from './drop-kept';
import { messages } from '../lib/i18n.mjs';
import appsEn from '../lib/messages/apps.en.json';
import { drawnWithoutReload } from './drawn-without-reload';
import { apps } from '../lib/app-catalogue.mjs';
import { repository } from '../lib/repository.mjs';
import { readPath } from '../lib/engine/read-paths.mjs';

// #30, Settings, Apps. PQ Learning runs on its own profile in a fake Engine whose MCP servers and sign-ins answer as the
// pinned release's do; Lead, its main Agent, keeps that profile. The list and each app's state come from that Engine; the
// Owner connects an app for Lead through the vendor's window, which returns through gtmworks, and disconnects it; both
// are in the Activity log with Lead's name. A Manager reads the
// states only, and the server refuses them. The Connect apps sheet (#201), opened from the sidebar over any page, holds
// the same list and pages; a Viewer reads it too. No screen names the Engine or shows a file path.
const query=(sql:string)=>laneRunAsync(sql);
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
const lead=randomUUID();
// The driver reaches the management listener on port 9119 beside the Engine's address, as in the install; this file's
// fake takes a loopback address of its own on each lane, so it never shares that port with another file.
let fake:Awaited<ReturnType<typeof fakeHermes>>;
const servers=()=>fake.settings.profiles.get(profile)!.config.mcp_servers||{};
// An app as gtmworks leaves it after a sign-in: installed, its read tools and its way back written.
const installed=(key:string)=>({url:`https://mcp.${key}.example/mcp`,auth:'oauth',enabled:true,oauth:{redirect_uri:`${appOrigin}/api/apps/callback/${key}`}});

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({browser},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await query(`update public.people set language='en' where id in ('${omar}','20000000-0000-0000-0000-000000000002')`);
 const page=await browser.newPage();
 try {
  await signIn(page,'omar@example.com','/c/pq-learning/home');
  const connection=randomUUID();
  await query(`do $$ begin
   insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${connection}','Lead',true,'${profile}');
   insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  end $$;`);
 } finally { await page.close(); }
});
test.afterAll(async()=>{ await fake?.close(); });

const card=(page:Page,name:string)=>page.locator('.app-card').filter({has:page.getByRole('heading',{name,exact:true})});
async function noEngineText(page:Page,where='.sov') {
 const shown=await page.locator(where).innerText();
 expect(shown).not.toMatch(/hermes|هيرمس|هرمس/i);
 expect(shown).not.toMatch(/\/(opt|data|home|root|tmp)\/|config\.yaml|mcp_servers/i);
}
const sheetOf=(page:Page)=>page.locator('dialog.apps-sheet');
// What a list of apps shows: each group's title and count with each app's name, state and button.
const catalogueOf=(root:Locator)=>root.locator('.apps-sec').evaluateAll(sections=>sections.map(section=>[
 section.querySelector('.apps-sec__h')!.textContent,[...section.querySelectorAll('.app-card')].map(card=>[card.querySelector('.app__name')!.textContent,card.querySelector('.app__state')?.textContent??null,card.querySelector('.app__foot .btn')?.textContent??null])]));
// The sidebar's count is the connected apps', with the apps that wait or need attention told after it in a few words (#1362).
async function sheetMatches(page:Page,section:Awaited<ReturnType<typeof catalogueOf>>,sidebar:string) {
 await page.goto('/c/pq-learning/home');
 await openMore(page); await expect(page.locator('#btn-apps .sb-apps__n')).toHaveText(sidebar); await page.keyboard.press('Escape');
 await openApps(page);
 await expect(sheetOf(page).locator('#apps-q')).toBeFocused();
 await expect(sheetOf(page).locator('.app-card')).toHaveCount(apps.length);
 // The list shows at once and each app that is on reads "Checking…" until its own test answers (#898).
 await expect(sheetOf(page).locator('.app__state',{hasText:'Checking…'})).toHaveCount(0);
 expect(await catalogueOf(sheetOf(page))).toEqual(section);
}

// #1362: Notion is on and nobody signed in to it yet, so it waits for its sign-in; Airtable's token worked and was then
// refused, so it needs attention. Only Klaviyo is counted connected; the other two are counted under Waiting for you.
test('the apps and their states are the Engine\'s: connected, waiting for a sign-in, needing attention or not connected, then all off',async({page})=>{
 fake.settings.profiles.get(profile)!.config.mcp_servers={airtable:installed('airtable'),klaviyo:installed('klaviyo'),notion:installed('notion')};
 fake.settings.appTokens.add(`${profile}:klaviyo`);
 fake.settings.appTokens.add(`${profile}:airtable`);
 fake.settings.appErrors.airtable='HTTP 401 Unauthorized: invalid_token';
 await signIn(page,'omar@example.com','/c/pq-learning/home');
 // What the web process kept of an earlier file's Engine is dropped by a save.
 await dropKept(page,company,lead);
 // The apps' requests of this page, each with when it was asked and answered, so a card that stays "Checking…" says which
 // test the Engine never answered (#2498).
 const asked=Date.now(), told:string[]=[];
 const mark=(what:string,url:string)=>{ if(url.includes('/api/company-apps')) told.push(`${Date.now()-asked} ms ${what} ${new URL(url).search.replace(/company=[^&]*&?/,'')}`); };
 page.on('request',request=>mark('asked',request.url()));
 page.on('response',response=>mark(`answered ${response.status()}`,response.url()));
 page.on('requestfailed',request=>mark(`failed ${request.failure()?.errorText}`,request.url()));
 await page.goto('/c/pq-learning/settings?section=apps');
 await expect(page.locator('#sov-h')).toHaveText('Apps');
 await expect(page.locator('#apps-h-on'),'Connected counts only the apps connected').toHaveText('Connected 1').catch(async error=>{
  const states=await page.locator('.app-card').evaluateAll(cards=>cards.map(card=>`${card.querySelector('.app__name')?.textContent}: ${card.querySelector('.app__state')?.textContent}`).filter(line=>/Checking/.test(line)));
  throw new Error(`${error.message}\nstill checking: ${states.join(', ')}\nthe apps' requests:\n${told.join('\n')}`);
 });
 await expect(page.locator('#apps-h-wait'),'the rest are counted under their own group').toHaveText('Waiting for you 2');
 // #2513: "Connected" holds only the app that works; the two that wait for the Owner sit under "Waiting for you".
 const on=page.locator('.apps-sec').filter({has:page.getByRole('heading',{name:/^Connected/})});
 await expect(on.locator('.app__name')).toHaveText(['Klaviyo']);
 const waits=page.locator('.apps-sec').filter({has:page.getByRole('heading',{name:/^Waiting for you/})});
 await expect(waits.locator('.app__name'),'an app waiting for its sign-in or needing attention is never under Connected').toHaveText(['Airtable','Notion']);
 // #4458: the group's heading says it is connected; its card shows who uses it, and an app that is off says nothing.
 await expect(card(page,'Klaviyo').locator('.app__state .face')).toHaveCount(1);
 await expect(card(page,'Klaviyo').getByRole('link',{name:'Manage Klaviyo'})).toBeVisible();
 await expect(card(page,'Notion').locator('.app__state')).toHaveText('Waits for a sign-in');
 await expect(card(page,'Notion').getByRole('link',{name:'Manage Notion'}),'#2516: a waiting app is managed, never asked to sign in from its card').toHaveText('Manage');
 await expect(card(page,'Notion').getByText('Sign in')).toHaveCount(0);
 await expect(card(page,'Airtable').locator('.app__state')).toHaveText('Needs attention');
 await expect(card(page,'Airtable').getByRole('link',{name:'Reconnect Airtable'})).toBeVisible();
 await expect(page.locator('#apps-h-off')).toHaveText(`Available to connect ${apps.length-3}`);
 await expect(card(page,'Canva').locator('.app__state')).toHaveCount(0);
 await expect(page.locator('.app__name'),'every app of gtmworks\'s own list, the form for another server included').toHaveCount(apps.length);
 const section=await catalogueOf(page.locator('.sov'));
 await page.locator('#apps-q').fill('كانفا');
 await expect(page.locator('.app__name')).toHaveText(['Canva']);
 await page.locator('#apps-q').fill('');
 await page.locator('#apps-cat-analytics').click();
 await expect(page.locator('.app__name')).toHaveText(['Amplitude','Better Stack','Datadog','Grafana','Mixpanel','Plaid','Sentry','Twelve Data','Semrush','Ahrefs','Supermetrics','Similarweb','Hootsuite listening','Google Analytics']);
 await noEngineText(page);
 await page.locator('#apps-cat-all').click();
 await card(page,'Notion').getByRole('link',{name:'Manage Notion'}).click();
 // One note says it for the App and for every Agent that has it (#4458).
 await expect(page.locator('.ro-note')).toHaveText('Agents can’t use it until someone signs in.');
 await expect(page.locator('.sheet__meta .badge')).toHaveCount(0);
 await expect(page.locator('#app-who-h + .panel-card .panel-row__d')).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Sign in',exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'Reconnect',exact:true})).toHaveCount(0);
 await noEngineText(page);
 await page.locator('#apps-back').click();
 await card(page,'Airtable').getByRole('link',{name:'Reconnect Airtable'}).click();
 await expect(page.locator('.ro-note')).toContainText('The sign-in stopped working, so agents can’t use it.');
 await expect(page.getByRole('button',{name:'Reconnect',exact:true})).toBeVisible();
 await noEngineText(page);

 await sheetMatches(page,section,'1 connected · 1 waiting · 1 to reconnect');
 const sheet=sheetOf(page);
 await sheet.locator('#apps-q').fill('كانفا');
 await expect(sheet.locator('.app__name')).toHaveText(['Canva']);
 await sheet.locator('#apps-q').fill('');
 await sheet.locator('#apps-cat-analytics').click();
 await expect(sheet.locator('.app__name')).toHaveText(['Amplitude','Better Stack','Datadog','Grafana','Mixpanel','Plaid','Sentry','Twelve Data','Semrush','Ahrefs','Supermetrics','Similarweb','Hootsuite listening','Google Analytics']);
 await sheet.locator('#apps-cat-all').click();
 await sheet.getByRole('button',{name:'Manage Notion'}).click();
 await expect(sheet.locator('.ro-note')).toHaveText('Agents can’t use it until someone signs in.');
 await expect(sheet.locator('#apps-back')).toBeFocused();
 await noEngineText(page,'.apps-sheet');
 await sheet.locator('#apps-back').click();
 await expect(sheet.getByRole('button',{name:'Manage Notion'})).toBeFocused();
 await expect(page,'the sheet never changes the address').toHaveURL(/\/c\/pq-learning\/home$/);

 // With only the App nobody signed in to, nothing is connected: no app is under Connected and the App still waits (#1362).
 fake.settings.profiles.get(profile)!.config.mcp_servers={notion:installed('notion')};
 await page.goto('/c/pq-learning/settings?section=apps');
 await expect(page.locator('#apps-h-wait')).toHaveText('Waiting for you 1');
 await expect(page.locator('#apps-h-on')).toHaveCount(0);
 await expect(card(page,'Notion').locator('.app__state')).toHaveText('Waits for a sign-in');
 await noEngineText(page);
 // Connect apps, in the rail's More behind Settings (#3701), says the same once Settings is closed.
 await page.goto('/c/pq-learning/home');
 await openMore(page); await expect(page.locator('#btn-apps .sb-apps__n')).toHaveText('0 connected · 1 waiting'); await page.keyboard.press('Escape');

 fake.settings.profiles.get(profile)!.config.mcp_servers={};
 fake.settings.appTokens.delete(`${profile}:airtable`);
 delete fake.settings.appErrors.airtable;
 await page.goto('/c/pq-learning/settings?section=apps');
 await expect(page.locator('#apps-h-off')).toHaveText(`Available to connect ${apps.length}`);
 await expect(page.locator('.sov .apps-sec'),'every app is off, and no card repeats it').toHaveCount(1);
 await expect(page.locator('.app__state')).toHaveCount(0);
 await sheetMatches(page,await catalogueOf(page.locator('.sov')),'0 connected');

 // An Engine that does not answer: the button stays, with no count, and the sheet says the apps can't be read.
 // The web process keeps the last list it read until a save drops it (#2498), and shows it while the Engine does not answer: a save
 // is written first, so nothing is kept to show.
 await dropKept(page,company,lead);
 fake.settings.managementStatus=503;
 await page.reload();
 await openApps(page);
 await expect(sheetOf(page).locator('.panel-empty')).toHaveText(`${appsEn.unreadable} ${messages.tryAgain}`); await expect(sheetOf(page).locator('.panel-empty').getByRole('button',{name:'Try again'})).toBeVisible();
 await page.keyboard.press('Escape');
 await openMore(page); await expect(page.locator('#btn-apps')).toHaveText('Connect apps'); await page.keyboard.press('Escape');
 fake.settings.managementStatus=200;
});

// #2516: an App that waits for its sign-in is opened from its card to see and change who uses it. The card reads Manage and
// says it waits; the sign-in starts only from a button on the App's page. At a phone's and a desktop's width.
for (const [language,width,height] of [['en',390,844],['en',1440,900]] as const) {
 test(`an App waiting for its sign-in opens to its Who uses it from a Manage card, at ${width}`,async({page})=>{
  const words={waits:'Waits for a sign-in',manage:'Manage Notion',manageText:'Manage',who:'Who uses it',signIn:'Sign in'};
  fake.settings.profiles.get(profile)!.config.mcp_servers={notion:installed('notion')};
  await query(`update public.people set language='${language}' where id='${omar}'`);
  try {
   await page.setViewportSize({width,height});
   await signIn(page,'omar@example.com','/c/pq-learning/home');
   await page.goto('/c/pq-learning/settings?section=apps');
   const notion=card(page,'Notion');
   await expect(notion.locator('.app__state'),'the card still says it waits').toHaveText(words.waits);
   await expect(notion.getByRole('link',{name:words.manage})).toHaveText(words.manageText);
   await expect(notion.getByText(words.signIn,{exact:true}),'the card offers no Sign in').toHaveCount(0);
   await page.screenshot({path:test.info().outputPath(`waiting-card-${language}-${width}.png`)});
   await notion.getByRole('link',{name:words.manage}).click();
   await expect(page.locator('.ro-note'),'its page says it waits').toHaveText('Agents can’t use it until someone signs in.');
   await expect(page.locator('#app-who-h')).toHaveText(words.who);
   await expect(page.locator('#app-who-h + .panel-card .panel-row__t').first(),'each Agent is listed').toBeVisible();
   await expect(page.getByRole('button',{name:words.signIn,exact:true}),'the page keeps its own Sign in').toBeVisible();
   expect(page.context().pages(),'opening the page opens no vendor window').toHaveLength(1);
   await page.screenshot({path:test.info().outputPath(`waiting-page-${language}-${width}.png`)});
  } finally {
   await query(`update public.people set language='en' where id='${omar}'`);
   fake.settings.profiles.get(profile)!.config.mcp_servers={};
  }
 });
}

test('the Owner connects an app through the vendor\'s window and disconnects it; both are in the Activity log',async({page,context})=>{
 // The vendor's sign-in page approves at once and sends the browser back to the address it was given, as a vendor does.
 await context.route(/^https:\/\/auth\.[a-z-]+\.example\//,route=>{
  const asked=new URL(route.request().url());
  return route.fulfill({status:302,headers:{location:`${asked.searchParams.get('redirect_uri')}?code=vendor-code&state=${asked.searchParams.get('state')}&scope=all`}});
 });
 await signIn(page,'omar@example.com','/c/pq-learning/home');
 await page.goto('/c/pq-learning/settings?section=apps');
 await card(page,'Canva').getByRole('link',{name:'Connect Canva'}).click();
 await expect(page.locator('#sov-h')).toHaveText('Connect Canva');
 await expect(page.locator('.app-kv')).toContainText('In Canva’s own window. gtmworks never sees the password.');
 const [vendor]=await Promise.all([page.waitForEvent('popup'),page.getByRole('button',{name:'Connect',exact:true}).click()]);
 await expect(vendor).toHaveURL(new RegExp(`/c/pq-learning/settings\\?section=apps&app=canva$`));
 await expect(vendor.locator('.sheet__meta .badge')).toHaveText('Connected');
 await expect(page.locator('.sheet__meta .badge')).toHaveText('Connected',{timeout:20000});
 expect('tools' in servers().canva).toBe(false);
 expect(servers().canva.oauth.redirect_uri).toBe(`${appOrigin}/api/apps/callback/canva`);
 expect(fake.settings.appCallbacks.map(search=>[...new URLSearchParams(search).keys()])).toEqual([['code','state']]);
 await noEngineText(vendor);
 await vendor.close();

 await page.locator('#app-off').click();
 await expect(page.locator('#app-off-t')).toHaveText('Disconnect Canva? Lead can’t use it until you connect it again.');
 await page.locator('#app-off-go').click();
 await expect(page).toHaveURL(/\/c\/pq-learning\/settings\?section=apps$/);
 await expect(card(page,'Canva').getByRole('link',{name:'Connect Canva'}),'it is off again').toBeVisible();
 expect(servers().canva).toBeUndefined();

 expect((await laneRowsAsync(`select actor_id,action,details->>'app' as app from public.company_log where company_id='${company}' and action in ('app_connected','app_disconnected') order by id`)))
  .toEqual([{actor_id:omar,action:'app_connected',app:'canva'},{actor_id:omar,action:'app_disconnected',app:'canva'}]);
 await page.goto('/c/pq-learning/log');
 for(const act of ['let Lead use','stopped Lead using']) {
  const row=page.locator('.lgp-body .lg-row').filter({has:page.locator('.lg-act',{hasText:new RegExp(`^${act}$`)})}).filter({has:page.locator('.lg-obj',{hasText:'Canva'})}).first();
  await expect(row.locator('.lg-name')).toHaveText('Omar');
 }
});

// #914: Meta refuses OAuth dynamic client registration. This web server runs with a test Meta app ID and secret
// (playwright.config.ts), so Meta Ads signs in with that app: its ID goes to Meta, and its secret only to the Engine. The
// browser reaches nothing outside (tests/offline-browser.ts), so Meta's sign-in page stands in on www.facebook.example.
test('Meta Ads signs in with the install\'s own Meta app: the window goes to Meta with its ID, and its secret never reaches the browser',async({page,context})=>{
 fake.settings.dcrRefused.add('meta-ads');
 fake.settings.appAuthPages['meta-ads']='https://www.facebook.example/v27.0/dialog/oauth';
 await context.route(/^https:\/\/www\.facebook\.example\//,route=>route.fulfill({status:200,contentType:'text/html',body:'<title>Meta</title>'}));
  await signIn(page,'omar@example.com','/c/pq-learning/home');
 await page.goto('/c/pq-learning/settings?section=apps&app=meta-ads');
 await expect(page.locator('#sov-h')).toHaveText('Connect Meta Ads');
 await expect(page.locator('#app-client-needed')).toHaveCount(0);
 // The connect's own answer and the apps list, each read whole: an answer that cannot be read fails the check.
 const connected=page.waitForResponse(response=>response.url().includes('/api/company-apps')&&response.request().method()==='POST');
 const [vendor]=await Promise.all([page.waitForEvent('popup'),page.getByRole('button',{name:'Connect',exact:true}).click()]);
 const answers=[await (await connected).text(),await (await page.request.get(`/api/company-apps?company=${company}`)).text()];
 await expect(vendor).toHaveURL(/^https:\/\/www\.facebook\.example\/v27\.0\/dialog\/oauth\?client_id=e2e-meta-app-id&/);
 expect(servers()['meta-ads'].oauth).toEqual({redirect_uri:`${appOrigin}/api/apps/callback/meta-ads`,client_id:'e2e-meta-app-id',client_secret:'e2e-meta-app-secret'});
 await page.locator('#app-wait-cancel').click();
 await expect(page.locator('#app-wait-cancel')).toHaveCount(0);
 await vendor.close().catch(()=>{});
 expect(answers[0]).toContain('client_id=e2e-meta-app-id');
 expect(answers[1]).toContain('"key":"meta-ads"');
 expect(answers.join('\n')).not.toContain('e2e-meta-app-secret');
 expect(await page.content()).not.toContain('e2e-meta-app-secret');
 delete fake.settings.profiles.get(profile)!.config.mcp_servers['meta-ads'];
});

test('picking Open Design opens the command card filled in, in English and Arabic, and Add sends the Engine a command server like any other',async({page})=>{
 // Decision 0079, ADR 0035: Open Design is the Owner's to install; its card is the own-tool form in "A command in the work
 // sandbox" mode with its name, command and arguments filled in, and a guide. Add writes the command server the agents
 // area proves for any command (ADR 0024): ssh into the work sandbox, the command as typed, and no design profile.
 const preset=apps.find(app=>app.key==='open-design')!.preset!;
 await signIn(page,'omar@example.com','/c/pq-learning/home');
 await page.goto('/c/pq-learning/settings?section=apps');
 await page.locator('#apps-q').fill('open design');
 await expect(page.locator('.app__name')).toHaveText(['Open Design']);
 await expect(card(page,'Open Design').locator('.app__use')).toHaveText('Makes designs, with the model you set up inside it.');
 await card(page,'Open Design').getByRole('link',{name:'Connect Open Design'}).click();
 await expect(page.locator('#sov-h')).toHaveText('Connect Open Design');
 await expect(page.locator('#own-name')).toHaveValue('open-design');
 await expect(page.locator('#own-kind')).toHaveValue('command');
 await expect(page.locator('#own-command')).toHaveValue('node');
 await expect(page.locator('#own-args')).toHaveValue(preset.args.join('\n'));
 await expect(page.locator('#app-guide')).toHaveText('First set up Open Design in the work sandbox');
 await expect(page.locator('#app-guide')).toHaveAttribute('href',`https://github.com/${repository}/blob/main/docs/open-design.md`);
 await page.screenshot({path:test.info().outputPath('open-design-preset.png')});
 await drawnWithoutReload(page,async()=>{
  await page.locator('#own-add').click();
  // #2696: an Add that every picked Agent answered opens the new App's own page.
  await expect(page).toHaveURL(/\/c\/pq-learning\/settings\?section=apps&app=open-design$/);
  await expect(page.locator('#sov-h')).toHaveText('Open Design');
 });
 await page.goto('/c/pq-learning/settings?section=apps');
 const entry=servers()['open-design'] as {command:string,args:string[],enabled:boolean};
 expect(entry.command).toBe('ssh');
 expect(entry.args).toContain('pn@sandbox');
 expect(entry.args).not.toContain('-R');
 expect(entry.args.at(-1)).toBe(`builtin cd -- /work/${profile} || exit 126; exec 'node' '/home/pn/open-design/apps/daemon/dist/cli.js' 'mcp' '--daemon-url' 'http://127.0.0.1:7456'`);
 expect([...fake.settings.profiles.keys()].filter(name=>name.startsWith('od-')),'no design profile').toEqual([]);
 await page.locator('#apps-q').fill('open design');
 await expect(page.locator('.app__name')).toHaveText(['Open Design']);
 await expect(page.locator('#apps-h-on')).toHaveText('Connected 1');
 // The list names no Engine path; the card below shows the command as the Owner kept it, a path in the sandbox's home.
 await noEngineText(page);
 await card(page,'Open Design').getByRole('link',{name:'Manage Open Design'}).click();
 await expect(page.locator('#app-command')).toHaveText(['node',...preset.args].join(' '));
 await expect(page.locator('#app-guide')).toBeVisible();
 await page.locator('#app-off').click();
 await drawnWithoutReload(page,async()=>{
  await page.locator('#app-off-go').click();
  await expect(page).toHaveURL(/\/c\/pq-learning\/settings\?section=apps$/);
 });
 expect(servers()['open-design'],'Remove takes the server out').toBeUndefined();
 expect((await laneRowsAsync(`select actor_id,action,details->>'app' as app from public.company_log where company_id='${company}' and action in ('app_connected','app_disconnected') and details->>'app'='open-design' order by id`)))
  .toEqual([{actor_id:omar,action:'app_connected',app:'open-design'},{actor_id:omar,action:'app_disconnected',app:'open-design'}]);
});

test('the Owner connects and disconnects an app from the sheet over a page, through the same window, into the same log',async({page,context})=>{
 await context.route(/^https:\/\/auth\.[a-z-]+\.example\//,route=>{
  const asked=new URL(route.request().url());
  return route.fulfill({status:302,headers:{location:`${asked.searchParams.get('redirect_uri')}?code=vendor-code&state=${asked.searchParams.get('state')}&scope=all`}});
 });
 await signIn(page,'omar@example.com','/c/pq-learning/home');
 const sheet=sheetOf(page);
 await openApps(page);
 await sheet.getByRole('button',{name:'Connect Airtable'}).click();
 await expect(sheet.locator('#apps-title')).toHaveText('Connect Airtable');
 const [vendor]=await Promise.all([page.waitForEvent('popup'),sheet.getByRole('button',{name:'Connect',exact:true}).click()]);
 await expect(vendor).toHaveURL(/\/c\/pq-learning\/settings\?section=apps&app=airtable$/);
 await vendor.close();
 await expect(sheet.locator('.sheet__meta .badge')).toHaveText('Connected',{timeout:20000});
 expect('tools' in servers().airtable).toBe(false);
 await sheet.locator('#app-off').click();
 await sheet.locator('#app-off-go').click();
 await expect(sheet.getByRole('button',{name:'Connect Airtable'})).toBeFocused();
 await expect(card(page,'Airtable').locator('.app__state')).toHaveCount(0);
 expect(servers().airtable).toBeUndefined();
 await expect(page,'the sheet never changes the address').toHaveURL(/\/c\/pq-learning\/home$/);
 expect((await laneRowsAsync(`select actor_id,action,details->>'app' as app from public.company_log where company_id='${company}' and action in ('app_connected','app_disconnected') and details->>'app'='airtable' order by id`)))
  .toEqual([{actor_id:omar,action:'app_connected',app:'airtable'},{actor_id:omar,action:'app_disconnected',app:'airtable'}]);
});

test('a Viewer opens the sheet and reads the states with no button',async({browser})=>{
 const context=await browser.newContext(); const viewer=await context.newPage();
 try {
  await query(`update public.people set language='en' where id='20000000-0000-0000-0000-000000000004'`);
  await signIn(viewer,'viewer@example.com','/c/pq-learning/home');
  await openApps(viewer);
  const sheet=sheetOf(viewer);
  await expect(sheet.locator('.apps-sub')).toHaveText('Only an Administrator connects apps and chooses who uses them.');
  await expect(sheet.locator('.apps-sec').filter({has:viewer.getByRole('heading',{name:/^Available to connect/})}).getByRole('heading',{name:'Canva'})).toBeVisible();
  await expect(sheet.locator('.app-card').getByRole('button')).toHaveCount(0);
  await noEngineText(viewer,'.apps-sheet');
 } finally { await context.close(); }
});

test('a Manager reads the states with no button, and the server refuses their connect and their way back',async({browser})=>{
 const context=await browser.newContext(); const manager=await context.newPage();
 try {
  const flows=fake.settings.appFlows.size, callbacks=fake.settings.appCallbacks.length;
  await signIn(manager,'manager@example.com','/c/pq-learning/home');
  await manager.goto('/c/pq-learning/settings?section=apps');
  // Who may connect is a limit, not help (#4458): it is read with nothing to press.
  await expect(manager.locator('.apps-sub')).toHaveText('Only an Administrator connects apps and chooses who uses them.');
  await expect(manager.locator('.apps-sec').filter({has:manager.getByRole('heading',{name:/^Available to connect/})}).getByRole('heading',{name:'Canva'})).toBeVisible();
  await expect(manager.locator('.app-card').getByRole('link')).toHaveCount(0);
  const refused=await manager.request.post('/api/company-apps',{data:{company,app:'canva',action:'connect'}});
  expect(refused.status()).toBe(403);
  await manager.goto('/api/apps/callback/canva?code=stolen&state=guess');
  await expect(manager).not.toHaveURL(/callback/);
  expect([fake.settings.appFlows.size,fake.settings.appCallbacks.length]).toEqual([flows,callbacks]);
 } finally { await context.close(); }
});

// The Shell reads no Engine (#201): a page is drawn and its sidebar shows Connect apps with no count, and the count lands
// from GET /api/company-apps after it.
test('a page is drawn with no read of the Engine, and the sidebar\'s count comes after it from the apps route',async({page})=>{
 let release=()=>{}; const held=new Promise<void>(resolve=>{ release=resolve; });
 const reads=/\/api\/company-apps\?company=/;
 await page.route(reads,async route=>{ await held; await route.continue().catch(()=>{}); });
 await signIn(page,'omar@example.com','/c/pq-learning/home');
 // An earlier test's kept reads are dropped, so the count can come from the Engine's own read alone.
 await dropKept(page,company,lead);
 // Reads of a profile's saved settings, alone or in a batch call. The lane's worker asks for them too, once a minute for the
 // Company alerts, in one batch with what the profile's AI accounts can do (lib/company-account-faults.mjs): that batch is no
 // page's, and lands in this window or not (#5136).
 const readsConfig=(path?:string)=>!!path?.startsWith('/api/config?');
 const workersAlerts=(paths:string[])=>paths.includes(readPath.accountStates(profile));
 const settingsReads=()=>fake.settings.managed.filter(request=>readsConfig(request.path)).length+fake.settings.batches.filter(paths=>paths.some(readsConfig)&&!workersAlerts(paths)).length;
 const before=settingsReads(), asked=fake.settings.managementRequests.length, batched=fake.settings.batchedReads.length;
 const drawn=await page.goto('/c/pq-learning/home');
 await openMore(page); await expect(page.locator('#btn-apps')).toHaveText('Connect apps');
 expect(await drawn!.text(),'the page carries no count').not.toContain('sb-apps__n');
 // A failure names what the Engine was asked meanwhile, and what of it came through gtmworks's batch route (#3784).
 const meanwhile=()=>JSON.stringify({asked:fake.settings.managementRequests.slice(asked).map(request=>`${request.method} ${request.path}`),batched:fake.settings.batchedReads.slice(batched)});
 expect(settingsReads(),`drawing the page asked the Engine nothing: ${meanwhile()}`).toBe(before);
 const answer=page.waitForResponse(response=>reads.test(response.url())&&response.request().method()==='GET');
 release();
 expect((await answer).headers()['cache-control']).toBe('no-store');
 await expect(page.locator('#btn-apps .sb-apps__n')).toHaveText(/^\d+ connected$/);
 await expect.poll(settingsReads).toBeGreaterThan(before);
});

// #577: in the Connect apps sheet's All tab every app shows its company's logo, a file of this install that loads, and
// none is fetched from outside; it stays clear on the white tile in the light and the dark theme, both attached to the run.
// Only the Owner's own server keeps its first letter.
test('every app in Connect apps shows its company\'s logo from the install, in both themes',async({page},testInfo)=>{
 const origin=new URL(testInfo.project.use.baseURL!).origin;
 const outside:string[]=[];
 page.on('request',request=>{ if(request.resourceType()==='image'&&new URL(request.url()).origin!==origin) outside.push(request.url()); });
 await signIn(page,'omar@example.com','/c/pq-learning/home');
 const sheet=sheetOf(page);
 for(const theme of ['light','dark'] as const) {
  await page.emulateMedia({colorScheme:theme});
  if(!await sheet.isVisible()) await openApps(page);
  await expect(sheet.locator('.app-card').first()).toBeVisible();
  const tiles=await sheet.locator('.app-card').evaluateAll(cards=>cards.map(card=>({name:card.querySelector('.app__name')!.textContent,logo:card.querySelector('.tool-tile img.tool-logo')?.getAttribute('src')??null,letter:card.querySelector('.tool-tile')!.textContent})));
  // Every ready-made server and the own-tool card.
  expect(tiles.length).toBeGreaterThan(30);
  expect(tiles.filter(tile=>!tile.logo),'only the own-tool card keeps a letter').toEqual([{name:'Your own tool (MCP)',logo:null,letter:'Y'}]);
  await sheet.locator('.app-card img.tool-logo').last().scrollIntoViewIfNeeded();
  await expect.poll(()=>sheet.locator('.app-card img.tool-logo').evaluateAll(images=>images.filter(image=>!(image as HTMLImageElement).complete||(image as HTMLImageElement).naturalWidth===0).map(image=>image.getAttribute('src')))).toEqual([]);
  // In the dark theme the tile behind a logo stays white, so a black mark never sinks into the dark page.
  if(theme==='dark') expect(await sheet.locator('.app-card .tool-tile:has(.tool-logo)').evaluateAll(tiles=>[...new Set(tiles.map(tile=>getComputedStyle(tile).backgroundColor))])).toEqual(['rgb(255, 255, 255)']);
  await sheet.locator('.app-card').first().scrollIntoViewIfNeeded();
  await testInfo.attach(`connect-apps-${theme}`,{body:await page.screenshot(),contentType:'image/png'});
 }
 expect(outside).toEqual([]);
});

// #4449: one sign-in for every picked Agent. Three Agents of their own profiles are picked and the vendor's window opens
// once; a fourth is turned on with no window; Disconnect takes the sign-in from all of them.
test('one sign-in connects an app for every picked Agent, and turning it on for another opens no window',async({page,context})=>{
 const added=['Writer','Analyst','Planner'].map(name=>{ const id=randomUUID(); return {id,name,profile:`ag-${id.replaceAll('-','')}`}; });
 for(const one of added) fake.settings.profiles.set(one.profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await query(`insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ${added.map(one=>`('${one.id}','${company}','${randomUUID()}','${one.name}',false,'${one.profile}')`).join(',')};`);
 const having=()=>[...fake.settings.appTokens].filter(held=>held.endsWith(':gamma')).length;
 try {
  let windows=0;
  await context.route(/^https:\/\/auth\.[a-z-]+\.example\//,route=>{
   windows++; const asked=new URL(route.request().url());
   return route.fulfill({status:302,headers:{location:`${asked.searchParams.get('redirect_uri')}?code=vendor-code&state=${asked.searchParams.get('state')}&scope=all`}});
  });
  await signIn(page,'omar@example.com','/c/pq-learning/home');
  await page.goto('/c/pq-learning/settings?section=apps&app=gamma');
  for(const name of ['Writer','Analyst']) await page.getByRole('checkbox',{name}).click();
  const [vendor]=await Promise.all([page.waitForEvent('popup'),page.getByRole('button',{name:'Connect',exact:true}).click()]);
  const uses=(name:string)=>page.getByRole('switch',{name,exact:true});
  // A switch is on while its Agent is checked, waits or needs attention too. The App reads Connected and a row that is on
  // names any state but connected (#4458), so a row with no line under a Connected App is a connected Agent.
  const connected=async(name:string)=>{
   await expect(uses(name)).toHaveAttribute('aria-checked','true',{timeout:20000});
   await expect(page.locator('.sheet__meta .badge')).toHaveText('Connected',{timeout:20000});
   await expect(page.locator('#app-who-h + .panel-card li').filter({has:uses(name)}).locator('.panel-row__d'),`${name} is connected`).toHaveCount(0,{timeout:20000});
  };
  for(const name of ['Lead','Writer','Analyst']) await connected(name);
  await expect(uses('Planner')).toHaveAttribute('aria-checked','false');
  expect([windows,having()]).toEqual([1,3]);
  await vendor.close();
  await page.getByRole('switch',{name:'Planner'}).click();
  await connected('Planner');
  expect([windows,having(),context.pages().length],'no window for the fourth Agent').toEqual([1,4,1]);
  await page.screenshot({path:test.info().outputPath('one-sign-in.png')});
  expect((await laneRowsAsync(`select details->>'agent' as agent from public.company_log where company_id='${company}' and action='app_connected' and details->>'app'='gamma' order by id`)).length,'each Agent has its line').toBe(4);
  await page.locator('#app-off').click(); await page.locator('#app-off-go').click();
  await expect(card(page,'Gamma').getByRole('link',{name:'Connect Gamma'}),'it is off again').toBeVisible();
  expect(having()).toBe(0);
 } finally { await query(`delete from public.hermes_agents where id in (${added.map(one=>`'${one.id}'`).join(',')});`); }
});

// #4621: a vendor that registers an App only with a way back on the person's own computer. The browser reaches nothing
// there, so its last page does not open; the person copies its address and pastes it on the App's page.
for(const [width,height] of [[390,844],[1280,900]] as const) test(`an app whose vendor takes no public way back is connected by its last page's address, at ${width}`,async({page,context})=>{
 fake.settings.wayBackTaken.vercel='loopback';
 // One of the two in Buffer's words, which name no address (#5888).
 if(width===390) fake.settings.wayBackWords.vercel={public:unnamedRefusal};
 try {
  await page.setViewportSize({width,height});
  await context.route(/^https:\/\/auth\.vercel\.example\//,route=>{
   const asked=new URL(route.request().url());
   return route.fulfill({status:302,headers:{location:`${asked.searchParams.get('redirect_uri')}?code=vendor-code&state=${asked.searchParams.get('state')}`}});
  });
  // What a browser shows when nothing answers at an address of the person's own computer: the test reads the address alone.
  await context.route(/^http:\/\/127\.0\.0\.1:47613\//,route=>route.abort('connectionrefused'));
  const asked:string[]=[]; page.on('request',request=>asked.push(request.url()));
  await signIn(page,'omar@example.com','/c/pq-learning/home');
  await dropKept(page,company,lead);
  await page.goto('/c/pq-learning/settings?section=apps&app=vercel');
  const [vendor]=await Promise.all([page.waitForEvent('popup'),page.getByRole('button',{name:'Connect',exact:true}).click()]);
  const last=await vendor.waitForEvent('requestfailed',{predicate:request=>request.url().startsWith('http://127.0.0.1:47613/callback?'),timeout:15000}).then(request=>request.url());
  await page.bringToFront();
  const field=page.getByRole('textbox',{name:'Address of the last page'});
  await expect(field).toBeFocused();
  await expect(field).toBeInViewport();
  await expect(page.locator('#app-paste-hint')).toHaveText('Finish signing in to Vercel in its window. Its last page won’t open, and that’s expected: copy that page’s whole address and paste it here.');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth),'nothing runs off the side').toBeLessThanOrEqual(0);
  await field.fill(last.replace(/state=[^&]*/,'state=another'));
  await page.getByRole('button',{name:'Finish sign-in'}).click();
  await expect(page.locator('#app-paste-err')).toHaveText('That isn’t the address this sign-in ended on. Copy the whole address of the last page, then paste it here.');
  await page.screenshot({path:test.info().outputPath(`paste-step-${width}.png`)});
  await field.fill(last);
  await page.getByRole('button',{name:'Finish sign-in'}).click();
  await expect(page.locator('.sheet__meta .badge')).toHaveText('Connected',{timeout:20000});
  await expect(field).toHaveCount(0);
  expect(asked.filter(url=>url.includes('vendor-code')),'the code is in no address the page asks for').toEqual([]);
  await page.locator('#app-off').click(); await page.locator('#app-off-go').click();
  await expect(card(page,'Vercel').getByRole('link',{name:'Connect Vercel'})).toBeVisible();
 } finally { delete fake.settings.wayBackTaken.vercel; delete fake.settings.wayBackWords.vercel; delete servers().vercel; }
});

// #4791: the vendor's window is a real one on another site here. Its opener is cut, so the browser lets no page close it: Cancel
// says so and leaves it to the person, and only a window that never left its blank page is closed.
test('Cancel says the sign-in was cancelled and names its window, and the page is ready for a new sign-in',async({page,context})=>{
 try {
  await context.route(/^https:\/\/auth\.vercel\.example\//,route=>route.fulfill({status:200,contentType:'text/html',body:'<title>Vercel</title>'}));
  await signIn(page,'omar@example.com','/c/pq-learning/home');
  await dropKept(page,company,lead);
  await page.goto('/c/pq-learning/settings?section=apps&app=vercel');
  const press=async()=>{ const [vendor]=await Promise.all([page.waitForEvent('popup'),page.locator('#app-connect').click()]); await expect(vendor).toHaveTitle('Vercel'); return vendor; };
  const first=await press();
  await page.bringToFront();
  await page.locator('#app-wait-cancel').click();
  await expect(page.locator('.toast-host')).toHaveText('The sign-in to Vercel was cancelled. You can close its window.');
  // The press put the App in the Agents' settings, so the button says "Connect" only until the list is read again (#5302).
  await expect(page.locator('#app-connect'),'nothing is connecting any more').toHaveText('Sign in',{timeout:20000});
  await page.screenshot({path:test.info().outputPath('cancelled.png')});
  await expect(page.locator('#app-wait-cancel')).toHaveCount(0);
  expect(first.isClosed(),'the window is the person\'s to close').toBe(false);
  const second=await press();
  await expect(page.locator('#app-wait-cancel')).toBeVisible();
  await page.locator('#app-wait-cancel').click();
  await expect(page.locator('#app-wait-cancel')).toHaveCount(0);
  await first.close(); await second.close();
 } finally { delete servers().vercel; }
});
test('a sign-in that fails to start closes the window it opened, still blank',async({page,context})=>{
 fake.settings.appAuthError.vercel='The server responded, but no OAuth token was obtained — this provider may require a manually-registered OAuth client.';
 try {
  await signIn(page,'omar@example.com','/c/pq-learning/home');
  await dropKept(page,company,lead);
  await page.goto('/c/pq-learning/settings?section=apps&app=vercel');
  const [blank]=await Promise.all([page.waitForEvent('popup'),page.locator('#app-connect').click()]);
  await expect(page.locator('.sov').getByRole('alert').filter({hasText:'Vercel'})).toHaveText('Vercel refused the sign-in: it lets no new app register on its own, so it can’t be connected yet.');
  await expect.poll(()=>blank.isClosed()).toBe(true);
  expect(context.pages()).toHaveLength(1);
 } finally { delete fake.settings.appAuthError.vercel; delete servers().vercel; }
});

test('an app whose vendor refused its first sign-in still waits for one, and shows none of the vendor\'s own answer',async({page})=>{
 fake.settings.wayBackTaken.vercel='none';
 // What the Engine's own test of it answers after that.
 fake.settings.appErrors.vercel='Registration failed: 400 {"error":"invalid_redirect_uri","error_description":"The provided redirect URIs are not approved for use by this authorization server."}';
 try {
  await signIn(page,'omar@example.com','/c/pq-learning/home');
  await dropKept(page,company,lead);
  await page.goto('/c/pq-learning/settings?section=apps&app=vercel');
  await page.getByRole('button',{name:'Connect',exact:true}).click();
  await expect(page.locator('.sov').getByRole('alert').filter({hasText:'Vercel'})).toHaveText('Vercel refused the sign-in: it accepts sign-ins only from apps it has approved.');
  await page.reload();
  await expect(page.locator('.ro-note')).toHaveText('Agents can’t use it until someone signs in.');
  await expect(page.getByRole('button',{name:'Sign in',exact:true}).first()).toBeVisible();
  const shown=await page.locator('.sov').innerText();
  expect(shown).not.toMatch(/stopped working|Needs attention|Reconnect|invalid_redirect_uri|[{}]/);
  await page.screenshot({path:test.info().outputPath('refused-app.png')});
 } finally { delete fake.settings.wayBackTaken.vercel; delete fake.settings.appErrors.vercel; delete servers().vercel; }
});
