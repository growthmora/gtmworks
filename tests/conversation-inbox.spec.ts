import { test, expect, laneRowsAsync, laneRunAsync } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { openNavigation, signIn } from './sign-in';

const company='10000000-0000-0000-0000-000000000001';
const owner='20000000-0000-0000-0000-000000000001';

// Nour on a profile of the lane's fake Hermes, the install's one Hermes (#342).
async function attachNour() {
 const id=randomUUID(); const [profile,connection]=[`ag-${id.replaceAll('-','')}`,randomUUID()];
 await laneRunAsync(`do $$ begin
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','co-'||replace('${company}','-',''),true)
   on conflict (company_id) do nothing;
  insert into public.agent_profiles(agent_id,company_id,tools_confirmed) values ('${id}','${company}',true);
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${id}','${company}','${connection}','Nour',false,'${profile}');
 end $$;`);
 return {id,profile};
}
// The words of each seeded Conversation's title, before the attempt's mark.
const titled={pin:'Pinned brief',unread:'Unread note',quiet:'Quiet note',live:'Live plan'};
// The Owner's Conversations with Nour: one pinned, one unread, one read and quiet, and one the test works in.
async function seedConversations(fake:Awaited<ReturnType<typeof laneHermes>>,nour:{id:string,profile:string},mark:string) {
 const now=Math.floor(Date.now()/1000);
 const defs=[
  { key: 'pin', title: `${titled.pin} ${mark}`, hours: 4, read: true, pinned: true },
  { key: 'unread', title: `${titled.unread} ${mark}`, hours: 3, read: false, pinned: false },
  { key: 'quiet', title: `${titled.quiet} ${mark}`, hours: 2, read: true, pinned: false },
  { key: 'live', title: `${titled.live} ${mark}`, hours: 1, read: true, pinned: false },
 ];
 const made:Record<string,{id:string,session:string,title:string}>={};
 for(const d of defs) {
  const id=randomUUID(); const session=`gtmworks-${id}`; const at=now-d.hours*3600;
  fake.settings.sessions.set(session,{profile:nour.profile,messages:[{role:'user',content:d.title,timestamp:at},{role:'assistant',content:`Done: ${d.title}`,timestamp:at+1}]});
  await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,created_at,read_at,pinned_at)
   values ('${id}','${company}','${owner}','${nour.id}','Nour','${session}',now()-interval '${d.hours+1} hours',${d.read?'now()':'null'},${d.pinned?'now()':'null'})`);
  made[d.key]={id,session,title:d.title};
 }
 return made;
}
test.use({actionTimeout:15000});

test('A person groups the Conversations panel by status, Done archives a row with its confirmation and Undo, and a Turn moves its row on the next read',async({page})=>{
 test.setTimeout(180000);
 const fake=await laneHermes();
 const nour=await attachNour();
 fake.settings.profiles.set(nour.profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 const mark=randomUUID().slice(0,6);
 const made=await seedConversations(fake,nour,mark);
 const sidebar=()=>page.locator('.sidebar');
 const groups=()=>page.locator('#sb-recent .thread-group').evaluateAll(list=>list.map(one=>one.getAttribute('data-group')));
 // Every row of a group, in order, by its title. A retry on the same lane still holds the earlier attempt's Conversations,
 // this test's own titles under another mark: only those are left out, so any other row still fails the group (#3977).
 const earlier=new RegExp(`^(${Object.values(titled).join('|')}) (?!${mark}$)[0-9a-f]{6}$`);
 // A row with no title reads as null, so it fails the group too.
 const rowsOf=async(group:string)=>(await page.locator(`#sb-recent [data-group="${group}"] .thread-row`).evaluateAll(rows=>rows.map(row=>row.querySelector('.thread-item__txt > .od-truncate:first-child')?.textContent??null))).filter(title=>title===null||!earlier.test(title));
 const rowOf=(title:string)=>page.locator('#sb-recent .thread-row').filter({hasText:title});
 try {
  await laneRunAsync(`update public.people set language='en' where id='${owner}'`);
  await signIn(page,'omar@example.com','/c/rs-learning/home');
  await openNavigation(page);
  await expect(sidebar().getByRole('link',{name:made.quiet.title})).toBeVisible({timeout:20000});
  // By status is what the list opens on (#4434); chosen from the menu it is kept.
  await sidebar().getByRole('button',{name:'View options for Conversations'}).click();
  const menu=page.getByRole('menu',{name:'View options for Conversations'});
  await expect(menu.getByRole('menuitemradio',{name:'By status'})).toHaveAttribute('aria-checked','true');
  await menu.getByRole('menuitemradio',{name:'By status'}).click();
  await expect(menu.getByRole('menuitemradio',{name:'By status'})).toHaveAttribute('aria-checked','true');
  await page.keyboard.press('Escape');
  await expect.poll(async()=>(await laneRowsAsync<{view:{conversations?:{group?:string}}}>(`select view from public.sidebar_views where person_id='${owner}' and company_id='${company}'`))[0]?.view?.conversations?.group).toBe('status');
  await expect.poll(groups).toEqual(['pinned','finished','recent']);
  await expect(page.locator('#sb-recent .thread-head')).toHaveText(['Pinned 1','Finished 1','Recent 2']);
  await expect.poll(()=>rowsOf('pinned')).toEqual([made.pin.title]);
  await expect.poll(()=>rowsOf('finished')).toEqual([made.unread.title]);
  await expect.poll(()=>rowsOf('recent')).toEqual([made.live.title,made.quiet.title]);

  // Done is shown under the pointer and the keyboard's focus, named Done, reached by Tab from the row's link, and
  // offered as Done in the row's ⋯ and right-click menu. The pointer leaves the list first: the click on By status
  // left it where the menu was, which is over Quiet note once the menu closes, and Done is rightly shown there (#3977).
  await page.mouse.move(0,0);
  const quiet=rowOf(made.quiet.title);
  const quietDone=quiet.getByRole('button',{name:'Done',exact:true});
  await expect(quietDone).toHaveCount(1);
  await expect.poll(()=>quiet.locator('.thread-done').evaluate(el=>getComputedStyle(el).opacity)).toBe('0');
  await quiet.hover();
  await expect.poll(()=>quiet.locator('.thread-done').evaluate(el=>getComputedStyle(el).opacity)).toBe('1');
  await page.mouse.move(0,0);
  await quiet.getByRole('link',{name:made.quiet.title}).focus();
  await expect.poll(()=>quiet.locator('.thread-done').evaluate(el=>getComputedStyle(el).opacity)).toBe('1');
  await page.keyboard.press('Tab');
  await expect(quietDone).toBeFocused();
  await quiet.getByRole('button',{name:`More: ${made.quiet.title}`}).click();
  const dots=page.getByRole('menu',{name:`More: ${made.quiet.title}`});
  await expect(dots.getByRole('menuitem',{name:'Done'})).toBeVisible();
  await page.keyboard.press('Escape');
  await quiet.click({button:'right'});
  const right=page.getByRole('menu',{name:`More: ${made.quiet.title}`});
  await expect(right.getByRole('menuitem',{name:'Done'})).toBeVisible();
  await page.keyboard.press('Escape');

  // Done by the keyboard archives a row with nothing to stop: Archived with Undo brings it back.
  await quiet.getByRole('link',{name:made.quiet.title}).focus();
  await page.keyboard.press('Tab');
  await expect(quietDone).toBeFocused();
  await page.keyboard.press('Enter');
  const archivedQuiet=page.locator('.toast').filter({hasText:'Archived'});
  await expect(archivedQuiet).toBeVisible({timeout:20000});
  await expect(rowOf(made.quiet.title)).toHaveCount(0);
  expect(fake.settings.archivedSessions.has(`${nour.profile}:${made.quiet.session}`)).toBe(true);
  await archivedQuiet.getByRole('button',{name:'Undo'}).click();
  await expect(page.locator('.toast').filter({hasText:'Restored'})).toBeVisible({timeout:20000});
  await expect(rowOf(made.quiet.title)).toHaveCount(1,{timeout:20000});
  expect(fake.settings.archivedSessions.has(`${nour.profile}:${made.quiet.session}`)).toBe(false);

  // A Turn begins in Live plan: it moves to Working on the panel's next read, then to Waiting on you when its question
  // arrives.
  await page.goto(`/c/rs-learning/conversations/${made.live.id}`);
  const box=page.getByLabel('Message',{exact:true});
  await expect(box).toBeVisible({timeout:20000});
  await box.fill('DELAY 30\nCALL clarify {"question":"Which launch?","choices":["A","B"]}\nREPLY Launched.');
  await box.press('Enter');
  type LiveChat={stored:string,running:boolean,pending:Map<string,unknown>,live:string};
  const liveOf=()=>([...fake.settings.chat.live.values()] as LiveChat[]).find(chat=>chat.stored===made.live.session);
  await expect.poll(()=>liveOf()?.running??false,{timeout:20000}).toBe(true);
  await expect.poll(groups,{timeout:30000}).toEqual(['pinned','finished','working','recent']);
  await expect.poll(()=>rowsOf('working')).toEqual([made.live.title]);
  fake.settings.chat.release(liveOf()!.live);
  await expect.poll(()=>liveOf()?.pending.size??0,{timeout:20000}).toBe(1);
  await expect.poll(groups,{timeout:30000}).toEqual(['waiting','pinned','finished','recent']);
  await expect.poll(()=>rowsOf('waiting')).toEqual([made.live.title]);

  // Done on a row whose Turn would stop asks first naming what stops, then archives and stops it; Undo brings it back.
  const liveRow=rowOf(made.live.title);
  await liveRow.hover();
  await liveRow.getByRole('button',{name:'Done',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Archive the conversation?'});
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.cf-row')).toHaveText([`Nour stops working on “${made.live.title}”`]);
  await dialog.getByRole('button',{name:'Archive and stop'}).click();
  const archivedLive=page.locator('.toast').filter({hasText:'Archived'});
  await expect(archivedLive).toBeVisible({timeout:20000});
  await expect(rowOf(made.live.title)).toHaveCount(0);
  expect(fake.settings.archivedSessions.has(`${nour.profile}:${made.live.session}`)).toBe(true);
  await expect.poll(()=>liveOf()?.running??false,{timeout:20000}).toBe(false);
  await archivedLive.getByRole('button',{name:'Undo'}).click();
  await expect(page.locator('.toast').filter({hasText:'Restored'})).toBeVisible({timeout:20000});
  await expect(rowOf(made.live.title)).toHaveCount(1,{timeout:20000});
  expect(fake.settings.archivedSessions.has(`${nour.profile}:${made.live.session}`)).toBe(false);
 } finally {
  for(const chat of [...fake.settings.chat.live.values()] as {live:string}[]) fake.settings.chat.release(chat.live);
  await fake.close();
 }
});
