import { test, expect, freshSeed, laneWaits, laneRowsAsync, laneRunAsync as query } from './fresh-seed';
import type { APIRequestContext, Browser, FrameLocator, Page } from '@playwright/test';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { isolated } from '../addons/plan-board/public/page/note-words.js';
import { mailHostOf, portOf, receivingDomain, receivingSecret } from './lane.mjs';
import { smtpCatcher } from './smtp-catcher.mjs';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { signIn } from './sign-in';
import { workerPasses } from './server-time';

// #1396 (spec #1365 stories 90, 97 and 98): the Plan board's email, through gtmworks's gate. The lane's install sends
// email through a sending service, here a catcher on the lane's own loopback address (tests/lane.mjs mailHostOf), and
// receives it at a domain whose mail service posts each message to /api/plan-board-email with the install's secret
// (playwright.config.ts). A person chooses how often they are emailed their notifications, and of which events; an
// email goes only to someone who may still see the card. Each person's own address for a board takes a Plan card in
// the list and position they chose; their own address for a card takes a comment by them. A message from anyone else
// is dropped, and nothing is written. First at the HTTP interface, then as people see it, in English.
const people={
 omar:'20000000-0000-0000-0000-000000000001', manager:'20000000-0000-0000-0000-000000000002', reviewer:'20000000-0000-0000-0000-000000000003',
 viewer:'20000000-0000-0000-0000-000000000004', multi:'20000000-0000-0000-0000-000000000005',
};
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const company='10000000-0000-0000-0000-000000000001';
const {en}=cataloguesOf('addons/plan-board/messages');
const accountWords=JSON.parse(readFileSync('lib/messages/areas/settings-account.en.json','utf8')) as Record<string,string>;
const fill=(said:string,...values:string[])=>said.replace(/\{(\d+)\}/g,(_,index)=>values[Number(index)]??'');
const allEvents=['mentions','comments','dueDates','removedFromCard','attachments','cardsCreated','cardsMoved','cardsArchived'];

test.describe.configure({mode:'serial'});
let catcher:Awaited<ReturnType<typeof smtpCatcher>>;
// The Add-on's reader of a message, an ES module of the Add-on's own, read as one (a static import fails
// tests/spec-addon-imports.test.mjs).
let readMessage:typeof import('../addons/plan-board/mail-in.mjs').readMessage;
// The largest file a card takes, read as the Add-on's own module with readMessage (a static import fails
// tests/spec-addon-imports.test.mjs).
let largestFile:typeof import('../addons/plan-board/contract.mjs').largestFile;
// The Add-on's store, read as the Add-on reads it, for the case that proves `stillDue` against the real schema (as
// plan-board-erase.spec.ts reads the store): the running Add-on's own schema and row policies are the real ones.
let boardStore:typeof import('../addons/plan-board/db.mjs').boardStore;
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 ({readMessage}=await import(pathToFileURL(resolve('addons/plan-board/mail-in.mjs')).href) as typeof import('../addons/plan-board/mail-in.mjs'));
 ({largestFile}=await import(pathToFileURL(resolve('addons/plan-board/contract.mjs')).href) as typeof import('../addons/plan-board/contract.mjs'));
 ({boardStore}=await import(pathToFileURL(resolve('addons/plan-board/db.mjs')).href) as typeof import('../addons/plan-board/db.mjs'));
 catcher=await smtpCatcher({host:mailHostOf(),port:2525});
});
test.afterAll(async()=>{ await catcher?.close(); });

async function signedIn(browser:Browser,email:string,path=frame) {
 const context=await browser.newContext({viewport:{width:1280,height:900}});
 const page=await context.newPage();
 await signIn(page,email,path);
 return {context,page,request:page.request};
}
/** One call of the Add-on's API through the gate, as its page makes it. */
async function call(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 const text=await answer.text();
 return {status:answer.status(),body:read(text)};
}
function read(text:string) { try { return text?JSON.parse(text):null; } catch { return text; } }
const inside=(page:Page)=>page.frameLocator('iframe');
/** A message as the install's mail service hands it over: whole, to the install's address, with its secret. */
async function deliver(request:APIRequestContext,to:string,{from,subject,text,files=[],headers=[]}:{from:string,subject:string,text:string,files?:Array<{name:string,type:string,bytes:Buffer}>,headers?:string[]},secret=receivingSecret) {
 const raw=files.length?[
  `From: ${from}`,`To: ${to}`,`Subject: ${subject}`,...headers,'MIME-Version: 1.0','Content-Type: multipart/mixed; boundary="mail"','',
  '--mail','Content-Type: text/plain; charset=utf-8','',text,
  ...files.flatMap(file=>['--mail',`Content-Type: ${file.type}; name="${file.name}"`,`Content-Disposition: attachment; filename="${file.name}"`,
   'Content-Transfer-Encoding: base64','',file.bytes.toString('base64')]),
  '--mail--',''].join('\r\n')
  : [`From: ${from}`,`To: ${to}`,`Subject: ${subject}`,...headers,'MIME-Version: 1.0','Content-Type: text/plain; charset=utf-8','',text].join('\r\n');
 const answer=await request.fetch(`/api/plan-board-email?to=${encodeURIComponent(to)}`,{method:'POST',headers:{authorization:`Bearer ${secret}`,'content-type':'message/rfc822'},data:raw});
 return {status:answer.status(),body:read(await answer.text())};
}
/** The emails the catcher took for one address, as their reader reads them. */
const mailsTo=(address:string)=>catcher.mails.filter(mail=>mail.to.includes(address)).map(mail=>({...readMessage(Buffer.from(mail.message)),raw:mail.message}));
/** The files of one Company in the storage bucket. */
const storedFiles=async (of='10000000-0000-0000-0000-000000000001')=>(await laneRowsAsync(`select name from storage.objects where bucket_id='plan-board' and name like '${of}/%' order by name`)).map(row=>String(row.name).split('/')[1]);
/** Files made here: a one-page PDF and a one-pixel PNG. */
const planPdf=Buffer.from(`%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj
trailer<</Root 1 0 R>>
%%EOF
`);
const planPng=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');

test('through the gate, notifications are emailed as each person chose and only to people who still see the card; email in makes cards and comments only from their own people',async({browser,request})=>{
 const admin=await signedIn(browser,'reviewer@example.com');
 const member=await signedIn(browser,'manager@example.com');
 const observer=await signedIn(browser,'multi@example.com');
 try {
  // A private board of a Contributor, its Admin, with a Member and an Observer.
  const board=(await call(admin.request,'POST','boards',{name:'Mailroom',visibility:'private'})).body.id as string;
  expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
  expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.multi,role:'observer'})).status).toBe(201);
  const ideas=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const doing=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Doing'})).body.id as string;
  const brief=(await call(admin.request,'POST',`lists/${ideas}/cards`,{name:'Brief'})).body.id as string;
  expect((await call(admin.request,'POST',`lists/${doing}/cards`,{name:'Already doing'})).status).toBe(201);

  // Each person's choice, until they make one: Periodically, of every event. The install sends email.
  expect(await call(member.request,'GET','email')).toEqual({status:200,body:{sending:true,frequency:'periodically',events:allEvents}});
  expect((await call(member.request,'PUT','email',{frequency:'hourly'})).status).toBe(400);
  expect((await call(member.request,'PUT','email',{events:['boards']})).status).toBe(400);
  expect(await call(member.request,'PUT','email',{frequency:'instantly',events:allEvents.filter(event=>event!=='cardsMoved')}))
   .toEqual({status:200,body:{sending:true,frequency:'instantly',events:allEvents.filter(event=>event!=='cardsMoved')}});

  // Instantly: put on the card, then a comment on it, are emailed to the Member within moments, in English,
  // each with a link to the card on the install. A move, an event they turned off, is not.
  expect((await call(admin.request,'POST',`cards/${brief}/members`,{person:people.manager})).status).toBeLessThan(300);
  expect((await call(admin.request,'POST',`cards/${brief}/comments`,{body:'Draft by Friday'})).status).toBe(201);
  expect((await call(admin.request,'PATCH',`cards/${brief}`,{list:doing,position:4096})).status).toBe(200);
  await expect.poll(()=>mailsTo('manager@example.com').length,{timeout:20000}).toBeGreaterThan(0);
  await expect.poll(async ()=>(await laneRowsAsync(`select count(*)::int as n from plan_board.notifications where person_id='${people.manager}' and mail_pending`))[0].n,{timeout:20000}).toBe(0);
  const sent=mailsTo('manager@example.com').map(mail=>mail.text).join('\n');
  expect(sent).toContain(fill(en.noteBoardGroup,'Mailroom'));
  expect(sent).toContain(`/c/rs-learning/plan/c/${brief}`);
  expect(sent).toContain('Draft by Friday');
  expect((await laneRowsAsync(`select kind from plan_board.notifications where person_id='${people.manager}' order by id`)).map(row=>row.kind)).toContain('cardMoved');
  expect(sent).not.toContain(fill(en.noteCardMoved,isolated('مراجع'),'Brief','Doing'));
  for(const mail of mailsTo('manager@example.com')) expect(mail.raw).toMatch(/^Content-Language: en$/m);

  // Only to people who may still see the card: the Observer watches the card and is told of a comment, then is taken
  // off the private board before it is sent. Their notification is no longer to be sent, and no email reaches them.
  expect((await call(observer.request,'PUT',`cards/${brief}/watch`,{watching:true})).status).toBe(200);
  expect((await call(admin.request,'POST',`cards/${brief}/comments`,{body:'Second thought'})).status).toBe(201);
  // Periodically, their notifications wait to be sent: put on the board, and the comment.
  expect((await laneRowsAsync(`select kind from plan_board.notifications where person_id='${people.multi}' and mail_pending order by id`))).toEqual([{kind:'addedToBoard'},{kind:'commented'}]);
  expect((await call(admin.request,'DELETE',`boards/${board}/members/${people.multi}`)).status).toBeLessThan(300);
  expect((await call(observer.request,'PUT','email',{frequency:'instantly'})).status).toBe(200);
  await expect.poll(async ()=>(await laneRowsAsync(`select count(*)::int as n from plan_board.notifications where person_id='${people.multi}' and mail_pending`))[0].n,{timeout:20000}).toBe(0);
  expect(mailsTo('multi@example.com')).toEqual([]);
  expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.multi,role:'observer'})).status).toBe(201);
  // Never: nothing is marked to be sent.
  expect((await call(member.request,'PUT','email',{frequency:'never'})).status).toBe(200);
  expect((await call(admin.request,'POST',`cards/${brief}/comments`,{body:'Third'})).status).toBe(201);
  expect((await laneRowsAsync(`select count(*)::int as n from plan_board.notifications where person_id='${people.manager}' and mail_pending`))[0].n).toBe(0);

  // Email-to-board: the Member's own address for the board, made when first asked for: no list chosen yet (the first),
  // at the bottom. An Observer, who adds no cards, has none.
  const first=(await call(member.request,'GET',`boards/${board}/email`)).body as {address:string,list:string|null,position:string};
  expect(first).toEqual({address:expect.stringMatching(new RegExp(`^[a-z2-7]{24}@${receivingDomain.replaceAll('.','\\.')}$`)),list:null,position:'bottom'});
  expect((await call(observer.request,'GET',`boards/${board}/email`)).status).toBe(403);
  expect((await call(member.request,'PUT',`boards/${board}/email`,{position:'middle'})).status).toBe(400);
  expect(await call(member.request,'PUT',`boards/${board}/email`,{list:doing,position:'top'})).toEqual({status:200,body:{address:first.address,list:doing,position:'top'}});

  // A message to it from the Member's own address: a Plan card at the top of Doing, named by its subject and described
  // by its text without the signature, made by the Member; its activity says it was emailed.
  expect(await deliver(request,first.address,{from:'Manager <MANAGER@example.com>',subject:'Fwd: Launch post',text:'Draft the launch post.\n\n-- \nManager'}))
   .toEqual({status:201,body:{card:expect.any(String)}});
  const emailed=(await laneRowsAsync(`select name,description,created_by,position<(select min(position) from plan_board.cards where list_id='${doing}' and name<>'Launch post') as top
   from plan_board.cards where list_id='${doing}' and name='Launch post'`));
  expect(emailed).toEqual([{name:'Launch post',description:'Draft the launch post.',created_by:people.manager,top:true}]);
  expect((await laneRowsAsync(`select after->>'emailed' as emailed from plan_board.activity where kind='card.created' and after->>'name'='Launch post'`))).toEqual([{emailed:'true'}]);

  // From anyone else, the address's message is dropped: answered so the mail service sends nothing back, nothing written.
  const cards=async ()=>(await laneRowsAsync(`select count(*)::int as n from plan_board.cards where board_id='${board}'`))[0].n;
  const before=await cards();
  expect(await deliver(request,first.address,{from:'reviewer@example.com',subject:'Sneaky',text:'x'})).toEqual({status:202,body:{dropped:'unknownSender'}});
  expect(await deliver(request,first.address,{from:'stranger@example.com',subject:'Spam',text:'x'})).toEqual({status:202,body:{dropped:'unknownSender'}});
  expect(await cards()).toBe(before);
  // Without the install's secret, or with another, it is the missing page; an address that is nobody's is answered so.
  expect((await deliver(request,first.address,{from:'manager@example.com',subject:'x',text:'x'},'not-the-secret-0123456789abcdef-0123')).status).toBe(404);
  const bare=await request.fetch(`/api/plan-board-email?to=${encodeURIComponent(first.address)}`,{method:'POST',data:'From: manager@example.com\r\n\r\nx'});
  expect(bare.status()).toBe(404);
  // A signed-in Member cannot hand a message over through their own way into the Add-on (#1836): only the mail service can.
  const throughProxy=await member.request.fetch(`${addon}/email-in`,{method:'POST',headers:{'content-type':'message/rfc822'},
   data:`From: manager@example.com\r\nTo: ${first.address}\r\nSubject: Proxied\r\n\r\nx`});
  expect(throughProxy.status()).toBe(404);
  expect(await deliver(request,`zzzzzzzzzzzzzzzzzzzzzzzz@${receivingDomain}`,{from:'manager@example.com',subject:'x',text:'x'})).toEqual({status:404,body:{error:'noSuchAddress'}});
  expect(await cards()).toBe(before);

  // Reset: a new address, and the old one is nobody's.
  const renewed=(await call(member.request,'PUT',`boards/${board}/email`,{renew:true})).body as {address:string};
  expect(renewed.address).not.toBe(first.address);
  expect((await deliver(request,first.address,{from:'manager@example.com',subject:'Old',text:'x'})).status).toBe(404);
  // A message that arrives while its list moves to another board (#1836): both are taken, one waiting for the other,
  // and the card is made on the address's board: in the list before it goes, or in the board's first list after.
  const elsewhere=(await call(admin.request,'POST','boards',{name:'Elsewhere',visibility:'private'})).body.id as string;
  const cardOf=async (name:string)=>(await laneRowsAsync(`select c.board_id as now,(select a.board_id from plan_board.activity a where a.kind='card.created' and a.card_id=c.id) as made
   from plan_board.cards c where c.name='${name}'`));
  // Each order, one after the other: the list gone first, the card goes to the board's first open list; the card first,
  // it is made in the list and leaves with it.
  const gone=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Gone first'})).body.id as string;
  expect((await call(member.request,'PUT',`boards/${board}/email`,{list:gone})).status).toBe(200);
  expect((await call(admin.request,'PATCH',`lists/${gone}`,{board:elsewhere,position:1024})).status).toBe(200);
  expect((await deliver(request,renewed.address,{from:'manager@example.com',subject:'After the move',text:'x'})).status).toBe(201);
  expect(await cardOf('After the move')).toEqual([{now:board,made:board}]);
  const later=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Moved later'})).body.id as string;
  expect((await call(member.request,'PUT',`boards/${board}/email`,{list:later})).status).toBe(200);
  expect((await deliver(request,renewed.address,{from:'manager@example.com',subject:'Before the move',text:'x'})).status).toBe(201);
  expect((await call(admin.request,'PATCH',`lists/${later}`,{board:elsewhere,position:2048})).status).toBe(200);
  expect(await cardOf('Before the move')).toEqual([{now:elsewhere,made:board}]);
  // And at the same moment, three times over.
  for(const round of [1,2,3]) {
   const moving=(await call(admin.request,'POST',`boards/${board}/lists`,{name:`Moving ${round}`})).body.id as string;
   expect((await call(member.request,'PUT',`boards/${board}/email`,{list:moving})).status).toBe(200);
   const [sent,moved]=await Promise.all([
    deliver(request,renewed.address,{from:'manager@example.com',subject:`Race ${round}`,text:'x'}),
    call(admin.request,'PATCH',`lists/${moving}`,{board:elsewhere,position:4096*(round+1)}),
   ]);
   expect(sent).toEqual({status:201,body:{card:expect.any(String)}});
   expect(moved.status).toBe(200);
   expect((await laneRowsAsync(`select board_id from plan_board.activity where kind='card.created' and after->>'name'='Race ${round}'`))).toEqual([{board_id:board}]);
  }
  // Email me this address: sent to the Member's own email.
  expect(await call(member.request,'POST',`boards/${board}/email/send`)).toEqual({status:200,body:{sent:true}});
  await expect.poll(()=>mailsTo('manager@example.com').filter(mail=>mail.subject===en.boardEmailSubject).length,{timeout:20000}).toBe(1);
  expect(mailsTo('manager@example.com').find(mail=>mail.subject===en.boardEmailSubject)?.text).toContain(renewed.address);

  // Email-to-card: the Member's own address for the card (Share) takes a comment by them, without what they quoted.
  const exported=(await call(member.request,'GET',`cards/${brief}`)).body as {email:string};
  expect(exported.email).toMatch(new RegExp(`^[a-z2-7]{26}\\.[a-z2-7]{26}\\.[a-z2-7]{10}@${receivingDomain.replaceAll('.','\\.')}$`));
  expect((await call(admin.request,'GET',`cards/${brief}`)).body.email).not.toBe(exported.email);
  expect(await deliver(request,exported.email,{from:'manager@example.com',subject:'Re: Brief',text:'Done, see the draft.\n\nOn Friday, Sara wrote:\n> Draft by Friday'}))
   .toEqual({status:201,body:{comment:expect.any(String),card:brief}});
  expect((await laneRowsAsync(`select body,person_id from plan_board.comments where card_id='${brief}' order by made_at desc limit 1`))).toEqual([{body:'Done, see the draft.',person_id:people.manager}]);
  // Anyone else's message to the Member's card address is dropped.
  const comments=async ()=>(await laneRowsAsync(`select count(*)::int as n from plan_board.comments where card_id='${brief}'`))[0].n;
  const had=await comments();
  expect(await deliver(request,exported.email,{from:'reviewer@example.com',subject:'Re: Brief',text:'As someone else'})).toEqual({status:202,body:{dropped:'unknownSender'}});
  expect(await comments()).toBe(had);
 } finally {
  await Promise.all([admin.context.close(),member.context.close(),observer.context.close()]);
 }
});

test('a notification left to be sent when its person turned its event off is not emailed (#2003)',async({browser})=>{
 const admin=await signedIn(browser,'reviewer@example.com');
 const member=await signedIn(browser,'manager@example.com');
 try {
  const board=(await call(admin.request,'POST','boards',{name:'Mail choice'})).body.id as string;
  expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
  const ideas=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const brief=(await call(admin.request,'POST',`lists/${ideas}/cards`,{name:'Brief'})).body.id as string;
  // Instantly, of every event but Comments, watching the board: a card made there is emailed within moments.
  expect((await call(member.request,'PUT','email',{frequency:'instantly',events:allEvents.filter(event=>event!=='comments')})).status).toBe(200);
  expect((await call(member.request,'PUT',`boards/${board}/watch`,{watching:true})).status).toBe(200);
  // A comment by someone else is of the event they turned off: its notification is made, and not to be sent.
  expect((await call(admin.request,'POST',`cards/${brief}/comments`,{body:'Second thought'})).status).toBe(201);
  const [raced]=(await laneRowsAsync(`select id from plan_board.notifications where person_id='${people.manager}' and card_id='${brief}' and kind='commented'`));
  const note=Number(raced.id);
  expect((await laneRowsAsync(`select mail_pending from plan_board.notifications where id=${note}`))).toEqual([{mail_pending:false}]);
  // The notification a transaction that read their choice before the save and committed after it leaves: still to be sent.
  await query(`update plan_board.notifications set mail_pending=true where id=${note}`);
  // The read mailOut makes just before it sends, against the real schema: still to be sent and unread, but not of an event
  // they are emailed, so not due — even when the pass before it had already chosen this notification (#2003). Its send is
  // the running pass's below: mail-out reads the page's words, which this spec loads as Playwright compiles it.
  const store=await boardStore(`postgresql://plan_board:plan-board-local@127.0.0.1:${portOf('db')}/postgres`);
  try { expect(await store.stillDue(company,people.manager,[note])).toEqual([]); } finally { await store.end(); }
  const mails=()=>mailsTo('manager@example.com');
  const before=mails().length;
  // A card made on the board they watch is emailed instantly, after that row: that email is the one due next, with every
  // notification still to be sent. The row above is not in it, nor on its own before it (#2003).
  expect((await call(admin.request,'POST',`lists/${ideas}/cards`,{name:'After the save'})).status).toBe(201);
  await expect.poll(()=>mails().filter(mail=>mail.text?.includes('After the save')).length,{timeout:20000}).toBe(1);
  const sent=mails().slice(before).map(mail=>mail.text??'').join('\n');
  expect(sent).not.toContain('Second thought');
  // A kind that is no event of its own — put on a board — is emailed whenever they are emailed at all, even with none chosen.
  expect((await call(member.request,'PUT','email',{frequency:'instantly',events:[]})).status).toBe(200);
  const other=(await call(admin.request,'POST','boards',{name:'Mail none'})).body.id as string;
  expect((await call(admin.request,'POST',`boards/${other}/members`,{person:people.manager,role:'member'})).status).toBe(201);
  await expect.poll(()=>mails().filter(mail=>mail.text?.includes('Mail none')).length,{timeout:20000}).toBe(1);
 } finally {
  await Promise.all([admin.context.close(),member.context.close()]);
 }
});

test('whoever writes many of a person\'s notifications at once takes them in one order, so two such writes never end each other (#4772)',async({browser})=>{
 const person=people.manager, by={company,person,role:'member' as const};
 const member=await signedIn(browser,'manager@example.com');
 const board=(await call(member.request,'POST','boards',{name:'In one order'})).body.id as string;
 // An install that sends email: these writes hand it none.
 const store=await boardStore(`postgresql://plan_board:plan-board-local@127.0.0.1:${portOf('db')}/postgres`,{mail:async()=>{}});
 const choose=(frequency:string)=>query(`insert into plan_board.email_settings(company_id,person_id,frequency) values ('${company}','${person}','${frequency}')
  on conflict (company_id,person_id) do update set frequency=excluded.frequency`);
 try {
  const writers:Record<string,{read?:boolean,write:(ids:number[])=>Promise<unknown>}>={
   'mark all read':{write:()=>store.markAllNotes(by,{})},
   'its Undo':{read:true,write:ids=>store.unmarkNotes(by,{ids})},
   'an email sent':{write:ids=>store.mailed(company,ids)},
   'emailed no more, in Settings':{write:()=>store.setEmailSettings(by,{frequency:'never'})},
   // The pass clears what is no longer to be sent: they are, until the choice is saved with the oldest already held.
   'the email pass':{write:async()=>{ await choose('never'); return store.mailDue({period:3600000}); }},
  };
  for(const [name,{read=false,write}] of Object.entries(writers)) await test.step(name,async()=>{
   await query(`delete from plan_board.notifications where person_id='${person}'`);
   await choose('periodically');
   const ids=(await query(`insert into plan_board.notifications(company_id,person_id,board_id,kind,mail_pending,read_at)
    select '${company}','${person}','${board}','addedToBoard',${!read},${read?'now()':'null'} from generate_series(1,3) returning id`)).split('\n').map(Number).sort((a,b)=>a-b);
   // The oldest is written again, so it now lies last in the table: an order nobody asked for would take it last.
   await query(`update plan_board.notifications set about='{"moved":true}',read_at=${read?'null':'now()'} where id=${ids[0]}`);
   await query(`update plan_board.notifications set read_at=${read?'now()':'null'} where id=${ids[0]}`);
   await laneWaits(`select 1 from plan_board.notifications where id=${ids[0]} for update`,()=>write(ids),
    // It waits for the oldest and holds none of the others: refused at once otherwise.
    run=>run(`select 1 from plan_board.notifications where id in (${ids.slice(1).join(',')}) for update nowait`));
  });
 } finally {
  await store.end();
  await query(`delete from plan_board.email_settings where person_id='${person}'`);
  await member.context.close();
 }
});

test('through the gate, a message\'s files become the card\'s attachments and a comment\'s its card\'s, a file over the limit is left out, and the subject\'s @ and # put a member and a label on it (#1834)',async({browser,request})=>{
 test.setTimeout(120000);
 const admin=await signedIn(browser,'reviewer@example.com');
 const member=await signedIn(browser,'manager@example.com');
 try {
  const board=(await call(admin.request,'POST','boards',{name:'Mail files',visibility:'private'})).body.id as string;
  expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
  await call(admin.request,'POST',`boards/${board}/lists`,{name:'Ideas'});
  const urgent=(await call(admin.request,'POST',`boards/${board}/labels`,{name:'Urgent',colour:'red'})).body.id as string;
  const address=(await call(member.request,'GET',`boards/${board}/email`)).body.address as string;

  // Two files on the board's address: a card named by its subject without the `@` and `#` words, on the Member and the
  // label they name, its files attached as an upload's are, by the Member.
  const delivered=await deliver(request,address,{from:'Manager <manager@example.com>',subject:'Launch plan @manager #urgent',text:'Draft the launch plan.',
   files:[{name:'Launch plan.pdf',type:'application/pdf',bytes:planPdf},{name:'Logo.png',type:'image/png',bytes:planPng}]});
  expect(delivered).toEqual({status:201,body:{card:expect.any(String)}});
  const card=delivered.body.card as string;
  const read=(await call(member.request,'GET',`cards/${card}`)).body;
  expect({name:read.name,description:read.description,members:read.members.map((one:{id:string})=>one.id),labels:read.labels.map((one:{id:string})=>one.id)})
   .toEqual({name:'Launch plan',description:'Draft the launch plan.',members:[people.manager],labels:[urgent]});
  const attached=(name:string)=>(read.attachments as Array<{name:string,file:string,type:string,size:number,by:string}>).find(one=>one.name===name);
  expect(attached('Launch plan.pdf')).toMatchObject({type:'application/pdf',size:planPdf.length,by:people.manager});
  expect(attached('Logo.png')).toMatchObject({type:'image/png',size:planPng.length,by:people.manager});
  // Their bytes are in the install's storage under the Company, read by their names, and took them off the upload list.
  for(const [name,bytes] of [['Launch plan.pdf',planPdf],['Logo.png',planPng]] as const) {
   const attachment=attached(name)!;
   expect((await storedFiles())).toContain(attachment.file);
   expect(Buffer.compare(await (await member.request.get(`${addon}/api/files/${attachment.file}`)).body(),bytes)).toBe(0);
   expect((await laneRowsAsync(`select count(*)::int as n from public.plan_board_file_drops where file='${attachment.file}'`))).toEqual([{n:0}]);
  }
  expect((await laneRowsAsync(`select kind,card_id from plan_board.activity where card_id='${card}' and kind='card.attachment_added'`))).toHaveLength(2);

  // A file on the card's own address: the comment is theirs, and the file goes on the card's attachments.
  const emailed=(await call(member.request,'GET',`cards/${card}`)).body.email as string;
  expect(await deliver(request,emailed,{from:'manager@example.com',subject:'Re: Launch plan',text:'A note.',files:[{name:'notes.txt',type:'text/plain',bytes:Buffer.from('Notes for the launch.')}]}))
   .toEqual({status:201,body:{comment:expect.any(String),card}});
  expect((await laneRowsAsync(`select body,person_id from plan_board.comments where card_id='${card}' order by made_at desc limit 1`))).toEqual([{body:'A note.',person_id:people.manager}]);
  expect((await laneRowsAsync(`select name,created_by as "by" from plan_board.attachments where card_id='${card}' and name='notes.txt'`))).toEqual([{name:'notes.txt',by:people.manager}]);
  // A message with only a file: its comment names the file, whose words the sender did not write, and the file is on the card.
  expect(await deliver(request,emailed,{from:'manager@example.com',subject:'Re: Launch plan',text:'',files:[{name:'agenda.txt',type:'text/plain',bytes:Buffer.from('Agenda.')}]}))
   .toEqual({status:201,body:{comment:expect.any(String),card}});
  expect((await laneRowsAsync(`select body,person_id from plan_board.comments where card_id='${card}' order by made_at desc limit 1`))).toEqual([{body:'agenda.txt',person_id:people.manager}]);
  expect((await laneRowsAsync(`select name from plan_board.attachments where card_id='${card}' and name='agenda.txt'`))).toEqual([{name:'agenda.txt'}]);

  // A file over 10 MiB is left out, and the card is still made with the other file and the text.
  const tooLarge=Buffer.alloc(largestFile+1,0x61);
  expect((await deliver(request,address,{from:'manager@example.com',subject:'Mostly huge',text:'The small one counts.',
   files:[{name:'small.txt',type:'text/plain',bytes:Buffer.from('Small.')},{name:'huge.bin',type:'application/octet-stream',bytes:tooLarge}]})).status).toBe(201);
  expect((await laneRowsAsync(`select c.name,c.description,a.name as attachment from plan_board.cards c left join plan_board.attachments a on a.card_id=c.id
   where c.board_id='${board}' and c.name='Mostly huge'`))).toEqual([{name:'Mostly huge',description:'The small one counts.',attachment:'small.txt'}]);

  // As the Member sees it: the card opens with its file, its Member and its label.
  await member.page.goto(`${frame}/b/${board}`);
  const inner=inside(member.page);
  await inner.locator(`#canvas [data-card="${card}"]`).click();
  const open=inner.getByRole('dialog',{name:'Launch plan'});
  await expect(open.locator('.attachments .attachment')).toHaveCount(4);
  await expect(open.getByRole('link',{name:fill(en.downloadAttachment,'Launch plan.pdf')})).toBeVisible();
  await expect(open.locator('section[aria-labelledby="card-labels"] .chip:not(.add)')).toHaveText('Urgent');
  await expect(open.locator('section[aria-labelledby="card-members"] .face:not(.add)').first()).toHaveAttribute('title','مدير');
 } finally {
  await Promise.all([admin.context.close(),member.context.close()]);
 }
});

/** A message the mail service hands over twice writes its card or comment once, by its key at that address (#1840). */
test('a handover tried again writes its card or comment once, by the message\'s key at the address; distinct messages and addresses stay distinct (#1840)',async({browser,request})=>{
 const admin=await signedIn(browser,'reviewer@example.com');
 const member=await signedIn(browser,'manager@example.com');
 try {
  const board=(await call(admin.request,'POST','boards',{name:'Again',visibility:'private'})).body.id as string;
  expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
  await call(admin.request,'POST',`boards/${board}/lists`,{name:'Ideas'});
  const address=(await call(member.request,'GET',`boards/${board}/email`)).body.address as string;
  const cards=async ()=>Number((await laneRowsAsync(`select count(*)::int as n from plan_board.cards where board_id='${board}'`))[0].n);
  const comments=async (card:string)=>Number((await laneRowsAsync(`select count(*)::int as n from plan_board.comments where card_id='${card}'`))[0].n);

  // The same message twice at a board's address: one card, and the second handover answers the first card's id.
  const one={from:'manager@example.com',subject:'One card',text:'Once.',headers:['Message-ID: <1840-one@example.com>']};
  const first=await deliver(request,address,one);
  expect(first).toEqual({status:201,body:{card:expect.any(String)}});
  expect(await deliver(request,address,one)).toEqual({status:201,body:{card:first.body.card}});
  expect(await cards()).toBe(1);
  // The board closed after the first handover: the retry still answers 201 with the first card, and writes nothing.
  expect((await call(admin.request,'PATCH',`boards/${board}`,{closed:true})).status).toBe(200);
  expect(await deliver(request,address,one)).toEqual({status:201,body:{card:first.body.card}});
  expect(await cards()).toBe(1);
  expect((await call(admin.request,'PATCH',`boards/${board}`,{closed:false})).status).toBe(200);

  // Two messages with different Message-IDs to that address are two cards.
  expect((await deliver(request,address,{from:'manager@example.com',subject:'Two cards',text:'x',headers:['Message-ID: <1840-two-a@example.com>']})).status).toBe(201);
  const other=await deliver(request,address,{from:'manager@example.com',subject:'Two cards',text:'x',headers:['Message-ID: <1840-two-b@example.com>']});
  expect(other.status).toBe(201);
  expect(other.body.card).not.toBe(first.body.card);
  expect(await cards()).toBe(3);

  // A message with no Message-ID, handed over twice, is one card by the digest of its bytes; one byte different another.
  const digest=await deliver(request,address,{from:'manager@example.com',subject:'Digest',text:'x'});
  expect(digest.status).toBe(201);
  expect(await deliver(request,address,{from:'manager@example.com',subject:'Digest',text:'x'})).toEqual({status:201,body:{card:digest.body.card}});
  const changed=await deliver(request,address,{from:'manager@example.com',subject:'Digest',text:'y'});
  expect(changed.status).toBe(201);
  expect(changed.body.card).not.toBe(digest.body.card);
  expect(await cards()).toBe(5);

  // The same message at another board's address is that board's own card.
  const elsewhere=(await call(admin.request,'POST','boards',{name:'Again elsewhere',visibility:'private'})).body.id as string;
  expect((await call(admin.request,'POST',`boards/${elsewhere}/members`,{person:people.manager,role:'member'})).status).toBe(201);
  await call(admin.request,'POST',`boards/${elsewhere}/lists`,{name:'Ideas'});
  const secondAddress=(await call(member.request,'GET',`boards/${elsewhere}/email`)).body.address as string;
  const written=await deliver(request,secondAddress,one);
  expect(written.status).toBe(201);
  expect(written.body.card).not.toBe(first.body.card);
  expect((await laneRowsAsync(`select count(*)::int as n from plan_board.cards where board_id='${elsewhere}'`))).toEqual([{n:1}]);
  expect(await cards()).toBe(5);

  // A card's address: the same message twice is one comment, and the second handover answers the first comment's id.
  const emailed=(await call(member.request,'GET',`cards/${first.body.card}`)).body.email as string;
  const said={from:'manager@example.com',subject:'Re: One card',text:'Done, see the draft.\n\nOn Friday, Sara wrote:\n> Once.',headers:['Message-ID: <1840-comment@example.com>']};
  const commented=await deliver(request,emailed,said);
  expect(commented).toEqual({status:201,body:{comment:expect.any(String),card:first.body.card}});
  expect(await deliver(request,emailed,said)).toEqual({status:201,body:{comment:commented.body.comment,card:first.body.card}});
  expect(await comments(first.body.card)).toBe(1);
  expect((await laneRowsAsync(`select body from plan_board.comments where card_id='${first.body.card}'`))).toEqual([{body:'Done, see the draft.'}]);
 } finally {
  await Promise.all([admin.context.close(),member.context.close()]);
 }
});

/** The board's menu opened at one of its panels. */
async function openPanel(inner:FrameLocator,t:Record<string,string>,item:string) {
 if(!await inner.locator('#board-menu').isVisible()) await inner.getByRole('button',{name:t.boardMenu,exact:true}).click();
 else if(await inner.locator('#board-menu-back').isVisible()) await inner.locator('#board-menu-back').click();
 await inner.locator(`#menu-${item}`).click();
}

const t=en;
test(`a Member chooses their email notifications in Settings and reads their board's email address`,async({browser,request})=>{
 await query(`delete from plan_board.email_settings where person_id='${people.manager}'`);
 const admin=await signedIn(browser,'reviewer@example.com');
 const member=await signedIn(browser,'manager@example.com');
 const observer=await signedIn(browser,'multi@example.com');
 try {
  const board=(await call(admin.request,'POST','boards',{name:`Mail en`})).body.id as string;
  expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
  expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.multi,role:'observer'})).status).toBe(201);
  const ideas=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const doing=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Doing'})).body.id as string;

  // Settings › Your account: the Plan board's email and browser notifications, as the reading words them; Periodically at
  // first, with every event.
  await member.page.goto('/c/rs-learning/settings?section=account');
  const settings=member.page.getByRole('main',{name:'Settings'});
  const section=settings.locator('#account-planboard');
  await expect(section).toBeVisible();
  const frequency=section.getByRole('combobox',{name:accountWords.accountEmailFrequency});
  await expect(frequency).toHaveValue('periodically');
   await expect(section.getByRole('group',{name:accountWords.accountEmailEvents})).toBeVisible();
  const eventWords:Record<string,string>={mentions:accountWords.accountEmailMentions,comments:accountWords.accountEmailComments,
   dueDates:accountWords.accountEmailDueDates,removedFromCard:accountWords.accountEmailRemovedFromCard,attachments:accountWords.accountEmailAttachments,
   cardsCreated:accountWords.accountEmailCardsCreated,cardsMoved:accountWords.accountEmailCardsMoved,cardsArchived:accountWords.accountEmailCardsArchived};
  for(const event of allEvents) await expect(section.getByRole('checkbox',{name:eventWords[event]})).toBeChecked();
  await expect(section.getByRole('checkbox',{name:accountWords.accountEmailComments})).toBeChecked();
  await member.page.screenshot({path:test.info().outputPath(`settings-email-en.png`)});
  // Instantly, without Cards moved; then Never, which turns the events off. A change waits for the save before it.
  const saved=()=>expect(section.locator('[aria-disabled="true"]')).toHaveCount(0);
  await frequency.selectOption({label:accountWords['accountEmail.instantly']});
  await expect.poll(async()=>(await call(member.request,'GET','email')).body).toEqual({sending:true,frequency:'instantly',events:allEvents});
  await saved();
  await section.getByRole('checkbox',{name:accountWords.accountEmailCardsMoved}).click();
  await expect(section.getByRole('checkbox',{name:accountWords.accountEmailCardsMoved})).not.toBeChecked();
  await expect.poll(async()=>(await call(member.request,'GET','email')).body).toEqual({sending:true,frequency:'instantly',events:allEvents.filter(event=>event!=='cardsMoved')});
  await saved();
  await frequency.selectOption({label:accountWords['accountEmail.never']});
  await expect.poll(async()=>(await call(member.request,'GET','email')).body).toMatchObject({sending:true,frequency:'never',events:allEvents.filter(event=>event!=='cardsMoved')});
  await expect(section.getByRole('checkbox',{name:accountWords.accountEmailComments})).toBeDisabled();
  await saved();
  await frequency.selectOption({label:accountWords['accountEmail.instantly']});
  await expect.poll(async()=>(await call(member.request,'GET','email')).body).toMatchObject({frequency:'instantly'});
  await expect(section.getByRole('checkbox',{name:accountWords.accountEmailComments})).toBeEnabled();

  // Email-to-board, from the board's menu: the Member's address, the list and position their cards land in.
  const inner=inside(member.page);
  await member.page.goto(`${frame}/b/${board}`);
  await expect(inner.locator('html')).toHaveAttribute('lang','en');
  await expect(inner.locator('html')).toHaveAttribute('lang','en');
  await openPanel(inner,t,'email');
  const address=inner.locator('#board-email-address');
  await expect(address).toHaveValue(new RegExp(`^[a-z2-7]{24}@${receivingDomain.replaceAll('.','\\.')}$`));
  await expect(address).toHaveAttribute('dir','ltr');
  await expect(inner.getByLabel(t.boardEmailAddress)).toBeVisible();
  await expect(inner.getByText(t.boardEmailSaid)).toBeVisible();
  await expect(inner.getByText(t.boardEmailList)).toBeVisible();
  await expect(inner.locator('#board-email-list')).toHaveValue(ideas);
  await expect(inner.locator('#board-email-position')).toHaveValue('bottom');
  await inner.locator('#board-email-list').selectOption(doing);
  await inner.locator('#board-email-position').selectOption('top');
  await expect.poll(async()=>(await call(member.request,'GET',`boards/${board}/email`)).body).toMatchObject({list:doing,position:'top'});
  await member.page.screenshot({path:test.info().outputPath(`board-email-en.png`)});
  const was=await address.inputValue();
  await inner.getByRole('button',{name:t.boardEmailRenew}).click();
  await expect(inner.getByText(t.boardEmailRenewed)).toBeVisible();
  await expect(address).not.toHaveValue(was);
  await inner.getByRole('button',{name:t.boardEmailSend}).click();
  await expect(inner.getByText(t.boardEmailSent)).toBeVisible();
  await expect.poll(()=>mailsTo('manager@example.com').filter(mail=>mail.subject===t.boardEmailSubject&&mail.text?.includes(`Mail en`)).length,{timeout:20000}).toBe(1);
  const sentAddress=mailsTo('manager@example.com').find(mail=>mail.subject===t.boardEmailSubject&&mail.text?.includes(`Mail en`));
  expect(sentAddress?.raw).toMatch(new RegExp(`^Content-Language: en$`,'m'));

  // A card emailed in lands at the top of Doing, live on the page, and its activity says it was emailed.
  expect((await deliver(request,await address.inputValue(),{from:'manager@example.com',subject:`Emailed en`,text:'From the inbox'})).status).toBe(201);
  const doingList=inner.locator('.list').filter({has:inner.locator('.list-name',{hasText:'Doing'})});
  await expect(doingList.locator('.card').first()).toContainText(`Emailed en`);
  await inner.locator('#board-menu-back').click();
  await inner.locator('#menu-activity').click();
  await expect(inner.getByText(fill(t.didCardEmailed,'مدير',`Emailed en`,'Doing'))).toBeVisible();

  // An Observer, who may not comment, sees the feature as disabled, and is given no address.
  await observer.page.goto(`${frame}/b/${board}`);
  const seen=inside(observer.page);
  await openPanel(seen,t,'email');
  await expect(seen.locator('#board-email-disabled')).toHaveText(t.boardEmailNoComment);
  await expect(seen.locator('#board-email-address')).toHaveCount(0);
  await observer.page.screenshot({path:test.info().outputPath(`board-email-observer-en.png`)});
 } finally {
  await Promise.all([admin.context.close(),member.context.close(),observer.context.close()]);
 }
});

test(`a board's report is emailed as its person chose in Automation › Reports, to them or to every member (#3704)`,async({browser})=>{
 const admin=await signedIn(browser,'reviewer@example.com');
 const observer=await signedIn(browser,'multi@example.com');
 try {
  const name=`Report mail ${Date.now()}`;
  const board=(await call(admin.request,'POST','boards',{name})).body.id as string;
  expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
  expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.multi,role:'observer'})).status).toBe(201);
  const doing=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Doing'})).body.id as string;
  const late=(await call(admin.request,'POST',`lists/${doing}/cards`,{name:'Late brief'})).body.id as string;
  expect((await call(admin.request,'PATCH',`cards/${late}`,{dates:{start:null,due:new Date(Date.now()-2*86400000).toISOString(),repeat:null,reminder:null}})).status).toBe(200);

  // The Admin chooses Overdue cards daily, to every member of the board, in the Reports view's Email and To.
  await admin.page.goto(`${frame}/b/${board}?automation=reports`);
  const inner=inside(admin.page);
  const emails=inner.getByRole('region',{name:en.reportEmails});
  const every=emails.getByRole('combobox',{name:fill(en.reportEmailEvery,en.reportOverdue)});
  const to=emails.getByRole('combobox',{name:fill(en.reportEmailTo,en.reportOverdue)});
  await expect(to).toBeDisabled();
  // The view drawn again while Daily is still being saved (its rules read, a move between its views) shows Daily once it
  // is saved, never the No email read before it (#3845). Once saved, and before the page hears so, the choice is held
  // unsettled (chosen as if an hour on), so no pass of the report loop, however slow the runner, can see it settle.
  let heard=()=>{}, release=()=>{};
  const putHeard=new Promise<void>(go=>{ heard=go; }), held=new Promise<void>(go=>{ release=go; });
  const choices=`**/api/boards/${board}/report-emails`;
  await admin.page.route(choices,async route=>{
   if(route.request().method()!=='PUT') return route.fallback();
   heard();
   await held;
   const response=await route.fetch();
   await query(`update plan_board.report_emails set chosen_at=now()+interval '1 hour' where board_id='${board}' and what='overdue'`);
   await route.fulfill({response});
  });
  await every.selectOption({label:en.reportEvery_day});
  await putHeard;
  await inner.locator('[data-auv="reports"]').click();
  release();
  await expect(every).toHaveValue('day');
  await expect(to).toBeEnabled();
  await admin.page.unroute(choices);
  // A choice not yet settled is not sent: the report loop passes twice and sends nothing, so the Admin is not sent it alone
  // while they go on to choose whom it goes to. Choosing again settles it anew from now, which the sending below proves.
  const subject=new RegExp(`^${name}: ${en.reportNameOverdue.replace('{0}','.+')}$`);
  await workerPasses(['Plan board reports']);
  expect(mailsTo('reviewer@example.com').filter(mail=>subject.test(mail.subject??'')).length).toBe(0);
  await to.selectOption({label:en.reportTo_members});
  await expect(inner.locator('#status')).toHaveText(en.reportEmailSaved);
  // Sent within moments to each member with an address: the Admin, the Member and the Observer.
  for(const address of ['reviewer@example.com','manager@example.com','multi@example.com'])
   await expect.poll(()=>mailsTo(address).filter(mail=>subject.test(mail.subject??'')).length,{timeout:20000}).toBe(1);
  const sent=mailsTo('manager@example.com').find(mail=>subject.test(mail.subject??''));
  expect(sent?.text).toContain(`Late brief`);
  expect(sent?.text).toContain(`/c/rs-learning/plan/c/${late}`);
  // Marked sent, so due again only a day on (the worker's interval is the unit test's, plan-board-report-emails.test.mjs).
  await expect.poll(async()=>(await laneRowsAsync(`select sent_at from plan_board.report_emails where board_id='${board}' and what='overdue'`))[0]?.sent_at).toBeTruthy();

  // An Observer chooses for themselves alone: their To offers only Me, and the store refuses All board members.
  await observer.page.goto(`${frame}/b/${board}?automation=reports`);
  const theirs=inside(observer.page).getByRole('region',{name:en.reportEmails});
  await expect(theirs.getByRole('combobox',{name:fill(en.reportEmailTo,en.reportMine)}).locator('option')).toHaveText([en.reportTo_me]);
  expect((await call(observer.request,'PUT',`boards/${board}/report-emails`,{what:'mine',every:'week',to:'members'})).status).toBe(403);
  expect((await call(observer.request,'PUT',`boards/${board}/report-emails`,{what:'mine',every:'week',to:'me',zone:'Africa/Cairo'})).body).toEqual({what:'mine',every:'week',to:'me'});

  // Put away: No email, and nothing is sent any more.
  await every.selectOption({label:en.reportEvery_none});
  await expect(to).toBeDisabled();
  expect((await call(admin.request,'GET',`boards/${board}/report-emails`)).body).toEqual({sends:true,reports:[]});
  await admin.page.screenshot({path:test.info().outputPath(`report-emails-en.png`)});
 } finally {
  await Promise.all([admin.context.close(),observer.context.close()]);
 }
});
