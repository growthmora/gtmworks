'use client';
import { useEffect, useLayoutEffect, useSyncExternalStore } from 'react';
import type { AppItem } from './settings-apps-client';
import { mergedState, type AppState } from '@/lib/app-catalogue.mjs';
import { partQueue, settingsReads } from '@/lib/settings-part-queue.mjs';
import { forgetBoardReads } from '@/app/board-read';
import { readOrder, type ReadOrder } from '@/lib/read-order';
import { withinLimit } from '@/lib/within-limit';

// The Company's apps as the browser last read them from /api/company-apps (#201), so no page waits on the Engine. Kept
// per signed-in person and Company, outside any page, because a refresh draws the Shell again. A
// failed read never replaces a good one; a first read that fails is null, which the sheet shows as "can't be read".
// Absent until the first read lands.
// The copy is the signed-in person's alone (#552): an Owner's carries a command server's command, a Member's does not.
// A sign-out and sign-in in another tab leaves this tab open; the next page the Shell draws names the new person, which
// drops every copy held for the one before. A read for anyone else, an answer still on its way for them, or a change
// a callback of theirs reports late, is neither asked for nor kept.
// `list` names the read that listed these apps (#898): an app's test answers only the list whose read started it.
// `testing` holds, for each app whose test that list still waits for, the app as the list read it (`checking`), whether
// it shows that or a kept state (#1948). `changed`: an app was changed since this list was read, so no state of it is
// kept by the next one.
// `tested`: this list was read for a part that shows an app's state, so its apps' tests were asked (#3892). A list read
// for any other part asks no test and draws its apps untested.
// `kept`: the list is the web process's last good read (#2498), shown at once while the read behind it is on its way; no
// test has been asked for it yet.
// `fresh`: the list came from a list read of this tab that succeeded (#3252). One the web process kept, carried forward by a
// read that failed, is not: a refusal of this person drops any list that is not `fresh`, whatever read carried it (#3261).
type Held={apps:AppItem[]|null,at:number,list:number,testing:ReadonlyMap<string,AppItem>,changed?:boolean,kept?:boolean,fresh?:boolean,tested?:boolean};
let lists=0;
export type Reader={company:string,person:string};
const held=new Map<string,Held>();
let readingFor:string|undefined;
// Counts the sign-ins this tab has seen, so a read asked for before one is dropped even when the same person is back.
let signIns=0;
// Counts the changes made to an app in this tab, so a kept list asked for before one is never shown after it (#2498).
let changes=0;
// The person and Company a list read refused (401, or a 403 naming them) in this sign-in (#3252, #3261), until a list read
// succeeds for them again: a list the web process kept that answers after the refusal is not drawn.
const refusedCompanies=new Set<string>();
const listeners=new Set<()=>void>();
// The order of this tab's reads (ADR 0063, #2634): a Company's list is read once at a time, shared by every part of the page
// that asks for it while it is on its way (`going`), and a list or an app's test answers only when no read asked after it
// has already answered. Kept by the reader's key, and by the key and app for a test.
// Each read on its way holds how to send it at once if it still waits (`send`) and how to retire it (`retire`): a read that a
// sign-in or a change retires is dropped from `going` with its waiting dispatch, so it never sends its GET later, never wakes
// when a later read under its key is asked `now`, and draws nothing (#3236).
type Going={run:Promise<void>,send:()=>void,retire:()=>void,tests:boolean};
const going=new Map<string,Going>();
const retire=(key:string)=>{ going.get(key)?.retire(); going.delete(key); };
// The read of a list this tab or the web process already has to show waits behind Settings' reads (#3228): it is asked once
// no part that shows nothing is still read (lib/settings-part-queue.mjs `after`), so the Company's apps, which most pages
// show only on a button's count, never go ahead of what a person is waiting for. A part that shows the list (the apps
// sheet open, Settings › Apps, the search box) asks for it `now`, which sends a read still waiting at once. The queue only
// gates: `going` already keeps one read of a list at a time, and a read that never answers holds no other reader's back.
const behindReads=partQueue(Infinity,{after:settingsReads});
const listOrders=new Map<string,ReadOrder>(); const testOrders=new Map<string,ReadOrder>(); const latestTests=new Map<string,number>();
const orderOf=(orders:Map<string,ReadOrder>,key:string)=>{ let order=orders.get(key); if(!order) { order=readOrder(); orders.set(key,order); } return order; };
// One person's read of one Company.
const companyOf=({company,person}:Pick<Reader,'company'|'person'>)=>`${person}:${company}:`;
const keyOf=(reader:Reader)=>companyOf(reader);
const refusedNow=(reader:Reader)=>refusedCompanies.has(companyOf(reader));
// A read this recent is shown as it is when a page is drawn; opening the sheet or changing an app reads again anyway.
const freshFor=60_000;
// A tab come back to after this long reads its list again (#2614); its tests answer from what the web process kept.
const backAfter=15_000;

// Who is signed in, as the Shell drew it: only the sheet's provider says so, before any part of the page reads.
export function useSignedIn(person:string) {
 useLayoutEffect(()=>{
  if(readingFor===person) return;
  // Another person signed in on this tab: the board Cards a read kept are the person's before, never theirs (#3338).
  if(readingFor) forgetBoardReads();
  readingFor=person; signIns++;
  for(const key of [...going.keys()]) retire(key); listOrders.clear(); testOrders.clear(); latestTests.clear();
  held.clear(); refusedCompanies.clear(); listeners.forEach(listener=>listener());
 },[person]);
}
// A part drawn without the sheet's provider (only a component test does) reads as no one and holds its own copy.
const current=({person}:Pick<Reader,'person'>)=>!person||person===readingFor;
// A read asked under sign-in `asked` still speaks for its reader: the same person is shown and no sign-in came since.
const stillFor=(reader:Pick<Reader,'person'>,asked:number)=>current(reader)&&!(reader.person&&asked!==signIns);
// An answer is the reader's when the server read it for them (#3252): the request is signed in by the cookie, which another tab
// may have changed before this tab's Shell redraws. An answer for anyone else is not drawn:
// it is taken as a read that failed, never as a refusal of this reader (#3261, #3262).
const readFor=(reader:Pick<Reader,'person'>,body:unknown)=>!reader.person||(typeof body==='object'&&body!==null&&Reflect.get(body,'person')===reader.person);

// Each Agent of an app given the state and reason a test gave it, the others as they were; the app's own state follows.
type AgentStates=Map<string,{state:AppState|null,reason?:string}>;
const withAgentStates=(item:AppItem,states:AgentStates):AppItem=>{
 const agents=item.agents.map(agent=>{ const given=states.get(agent.id); return given?{...agent,state:given.state as typeof agent.state,reason:given.reason}:agent; });
 return {...item,agents,state:mergedState(agents)};
};
// An App waits for its test while one of its Agents reads `checking`, whatever the App's own state (#4455): the server keeps
// each Agent's verdict as its test ends (#2612), so a list read halfway names some Agents connected, and the App with them,
// while the rest are still checking.
const awaited=(item:AppItem)=>item.state==='checking'||item.agents.some(agent=>agent.state==='checking');
// A plain read again (a page drawn after the last read went stale, the sheet opening) keeps what the last tests said
// (#1948): each Agent the new list reads `checking` keeps the state its app's last test gave it, and the app the state
// those make, until its new test answers, so a connected app is never shown as checking again nor dropped from the count
// meanwhile. A state kept while a test still runs is kept again by the next read, so opening the sheet twice before the
// tests answer keeps it too; an Agent still checking keeps nothing. An Agent the last list did not have stays checking.
// After a change nothing is kept: the changed app's last state is no longer true.
const keepTestedStates=(last:Held|undefined,apps:AppItem[]|null)=>{
 if(!apps||!last?.apps||last.changed) return apps;
 const before=new Map(last.apps.map(item=>[item.key,item]));
 return apps.map(item=>{
  const old=awaited(item)?before.get(item.key):undefined;
  const checking=new Set(item.agents.filter(agent=>agent.state==='checking').map(agent=>agent.id));
  return old?withAgentStates(item,new Map(old.agents.filter(agent=>agent.state!=='checking'&&checking.has(agent.id)).map(agent=>[agent.id,agent]))):item;
 });
};
// The list the web process last read for this reader (#2498), which answers with no call to the Engine: null when it kept
// none, or did not answer within two seconds.
const keptApps=(reader:Reader)=>fetch(`/api/company-apps?company=${encodeURIComponent(reader.company)}&kept=1`,{cache:'no-store',signal:AbortSignal.timeout(2000)})
 .then(response=>response.ok?response.json():null).then(body=>body?.kept===true&&Array.isArray(body.apps)&&readFor(reader,body)?body.apps as AppItem[]:null).catch(()=>null);
// One read of a Company's apps is on its way at a time for each reader: every part of a page that asks for it meanwhile (the
// Shell's button, the sheet, Settings) is given that read, so one reload reads the list once and tests each app once (#2634).
// A change to an app asks a read of its own, which is not given a read begun before it (`appsChanged`).
// `tests`: this part shows an app's state (Settings › Apps, the apps sheet open), so each app that is on is tested (#3892);
// any other part reads the list without asking for a test.
export function readApps(reader:Reader,{now:wanted=false,tests=true}:{now?:boolean,tests?:boolean}={}):Promise<void> {
 if(!current(reader)) return Promise.resolve();
 const key=keyOf(reader);
 // A list a change made stale follows that change, not a page load: it is read at once (#3236).
 const now=wanted||held.get(key)?.changed===true;
 const on=going.get(key); if(on) { if(now) on.send(); if(tests) on.tests=true; return on.run; }
 // The read on its way is what the region that draws the apps waits for (#2752): it says it is busy while `going` holds one, so a
 // read a sign-in or a change retired (`going` no longer holds it) never keeps the list busy.
 const read:Going={run:Promise.resolve(),send:()=>{},retire:()=>{},tests};
 const run=readList(reader,now,read).finally(()=>{ if(going.get(key)?.run===run) { going.delete(key); listeners.forEach(listener=>listener()); } });
 read.run=run; going.set(key,read); listeners.forEach(listener=>listener());
 return run;
}
// What one read of the list says: its apps, null when it failed, and whether the server refused this reader.
// A refusal names whom it refused (#3262): a 403 for another person (another tab signed in as someone without access) is an
// answer for someone else, as a list read for them is; a 401, or a 403 for this person, is the refusal of this reader.
// An answer for another person says nothing of this one's apps: it is taken as a read that failed (#3261), so a list this tab
// read stays, one only the web process kept is tested, and with nothing held the list reads as unreadable rather than being
// read with nothing on its way. The Shell's next draw names the new person.
type ListAnswer={apps:AppItem[]|null,refused:boolean};
async function fetchList(reader:Reader,signal:AbortSignal):Promise<ListAnswer> {
 const response=await fetch(`/api/company-apps?company=${encodeURIComponent(reader.company)}`,{cache:'no-store',signal});
 const body:unknown=response.ok||response.status===403?await response.json().catch(()=>null):null;
 const named=typeof body==='object'&&body!==null&&typeof Reflect.get(body,'person')==='string';
 const foreign=body!==null&&!readFor(reader,body)&&(response.ok||named);
 const apps=response.ok&&!foreign&&typeof body==='object'&&body!==null?Reflect.get(body,'apps'):undefined;
 return {apps:Array.isArray(apps)?apps as AppItem[]:null,refused:!foreign&&(response.status===401||response.status===403)};
}
async function readList(reader:Reader,now:boolean,control:Going) {
 const asked=signIns;
 const key=keyOf(reader);
 const mine=orderOf(listOrders,key).next();
 // A list this tab holds nothing of (a page just loaded) is first drawn from what the web process last read, whatever its
 // age, so it never waits for the Engine's whole read; the read behind it replaces it. The ask goes out beside the read,
 // never before it, so it holds the read back by none of its time. A write to the Company's Engine dropped that read
 // there, so what is shown is never from before a change made through this web process.
 const changesThen=changes;
 let landed=false;
 // `shown` answers whether a list is shown: one this tab holds already is (#3236: it once answered nothing, so its read never waited).
 const shown:Promise<boolean>=held.get(key)?.apps?Promise.resolve(true):keptApps(reader).then(kept=>{
  // The read landed first, an app changed while the ask was on its way (the answer may be from before the change), or
  // this is no longer the person's page: nothing is shown from it.
  // Nor is anything after a read refused this person (#3252), even one retired before the refusal landed.
  if(!kept||landed||changes!==changesThen||!stillFor(reader,asked)||held.get(key)?.apps||refusedNow(reader)) return;
  held.set(key,{apps:kept,at:0,list:++lists,testing:new Map(),kept:true,tested:false}); listeners.forEach(listener=>listener());
 }).then(()=>!!held.get(key)?.apps);
 // The list is read untested, so it answers at once (#898); each app's test then waits in Settings' queue of four.
 // Asked `now`, the read goes beside the ask for the kept list as before; otherwise it waits for that ask, and then, with a list
 // to show, behind Settings' reads, unless a part that shows the list asks for it meanwhile (#3228).
 // A retired read draws nothing (#3236): one still waiting is skipped and never goes, and the answer of one already sent is
 // dropped, since the read that retired it (a change's, or the next person's) is the one that answers.
 let retired=false;
 control.retire=()=>{ retired=true; control.send(); };
 // One never answered is over at its limit, counted from when it is sent (lib/within-limit.ts, #5042): it is a read that failed,
 // and `going` lets the next one go.
 let asking:Promise<ListAnswer>|undefined;
 const ask=()=>asking??=(retired?Promise.reject(new Error('retired')):withinLimit(new AbortController().signal,signal=>fetchList(reader,signal)));
 let sent:Promise<ListAnswer>;
 if(now) sent=ask();
 else {
  const skip=new AbortController();
  let pressed=()=>{}; const wanted=new Promise<void>(resolve=>{ pressed=resolve; });
  control.send=()=>{ skip.abort(); pressed(); };
  // A read the queue skips because it was sent meanwhile is that same read.
  const waited=shown.then(has=>has?behindReads(ask,skip.signal).catch(error=>skip.signal.aborted?ask():Promise.reject(error)):ask());
  sent=Promise.race([waited,wanted.then(ask)]);
 }
 const {apps:read,refused}=await sent.catch(():ListAnswer=>({apps:null,refused:false}));
 const ours=stillFor(reader,asked);
 if(refused&&ours) refuse(reader);
 // A retired read still says when the person was refused: a list this tab did not read itself is no longer theirs to see,
 // unless a read since has drawn a list of its own (it is then `fresh`).
 if(retired) { const last=held.get(key); if(refused&&ours&&last&&!last.fresh) dropKept(key); return; }
 // A list answered after a list asked later already drew says nothing new. A read that failed says nothing of the apps, so it
 // takes no place in the order.
 if(!stillFor(reader,asked)) return;
 if(read&&!orderOf(listOrders,key).draw(mine)) return;
 // A read that failed waits for the ask behind it, so that list is drawn before it is tested as if it were the read.
 if(read) landed=true; else await shown;
 if(!stillFor(reader,asked)) return;
 const last=held.get(key);
 // The read refused this person (signed out, or no longer a Member): what the web process kept for them is no longer
 // theirs to see, and is dropped, not kept as an Engine that could not be read.
 if(refused&&!last?.fresh) return dropKept(key);
 // A read that failed leaves a list this tab read as it is; one only the web process had read is tested as if it were
 // the read, so its apps never stay checking.
 if(!read&&last?.apps&&!last.kept) return;
 if(read) refusedCompanies.delete(companyOf(reader));
 const apps=read??last?.apps??null;
 const list=++lists;
 const wantsTests=control.tests;
 const checking=(apps??[]).filter(awaited).map(app=>[app.key,app] as const);
 const testing=wantsTests?new Map(checking):new Map<string,AppItem>();
 held.set(key,{apps:keepTestedStates(last,apps),at:read?Date.now():0,list,testing,fresh:!!read,tested:wantsTests||(!read&&!!last?.tested)});
 listeners.forEach(listener=>listener());
 // Each app that is on reads `checking`, on one Agent or on all, until its own test answers (#898, ADR 0030): the list is drawn at once, each
 // test is its own request, in Settings' queue of four, and no row waits for another to be drawn; the Engine still
 // answers one Company's tests one after another (#1363). A list a part saw without asking for tests asks none (#3892).
 if(wantsTests) for(const app of testing.keys()) void testApp(reader,key,app,asked,list);
}

function dropKept(key:string) { held.set(key,{apps:null,at:0,list:++lists,testing:new Map()}); listeners.forEach(listener=>listener()); }
// A refusal is the person's, of the Company (#3261): a list this tab did not read itself is dropped, a list read of its own
// (`fresh`) stays, and no kept answer is drawn until a list read succeeds.
function refuse(reader:Reader) {
 const prefix=companyOf(reader); refusedCompanies.add(prefix);
 for(const [key,entry] of held) if(key.startsWith(prefix)&&entry.apps&&!entry.fresh) dropKept(key);
}

type TestedAgent={id:string,state:AppState|null,reason?:string};
type Tested={state:AppState,agents:TestedAgent[]};
// A test that fails is asked again after a pause, longer each time, a few times, while its list still waits for it. One
// never answered is over at its limit (lib/within-limit.ts, #5042), counted from when Settings' queue sends it, so it fails as
// any other does and its place in the queue is free. An app no test answered is given up on as `unchecked`
// ("Couldn’t check", which offers another try), each Agent its list read `checking` with it: never checking for good, nor a kept
// state no test confirmed.
const testAgain=[3000,10000,30000];
// A test is sent only while it still speaks for its reader and its list still waits for the app (#3272): a retry whose list was
// read again, or whose person signed out, sends nothing, takes no place in Settings' queue's calls to the Engine, and never takes
// the latest-test slot from the newer list's own test. Checked when asked and again when the queue lets it go.
const stillAwaited=(reader:Reader,key:string,app:string,asked:number,list:number)=>{ const entry=held.get(key); return stillFor(reader,asked)&&entry?.list===list&&entry.testing.has(app); };
async function testApp(reader:Reader,key:string,app:string,asked:number,list:number,tries=0) {
 if(!stillAwaited(reader,key,app,asked,list)) return;
 const id=`${key}:${app}`; const order=orderOf(testOrders,id); const mine=order.next(); latestTests.set(id,mine);
 let dropped=false;
 const read=await settingsReads(()=>{
  if(!stillAwaited(reader,key,app,asked,list)) { dropped=true; return Promise.resolve(null); }
  return withinLimit(new AbortController().signal,signal=>fetch(`/api/company-apps?company=${encodeURIComponent(reader.company)}&test=${encodeURIComponent(app)}`,{cache:'no-store',signal})
   .then(response=>response.ok?response.json() as Promise<Tested>:null));
 }).catch(()=>null);
 if(dropped||!stillFor(reader,asked)) return;
 // A test answered for another person says nothing of this one's app: it is a test that failed (#3261), asked again a few times,
 // then the app is left unchecked and no longer awaited.
 const answer=read!==null&&readFor(reader,read)?read:null;
 const entry=held.get(key);
 // A newer read listed the apps again: its own tests answer it, and this one's answer is dropped.
 if(entry?.list!==list||!entry.apps?.some(item=>item.key===app)) return;
 const tested=answer&&typeof answer.state==='string'&&Array.isArray(answer.agents)?answer:null;
 if(!tested&&tries<5) { if(entry.testing.has(app)) setTimeout(()=>void testApp(reader,key,app,asked,list,tries+1),testAgain[Math.min(tries,testAgain.length-1)]); return; }
 // A test answered after a test asked later already did (a retest, #1025) says nothing new: it never replaces the newer one's.
 // A test that failed says nothing of the app, and is no place in the order.
 if(tested&&!order.draw(mine)) return;
 const listed=entry.testing.get(app);
 if(!tested&&!listed) return;
 // An older test's answer shows its state, and the app stays awaited (in `testing`) for the newer test still on its way.
 const testing=new Map(entry.testing); const last=latestTests.get(id)===mine; if(last) testing.delete(app);
 // Given up on, the app is unchecked; one a newer test still waits for stays as it was listed, checking.
 const unanswered=(item:AppItem)=>last?withAgentStates(item,new Map(item.agents.filter(agent=>agent.state==='checking').map(agent=>[agent.id,{state:'unchecked'}]))):item;
 // The Engine's own short reason goes with the Agent it refused, and is dropped when that Agent no longer has one (#947, #1025).
 const answered=(item:AppItem)=>tested?{...withAgentStates(item,new Map(tested.agents.map(agent=>[agent.id,agent]))),state:tested.state}:unanswered(listed!);
 held.set(key,{...entry,testing,apps:entry.apps.map(item=>item.key!==app?item:answered(item))});
 listeners.forEach(listener=>listener());
}

// "Try again" on one app (#1025) asks that app's test alone (#1363): its row reads checking again and the other apps'
// rows and tests are left as they are. With no list held for this reader yet, the list is read, which tests them all.
export function retestApp(reader:Reader,app:string) {
 if(!current(reader)) return;
 const key=keyOf(reader); const entry=held.get(key);
 if(!entry?.apps?.some(item=>item.key===app)) return void readApps(reader,{now:true,tests:true});
 const checking=(item:AppItem):AppItem=>({...item,state:'checking',agents:item.agents.map(agent=>agent.state==='unchecked'?{...agent,state:'checking'}:agent)});
 const listed=entry.apps.find(item=>item.key===app)!;
 held.set(key,{...entry,testing:new Map([...entry.testing,[app,checking(listed)]]),apps:entry.apps.map(item=>item.key!==app?item:checking(item))});
 listeners.forEach(listener=>listener());
 void testApp(reader,key,app,signIns,entry.list);
}

// This person's read of this Company is stale (no one else's copy is held), and one on its way is retired: a caller asks
// it again (#3236). Answers whether a part that shows app states wanted tests, so the read after a change keeps testing
// them (#3962).
function staleFor(reader:Pick<Reader,'company'|'person'>):boolean {
 changes++;
 // A read begun before the change is not the one asked for now: its list may be from before it.
 const prefix=companyOf(reader);
 const retired=[...going.keys()].filter(key=>key.startsWith(prefix));
 const tests=retired.some(key=>going.get(key)?.tests===true)||[...held].some(([key,entry])=>key.startsWith(prefix)&&entry.tested===true);
 for(const key of retired) retire(key);
 for(const [key,entry] of held) if(key.startsWith(prefix)) { entry.at=0; entry.changed=true; }
 listeners.forEach(listener=>listener());
 return tests;
}
// The other tabs of this browser hear of a change made here (#2614), so a tab opened before an App was removed no longer
// shows it on, and a press there never acts on what is gone. Only the person signed in there reads again.
type Heard={company:string,person:string};
let channel:BroadcastChannel|null|undefined;
const appsChannel=()=>{
 if(channel!==undefined) return channel;
 channel=typeof BroadcastChannel==='function'?new BroadcastChannel('gtmworks-apps'):null;
 if(channel) channel.onmessage=({data}:MessageEvent<Heard>)=>{
  if(typeof data?.company!=='string'||typeof data.person!=='string'||!current(data)) return;
  const tests=staleFor(data);
  // A change heard follows a change, not a page load: each list it made stale, or whose read it retired, is read at once (#3236),
  // and still tests when a part of this tab that shows app states wanted tests (#3962). So is one this tab had no part to
  // read for yet: an Agent's Connected tools are read again for what the list then says (#2697).
  void readApps(data,{now:true,tests});
 };
 return channel;
};
// An app was connected or disconnected: this tab's reads of the Company are stale, this one is read now, and the other
// tabs hear of it. `tests`: the change was made on a part that shows an app's state, so the list it reads tests its apps.
export function appsChanged(reader:Reader,{tests=false}:{tests?:boolean}={}) {
 staleFor(reader);
 try { appsChannel()?.postMessage({company:reader.company,person:reader.person} satisfies Heard); } catch { /* a tab that cannot post still reads its own */ }
 return readApps(reader,{now:true,tests});
}

// Which Agents have which App on, as one string: what another tab's or browser's change can alter. Every Agent is listed
// on every card, reading off when it does not have the App; a test's answer (checking, connected) changes nothing here.
const holders=(apps:AppItem[]|null|undefined)=>JSON.stringify((apps??[]).map(app=>[app.key,app.agents.filter(agent=>agent.state!==null&&agent.state!=='off').map(agent=>agent.id).sort()]).sort());
const subscribe=(listener:()=>void)=>{ listeners.add(listener); return ()=>{ listeners.delete(listener); }; };
// The apps as last read, without asking for a read: for a part of the page whose sheet or menu reads them itself.
// Whether the apps are still being read for this reader: not read yet, a read on its way, or an app's test still waited for. A
// test asked again after a pause (a failed one, up to five times) is still waited for until it is given up (#2752).
export const useAppsBusy=(reader:Reader):boolean=>useSyncExternalStore(subscribe,()=>{ const key=keyOf(reader); const entry=held.get(key); return !entry||going.has(key)||entry.testing.size>0; },()=>true);
// How many App changes this tab has made or heard of (#2737): a part that reads one Agent's Apps itself (the
// Conversation's sign-in line) reads again on each.
export const useAppsChanges=():number=>useSyncExternalStore(subscribe,()=>changes,()=>0);
export const useHeldApps=(reader:Reader):AppItem[]|null|undefined=>useSyncExternalStore(subscribe,()=>held.get(keyOf(reader))?.apps,()=>undefined);
// Another Agent has the App on, as the Company's list says (#4487): its sign-in may be there to share (#4449). A list read
// without tests says `checking` of an App that is on, signed in to or not, so the Agent asked for never counts itself.
export const onForAnother=(apps:AppItem[]|null|undefined,app:string,agent:string):boolean=>
 apps?.find(item=>item.key===app)?.agents.some(one=>one.id!==agent&&one.own&&(one.state==='connected'||one.state==='checking'))??false;
// Nothing reads the list before a part that draws it is on the page: the Shell read it on every page for a count in a
// closed menu, every Agent's profile asked on the Engine and the answer sent twice.
// `shows`: this part shows the list itself (Settings › Apps, the apps sheet, the search box), so it reads it at once (#3228); a
// part that only counts it (the More and plus menus, the ready-made gallery) lets its read wait behind Settings'
// reads. `tests`: this part shows an app's state (Settings › Apps, the apps sheet open), so each app's test is asked (#3892).
export function useCompanyApps(reader:Reader,{shows=false,tests=true}:{shows?:boolean,tests?:boolean}={}):AppItem[]|null|undefined {
 // The reader is taken apart so the effect follows its two values, not a new object on every draw.
 const key=keyOf(reader); const {company,person}=reader;
 const apps=useHeldApps(reader); const tested=useSyncExternalStore(subscribe,()=>held.get(key)?.tested===true,()=>false);
 useEffect(()=>{
  const last=held.get(key);
  if(!last) return void readApps({company,person},{now:shows,tests});
  // A failed read leaves no fresh list to ask again from, and a refusal drops it: only a new draw reads it again.
  if(!last.at&&!last.fresh&&(!last.apps||last.tested===tests)) return;
  if(Date.now()-last.at>freshFor||(tests&&!last.tested&&last.fresh)) void readApps({company,person},{now:shows,tests});
 },[key,company,person,shows,tests,tested]);
 useAppsFollowed(reader,tests);
 return apps;
}
/** Asks for the list a menu will count, before it opens: the person points at its button, or the keyboard reaches it. */
export function warmApps(reader:Reader) { if(!held.has(keyOf(reader))) void readApps(reader,{tests:false}); }
// For a part that shows what one Agent holds from a read of its own (its Connected tools, the Apps on its card, the
// Conversation's sign-in line), and for each part that reads the list: a tab come back to reads the list again when it is
// more than a few seconds old (#2614), or the part is and no list was read: an App removed in another browser, or by another
// Administrator, no longer reads as on here. The other tabs of this browser hear of a change at once. No list is read
// as the page opens: the part's own read is as new as the page.
export function useAppsFollowed(reader:Reader,tests=false) {
 const key=keyOf(reader); const {company,person}=reader;
 useEffect(()=>{
  appsChannel();
  const shownAt=Date.now();
  // What the read found changed (an App, or an Agent that has it) is told like a change heard from another tab, so a part
  // that reads one Agent's Apps itself (the Conversation's sign-in line, #2737) reads again too.
  const back=()=>{
   if(document.visibilityState!=='visible') return;
   const last=held.get(key); if(Date.now()-(last?.at??shownAt)<=backAfter) return;
   const before=holders(last?.apps);
   // It follows what may have changed elsewhere, not a page load, so it never waits behind Settings' reads (#3236).
   void readApps({company,person},{now:true,tests}).then(()=>{ if(holders(held.get(key)?.apps)!==before) { changes++; listeners.forEach(listener=>listener()); } });
  };
  window.addEventListener('focus',back); document.addEventListener('visibilitychange',back);
  return ()=>{ window.removeEventListener('focus',back); document.removeEventListener('visibilitychange',back); };
 },[key,company,person,tests]);
}
