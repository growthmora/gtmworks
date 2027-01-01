import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { fakeFigures } from './fake-figures.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// The Company's Saved figures and Targets on Numbers (#5940), through both doors (tests/doors.ts), over the fake Engine
// with the plugin's own code behind it (fake-figures.py): what an Administrator decides on and presses, what each press changes on the page,
// and who is drawn none of it. What the figures come to is plugin-figures.test.mjs's, and the routes' own refusals numbers-figures.test.mjs's.
const pq='10000000-0000-0000-0000-000000000001', main=`co-${pq.replaceAll('-','')}`, numbers='/c/pq-learning/numbers';
const ids={lead:randomUUID(),ledger:randomUUID(),scout:randomUUID()}, of=(id:string)=>`ag-${id.replaceAll('-','')}`, profiles=[main,of(ids.ledger),of(ids.scout)];
let fake:Awaited<ReturnType<typeof laneHermes>>;
let figures:ReturnType<typeof fakeFigures>;
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 await laneRunAsync(`do $$ begin
   insert into public.agent_profiles(agent_id,company_id) values ('${ids.ledger}','${pq}'),('${ids.scout}','${pq}');
   insert into public.hermes_agents(id,company_id,name,is_default,profile) values ('${ids.lead}','${pq}','Lead',true,'${main}'),('${ids.ledger}','${pq}','Ledger',false,'${profiles[1]}'),('${ids.scout}','${pq}','Scout',false,'${profiles[2]}');
   insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${pq}','${main}',true)
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  end $$;`);
 for(const profile of profiles) fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
});
test.beforeEach(()=>{ figures=fakeFigures(); fake.settings.adAnswers=figures.answers; });
test.afterEach(()=>{ fake.settings.adAnswers={}; figures?.close(); });
test.afterAll(async()=>{ await fake?.close(); });
const agents=(code:string)=>figures.run(main,profiles,code);
const panel=(page:Page)=>page.getByRole('region',{name:'Saved figures'});

test('a figure an Agent proposed is switched on, given a Target, doubted, corrected and not read, and each shows',async({page})=>{
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'omar@example.com',numbers);
 await expect(panel(page)).toContainText('No Saved figure yet.');

 await agents("[day(week(back), 30 + back) for back in range(10)]; propose()");
 await page.reload();
 const card=panel(page).getByRole('article',{name:'Shop visits'});
 await expect(card).toContainText('The main Agent has not checked it yet.');
 await expect(card.getByRole('button',{name:'Switch on'})).toHaveCount(0);
 await agents("check(MAIN, 31)");
 await page.reload();
 // What an Administrator decides on: the sentence, the last eight windows and who checked it.
 await expect(card).toContainText('Visits to the shop, staff left out.');
 await expect(card.getByRole('row')).toHaveCount(9);
 await expect(card).toContainText('Lead: 31 visits');
 await card.getByRole('button',{name:'Switch on'}).click();
 await expect(card.locator('.kpi__val')).toHaveText('30 visits');

 await card.getByRole('button',{name:'Set a Target: Shop visits'}).click();
 const dialog=page.getByRole('dialog',{name:'Target for Shop visits'});
 await expect(dialog).toContainText('Lead: 31 visits');
 await dialog.getByLabel(/^At least/).fill('a lot');
 await dialog.getByRole('button',{name:'Save'}).click();
 await expect(dialog.getByRole('alert')).toHaveText('Write a plain number, such as 120 or 4.5.');
 await dialog.getByLabel(/^At least/).fill('50.5');
 await dialog.getByLabel('Agent that looks after it').selectOption({label:'Scout'});
 await dialog.getByRole('button',{name:'Save'}).click();
 await expect(dialog).toHaveCount(0);
 await expect(card).toContainText('Target: at least 50.5 visits by');
 await expect(card).toContainText('Set by Omar');
 await card.getByText('How it is read').click();
 await expect(card.getByRole('definition').filter({hasText:/^Scout$/})).toBeVisible();

 // One of the page's own figures takes one as well, in its tile.
 const leads=page.locator('.kpi[data-figure="leads"]');
 await leads.getByRole('button',{name:'Set a Target: Leads'}).click();
 const own=page.getByRole('dialog',{name:'Target for Leads'});
 await own.getByRole('radio',{name:'Each week, from Monday'}).check();
 await own.getByLabel('At least').fill('120');
 await own.getByRole('button',{name:'Save'}).click();
 await expect(leads).toContainText('Target: at least 120 by');

 await agents("call('agent', by=MAIN, do='doubt', figure='Shop visits', value='44', words='The door log has forty-four.')");
 await page.reload();
 await expect(card.getByText('Doubtful')).toBeVisible();
 await expect(card).toContainText('Lead got 44 visits for');
 await expect(card).toContainText('No verdict is given while this stands.');

 await agents("call('agent', by=A, do='correct', figure='Shop visits', question={**QUESTION, 'each': 2}, path=['total'], why='A visit is a couple.'); check(MAIN, 62)");
 await page.reload();
 await expect(card).toContainText('Ledger says: A visit is a couple.');
 await expect(card.getByRole('row').last()).toHaveText(/31 visits\s*62 visits$/);
 await expect(card.locator('.kpi__val')).toHaveText('30 visits');
 await card.getByRole('button',{name:'Put in place'}).click();
 await expect(card.locator('.kpi__val')).toHaveText('60 visits');
 await expect(card).toContainText('The line marks where the question changed.');
 await expect(card.locator('[data-break]')).toHaveCount(1);
 await expect(card.getByText('Doubtful')).toHaveCount(0);

 await agents("shop.instead = json.dumps({'error': 'x', 'needs_reauth': True})");
 await card.getByRole('button',{name:'Read again'}).click();
 await expect(card.getByRole('alert')).toHaveText(/^Not read since .+: The app is signed out, or still starting\.$/);
 await expect(card.locator('.kpi__val')).toHaveText('—');

 await page.setViewportSize({width:390,height:844});

 for(const more of ['Show as a table','How it is read']) await card.getByText(more).click();
 await expect(card.getByRole('table')).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 expect(await card.evaluate(box=>[...box.querySelectorAll('*')].filter(one=>one.checkVisibility()&&one.getBoundingClientRect().right>box.getBoundingClientRect().right+1).map(one=>`${one.tagName} ${one.textContent}`))).toEqual([]);

 await card.getByRole('button',{name:'Switch off'}).click();
 await page.getByRole('dialog',{name:'Switch off Shop visits?'}).getByRole('button',{name:'Switch off'}).click();
 await expect(panel(page)).toContainText('No Saved figure yet.');
});

test('a Manager reads the figures and presses nothing, and a Contributor and a Viewer are drawn none of them',async({browser})=>{
 await agents("day(week(0), 5); day(week(1), 4); propose(); check(MAIN, 4)");
 for(const [email,sees] of [['manager@example.com',true],['reviewer@example.com',false],['viewer@example.com',false]] as const) {
  const context=await browser.newContext(); const page=await context.newPage();
  try {
   await signIn(page,email,numbers);
   await expect(page.getByRole('main').getByRole('heading',{name:'What the agents did this week'})).toBeVisible();
   await expect(panel(page)).toHaveCount(sees?1:0);
   if(sees) { await expect(panel(page)).toContainText('An Administrator decides.'); await expect(page.getByRole('main').getByRole('button',{name:/Switch on|Decline|Target/})).toHaveCount(0); }
   expect(await page.evaluate(async company=>(await fetch(`/api/numbers/figures?company=${company}`)).status,pq),email).toBe(sees?200:403);
  } finally { await context.close(); }
 }
});
