import { readAheadHeader } from '../lib/read-ahead.mjs';
import { mkdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Locator, type Page } from './fresh-seed';
import { laneHermes } from './lane-hermes';
import { openNavigation, signIn } from './sign-in';

// #4435: a person clears the side panel from the side panel. Done and Snooze each offer Undo, which puts the row back in its
// group and place with its pin and unread mark; a row the pointer or the keyboard rests on shows the whole of it in a card
// beside the panel; and on a phone its ⋯ opens the same facts and acts as a sheet, one of the shell's overlays.
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001', mona='20000000-0000-0000-0000-000000000002';
const lead=randomUUID(); const profile=`co-${company.replaceAll('-','')}`;
const long='Three ad angles for the June offer, each with a second line for the landing page';
let fake:Awaited<ReturnType<typeof laneHermes>>;
const ids:Record<string,string>={};
type Made={title:string,says:string,minutes:number,read?:boolean,pinned?:boolean,person?:string};
async function made({title,says,minutes,read=true,pinned=false,person=omar}:Made) {
 const id=randomUUID(), session=`session-${id}`, at=Math.floor(Date.now()/1000)-minutes*60;
 fake.settings.sessions.set(session,{profile,messages:[{role:'user',content:`About ${title}`,timestamp:at-60},{role:'assistant',content:says,timestamp:at}]});
 fake.settings.sessionTitles.set(`${profile}:${session}`,title);
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,created_at,last_message_at,read_at,pinned_at)
  values ('${id}','${company}','${person}','${lead}','Growth Manager','${session}',now()-interval '${minutes+2} minutes',now()-interval '${minutes+2} minutes',${read?'now()':'null'},${pinned?'now()':'null'})`);
 ids[title]=id;
}
test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await laneRunAsync(`do $$ begin
  delete from public.conversations where company_id='${company}';
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Growth Manager',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  update public.people set language='en' where id in ('${omar}','${mona}');
  update public.people set name='Mona' where id='${mona}';
 end $$;`);
 for(const one of [
  {title:long,says:'Three are ready. Which one first?',minutes:12},
  {title:'Spring plan',says:'Week 3 moved.',minutes:90,pinned:true},
  {title:'Budget split',says:'The split is in the sheet.',minutes:100,pinned:true,read:false},
  {title:'Price list',says:'Sent.',minutes:110,pinned:true},
  {title:'Pricing page',says:'Five headlines are ready.',minutes:8,read:false},
  {title:'Newsletter',says:'The draft is ready.',minutes:15,read:false},
  ...Array.from({length:5},(_,n)=>({title:`Recent ${n+1}`,says:'Done.',minutes:24*60+n*60})),
  {title:'Invoice wording',says:'The late fee is first.',minutes:26,person:mona},
 ] as Made[]) await made(one);
});
test.afterAll(async()=>{ await fake?.close(); });

const list=(page:Page)=>page.locator('#sb-recent');
const rowsIn=(page:Page,group:string)=>list(page).locator(`[data-group="${group}"] .thread-item__txt > .od-truncate`).allTextContents();
const row=(page:Page,title:string)=>list(page).locator('.thread-row').filter({hasText:title});
const toast=(page:Page)=>page.locator('.toast');
const card=(page:Page)=>page.locator('.thread-card');
const sheet=(page:Page)=>page.locator('dialog.thread-sheet');
const shot=async(page:Page,name:string)=>{ await mkdir('test-results/screenshots/sidebar-acts',{recursive:true}); await page.screenshot({path:`test-results/screenshots/sidebar-acts/${name}.png`,scale:'device'}); };
const kept=async(title:string)=>(await laneRowsAsync<{pinned:boolean,read:boolean}>(`select pinned_at is not null as pinned,read_at is not null as read from public.conversations where id='${ids[title]}'`))[0];
async function open(page:Page) {
 await signIn(page,'omar@example.com','/c/pq-learning/home');
 await openNavigation(page);
 await expect.poll(()=>rowsIn(page,'waiting'),{timeout:20000}).toEqual([long]);
}

test('Undo after Done brings a pinned, unread row back to its place in Pinned, and it is so after a reload',async({page})=>{
 await open(page);
 await expect.poll(()=>rowsIn(page,'pinned')).toEqual(['Spring plan','Budget split','Price list']);
 await row(page,'Budget split').hover();
 await row(page,'Budget split').getByRole('button',{name:'Done',exact:true}).click();
 await expect(toast(page)).toContainText('Archived');
 await expect.poll(()=>rowsIn(page,'pinned')).toEqual(['Spring plan','Price list']);
 await expect.poll(()=>kept('Budget split')).toEqual({pinned:false,read:false});
 await toast(page).getByRole('button',{name:'Undo'}).click();
 await expect.poll(()=>rowsIn(page,'pinned')).toEqual(['Spring plan','Budget split','Price list']);
 await expect(row(page,'Budget split').getByRole('link')).toHaveClass(/is-unread/);
 await expect.poll(()=>kept('Budget split')).toEqual({pinned:true,read:false});
 await page.reload(); await openNavigation(page);
 await expect.poll(()=>rowsIn(page,'pinned'),{timeout:20000}).toEqual(['Spring plan','Budget split','Price list']);
 await expect(row(page,'Budget split').getByRole('link')).toHaveClass(/is-unread/);
});

test('Undo after Snooze brings an unread row back to its place in Finished, also one an earlier snooze had brought back',async({page})=>{
 await open(page);
 const snoozed=async(title:string)=>{
  await row(page,title).click({button:'right'});
  await page.getByRole('menuitem',{name:'Snooze…'}).click();
  await page.getByRole('dialog',{name:'Snooze conversation'}).getByRole('button',{name:'Tomorrow at 9:00'}).click();
  await expect(toast(page)).toContainText('Snoozed until tomorrow, 9:00 AM');
  await expect.poll(()=>rowsIn(page,'finished')).not.toContain(title);
  await toast(page).getByRole('button',{name:'Undo'}).click();
 };
 await expect.poll(()=>rowsIn(page,'finished')).toEqual(['Pricing page','Newsletter']);
 await snoozed('Newsletter');
 await expect.poll(()=>rowsIn(page,'finished')).toEqual(['Pricing page','Newsletter']);
 await expect(row(page,'Newsletter').getByRole('link')).toHaveClass(/is-unread/);
 // Read, snoozed, and back two minutes ago by its time: it stands first, and unread for that alone.
 await laneRunAsync(`update public.conversations set read_at=now()-interval '10 minutes',snoozed_at=now()-interval '9 minutes',snoozed_until=now()-interval '2 minutes' where id='${ids['Newsletter']}'`);
 await page.reload(); await openNavigation(page);
 await expect.poll(()=>rowsIn(page,'finished'),{timeout:20000}).toEqual(['Newsletter','Pricing page']);
 await snoozed('Newsletter');
 await expect.poll(()=>rowsIn(page,'finished')).toEqual(['Newsletter','Pricing page']);
 await page.reload(); await openNavigation(page);
 await expect.poll(()=>rowsIn(page,'finished'),{timeout:20000}).toEqual(['Newsletter','Pricing page']);
});

test('resting on a row opens the whole of it beside the panel, from the list\'s own read, and leaving, Escape and scrolling close it',async({page})=>{
 await open(page);
 // The page of the row pointed at is prepared, as through the server's door: that is no read of the card's.
 const asked:string[]=[]; page.on('request',request=>{ const path=new URL(request.url()).pathname; if(/^\/api\/(?!sidebar$)/.test(path)&&!request.headers()[readAheadHeader]) asked.push(path); });
 const focused=()=>page.evaluate(()=>document.activeElement?.outerHTML.slice(0,80));
 const before=await focused(); asked.length=0;
 await row(page,long).hover();
 await expect(card(page)).toBeVisible();
 await expect(card(page).locator('.thread-facts__t')).toHaveText(long);
 await expect(card(page).locator('.thread-facts__who')).toHaveText('Growth Manager');
 await expect(card(page).locator('.thread-end')).toHaveText(/^Waiting on you · 1\dm$/);
 await expect(card(page).locator('.thread-facts__last')).toHaveText('Three are ready. Which one first?');
 const [panel,box]=[(await page.locator('#sidebar').boundingBox())!,(await card(page).boundingBox())!];
 expect(box.x,'beside the panel').toBeGreaterThanOrEqual(panel.x+panel.width);
 expect(await focused(),'the focus stays').toBe(before);
 expect(asked.filter(path=>/conversation|session|word/.test(path)),'no read of its own').toEqual([]);
 await shot(page,'card');
 // The next row's takes its place, and Escape closes it with the pointer still there.
 await row(page,'Spring plan').hover();
 await expect(card(page).locator('.thread-facts__t')).toHaveText('Spring plan');
 await page.keyboard.press('Escape');
 await expect(card(page)).toHaveCount(0);
 await row(page,'Price list').hover();
 await expect(card(page).locator('.thread-facts__t')).toHaveText('Price list');
 await page.mouse.move(900,20);
 await expect(card(page)).toHaveCount(0);
 await page.setViewportSize({width:1280,height:500});
 await row(page,'Price list').hover();
 await expect(card(page)).toBeVisible();
 await page.mouse.wheel(0,40);
 await expect(card(page).filter({hasText:'Price list'})).toHaveCount(0);
});

test('by the keyboard the card shows for the row in focus, and its last words are its description',async({page})=>{
 await open(page);
 await page.mouse.move(900,20);
 await list(page).getByRole('button',{name:'Waiting on you 1'}).focus();
 await page.keyboard.press('Tab');
 const link=row(page,long).getByRole('link');
 await expect(link).toBeFocused();
 await expect(card(page).locator('.thread-facts__t')).toHaveText(long);
 await expect(link).toHaveAccessibleName(new RegExp(`^${long} ?, Growth Manager ?, Waiting on you, 1\\dm$`));
 await expect(link).toHaveAccessibleDescription('Three are ready. Which one first?');
 await shot(page,'card-keyboard');
 await page.keyboard.press('Escape');
 await expect(card(page)).toHaveCount(0);
 await expect(link).toBeFocused();
});

test('another person\'s Conversation has no Done under Everyone',async({page})=>{
 await laneRunAsync(`insert into public.sidebar_views(person_id,company_id,view,revision) values ('${omar}','${company}','{"conversations":{"everyone":true}}',1)
  on conflict (person_id,company_id) do update set view=excluded.view,revision=public.sidebar_views.revision+1`);
 await open(page);
 const hers=row(page,'Invoice wording');
 await expect(hers).toBeVisible({timeout:20000});
 await hers.hover();
 await expect(hers.getByRole('button',{name:'More: Invoice wording'})).toBeVisible();
 await expect(hers.getByRole('button',{name:'Done'})).toHaveCount(0);
 await hers.click({button:'right'});
 await expect(page.getByRole('menuitem',{name:'Labels…'})).toBeVisible();
 await expect(page.getByRole('menuitem',{name:'Done'})).toHaveCount(0);
 await laneRunAsync(`delete from public.sidebar_views where person_id='${omar}'`);
});

test('on a phone the row\'s button opens a sheet with the same facts and acts, 44 px each, and Done there can be undone',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await open(page);
 const more=(title:string)=>row(page,title).getByRole('button',{name:`More: ${title}`});
 await more(long).click();
 const opened=page.getByRole('dialog',{name:long});
 await expect(opened).toBeVisible();
 await expect(opened).toContainText('Growth Manager');
 await expect(opened.locator('.thread-end')).toHaveText(/^Waiting on you · 1\dm$/);
 await expect(opened).toContainText('Three are ready. Which one first?');
 const acts=opened.getByRole('button');
 expect((await acts.evaluateAll(all=>all.map(one=>one.querySelector('.menu__t')?.firstChild?.textContent??one.getAttribute('aria-label'))))).toEqual(
  ['Close','Done','Pin','Mark as unread','Snooze…','Labels…','Rename','Open in a new tab','Copy link']);
 const sizes=async(all:Locator)=>all.evaluateAll(each=>each.map(one=>{ const box=one.getBoundingClientRect(); return Math.min(box.width,box.height); }));
 expect(Math.min(...await sizes(acts))).toBeGreaterThanOrEqual(44);
 await expect(page.locator('.sidebar.is-open')).toHaveCount(0);
 await shot(page,'sheet');
 // A press above it closes it too.
 await page.mouse.click(195,20);
 await expect(sheet(page)).toHaveCount(0);
 await more(long).click();
 await expect(opened).toBeVisible();
 // The phone's Back closes the sheet to the list it came from, with the focus on its button.
 await page.goBack();
 await expect(sheet(page)).toHaveCount(0);
 await expect(page.locator('.sidebar.is-open')).toHaveCount(1);
 await expect(more(long)).toBeFocused();
 await more('Budget split').click();
 await sheet(page).getByRole('button',{name:'Done',exact:true}).click();
 await expect(sheet(page)).toHaveCount(0);
 await expect(page.locator('.sidebar.is-open')).toHaveCount(1);
 await expect.poll(()=>rowsIn(page,'pinned')).toEqual(['Spring plan','Price list']);
 await shot(page,'phone-undo');
 await toast(page).getByRole('button',{name:'Undo'}).click();
 await expect.poll(()=>rowsIn(page,'pinned')).toEqual(['Spring plan','Budget split','Price list']);
 // An act with a window of its own opens it over the list.
 await more('Budget split').click();
 await sheet(page).getByRole('button',{name:'Snooze…'}).click();
 await expect(page.getByRole('dialog',{name:'Snooze conversation'})).toBeVisible();
 await expect(sheet(page)).toHaveCount(0);
});
