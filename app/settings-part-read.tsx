'use client';
import { readOrder } from '@/lib/read-order';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { partQueue, settingsReads } from '@/lib/settings-part-queue.mjs';
import { sectionOfPart } from '@/lib/settings-part-sections.mjs';
import { read as readRoute } from '@/lib/together.mjs';
import { withinLimit } from '@/lib/within-limit';
import { useReadOpen } from './settled';

// One part of Settings that the Engine backs (ADR 0030, #791, #898), read by the browser after its section is drawn
// (GET /api/settings-parts): the section never waits for it, and no part waits for another. Every part of the page waits
// its turn in one queue of four (lib/settings-part-queue.mjs), so a page cannot fill its Engine's listener. Two places
// that show the same part share one read. The first read of a drawing names when the page was drawn (`since`), so the server
// answers it with the routes another part of the same page asked of the Engine since then and asks the Engine only for the
// rest (lib/engine/read-scope.mjs landedReads, #3216); a read asked again after a failed or waiting one names none, and asks
// the Engine itself. `kept` says the data is a good read, the last one, while a new read runs or
// after it failed: a good read is kept in this browser's memory for a minute, never in storage (the web process keeps the last
// one of each part for as long as no save drops it, and a part this browser shows nothing of asks it for that first, beside
// its own read, lib/settings-part-kept.mjs, #2477), and a part whose read
// fails shows it and is read again after a pause, longer each time, while it is open. `asked` is the drawing the data
// was read for (0 when not known: one kept from before this visit): while a newer drawing's read is on its way the last
// read stays shown, still saying the older one (#1924).
export type PartRead<T>={data:T|undefined,readAt:number,asked:number,state:'reading'|'read'|'failed',kept:boolean};
// What the part is given: its read, and a way to ask for it again now, for the line that says it could not be read.
// `asking` while a request is out. `stored` is the read itself, the same object until a read changes it.
export type Asking<T>=PartRead<T>&{again:()=>void,asking:boolean,stored:PartRead<T>};
// `partial` is the server saying an Engine call inside the read did not answer: the part's own shape may still look read
// (a list that came back empty), but it is not a good read.
type Answer={data:unknown,readAt:number,partial?:boolean};
const kept=new Map<string,{data:unknown,readAt:number,at:number}>();
const keptFor=60000;
// A read is the signed-in reader's own: what one person read is never shown to another who signs in in the same tab,
// since the server shows each reader only the Agents they see. The Settings page names its reader before any part draws.
let readerOf='';
export function PartsReader({person}:{person:string}) {
 if(readerOf!==person) { readerOf=person; kept.clear(); }
 return null;
}
/** Who reads this page, for what else this browser keeps as theirs (app/narrowed.ts). */
export const readerNow=()=>readerOf;
// What the page was drawn with (#2477): the last good read of each of its section's parts, which the web process kept and the
// server read before the page's first bytes left. It is given down the tree, never held in a variable, so a read drawn for
// one person is never in reach of another's page. `reads` is by what each is of: its part, Agent, Skill and days. `section` is
// the section the page was drawn for (#3216): a part of it the page brought no read of had nothing kept when it was drawn.
export type Drawn={company:string,section?:string,reads:{[of:string]:{data:unknown,readAt:number}}};
const DrawnWith=createContext<Drawn|null>(null);
// What a part was drawn with is given again below it as it was until it has hydrated (app/settings-lazy.tsx `Held`, #3035).
export const useDrawnParts=()=>useContext(DrawnWith);
export function DrawnParts({kept:drawn,children}:{kept:Drawn|null,children:ReactNode}) {
 return <DrawnWith.Provider value={drawn}>{children}</DrawnWith.Provider>;
}
// What the page was drawn with for this part: its read, `null` when the page was drawn for the part's own section and
// brought none (nothing was kept of it then, so nothing is asked of the web process before the Engine, #3216), or undefined
// when the page says nothing of it.
const drawnRead=(drawn:Drawn|null,url:string|null)=>{
 if(!drawn||!url?.startsWith(settingsPartsPath)) return undefined;
 const asked=new URLSearchParams(url.slice(settingsPartsPath.length));
 if(asked.get('company')!==drawn.company) return undefined;
 const read=drawn.reads[[asked.get('part'),asked.get('agent')??'',asked.get('skill')??'',asked.get('period')==='90'?90:asked.get('period')==='30'?30:7].join('|')];
 return read??(drawn.section&&sectionOfPart(asked.get('part'))===drawn.section?null:undefined);
};
const keyOf=(url:string)=>`${readerOf}|${url}`;
const keptOf=(url:string)=>{ const entry=kept.get(keyOf(url)); return entry&&Date.now()-entry.at<keptFor?entry:undefined; };
// A read asked again behind a read the part already shows, and one of a secondary part asked after the screen's controls
// (#3884): one at a time, so a page of parts drawn with what was kept does not hand its Engine listener all of them at
// once, and only while no part with nothing to show is waiting or being read (#3216), so the Engine answers the parts a
// person is still waiting on first. On production the keys and the sign-ins, with nothing to show, answered 30 s after
// the page behind the reads of the parts already shown.
const refreshReads=partQueue(1,{after:settingsReads});
const againAfter=[3000,10000,30000];
type Asked=Answer&{kept?:boolean};
const inflight=new Map<string,{answer:Promise<Asked|null>,users:number,stop:AbortController}>();
// One request for every place that asks the same thing while it is out: it is given up once each of them has left.
function shareAsk(key:string,ask:(signal:AbortSignal)=>Promise<Asked|null>) {
 let entry=inflight.get(key);
 if(!entry) {
  const stop=new AbortController();
  const answer=ask(stop.signal).catch(()=>null).finally(()=>{ if(inflight.get(key)===made) inflight.delete(key); });
  const made={answer,users:0,stop}; entry=made; inflight.set(key,made);
 }
 const used=entry; used.users++; let left=false;
 return {answer:used.answer,leave:()=>{ if(left) return; left=true; if(--used.users===0) { used.stop.abort(); if(inflight.get(key)===used) inflight.delete(key); } }};
}
// The parts drawn now, by address: a save tells its Agent's what it wrote (`partsSaved`).
const drawnNow=new Set<{url:string,saved:()=>void}>();
/** An Agent's page was saved without being drawn again (#4455): what this browser kept of its parts was read before the save, and so
 * was a read of one still on its way, which is dropped and asked again. */
export function partsSaved(company:string,agent:string) {
 const ofAgent=(url:string)=>{ const of=new URLSearchParams(url.slice(url.indexOf('?')+1)); return of.get('company')===company&&of.get('agent')===agent; };
 for(const key of [...kept.keys()]) if(ofAgent(key)) kept.delete(key);
 for(const part of drawnNow) if(ofAgent(part.url)) part.saved();
}
// A read never answered is over at its limit (lib/within-limit.ts, #5022): it fails as any other does, so its part asks again
// and its place in the queue is free. The limit is counted from when the queue sends the read, never while it waits its turn.
const readOf=(url:string,signal:AbortSignal,limit?:number)=>withinLimit(signal,until=>readRoute(url,{signal:until}).then(response=>response.ok?response.json() as Promise<Asked>:null),limit);
function share(url:string,round:string,behind:boolean,since:number) {
 const asked=since>0&&url.startsWith(settingsPartsPath)?`${url}&since=${since}`:url;
 return shareAsk(`${keyOf(url)}#${round}`,signal=>(behind?refreshReads:settingsReads)(()=>readOf(asked,signal),signal));
}
// What the web process last read of a part, asked once for every place that shows the part (#4320): a list whose every row
// shows one part asked it once a row, and the Engine's reads waited for the last of them.
const shareKept=(url:string)=>shareAsk(`${keyOf(url)}#kept`,signal=>readOf(`${url}&kept=1`,signal,2000));

const settingsPartsPath='/api/settings-parts?';
export const partUrl=(company:string,part:string,with_:Record<string,string|undefined>={})=>`${settingsPartsPath}${new URLSearchParams({company,part,...Object.fromEntries(Object.entries(with_).filter((entry):entry is [string,string]=>typeof entry[1]==='string'))})}`;

// `asked` is when the Settings page was last drawn on the server: a save that draws it again (router.refresh) reads the part
// again. `good` says whether an answer is a good read: the shape a part comes back in when the Engine did not answer is
// a failed read, never one to keep.
const first=<T,>(url:string|null,drawn?:{data:unknown,readAt:number}):PartRead<T>=>{ const entry=(url?keptOf(url):undefined)??drawn; return {data:entry?.data as T|undefined,readAt:entry?.readAt??0,asked:0,state:'reading',kept:!!entry}; };
// A part no one needs yet (`url` null, #2997: an Agent's model choices before its picker is reached for) reads nothing and
// is never busy; it reads once it is given its address. `waiting` says a good read still says something is missing (a
// stopped Engine, unread choices: lib/settings-part-good.mjs `waitingInShape`, #3109): it is shown as any good read is, and
// asked again on the failed-read pause while the part is open, until a read says nothing is missing. `after` says a part
// is only a secondary answer whose read is not needed to draw the screen's controls (#3884, the keys' quota): it is
// asked behind the screen's other parts, once those have read, so it never holds up the controls or competes with them
// for the Engine. `own` says a part speaks only from this page's own read (#4909, a provider's limit that may have lifted
// since): nothing kept of it is asked for, shown or kept on, so its read never goes behind another as a refresh does.
export function useSettingsPart<T>(url:string|null,asked:number,good:(data:T)=>boolean,waiting:(data:T)=>boolean=()=>false,after=false,own=false):Asking<T> {
 // Each read belongs to its reader and its address: a part drawn again for another person, Agent or period never shows
 // the one before's.
 const id=`${readerOf}|${url}`;
 // The page drew this part with the last good read the web process kept of it, when it kept one: shown at once, in the
 // first bytes, still saying it is being read again.
 const drawnWith=useContext(DrawnWith);
 const given=own?null:drawnRead(drawnWith,url);
 const keptUrl=own?null:url;
 const drawn=given&&good(given.data as T)?given:undefined;
 // The page was drawn for this part's section with nothing kept of it: its first read goes to the Engine at once.
 const noneKept=given===null;
 const [held,setHeld]=useState<{id:string,read:PartRead<T>}>(()=>({id,read:first<T>(keptUrl,drawn)}));
 const read=held.id===id?held.read:first<T>(keptUrl,drawn);
 // What the part shows now, for an answer that lands later to weigh itself against.
 const latest=useRef(read);
 // Whether a request of this part is out, for its region's `aria-busy` (#2752): a read that failed and is asked again stays
 // busy through that request, not through the pause before it.
 const [out,setOut]=useState(false);
 // The reader and drawing the last answer was for: until one lands for this one, its kept probe and the request behind it are
 // a read open, so the part is busy from the moment its address or drawing changes.
 const [answeredFor,setAnsweredFor]=useState('');
 // The presses of this part's Try again: each reads it afresh, as a read asked again on its own does.
 const [press,setPress]=useState({id:'',count:0});
 const pressed=press.id===id?press.count:0;
 useEffect(()=>{ latest.current=read; });
 const setRead=(next:PartRead<T>|((was:PartRead<T>)=>PartRead<T>))=>setHeld(was=>({id,read:typeof next==='function'?next(was.id===id?was.read:first<T>(keptUrl,drawn)):next}));
 useEffect(()=>{
  if(url===null) return;
  // The reader this read is made for, fixed when it is asked (PartsReader names the reader before any part draws).
  const reader=readerOf;
  const reads=readOrder(); let timer:ReturnType<typeof setTimeout>|undefined; let tries=0; let leave=()=>{};
  // Whether the web process's last read of this part is shown now (#2477): the read asked then goes behind it, as one the
  // page was drawn with does, so it never holds a place a part with nothing to show waits for (#3216).
  let probed=false;
  // A failed read keeps the last good one: the one this part shows, even past the minute, else the one this browser
  // kept; with none, the part shows what the Engine answered (its own unread line).
  const again=()=>{ timer=setTimeout(()=>ask(`${asked}:${tries}`),againAfter[Math.min(tries++,againAfter.length-1)]); };
  const fail=(answered:T|undefined)=>{
   const entry=own?undefined:keptOf(url);
   setRead(was=>was.kept?{...was,state:'failed'}:entry?{data:entry.data as T,readAt:entry.readAt,asked:0,state:'failed',kept:true}:{data:answered,readAt:was.readAt,asked:was.asked,state:'failed',kept:false});
   again();
  };
  // Only the first read of a drawing names it (`since`): one asked again after a failed or waiting read asks the Engine itself.
  const ask=(round:string)=>{
   setOut(true);
   void reads.take(()=>{ const shared=share(url,round,latest.current.kept||probed||after,round===String(asked)?asked:0); leave=shared.leave; return shared.answer; }).then(taken=>{
    if(!taken) return;
    const body=taken.answer;
    setOut(false); setAnsweredFor(`${id}|${asked}`);
    // Kept under the reader who asked: a read that lands after another person signed in is never theirs.
    // A read some Engine call of did not answer never replaces the last good read this part shows or this browser kept: it
    // is a failed read, asked again after a pause. With nothing to keep it draws, and is asked again after the same pause
    // (#2997): the whole read replaces it, and another partial one leaves it shown as a failed read.
    const partial=body?.partial===true&&(latest.current.kept||!!keptOf(url));
    if(body&&!partial&&good(body.data as T)) {
     if(!own&&readerOf===reader&&body.partial!==true) kept.set(`${reader}|${url}`,{data:body.data,readAt:body.readAt,at:Date.now()});
     setRead({data:body.data as T,readAt:body.readAt,asked,state:'read',kept:true});
     if(body.partial===true||waiting(body.data as T)) again();
     return;
    }
    fail(body?.data as T|undefined);
   });
  };
  // A part this browser shows nothing of yet asks the web process for what it last read of it (#2477): no Engine call, so
  // it never waits in the queue, and it shows at once, still reading, while the queued read behind it lands. The queued
  // read starts once the answer is in (or after two seconds): the browser holds only a few connections to one address,
  // and four Engine reads held open would keep the other parts' answers waiting for one. While it asks, it holds the queue
  // (#3216, #3228): no read behind what a person already sees (another part's refresh, the Company's apps list) is sent
  // before its own read is queued. A part of the section the page was drawn for that the page brought nothing of had
  // nothing kept then, and asks the Engine at once (#3216).
  let leaveKept=()=>{};
  let release=()=>{};
  if(!pressed&&read.data===undefined&&!noneKept&&url.startsWith(settingsPartsPath)) {
   release=settingsReads.hold();
   void reads.take(()=>{ const lastRead=shareKept(url); leaveKept=lastRead.leave; return lastRead.answer; }).then(taken=>{
    const body=taken?.answer;
    if(taken&&readerOf===reader&&body?.kept&&good(body.data as T)) {
     probed=true;
     setRead(was=>was.state==='reading'&&!was.kept?{data:body.data as T,readAt:body.readAt,asked:0,state:'reading',kept:true}:was);
    }
    // The read itself goes out once the last one kept is drawn, or was none.
    if(taken) ask(String(asked));
    release();
   });
  } else ask(pressed?`${asked}:pressed${pressed}`:String(asked));
  let saves=0;
  const part={url,saved:()=>{ if(!reads.fence()) return; leaveKept(); leave(); ask(`${asked}:saved${++saves}`); }}; drawnNow.add(part);
  return ()=>{ drawnNow.delete(part); reads.fence(); leaveKept(); release(); clearTimeout(timer); leave(); };
 },[id,asked,pressed]); // eslint-disable-line react-hooks/exhaustive-deps
 // The region this part is in is busy while its read is open (#2752): a first read, or a newer drawing's read asked behind the one shown.
 useReadOpen(url!==null&&(out||answeredFor!==`${id}|${asked}`||read.state==='reading'||read.state==='read'&&read.asked!==asked));
 const again=useCallback(()=>setPress(was=>({id,count:was.id===id?was.count+1:1})),[id]);
 return useMemo(()=>({...read,stored:read,asking:out,again}),[read,out,again]);
}

// What the parts share: a read is good when the Engine found it; a part on its first read with nothing kept says so.
export const foundRead=(data:{state?:string}|null|undefined)=>data?.state==='found';
export const firstReading=(read:PartRead<unknown>)=>read.state==='reading'&&!read.kept;
export function PartReading() { const {t}=useI18n(); return <div className="panel-card"><p className="panel-empty set-part-reading" role="status">{t('settingsPartReading')}</p></div>; }
