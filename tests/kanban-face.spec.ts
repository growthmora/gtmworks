import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { giveSharedSpace } from './shared-space';
import { signIn } from './sign-in';
import { lockedSkills } from '../lib/shared-skills.mjs';
import { businessLinesSkill } from '../lib/business-lines-skill.mjs';

// Spec #2118 (#2156): a Task's face and the board's toolbar show what the Engine's own Kanban page shows, from the Engine's
// own read of the board, over the fake Engine. A face: its warning badge, its priority above 0, its Business line,
// its children done of all, "Needs an Agent" when Ready with no Agent, its title, its Agent's name and face, its comment
// count, its link count and its age, with the Engine's amber or red border for a Task that sat too long. Above the columns:
// the attention strip of the Tasks the Engine flags (a row's title opens the Task's window), search over the seven fields the Engine's
// own page reads (#2941: id, title, description, result, latest summary, Agent and Business line), the
// Business line and Agent filters (only Agents the reader sees), "Running by Agent", Clear filters, Refresh and "Start
// ready tasks", which a Viewer has no button for and the server refuses. The header says what the board is for in one line,
// with the Engine's `?` link to its Kanban docs (#2941). Every word is in Egyptian Arabic too, right to left.
const query=(sql:string)=>laneRunAsync(sql);
const rs='10000000-0000-0000-0000-000000000001';
const rsProfile=`co-${rs.replaceAll('-','')}`;
const space=`cs-${rs.replaceAll('-','')}`;
const ads=randomUUID(), adsProfile=`ag-${ads.replaceAll('-','')}`;
const seo=randomUUID(), seoProfile=`ag-${seo.replaceAll('-','')}`;
const omar=`(select id from auth.users where email='omar@example.com')`;
const board='/c/rs-learning/work/kanban';
// The Engine's Kanban docs, the `?` link's address (#2941); built from parts, as no test names a model provider's host (#266).
const kanbanDocs=`https://${['hermes-agent','nousresearch','com'].join('.')}/docs/user-guide/features/kanban`;
const lines=[{slug:'rs-learning',name:'RS Learning',description:'The online platform.'},{slug:'offline-courses',name:'Offline courses',description:'Workshops in Cairo.'}];
const day=24*60*60, now=Math.floor(Date.now()/1000);
let fake:Awaited<ReturnType<typeof laneHermes>>;
const cards:Record<string,string>={};

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 await query(`do $$ begin
   insert into public.agent_profiles(agent_id,company_id) values ('${ads}','${rs}'),('${seo}','${rs}');
   insert into public.hermes_agents(id,company_id,name,is_default,profile) values ('${ads}','${rs}','Ads',false,'${adsProfile}'),
    ('${seo}','${rs}','Seo',false,'${seoProfile}');
   insert into public.member_agent_access(company_id,person_id,agent_id) values ('${rs}','20000000-0000-0000-0000-000000000004','${ads}');
   insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${rs}','${rsProfile}',true)
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  end $$;`);
 fake.settings.profiles.set(rsProfile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await giveSharedSpace(fake,rs,{key:null});
 fake.settings.skills.set(space,new Map(lockedSkills.map(({name,content})=>[name,content])));
 fake.settings.skills.get(space)!.set('business-lines',businessLinesSkill(lines));
 const put=(name:string,fields:Record<string,unknown>)=>{ cards[name]=fake.settings.kanban.task(fields).id; };
 put('parent',{title:'Launch the December course',body:'Everything for the launch, the zebra checklist included.',status:'running',assignee:adsProfile,priority:3,tenant:'rs-learning',
  created_at:now-2*day,started_at:now-11*60,warnings:{count:3,kinds:{stale_running:1,repeated_failures:2},latest_at:now-60,highest_severity:'error'}});
 put('child',{title:'Write the sales page',status:'done',assignee:adsProfile});
 put('waiting',{title:'Record the welcome video',status:'todo',assignee:adsProfile});
 fake.settings.kanban.link(cards.parent,cards.child); fake.settings.kanban.link(cards.parent,cards.waiting);
 fake.settings.kanban.comment(cards.parent,'Omar','Looks good so far.'); fake.settings.kanban.comment(cards.parent,'Ads','Page is written.');
 put('loose',{title:'Pick a venue for the workshop',body:'قاعة الإعلانات',status:'ready',created_at:now-2*day});
 put('fresh',{title:'Reel script for Friday',status:'ready',assignee:adsProfile,created_at:now-5});
 put('seoRun',{title:'Keyword research for the diploma',status:'running',assignee:seoProfile,started_at:now-5*60});
 put('stuck',{title:'Weekly report',status:'blocked',assignee:adsProfile,created_at:now-30*60});
 // A word only in a Task's result, or only in its latest Run's summary (#2941).
 put('handedOff',{title:'Draft the newsletter',status:'done',assignee:adsProfile,result:'Sent the draft with the walrus headline.',completed_at:now-60});
 put('summarised',{title:'Collect testimonials',status:'review',assignee:adsProfile,latest_summary:'Found eleven quotes about the pelican workshop.'});
 put('offline',{title:'Print the flyers',status:'todo',assignee:adsProfile,tenant:'offline-courses'});
});
test.afterAll(async()=>{ await query(`update public.people set language='en' where id=${omar}`); await fake?.close(); });

const cardOn=(page:Page,id:string)=>page.locator(`#board-cols .kcard[data-card="${id}"]`);
const shownCards=(page:Page)=>page.locator('#board-cols .kcard');
const open=async(page:Page,email='omar@example.com')=>{ await signIn(page,email,board); await expect(cardOn(page,cards.parent)).toBeVisible(); };

test('a Task\'s face shows its warning, priority, line, progress, Agent, comments, links and age',async({page})=>{
 await page.setViewportSize({width:1440,height:900});
 await open(page);
 const face=cardOn(page,cards.parent);
 await expect(face.getByRole('img',{name:'3 warnings · Error'})).toBeVisible();
 await expect(face.getByText('P3',{exact:true})).toHaveAttribute('title',/Priority 3/);
 await expect(face.locator('.kt-line')).toContainText('RS Learning');
 await expect(face.locator('.kt-prog')).toHaveText('1/2');
 await expect(face.locator('.kt-prog')).toHaveAttribute('title','1 of 2 child tasks done');
 await expect(face.locator('.kcard__title')).toHaveText('Launch the December course');
 // In a lane its head names the Agent, so the tile does not say it again (#4457); its name still does.
 await expect(face.locator('.kt-who, .kt-face')).toHaveCount(0);
 await expect(face).toHaveAccessibleName(/Ads/);
 await expect(cardOn(page,cards.fresh).locator('.kt-who')).toHaveText('Ads');
 await expect(cardOn(page,cards.fresh).locator('.kt-face')).toHaveAttribute('title','Ads');
 await expect(face.locator('.kt-comments .num')).toHaveText('2');
 await expect(face.locator('.kt-links .num')).toHaveText('2');
 await expect(face.locator('.kt-links')).toHaveAttribute('title','Linked to two tasks');
 await expect(face.locator('.kt-age')).toHaveText('2 days ago');
 // Each badge sits above the link that covers the card, so hovering it reaches its tooltip.
 for(const badge of ['.kt-pri','.kt-prog','.kt-links','.kt-age','.kt-warn']) expect(await face.locator(badge).evaluate(element=>{ element.scrollIntoView({block:'center'}); const box=element.getBoundingClientRect(); const hit=document.elementFromPoint(box.x+box.width/2,box.y+box.height/2); return element.contains(hit)?'reached':`${hit?.tagName}.${hit?.className} ${getComputedStyle(element).position}/${getComputedStyle(element).zIndex}`; }),badge).toBe('reached');
 // What is zero is not drawn: no priority, no progress, no warning on a plain Task.
 const plain=cardOn(page,cards.fresh);
 for(const absent of ['.kt-pri','.kt-prog','.kt-warn','.kt-needs','.kt-comments','.kt-links']) await expect(plain.locator(absent),absent).toHaveCount(0);
 await expect(plain.locator('.kt-age')).toHaveText(/^\d+ (sec|min)\. ago$/);
 // "Needs an Agent": Ready with no Agent, and only then.
 await expect(cardOn(page,cards.loose).getByText('Needs an Agent',{exact:true})).toBeVisible();
 await expect(cardOn(page,cards.loose).locator('.kt-who')).toHaveCount(0);
 await expect(cardOn(page,cards.waiting).getByText('Needs an Agent')).toHaveCount(0);
 await expect(page.locator('#board-cols').getByText('Needs an Agent')).toHaveCount(1);
});

test('a Task that sat too long gets the Engine\'s amber or red border, by its status and its age',async({page})=>{
 await page.setViewportSize({width:1440,height:900});
 await open(page);
 // Running counts from the current Run's start (11 minutes: amber); Ready from when it was made (2 days: red, 5 seconds: none).
 await expect(cardOn(page,cards.parent)).toHaveAttribute('data-stale','amber');
 await expect(cardOn(page,cards.loose)).toHaveAttribute('data-stale','red');
 await expect(cardOn(page,cards.fresh)).not.toHaveAttribute('data-stale',/.+/);
 // Running under ten minutes, Blocked under an hour, Done and Todo this week: none.
 for(const name of ['seoRun','stuck','child','waiting']) await expect(cardOn(page,cards[name]),name).not.toHaveAttribute('data-stale',/.+/);
 await expect(cardOn(page,cards.loose)).toHaveAccessibleName(/Stuck here for a long time/);
 await expect(cardOn(page,cards.parent)).toHaveAccessibleName(/Waiting here longer than usual/);
 // In the new layout (#3705) the mark is the tile's "Stale" tag (design-reference-layout's task tile), red when it is
 // stuck, quiet when it waited longer than usual, never orange, which means "waiting on you" alone.
 const stale=(name:string)=>cardOn(page,cards[name]).getByText('Stale',{exact:true});
 await expect(stale('fresh')).toHaveCount(0);
 await expect(stale('loose')).toHaveCSS('color','rgb(255, 100, 99)');
 await expect(stale('loose')).toHaveAttribute('title','Stuck here for a long time');
 await expect(stale('parent')).toHaveAttribute('title','Waiting here longer than usual');
 expect(await stale('parent').evaluate(element=>getComputedStyle(element).color)).not.toBe(await stale('loose').evaluate(element=>getComputedStyle(element).color));
});

test('the attention strip lists the Tasks the Engine flags, and its title opens the Task\'s window',async({page})=>{
 await page.setViewportSize({width:1440,height:900});
 await open(page);
 const strip=page.getByRole('region',{name:'1 task needs attention'});
 await expect(strip).toBeVisible();
 await expect(strip.getByRole('listitem')).toHaveCount(0);
 await strip.getByRole('button',{name:'Show',exact:true}).click();
 const row=strip.getByRole('listitem');
 await expect(row).toHaveCount(1);
 await expect(row).toContainText('Launch the December course');
 await expect(row).toContainText('Ads · Running, but its worker is gone, Keeps failing');
 // A long list scrolls inside the strip, never pushing the columns out of the page.
 expect(await page.locator('.attn__list').evaluate(list=>getComputedStyle(list).overflowY)).toBe('auto');
 await row.getByRole('button',{name:'Open Launch the December course'}).click();
 await expect(page).toHaveURL(new RegExp(`\\?card=${cards.parent}&board=default$`));
 await expect(page.getByRole('dialog')).toBeVisible();
 await page.keyboard.press('Escape');
 await expect(page.getByRole('dialog')).toHaveCount(0);
 // Hide closes the rows; the cross hides the strip until the page is loaded again.
 await strip.getByRole('button',{name:'Hide',exact:true}).click();
 await expect(strip.getByRole('listitem')).toHaveCount(0);
 await strip.getByRole('button',{name:'Hide until the page is reloaded'}).click();
 await expect(strip).toHaveCount(0);
 // The archived view and back does not bring a hidden strip back.
 await page.getByRole('checkbox',{name:/Show archived/}).check();
 await page.getByRole('checkbox',{name:/Show archived/}).uncheck();
 await expect(page.locator('#board-cols')).toBeVisible();
 await expect(strip).toHaveCount(0);
 await page.reload();
 await expect(page.getByRole('region',{name:'1 task needs attention'})).toBeVisible();
 // A search never hides what needs attention.
 await page.getByRole('button',{name:'Search tasks'}).click();
 await page.getByRole('searchbox').fill('no such task anywhere');
 await expect(shownCards(page)).toHaveCount(0);
 await expect(page.getByRole('region',{name:'1 task needs attention'})).toBeVisible();
 // The strip goes when the Engine flags nothing.
 const flagged=fake.settings.kanban.tasks.find(task=>task.id===cards.parent)!;
 const warnings=flagged.warnings; flagged.warnings=null;
 try {
  await page.getByRole('button',{name:'Refresh'}).click();
  await expect(page.getByRole('region',{name:/need.* attention/})).toHaveCount(0);
 } finally { flagged.warnings=warnings; }
});

test('search finds a Task by its id, its title or its description, and Clear filters brings everything back',async({page})=>{
 await page.setViewportSize({width:1440,height:900});
 await open(page);
 await expect.poll(()=>shownCards(page).count()).toBeGreaterThanOrEqual(7);
 const total=await shownCards(page).count();
 await page.getByRole('button',{name:'Search tasks'}).click();
 const box=page.getByRole('searchbox',{name:'Search tasks'});
 await expect(box).toHaveAttribute('placeholder','Search tasks');
 await box.fill('VENUE');
 await expect(shownCards(page)).toHaveCount(1);
 await expect(cardOn(page,cards.loose)).toBeVisible();
 // Arabic is found however its hamza and teh marbuta were typed.
 await box.fill('قاعه الاعلانات');
 await expect(shownCards(page)).toHaveCount(1);
 await expect(cardOn(page,cards.loose)).toBeVisible();
 await box.fill(cards.fresh);
 await expect(shownCards(page)).toHaveCount(1);
 await expect(cardOn(page,cards.fresh)).toBeVisible();
 await box.fill('zebra checklist');
 await expect(shownCards(page)).toHaveCount(1);
 await expect(cardOn(page,cards.parent)).toBeVisible();
 await expect(page.locator('#board-cols').getByText('No tasks match').first()).toBeVisible();
 // Search with an Agent filter: both must hold. Clear filters puts the search, the Agent and the line back.
 await page.locator('#bf-who').click();
 await page.getByRole('menu',{name:'Assignee'}).getByRole('menuitemradio',{name:'Seo'}).click();
 await expect(shownCards(page)).toHaveCount(0);
 await page.getByRole('button',{name:'Clear filters'}).click();
 await expect(shownCards(page)).toHaveCount(total);
 await expect(page.getByRole('searchbox')).toHaveCount(0);
 await expect(page.locator('#bf-who')).toHaveAccessibleName('Assignee');
});

test('search reads a Task\'s result, its latest summary, its Agent and its Business line, as the Engine\'s own page does',async({page})=>{
 await page.setViewportSize({width:1440,height:900});
 await open(page);
 await page.getByRole('button',{name:'Search tasks'}).click();
 const box=page.getByRole('searchbox',{name:'Search tasks'});
 // The result, where an Agent's hand-off lives.
 await box.fill('WALRUS headline');
 await expect(shownCards(page)).toHaveCount(1);
 await expect(cardOn(page,cards.handedOff)).toBeVisible();
 // The latest Run's summary.
 await box.fill('pelican');
 await expect(shownCards(page)).toHaveCount(1);
 await expect(cardOn(page,cards.summarised)).toBeVisible();
 // The Agent, by the name the reader sees.
 await box.fill('seo');
 await expect(shownCards(page)).toHaveCount(1);
 await expect(cardOn(page,cards.seoRun)).toBeVisible();
 // The Business line, by its name.
 await box.fill('offline courses');
 await expect(shownCards(page)).toHaveCount(1);
 await expect(cardOn(page,cards.offline)).toBeVisible();
 // And by its slug, the Engine's own tenant.
 await box.fill('offline-courses');
 await expect(shownCards(page)).toHaveCount(1);
 await expect(cardOn(page,cards.offline)).toBeVisible();
});

// A phone shows one column at a time (#4979): the match stood columns away while the one in sight said "No tasks match".
test('on a phone a search or a filter brings the first column with a match into view, and moves nothing when one is in sight or none matches',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await open(page);
 const columns=page.locator('#board-cols'); const place=()=>columns.evaluate(element=>element.scrollLeft);
 await expect(columns.locator('.col[data-column="triage"]')).toBeInViewport({ratio:0.9});
 await page.getByRole('button',{name:'Search tasks'}).click();
 const box=page.getByRole('searchbox',{name:'Search tasks'});
 // Nothing matches on the whole board: it stays where it is.
 await box.fill('no such task anywhere');
 await expect(shownCards(page)).toHaveCount(0);
 expect(await place()).toBe(0);
 // The one match is in Ready, three columns from Triage.
 await box.fill('venue');
 await expect(cardOn(page,cards.loose)).toBeInViewport({ratio:1});
 await expect(box).toBeFocused();
 // Ready, now in sight, has this match too, so the board stays there though Todo, before it, has others.
 const ready=await place();
 await box.fill('e');
 await expect(cardOn(page,cards.waiting)).toHaveCount(1);
 await expect(cardOn(page,cards.loose)).toBeInViewport({ratio:1});
 expect(await place()).toBe(ready);
 // A filter does the same: Seo's one Task is in Running. The open search box covers the filter's button until it is closed.
 await box.fill('');
 await box.press('Escape');
 await page.getByRole('button',{name:'Filter',exact:true}).click();
 await page.getByRole('menuitemradio',{name:'Seo'}).click();
 await expect(shownCards(page)).toHaveCount(1);
 await expect(cardOn(page,cards.seoRun)).toBeInViewport({ratio:1});
});

test('the header says what the board is for and links to the Engine\'s Kanban docs',async({page})=>{
 await page.setViewportSize({width:1440,height:900});
 await open(page);
 // In the new layout (#3705) the board's one line is the `?`'s tooltip, beside the board switcher in the Work page's head.
 const docs=page.getByRole('link',{name:'Kanban board documentation'});
 await expect(docs).toBeVisible();
 await expect(docs).toHaveAttribute('title','Kanban board documentation');
 await expect(page.locator('.frame-head').getByRole('link',{name:'Kanban board documentation'})).toBeVisible();
 await expect(docs).toHaveAttribute('href',kanbanDocs);
 await expect(docs).toHaveAttribute('target','_blank');
 await expect(docs).toHaveAttribute('rel','noopener noreferrer');
 // It sits beside the board switcher, as on the Engine's own page.
 const [docsBox,switcherBox]=await Promise.all([docs.boundingBox(),page.locator('.board-tools .bsw__button').boundingBox()]);
 expect(docsBox&&switcherBox&&Math.abs(docsBox.y+docsBox.height/2-(switcherBox.y+switcherBox.height/2))<8).toBe(true);
});

// #2984 (wish #3075): with the Plan board Add-on on, the header says that work for a Member goes there, with a link to it;
// with no Plan board it says nothing more.
test('with the Plan board on, the header says work for a Member goes there and links to it; with none it says nothing more',async({page})=>{
 await page.setViewportSize({width:1440,height:900});
 const planAbout=page.locator('.board-plan');
 // The seed has the Add-on on for the Company (its company_addons row on an install that has it); off, the line goes.
 const turned=(on:boolean)=>query(`update public.company_addons set turned_on=${on} where company_id='${rs}' and addon='plan-board'`);
 try {
  // In the new layout (#3705) the line is the board switcher's last, as design-reference-layout's board menu has it.
  const switcher=async()=>{ await page.locator('.bsw__button').click(); await expect(page.locator('.bsw__list')).toBeVisible(); };
  await turned(false);
  await open(page);
  await switcher();
  await expect(planAbout).toHaveCount(0);
  await turned(true);
  await page.reload();
  await switcher();
  await expect(planAbout).toHaveText('Work for a Member goes on the Plan board.');
  await expect(planAbout.getByRole('link',{name:'Plan board'})).toHaveAttribute('href','/c/rs-learning/plan');
  await turned(false);
  await page.reload();
  await switcher();
  await expect(planAbout).toHaveCount(0);
 } finally {
  await query(`update public.people set language='en' where id=${omar}`);
  await turned(true);
 }
});

test('the Business line and Agent filters read from the Company\'s Skills and the Agents the reader sees',async({page,browser})=>{
 await page.setViewportSize({width:1440,height:900});
 await open(page);
 await page.locator('#bf-line').click();
 const lineMenu=page.getByRole('menu',{name:'Business line'});
 await expect(lineMenu.getByRole('menuitemradio')).toHaveText(['All lines','RS Learning','Offline courses','Whole company']);
 await lineMenu.getByRole('menuitemradio',{name:'RS Learning',exact:true}).click();
 await expect(shownCards(page)).toHaveCount(1);
 await expect(cardOn(page,cards.parent)).toBeVisible();
 await page.getByRole('button',{name:'Clear filters'}).click();
 await page.locator('#bf-who').click();
 await expect(page.getByRole('menu',{name:'Assignee'}).getByRole('menuitemradio')).toHaveText(['Everyone','No one','Ads','Seo']);
 await page.getByRole('menu',{name:'Assignee'}).getByRole('menuitemradio',{name:'Seo'}).click();
 await expect(shownCards(page)).toHaveCount(1);
 await expect(cardOn(page,cards.seoRun)).toBeVisible();
 // A Viewer is offered only the Agents they see: no Seo in the menu, none of its Tasks, and no count that names it.
 const viewer=await browser.newPage({baseURL:page.url().split('/c/')[0]});
 try {
  await viewer.setViewportSize({width:1440,height:900});
  await signIn(viewer,'viewer@example.com',board);
  await expect(cardOn(viewer,cards.fresh)).toBeVisible();
  await viewer.locator('#bf-who').click();
  await expect(viewer.getByRole('menu',{name:'Assignee'}).getByRole('menuitemradio')).toHaveText(['Everyone','No one','Ads']);
  await expect(viewer.locator('#board-cols').getByText('Keyword research for the diploma')).toHaveCount(0);
  expect(await (await viewer.request.get(`/api/board?company=${rs}`)).text()).not.toContain(cards.seoRun);
 } finally { await viewer.close(); }
});

test('"Running by Agent" groups the Running column by Agent, and unticked it is one list',async({page})=>{
 await page.setViewportSize({width:1440,height:900});
 await open(page);
 const running=page.locator('#board-cols .col[data-column="running"]');
 const lanes=running.locator('.lane');
 await expect(lanes.locator('.lane__name')).toHaveText(['Ads','Seo']);
 await expect(lanes.nth(0).locator('.kcard')).toHaveCount(1);
 await expect(lanes.nth(0).locator(`.kcard[data-card="${cards.parent}"]`)).toBeVisible();
 await expect(lanes.nth(1).locator(`.kcard[data-card="${cards.seoRun}"]`)).toBeVisible();
 // Only Running is laned.
 await expect(page.locator('#board-cols .col[data-column="ready"] .lane')).toHaveCount(0);
 await page.getByRole('checkbox',{name:'Running by Agent'}).uncheck();
 await expect(running.locator('.lane')).toHaveCount(0);
 await expect(running.locator('.kcard')).toHaveCount(2);
 await page.getByRole('checkbox',{name:'Running by Agent'}).check();
 await expect(running.locator('.lane')).toHaveCount(2);
});

test('Refresh reads the board again, and Start ready tasks asks the Engine for one tick',async({page})=>{
 await page.setViewportSize({width:1440,height:900});
 await open(page);
 const read=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/board'&&response.request().method()==='GET');
 await page.getByRole('button',{name:'Refresh'}).click();
 expect((await read).status()).toBe(200);
 const ticks=fake.settings.kanban.ticks??0;
 await page.getByRole('button',{name:'Start ready tasks'}).click();
 await expect(page.getByText('Asked the Engine to start the ready tasks.')).toBeVisible();
 expect(fake.settings.kanban.ticks).toBe(ticks+1);
 // The tick started the Ready Task of an Agent; the one with no Agent waits for someone to give it one.
 await expect(page.locator('#board-cols .col[data-column="running"]').locator(`.kcard[data-card="${cards.fresh}"]`)).toBeVisible();
 await expect(page.locator('#board-cols .col[data-column="ready"]').locator(`.kcard[data-card="${cards.loose}"]`)).toBeVisible();
 // In the archived view Refresh reads the archived list again, and Clear filters leaves that view.
 await page.getByRole('checkbox',{name:/Show archived/}).check();
 const archive=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/board/archive');
 await page.getByRole('button',{name:'Refresh'}).click();
 expect((await archive).status()).toBe(200);
 await page.getByRole('button',{name:'Clear filters'}).click();
 await expect(page.getByRole('checkbox',{name:/Show archived/})).not.toBeChecked();
 await expect(page.locator('#board-cols')).toBeVisible();
});

test('a Viewer has no Start ready tasks, and the server refuses it before the Engine is asked',async({page})=>{
 await page.setViewportSize({width:1440,height:900});
 await open(page,'viewer@example.com');
 await expect(page.getByRole('button',{name:'Start ready tasks'})).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Refresh'})).toBeVisible();
 const ticks=fake.settings.kanban.ticks;
 const refused=await page.request.post('/api/board/dispatch',{data:{company:rs}});
 expect(refused.status()).toBe(403);
 expect(await refused.json()).toEqual({error:'boardNotAllowed'});
 expect(fake.settings.kanban.ticks).toBe(ticks);
 // A person who is no Member finds no such route; nothing crosses sites.
 const other=await page.request.post('/api/board/dispatch',{data:{company:'10000000-0000-0000-0000-000000000003'}});
 expect(other.status()).toBe(404);
 expect((await page.request.post('/api/board/dispatch',{data:{company:rs},headers:{origin:'https://elsewhere.example'}})).status()).toBe(403);
 expect(fake.settings.kanban.ticks).toBe(ticks);
});

test('on a phone the tools stay one row, and the Filter menu holds Running by Agent, Refresh and Start ready tasks',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await open(page);
 await expect(page.getByRole('button',{name:'Start ready tasks'})).toHaveCount(0);
 await page.locator('#bf-all').click();
 const menu=page.getByRole('menu',{name:'Filter'});
 await expect(menu.getByRole('menuitemcheckbox',{name:'Running by Agent'})).toHaveAttribute('aria-checked','true');
 await expect(menu.getByRole('menuitem',{name:'Refresh'})).toBeVisible();
 const ticks=fake.settings.kanban.ticks??0;
 await menu.getByRole('menuitem',{name:'Start ready tasks'}).click();
 await expect(page.getByText('Asked the Engine to start the ready tasks.')).toBeVisible();
 expect(fake.settings.kanban.ticks).toBeGreaterThan(ticks);
 // The desktop's own tools are not drawn: they are in the menu.
 for(const name of ['Refresh','Start ready tasks']) await expect(page.getByRole('button',{name,exact:true})).toBeHidden();
 await expect(page.getByRole('checkbox',{name:'Running by Agent'})).toBeHidden();
 // The header's line gives its room to the Tasks, where the top bar names the board; the `?` stays in the row (#2941).
 await expect(page.locator('.board-about')).toBeHidden();
 await expect(page.getByRole('link',{name:'Kanban board documentation'})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
});
