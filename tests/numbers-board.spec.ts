import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { giveSharedSpace } from './shared-space';
import { signIn } from './sign-in';
import { lockedSkills } from '../lib/shared-skills.mjs';
import { businessLinesSkill } from '../lib/business-lines-skill.mjs';

// The Numbers page reads every board of the Company's Engine (#3284, #3338), over the fake Engine, as the sidebar's count
// and Waiting on you read it: "Waiting for your approval" lists a blocked Card that waits on the reader and counts it as
// the sidebar's pill does, "What the agents did this week" reads the week's own extras of every board (#3339) and lists
// the Tasks an Agent finished or stopped on that week, each naming its board and opening its Card on it, and with none it
// says no Agent finished or stopped one. "The Agents' work" (#3369) counts the period's finished and stopped Tasks and
// reads the runs and chats (every Engine session, a Task's or a Routine's Run as well as a Conversation), tokens and the
// Engine's estimated cost from Settings' Usage read, beside the four ad figures that stay unavailable with no app connected. At 390 the By channel empty state and its button lie inside their panel.
const pq='10000000-0000-0000-0000-000000000001';
const pqProfile=`co-${pq.replaceAll('-','')}`;
const space=`cs-${pq.replaceAll('-','')}`;
const ads=randomUUID(), adsProfile=`ag-${ads.replaceAll('-','')}`;
const numbers='/c/pq-learning/numbers';
const day=24*60*60, now=Math.floor(Date.now()/1000);
let fake:Awaited<ReturnType<typeof laneHermes>>;
const cards:Record<string,string>={};

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 await laneRunAsync(`do $$ begin
   insert into public.agent_profiles(agent_id,company_id) values ('${ads}','${pq}');
   insert into public.hermes_agents(id,company_id,name,is_default,profile) values ('${ads}','${pq}','Ads',false,'${adsProfile}');
   insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${pq}','${pqProfile}',true)
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  end $$;`);
 // The Company's profile and the Ads Agent's own are on the Engine, as an Agent's is once made: its Routines are read
 // from it, and a profile the Engine lacks is a partial week (#3460), never an empty one (#3473).
 for(const profile of [pqProfile,adsProfile]) fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 // #3369: one Conversation of the period, its tokens and the Engine's estimate and actual cost, for "The Agents' work".
 // It is the Ads Agent's own profile, the one Agent this Company's Engine holds in this lane.
 fake.settings.sessions.set('n-usage',{profile:adsProfile,messages:[],input_tokens:6000,output_tokens:100,model:'anthropic/claude-opus-4.6',started_at:now-3600,actual_cost:0.6});
 await giveSharedSpace(fake,pq,{key:null});
 fake.settings.skills.set(space,new Map(lockedSkills.map(({name,content})=>[name,content])));
 fake.settings.skills.get(space)!.set('business-lines',businessLinesSkill([{slug:'pq-learning',name:'PQ Learning',description:'The online platform.'}]));
});
test.afterAll(async()=>{ await fake?.close(); });

const put=(name:string,fields:Record<string,unknown>)=>{ cards[name]=fake.settings.kanban.task(fields).id; };
const open=async(page:Page)=>{ await signIn(page,'omar@example.com',numbers); return page.getByRole('main'); };

test('with no Task an Agent finished or stopped on, the agents\' week says so',async({page})=>{
 await page.setViewportSize({width:1440,height:900});
 const main=await open(page);
 const week=main.locator('section[aria-labelledby="h-feed"]');
 await expect(week.locator('.wait-empty')).toHaveText('No task or routine yet this week.');
});

test('a Task an Agent finished two days ago and one it stopped on are its week, and the stopped one waits on the reader, counted as the sidebar counts it',async({page})=>{
 await page.setViewportSize({width:1440,height:900});
 put('done',{title:'Write the reel script',status:'done',assignee:adsProfile,created_at:now-3*day,completed_at:now-2*day});
 put('old',{title:'Last month\'s post',status:'done',assignee:adsProfile,created_at:now-12*day,completed_at:now-10*day});
 put('stuck',{title:'Weekly report',status:'ready',assignee:adsProfile,created_at:now-day});
 fake.settings.kanban.block(cards.stuck,{reason:'Which numbers should the report show?',kind:'needs_input'});
 const main=await open(page);
 // #3369: the Agents' own figures for the page's period, beside the four ad figures still unavailable with no app.
 const work=main.locator('.agent-work');
 await expect(work.getByRole('heading',{name:'The Agents’ work'})).toBeVisible();
 const figure=(name:string)=>work.locator(`.agent-work__figure[data-figure="${name}"] dd`);
 await expect(figure('finished')).toHaveText('1');
 await expect(figure('stopped')).toHaveText('1');
 await expect(figure('runs')).toHaveText('1');
 await expect(figure('tokens')).toHaveText('6,100');
 await expect(figure('cost')).toHaveText('$3.78');
 await expect(work.getByRole('link',{name:'See usage'})).toHaveAttribute('href','/c/pq-learning/settings?section=usage');
 await expect(main.locator('.kpis .kpi__val--none'),'the apps\' figures stay unavailable').toHaveText(Array(6).fill('—'));
 const week=main.locator('section[aria-labelledby="h-feed"]');
 await expect(week.locator('.feed li')).toHaveCount(2);
 await expect(week.locator('.feed li .feed__t')).toHaveText(['Ads is blocked on “Weekly report”','Ads’s task is done: “Write the reel script”']);
 // Each Card names its board and opens on it (#3338): the week and the waiting panel read every board of the Company.
 await expect(week.locator(`a[data-card="${cards.done}"]`)).toHaveAttribute('href',`/c/pq-learning/work/kanban?card=${cards.done}&board=default`);

 const waiting=main.locator('.panel--wait');
 await expect(waiting.locator(`.panel-row[data-card="${cards.stuck}"]`)).toHaveAttribute('href',`/c/pq-learning/approvals?card=${cards.stuck}&board=default`);
 const pill=page.locator('[data-place="inbox"]:visible .rail-badge');
 await expect(pill).toHaveText(/^\d+$/);
 await expect(waiting.locator('.panel__h .muted')).toHaveText(await pill.innerText());
 await expect(waiting.locator('.panel__h .muted')).toHaveText(String(await waiting.locator('.panel-row').count()));

 // The finished Task's link opens its Card on the board.
 await week.locator(`a[data-card="${cards.done}"]`).click();
 await expect(page).toHaveURL(new RegExp(`/c/pq-learning/work/kanban\\?card=${cards.done}&board=default$`));
 await expect(page.getByRole('dialog')).toContainText('Write the reel script');
});

// #3384: Numbers keeps its place in its own scroller: a Task opened from the agents' week returns to the week at 390,
// never to the page head.
// The figures and the charts above the week are read once the page is drawn, and stand taller while they wait (#4201): the
// way back is walked with that read held until the line is back, and let go after.
test('back from a Task opened in the agents\' week returns to the week, not the page head',async({page})=>{
 fake.settings.adAnswers={'/gtmworks/ad-spend':()=>({state:'pick'})};
 let letGo=()=>{}; let held=Promise.resolve();
 try {
  await page.setViewportSize({width:390,height:844});
  await page.route('**/api/numbers/**',async route=>{ await held; await route.continue().catch(()=>{}); });
  const main=await open(page);
  const week=main.locator('section[aria-labelledby="h-feed"]');
  const link=week.locator(`a[data-card="${cards.done}"]`);
  await expect(main.locator('.chart__note')).toHaveCount(6);
  await link.scrollIntoViewIfNeeded();
  const dash=page.locator('.numbers-page .dash');
  expect(await dash.evaluate(box=>box.scrollTop)).toBeGreaterThan(500);
  const place=async()=>(await link.boundingBox())?.y??-1; const left=await place();
  held=new Promise<void>(resolve=>{ letGo=resolve; });
  await link.click();
  await expect(page).toHaveURL(new RegExp(`/c/pq-learning/work/kanban\\?card=${cards.done}`));
  await page.goBack();
  await expect(page).toHaveURL(/\/c\/pq-learning\/numbers$/);
  await expect(main.locator('.chart__wait')).toHaveCount(6);
  await expect.poll(async()=>Math.abs(await place()-left),'the line stands where the person left it').toBeLessThanOrEqual(2);
  letGo();
  await expect(main.locator('.chart__note')).toHaveCount(6);
  await expect.poll(async()=>Math.abs(await place()-left),'and still does once the figures came').toBeLessThanOrEqual(2);
  await expect(link).toBeInViewport();
 } finally { letGo(); fake.settings.adAnswers={}; }
});

// #3339: the end-of-week cleanup must not erase the week. A Task the Engine finished two days ago and a person has since
// archived is still the agents' week, its line opening the archived Card.
test('a Task finished this week and archived since is still the agents\' week',async({page})=>{
 await page.setViewportSize({width:1440,height:900});
 put('archived',{title:'Sent the weekly report',status:'done',assignee:adsProfile,created_at:now-3*day,completed_at:now-2*day});
 fake.settings.kanban.status(cards.archived,'archived');
 const main=await open(page);
 const week=main.locator('section[aria-labelledby="h-feed"]');
 await expect(week.locator(`a[data-card="${cards.archived}"]`)).toBeVisible();
 await expect(week.locator(`a[data-card="${cards.archived}"]`)).toContainText('Sent the weekly report');
});

test('at 390 the empty state in the charts\' place and its button lie inside the page',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const main=await open(page);
 const panel=main.locator('.dash-empty');
 const box=(await panel.boundingBox())!;
 for(const part of [panel.locator('b'),panel.getByRole('link',{name:'See your apps'})]) {
  await expect(part).toBeVisible();
  const inner=(await part.boundingBox())!;
  expect(inner.x).toBeGreaterThanOrEqual(box.x);
  expect(inner.x+inner.width).toBeLessThanOrEqual(box.x+box.width+0.5);
  expect(await part.evaluate(element=>element.scrollWidth<=element.clientWidth+1),'nothing in it is cut').toBe(true);
 }
});

// A board the Engine does not answer, with nothing read before, is no empty board: both panels say it could not be read,
// the waiting count shows no number, and neither says that nothing waits or that no Agent finished a Task.
test('a board never read says so in both panels, and neither claims nothing is there',async({page})=>{
 await page.setViewportSize({width:1440,height:900});
 fake.settings.managedFail=(method:string,path:string)=>method==='GET'&&path.startsWith('/api/plugins/kanban/board')?500:null;
 try {
  const main=await open(page);
  const unread='Couldn’t read the agents’ tasks just now. Reading them again…';
  await expect(main.locator('.panel--wait').getByRole('status')).toHaveText(unread);
  await expect(main.locator('section[aria-labelledby="h-feed"]').getByRole('status')).toHaveText(unread);
  await expect(main.locator('.panel--wait .panel__h .muted')).toHaveText('');
  await expect(main.getByText('Nothing waiting on you')).toHaveCount(0);
  await expect(main.getByText('No task or routine yet this week.')).toHaveCount(0);
 } finally { fake.settings.managedFail=null; }
});

// #4198: the spend is the Company's Meta Ads app's, through the Engine (the plugin's answers, tests/fake-hermes.mjs).
test('an Administrator picks the ad accounts and reads the spend; a Manager reads it, and a Contributor and a Viewer are drawn no money',async({page,browser})=>{
 let picked:string[]=[];
 const period=(since:string,until:string,value:string)=>({since,until,state:'read',at:Date.now()/1000,spend:[{currency:'EGP',value}]});
 fake.settings.adAnswers={
  '/gtmworks/ad-accounts':()=>({state:'read',partial:false,picked,accounts:[{id:'1',name:'PQ Learning ads',business:'PQ',currency:'EGP',usable:true,reason:null},{id:'2',name:'Another business',business:'',currency:'USD',usable:true,reason:null}]}),
  '/gtmworks/ad-accounts/pick':({accounts}:{accounts:string[]})=>{ picked=accounts; return {state:'saved'}; },
  '/gtmworks/ad-spend':()=>picked.length?{state:'read',app:'meta-ads',current:period('2026-12-16','2026-12-22','1234.56'),previous:period('2026-12-09','2026-12-15','900')}:{state:'pick'},
 };
 try {
  await page.setViewportSize({width:1440,height:900});
  const main=await open(page); const tile=main.locator('.kpi[data-figure="spend"]');
  await tile.getByRole('button',{name:'Choose ad accounts'}).click();
  const dialog=page.getByRole('dialog',{name:'This Company’s ad accounts'});
  await dialog.getByRole('checkbox',{name:/PQ Learning ads/}).check();
  await dialog.getByRole('button',{name:'Save'}).click();
  await expect(tile.locator('.kpi__final')).toHaveText('1,235');
  await expect(tile).toContainText('Previous 7 days: EGP 900');
  expect(picked).toEqual(['1']);
  for(const [email,sees] of [['manager@example.com',true],['reviewer@example.com',false],['viewer@example.com',false]] as const) {
   const context=await browser.newContext(); const theirs=await context.newPage();
   try {
    await signIn(theirs,email,numbers);
    await expect(theirs.getByRole('main').getByRole('heading',{name:'What the agents did this week'})).toBeVisible();
    await expect(theirs.locator('.kpis')).toHaveCount(sees?1:0);
    if(sees) await expect(theirs.locator('.kpi[data-figure="spend"] .kpi__final')).toHaveText('1,235');
    const status=await theirs.evaluate(async company=>(await fetch(`/api/numbers/spend?company=${company}`)).status,pq);
    expect(status,email).toBe(sees?200:403);
   } finally { await context.close(); }
  }
 } finally { fake.settings.adAnswers={}; }
});

// #4199: the leads, sales and revenue are the Company's Odoo app's, totalled by Odoo and read through the Engine as the
// spend is, by the rule an Administrator sets.
test('an Administrator sets what counts as a sale and reads the cost of one; a Manager reads it, and a Contributor and a Viewer are given none of it',async({page,browser})=>{
 let rule:{sales:{filter:string,date:string}|null,leads:{filter:string}|null}={sales:null,leads:null};
 const at=Date.now()/1000;
 const spent=(since:string,until:string,value:string)=>({since,until,state:'read',at,spend:[{currency:'EGP',value}]});
 const sold=(since:string,until:string,count:number)=>({since,until,sales:{state:'read',at,count,revenue:[{currency:'EGP',value:String(count*3000)}]},leads:{state:'read',at,count:412}});
 fake.settings.adAnswers={
  '/gtmworks/ad-spend':()=>({state:'read',app:'meta-ads',current:spent('2026-12-16','2026-12-22','12000'),previous:spent('2026-12-09','2026-12-15','9000')}),
  '/gtmworks/sales':()=>({state:'read',app:'odoo',rule,current:sold('2026-12-16','2026-12-22',rule.sales?40:60),previous:sold('2026-12-09','2026-12-15',30)}),
  '/gtmworks/sales/rule':({sales,leads}:typeof rule)=>{
   if(sales?.date==='state') return {state:'refused',part:'sales',why:'not_date',field:'state'};
   rule={sales,leads}; return {state:'saved',days:30,sales:151,leads:1204}; },
 };
 try {
  await page.setViewportSize({width:1440,height:900});
  const main=await open(page); const tile=(name:string)=>main.locator(`.kpi[data-figure="${name}"]`);
  await expect(tile('costPerSale').locator('.kpi__final')).toHaveText('200');
  await expect(tile('sales')).toContainText('Confirmed orders, by order date');
  await tile('sales').getByRole('button',{name:'What counts as a sale'}).click();
  const dialog=page.getByRole('dialog',{name:'What counts'});
  await dialog.getByRole('radio',{name:'Orders that match an Odoo filter'}).check();
  await dialog.getByRole('textbox',{name:'Filter'}).fill('[["invoice_ids.payment_state", "=", "paid"]]');
  await dialog.getByRole('textbox',{name:/^Date field/}).fill('state');
  await dialog.getByRole('button',{name:'Save'}).click();
  await expect(dialog.getByRole('alert')).toHaveText('state is not a date Odoo can filter by.');
  expect(rule.sales).toBeNull();
  await dialog.getByRole('textbox',{name:/^Date field/}).fill('invoice_ids.invoice_date');
  await dialog.getByRole('button',{name:'Save'}).click();
  await expect(dialog.getByText('Saved. In the last 30 days this counts:')).toBeVisible();
  await expect(dialog.getByRole('definition').first()).toHaveText('151');
  await dialog.getByRole('button',{name:'Done'}).click();
  await expect(tile('costPerSale').locator('.kpi__final')).toHaveText('300');
  await expect(tile('sales')).toContainText('Orders by a filter, by invoice_ids.invoice_date');
  for(const [email,sees] of [['manager@example.com',true],['reviewer@example.com',false],['viewer@example.com',false]] as const) {
   const context=await browser.newContext(); const theirs=await context.newPage();
   try {
    await signIn(theirs,email,numbers);
    const own=theirs.getByRole('main');
    await expect(own.getByRole('heading',{name:'What the agents did this week'})).toBeVisible();
    if(sees) { await expect(own.locator('.kpi[data-figure="revenue"] .kpi__final')).toHaveText('120,000'); await expect(own.getByRole('button',{name:/What counts/})).toHaveCount(0); }
    else await expect(own.locator('.kpi')).toHaveCount(0);
    // Asked by their own session past the page, the server decides the same.
    const said=await theirs.evaluate(async company=>{ const answer=await fetch(`/api/numbers/sales?company=${company}&period=7`); return [answer.status,(await answer.text()).includes('120000')]; },pq);
    expect(said,email).toEqual(sees?[200,true]:[403,false]);
    const set=await theirs.evaluate(async company=>(await fetch('/api/numbers/sales',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,sales:null,leads:null})})).status,pq);
    expect([set,rule.sales?.date],email).toEqual([403,'invoice_ids.invoice_date']);
   } finally { await context.close(); }
  }
 } finally { fake.settings.adAnswers={}; }
});

// #4201: the same spend, leads and sales by day and by channel, each through the Engine from its figure's own app.
test('the charts by day and by channel are drawn for an Administrator and a Manager, and a Contributor and a Viewer are given none of them',async({page,browser})=>{
 const at=Date.now()/1000, span={since:'2026-12-16',until:'2026-12-22'}, before={since:'2026-12-09',until:'2026-12-15',state:'unread'};
 const unread={since:before.since,until:before.until,sales:{state:'unread'},leads:{state:'unread'}};
 const chart=(unit:string|null,total:string|number,days:(string|number)[],channels:{name:string|null,value:string|number}[])=>({state:'read',at,series:[{unit,total,days,channels}]});
 fake.settings.adAnswers={
  '/gtmworks/ad-spend':()=>({state:'read',app:'meta-ads',current:{...span,state:'read',at,spend:[{currency:'EGP',value:'1200'}]},previous:before}),
  '/gtmworks/sales':()=>({state:'read',app:'odoo',rule:{sales:null,leads:null},current:{...span,sales:{state:'read',at,count:4,revenue:[{currency:'EGP',value:'9000'}]},leads:{state:'read',at,count:30}},previous:unread}),
  '/gtmworks/ad-spend/charts':()=>({state:'read',app:'meta-ads',...span,spend:{...chart('EGP','1200',['0','0','1200','0','0','0','0'],[{name:'instagram',value:'1200'}]),zones:['America/Los_Angeles']}}),
  '/gtmworks/sales/charts':()=>({state:'read',app:'odoo',...span,leads:chart(null,30,[10,20,0,0,0,0,0],[{name:'Booking page',value:20},{name:null,value:10}]),sales:chart(null,4,[0,0,0,4,0,0,0],[{name:null,value:4}])}),
 };
 try {
  await page.setViewportSize({width:1440,height:900});
  const main=await open(page); const days=main.getByRole('region',{name:'By day'}),channels=main.getByRole('region',{name:'By channel'});
  await expect(days.getByRole('img')).toHaveCount(3);
  await expect(days.getByText('Meta Ads counts these days in America/Los Angeles time.')).toBeVisible();
  // The table opens and is read with the keyboard alone.
  await days.getByText('Show as a table').focus(); await page.keyboard.press('Enter');
  await expect(days.getByRole('row',{name:/^Dec 18/})).toHaveText('Dec 181,20000');
  await expect(days.getByRole('row',{name:/^Total/})).toHaveText('Total1,200304');
  await expect(channels.getByRole('listitem')).toHaveText(['Instagram1,200','Booking page20','Not recorded10','Not recorded4']);
  for(const [email,sees] of [['manager@example.com',true],['reviewer@example.com',false],['viewer@example.com',false]] as const) {
   const context=await browser.newContext(); const theirs=await context.newPage();
   try {
    await signIn(theirs,email,numbers);
    const own=theirs.getByRole('main');
    await expect(own.getByRole('heading',{name:'What the agents did this week'})).toBeVisible();
    if(sees) await expect(own.getByRole('region',{name:'By day'}).getByRole('img')).toHaveCount(3);
    else await expect(own.locator('.chart,.dash-empty')).toHaveCount(0);
    for(const of of ['spend','sales']) expect(await theirs.evaluate(async([company,of])=>(await fetch(`/api/numbers/charts?company=${company}&of=${of}`)).status,[pq,of]),`${email} ${of}`).toBe(sees?200:403);
   } finally { await context.close(); }
  }
 } finally { fake.settings.adAnswers={}; }
});

// #4200: the campaigns are both apps' answers joined by name, under the top row they come to.
test('an Administrator reads the campaigns beside their sales, orders them and opens one to its ads on a phone; a Contributor and a Viewer are given none of it',async({page,browser})=>{
 const at=Date.now()/1000,days={since:'2026-12-16',until:'2026-12-22'},before={since:'2026-12-09',until:'2026-12-15'},egp=(value:string)=>[{currency:'EGP',value}],winter='Winter sale – save 20%';
 const sold={state:'read',at,count:16,revenue:egp('38000')},came={state:'read',at,count:100},spent={state:'read',at,spend:egp('1500')};
 fake.settings.adAnswers={
  '/gtmworks/ad-spend':()=>({state:'read',current:{...days,...spent},previous:{...before,...spent}}),
  '/gtmworks/sales':()=>({state:'read',rule:{sales:null,leads:null},current:{...days,sales:sold,leads:came},previous:{...before,sales:sold,leads:came}}),
  '/gtmworks/ad-campaigns':()=>({state:'read',...days,at,rows:[{campaign:winter,spend:egp('1000')},{campaign:'Summer',spend:egp('500')}],other:[]}),
  '/gtmworks/ad-campaigns/ads':({campaign}:{campaign:string})=>({state:'read',...days,at,ads:[{id:'1',name:`ad of ${campaign}`,currency:'EGP',value:'1000'}],other:[]}),
  '/gtmworks/sales/campaigns':()=>({state:'read',...days,known:{state:'read',at,names:[winter]},sales:{state:'read',at,rows:[{campaign:winter,count:4,revenue:egp('8000')},{campaign:null,count:12,revenue:egp('30000')}]},leads:{state:'read',at,rows:[{campaign:null,count:100}]}}),
 };
 try {
  await page.setViewportSize({width:390,height:844});
  const main=await open(page); const table=main.getByRole('table'),line=(name:string)=>table.getByRole('row').filter({has:page.getByRole('rowheader',{name})});
  await expect(line('Total').getByRole('cell')).toHaveText([/1,500/,'100','16',/38,000/,/93\.75/]);
  // Under the figures the charts by day and by channel, then the campaigns.
  await expect.poll(async()=>(await main.getByRole('heading',{level:2}).allTextContents()).slice(0,3)).toEqual(['By day','By channel','Campaigns']);
  await expect(line('Summer').getByRole('cell')).toHaveText(['EGP 500','Not in Odoo']);
  await table.getByRole('button',{name:'Sales'}).press('Enter');
  await expect(table.getByRole('rowheader').first()).toHaveText('No campaign in Odoo');
  await table.getByRole('button',{name:winter}).press('Enter');
  await expect(line(`ad of ${winter}`).getByRole('cell').first()).toHaveText('EGP 1,000');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  for(const email of ['reviewer@example.com','viewer@example.com']) {
   const context=await browser.newContext(); const theirs=await context.newPage();
   try {
    await signIn(theirs,email,numbers);
    await expect(theirs.getByRole('main').getByRole('heading',{name:'What the agents did this week'})).toBeVisible();
    await expect(theirs.getByRole('main').getByRole('table')).toHaveCount(0);
    const said=await theirs.evaluate(company=>Promise.all(['campaigns','campaigns/ads'].map(async path=>(await fetch(`/api/numbers/${path}?company=${company}&campaign=Summer`)).status)),pq);
    expect(said,email).toEqual([403,403]);
   } finally { await context.close(); }
  }
 } finally { fake.settings.adAnswers={}; }
});

// #5160: the visits of the Company's Google Analytics app beside them, from the property an Administrator chooses.
test('an Administrator chooses the Google Analytics property on a phone and reads each campaign\'s visits; a Manager reads them, and a Contributor and a Viewer are given none',async({page,browser})=>{
 const at=Date.now()/1000,days={since:'2026-12-16',until:'2026-12-22'},egp=(value:string)=>[{currency:'EGP',value}]; let picked:string|null=null;
 const spent={state:'read',at,spend:egp('1500')};
 fake.settings.adAnswers={
  '/gtmworks/ad-spend':()=>({state:'read',current:{...days,...spent},previous:{since:'2026-12-09',until:'2026-12-15',...spent}}),
  '/gtmworks/ad-campaigns':()=>({state:'read',...days,at,rows:[{campaign:'Winter | Cairo',ids:['11','12'],spend:egp('1000')},{campaign:'Summer',ids:['13'],spend:egp('500')}],other:[]}),
  '/gtmworks/analytics/properties':()=>({state:'read',partial:false,picked,properties:[{id:'312000001',name:'PQ Learning website',account:'PQ'},{id:'312000002',name:'Another site',account:''}]}),
  '/gtmworks/analytics/properties/pick':({property}:{property:string})=>{ picked=property; return {state:'saved'}; },
  '/gtmworks/analytics/campaigns':()=>picked?{state:'read',...days,at,recorded:true,zones:[],rows:[{id:'11',visits:1000,checkout:16},{id:'12',visits:101,checkout:0},{id:'13',visits:4,checkout:0},{id:null,visits:30,checkout:2}]}:{state:'pick'},
 };
 const read=async(of:Page)=>{
  const line=(name:string)=>of.getByRole('main').getByRole('table').getByRole('row').filter({has:of.getByRole('rowheader',{name})}).getByRole('cell');
  await expect(line('Winter | Cairo')).toHaveText(['EGP 1,000','1,101','16','Odoo is not connected']);
  await expect(line('Summer')).toHaveText(['EGP 500','4','0','Odoo is not connected']);
  await expect(line('No known campaign')).toHaveText(['Unavailable','30','2','Odoo is not connected']);
  await expect(line('Total')).toHaveText(['EGP 1,500','1,135','18','Odoo is not connected']);
 };
 try {
  await page.setViewportSize({width:390,height:844});
  const main=await open(page);
  await main.getByRole('button',{name:'Choose a property'}).press('Enter');
  const dialog=page.getByRole('dialog',{name:'This Company’s Google Analytics property'});
  await dialog.getByRole('radio',{name:/PQ Learning website/}).check();
  await dialog.getByRole('button',{name:'Save'}).click();
  await read(page); expect(picked).toBe('312000001');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  for(const [email,sees] of [['manager@example.com',true],['reviewer@example.com',false],['viewer@example.com',false]] as const) {
   const context=await browser.newContext(); const theirs=await context.newPage();
   try {
    await signIn(theirs,email,numbers);
    await expect(theirs.getByRole('main').getByRole('heading',{name:'What the agents did this week'})).toBeVisible();
    if(sees) { await read(theirs); await expect(theirs.getByRole('button',{name:'Google Analytics property'})).toHaveCount(0); }
    else await expect(theirs.getByRole('main').getByRole('table')).toHaveCount(0);
    const said=await theirs.evaluate(async company=>{ const property={method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,property:'312000002'})};
     return Promise.all([fetch(`/api/numbers/campaigns?company=${company}`),fetch(`/api/numbers/property?company=${company}`),fetch('/api/numbers/property',property)].map(async one=>(await one).status)); },pq);
    expect(said,email).toEqual([sees?200:403,403,403]);
   } finally { await context.close(); }
  }
  expect(picked).toBe('312000001');
 } finally { fake.settings.adAnswers={}; }
});

// #4202: one layout of the tiles for the Company, kept by its Administrators and Managers, over the real database.
test('an Administrator and a Manager lay out the tiles for each other at once, and a Contributor and a Viewer are given no control and refused',async({page,browser})=>{
 const tiles=(of:Page)=>of.locator('[data-tile]').evaluateAll(all=>all.map(one=>one.getAttribute('data-tile')));
 const first=['spend','leads','sales','costPerSale','revenue','costPerLead','days','channels','campaigns'];
 const omar='20000000-0000-0000-0000-000000000001';
 const ask=(of:Page,change:object)=>of.evaluate(async([company,person,change])=>(await fetch('/api/numbers/layout',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,person,change})})).status,[pq,omar,change] as const);
 const context=await browser.newContext(); const theirs=await context.newPage();
 try {
  await page.setViewportSize({width:1440,height:900});
  const main=await open(page); await expect.poll(()=>tiles(page)).toEqual(first);
  await signIn(theirs,'manager@example.com',numbers); await expect.poll(()=>tiles(theirs)).toEqual(first);
  await main.getByRole('button',{name:'Edit tiles'}).click();
  const mine=page.getByRole('dialog',{name:'Tiles on Numbers'});
  // The tile goes at once, before the change is kept, so the Manager's waits for the answer.
  const kept=page.waitForResponse('**/api/numbers/layout');
  await mine.getByRole('checkbox',{name:'Show Revenue'}).uncheck();
  expect((await kept).status()).toBe(200);
  await expect.poll(()=>tiles(page)).toEqual(first.filter(tile=>tile!=='revenue'));
  // The Manager's page was drawn before that change: theirs is made on it, and it stays.
  await theirs.getByRole('button',{name:'Edit tiles'}).click();
  const own=theirs.getByRole('dialog',{name:'Tiles on Numbers'}), both=['leads','spend',...first.filter(tile=>!['leads','spend','revenue'].includes(tile))];
  await own.getByRole('button',{name:'Move Leads up'}).press('Enter');
  await expect(own.getByRole('checkbox',{name:'Show Revenue'})).not.toBeChecked();
  await expect(theirs.getByText('Someone else changed the tiles too. This is the page now.')).toBeVisible();
  await expect.poll(()=>tiles(theirs)).toEqual(both);
  await page.reload(); await expect.poll(()=>tiles(page)).toEqual(both);
  for(const email of ['reviewer@example.com','viewer@example.com']) {
   const other=await browser.newContext(); const read=await other.newPage();
   try {
    await signIn(read,email,numbers);
    await expect(read.getByRole('main').getByRole('heading',{name:'What the agents did this week'})).toBeVisible();
    await expect(read.locator('[data-tile],.tiles-head')).toHaveCount(0);
    await expect(read.getByRole('button',{name:'Edit tiles'})).toHaveCount(0);
    expect(await ask(read,{tile:'spend',shown:false}),email).toBe(403);
   } finally { await other.close(); }
  }
  await own.getByRole('button',{name:'Reset tiles'}).click();
  await expect.poll(()=>tiles(theirs)).toEqual(first);
  await expect(theirs.getByText('The tiles are back to the first layout')).toBeVisible();
  await page.reload(); await expect.poll(()=>tiles(page)).toEqual(first);
 } finally { await ask(page,{reset:true}).catch(()=>{}); await context.close(); }
});
