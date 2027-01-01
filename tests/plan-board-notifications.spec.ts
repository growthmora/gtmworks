import { test, expect, freshSeed, laneRowsAsync, laneRunAsync as query } from './fresh-seed';
import { doorOf } from './doors';
import type { APIRequestContext, Browser, Page } from '@playwright/test';
import { planBoardKey } from './lane.mjs';
import { createECDH, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { messages as appMessages } from '../lib/i18n.mjs';
import { settled } from './settled';
import { signIn } from './sign-in';
import { keptPushService, pushService, watchingShown } from './plan-board-push';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { isolated } from '../addons/plan-board/public/page/note-words.js';
import { pushKeys } from '../addons/plan-board/push.mjs';

// The Plan board's service worker shows a push, and the Device app's stands beside it, through that door too (playwright.config.ts).
test.use({serviceWorkers:'allow'});
const catalogues=cataloguesOf('addons/plan-board/messages');

// #1377 (spec #1365 story 89): the Plan board's notifications. What someone does on a board reaches the people it is
// about, and no one else: a mention, being put on or taken off a Plan card or a checklist item, a change of a card they
// follow (its members and whoever watches it, its list or its board), a card added to a list or board they watch, being
// put on a board or given another role there, and a due date coming. They reach the Plan board's own bell, grouped by
// card, counted while unread, marked read one at a time, by card or all at once, and filtered; and, once the person
// allows it, the browser's own push shows them on the desktop. First at the Add-on's HTTP interface through gtmworks's
// gate, then as people see it in the browser, in English. gtmworks's Inbox is not touched.
const people={
 omar:'20000000-0000-0000-0000-000000000001', manager:'20000000-0000-0000-0000-000000000002', reviewer:'20000000-0000-0000-0000-000000000003',
 viewer:'20000000-0000-0000-0000-000000000004', multi:'20000000-0000-0000-0000-000000000005', layla:'30000000-0000-0000-0000-000000000005',
};
const named:Record<string,string>=Object.fromEntries(Object.entries(people).map(([name,id])=>[id,name]));
const frame='/c/pq-learning/plan', addon='/c/pq-learning/plan/addon';
// A person who only calls the Add-on's API signs in at gtmworks's home: the Plan board's page is of no use to the test,
// and each page load asks the gate's sign-in and Role checks for the Add-on's 54 files (#2216).
const home='/c/pq-learning/home';
const en=catalogues.en;
const accountWords=JSON.parse(readFileSync('lib/messages/areas/settings-account.en.json','utf8')) as Record<string,string>;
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
/** The notifications since `after`, by id: each one's id, and who it went to, by the person's seed name, and its kind. */
const notesSince=async (after:number)=>(await laneRowsAsync(`select id,person_id,kind from plan_board.notifications where id>${after} order by id`))
 .map(row=>({id:Number(row.id),to:`${named[row.person_id as string]??row.person_id} ${row.kind}`}));
/** Each note's person and kind, sorted. */
const toldOf=(notes:{to:string}[])=>notes.map(one=>one.to).sort();

test('through the gate, each notification reaches the people it is about and no one else, and each person reads and marks their own',async({browser})=>{
 // The five sign in at once, each in their own browser: one after another they took a quarter of the test's time, and on a
 // loaded shard the whole journey ran past its 60 s (#2114).
 const [admin,member,observer,viewer,owner]=await Promise.all(['reviewer','manager','multi','viewer','omar'].map(name=>signedIn(browser,`${name}@example.com`,home)));
 // Who each notification since the last read went to, and its kind, sorted, and the mark moved past them, so the next read
 // starts after them (a bare call only moves it). A step's notifications are written in its request's own transaction, so
 // one read of the lane's database a step, each a `docker exec`, is enough (#2114): a second read for the highest id took
 // the rest of the time.
 let at=0;
 const told=async ()=>{ const notes=await notesSince(at); at=notes.at(-1)?.id??at; return toldOf(notes); };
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
  expect(await told()).toEqual(['manager addedToBoard','multi addedToBoard']);

  const step=async(done:Promise<{status:number,body:unknown}>,expected:string[])=>{
   const answer=await done;
   expect(answer.status,JSON.stringify(answer.body)).toBeLessThan(300);
   expect(await told()).toEqual([...expected].sort());
  };
  // Put on the card: the person put on it, and whoever follows it, of someone put on it.
  await step(call(admin.request,'POST',`cards/${card}/members`,{person:people.manager}),['manager addedToCard','multi memberAddedToCard','viewer memberAddedToCard']);
  // A comment that mentions the card's member: they are told of the mention alone; whoever watches the card or its
  // board, of the comment; not its author, nor the Company's Administrator, who follows nothing.
  await step(call(admin.request,'POST',`cards/${card}/comments`,{body:`Ready [@Marta](mention:${people.manager})?`}),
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
  const checklist=(await laneRowsAsync(`select id from plan_board.checklists where card_id='${card}'`))[0].id as string;
  await step(call(admin.request,'POST',`checklists/${checklist}/items`,{name:'Draft'}),[]);
  const itemId=(await laneRowsAsync(`select id from plan_board.checklist_items where checklist_id='${checklist}'`))[0].id as string;
  await step(call(admin.request,'PATCH',`items/${itemId}`,{member:people.manager}),['manager itemAssigned']);
  // The item ticked and unticked, and given a due date (its member told too, being the card's): every follower.
  await step(call(admin.request,'PATCH',`items/${itemId}`,{checked:true}),followers.map(one=>`${one} itemChecked`));
  await step(call(admin.request,'PATCH',`items/${itemId}`,{checked:false}),followers.map(one=>`${one} itemUnchecked`));
  await step(call(admin.request,'PATCH',`items/${itemId}`,{due}),followers.map(one=>`${one} itemDueChanged`));
  // A description that newly mentions someone: them of the mention, the other followers of the description; the same
  // mention again, every follower of the description.
  await step(call(admin.request,'PATCH',`cards/${card}`,{description:`For [@Milo](mention:${people.multi})`}),['multi mentioned','manager cardDescribed','viewer cardDescribed']);
  await step(call(admin.request,'PATCH',`cards/${card}`,{description:`For [@Milo](mention:${people.multi}) today`}),followers.map(one=>`${one} cardDescribed`));
  // Renamed, and its due date removed: every follower.
  await step(call(admin.request,'PATCH',`cards/${card}`,{name:'The brief'}),followers.map(one=>`${one} cardRenamed`));
  await step(call(admin.request,'PATCH',`cards/${card}`,{name:'Brief'}),followers.map(one=>`${one} cardRenamed`));
  await step(call(admin.request,'PATCH',`cards/${card}`,{dates:{start:null,due:null,repeat:null,reminder:null}}),followers.map(one=>`${one} dueRemoved`));
  // Copied with its members: they are put on the copy; whoever watches its list or the board, of a card added.
  expect((await call(admin.request,'POST',`cards/${card}/copy`,{name:'Brief again',keep:['members'],list:doing,position:65536})).status).toBe(201);
  expect(await told()).toEqual(['manager addedToCard','viewer cardAdded']);
  // Taken off the card: them, and whoever else follows it, of someone taken off (the Member still watches its list).
  await step(call(admin.request,'DELETE',`cards/${card}/members/${people.manager}`),['manager removedFromCard','multi memberRemovedFromCard','viewer memberRemovedFromCard']);
  // A list added, archived and restored: whoever watches the board (or the list).
  const later=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Later'})).body.id as string;
  expect(await told()).toEqual(['viewer listAdded']);
  await step(call(admin.request,'PATCH',`lists/${later}`,{archived:true}),['viewer listArchived']);
  await step(call(admin.request,'PATCH',`lists/${later}`,{archived:false}),['viewer listRestored']);
  // The board closed and reopened: its members.
  await step(call(admin.request,'PATCH',`boards/${board}`,{closed:true}),['manager boardClosed','multi boardClosed']);
  await step(call(admin.request,'PATCH',`boards/${board}`,{closed:false}),['manager boardReopened','multi boardReopened']);
  // A Member of the Company joins it (its Company editing on): its Admins.
  expect((await call(admin.request,'PATCH',`boards/${board}`,{companyEditing:true})).status).toBe(200);
  await told();
  await step(call(owner.request,'POST',`boards/${board}/join`),['reviewer memberJoined']);
  // Put on the board, given another role there and taken off it (still reading the Company's board): them alone.
  await step(call(admin.request,'POST',`boards/${board}/members`,{person:people.layla,role:'member'}),['layla addedToBoard']);
  await step(call(admin.request,'PATCH',`boards/${board}/members/${people.layla}`,{role:'observer'}),['layla boardRole']);
  await step(call(admin.request,'DELETE',`boards/${board}/members/${people.layla}`),['layla removedFromBoard']);
  // Reacting to a comment tells its author; an edit, whoever it newly mentions (no one, when it mentions no one new).
  const comment=(await laneRowsAsync(`select id from plan_board.comments where card_id='${card}'`))[0].id as string;
  await step(call(member.request,'PUT',`comments/${comment}/reactions`,{emoji:'👍',on:true}),['reviewer reacted']);
  await step(call(admin.request,'PATCH',`comments/${comment}`,{body:`Ready [@Marta](mention:${people.manager}) [@Milo](mention:${people.multi})?`}),['multi mentioned']);
  await step(call(admin.request,'PATCH',`comments/${comment}`,{body:'Ready?'}),[]);

  // A due date coming: its reminder reaches the card's members and watchers who read the board, as a notification.
  const soon=(await call(admin.request,'POST',`lists/${ideas}/cards`,{name:'Launch'})).body.id as string;
  await call(admin.request,'POST',`cards/${soon}/members`,{person:people.manager});
  await call(observer.request,'PUT',`cards/${soon}/watch`,{watching:true});
  await told();
  await call(admin.request,'PATCH',`cards/${soon}`,{dates:{start:null,due:new Date(Date.now()+60*60*1000).toISOString(),repeat:null,reminder:120}});
  await expect.poll(async ()=>toldOf(await notesSince(at)).filter(one=>one.endsWith('dueSoon')),{timeout:15000}).toEqual(['manager dueSoon','multi dueSoon']);
  await told();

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
  expect(mention).toMatchObject({read:false,board:{id:board,name:'Notices'},card:{id:card,name:'Brief'},actor:{id:people.reviewer,name:'Rita'},about:{comment,text:'Ready?'}});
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
  // How many are unread on each card and in all, and a board's own marked together, however far past the newest fifty they are.
  const queued=async()=>(await call(member.request,'GET','notifications?cards=1')).body as {unread:number,cards:Record<string,number>};
  const counted=await queued();
  await query(`insert into plan_board.notifications(company_id,person_id,board_id,card_id,actor_id,kind) select n.company_id,n.person_id,n.board_id,case when g>60 then n.card_id end,n.actor_id,case when g>60 then n.kind else 'boardReopened' end from plan_board.notifications n,generate_series(1,62) g where n.id=${mention.id}`);
  expect(await queued()).toMatchObject({unread:counted.unread+62,cards:{...counted.cards,[card]:counted.cards[card]+2}});
  const {marked}=(await call(member.request,'POST',`boards/${board}/notifications/read`,{})).body;
  expect(marked.length).toBeGreaterThanOrEqual(60);
  expect((await queued()).cards).toEqual({...counted.cards,[card]:counted.cards[card]+2});
  // As it was before them.
  expect((await call(member.request,'POST','notifications/unread',{ids:marked})).status).toBe(200);
  await query(`delete from plan_board.notifications where id>${mine.notifications[0].id} and person_id='${people.manager}'`);
  // A card's all read, then all of them; a Viewer marks their own.
  const ofCard=mine.notifications.filter((one:{card:{id:string}|null})=>one.card?.id===card).length;
  expect((await call(member.request,'POST','notifications/read',{card})).body).toEqual(expect.objectContaining({unread:mine.unread-ofCard}));
  expect((await call(member.request,'POST','notifications/read',{})).body).toEqual(expect.objectContaining({unread:0}));
  expect((await call(observer.request,'POST','notifications/read',{})).body).toEqual(expect.objectContaining({unread:0}));
  expect((await call(viewer.request,'POST','notifications/read',{})).status).toBe(200);

  // A browser allowed: a push service's address on the web and the browser's keys; anything
  // else is refused, and a Viewer allows theirs too.
  const keys={p256dh:Buffer.concat([Buffer.from([4]),Buffer.alloc(64,7)]).toString('base64url'),auth:Buffer.alloc(16,9).toString('base64url')};
  for(const [endpoint,given,reason] of [['http://push.example.com/x',keys,'pushAddressInvalid'],['https://127.0.0.1/x',keys,'pushAddressInvalid'],
   ['https://supabase-kong:8000/x',keys,'pushAddressInvalid'],['https://push.example.com/x',{...keys,auth:'short'},'pushKeysInvalid']] as const) {
   expect(await call(viewer.request,'PUT','push',{endpoint,keys:given})).toEqual({status:400,body:{error:reason}});
  }
  expect((await call(viewer.request,'PUT','push',{endpoint:'https://push.example.com/viewer',keys})).body).toEqual({subscribed:true});
  expect((await laneRowsAsync(`select person_id from public.push_subscriptions where endpoint='https://push.example.com/viewer'`))).toEqual([{person_id:people.viewer}]);
  expect((await call(viewer.request,'DELETE','push',{endpoint:'https://push.example.com/viewer'})).body).toEqual({subscribed:false});
  expect((await laneRowsAsync('select count(*)::int as n from public.push_subscriptions'))).toEqual([{n:0}]);
  // A browser another person of the Company allowed is forgotten when the person signed in to it now names that person,
  // its push address, when it was given to them and the mark of a push to them there, which only a push carries (its
  // service worker, #1799).
  expect((await call(member.request,'PUT','push',{endpoint:'https://push.example.com/shared',keys})).body).toEqual({subscribed:true});
  const given=async ()=>(await laneRowsAsync(`select company_id,(extract(epoch from made_at)*1000000)::bigint::text as made from public.push_subscriptions`))[0] as {company_id:string,made:string};
  const {company_id:company,made}=await given();
  const {mark}=pushKeys(planBoardKey);
  const shared='https://push.example.com/shared';
  const asked=(person:string,when:string,given:unknown)=>call(viewer.request,'DELETE','push',{endpoint:shared,person,made:when,mark:given});
  // Without the push's mark, or with a mark of a push to someone else, elsewhere or to another registration, nothing
  // goes: the address alone is no proof.
  for(const wrong of [undefined,'',mark(company,people.multi,shared,made),mark(company,people.manager,'https://push.example.com/other',made),
   mark(company,people.manager,shared,'1'),pushKeys('ab'.repeat(32)).mark(company,people.manager,shared,made)]) {
   expect(await asked(people.manager,made,wrong)).toEqual({status:403,body:{error:'pushMarkInvalid'}});
  }
  expect(await call(viewer.request,'DELETE','push',{endpoint:shared,person:people.manager,mark:mark(company,people.manager,shared,made)})).toEqual({status:403,body:{error:'pushMarkInvalid'}});
  // Named as the person whose it is not (any more): the row stays, and the answer says nothing went.
  expect((await asked(people.multi,made,mark(company,people.multi,shared,made))).body).toEqual({subscribed:false,forgotten:false});
  expect((await call(viewer.request,'DELETE','push',{endpoint:shared})).body).toEqual({subscribed:false});
  expect((await laneRowsAsync('select person_id from public.push_subscriptions'))).toEqual([{person_id:people.manager}]);
  expect((await call(viewer.request,'DELETE','push',{endpoint:shared,person:'not a person',made,mark:''})).body).toEqual({error:'personInvalid'});
  // The same person gave the browser again since: a push sent before that forgets nothing.
  expect((await call(member.request,'PUT','push',{endpoint:shared,keys})).body).toEqual({subscribed:true});
  const again=(await given()).made;
  expect(again).not.toBe(made);
  expect((await asked(people.manager,made,mark(company,people.manager,shared,made))).body).toEqual({subscribed:false,forgotten:false});
  expect((await laneRowsAsync('select person_id from public.push_subscriptions'))).toEqual([{person_id:people.manager}]);
  // A push to that registration: the row goes.
  expect((await asked(people.manager,again,mark(company,people.manager,shared,again))).body).toEqual({subscribed:false,forgotten:true});
  expect((await laneRowsAsync('select count(*)::int as n from public.push_subscriptions'))).toEqual([{n:0}]);

  // A page load tells the Add-on of the browser again only to renew it (#2078): another person signed in to a browser
  // the Member turned on renews nothing, it stays the Member's and is off for them; the Member's own renewal keeps it
  // theirs, given when it was. Turned on by the other person, it is theirs, and the Member's renewal takes it back no more.
  expect((await call(viewer.request,'PUT','push',{endpoint:shared,keys,refresh:true})).body).toEqual({subscribed:false});
  expect((await laneRowsAsync('select count(*)::int as n from public.push_subscriptions'))).toEqual([{n:0}]);
  expect((await call(member.request,'PUT','push',{endpoint:shared,keys})).body).toEqual({subscribed:true});
  const turnedOn=(await given()).made;
  expect((await call(viewer.request,'PUT','push',{endpoint:shared,keys,refresh:true})).body).toEqual({subscribed:false});
  expect((await laneRowsAsync('select person_id from public.push_subscriptions'))).toEqual([{person_id:people.manager}]);
  expect((await call(member.request,'PUT','push',{endpoint:shared,keys,refresh:true})).body).toEqual({subscribed:true});
  expect((await given()).made).toBe(turnedOn);
  expect((await call(viewer.request,'PUT','push',{endpoint:shared,keys})).body).toEqual({subscribed:true});
  expect((await call(member.request,'PUT','push',{endpoint:shared,keys,refresh:true})).body).toEqual({subscribed:false});
  expect((await laneRowsAsync('select person_id from public.push_subscriptions'))).toEqual([{person_id:people.viewer}]);
  // A subscription made again on a page load (the install's push key changed) names the address it had: the browser stays
  // theirs at its new address, given anew, only when the old one was theirs; the Member naming the Viewer's moves nothing.
  const remade=`${shared}-remade`;
  expect((await call(member.request,'PUT','push',{endpoint:remade,keys,refresh:true,previous:shared})).body).toEqual({subscribed:false});
  expect((await laneRowsAsync('select person_id,endpoint from public.push_subscriptions'))).toEqual([{person_id:people.viewer,endpoint:shared}]);
  expect((await call(viewer.request,'PUT','push',{endpoint:remade,keys,refresh:true,previous:shared})).body).toEqual({subscribed:true});
  expect((await laneRowsAsync('select person_id,endpoint from public.push_subscriptions'))).toEqual([{person_id:people.viewer,endpoint:remade}]);
  expect((await call(viewer.request,'DELETE','push',{endpoint:remade})).body).toEqual({subscribed:false});
 } finally { for(const one of [admin,member,observer,viewer,owner]) await one.context.close(); }
});

test('Mark all as read answers the ids it marked, one that came after the list was read included, and its Undo marks exactly those back in one write, the person\'s own alone (#3732)',async({browser})=>{
 const member=await signedIn(browser,'manager@example.com',home);
 try {
  // A board the Member and the Observer both read, with a card, each with one unread notification.
  const board=(await call(member.request,'POST','boards',{name:'Undo marks'})).body.id as string;
  expect((await call(member.request,'POST',`boards/${board}/members`,{person:people.multi,role:'observer'})).status).toBe(201);
  const list=(await call(member.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(member.request,'POST',`lists/${list}/cards`,{name:'Undo card'})).body.id as string;
  const company='10000000-0000-0000-0000-000000000001';
  const note=async(person:string,read=false)=>Number(await query(`insert into plan_board.notifications(company_id,person_id,board_id,card_id,actor_id,kind,about,read_at)
   values ('${company}','${person}','${board}','${card}','${people.multi}','commented','{}',${read?'now()':'null'}) returning id`));
  await query(`update plan_board.notifications set read_at=now() where person_id in ('${people.manager}','${people.multi}') and read_at is null`);
  const first=await note(people.manager);
  const read=(await call(member.request,'GET','notifications?unread=1')).body.notifications.map((one:{id:number})=>one.id);
  expect(read).toEqual([first]);
  // One comes after the bell read the list, and the Observer has one read already, on the same card.
  const late=await note(people.manager), others=await note(people.multi,true);
  const marked=(await call(member.request,'POST','notifications/read',{})).body;
  expect(marked).toEqual({unread:0,marked:[first,late]});
  // The Undo names the Observer's too: it is not the Member's, so it stays as it is.
  expect((await call(member.request,'POST','notifications/unread',{ids:[...marked.marked,others]})).body).toEqual({unread:2,unmarked:[first,late]});
  expect(await laneRowsAsync(`select id,read_at is null as unread from plan_board.notifications where id in (${first},${late},${others}) order by id`))
   .toEqual([{id:first,unread:true},{id:late,unread:true},{id:others,unread:false}]);
  // A card's own marks only its card's, and answers them; anything but a list of ids is refused.
  expect((await call(member.request,'POST','notifications/read',{card})).body).toEqual({unread:0,marked:[first,late]});
  for(const ids of [undefined,'1',[0],[1.5],['1'],Array.from({length:10001},(_,index)=>index+1)]) expect((await call(member.request,'POST','notifications/unread',{ids})).body).toEqual({error:'idsInvalid'});
  // As many ids as the bell offers an Undo for, each as long as an id gets, pass the route's body limit (past 64 KiB): none
  // is the person's, so none is marked back.
  const most=Array.from({length:10000},(_,index)=>Number.MAX_SAFE_INTEGER-index);
  expect(JSON.stringify({ids:most}).length).toBeGreaterThan(64*1024);
  const answer=await call(member.request,'POST','notifications/unread',{ids:most});
  expect(answer.status).toBe(200);
  expect(answer.body).toMatchObject({unmarked:[]});
 } finally { await member.context.close(); }
});

test('the database keeps each Company to its own notifications and browsers (row-level security)',async()=>{
 const pq='10000000-0000-0000-0000-000000000001', alder='10000000-0000-0000-0000-000000000003';
 const asAddon=async(company:string|null,sql:string)=>(await query(`begin; set local role plan_board;${company?` select set_config('plan_board.company','${company}',true);`:''}\n${sql};\nrollback;`)).split('\n').at(-1);
 expect(Number((await asAddon(pq,'select count(*) from plan_board.notifications')))).toBeGreaterThan(0);
 expect((await asAddon(alder,'select count(*) from plan_board.notifications'))).toBe('0');
 expect((await asAddon(null,'select count(*) from plan_board.notifications'))).toBe('0');
 // The browsers are gtmworks's own rows (#4439): the Add-on reads its own Company's alone, and writes none.
 await query(`insert into public.push_subscriptions(company_id,person_id,endpoint,p256dh,auth) values ('${pq}','${people.manager}','https://push.example.com/rls','${'A'.repeat(87)}','${'A'.repeat(22)}')`);
 try {
  for(const [company,count] of [[pq,'1'],[alder,'0'],[null,'0']] as const) expect(await asAddon(company,`select count(*) from public.push_subscriptions where endpoint='https://push.example.com/rls'`)).toBe(count);
  await expect(asAddon(pq,`update public.push_subscriptions set person_id='${people.viewer}'`)).rejects.toThrow(/permission denied/);
 } finally { await query(`delete from public.push_subscriptions where endpoint='https://push.example.com/rls'`); }
});

const t=appMessages;
const settingsOf=(page:Page)=>page.getByRole('main',{name:'Settings'});
const unreadCount=(page:Page,count:number)=>page.getByRole('button',{name:fill(t.bellUnread,String(count))});

test(`a Member reads their notifications in the app's one bell, grouped by card, marks them read, filters them, and a notification made while the Plan board is open shows at once`,async({browser})=>{
 await query('delete from plan_board.notifications; delete from public.push_subscriptions');
 const author=await signedIn(browser,'reviewer@example.com',home);
 const reader=await signedIn(browser,'manager@example.com');
 try {
  const board=(await call(author.request,'POST','boards',{name:`Plan en`})).body.id as string;
  expect((await call(author.request,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
  const list=(await call(author.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const brief=(await call(author.request,'POST',`lists/${list}/cards`,{name:'Brief'})).body.id as string;
  const launch=(await call(author.request,'POST',`lists/${list}/cards`,{name:'Launch'})).body.id as string;
  await call(author.request,'POST',`cards/${brief}/comments`,{body:`Look [@Marta](mention:${people.manager})`});
  await call(author.request,'POST',`cards/${launch}/members`,{person:people.manager});
  await call(author.request,'POST',`cards/${brief}/members`,{person:people.manager});

  // The one bell is gtmworks's, in the app bar; the Plan board's own is gone.
  await reader.page.goto(frame);
  const inner=inside(reader.page);
  await expect(inner.locator('#bell')).toHaveCount(0);
  const bell=unreadCount(reader.page,4);
  await expect(bell).toBeVisible({timeout:10000});
  await expect(inner.locator('html')).toHaveAttribute('lang','en');
  await bell.click();
  const panel=reader.page.getByRole('dialog',{name:t.bellLabel});
  await expect(panel).toBeVisible();
  await settled(panel,'the bell');
  // Grouped by card, the card whose notification is newest first: Brief (added, mentioned), then Launch (added), then
  // the board's own (put on it).
  const groups=panel.locator('.bell-group');
  await expect(groups).toHaveCount(3);
  await expect(groups.nth(0).locator('.bell-group__t')).toContainText('Brief');
  await expect(groups.nth(0).locator('.bell-group__b')).toContainText(`Plan en`);
  await expect(groups.nth(0).locator('.bell-note__said')).toHaveText([fill(en.noteAddedToCard,isolated('Rita'),'Brief'),fill(en.noteMentioned,isolated('Rita'),'Brief')]);
  await expect(groups.nth(0).locator('.bell-note__quote')).toHaveText(['Look @Marta']);
  // Every notification is in the panel: no more are offered.
  await expect(panel.getByRole('button',{name:t.bellMore})).toBeHidden();
  await expect(groups.nth(1).locator('.bell-note__said')).toHaveText([fill(en.noteAddedToCard,isolated('Rita'),'Launch')]);
  await expect(groups.nth(2).locator('.bell-group__t')).toContainText(fill(en.noteBoardGroup,`Plan en`));
  await expect(groups.nth(2).locator('.bell-note__said')).toHaveText([fill(en.noteAddedToBoard,isolated('Rita'),`Plan en`,en.roleMember)]);

  // A new one arrives as it is made, while the panel is open, within a few seconds rather than the once-a-minute count.
  const made=Date.now();
  await call(author.request,'POST',`cards/${launch}/attachments`,{url:'https://example.com/launch',name:'Plan.pdf'});
  await expect(unreadCount(reader.page,5)).toBeVisible({timeout:5000});
  expect(Date.now()-made).toBeLessThan(5000);
  await expect(groups.nth(0).locator('.bell-group__t')).toContainText('Launch');
  await expect(groups.nth(0).locator('.bell-note__said').first()).toHaveText(fill(en.noteAttachmentAdded,isolated('Rita'),'Launch','Plan.pdf'));

  // Filtered to mentions: the mention alone.
  await panel.getByRole('button',{name:t.bellFilterMentions}).click();
  await settled(panel,'the bell');
  await expect(panel.locator('.bell-note')).toHaveCount(1);
  await expect(panel.locator('.bell-note__said')).toHaveText(fill(en.noteMentioned,isolated('Rita'),'Brief'));
  await panel.getByRole('button',{name:t.bellFilterAll,exact:true}).click();
  await settled(panel,'the bell');
  await expect(panel.locator('.bell-note')).toHaveCount(5);

  // One marked read: the count goes down, and Only unread leaves it out; marked unread again, it is back.
  const mentionNote=panel.locator('.bell-note[data-kind="mentioned"]');
  await mentionNote.getByRole('button',{name:t.bellMarkRead}).click();
  await expect(unreadCount(reader.page,4)).toBeVisible();
  await expect(mentionNote).not.toHaveClass(/is-unread/);
  await panel.getByRole('switch',{name:t.bellOnlyUnread}).click();
  await settled(panel,'the bell');
  await expect(panel.locator('.bell-note')).toHaveCount(4);
  await panel.getByRole('switch',{name:t.bellOnlyUnread}).click();
  await settled(panel,'the bell');
  await mentionNote.getByRole('button',{name:t.bellMarkUnread}).click();
  await expect(unreadCount(reader.page,5)).toBeVisible();
  // A card's group marked read: its notifications alone.
  await panel.getByRole('button',{name:fill(t.bellMarkCard,'Launch')}).click();
  await expect(unreadCount(reader.page,3)).toBeVisible();
  expect((await laneRowsAsync(`select count(*)::int as n from plan_board.notifications where card_id='${launch}' and read_at is null`))).toEqual([{n:0}]);

  // A notification opens its card at its own address, at the comment it is about, and is read.
  await panel.locator('.bell-note[data-kind="mentioned"] .bell-note__t').click();
  await expect(reader.page).toHaveURL(new RegExp(`${frame}/c/${brief}\\?comment=[0-9a-f-]{36}$`));
  await expect(inside(reader.page).getByRole('dialog',{name:'Brief'})).toBeVisible();
  await expect(unreadCount(reader.page,2)).toBeVisible();
  // The card closed and the same notification pressed again: the card opens again, at its comment (#5009).
  await reader.page.keyboard.press('Escape');
  await expect(inside(reader.page).getByRole('dialog',{name:'Brief'})).toBeHidden();
  await unreadCount(reader.page,2).click();
  await reader.page.getByRole('dialog',{name:t.bellLabel}).locator('.bell-note[data-kind="mentioned"] .bell-note__t').click();
  await expect(inside(reader.page).getByRole('dialog',{name:'Brief'})).toBeVisible();
  await expect(inside(reader.page).locator('.history-item.linked')).toBeInViewport();
  await expect(reader.page).toHaveURL(new RegExp(`${frame}/c/${brief}\\?comment=[0-9a-f-]{36}$`));
  // The card closed, mark all as read: nothing unread is left, and the bell says only its name.
  await reader.page.keyboard.press('Escape');
  await expect(inside(reader.page).getByRole('dialog',{name:'Brief'})).toBeHidden();
  await unreadCount(reader.page,2).click();
  const again=reader.page.getByRole('dialog',{name:t.bellLabel});
  await again.getByRole('button',{name:t.bellMarkAll}).click();
  await expect(reader.page.getByRole('button',{name:t.bellLabel,exact:true})).toBeVisible();
  expect((await laneRowsAsync(`select count(*)::int as n from plan_board.notifications where person_id='${people.manager}' and read_at is null`))).toEqual([{n:0}]);
  await reader.page.screenshot({path:test.info().outputPath(`bell-en.png`)});
  // Preferences opens Settings › Your account at the Plan board's notification choices, not at the top of the page.
  await reader.page.getByRole('link',{name:t.bellPreferences}).click();
  await expect(reader.page).toHaveURL(/\/c\/pq-learning\/settings\?section=account#account-notifications$/);
  await expect(reader.page.locator('#account-notifications')).toBeInViewport();
 } finally { for(const one of [author,reader]) await one.context.close(); }
});

test(`a push reaches a browser's desktop as it was written only while its person is signed in there; otherwise the neutral line, and another person signed in there ends it (#1799)`,async({browser})=>{
 await query('delete from plan_board.notifications; delete from public.push_subscriptions');
 const reader=await signedIn(browser,'manager@example.com');
 await reader.context.grantPermissions(['notifications'],{origin:new URL(reader.page.url()).origin});
 await reader.context.addInitScript(pushService);
 try {
  await reader.page.goto('/c/pq-learning/settings?section=account');
  const settings=settingsOf(reader.page);
  const toggle=settings.getByRole('switch',{name:accountWords.accountPushDesktop});
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-checked','false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked','true');
  await expect(settings.getByText(accountWords.accountPushDesktopOn)).toBeVisible();
  const [row]=(await laneRowsAsync(`select endpoint,person_id,company_id,(extract(epoch from made_at)*1000000)::bigint::text as made from public.push_subscriptions`));
  expect(row.person_id).toBe(people.manager);

  const cdp=await reader.context.newCDPSession(reader.page);
  const registrations:Array<{registrationId:string,scopeURL:string,isDeleted:boolean}>=[];
  cdp.on('ServiceWorker.workerRegistrationUpdated',({registrations:updated})=>registrations.push(...updated));
  await cdp.send('ServiceWorker.enable');
  await expect.poll(()=>registrations.filter(one=>!one.isDeleted&&one.scopeURL.endsWith(`${addon}/`)).length,{timeout:10000}).toBeGreaterThan(0);
  const registration=registrations.find(one=>!one.isDeleted&&one.scopeURL.endsWith(`${addon}/`))!;
  // Through the Device app's door its own worker stands beside the Plan board's, over the whole address (#5796).
  if(await doorOf(reader.context)==='device') await expect.poll(()=>reader.page.evaluate(async()=>(await navigator.serviceWorker.getRegistrations()).some(one=>one.active&&new URL(one.scope).pathname==='/'))).toBe(true);
  const card='71000000-0000-4000-8000-000000000001';
  const installKeys=pushKeys(planBoardKey);
  // The push as the Add-on writes it for the Member's browser (push-out.mjs).
  const deliver=(endpoint=row.endpoint)=>cdp.send('ServiceWorker.deliverPushMessage',{origin:new URL(registration.scopeURL).origin,registrationId:registration.registrationId,
   data:JSON.stringify({title:'Launch plan',body:fill(en.noteMentioned,'Sara','Brief'),path:`c/${card}`,tag:`card-${card}`,id:1,lang:'en',
    for:people.manager,neutral:en.pushNeutral,endpoint,made:row.made,mark:installKeys.mark(String(row.company_id),people.manager,String(endpoint),String(row.made))})});
  // Each push is read once the worker's own showNotification has settled, as the bell test does (#1833, #2370): a read
  // before Chrome has displayed the notification makes Chrome delete it, and then no read finds it.
  const watching=await watchingShown(reader.context,addon);
  const deliverAndAwaitShown=async(endpoint=row.endpoint)=>{
   const before=(await watching.read()).count;
   await deliver(endpoint);
   await watching.settled(before);
  };
  /** The notifications the browser shows now, each closed once read. */
  const shown=()=>reader.page.evaluate(async()=>{
   const all=await (await navigator.serviceWorker.getRegistration(location.origin + '/c/pq-learning/plan/addon/sw.js'))!.getNotifications();
   for(const one of all) one.close();
   return all.map(one=>[one.title,one.body,one.tag]);
  });
  const seen=async()=>{ let got:string[][]=[]; await expect.poll(async()=>(got=await shown()).length,{timeout:10000}).toBeGreaterThan(0); return got; };

  // The same person signed in: the board's name and the sentence, as before.
  await deliverAndAwaitShown();
  expect(await seen()).toEqual([['Launch plan','Sara mentioned you on Brief',`card-${card}`]]);

  // Their session ended (its cookies gone): the neutral line alone, and the browser stays theirs for when they are back.
  await reader.context.clearCookies();
  await deliverAndAwaitShown();
  expect(await seen()).toEqual([[en.pushNeutral,'','plan-board']]);
  expect((await laneRowsAsync('select person_id from public.push_subscriptions'))).toEqual([{person_id:people.manager}]);

  // Another person signs in to the same browser: the neutral line, and the first person's subscription is gone.
  await signIn(reader.page,'reviewer@example.com',frame);
  await expect(reader.page.getByRole('button',{name:t.bellLabel,exact:true})).toBeVisible({timeout:10000});
  await deliverAndAwaitShown();
  expect(await seen()).toEqual([[en.pushNeutral,'','plan-board']]);
  await expect.poll(async ()=>(await laneRowsAsync(`select count(*)::int as n from public.push_subscriptions`)),{timeout:10000}).toEqual([{n:0}]);

  // The person signed in now allows desktop notifications there. A late push for the first person, at the address that
  // is theirs now, shows the neutral line and leaves their subscription theirs.
  await reader.page.goto('/c/pq-learning/settings?section=account');
  const theirsToggle=settingsOf(reader.page).getByRole('switch',{name:accountWords.accountPushDesktop});
  await expect(theirsToggle).toHaveAttribute('aria-checked','false');
  await theirsToggle.click();
  await expect(theirsToggle).toHaveAttribute('aria-checked','true');
  const [theirs]=(await laneRowsAsync(`select endpoint,person_id from public.push_subscriptions`));
  expect(theirs.person_id).toBe(people.reviewer);
  await deliverAndAwaitShown(theirs.endpoint);
  expect(await seen()).toEqual([[en.pushNeutral,'','plan-board']]);
  expect((await laneRowsAsync(`select endpoint,person_id from public.push_subscriptions`))).toEqual([theirs]);
 } finally { await reader.context.close(); }
});

test(`a browser's desktop notifications stay their person's when another person signs in there, off for them until they turn them on, then theirs alone (#2078)`,async({browser})=>{
 await query('delete from plan_board.notifications; delete from public.push_subscriptions');
 const reader=await signedIn(browser,'manager@example.com');
 await reader.context.grantPermissions(['notifications'],{origin:new URL(reader.page.url()).origin});
 await reader.context.addInitScript(keptPushService);
 try {
  await reader.page.goto('/c/pq-learning/settings?section=account');
  const settings=settingsOf(reader.page);
  const toggle=settings.getByRole('switch',{name:accountWords.accountPushDesktop});
  await expect(toggle).toBeVisible();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked','true');
  const [first]=(await laneRowsAsync(`select endpoint,person_id from public.push_subscriptions`));
  expect(first.person_id).toBe(people.manager);

  // Another person signs in to the same browser and opens the Plan board: its load tells the Add-on of the browser, which
  // renews nothing of the Member's. The browser stays the Member's, and Settings shows desktop notifications off.
  await reader.context.clearCookies();
  // The Member's own page is gone first: the answer to their press above may come this late, and is not the one waited for (#5796).
  await reader.page.goto('about:blank');
  const renewed=reader.page.waitForResponse(answer=>answer.url().endsWith('/api/push')&&answer.request().method()==='PUT');
  await signIn(reader.page,'reviewer@example.com',frame);
  expect(await (await renewed).json()).toEqual({subscribed:false});
  expect((await laneRowsAsync('select endpoint,person_id from public.push_subscriptions'))).toEqual([first]);
  await reader.page.goto('/c/pq-learning/settings?section=account');
  const second=settingsOf(reader.page).getByRole('switch',{name:accountWords.accountPushDesktop});
  await expect(second).toBeVisible();
  await expect(second).toHaveAttribute('aria-checked','false');
  await expect(settingsOf(reader.page).getByText(accountWords.accountPushDesktopOff)).toBeVisible();

  // They turn them on: the browser is theirs, and the Member gets nothing there afterwards.
  await second.click();
  await expect(second).toHaveAttribute('aria-checked','true');
  await expect(settingsOf(reader.page).getByText(accountWords.accountPushDesktopOn)).toBeVisible();
  expect((await laneRowsAsync('select endpoint,person_id from public.push_subscriptions'))).toEqual([{endpoint:first.endpoint,person_id:people.reviewer}]);
  expect((await laneRowsAsync(`select count(*)::int as n from public.push_subscriptions where person_id='${people.manager}'`))).toEqual([{n:0}]);
 } finally { await reader.context.close(); }
});

test(`the browser switch in Settings works on, off, blocked and unavailable, and a browser that allowed notifications before still gets them (#4131)`,async({browser})=>{
 await query('delete from plan_board.notifications; delete from public.push_subscriptions');
 const editor=await signedIn(browser,'reviewer@example.com',home);
 try {
  // A browser that already allowed notifications before the switch moved: its subscription is in the browser and its
  // row is the person's, and opening Settings shows it on and brings a push without turning anything on again.
  const ecdh=createECDH('prime256v1'); ecdh.generateKeys();
  const keys={p256dh:ecdh.getPublicKey().toString('base64url'),auth:randomBytes(16).toString('base64url')};
  const endpoint='https://push.invalid/send/existing';
  const install=pushKeys(planBoardKey);
  const context=await browser.newContext({viewport:{width:1280,height:900}});
  const page=await context.newPage();
  await signIn(page,'manager@example.com','/c/pq-learning/home');
  await context.grantPermissions(['notifications'],{origin:new URL(page.url()).origin});
  // The browser already held this subscription before the switch moved: seeded for the next page, not about:blank.
  await context.addInitScript(keptPushService);
  await context.addInitScript(({endpoint,p256dh,auth,key})=>{
   if(location.protocol==='about:') return;
   try { localStorage.setItem('plan-board-test-push',JSON.stringify({endpoint,p256dh,auth,key})); } catch { /* another kind of document */ }
  },{endpoint,...keys,key:install.publicKey});
  expect((await call(page.request,'PUT','push',{endpoint,keys})).body).toEqual({subscribed:true});
  const [existing]=(await laneRowsAsync(`select company_id,(extract(epoch from made_at)*1000000)::bigint::text as made from public.push_subscriptions where endpoint='${endpoint}'`)) as Array<{company_id:string,made:string}>;
  const {made}=existing;
  // The browser already had the Plan board's worker and subscription from before the switch moved.
  await page.evaluate(async()=>{ await navigator.serviceWorker.register('/c/pq-learning/plan/addon/sw.js'); });
  await page.goto('/c/pq-learning/settings?section=account');
  const settings=settingsOf(page);
  const toggle=settings.getByRole('switch',{name:accountWords.accountPushDesktop});
  await expect(toggle).toHaveAttribute('aria-checked','true');
  await expect(settings.getByText(accountWords.accountPushDesktopOn)).toBeVisible();
  await expect.poll(async()=>(await laneRowsAsync(`select person_id from public.push_subscriptions where endpoint='${endpoint}'`))).toEqual([{person_id:people.manager}]);
  const cdp=await context.newCDPSession(page);
  const registrations:Array<{registrationId:string,scopeURL:string,isDeleted:boolean}>=[];
  cdp.on('ServiceWorker.workerRegistrationUpdated',({registrations:updated})=>registrations.push(...updated));
  await cdp.send('ServiceWorker.enable');
  await expect.poll(()=>registrations.filter(one=>!one.isDeleted&&one.scopeURL.endsWith(`${addon}/`)).length,{timeout:10000}).toBeGreaterThan(0);
  const registration=registrations.find(one=>!one.isDeleted&&one.scopeURL.endsWith(`${addon}/`))!;
  const watching=await watchingShown(context,addon);
  const card='71000000-0000-4000-8000-000000000001';
  await cdp.send('ServiceWorker.deliverPushMessage',{origin:new URL(registration.scopeURL).origin,registrationId:registration.registrationId,
   data:JSON.stringify({title:'Launch plan',body:fill(en.noteMentioned,'Sara','Brief'),path:`c/${card}`,tag:`card-${card}`,id:1,lang:'en',for:people.manager,neutral:en.pushNeutral,
    endpoint,made,mark:install.mark(existing.company_id,people.manager,endpoint,made)})});
  await watching.settled();
  const shown=await page.evaluate(async()=>(await (await navigator.serviceWorker.getRegistration(location.origin + '/c/pq-learning/plan/addon/sw.js'))!.getNotifications()).map(one=>[one.title,one.body]));
  expect(shown).toEqual([['Launch plan','Sara mentioned you on Brief']]);
  // Off, then on again, from the switch itself.
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked','false');
  await expect(settings.getByText(accountWords.accountPushDesktopOff)).toBeVisible();
  await expect.poll(async()=>(await laneRowsAsync(`select count(*)::int as n from public.push_subscriptions`))).toEqual([{n:0}]);
  await expect(toggle).not.toHaveAttribute('aria-disabled','true');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked','true');
  await expect.poll(async()=>(await laneRowsAsync(`select person_id from public.push_subscriptions`))).toEqual([{person_id:people.manager}]);
  await context.close();

  // Blocked by the browser, and a browser that cannot show notifications at all: the switch is off and disabled, and
  // each says why.
  for(const [script,title,sentence] of [
   [()=>{ if(location.protocol==='about:') return; Object.defineProperty(Notification,'permission',{get:()=> 'denied',configurable:true}); },accountWords.accountPushDesktop,accountWords.accountPushDesktopBlocked],
   [()=>{ if(location.protocol==='about:') return; Object.defineProperty(window,'Notification',{value:undefined,configurable:true}); Object.defineProperty(window,'PushManager',{value:undefined,configurable:true}); },accountWords.accountPushDesktop,accountWords.accountPushDesktopUnavailable],
  ] as const) {
   const shown=await browser.newContext({viewport:{width:1280,height:900}});
   const blocked=await shown.newPage();
   await blocked.addInitScript(script);
   await signIn(blocked,'reviewer@example.com','/c/pq-learning/settings?section=account');
   const box=settingsOf(blocked);
   const control=box.getByRole('switch',{name:title});
   await expect(control).toBeDisabled();
   await expect(control).toHaveAttribute('aria-checked','false');
   await expect(box.getByText(sentence)).toBeVisible();
   await shown.close();
  }
 } finally { await editor.context.close(); }
});

test('every Plan board page has one bell at 1440 and 390, the app bar\'s, and none inside the frame (#4131)',async({browser})=>{
 const {board,card}=await (async()=>{
  const admin=await signedIn(browser,'reviewer@example.com',home);
  try {
   const made=(await call(admin.request,'POST','boards',{name:'One bell'})).body.id as string;
   const list=(await call(admin.request,'POST',`boards/${made}/lists`,{name:'Ideas'})).body.id as string;
   const cardId=(await call(admin.request,'POST',`lists/${list}/cards`,{name:'A card'})).body.id as string;
   return {board:made,card:cardId};
  } finally { await admin.context.close(); }
 })();
 const context=await browser.newContext({viewport:{width:1440,height:900}});
 const page=await context.newPage();
 try {
  await signIn(page,'manager@example.com',frame);
  const inner=inside(page);
  for(const size of [{width:1440,height:900}, {width:390,height:844}]) {
   await page.setViewportSize(size);
   for(const path of ['','home','templates','cards','activity','views',`b/${board}`,`c/${card}`]) {
    await page.goto(`${frame}${path?'/'+path:''}`);
    await expect(inner.locator('main').first()).toBeVisible();
    if(path.startsWith('c/')) {
     await expect(inner.getByRole('dialog',{name:'A card'})).toBeVisible();
     await expect(inner.locator('#bell')).toHaveCount(0);
     continue;
    }
    await expect(page.locator('.bell-btn')).toHaveCount(1,{timeout:10000});
    await expect(page.locator('.bell-btn')).toBeVisible({timeout:10000});
    await expect(inner.locator('#bell')).toHaveCount(0);
   }
  }
 } finally { await context.close(); }
});
