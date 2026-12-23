import { test, expect, type Page, laneRowsAsync, laneRunAsync } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { holdManaged } from './hold-managed';
import { signIn } from './sign-in';
import { moveServerClockOn } from './server-time';

const company='10000000-0000-0000-0000-000000000001';
const owner='20000000-0000-0000-0000-000000000001';

// Nour on a profile of the lane's fake Hermes, the install's one Hermes (#342).
// Nour runs on an Engine profile of its own, as an Agent the Company made does (its archived mark is written there, #881).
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
async function ownerSignIn(page:Page,path:string) {
 await laneRunAsync(`update public.people set language='en' where id='${owner}'`);
 await signIn(page,'omar@example.com',path);
}
// The Owner's Conversations with Nour, each its own Engine session (#883), one an hour apart, the last written newest.
async function conversations(fake:Awaited<ReturnType<typeof laneHermes>>,nour:{id:string,profile:string},titles:string[]) {
 const now=Math.floor(Date.now()/1000);
 const made:{id:string,mark:string}[]=[];
 for(const [index,title] of titles.entries()) {
  const id=randomUUID(); const session=`gtmworks-${id}`; const at=now-(titles.length-index)*3600;
  fake.settings.sessions.set(session,{profile:nour.profile,messages:[{role:'user',content:title,timestamp:at},{role:'assistant',content:`Done: ${title}`,timestamp:at+1}]});
  await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${id}','${company}','${owner}','${nour.id}','Nour','${session}')`);
  made.push({id,mark:`${nour.profile}:${session}`});
 }
 return made;
}
test.use({actionTimeout:15000});

test('A person archives their Conversation from its head while its Agent replies: one confirmation names what stops, Undo brings it back, and writing in it brings it back too; the archive is the own mark of its Engine session, and nothing is archived while the Engine does not answer, which the person is told',async({page})=>{
 test.setTimeout(150000);
 const fake=await laneHermes();
 const nour=await attachNour();
 fake.settings.profiles.set(nour.profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 let sessionList:ReturnType<typeof holdManaged>|undefined;
 try {
  await ownerSignIn(page,`/c/rs-learning/chat/${nour.id}`);
  const title=`Plan the launch ${Date.now()}`;
  // The Engine's list of sessions answers late, as on a loaded runner (#1228): the chat opens before any read holds its
  // new session, so the page draws it by its Agent's name until the sidebar's poll reads the session's title.
  // The lists read it through gtmworks's plugin since #4302 (readNewestSessions, lib/engine/sessions.mjs).
  sessionList=holdManaged(fake,(method,path)=>method==='GET'&&/^\/api\/plugins\/gtmworks\/session-list(\?|$)/.test(path));
  await page.getByLabel('Message',{exact:true}).fill(title);
  await page.getByRole('button',{name:'Send',exact:true}).click();
  await expect(page).toHaveURL(/\/c\/rs-learning\/conversations\/[0-9a-f-]{36}$/);
  await expect(page.locator('.chat .head-pill__title')).toHaveText('Nour');
  const lists=sessionList; await expect.poll(()=>lists.held(),{message:'the lists\' read of the sessions is the one held'}).toBeGreaterThan(0);
  sessionList.release();
  const conversation=page.url().split('/').pop()!;
  // Its first reply is on the Engine's session (the fake Engine's own words for a message with no `REPLY` line); the next
  // message is a Turn the fake Engine holds at its first model call (`DELAY`), so Nour works on it (#1511).
  await expect(page.locator('.msg[data-author=agent]:not([data-live])').filter({hasText:`Reply to: ${title}`})).toBeVisible({timeout:20000});
  const session=String((await laneRowsAsync(`select hermes_session_id from public.conversations where id='${conversation}'`))[0].hermes_session_id);
  const running=()=>([...fake.settings.chat.live.values()] as {stored:string,running:boolean}[]).some(chat=>chat.stored===session&&chat.running);
  await page.getByLabel('Message',{exact:true}).fill('And the budget\nDELAY 30\nREPLY Budgeted.');
  await page.getByRole('button',{name:'Send',exact:true}).click();
  await expect.poll(running,{timeout:20000}).toBe(true);
  const recent=page.locator('#sb-recent .thread-row').filter({hasText:title});
  // A sidebar poll that read the Agent's sessions before the Engine held the new one draws it from its row, by its
  // Agent's name, until the list's next read: a read is fresh for 15 s and the poll asks every 5 s
  // (lib/conversation-list.ts, app/sidebar-live.tsx). On a loaded runner that read can land in that gap.
  await expect(recent).toHaveCount(1,{timeout:25000});
  // The chat's head, and what its menu archives, name it as the sidebar does from then on.
  await expect(page.locator('.chat .head-pill__title')).toHaveText(title);

  // The archive is the session's own archived mark (#881, #1098): while the Engine does not answer, nothing is archived,
  // nothing is kept to be carried later, and the person is told.
  fake.settings.sessionMarkStatus=503;
  const archiveFromHead=async()=>{
   await page.getByRole('button',{name:'More: this conversation'}).click();
   await page.getByRole('menuitem',{name:'Archive the conversation'}).click();
  };
  await archiveFromHead();
  const dialog=page.getByRole('dialog',{name:'Archive the conversation?'});
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.cf-row')).toHaveText([`Nour stops working on “${title}”`]);
  await dialog.getByRole('button',{name:'Cancel'}).click();
  await expect(dialog).toHaveCount(0);
  await archiveFromHead();
  await page.getByRole('dialog',{name:'Archive the conversation?'}).getByRole('button',{name:'Archive and stop'}).click();
  await expect(page.locator('.toast').filter({hasText:'The Engine didn’t answer, so nothing was archived. Try again.'})).toBeVisible();
  await expect(recent).toHaveCount(1);
  await expect(page.locator('.arc-line')).toHaveCount(0);
  expect(fake.settings.archivedSessions.has(`${nour.profile}:${session}`)).toBe(false);
  expect((await laneRowsAsync(`select archived_at from public.conversations where id='${conversation}'`))[0].archived_at,'gtmworks keeps no mark to carry once it answers').toBeNull();
  // The Turn its confirmation named goes on: archiving that did not happen stops nothing.
  expect(running()).toBe(true);

  // Once it answers, archiving marks the session at once, and gtmworks keeps no mark of its own.
  fake.settings.sessionMarkStatus=null;
  await archiveFromHead();
  await page.getByRole('dialog',{name:'Archive the conversation?'}).getByRole('button',{name:'Archive and stop'}).click();
  const toast=page.locator('.toast').filter({hasText:'Archived'});
  await expect(toast).toBeVisible();
  await expect(page.locator('.arc-line')).toHaveText('This conversation is archived. Writing in it brings it back to your recent chats.');
  await expect(recent).toHaveCount(0);
  expect(fake.settings.archivedSessions.has(`${nour.profile}:${session}`)).toBe(true);
  expect((await laneRowsAsync(`select archived_at from public.conversations where id='${conversation}'`))[0].archived_at).toBeNull();

  // Undo brings it back to the recent chats. It lasts as long as its toast (app/toast.tsx), so it is pressed before the
  // Engine is asked whether the Turn stopped.
  await toast.getByRole('button',{name:'Undo'}).click();
  await expect.poll(running,{message:'the Turn is stopped in the Engine',timeout:20000}).toBe(false);
  await expect(page.locator('.toast').filter({hasText:'Restored'})).toBeVisible();
  await expect(recent).toHaveCount(1);
  await expect(page.locator('.arc-line')).toHaveCount(0);
  expect(fake.settings.archivedSessions.has(`${nour.profile}:${session}`)).toBe(false);
  // Archived again once its Turn has stopped, so nothing is left to stop: no confirmation.
  await archiveFromHead();
  await expect(page.locator('.toast').filter({hasText:'Archived'})).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(fake.settings.archivedSessions.has(`${nour.profile}:${session}`)).toBe(true);
  expect(fake.settings.sessionMarks.every(mark=>Object.keys(mark.body).join()==='archived'),'the archived flag alone: nothing else of the session, nor the Agent\'s memory').toBe(true);

  // A message written in it brings it back, and the Engine's mark is taken off.
  await page.getByLabel('Message',{exact:true}).fill('Back to it\nREPLY Welcome back.');
  await page.getByRole('button',{name:'Send',exact:true}).click();
  await expect(page.locator('.toast').filter({hasText:'The conversation is back in your recent chats'})).toBeVisible();
  await expect(page.locator('.arc-line')).toHaveCount(0);
  await expect(recent).toHaveCount(1);
  await expect(page.locator('.msg[data-author=agent]:not([data-live])').filter({hasText:'Welcome back.'})).toBeVisible({timeout:20000});
  await expect.poll(()=>fake.settings.archivedSessions.has(`${nour.profile}:${session}`),{timeout:30000}).toBe(false);

  // A command that starts a Turn writes in it as a message does (#4217): archived again, /plan brings it back too, as the
  // page says it did.
  await page.getByRole('button',{name:'More: this conversation'}).click();
  await page.getByRole('menuitem',{name:/^Archive/}).click();
  await expect.poll(()=>fake.settings.archivedSessions.has(`${nour.profile}:${session}`),{timeout:20000}).toBe(true);
  await page.getByLabel('Message',{exact:true}).fill('/plan the next launch');
  await page.getByLabel('Message',{exact:true}).press('Enter');
  await expect.poll(()=>fake.settings.archivedSessions.has(`${nour.profile}:${session}`),{timeout:30000}).toBe(false);
 } finally {
  sessionList?.release();
  for(const chat of [...fake.settings.chat.live.values()] as {live:string}[]) fake.settings.chat.release(chat.live);
  await fake.close();
 }
});

test('A person archives several Conversations from All conversations and one from the sidebar, with Undo, is told which the Engine did not take, and restores them from Archived',async({page})=>{
 test.setTimeout(120000);
 const fake=await laneHermes();
 const nour=await attachNour();
 fake.settings.profiles.set(nour.profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 const mark=randomUUID().slice(0,6); const [june,july,august]=[`Ads for June ${mark}`,`Ads for July ${mark}`,`Ads for August ${mark}`];
 const [first,second,third]=await conversations(fake,nour,[june,july,august]);
 const archived=(...which:{mark:string}[])=>which.filter(one=>fake.settings.archivedSessions.has(one.mark)).length;
 try {
 await ownerSignIn(page,'/c/rs-learning/conversations');
 const list=page.locator('.cv-list .cv-row');
 const titled=(title:string)=>list.filter({hasText:title});
 await expect(titled(mark)).toHaveCount(3);
 const counted=async(name:'Current'|'Archived')=>Number((await page.getByRole('button',{name:new RegExp(`^${name} \\d+$`)}).getAttribute('aria-label'))!.split(' ')[1]);
 // The lists draw the Engine's last read, fresh for 15 seconds (lib/conversation-list.ts): the counts are read once a
 // read began after the test before this one changed its own Conversation's mark, past that window on the server's clock.
 // A stale read is drawn while the new one is asked for, so the first load past the window asks, and the next draws it
 // once every list read it began has its answer: the test before this one left its Conversation on a profile this test's
 // Engine does not know, which drops out of the counts only once that profile's own read is answered, however late a
 // disorderly Engine lets it go (#3814).
 const listReads=()=>fake.settings.managementRequests.filter(request=>/^\/api\/plugins\/gtmworks\/session-list\?(?=.*[?&]limit=100(&|$))/.test(String(request.path)));
 const readsBefore=listReads().length;
 await moveServerClockOn(16000); await page.reload();
 await expect.poll(()=>{ const since=listReads().slice(readsBefore); return since.length>0&&since.every(read=>read.answered); },{message:'every list read begun past the window is answered'}).toBe(true);
 await page.reload(); await expect(titled(mark)).toHaveCount(3);
 await expect.poll(async()=>(await counted('Current'))+(await counted('Archived'))).toBeGreaterThan(0);
 const count=await counted('Current'); const before=await counted('Archived');

 // Several at once: select two, archive them, then Undo.
 await page.getByRole('button',{name:'Select several conversations'}).click();
 const bar=page.getByRole('region',{name:'Selecting conversations'});
 await expect(bar.getByRole('button',{name:'Archive'})).toBeDisabled();
 await page.getByRole('checkbox',{name:`Select ${june}`}).click();
 await page.getByRole('checkbox',{name:`Select ${july}`}).click();
 await expect(bar).toContainText('2 selected');
 await bar.getByRole('button',{name:'Archive'}).click();
 const toast=page.locator('.toast').filter({hasText:'2 archived'});
 await expect(toast).toBeVisible();
 await expect(titled(mark)).toHaveCount(1);
 await expect(page.getByRole('button',{name:`Current ${count-2}`})).toBeVisible();
 await expect(page.getByRole('button',{name:`Archived ${before+2}`})).toBeVisible();
 // Each is its session's own archived mark on the Engine, read before Undo, which lasts only as long as its toast.
 expect(archived(first,second)).toBe(2);
 await toast.getByRole('button',{name:'Undo'}).click();
 await expect(page.locator('.toast').filter({hasText:'2 restored'})).toBeVisible();
 await expect(titled(mark)).toHaveCount(3);

 // Several at once with the Engine failing part of the way (#1098): the two it took are archived at once, in every list,
 // and the one it did not is named and left as it was. Nothing waits to be carried to it later.
 fake.settings.sessionMarkRefused.add(third.mark);
 await page.getByRole('button',{name:'Select several conversations'}).click();
 for(const title of [june,july,august]) await page.getByRole('checkbox',{name:`Select ${title}`}).click();
 await expect(bar).toContainText('3 selected');
 await bar.getByRole('button',{name:'Archive'}).click();
 const partly=page.locator('.toast').filter({hasText:`2 archived. Not archived: ${august}. The Engine didn’t take the change.`});
 await expect(partly).toBeVisible();
 await expect(titled(mark)).toHaveCount(1);
 await expect(titled(august)).toHaveCount(1);
 await expect(page.locator('#sb-recent .thread-row').filter({hasText:august})).toHaveCount(1);
 expect(archived(first,second)).toBe(2);
 expect(archived(third)).toBe(0);
 fake.settings.sessionMarkRefused.clear();
 // Undo lasts as long as its toast, so the database is read after it is pressed (docs/testing.md, #746).
 await partly.getByRole('button',{name:'Undo'}).click();
 await expect(page.locator('.toast').filter({hasText:'2 restored'})).toBeVisible();
 await expect(titled(mark)).toHaveCount(3);
 expect(archived(first,second,third)).toBe(0);
 expect((await laneRowsAsync(`select count(*)::int as kept from public.conversations where id in ('${first.id}','${second.id}','${third.id}') and archived_at is not null`))[0].kept,'gtmworks keeps no mark of its own').toBe(0);
 expect((await laneRowsAsync(`select count(*)::int as logged from public.conversation_archives where conversation_id in ('${first.id}','${second.id}','${third.id}') and action='archived' and actor_id='${owner}'`))[0].logged,
  'the Activity log names who archived the two the Engine took, and not the third').toBe(4);
 expect((await laneRowsAsync(`select count(*)::int as logged from public.conversation_archives where conversation_id in ('${first.id}','${second.id}') and action='restored' and actor_id='${owner}'`))[0].logged,
  'and who restored them').toBe(4);

 // One from its row, and one from the sidebar's menu.
 await titled(june).hover();
 await page.getByRole('button',{name:`Archive ${june}`}).click();
 await expect(page.locator('.toast').filter({hasText:'Archived'})).toBeVisible();
 await expect(titled(june)).toHaveCount(0);
 const recent=page.locator('#sb-recent .thread-row').filter({hasText:august});
 await recent.hover();
 await recent.getByRole('button',{name:`More: ${august}`}).click();
 await page.getByRole('menuitem',{name:'Done'}).click();
 await expect(page.locator('#sb-recent .thread-row').filter({hasText:august})).toHaveCount(0);
 await expect.poll(()=>archived(first,third)).toBe(2);

 // Archived holds them, newest message first; Restore brings one back, then the other.
 await page.getByRole('button',{name:/^Archived \d+$/}).click();
 await expect(page).toHaveURL(/tab=archived$/);
 await expect(list).toHaveCount(before+2);
 await expect(titled(mark).first()).toContainText(august);
 await list.first().hover();
 await page.getByRole('button',{name:`Restore ${august}`}).click();
 await expect(page.locator('.toast').filter({hasText:'Restored'})).toBeVisible();
 await expect(list).toHaveCount(before+1);
 await expect(page.locator('#sb-recent .thread-row').filter({hasText:august})).toHaveCount(1);
 await page.getByRole('button',{name:'Select several conversations'}).click();
 await page.getByRole('button',{name:'Select all shown'}).click();
 await page.getByRole('region',{name:'Selecting conversations'}).getByRole('button',{name:'Restore'}).click();
 await expect(page.getByText('No archived conversations')).toBeVisible();
 await expect.poll(()=>archived(first,second,third)).toBe(0);
 } finally { await fake.close(); }
});
