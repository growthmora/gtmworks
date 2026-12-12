import { test, expect, freshSeed, laneRows } from './fresh-seed';
import type { APIRequestContext, Browser, Page } from '@playwright/test';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { execFileSync } from 'node:child_process';
import { dbContainerOf, receivingDomain, receivingSecret } from './lane.mjs';
import { settled } from './settled';
import { signIn } from './sign-in';

// #2596 (spec #2350, ADR 0045 item 5): the Plan board Inbox's "More" menu and its sources. A person has one private address
// for mailing cards into their Drawer, through the install's mail service and gtmworks's gate: a mail from their own email
// address becomes a card at the top of their Drawer alone, a mail to an ended address (the old one, once they made a new one)
// or from anyone else makes nothing. The Drawer's archived cards are listed to their owner alone and sent back by them
// alone. The empty Drawer draws its sources: email and a web page open their panel, Slack, Google Chat and the mobile app are
// links to Connect apps. First at the HTTP interface, then as a person sees it in English and in Arabic, light and dark.
const people={omar:'20000000-0000-0000-0000-000000000001',manager:'20000000-0000-0000-0000-000000000002',reviewer:'20000000-0000-0000-0000-000000000003'};
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const {en,ar}=cataloguesOf('addons/plan-board/messages');
const query=(sql:string)=>execFileSync('docker',['exec','-i',dbContainerOf(),'psql','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-qc',sql],{encoding:'utf8'});
const fill=(said:string,...values:string[])=>said.replace(/\{(\d+)\}/g,(_,index)=>values[Number(index)]??'');
const addressPattern=new RegExp(`^[a-z2-7]{24}@${receivingDomain.replaceAll('.','\\.')}$`);

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

async function signedIn(browser:Browser,email:string,path=frame,viewport={width:1400,height:900}) {
 const context=await browser.newContext({viewport});
 const page=await context.newPage();
 await signIn(page,email,path);
 return {context,page};
}
/** One call of the Add-on's API through the gate, as its page makes it. */
async function call(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 const text=await answer.text();
 return {status:answer.status(),body:text?JSON.parse(text):null};
}
/** A message as the install's mail service hands it over: whole, to the install's address, with its secret. */
async function deliver(request:APIRequestContext,to:string,{from,subject,text}:{from:string,subject:string,text:string}) {
 const raw=[`From: ${from}`,`To: ${to}`,`Subject: ${subject}`,'MIME-Version: 1.0','Content-Type: text/plain; charset=utf-8','',text].join('\r\n');
 const answer=await request.fetch(`/api/plan-board-email?to=${encodeURIComponent(to)}`,{method:'POST',headers:{authorization:`Bearer ${receivingSecret}`,'content-type':'message/rfc822'},data:raw});
 const said=await answer.text();
 return {status:answer.status(),body:said?JSON.parse(said):null};
}
type Drawer={board:string,list:string,cards:{id:string,name:string,description:string}[]};
const drawerOf=async(request:APIRequestContext)=>(await call(request,'GET','me/drawer')).body as Drawer;
const archivedOf=async(request:APIRequestContext)=>((await call(request,'GET','me/inbox/archived')).body as {cards:{id:string,name:string}[]}).cards;
/** A person's Drawer's cards in the database, newest at the top, as the Drawer shows them. */
const drawerCards=(person:string)=>laneRows(`select c.name,c.description from plan_board.cards c join plan_board.boards b on b.id=c.board_id
 where b.drawer_of='${person}' and c.archived_at is null order by c.position,c.created_at,c.id`);
const inside=(page:Page)=>page.frameLocator('iframe');

test('through the gate, a mail to a person\'s address is a card in their Drawer alone, a mail to an ended address makes nothing, and the archived cards are theirs alone (#2596)',async({browser})=>{
 const member=await signedIn(browser,'reviewer@example.com');
 const manager=await signedIn(browser,'manager@example.com');
 const viewer=await signedIn(browser,'viewer@example.com');
 const request=member.page.request;
 try {
  // The address is made the first time it is asked for and is the same after; a Viewer, who has no Drawer, has none.
  const first=(await call(request,'GET','me/inbox/email')).body as {address:string};
  expect(first.address).toMatch(addressPattern);
  expect((await call(request,'GET','me/inbox/email')).body).toEqual(first);
  expect((await call(viewer.page.request,'GET','me/inbox/email')).status).toBe(403);
  expect((await call(viewer.page.request,'GET','me/inbox/archived')).status).toBe(403);
  // Another person's address is their own.
  const others=(await call(manager.page.request,'GET','me/inbox/email')).body as {address:string};
  expect(others.address).toMatch(addressPattern);
  expect(others.address).not.toBe(first.address);

  // A mail from the person's own email: a card at the top of their Drawer, named by its subject and described by its text.
  await call(request,'POST',`lists/${(await drawerOf(request)).list}/cards`,{name:'Already there'});
  expect(await deliver(request,first.address,{from:'Reviewer <REVIEWER@example.com>',subject:'Fwd: Plan the launch',text:'Draft the launch plan.'}))
   .toEqual({status:201,body:{card:expect.any(String)}});
  expect(drawerCards(people.reviewer)).toEqual([{name:'Plan the launch',description:'Draft the launch plan.'},{name:'Already there',description:''}]);
  expect((await drawerOf(request)).cards.map(card=>card.name)).toEqual(['Plan the launch','Already there']);
  // The subject's words work as on a board, the Drawer's owner being its one person: `@reviewer` is taken out of the name.
  expect((await deliver(request,first.address,{from:'reviewer@example.com',subject:'@reviewer Call the printer',text:''})).status).toBe(201);
  expect(drawerCards(people.reviewer).map(card=>card.name)).toEqual(['Call the printer','Plan the launch','Already there']);
  // It is in their Drawer alone: no one else's Drawer holds it.
  expect(drawerCards(people.manager).map(card=>card.name)).not.toContain('Plan the launch');
  expect(drawerCards(people.omar).map(card=>card.name)).not.toContain('Plan the launch');

  // A mail from anyone else to it is dropped, and nothing is written.
  const before=drawerCards(people.reviewer).length;
  expect(await deliver(request,first.address,{from:'manager@example.com',subject:'Sneaky',text:'x'})).toEqual({status:202,body:{dropped:'unknownSender'}});
  expect(await deliver(request,first.address,{from:'stranger@example.com',subject:'Spam',text:'x'})).toEqual({status:202,body:{dropped:'unknownSender'}});
  expect(drawerCards(people.reviewer)).toHaveLength(before);

  // A new address ends the old one: a mail to the old one makes nothing, to the new one a card.
  const renewed=(await call(request,'PUT','me/inbox/email',{renew:true})).body as {address:string};
  expect(renewed.address).toMatch(addressPattern);
  expect(renewed.address).not.toBe(first.address);
  expect((await call(request,'GET','me/inbox/email')).body).toEqual(renewed);
  expect(await deliver(request,first.address,{from:'reviewer@example.com',subject:'To the old one',text:'x'})).toEqual({status:404,body:{error:'noSuchAddress'}});
  expect(drawerCards(people.reviewer)).toHaveLength(before);
  expect((await deliver(request,renewed.address,{from:'reviewer@example.com',subject:'To the new one',text:'x'})).status).toBe(201);
  expect(drawerCards(people.reviewer).map(card=>card.name)[0]).toBe('To the new one');
  expect((await call(request,'PUT','me/inbox/email',{renew:'yes'})).status).toBe(400);

  // The archived cards: a card archived leaves the Drawer and is listed to its owner, newest first, and to no one else.
  const [newest,older]=(await drawerOf(request)).cards;
  expect((await call(request,'PATCH',`cards/${older.id}`,{archived:true})).status).toBe(200);
  expect((await call(request,'PATCH',`cards/${newest.id}`,{archived:true})).status).toBe(200);
  expect((await archivedOf(request)).map(card=>card.name)).toEqual([newest.name,older.name]);
  expect((await drawerOf(request)).cards.map(card=>card.id)).not.toContain(newest.id);
  expect(await archivedOf(manager.page.request)).toEqual([]);
  // No one else sends it back; the owner does, and it is in their Drawer again, at the place it left.
  const refused=await call(manager.page.request,'PATCH',`cards/${newest.id}`,{archived:false});
  expect([403,404]).toContain(refused.status);
  expect((await archivedOf(request)).map(card=>card.id)).toContain(newest.id);
  expect((await call(request,'PATCH',`cards/${newest.id}`,{archived:false})).status).toBe(200);
  expect((await archivedOf(request)).map(card=>card.name)).toEqual([older.name]);
  expect((await drawerOf(request)).cards.map(card=>card.id)).toContain(newest.id);
 } finally {
  await Promise.all([member.context.close(),manager.context.close(),viewer.context.close()]);
 }
});

for(const [language,t] of [['en',en],['ar',ar]] as const) for(const scheme of ['light','dark'] as const) {
 test(`a Member makes cards in their Drawer by email, a web page and the archive, and sees the sources of an empty Drawer, in ${language==='en'?'English':'Arabic'}, ${scheme} (#2596)`,async({browser})=>{
  query(`update public.people set language='${language}' where id='${people.reviewer}'`);
  query(`update plan_board.person_settings set layout=null where person_id='${people.reviewer}'`);
  const {context,page}=await signedIn(browser,'reviewer@example.com',frame,{width:1400,height:900});
  await page.emulateMedia({colorScheme:scheme});
  const request=page.request;
  try {
   // An empty Drawer: what the tests above put in it is archived.
   for(const card of (await drawerOf(request)).cards) await call(request,'PATCH',`cards/${card.id}`,{archived:true});
   await page.goto(frame);
   const inner=inside(page);
   await expect(inner.locator('html')).toHaveAttribute('dir',language==='ar'?'rtl':'ltr');
   await inner.getByRole('navigation',{name:t.split}).getByRole('button',{name:t.drawer}).click();
   const drawer=inner.locator('#drawer-panel');
   await expect(drawer.getByRole('heading',{name:t.drawerEmpty})).toBeVisible();

   // The sources: email and a web page are the Plan board's own; Slack, Google Chat and the mobile app go to Connect apps.
   const sources=drawer.getByRole('list',{name:t.inboxSources});
   await expect(sources.getByRole('listitem')).toHaveCount(5);
   await expect(drawer.locator('#inbox-source-email')).toContainText(t.inboxNew);
   for(const key of ['inboxSourceSlack','inboxSourceChat','inboxSourceMobile'] as const) {
    const link=sources.getByRole('link',{name:fill(t.inboxSourceConnect,t[key])});
    await expect(link).toHaveAttribute('href',/\/c\/rs-learning\/settings\?section=apps$/);
    await expect(link).toHaveAttribute('target','_top');
   }
   await page.screenshot({path:test.info().outputPath(`inbox-sources-${language}-${scheme}.png`)});

   // Email to your Drawer, opened from its source: the address, left to right, copied or made again.
   await drawer.locator('#inbox-source-email').click();
   const more=drawer.locator('#inbox-more-box');
   // The address read and drawn before it is checked (#2890).
   await settled(more,'the Inbox');
   await expect(more.getByRole('heading',{name:t.inboxEmailMenu})).toBeVisible();
   const address=more.locator('#inbox-email-address');
   await expect(address).toHaveValue(addressPattern);
   await expect(address).toHaveAttribute('dir','ltr');
   await expect(more.getByLabel(t.inboxEmailAddress)).toBeVisible();
   await expect(more.getByText(t.inboxEmailSaid)).toBeVisible();
   await page.screenshot({path:test.info().outputPath(`inbox-email-${language}-${scheme}.png`)});
   const was=await address.inputValue();
   await more.getByRole('button',{name:t.inboxEmailRenew}).click();
   await expect(more.getByText(t.inboxEmailRenewed)).toBeVisible();
   await expect(address).not.toHaveValue(was);
   // A mail to the address it shows is a card the Drawer shows once it is read again.
   expect((await deliver(request,await address.inputValue(),{from:'reviewer@example.com',subject:`Mailed in ${language} ${scheme}`,text:'From the mail'})).status).toBe(201);
   expect((await deliver(request,was,{from:'reviewer@example.com',subject:'Old address',text:'x'})).status).toBe(404);
   await more.getByRole('button',{name:t.close}).click();
   await expect(more).toBeHidden();
   await expect(drawer.getByRole('button',{name:t.inboxMore})).toBeFocused();

   // A web page, from the More menu: a card named by its address, or by the name the person gives it, which keeps the address.
   // The layout the person left keeps the Drawer open after a reload.
   await page.reload();
   await expect(drawer).toBeVisible();
   await expect(drawer.locator('.drawer-card-name')).toHaveText([`Mailed in ${language} ${scheme}`]);
   await drawer.getByRole('button',{name:t.inboxMore}).click();
   await expect(more.getByRole('heading',{name:t.inboxMoreTitle})).toBeVisible();
   await expect(more.locator('.inbox-more-item')).toHaveText([t.inboxEmailMenu,t.inboxArchivedMenu,t.inboxWebMenu]);
   await more.getByRole('button',{name:t.inboxWebMenu}).click();
   await more.getByLabel(t.inboxWebLink).fill('not a link');
   await more.getByRole('button',{name:t.inboxWebAdd}).click();
   await expect(more.getByText(t.inboxWebInvalid)).toBeVisible();
   await more.getByLabel(t.inboxWebLink).fill('https://example.com/launch?x=1');
   await more.getByRole('button',{name:t.inboxWebAdd}).click();
   await expect(more.getByText(fill(t.inboxWebAdded,'https://example.com/launch?x=1'))).toBeVisible();
   await more.getByLabel(t.inboxWebLink).fill('https://example.com/named');
   await more.getByLabel(t.inboxWebName).fill(`Named page ${language} ${scheme}`);
   await more.getByRole('button',{name:t.inboxWebAdd}).click();
   await expect(more.getByText(fill(t.inboxWebAdded,`Named page ${language} ${scheme}`))).toBeVisible();
   await expect(drawer.locator('.drawer-card-name')).toHaveText([`Named page ${language} ${scheme}`,'https://example.com/launch?x=1',`Mailed in ${language} ${scheme}`]);
   expect(drawerCards(people.reviewer).map(card=>[card.name,card.description])[0]).toEqual([`Named page ${language} ${scheme}`,'https://example.com/named']);

   // The archived cards: the Drawer's own, each sent back to it.
   const [mailed]=(await drawerOf(request)).cards.filter(card=>card.name===`Mailed in ${language} ${scheme}`);
   expect((await call(request,'PATCH',`cards/${mailed.id}`,{archived:true})).status).toBe(200);
   await more.getByRole('button',{name:t.back}).click();
   await more.getByRole('button',{name:t.inboxArchivedMenu}).click();
   const archive=more.locator('#inbox-archived');
   // Newest archived first: the card just archived, above those the cleanup archived before it.
   await expect(archive.locator('li').first()).toContainText(`Mailed in ${language} ${scheme}`);
   const archivedBefore=await archive.locator('li').count();
   expect(archivedBefore).toBeGreaterThan(1);
   await page.screenshot({path:test.info().outputPath(`inbox-archived-${language}-${scheme}.png`)});
   await archive.getByRole('button',{name:fill(t.inboxArchivedSendNamed,`Mailed in ${language} ${scheme}`)}).click();
   await expect(more.getByText(fill(t.inboxArchivedSent,`Mailed in ${language} ${scheme}`))).toBeVisible();
   await expect(archive.locator('li')).toHaveCount(archivedBefore-1);
   await expect(archive.getByText(`Mailed in ${language} ${scheme}`)).toHaveCount(0);
   await expect(drawer.locator('.drawer-card-name')).toHaveText([`Named page ${language} ${scheme}`,'https://example.com/launch?x=1',`Mailed in ${language} ${scheme}`]);
   // Escape closes the menu and gives the focus back to its button.
   await page.keyboard.press('Escape');
   await expect(more).toBeHidden();
   await expect(drawer.getByRole('button',{name:t.inboxMore})).toBeFocused();
  } finally {
   await context.close();
  }
 });
}
