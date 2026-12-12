import { test, expect, freshSeed, laneRows } from './fresh-seed';
import type { APIRequestContext, Browser, BrowserContext, Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { dbContainerOf, planBoardKey } from './lane.mjs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { signIn } from './sign-in';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';

const catalogues=cataloguesOf('addons/plan-board/messages');

// #1377 (spec #1365 story 89): the Plan board's notifications. What someone does on a board reaches the people it is
// about, and no one else: a mention, being put on or taken off a Plan card or a checklist item, a change of a card they
// follow (its members and whoever watches it, its list or its board), a card added to a list or board they watch, being
// put on a board or given another role there, and a due date coming. They reach the Plan board's own bell, grouped by
// card, counted while unread, marked read one at a time, by card or all at once, and filtered; and, once the person
// allows it, the browser's own push shows them on the desktop. First at the Add-on's HTTP interface through gtmworks's
// gate, then as people see it in the browser, in English and in Arabic. gtmworks's Inbox is not touched.
const people={
 omar:'20000000-0000-0000-0000-000000000001', manager:'20000000-0000-0000-0000-000000000002', reviewer:'20000000-0000-0000-0000-000000000003',
 viewer:'20000000-0000-0000-0000-000000000004', multi:'20000000-0000-0000-0000-000000000005', layla:'30000000-0000-0000-0000-000000000005',
};
const named:Record<string,string>=Object.fromEntries(Object.entries(people).map(([name,id])=>[id,name]));
/**
 * The install's push keys (push.mjs), loaded as Node loads the Add-on and not through Playwright's transform, so a spec
 * in the same worker that loads the Add-on's store natively still finds every export of push.mjs (#1799).
 */
const pushKeys=async(key:string)=>(await import(pathToFileURL(resolve('addons/plan-board/push.mjs')).href) as typeof import('../addons/plan-board/push.mjs')).pushKeys(key);
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
// A person who only calls the Add-on's API signs in at gtmworks's home: the Plan board's page is of no use to the test,
// and each page load asks the gate's sign-in and Role checks for the Add-on's 54 files (#2216).
const home='/c/rs-learning/home';
const en=catalogues.en;
const ar=catalogues.ar;
const query=(sql:string)=>execFileSync('docker',['exec','-i',dbContainerOf(),'psql','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-qc',sql],{encoding:'utf8'});
const fill=(said:string,...values:string[])=>said.replace(/\{(\d+)\}/g,(_,index)=>values[Number(index)]??'');

test.describe.configure({mode:'serial'});
// The desktop's notifications are the browser's own: the suite's headless shell refuses every site notifications, so
// this file runs in Chromium's own headless mode (installed with it), which shows them once they are allowed.
test.use({channel:'chromium'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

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
/** The highest notification id so far, to read what a step made. */
const lastNote=()=>Number(laneRows('select coalesce(max(id),0)::bigint as id from plan_board.notifications')[0].id);
/** Who each notification since `after` went to, and its kind, by the person's seed name, sorted. */
const toldSince=(after:number)=>laneRows(`select person_id,kind from plan_board.notifications where id>${after} order by id`)
 .map(row=>`${named[row.person_id as string]??row.person_id} ${row.kind}`).sort();

test('through the gate, each notification reaches the people it is about and no one else, and each person reads and marks their own',async({browser})=>{
 const admin=await signedIn(browser,'reviewer@example.com',home);
 const member=await signedIn(browser,'manager@example.com',home);
 const observer=await signedIn(browser,'multi@example.com',home);
 const viewer=await signedIn(browser,'viewer@example.com',home);
 const owner=await signedIn(browser,'omar@example.com',home);
 try {
  // A board of the Company made by a Contributor, its Admin, with a Member and an Observer; the Company's Viewer and
  // Administrator read it, being Members of the Company.
  const board=(await call(admin.request,'POST','boards',{name:'Notices'})).body.id as string;
  expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
  expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.multi,role:'observer'})).status).toBe(201);
  const ideas=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const doing=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Doing'})).body.id as string;
  const card=(await call(admin.request,'POST',`lists/${ideas}/cards`,{name:'Brief'})).body.id as string;
  // The Observer watches the card, the Viewer the board; the Company's Administrator follows nothing. Making a board,
  // its lists and a card, and watching, tells no one; the two put on the board are told of it.
  expect((await call(observer.request,'PUT',`cards/${card}/watch`,{watching:true})).status).toBe(200);
  expect((await call(viewer.request,'PUT',`boards/${board}/watch`,{watching:true})).status).toBe(200);
  expect(toldSince(0)).toEqual(['manager addedToBoard','multi addedToBoard']);

  let at=lastNote();
  const step=async(done:Promise<{status:number,body:unknown}>,told:string[])=>{
   const answer=await done;
   expect(answer.status,JSON.stringify(answer.body)).toBeLessThan(300);
   expect(toldSince(at)).toEqual([...told].sort());
   at=lastNote();
  };
  // Put on the card: the person put on it, and whoever follows it, of someone put on it.
  await step(call(admin.request,'POST',`cards/${card}/members`,{person:people.manager}),['manager addedToCard','multi memberAddedToCard','viewer memberAddedToCard']);
  // A comment that mentions the card's member: they are told of the mention alone; whoever watches the card or its
  // board, of the comment; not its author, nor the Company's Administrator, who follows nothing.
  await step(call(admin.request,'POST',`cards/${card}/comments`,{body:`Ready [@مدير](mention:${people.manager})?`}),
   ['manager mentioned','multi commented','viewer commented']);
  // Its member moves it to another list: whoever follows it but them. Moved within its list, it tells no one.
  await step(call(member.request,'PATCH',`cards/${card}`,{list:doing,position:16384}),['multi cardMoved','viewer cardMoved']);
  await step(call(member.request,'PATCH',`cards/${card}`,{list:doing,position:8192}),[]);
  // A list watched: a card added to it tells its watcher and the board's, not the one who added it.
  expect((await call(member.request,'PATCH',`lists/${doing}`,{watching:true})).status).toBe(200);
  await step(call(admin.request,'POST',`lists/${doing}/cards`,{name:'Post'}),['manager cardAdded','viewer cardAdded']);
  // A due date set, the card marked complete, archived and sent back, a link attached: every follower but who did it.
  const due=new Date(Date.now()+7*24*3600*1000).toISOString();
  const followers=['manager','multi','viewer'];
  await step(call(admin.request,'PATCH',`cards/${card}`,{dates:{start:null,due,repeat:null,reminder:null}}),followers.map(one=>`${one} dueChanged`));
  await step(call(admin.request,'PATCH',`cards/${card}`,{complete:true,due}),followers.map(one=>`${one} cardCompleted`));
  await step(call(admin.request,'PATCH',`cards/${card}`,{archived:true}),followers.map(one=>`${one} cardArchived`));
  await step(call(admin.request,'PATCH',`cards/${card}`,{archived:false}),followers.map(one=>`${one} cardRestored`));
  await step(call(admin.request,'POST',`cards/${card}/attachments`,{url:'https://example.com/brief',name:'The brief'}),followers.map(one=>`${one} attachmentAdded`));
  // A checklist item given to someone: them alone.
  await step(call(admin.request,'POST',`cards/${card}/checklists`,{name:'Steps'}),[]);
  const checklist=laneRows(`select id from plan_board.checklists where card_id='${card}'`)[0].id as string;
  await step(call(admin.request,'POST',`checklists/${checklist}/items`,{name:'Draft'}),[]);
  const itemId=laneRows(`select id from plan_board.checklist_items where checklist_id='${checklist}'`)[0].id as string;
  await step(call(admin.request,'PATCH',`items/${itemId}`,{member:people.manager}),['manager itemAssigned']);
  // The item ticked and unticked, and given a due date (its member told too, being the card's): every follower.
  await step(call(admin.request,'PATCH',`items/${itemId}`,{checked:true}),followers.map(one=>`${one} itemChecked`));
  await step(call(admin.request,'PATCH',`items/${itemId}`,{checked:false}),followers.map(one=>`${one} itemUnchecked`));
  await step(call(admin.request,'PATCH',`items/${itemId}`,{due}),followers.map(one=>`${one} itemDueChanged`));
  // A description that newly mentions someone: them of the mention, the other followers of the description; the same
  // mention again, every follower of the description.
  await step(call(admin.request,'PATCH',`cards/${card}`,{description:`For [@عضو](mention:${people.multi})`}),['multi mentioned','manager cardDescribed','viewer cardDescribed']);
  await step(call(admin.request,'PATCH',`cards/${card}`,{description:`For [@عضو](mention:${people.multi}) today`}),followers.map(one=>`${one} cardDescribed`));
  // Renamed, and its due date removed: every follower.
  await step(call(admin.request,'PATCH',`cards/${card}`,{name:'The brief'}),followers.map(one=>`${one} cardRenamed`));
  await step(call(admin.request,'PATCH',`cards/${card}`,{name:'Brief'}),followers.map(one=>`${one} cardRenamed`));
  await step(call(admin.request,'PATCH',`cards/${card}`,{dates:{start:null,due:null,repeat:null,reminder:null}}),followers.map(one=>`${one} dueRemoved`));
  // Copied with its members: they are put on the copy; whoever watches its list or the board, of a card added.
  expect((await call(admin.request,'POST',`cards/${card}/copy`,{name:'Brief again',keep:['members'],list:doing,position:65536})).status).toBe(201);
  expect(toldSince(at)).toEqual(['manager addedToCard','viewer cardAdded']);
  at=lastNote();
  // Taken off the card: them, and whoever else follows it, of someone taken off (the Member still watches its list).
  await step(call(admin.request,'DELETE',`cards/${card}/members/${people.manager}`),['manager removedFromCard','multi memberRemovedFromCard','viewer memberRemovedFromCard']);
  // A list added, archived and restored: whoever watches the board (or the list).
  const later=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Later'})).body.id as string;
  expect(toldSince(at)).toEqual(['viewer listAdded']);
  at=lastNote();
  await step(call(admin.request,'PATCH',`lists/${later}`,{archived:true}),['viewer listArchived']);
  await step(call(admin.request,'PATCH',`lists/${later}`,{archived:false}),['viewer listRestored']);
  // The board closed and reopened: its members.
  await step(call(admin.request,'PATCH',`boards/${board}`,{closed:true}),['manager boardClosed','multi boardClosed']);
  await step(call(admin.request,'PATCH',`boards/${board}`,{closed:false}),['manager boardReopened','multi boardReopened']);
  // A Member of the Company joins it (its Company editing on): its Admins.
  expect((await call(admin.request,'PATCH',`boards/${board}`,{companyEditing:true})).status).toBe(200);
  at=lastNote();
  await step(call(owner.request,'POST',`boards/${board}/join`),['reviewer memberJoined']);
  // Put on the board, given another role there and taken off it (still reading the Company's board): them alone.
  await step(call(admin.request,'POST',`boards/${board}/members`,{person:people.layla,role:'member'}),['layla addedToBoard']);
  await step(call(admin.request,'PATCH',`boards/${board}/members/${people.layla}`,{role:'observer'}),['layla boardRole']);
  await step(call(admin.request,'DELETE',`boards/${board}/members/${people.layla}`),['layla removedFromBoard']);
  // Reacting to a comment tells its author; an edit, whoever it newly mentions (no one, when it mentions no one new).
  const comment=laneRows(`select id from plan_board.comments where card_id='${card}'`)[0].id as string;
  await step(call(member.request,'PUT',`comments/${comment}/reactions`,{emoji:'👍',on:true}),['reviewer reacted']);
  await step(call(admin.request,'PATCH',`comments/${comment}`,{body:`Ready [@مدير](mention:${people.manager}) [@عضو](mention:${people.multi})?`}),['multi mentioned']);
  await step(call(admin.request,'PATCH',`comments/${comment}`,{body:'Ready?'}),[]);

  // A due date coming: its reminder reaches the card's members and watchers who read the board, as a notification.
  const soon=(await call(admin.request,'POST',`lists/${ideas}/cards`,{name:'Launch'})).body.id as string;
  await call(admin.request,'POST',`cards/${soon}/members`,{person:people.manager});
  await call(observer.request,'PUT',`cards/${soon}/watch`,{watching:true});
  at=lastNote();
  await call(admin.request,'PATCH',`cards/${soon}`,{dates:{start:null,due:new Date(Date.now()+60*60*1000).toISOString(),repeat:null,reminder:120}});
  await expect.poll(()=>toldSince(at).filter(one=>one.endsWith('dueSoon')),{timeout:15000}).toEqual(['manager dueSoon','multi dueSoon']);
  at=lastNote();

  // A board made private: a Member of the Company who is not on it no longer reads it, so is no longer told of it, and
  // no longer reads what they were told of it. The Member, taken off the card, still watches the list it is in.
  expect((await call(viewer.request,'GET','notifications')).body.notifications.length).toBeGreaterThan(0);
  await step(call(admin.request,'PATCH',`boards/${board}`,{visibility:'private'}),['manager boardVisibility','multi boardVisibility','omar boardVisibility']);
  await step(call(admin.request,'POST',`cards/${card}/comments`,{body:'Private now'}),['manager commented','multi commented']);
  expect((await call(viewer.request,'GET','notifications')).body).toEqual({unread:0,notifications:[]});
  // Asking to join the private board: its Admins.
  await step(call(viewer.request,'POST',`boards/${board}/requests`),['reviewer joinAsked']);

  // The Member's own: newest first, with who did it, the card and board by name now, and the comment as it is now.
  const mine=(await call(member.request,'GET','notifications')).body;
  expect(mine.unread).toBe(mine.notifications.length);
  expect(mine.notifications.map((one:{kind:string})=>one.kind)).toEqual(['commented','boardVisibility','dueSoon','dueChanged','addedToCard','boardReopened','boardClosed','removedFromCard','addedToCard','dueRemoved',
   'cardRenamed','cardRenamed','cardDescribed','cardDescribed','itemDueChanged','itemUnchecked','itemChecked','itemAssigned','attachmentAdded','cardRestored',
   'cardArchived','cardCompleted','dueChanged','cardAdded','mentioned','addedToCard','addedToBoard']);
  const mention=mine.notifications.find((one:{kind:string})=>one.kind==='mentioned');
  expect(mention).toMatchObject({read:false,board:{id:board,name:'Notices'},card:{id:card,name:'Brief'},actor:{id:people.reviewer,name:'مراجع'},about:{comment,text:'Ready?'}});
  // Filtered, and only the unread.
  expect((await call(member.request,'GET','notifications?filter=mentions')).body.notifications.map((one:{id:number})=>one.id)).toEqual([mention.id]);
  expect((await call(member.request,'GET','notifications?filter=dates')).body.notifications.map((one:{kind:string})=>one.kind)).toEqual(['dueSoon','dueChanged','dueRemoved','itemDueChanged','dueChanged']);
  expect((await call(member.request,'GET','notifications?filter=assigned')).body.notifications.map((one:{kind:string})=>one.kind)).toEqual(['addedToCard','removedFromCard','addedToCard','itemAssigned','addedToCard']);
  expect((await call(member.request,'GET','notifications?filter=comments')).body.notifications.map((one:{about:{text:string}})=>one.about.text)).toEqual(['Private now']);
  expect((await call(member.request,'GET','notifications?filter=nothing')).status).toBe(400);
  // One marked read, and unread again; another's is not theirs to mark, nor to read.
  expect((await call(member.request,'PUT',`notifications/${mention.id}`,{read:true})).body).toEqual({id:mention.id,read:true,unread:mine.unread-1});
  expect((await call(member.request,'GET','notifications?unread=1')).body.notifications.some((one:{id:number})=>one.id===mention.id)).toBe(false);
  expect((await call(member.request,'PUT',`notifications/${mention.id}`,{read:false})).body.unread).toBe(mine.unread);
  expect((await call(observer.request,'PUT',`notifications/${mention.id}`,{read:true})).status).toBe(404);
  expect((await call(owner.request,'GET','notifications')).body.notifications.map((one:{kind:string})=>one.kind)).toEqual(['boardVisibility']);
  expect((await call(member.request,'PUT',`notifications/${mention.id}`,{read:'yes'})).status).toBe(400);
  // A card's all read, then all of them; a Viewer marks their own.
  const ofCard=mine.notifications.filter((one:{card:{id:string}|null})=>one.card?.id===card).length;
  expect((await call(member.request,'POST','notifications/read',{card})).body).toEqual({unread:mine.unread-ofCard});
  expect((await call(member.request,'POST','notifications/read',{})).body).toEqual({unread:0});
  expect((await call(observer.request,'POST','notifications/read',{})).body).toEqual({unread:0});
  expect((await call(viewer.request,'POST','notifications/read',{})).status).toBe(200);

  // A browser allowed: a push service's address on the web and the browser's keys, in the person's language; anything
  // else is refused, and a Viewer allows theirs too.
  const keys={p256dh:Buffer.concat([Buffer.from([4]),Buffer.alloc(64,7)]).toString('base64url'),auth:Buffer.alloc(16,9).toString('base64url')};
  for(const [endpoint,given,reason] of [['http://push.example.com/x',keys,'pushAddressInvalid'],['https://127.0.0.1/x',keys,'pushAddressInvalid'],
   ['https://supabase-kong:8000/x',keys,'pushAddressInvalid'],['https://push.example.com/x',{...keys,auth:'short'},'pushKeysInvalid']] as const) {
   expect(await call(viewer.request,'PUT','push',{endpoint,keys:given})).toEqual({status:400,body:{error:reason}});
  }
  expect((await call(viewer.request,'PUT','push',{endpoint:'https://push.example.com/viewer',keys})).body).toEqual({subscribed:true});
  expect(laneRows(`select person_id,language from plan_board.push_subscriptions where endpoint='https://push.example.com/viewer'`)).toEqual([{person_id:people.viewer,language:'en'}]);
  expect((await call(viewer.request,'DELETE','push',{endpoint:'https://push.example.com/viewer'})).body).toEqual({subscribed:false});
  expect(laneRows('select count(*)::int as n from plan_board.push_subscriptions')).toEqual([{n:0}]);
  // A browser another person of the Company allowed is forgotten when the person signed in to it now names that person,
  // its push address, when it was given to them and the mark of a push to them there, which only a push carries (its
  // service worker, #1799).
  expect((await call(member.request,'PUT','push',{endpoint:'https://push.example.com/shared',keys})).body).toEqual({subscribed:true});
  const given=()=>laneRows(`select company_id,(extract(epoch from made_at)*1000000)::bigint::text as made from plan_board.push_subscriptions`)[0] as {company_id:string,made:string};
  const {company_id:company,made}=given();
  const {mark}=await pushKeys(planBoardKey);
  const shared='https://push.example.com/shared';
  const asked=(person:string,when:string,given:unknown)=>call(viewer.request,'DELETE','push',{endpoint:shared,person,made:when,mark:given});
  // Without the push's mark, or with a mark of a push to someone else, elsewhere or to another registration, nothing
  // goes: the address alone is no proof.
  for(const wrong of [undefined,'',mark(company,people.multi,shared,made),mark(company,people.manager,'https://push.example.com/other',made),
   mark(company,people.manager,shared,'1'),(await pushKeys('ab'.repeat(32))).mark(company,people.manager,shared,made)]) {
   expect(await asked(people.manager,made,wrong)).toEqual({status:403,body:{error:'pushMarkInvalid'}});
  }
  expect(await call(viewer.request,'DELETE','push',{endpoint:shared,person:people.manager,mark:mark(company,people.manager,shared,made)})).toEqual({status:403,body:{error:'pushMarkInvalid'}});
  // Named as the person whose it is not (any more): the row stays, and the answer says nothing went.
  expect((await asked(people.multi,made,mark(company,people.multi,shared,made))).body).toEqual({subscribed:false,forgotten:false});
  expect((await call(viewer.request,'DELETE','push',{endpoint:shared})).body).toEqual({subscribed:false});
  expect(laneRows('select person_id from plan_board.push_subscriptions')).toEqual([{person_id:people.manager}]);
  expect((await call(viewer.request,'DELETE','push',{endpoint:shared,person:'not a person',made,mark:''})).body).toEqual({error:'personInvalid'});
  // The same person gave the browser again since: a push sent before that forgets nothing.
  expect((await call(member.request,'PUT','push',{endpoint:shared,keys})).body).toEqual({subscribed:true});
  const again=given().made;
  expect(again).not.toBe(made);
  expect((await asked(people.manager,made,mark(company,people.manager,shared,made))).body).toEqual({subscribed:false,forgotten:false});
  expect(laneRows('select person_id from plan_board.push_subscriptions')).toEqual([{person_id:people.manager}]);
  // A push to that registration: the row goes.
  expect((await asked(people.manager,again,mark(company,people.manager,shared,again))).body).toEqual({subscribed:false,forgotten:true});
  expect(laneRows('select count(*)::int as n from plan_board.push_subscriptions')).toEqual([{n:0}]);

  // A page load tells the Add-on of the browser again only to renew it (#2078): another person signed in to a browser
  // the Member turned on renews nothing, it stays the Member's and is off for them; the Member's own renewal keeps it
  // theirs, given when it was. Turned on by the other person, it is theirs, and the Member's renewal takes it back no more.
  expect((await call(viewer.request,'PUT','push',{endpoint:shared,keys,refresh:true})).body).toEqual({subscribed:false});
  expect(laneRows('select count(*)::int as n from plan_board.push_subscriptions')).toEqual([{n:0}]);
  expect((await call(member.request,'PUT','push',{endpoint:shared,keys})).body).toEqual({subscribed:true});
  const turnedOn=given().made;
  expect((await call(viewer.request,'PUT','push',{endpoint:shared,keys,refresh:true})).body).toEqual({subscribed:false});
  expect(laneRows('select person_id from plan_board.push_subscriptions')).toEqual([{person_id:people.manager}]);
  expect((await call(member.request,'PUT','push',{endpoint:shared,keys,refresh:true})).body).toEqual({subscribed:true});
  expect(given().made).toBe(turnedOn);
  expect((await call(viewer.request,'PUT','push',{endpoint:shared,keys})).body).toEqual({subscribed:true});
  expect((await call(member.request,'PUT','push',{endpoint:shared,keys,refresh:true})).body).toEqual({subscribed:false});
  expect(laneRows('select person_id from plan_board.push_subscriptions')).toEqual([{person_id:people.viewer}]);
  expect((await call(viewer.request,'DELETE','push',{endpoint:shared})).body).toEqual({subscribed:false});
 } finally { for(const one of [admin,member,observer,viewer,owner]) await one.context.close(); }
});

test('the database keeps each Company to its own notifications and browsers (row-level security)',async()=>{
 const rs='10000000-0000-0000-0000-000000000001', aleem='10000000-0000-0000-0000-000000000003';
 const asAddon=(company:string|null,sql:string)=>execFileSync('docker',['exec','-i',dbContainerOf(),'psql','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-qtA'],
  {encoding:'utf8',stdio:['pipe','pipe','pipe'],input:`begin; set local role plan_board;${company?` select set_config('plan_board.company','${company}',true);`:''}\n${sql};\nrollback;`}).trim().split('\n').at(-1);
 expect(Number(asAddon(rs,'select count(*) from plan_board.notifications'))).toBeGreaterThan(0);
 expect(asAddon(aleem,'select count(*) from plan_board.notifications')).toBe('0');
 expect(asAddon(null,'select count(*) from plan_board.notifications')).toBe('0');
 expect(()=>asAddon(aleem,`insert into plan_board.push_subscriptions(company_id,person_id,endpoint,p256dh,auth,language) values ('${rs}','${people.manager}','https://push.example.com/x','${'A'.repeat(87)}','${'A'.repeat(22)}','en')`)).toThrow(/row-level security/);
});

/**
 * The reader's service worker, with the calls it makes to show a notification noted as they settle. Chrome writes a
 * notification to its database and then displays it; a read of the registration's notifications that arrives in between
 * makes Chrome treat the notification as obsolete and delete it, so no later read finds it (#1833). Chrome's own promise
 * settles with the display, so a read made after it is safe.
 */
async function watchingShown(context:BrowserContext,scope:string) {
 const worker=context.serviceWorkers().find(one=>one.url().endsWith(`${scope}/sw.js`));
 if(!worker) throw new Error('The Plan board\'s service worker is not running.');
 await worker.evaluate(()=>{
  const shown:{at:number,count:number,error:string|null}=((self as unknown as {shown?:{at:number,count:number,error:string|null}}).shown={at:0,count:0,error:null});
  const real=ServiceWorkerRegistration.prototype.showNotification;
  ServiceWorkerRegistration.prototype.showNotification=function(this:ServiceWorkerRegistration,...args:Parameters<ServiceWorkerRegistration['showNotification']>) {
   return real.apply(this,args).then(made=>{ shown.at=Date.now(); shown.count++; return made; },(error:unknown)=>{ shown.error=String(error); throw error; });
  };
 });
 return () => worker.evaluate(()=>(self as unknown as {shown:{at:number,count:number,error:string|null}}).shown);
}

/** The browser's push, as headless Chromium has no push service: a subscription with its own keys, as one gives it. */
const pushService=()=>{
 const b64=(bytes:Uint8Array)=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
 const unb64=(text:string)=>Uint8Array.from(atob(text.replace(/-/g,'+').replace(/_/g,'/')),char=>char.charCodeAt(0)).buffer;
 let held:unknown=null;
 PushManager.prototype.getSubscription=async function() { return held as PushSubscription|null; };
 PushManager.prototype.subscribe=async function(options?:PushSubscriptionOptionsInit) {
  const pair=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
  const point=new Uint8Array(await crypto.subtle.exportKey('raw',pair.publicKey));
  const auth=crypto.getRandomValues(new Uint8Array(16));
  const endpoint=`https://push.invalid/send/${b64(crypto.getRandomValues(new Uint8Array(12)))}`;
  held={endpoint,options:{applicationServerKey:unb64(String(options?.applicationServerKey))},toJSON:()=>({endpoint,keys:{p256dh:b64(point),auth:b64(auth)}}),unsubscribe:async()=>{ held=null; return true; }};
  return held as PushSubscription;
 };
};

/**
 * The browser's push as pushService gives it, kept by the browser across its page loads as a push service's is (#2078):
 * the subscription is held in the origin's storage, so a page loaded after another person signs in finds it.
 */
const keptPushService=()=>{
 const b64=(bytes:Uint8Array)=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
 const unb64=(text:string)=>Uint8Array.from(atob(text.replace(/-/g,'+').replace(/_/g,'/')),char=>char.charCodeAt(0)).buffer;
 const place='plan-board-test-push';
 const held=()=>{
  const kept=localStorage.getItem(place);
  if(!kept) return null;
  const {endpoint,p256dh,auth,key}=JSON.parse(kept);
  return {endpoint,options:{applicationServerKey:unb64(key)},toJSON:()=>({endpoint,keys:{p256dh,auth}}),unsubscribe:async()=>{ localStorage.removeItem(place); return true; }} as unknown as PushSubscription;
 };
 PushManager.prototype.getSubscription=async function() { return held(); };
 PushManager.prototype.subscribe=async function(options?:PushSubscriptionOptionsInit) {
  const pair=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
  const p256dh=b64(new Uint8Array(await crypto.subtle.exportKey('raw',pair.publicKey)));
  const auth=b64(crypto.getRandomValues(new Uint8Array(16)));
  const endpoint=`https://push.invalid/send/${b64(crypto.getRandomValues(new Uint8Array(12)))}`;
  localStorage.setItem(place,JSON.stringify({endpoint,p256dh,auth,key:String(options?.applicationServerKey)}));
  return held()!;
 };
};

for(const language of ['en','ar'] as const) {
 const t=language==='ar'?ar:en;
 test(`a Member reads their notifications in the bell, grouped by card, marks them read, filters them and turns on desktop notifications, in ${language==='en'?'English':'Arabic'}`,async({browser})=>{
  query(`update public.people set language='${language}' where id in ('${people.reviewer}','${people.manager}')`);
  query('delete from plan_board.notifications; delete from plan_board.push_subscriptions');
  const author=await signedIn(browser,'reviewer@example.com',home);
  const reader=await signedIn(browser,'manager@example.com');
  await reader.context.grantPermissions(['notifications'],{origin:new URL(reader.page.url()).origin});
  await reader.context.addInitScript(pushService);
  try {
   const board=(await call(author.request,'POST','boards',{name:`Plan ${language}`})).body.id as string;
   expect((await call(author.request,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
   const list=(await call(author.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
   const brief=(await call(author.request,'POST',`lists/${list}/cards`,{name:'Brief'})).body.id as string;
   const launch=(await call(author.request,'POST',`lists/${list}/cards`,{name:'Launch'})).body.id as string;
   await call(author.request,'POST',`cards/${brief}/comments`,{body:`Look [@مدير](mention:${people.manager})`});
   await call(author.request,'POST',`cards/${launch}/members`,{person:people.manager});
   await call(author.request,'POST',`cards/${brief}/members`,{person:people.manager});

   // The bell on the Plan board's home page counts what is unread: put on the board, put on two cards, mentioned.
   await reader.page.goto(frame);
   const inner=inside(reader.page);
   await expect(inner.locator('html')).toHaveAttribute('dir',language==='ar'?'rtl':'ltr');
   const bell=inner.getByRole('button',{name:fill(t.notificationsUnread,'4')});
   await expect(bell).toBeVisible();
   await bell.click();
   const panel=inner.getByRole('dialog',{name:t.notificationsTitle});
   await expect(panel).toBeVisible();
   // Grouped by card, the card whose notification is newest first: Brief (added, mentioned), then Launch (added), then
   // the board's own (put on it).
   const groups=panel.locator('.bell-group');
   await expect(groups).toHaveCount(3);
   await expect(groups.nth(0).locator('.bell-group-name')).toHaveText('Brief');
   await expect(groups.nth(0).locator('.bell-group-board')).toContainText(`Plan ${language}`);
   await expect(groups.nth(0).locator('.bell-note-text')).toHaveText([fill(t.noteAddedToCard,'مراجع','Brief'),fill(t.noteMentioned,'مراجع','Brief')]);
   await expect(groups.nth(0).locator('.bell-note-quote')).toHaveText(['Look @مدير']);
   // Every notification is in the panel: no more are offered.
   await expect(panel.getByRole('button',{name:t.moreNotifications})).toBeHidden();
   await expect(groups.nth(1).locator('.bell-note-text')).toHaveText([fill(t.noteAddedToCard,'مراجع','Launch')]);
   await expect(groups.nth(2).locator('.bell-group-name')).toHaveText(fill(t.noteBoardGroup,`Plan ${language}`));
   await expect(groups.nth(2).locator('.bell-note-text')).toHaveText([fill(t.noteAddedToBoard,'مراجع',`Plan ${language}`,t.roleMember)]);

   // A new one arrives as it is made, while the panel is open.
   await call(author.request,'POST',`cards/${launch}/attachments`,{url:'https://example.com/launch',name:'Plan.pdf'});
   await expect(inner.getByRole('button',{name:fill(t.notificationsUnread,'5')})).toBeVisible();
   await expect(groups.nth(0).locator('.bell-group-name')).toHaveText('Launch');
   await expect(groups.nth(0).locator('.bell-note-text').first()).toHaveText(fill(t.noteAttachmentAdded,'مراجع','Launch','Plan.pdf'));

   // Filtered to mentions: the mention alone.
   await panel.getByRole('combobox',{name:t.noteFilter}).selectOption({label:t.noteFilterMentions});
   await expect(panel.locator('.bell-note')).toHaveCount(1);
   await expect(panel.locator('.bell-note-text')).toHaveText(fill(t.noteMentioned,'مراجع','Brief'));
   await panel.getByRole('combobox',{name:t.noteFilter}).selectOption({label:t.noteFilterAll});
   await expect(panel.locator('.bell-note')).toHaveCount(5);

   // One marked read: the count goes down, and Only show unread leaves it out; marked unread again, it is back.
   const mentionNote=panel.locator('.bell-note[data-kind="mentioned"]');
   await mentionNote.getByRole('button',{name:t.markRead}).click();
   await expect(inner.getByRole('button',{name:fill(t.notificationsUnread,'4')})).toBeVisible();
   await expect(mentionNote).not.toHaveClass(/unread/);
   await panel.getByRole('checkbox',{name:t.onlyUnread}).check();
   await expect(panel.locator('.bell-note')).toHaveCount(4);
   await panel.getByRole('checkbox',{name:t.onlyUnread}).uncheck();
   await mentionNote.getByRole('button',{name:t.markUnread}).click();
   await expect(inner.getByRole('button',{name:fill(t.notificationsUnread,'5')})).toBeVisible();
   // A card's group marked read: its notifications alone.
   await panel.getByRole('button',{name:fill(t.markCardRead,'Launch')}).click();
   await expect(inner.getByRole('button',{name:fill(t.notificationsUnread,'3')})).toBeVisible();
   expect(laneRows(`select count(*)::int as n from plan_board.notifications where card_id='${launch}' and read_at is null`)).toEqual([{n:0}]);

   // Desktop notifications: the browser asks first (allowed here), then this browser is the Member's, in their language.
   await panel.getByRole('button',{name:t.desktopOn}).click();
   await expect(panel.getByText(t.desktopIsOn)).toBeVisible();
   await expect(panel.getByRole('button',{name:t.desktopOff})).toBeVisible();
   expect(laneRows('select person_id,language,endpoint like \'https://push.invalid/send/%\' as push from plan_board.push_subscriptions'))
    .toEqual([{person_id:people.manager,language,push:true}]);
   // The push service brings a notification: the service worker shows it, as the Add-on wrote it.
   const cdp=await reader.context.newCDPSession(reader.page);
   const registrations:Array<{registrationId:string,scopeURL:string,isDeleted:boolean}>=[];
   cdp.on('ServiceWorker.workerRegistrationUpdated',({registrations:updated})=>registrations.push(...updated));
   await cdp.send('ServiceWorker.enable');
   await expect.poll(()=>registrations.filter(one=>!one.isDeleted&&one.scopeURL.endsWith(`${addon}/`)).length,{timeout:10000}).toBeGreaterThan(0);
   const registration=registrations.find(one=>!one.isDeleted&&one.scopeURL.endsWith(`${addon}/`))!;
   // The notification is read once the worker's own showNotification has settled: a read before the browser has displayed
   // it makes Chrome delete it, and then no read finds it (#1833, watchingShown).
   const shown=await watchingShown(reader.context,addon);
   const said=fill(t.noteCommented,'مراجع','Brief');
   await cdp.send('ServiceWorker.deliverPushMessage',{origin:new URL(registration.scopeURL).origin,registrationId:registration.registrationId,
    data:JSON.stringify({title:`Plan ${language}`,body:said,path:`c/${brief}`,tag:`card-${brief}`,lang:language,for:people.manager,neutral:t.pushNeutral})});
   const addonFrame=reader.page.frames().find(one=>one.url().includes(addon))!;
   await expect.poll(async()=>{ const {at,error}=await shown(); if(error) throw new Error(`The service worker could not show the notification: ${error}`); return at; },{timeout:10000}).toBeGreaterThan(0);
   await expect.poll(()=>addonFrame.evaluate(async()=>(await (await navigator.serviceWorker.getRegistration(new URL('sw.js',document.baseURI).href))!.getNotifications()).map(one=>[one.title,one.body,one.tag,one.dir])),{timeout:10000}).
    toEqual([[`Plan ${language}`,said,`card-${brief}`,language==='ar'?'rtl':'ltr']]);
   // Turned off: this browser is no longer theirs.
   await panel.getByRole('button',{name:t.desktopOff}).click();
   await expect(panel.getByText(t.desktopTurnedOff)).toBeVisible();
   expect(laneRows('select count(*)::int as n from plan_board.push_subscriptions')).toEqual([{n:0}]);

   // A notification opens its card at its own address, and is read.
   await panel.locator('.bell-note[data-kind="mentioned"] .bell-note-open').click();
   await expect(reader.page).toHaveURL(new RegExp(`${frame}/c/${brief}$`));
   await expect(inside(reader.page).getByRole('dialog',{name:'Brief'})).toBeVisible();
   await expect(inside(reader.page).getByRole('button',{name:fill(t.notificationsUnread,'2')})).toBeVisible();
   // The card closed, mark all as read: nothing unread is left, and the bell says only its name.
   await reader.page.keyboard.press('Escape');
   await expect(inside(reader.page).getByRole('dialog',{name:'Brief'})).toBeHidden();
   await inside(reader.page).getByRole('button',{name:fill(t.notificationsUnread,'2')}).click();
   await inside(reader.page).getByRole('dialog',{name:t.notificationsTitle}).getByRole('button',{name:t.markAllRead}).click();
   await expect(inside(reader.page).getByRole('button',{name:t.notifications,exact:true})).toBeVisible();
   expect(laneRows(`select count(*)::int as n from plan_board.notifications where person_id='${people.manager}' and read_at is null`)).toEqual([{n:0}]);
   await reader.page.screenshot({path:test.info().outputPath(`bell-${language}.png`)});
  } finally { for(const one of [author,reader]) await one.context.close(); }
 });
}

test('a push reaches a browser\'s desktop as it was written only while its person is signed in there; otherwise the neutral line, and another person signed in there ends it (#1799)',async({browser})=>{
 query(`update public.people set language='en' where id in ('${people.reviewer}','${people.manager}')`);
 query('delete from plan_board.notifications; delete from plan_board.push_subscriptions');
 const reader=await signedIn(browser,'manager@example.com');
 await reader.context.grantPermissions(['notifications'],{origin:new URL(reader.page.url()).origin});
 await reader.context.addInitScript(pushService);
 try {
  await reader.page.goto(frame);
  await inside(reader.page).getByRole('button',{name:en.notifications,exact:true}).click();
  const panel=inside(reader.page).getByRole('dialog',{name:en.notificationsTitle});
  await panel.getByRole('button',{name:en.desktopOn}).click();
  await expect(panel.getByText(en.desktopIsOn)).toBeVisible();
  const [row]=laneRows(`select endpoint,person_id,company_id,(extract(epoch from made_at)*1000000)::bigint::text as made from plan_board.push_subscriptions`);
  expect(row.person_id).toBe(people.manager);

  const cdp=await reader.context.newCDPSession(reader.page);
  const registrations:Array<{registrationId:string,scopeURL:string,isDeleted:boolean}>=[];
  cdp.on('ServiceWorker.workerRegistrationUpdated',({registrations:updated})=>registrations.push(...updated));
  await cdp.send('ServiceWorker.enable');
  await expect.poll(()=>registrations.filter(one=>!one.isDeleted&&one.scopeURL.endsWith(`${addon}/`)).length,{timeout:10000}).toBeGreaterThan(0);
  const registration=registrations.find(one=>!one.isDeleted&&one.scopeURL.endsWith(`${addon}/`))!;
  const card='71000000-0000-4000-8000-000000000001';
  const installKeys=await pushKeys(planBoardKey);
  // The push as the Add-on writes it for the Member's browser (push-out.mjs).
  const deliver=(endpoint=row.endpoint)=>cdp.send('ServiceWorker.deliverPushMessage',{origin:new URL(registration.scopeURL).origin,registrationId:registration.registrationId,
   data:JSON.stringify({title:'Launch plan',body:fill(en.noteMentioned,'Sara','Brief'),path:`c/${card}`,tag:`card-${card}`,id:1,lang:'en',
    for:people.manager,neutral:en.pushNeutral,endpoint,made:row.made,mark:installKeys.mark(String(row.company_id),people.manager,String(endpoint),String(row.made))})});
  // Each push is read once the worker's own showNotification has settled, as the bell test does (#1833, #2370): a read
  // before Chrome has displayed the notification makes Chrome delete it, and then no read finds it.
  const watching=await watchingShown(reader.context,addon);
  const deliverAndAwaitShown=async(endpoint=row.endpoint)=>{
   const before=(await watching()).count;
   await deliver(endpoint);
   // The worker asks once more when the browser rejects a notification (sw.js), so a recorded error is told only when no
   // call succeeded.
   try { await expect.poll(async()=>(await watching()).count,{timeout:10000}).toBeGreaterThan(before); } catch(wait) {
    const {error}=await watching();
    throw new Error(`${(wait as Error).message}${error?` (the service worker could not show the notification: ${error})`:''}`);
   }
  };
  /** The notifications the browser shows now, each closed once read. */
  const shown=()=>{
   const addonFrame=reader.page.frames().find(one=>one.url().includes(addon))!;
   return addonFrame.evaluate(async()=>{
    const all=await (await navigator.serviceWorker.getRegistration(new URL('sw.js',document.baseURI).href))!.getNotifications();
    for(const one of all) one.close();
    return all.map(one=>[one.title,one.body,one.tag]);
   });
  };
  const seen=async()=>{ let got:string[][]=[]; await expect.poll(async()=>(got=await shown()).length,{timeout:10000}).toBeGreaterThan(0); return got; };

  // The same person signed in: the board's name and the sentence, as before.
  await deliverAndAwaitShown();
  expect(await seen()).toEqual([['Launch plan','Sara mentioned you on Brief',`card-${card}`]]);

  // Their session ended (its cookies gone): the neutral line alone, and the browser stays theirs for when they are back.
  await reader.context.clearCookies();
  await deliverAndAwaitShown();
  expect(await seen()).toEqual([[en.pushNeutral,'','plan-board']]);
  expect(laneRows('select person_id from plan_board.push_subscriptions')).toEqual([{person_id:people.manager}]);

  // Another person signs in to the same browser: the neutral line, and the first person's subscription is gone.
  await signIn(reader.page,'reviewer@example.com',frame);
  await expect(inside(reader.page).getByRole('button',{name:en.notifications,exact:true})).toBeVisible();
  await deliverAndAwaitShown();
  expect(await seen()).toEqual([[en.pushNeutral,'','plan-board']]);
  await expect.poll(()=>laneRows('select count(*)::int as n from plan_board.push_subscriptions'),{timeout:10000}).toEqual([{n:0}]);

  // The person signed in now allows desktop notifications there. A late push for the first person, at the address that
  // is theirs now, shows the neutral line and leaves their subscription theirs.
  await reader.page.goto(frame);
  await inside(reader.page).getByRole('button',{name:en.notifications,exact:true}).click();
  await panel.getByRole('button',{name:en.desktopOn}).click();
  await expect(panel.getByText(en.desktopIsOn)).toBeVisible();
  const [theirs]=laneRows(`select endpoint,person_id from plan_board.push_subscriptions`);
  expect(theirs.person_id).toBe(people.reviewer);
  await deliverAndAwaitShown(theirs.endpoint);
  expect(await seen()).toEqual([[en.pushNeutral,'','plan-board']]);
  expect(laneRows('select endpoint,person_id from plan_board.push_subscriptions')).toEqual([theirs]);
 } finally { await reader.context.close(); }
});

test('a browser\'s desktop notifications stay their person\'s when another person signs in there, off for them until they turn them on, then theirs alone (#2078)',async({browser})=>{
 query(`update public.people set language='en' where id in ('${people.reviewer}','${people.manager}')`);
 query('delete from plan_board.notifications; delete from plan_board.push_subscriptions');
 const reader=await signedIn(browser,'manager@example.com');
 await reader.context.grantPermissions(['notifications'],{origin:new URL(reader.page.url()).origin});
 await reader.context.addInitScript(keptPushService);
 try {
  await reader.page.goto(frame);
  await inside(reader.page).getByRole('button',{name:en.notifications,exact:true}).click();
  const panel=inside(reader.page).getByRole('dialog',{name:en.notificationsTitle});
  await panel.getByRole('button',{name:en.desktopOn}).click();
  await expect(panel.getByText(en.desktopIsOn)).toBeVisible();
  const [first]=laneRows('select endpoint,person_id from plan_board.push_subscriptions');
  expect(first.person_id).toBe(people.manager);

  // Another person signs in to the same browser and opens the Plan board: its load tells the Add-on of the browser, which
  // renews nothing of the Member's. The browser stays the Member's, and the bell shows desktop notifications off.
  await reader.context.clearCookies();
  const renewed=reader.page.waitForResponse(answer=>answer.url().endsWith('/api/push')&&answer.request().method()==='PUT');
  await signIn(reader.page,'reviewer@example.com',frame);
  expect(await (await renewed).json()).toEqual({subscribed:false});
  expect(laneRows('select endpoint,person_id from plan_board.push_subscriptions')).toEqual([first]);
  await inside(reader.page).getByRole('button',{name:en.notifications,exact:true}).click();
  await expect(panel.getByRole('button',{name:en.desktopOn})).toBeVisible();
  await expect(panel.getByText(en.desktopIsOn)).toBeHidden();

  // They turn them on: the browser is theirs, and the Member gets nothing there afterwards.
  await panel.getByRole('button',{name:en.desktopOn}).click();
  await expect(panel.getByText(en.desktopIsOn)).toBeVisible();
  expect(laneRows('select endpoint,person_id from plan_board.push_subscriptions')).toEqual([{endpoint:first.endpoint,person_id:people.reviewer}]);
  expect(laneRows(`select count(*)::int as n from plan_board.push_subscriptions where person_id='${people.manager}'`)).toEqual([{n:0}]);
 } finally { await reader.context.close(); }
});
