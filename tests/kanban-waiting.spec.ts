import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page, type Browser } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { openMoreSection, signIn } from './sign-in';

// "Waiting on you" (/approvals; ADR 0013, ADR 0050, #2154, #2155): its own page, never the board's first column. It lists
// the reader's waiting rows: the Tasks of the Company's Engine board that wait on them (a question, or a Review they may
// decide; never a Task given to them, as a Task is given to an Agent only), worked out from the board read after the
// page's first content, and their other rows as waiting_list returns them. The Inbox's count is that list. The board
// draws the Engine's eight columns and no Waiting on you column. A Task's window opens over the waiting page and a
// decision there takes the row away, with no reload. With the Engine stopped the bell keeps its last count.
const query=laneRunAsync;
const rows=laneRowsAsync;
const rs='10000000-0000-0000-0000-000000000001';
// A waiting item names what it waits on; since the old board left (#1296) an item of a test kind names a Conversation of
// its own, so it opens that chat.
const waitOn=(person:string,title:string,body='')=>query(`with chat as (insert into public.conversations(id,company_id,person_id,agent_name) values (gen_random_uuid(),'${rs}','${person}','Lead') returning id)
 insert into public.waiting_items(company_id,person_id,kind,title,body,conversation_id) select '${rs}','${person}','test_kind','${title}','${body}',id from chat`);
const rsProfile=`co-${rs.replaceAll('-','')}`;
const ads=randomUUID(), adsProfile=`ag-${ads.replaceAll('-','')}`;
const seo=randomUUID(), seoProfile=`ag-${seo.replaceAll('-','')}`;
const [omar,manager,reviewer,viewer]=['20000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000004'];
const emails={omar:'omar@example.com',manager:'manager@example.com',reviewer:'reviewer@example.com',viewer:'viewer@example.com'};
type Reader=keyof typeof emails;
let fake:Awaited<ReturnType<typeof laneHermes>>;
const cards:Record<string,string>={};
const titles={
 given:'Shoot the course reel',agentAsks:'Google Ads numbers for October',makerAsks:'Plan the December ads',review:'SEO article: online accounting course',
 hiddenReview:'Seo keywords for the diploma',planned:'Write the alumni email',passed:'Spring offer copy',
};
// Who each Task waits on, by the rules above: an Agent's question and a review wait on every Member who may answer them,
// the Contributor included (ADR 0050 item 6, #3678, #3705), and the Manager and the Contributor do not see Seo, so its
// review is not theirs; a Task with no Agent that gtmworks made is theirs to see too. A Task given to nobody and moving
// by itself waits on no one.
const waitsOn:Record<Reader,(keyof typeof titles)[]>={omar:['given','agentAsks','makerAsks','review','hiddenReview'],manager:['given','agentAsks','makerAsks','review'],reviewer:['given','agentAsks','makerAsks','review'],viewer:[]};
// The tile's symbol that says a Task waits on the reader (#3705, #4457): "Waiting on your answer" for a question, "Waiting on your review" for a review.
const onYou=(tile:import('@playwright/test').Locator)=>tile.getByRole('img',{name:/^Waiting on your (answer|review)$/});

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 await query(`do $$ begin
   update public.people set language='en' where id in ('${omar}','${manager}','${reviewer}','${viewer}');
   insert into public.agent_profiles(agent_id,company_id) values ('${ads}','${rs}'),('${seo}','${rs}');
   insert into public.hermes_agents(id,company_id,name,is_default,profile) values ('${ads}','${rs}','Ads',false,'${adsProfile}'),
    ('${seo}','${rs}','Seo',false,'${seoProfile}');
   insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${rs}','${rsProfile}',true)
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
   insert into public.member_agent_access(company_id,person_id,agent_id) values ('${rs}','${manager}','${ads}'),('${rs}','${reviewer}','${ads}'),('${rs}','${viewer}','${ads}');
  end $$;`);
 const kanban=fake.settings.kanban;
 const put=(name:keyof typeof titles,fields:Record<string,unknown>)=>{ cards[name]=kanban.task({title:titles[name],...fields}).id; };
 put('given',{status:'blocked'});
 put('agentAsks',{status:'blocked',assignee:adsProfile});
 put('makerAsks',{status:'blocked',assignee:adsProfile});
 // A review its Agent handed in (#839), which any Member who may write passes in the Task's window.
 put('review',{status:'ready',assignee:adsProfile});
 kanban.dispatch();
 kanban.requestReview(cards.review,'Wrote the article, 1,850 words.');
 put('hiddenReview',{status:'review',assignee:seoProfile});
 put('planned',{status:'todo'});
 // The rows gtmworks keeps beside the Tasks (#836, #2155): who made each, and no Member Assignee.
 await query(`insert into public.kanban_cards(company_id,task_id,made_by) values
  ('${rs}','${cards.given}','${omar}'),('${rs}','${cards.makerAsks}','${reviewer}'),('${rs}','${cards.review}','${reviewer}'),
  ('${rs}','${cards.planned}','${omar}')`);
 // A question the Agent asked on its Task (#838), which the Task's window shows with its answer box.
 const asked=kanban.run(cards.agentAsks,{profile:adsProfile,status:'blocked',outcome:'blocked',summary:'Which month do the numbers cover?',ended_at:Math.floor(Date.now()/1000)});
 kanban.event(cards.agentAsks,'blocked',{reason:'Which month do the numbers cover?'},asked.id);
});
test.afterAll(async()=>{ await fake?.close(); });

const inbox='/c/rs-learning/approvals';
const list=(page:Page)=>page.locator('.waiting-list');
const listed=(page:Page)=>list(page).locator('.kcard[data-card]');
const bell=(page:Page)=>page.locator('[data-place="inbox"]:visible .rail-badge');
const bellCount=async(page:Page)=>{ await expect(bell(page)).toHaveText(/^\d+$/); return Number(await bell(page).textContent()); };
const boardTile=(page:Page,id:string)=>page.locator(`#board-cols .kcard[data-card="${id}"]`);
async function as(browser:Browser,who:Reader,path=inbox) { const page=await browser.newPage(); await signIn(page,emails[who],path); return page; }
// The reader's list holds the board's Tasks that wait on them, and the bell counts what the list holds.
async function holds(page:Page,names:(keyof typeof titles)[]) {
 await expect.poll(async()=>(await listed(page).evaluateAll(nodes=>nodes.map(node=>node.getAttribute('data-card')))).sort()).toEqual(names.map(name=>cards[name]).sort());
 const shown=await list(page).locator(':is(.kcard,.mcard)').count();
 await expect(bell(page)).toHaveText(String(shown));
 return shown;
}

test('Waiting on you is its own page: each reader\'s list and bell hold the board\'s Tasks that wait on them, after the page\'s first content, and nothing else of the board',async({browser})=>{
 const before=(await rows(`select count(*)::int as n from public.waiting_items where company_id='${rs}'`))[0].n;
 // An item of another kind waits on Omar as before; the old board's approval in review (seed Task 5) is no part of the list.
 const stamp=Date.now();
 await waitOn(omar,`Another kind ${stamp}`);
 try {
  for(const who of Object.keys(emails) as Reader[]) {
   const answers:string[]=[];
   const page=await browser.newPage();
   page.on('response',response=>{ if(response.url().includes(inbox)&&response.request().resourceType()==='document') void response.text().then(body=>answers.push(body),()=>{}); });
   try {
    // For the Owner the Engine is slow: the page, its other rows and the bell's place are drawn first, and the board's
    // Tasks and the bell's count follow once the board has answered (ADR 0030).
    if(who==='omar') fake.settings.managedDelay=(method,path)=>method==='GET'&&path.startsWith('/api/plugins/kanban/board')?2500:null;
    await signIn(page,emails[who],inbox);
    // Inbox's head says what is there (#3706): Waiting on you for a reader something waits on, drawn with the page's first
    // content for an item of the page's own (Omar's, while the board is slow); Inbox for the Viewer, on whom nothing waits.
    await expect(page.getByRole('heading',{level:1,name:waitsOn[who].length?'Waiting on you':/^Inbox/})).toBeVisible();
    expect(await page.locator('#board-cols').count()).toBe(0);
    if(who==='omar') {
     await expect(list(page).locator('.mcard').filter({hasText:`Another kind ${stamp}`})).toBeVisible();
     await expect(listed(page)).toHaveCount(0);
     await expect(bell(page)).toHaveText('');
     fake.settings.managedDelay=null;
    }
    const shown=await holds(page,waitsOn[who]);
    expect(shown,who).toBeGreaterThanOrEqual(waitsOn[who].length);
    // The page's own answer holds none of the board: the list's Tasks arrive after, from the board read.
    for(const title of Object.values(titles)) expect(answers.join(''),`${who}: ${title}`).not.toContain(title);
    if(who==='omar') {
     await expect(list(page).locator('.mcard').filter({hasText:`Another kind ${stamp}`})).toBeVisible();
    }
    // Each Task of the list says it waits on the reader and opens over this page.
    for(const name of waitsOn[who]) await expect(onYou(list(page).locator(`.kcard[data-card="${cards[name]}"]`))).toHaveCount(1);
    if(waitsOn[who][0]) {
     await list(page).locator(`.kcard[data-card="${cards[waitsOn[who][0]]}"] a`).click();
     await expect(page).toHaveURL(new RegExp(`/approvals\\?card=${cards[waitsOn[who][0]]}&board=default$`));
     await expect(page.getByRole('dialog')).toBeVisible();
    }
   } finally { fake.settings.managedDelay=null; await page.close(); }
  }
  // Nothing about a Task was written to the waiting list's table.
  expect((await rows(`select count(*)::int as n from public.waiting_items where company_id='${rs}'`))[0].n).toBe(Number(before)+1);
  expect((await rows(`select count(*)::int as n from public.waiting_items where ${Object.values(titles).map(title=>`title like '%${title.replaceAll("'","''")}%'`).join(' or ')}`))[0].n).toBe(0);
 } finally {
  await query(`update public.waiting_items set resolved_at=now() where resolved_at is null and title like '%${stamp}'`);
 }
});

test('the board has no Waiting on you column: the Engine\'s eight columns, and the hand marks the Tasks that wait on the reader',async({browser})=>{
 for(const who of ['omar','reviewer','viewer'] as Reader[]) {
  const page=await as(browser,who,'/c/rs-learning/work/kanban');
  try {
   await expect(page.locator('#board-cols .col__name')).toHaveText(['Triage','Todo','Scheduled','Ready','Running','Blocked','Review','Done']);
   await expect(page.locator('#board-cols .col[data-column="waiting"]')).toHaveCount(0);
   for(const name of ['given','agentAsks','makerAsks','review'] as const) {
    const tile=boardTile(page,cards[name]);
    await expect(tile,`${who}: ${name}`).toBeVisible();
    const mine=waitsOn[who].includes(name);
    await expect(onYou(tile),`${who}: ${name}`).toHaveCount(mine?1:0);
    // A question says it waits on the reader's answer (CRITIQUE Fix 2), a review on them; both in the waiting colour.
    if(mine) await expect(onYou(tile)).toHaveAccessibleName(name==='review'?'Waiting on your review':'Waiting on your answer');
    if(mine) await expect(onYou(tile)).toHaveCSS('color','rgb(240, 164, 67)');
   }
   if(who==='viewer') await expect(page.getByRole('note').filter({hasText:'Read only'})).toBeVisible();
  } finally { await page.close(); }
 }
});

test('answering, finishing and passing take the row away for everyone it was shown to, with no reload',async({browser})=>{
 const [owner,lead,mona]=await Promise.all([as(browser,'omar'),as(browser,'manager'),as(browser,'reviewer')]);
 try {
  for(const [page,who] of [[owner,'omar'],[lead,'manager'],[mona,'reviewer']] as const) await holds(page,waitsOn[who]);
  const counts=await Promise.all([owner,lead,mona].map(bellCount));
  // Omar answers the Agent's question in the Task's window, opened from his list: over the same page, not a new load (#5214).
  await owner.evaluate(()=>{ document.documentElement.dataset.same='yes'; });
  const order=await listed(owner).evaluateAll(nodes=>nodes.map(node=>node.getAttribute('data-card')));
  await owner.locator(`.waiting-list .kcard[data-card="${cards.agentAsks}"] a`).click();
  const callout=owner.getByRole('dialog').getByRole('region',{name:'Has a question'});
  await callout.getByRole('textbox',{name:'Your answer'}).fill('October, the whole month.');
  await callout.getByRole('button',{name:'Send answer'}).click();
  await expect(owner.getByRole('dialog').locator('.cw-status')).toContainText('Running');
  // The answer's box left with the keyboard in it: it is on the window's title, so Escape closes the window, and then on the row that took the
  // place of the one answered (the last, when it was the last).
  await expect(owner.locator('#cw-title')).toBeFocused();
  await expect(owner.locator(`.waiting-list .kcard[data-card="${cards.agentAsks}"]`)).toHaveCount(0);
  await owner.keyboard.press('Escape');
  await expect(owner.getByRole('dialog')).toHaveCount(0);
  await expect(owner).toHaveURL(/\/approvals$/);
  const at=order.indexOf(cards.agentAsks), next=order[at+1]??order[at-1];
  await expect(owner.locator(`.waiting-list .kcard[data-card="${next}"] a`)).toBeFocused();
  expect(await owner.evaluate(()=>document.documentElement.dataset.same)).toBe('yes');
  // The Manager and the Contributor, who were shown it too, lose the row and one from the bell, with no reload.
  for(const [page,was] of [[lead,counts[1]],[mona,counts[2]]] as const) {
   await expect(page.locator(`.waiting-list .kcard[data-card="${cards.agentAsks}"]`)).toHaveCount(0);
   await expect(bell(page)).toHaveText(String(was-1));
  }
  // The Manager passes the review in the Task's window, opened from their list: it leaves the Owner's and the
  // Contributor's lists and bells too.
  await lead.locator(`.waiting-list .kcard[data-card="${cards.review}"] a`).click();
  await lead.getByRole('dialog').getByRole('region',{name:'Needs review'}).getByRole('button',{name:'Pass'}).click();
  await expect(lead.getByRole('dialog').locator('.cw-status')).toContainText('Done');
  for(const [page,was] of [[owner,counts[0]-1],[lead,counts[1]-1],[mona,counts[2]-1]] as const) {
   await expect(page.locator(`.waiting-list .kcard[data-card="${cards.review}"]`)).toHaveCount(0);
   await expect(bell(page)).toHaveText(String(was-1));
  }
 } finally { await Promise.all([owner,lead,mona].map(page=>page.close())); }
});

test('a Task is given to an Agent only: nobody\'s list or bell holds it until a question waits on them (#2155)',async({browser})=>{
 const kanban=fake.settings.kanban;
 const card=kanban.task({title:titles.passed,status:'todo',assignee:adsProfile}).id; cards.passed=card;
 await query(`insert into public.kanban_cards(company_id,task_id,made_by) values ('${rs}','${card}','${reviewer}')`);
 const mona=await as(browser,'reviewer');
 try {
  await expect(list(mona).locator(`.kcard[data-card="${card}"]`)).toHaveCount(0);
  const before=await bellCount(mona);
  // The Agent asks a question on it: now it waits on everyone who may answer it, and shows until it is answered.
  kanban.block(card,{reason:'Which headline?'});
  await expect(onYou(list(mona).locator(`.kcard[data-card="${card}"]`))).toHaveAccessibleName('Waiting on your answer');
  await expect(bell(mona)).toHaveText(String(before+1));
 } finally { await mona.close(); }
});

test('with the Engine stopped the bell keeps its last count, and the list its Tasks; the page still draws without it',async({browser})=>{
 const page=await as(browser,'omar');
 try {
  const count=await holds(page,['given','makerAsks','hiddenReview','passed']);
  fake.settings.managementStatus=503;
  // The board is read again (the window comes back to it) and the Engine does not answer.
  const refused=page.waitForResponse(response=>/\/api\/board(\/every)?\?/.test(response.url())&&response.status()===503);
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await refused;
  await expect(bell(page)).toHaveText(String(count));
  await expect(list(page).locator(`.kcard[data-card="${cards.hiddenReview}"]`)).toHaveCount(1);
  // Another page of the Company keeps it too: the Shell stays as it was drawn.
  await openMoreSection(page,'log');
  await expect(page).toHaveURL(/\/log$/);
  await expect(bell(page)).toHaveText(String(count));
  // A fresh load while the Engine does not answer still draws the page and the list's other rows; the board's Tasks are
  // not there to count, so Inbox's head says Inbox (#3706).
  await page.goto(inbox);
  await expect(page.getByRole('heading',{level:1,name:/^Inbox/})).toBeVisible();
  await expect(list(page).locator('.kcard[data-card]')).toHaveCount(0);
 } finally { fake.settings.managementStatus=200; await page.close(); }
});
