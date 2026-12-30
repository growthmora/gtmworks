import { mkdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { laneHermes } from './lane-hermes';
import { moveServerClockOn } from './server-time';
import { openNavigation, signIn } from './sign-in';

// #4434: the side panel opens on who waits. A Conversation whose Agent ended with a question stands in Waiting on you, above
// Pinned, until it is answered, Done or snoozed; reading it leaves it there. So does one whose answer never came, until it is opened (#5385). Each other group has its place and its count,
// the quiet ones start short or folded, and on a phone the closed menu's button says how many wait.
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001', mona='20000000-0000-0000-0000-000000000002';
const lead=randomUUID(), cd=randomUUID();
const profiles={[lead]:`co-${company.replaceAll('-','')}`,[cd]:`ag-${cd.replaceAll('-','')}`};
type Fake=Awaited<ReturnType<typeof laneHermes>>;
let fake:Fake;
const ids:Record<string,string>={};
type Made={title:string,says:string,minutes:number,agent?:string,read?:boolean,pinned?:boolean,person?:string};
async function made({title,says,minutes,agent=lead,read=true,pinned=false,person=omar}:Made) {
 const id=randomUUID(), session=`session-${id}`, at=Math.floor(Date.now()/1000)-minutes*60;
 fake.settings.sessions.set(session,{profile:profiles[agent],messages:[{role:'user',content:`About ${title}`,timestamp:at-60},{role:'assistant',content:says,timestamp:at}]});
 fake.settings.sessionTitles.set(`${profiles[agent]}:${session}`,title);
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,created_at,last_message_at,read_at,pinned_at)
  values ('${id}','${company}','${person}','${agent}','${agent===lead?'Growth Manager':'Creative Director'}','${session}',now()-interval '${minutes+2} minutes',now()-interval '${minutes+2} minutes',${read?'now()':'null'},${pinned?'now()':'null'})`);
 ids[title]=id;
}
const sessionOf=(title:string)=>fake.settings.sessions.get(`session-${ids[title]}`)!;
const said=(title:string,...messages:{role:string,content:string,timestamp:number}[])=>sessionOf(title).messages.push(...messages);
const day=24*60;
test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 for(const profile of Object.values(profiles)) fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 fake.settings.chat.projects.clear();
 await laneRunAsync(`do $$ begin
  delete from public.conversations where company_id='${company}';
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Growth Manager',true,'${profiles[lead]}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profiles[lead]}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.agent_profiles(agent_id,company_id,tools_confirmed) values ('${cd}','${company}',true);
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${cd}','${company}','${randomUUID()}','Creative Director',false,'${profiles[cd]}');
  update public.people set language='en' where id in ('${omar}','${mona}');
  update public.people set name='Mona' where id='${mona}';
 end $$;`);
 for(const one of [
  {title:'Three ad angles',says:'Three are ready. **Which one first?**',minutes:12,agent:cd},
  {title:'إعلانات العيد',says:'أبدأ بأنهي إعلان؟',minutes:30},
  {title:'Budget split',says:'May I move the search budget?\n\nNO_REPLY',minutes:41,pinned:true},
  {title:'Spring plan',says:'Week 3 moved.',minutes:90,pinned:true},
  {title:'Pricing page',says:'Five headlines are ready.',minutes:8,read:false,agent:cd},
  ...Array.from({length:7},(_,n)=>({title:`Recent ${n+1}`,says:'Done.',minutes:day+n*60})),
  {title:'Newsletter',says:'Shall I send it?',minutes:9*day},
  {title:'Contacts',says:'Cleaned.',minutes:12*day},
  {title:'Invoice wording',says:'Should the late fee be first?',minutes:26,person:mona},
 ] as Made[]) await made(one);
 // #4679: the Engine's sign that the Agent has nothing to say is no last word. After Budget split's question it hides none of it;
 // Newsletter's question was answered, and the Agent only reacted.
 const then=Math.floor(Date.now()/1000)-9*day*60;
 said('Newsletter',{role:'user',content:'Yes, thanks',timestamp:then+1},{role:'assistant',content:'NO_REPLY',timestamp:then+2});
});
test.afterAll(async()=>{ await fake?.close(); });

const list=(page:Page)=>page.locator('#sb-recent');
const heads=(page:Page)=>list(page).locator('.thread-head').allInnerTexts().then(all=>all.map(one=>one.replace(/\s+/g,' ').trim()));
const rowsIn=(page:Page,group:string)=>list(page).locator(`[data-group="${group}"] .thread-item__txt > .od-truncate`).allTextContents();
const row=(page:Page,title:string)=>list(page).locator('.thread-row').filter({hasText:title});
const shot=async(page:Page,name:string)=>{ await mkdir('test-results/screenshots/sidebar-waiting',{recursive:true}); await page.screenshot({path:`test-results/screenshots/sidebar-waiting/${name}.png`,scale:'device'}); };
async function open(page:Page,path='/c/rs-learning/home') {
 await signIn(page,'omar@example.com',path);
 await openNavigation(page);
 await expect(row(page,'Three ad angles')).toBeVisible({timeout:20000});
}
// The pointer off the list, so its rows take their places.
const leave=(page:Page)=>page.mouse.move(700,20);

test('who waits comes first, a question in English or Arabic included, then Pinned, Finished, Recent and Older, each with its count and fold',async({page})=>{
 await open(page);
 await expect.poll(()=>heads(page),{timeout:20000}).toEqual(['Waiting on you 3','Pinned 1','Finished 1','Recent 7','Older 2']);
 expect(await rowsIn(page,'waiting')).toEqual(['Three ad angles','إعلانات العيد','Budget split']);
 await expect(row(page,'Three ad angles').getByRole('link')).toHaveAccessibleName(/^Three ad angles ?, Creative Director ?, Waiting on you, 1\dm$/);
 await expect(row(page,'Budget split').locator('[data-icon="pin"]')).toBeVisible();
 expect(await rowsIn(page,'pinned')).toEqual(['Spring plan']);
 // Recent shows five, then ten more a press; Older starts folded.
 expect(await rowsIn(page,'recent')).toEqual(['Recent 1','Recent 2','Recent 3','Recent 4','Recent 5']);
 await list(page).getByRole('button',{name:'Show more'}).focus();
 await page.keyboard.press('Enter');
 await expect.poll(()=>rowsIn(page,'recent')).toHaveLength(7);
 await expect(row(page,'Recent 6').getByRole('link')).toBeFocused();
 await expect(list(page).getByRole('button',{name:'Show more'})).toHaveCount(0);
 const older=list(page).getByRole('button',{name:'Older 2'});
 await expect(older).toHaveAttribute('aria-expanded','false');
 await older.click();
 await expect.poll(()=>rowsIn(page,'older')).toEqual(['Newsletter','Contacts']);
 await shot(page,'computer');
 // The fold is the person's own and stays, once the server has it.
 await list(page).getByRole('button',{name:'Pinned 1'}).click();
 await expect.poll(()=>rowsIn(page,'pinned')).toEqual([]);
 await expect.poll(async()=>(await laneRowsAsync<{folded:string[]}>(`select view#>'{conversations,folded}' as folded from public.sidebar_views where person_id='${omar}' and company_id='${company}'`))[0]?.folded).toEqual(['open:status:older','status:pinned']);
 await page.reload(); await openNavigation(page);
 await expect(list(page).getByRole('button',{name:'Older 2'})).toHaveAttribute('aria-expanded','true',{timeout:20000});
 await expect(list(page).getByRole('button',{name:'Pinned 1'})).toHaveAttribute('aria-expanded','false');
 await list(page).getByRole('button',{name:'Pinned 1'}).click();
});

test('opening one that waits leaves it there; answering, Done and Snooze take it out',async({page})=>{
 test.setTimeout(120000);
 await open(page);
 await row(page,'Three ad angles').getByRole('link').click();
 await expect(page).toHaveURL(new RegExp(`/conversations/${ids['Three ad angles']}$`));
 await expect(page.locator('.msg[data-author=agent]')).toContainText('Which one first?',{timeout:20000});
 await page.reload();
 await expect.poll(()=>rowsIn(page,'waiting'),{timeout:20000}).toEqual(['Three ad angles','إعلانات العيد','Budget split']);
 // Answered: it is worked on while the Turn is open, and is read once its reply lands in the open page.
 const box=page.getByLabel('Message',{exact:true});
 await box.fill('DELAY 30\nREPLY The second it is.');
 await box.press('Enter');
 await expect.poll(()=>rowsIn(page,'working'),{timeout:20000}).toEqual(['Three ad angles']);
 expect(await rowsIn(page,'waiting')).toEqual(['إعلانات العيد','Budget split']);
 const live=([...fake.settings.chat.live.values()] as {live:string,stored:string}[]).find(one=>one.stored===`session-${ids['Three ad angles']}`)!;
 fake.settings.chat.release(live.live);
 await expect.poll(()=>rowsIn(page,'recent'),{timeout:30000}).toContain('Three ad angles');
 expect(await rowsIn(page,'waiting')).toEqual(['إعلانات العيد','Budget split']);
 // A reply that asks again waits again.
 await box.fill('REPLY Shall I draw it now?');
 await box.press('Enter');
 await expect.poll(()=>rowsIn(page,'waiting'),{timeout:30000}).toContain('Three ad angles');
 // Done archives it.
 await row(page,'إعلانات العيد').hover();
 await row(page,'إعلانات العيد').getByRole('button',{name:'Done',exact:true}).click();
 await expect(row(page,'إعلانات العيد')).toHaveCount(0,{timeout:20000});
 // Snoozed, it waits for its time under Snoozed, at once though the pointer is on the list.
 await row(page,'Budget split').click({button:'right'});
 await page.getByRole('menuitem',{name:'Snooze…'}).click();
 await page.getByRole('dialog',{name:'Snooze conversation'}).getByRole('button',{name:'Tomorrow at 9:00'}).click();
 await expect(list(page).getByRole('button',{name:'Snoozed 1'})).toHaveAttribute('aria-expanded','false',{timeout:20000});
 expect((await heads(page)).at(-1)).toBe('Snoozed 1');
 await expect.poll(()=>rowsIn(page,'waiting')).toEqual(['Three ad angles']);
 await list(page).getByRole('button',{name:'Snoozed 1'}).click();
 await expect(row(page,'Budget split').getByRole('link')).toHaveAccessibleName(/^Budget split ?, Growth Manager ?, Tomorrow, 9:00 AM$/);
});

test('the rows keep their places while the pointer is on the list, and settle when it leaves',async({page})=>{
 await open(page);
 await leave(page);
 await expect.poll(()=>rowsIn(page,'finished'),{timeout:20000}).toEqual(['Pricing page']);
 await row(page,'Pricing page').hover();
 // Its Agent asks something, as a Turn on another device would leave it.
 said('Pricing page',{role:'user',content:'And?',timestamp:Date.now()/1000-5},{role:'assistant',content:'Shall I publish it?',timestamp:Date.now()/1000});
 await expect(row(page,'Pricing page').getByRole('link')).toHaveAccessibleName(/Waiting on you/,{timeout:30000});
 expect(await rowsIn(page,'finished')).toEqual(['Pricing page']);
 await leave(page);
 await expect.poll(()=>rowsIn(page,'waiting')).toContain('Pricing page');
 expect((await heads(page))[0]).toBe('Waiting on you 2');
});

test('what a Conversation ended with is asked only for the reader\'s own, never while nothing was written, and a failed read loses no row',async({page})=>{
 await open(page);
 await leave(page);
 const asks=()=>fake.settings.sessionWordAsks ;
 await expect.poll(()=>rowsIn(page,'waiting').then(rows=>rows.sort()),{timeout:20000}).toEqual(['Pricing page','Three ad angles']);
 const mine=new Set(Object.entries(ids).filter(([title])=>title!=='Invoice wording').map(([,id])=>`session-${id}`));
 expect(asks().flatMap(ask=>ask.sessions).filter(session=>!mine.has(session)),'no session of another person\'s').toEqual([]);
 // Nothing is written: the list's own reads go on, and none of them asks. Twice the list goes stale: the page's next poll
 // reads it again and the one after is drawn from that read. The page's polls are counted, not the Engine's reads, as the
 // worker asks the Engine the same every 5 seconds. The write below is noticed only because a poll reads the list.
 const asked=asks().length;
 for(let read=0;read<2;read++) {
  await moveServerClockOn(16000);
  for(let poll=0;poll<2;poll++) {
   const request=await page.waitForRequest(one=>new URL(one.url()).pathname==='/api/sidebar',{timeout:20000});
   expect((await request.response())?.ok()).toBe(true);
  }
 }
 expect(asks().length).toBe(asked);
 // The read fails after a write: every row stays, and what was known to wait still does.
 fake.settings.pluginWordsFail=true;
 try {
  const held=async()=>(await heads(page)).reduce((sum,head)=>sum+Number(head.split(' ').at(-1)),0);
  const before=await held();
  said('Recent 1',{role:'assistant',content:'And this?',timestamp:Date.now()/1000});
  await moveServerClockOn(16000);
  await expect.poll(()=>asks().length,{timeout:30000}).toBeGreaterThan(asked);
  await page.reload(); await openNavigation(page);
  await expect.poll(()=>rowsIn(page,'waiting').then(rows=>rows.sort()),{timeout:20000}).toEqual(['Pricing page','Three ad angles']);
  expect(await held()).toBe(before);
 } finally { fake.settings.pluginWordsFail=false; sessionOf('Recent 1').messages.pop(); }
});

test('one in a project also stands in Waiting on you while it waits',async({page})=>{
 await open(page);
 const work=`/opt/data/work/${profiles[cd]}`;
 fake.settings.files.set(work,[{name:'launch',isFolder:true}]); fake.settings.files.set(`${work}/launch`,[]);
 const answer=await page.request.post('/api/projects',{data:{company,agent:cd,act:'make',folder:'launch'}});
 expect(answer.ok()).toBe(true);
 const project=(await answer.json() as {project:string}).project;
 const placed=fake.settings.chat.projects.get(profiles[cd])?.list.find((one:{id:string})=>one.id===project);
 // The session works in the project's folder, which is how the Engine says it is the project's.
 Object.assign(sessionOf('Pricing page'),{cwd:placed.primary_path});
 await page.reload(); await openNavigation(page);
 const head=page.locator('.prj-row').filter({hasText:'launch'});
 await expect(head.getByRole('button',{name:/^launch, 1 conversation/i})).toBeVisible({timeout:30000});
 await leave(page);
 await expect.poll(()=>rowsIn(page,'waiting').then(rows=>rows.sort()),{timeout:20000}).toEqual(['Pricing page','Three ad angles']);
 // Snoozed, it is under its project alone, as any snoozed one there is.
 await laneRunAsync(`update public.conversations set snoozed_until=now()+interval '1 day',snoozed_at=now() where id='${ids['Pricing page']}'`);
 await expect.poll(()=>rowsIn(page,'waiting'),{timeout:20000}).toEqual(['Three ad angles']);
 await expect(list(page).getByRole('button',{name:'Snoozed 1'})).toBeVisible();
 await laneRunAsync(`update public.conversations set snoozed_until=null,snoozed_at=null where id='${ids['Pricing page']}'`);
 await expect.poll(()=>rowsIn(page,'waiting').then(rows=>rows.sort()),{timeout:20000}).toEqual(['Pricing page','Three ad angles']);
});

test('under Everyone another person\'s waiting Conversation stands in Recent and says whom it waits on, in the quiet colour',async({page})=>{
 await open(page);
 await list(page).getByRole('button',{name:'View options for Conversations'}).click();
 await page.getByRole('menuitemcheckbox',{name:'Everyone'}).click();
 await page.keyboard.press('Escape');
 await leave(page);
 await expect.poll(()=>rowsIn(page,'recent'),{timeout:20000}).toContain('Invoice wording');
 const hers=row(page,'Invoice wording');
 await expect(hers.locator('.thread-end')).toHaveText('Waiting on Mona',{timeout:20000});
 const colour=(title:string)=>row(page,title).locator('.thread-end').evaluate(element=>getComputedStyle(element).color);
 expect(await colour('Invoice wording')).toBe(await colour('Spring plan'));
 expect(await colour('Invoice wording')).not.toBe(await colour('Three ad angles'));
 expect((await heads(page))[0]).toBe('Waiting on you 2');
 await shot(page,'everyone');
});

test('on a phone the closed menu\'s button says how many wait, a dot when something only finished, and nothing after',async({page})=>{
 test.setTimeout(120000);
 await page.setViewportSize({width:390,height:844});
 // The list is filtered to another person: what waits on the reader is counted all the same.
 const people=(chosen:string[])=>laneRunAsync(`update public.sidebar_views set view=jsonb_set(view,'{conversations}',(view->'conversations')||'{"everyone":false,"people":${JSON.stringify(chosen)}}'),revision=revision+1 where person_id='${omar}'`);
 await people([mona]);
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 const menu=page.locator('.mobile-menu');
 await expect(menu).toHaveAccessibleName('Open menu, 2 waiting on you',{timeout:20000});
 await expect(menu.locator('.mobile-menu__count')).toHaveText('2');
 await shot(page,'phone-closed');
 await people([]);
 await page.reload();
 await menu.click();
 await expect(row(page,'Three ad angles')).toBeVisible();
 await expect(row(page,'Three ad angles').locator('.thread-end')).toBeVisible();
 await expect(row(page,'Three ad angles').locator('.thread-item--two')).toHaveCSS('height','56px');
 await row(page,'Three ad angles').scrollIntoViewIfNeeded();
 await shot(page,'phone');
 // Everything that waits is answered elsewhere, and only one of the two replies is unread.
 for(const title of ['Three ad angles','Pricing page']) said(title,{role:'user',content:'Yes',timestamp:Date.now()/1000},{role:'assistant',content:'It is done.',timestamp:Date.now()/1000+1});
 await laneRunAsync(`update public.conversations set read_at=now()+interval '1 day' where id='${ids['Three ad angles']}'`);
 await page.reload();
 await expect(menu).toHaveAccessibleName('Open menu, 1 finished',{timeout:40000});
 await expect(menu.locator('.mobile-menu__dot')).toBeVisible();
 await expect(menu.locator('.mobile-menu__count')).toHaveCount(0);
 await laneRunAsync(`update public.conversations set read_at=now()+interval '1 day' where id='${ids['Pricing page']}'`);
 await expect(menu).toHaveAccessibleName('Open menu',{timeout:30000});
 await expect(menu.locator('.mobile-menu__dot')).toHaveCount(0);
});

test('an opened question is found however many are newer, and neither an archived one nor another person\'s old one is listed',async({page})=>{
 // Never asked of before: what the server holds of these sessions starts empty.
 for(let n=1;n<=21;n++) await made({title:`Newer ${n}`,says:'Done.',minutes:n});
 await made({title:'Old question',says:'Shall I close the campaign?',minutes:20*day});
 await made({title:'Archived question',says:'Shall I start?',minutes:3,agent:cd});
 fake.settings.archivedSessions.add(`${profiles[cd]}:session-${ids['Archived question']}`);
 await made({title:'Her old question',says:'Shall I send it?',minutes:20*day,person:mona});
 await laneRunAsync(`update public.sidebar_views set view=jsonb_set(view,'{conversations,everyone}','true'),revision=revision+1 where person_id='${omar}'`);
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 await openNavigation(page);
 await expect.poll(()=>rowsIn(page,'waiting'),{timeout:30000}).toEqual(['Old question']);
 await expect(row(page,'Archived question')).toHaveCount(0);
 // Under Everyone too, hers is older than the twenty newest and brings no row.
 await expect(row(page,'Newer 1').first()).toBeVisible();
 expect(fake.settings.sessionWordAsks.flatMap(ask=>ask.sessions)).not.toContain(`session-${ids['Her old question']}`);
 await expect(row(page,'Her old question')).toHaveCount(0);
});

test('an answer that failed while its person was on another page says No reply on its row and its tab, not Finished, until it is opened',async({page})=>{
 await laneRunAsync(`delete from public.conversations where company_id='${company}'; update public.sidebar_views set view=jsonb_set(view,'{conversations,everyone}','false'),revision=revision+1 where person_id='${omar}'`);
 await made({title:'Launch budget',says:'Forty for search.',minutes:5}); await made({title:'Opening hours',says:'Nine to five.',minutes:50});
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${ids['Launch budget']}`);
 const box=page.getByLabel('Message',{exact:true});
 await box.fill('DELAY 30\nERROR billing The account has no credit left.');
 await box.press('Enter');
 await expect.poll(()=>rowsIn(page,'working'),{timeout:20000}).toEqual(['Launch budget']);
 // The read made as it is left reaches the server only after the answer failed: it must not take that with it (#5387).
 let failed=()=>{}; const once=new Promise<void>(done=>{ failed=done; });
 await page.route('**/api/conversation-read',async route=>{ await once; await route.continue(); });
 const read=page.waitForResponse('**/api/conversation-read');
 await row(page,'Opening hours').getByRole('link').click();
 await expect(page).toHaveURL(new RegExp(`/conversations/${ids['Opening hours']}$`));
 await leave(page);
 const live=([...fake.settings.chat.live.values()] as {live:string,stored:string}[]).find(one=>one.stored===`session-${ids['Launch budget']}`)!;
 fake.settings.chat.release(live.live);
 await expect.poll(()=>([...fake.settings.chat.live.values()] as {live:string,running?:boolean}[]).some(one=>one.live===live.live&&one.running)).toBe(false);
 failed(); await read;
 await expect.poll(()=>rowsIn(page,'waiting'),{timeout:30000}).toEqual(['Launch budget']);
 await expect(row(page,'Launch budget').locator('.thread-end')).toHaveText('No reply');
 const tab=page.locator('.chat-tab').filter({hasText:'Launch budget'});
 await expect(tab.locator('.thread-end')).toHaveAttribute('title','No reply');
 await shot(page,'no-reply');
 // Opened, it is seen: why it failed and Try again stand in the chat itself.
 await row(page,'Launch budget').getByRole('link').click();
 await expect(page.getByRole('button',{name:'Try again'})).toBeVisible({timeout:20000});
 await leave(page);
 await expect.poll(()=>rowsIn(page,'recent'),{timeout:20000}).toEqual(['Launch budget','Opening hours']);
 await expect(tab.locator('.thread-end')).toHaveCount(0);
});
