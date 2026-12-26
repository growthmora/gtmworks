import { test, expect, laneRunAsync, laneRowsAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { openNavigation, signIn } from './sign-in';

// #3904: an Administrator's Conversations panel filters by People and groups by Person. The Member writes a
// Conversation; the Administrator chooses Everyone and Group by Person, sees it under the Member with the Member's
// photo, reloads and sees the same. The panel's unread count and marks stay the Administrator's own.
const company='10000000-0000-0000-0000-000000000001';
const owner='20000000-0000-0000-0000-000000000001';
const member='20000000-0000-0000-0000-000000000003';
const profile=`co-${company.replaceAll('-','')}`;
const sidebar=(page:Page)=>page.locator('.sidebar');
const rowsIn=(page:Page,group:string)=>sidebar(page).locator(`#sb-recent [data-group="${group}"] .thread-row .od-truncate`);
const groupsShown=(page:Page)=>sidebar(page).locator('#sb-recent .thread-group').evaluateAll(list=>list.map(one=>one.getAttribute('data-group')));
async function openConversationsMenu(page:Page) {
 const button=sidebar(page).getByRole('button',{name:'View options for Conversations'});
 await button.click();
 const menu=page.getByRole('menu',{name:'View options for Conversations'});
 await expect(menu).toBeVisible();
 return menu;
}

test('an Administrator chooses Everyone and Group by Person, sees the Member\'s Conversation under the Member, and reloads to the same',async({browser})=>{
 test.setTimeout(180000);
 const fake=await laneHermes();
 let memberContext:Awaited<ReturnType<typeof browser.newContext>>|null=null;
 let adminContext:Awaited<ReturnType<typeof browser.newContext>>|null=null;
 try {
  fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  const lead=randomUUID();
  await laneRunAsync(`do $$ begin
   delete from public.conversations where company_id='${company}';
   insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}');
   insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  end $$;`);
  await laneRunAsync(`update public.people set name='Omar', photo='${owner}/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png', language='en' where id='${owner}';
   update public.people set name='Mona', photo='${member}/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.png', language='en' where id='${member}';`);
  fake.settings.chat.projects.clear();

  // The Member signs in and writes in a new Conversation.
  memberContext=await browser.newContext(); const writer=await memberContext.newPage();
  await signIn(writer,'reviewer@example.com','/c/rs-learning/home');
  await openNavigation(writer);
  await sidebar(writer).getByRole('link',{name:'New chat',exact:true}).click();
  await expect(writer.locator('.chat .empty-chat h2')).toContainText('Lead');
  const mark=`Member launch plan ${randomUUID().slice(0,6)}`;
  const sent=writer.waitForResponse(answer=>answer.url().endsWith('/api/conversation-read'),{timeout:20000});
  await writer.getByLabel('Message',{exact:true}).fill(`${mark}\nREPLY Started.`);
  await writer.getByRole('button',{name:'Send',exact:true}).click();
  await expect(writer).toHaveURL(/\/c\/rs-learning\/conversations\/[0-9a-f-]{36}$/);
  const memberChat=writer.url().split('/').pop()!;
  await expect(writer.locator('.msg[data-author=agent]')).toContainText('Started.',{timeout:20000});
  await sent;
  await memberContext.close(); memberContext=null;
  // The Member's Conversation is unread for them; the Administrator's own is read.
  await laneRunAsync(`update public.conversations set read_at=null, pinned_at=null where id='${memberChat}'`);
  const ownerSession=`session-owner-${randomUUID().slice(0,8)}`;
  await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,created_at,read_at)
   values ('${randomUUID()}','${company}','${owner}','${lead}','Lead','${ownerSession}',now()-interval '2 hours',now())`);
  fake.settings.sessions.set(ownerSession,{profile,messages:[{role:'user',content:'Omar weekly plan',timestamp:Math.floor(Date.now()/1000)-7200}]});

  // The Administrator chooses Everyone and Group by Person.
  adminContext=await browser.newContext(); const admin=await adminContext.newPage();
  await signIn(admin,'omar@example.com','/c/rs-learning/home');
  await openNavigation(admin);
  await expect(sidebar(admin).getByRole('link',{name:'Omar weekly plan'})).toBeVisible({timeout:20000});
  await expect(sidebar(admin).locator('#sb-recent')).not.toContainText(mark);
  const menu=await openConversationsMenu(admin);
  await expect(menu.getByRole('menuitemradio',{name:'By person'})).toBeVisible();
  await menu.getByRole('menuitemcheckbox',{name:'Everyone'}).click();
  await expect(menu.getByRole('menuitemcheckbox',{name:'Everyone'})).toHaveAttribute('aria-checked','true');
  await menu.getByRole('menuitemradio',{name:'By person'}).click();
  await expect(menu.getByRole('menuitemradio',{name:'By person'})).toHaveAttribute('aria-checked','true');
  await admin.keyboard.press('Escape');
  await pageReloadedToSame(admin,mark);
  // The Member's Conversation is under the Member, with their photo; the reader is first; no unread mark or count is theirs.
  await expect.poll(()=>groupsShown(admin)).toEqual([`person:${owner}`,`person:${member}`]);
  await expect(sidebar(admin).locator('#sb-recent .thread-group--person .sb-label')).toHaveText(['Omar','Mona']);
  await expect(sidebar(admin).locator('#sb-recent .thread-group--person .thread-head').nth(0).locator('img')).toHaveAttribute('src',new RegExp(`/api/profile/photo/${owner}`));
  await expect(sidebar(admin).locator('#sb-recent .thread-group--person .thread-head').nth(1).locator('img')).toHaveAttribute('src',new RegExp(`/api/profile/photo/${member}`));
  await expect(rowsIn(admin,`person:${owner}`)).toHaveText(['Omar weekly plan']);
  await expect(rowsIn(admin,`person:${member}`)).toHaveText([new RegExp(mark)]);
  // The group's head has said whose they are, so its rows do not (#4434).
  await expect(sidebar(admin).locator(`#sb-recent [data-group="person:${member}"] .thread-owner`)).toHaveCount(0);
  await expect(sidebar(admin).locator('#sb-recent .lhead .lcount')).toHaveCount(0);
  await expect(sidebar(admin).locator(`#sb-recent [data-group="person:${member}"] .is-unread`)).toHaveCount(0);
  await expect.poll(async()=>(await laneRowsAsync<{view:{conversations?:{group?:string,everyone?:boolean,people?:string[]}}}>(`select view from public.sidebar_views where person_id='${owner}' and company_id='${company}'`))[0]?.view?.conversations)
   .toMatchObject({group:'person',everyone:true,people:[]});

  // Reload: the server kept the same arrangement.
  await admin.reload(); await openNavigation(admin);
  await pageReloadedToSame(admin,mark);
  const again=await openConversationsMenu(admin);
  await expect(again.getByRole('menuitemcheckbox',{name:'Everyone'})).toHaveAttribute('aria-checked','true');
  await expect(again.getByRole('menuitemradio',{name:'By person'})).toHaveAttribute('aria-checked','true');
  await expect.poll(()=>groupsShown(admin)).toEqual([`person:${owner}`,`person:${member}`]);
  await expect(rowsIn(admin,`person:${member}`)).toHaveText([new RegExp(mark)]);
 } finally {
  await memberContext?.close().catch(()=>{});
  await adminContext?.close().catch(()=>{});
  await fake.close();
 }
});

// The sidebar lists the Administrator's own Conversation and the Member's.
async function pageReloadedToSame(page:Page,mark:string) {
 await expect(sidebar(page).getByRole('link',{name:'Omar weekly plan'})).toBeVisible({timeout:20000});
 await expect(sidebar(page).locator('#sb-recent')).toContainText(mark,{timeout:20000});
}
