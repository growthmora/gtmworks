'use client';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { settingsReads } from '@/lib/settings-part-queue.mjs';

// One part of Settings that the Engine backs (ADR 0030, #791, #898), read by the browser after its section is drawn
// (GET /api/settings-parts): the section never waits for it, and no part waits for another. Every part of the page waits
// its turn in one queue of four (lib/settings-part-queue.mjs), so a page cannot fill its Engine's listener. Two places
// that show the same part share one read. `kept` says the data is a good read, the last one, while a new read runs or
// after it failed: a good read is kept in this browser's memory for a minute, never in storage (the web process keeps the last
// one of each part for as long as no save drops it, and a part this browser shows nothing of asks it for that first, beside
// its own read, lib/settings-part-kept.mjs, #2477), and a part whose read
// fails shows it and is read again after a pause, longer each time, while it is open. `asked` is the drawing the data
// was read for (0 when not known: one kept from before this visit): while a newer drawing's read is on its way the last
// read stays shown, still saying the older one (#1924).
export type PartRead<T>={data:T|undefined,readAt:number,asked:number,state:'reading'|'read'|'failed',kept:boolean};
// `partial` is the server saying an Engine call inside the read did not answer: the part's own shape may still look read
// (a list that came back empty), but it is not a good read.
type Answer={data:unknown,readAt:number,partial?:boolean};
const kept=new Map<string,{data:unknown,readAt:number,at:number}>();
const keptFor=60000;
// A read is the signed-in reader's own: what one person read is never shown to another who signs in in the same tab,
// since the server shows each reader only the Agents they see. The overlay names its reader before any part draws.
let readerOf='';
export function PartsReader({person}:{person:string}) {
 if(readerOf!==person) { readerOf=person; kept.clear(); }
 return null;
}
const keyOf=(url:string)=>`${readerOf}|${url}`;
const keptOf=(url:string)=>{ const entry=kept.get(keyOf(url)); return entry&&Date.now()-entry.at<keptFor?entry:undefined; };
const againAfter=[3000,10000,30000];
const inflight=new Map<string,{answer:Promise<Answer|null>,users:number,stop:AbortController}>();
function share(url:string,round:string) {
 const key=`${keyOf(url)}#${round}`;
 let entry=inflight.get(key);
 if(!entry) {
  const stop=new AbortController();
  const answer=settingsReads(()=>fetch(url,{cache:'no-store',signal:stop.signal}).then(response=>response.ok?response.json() as Promise<Answer>:null),stop.signal)
   .catch(()=>null).finally(()=>{ if(inflight.get(key)===made) inflight.delete(key); });
  const made={answer,users:0,stop}; entry=made; inflight.set(key,made);
 }
 const used=entry; used.users++; let left=false;
 return {answer:used.answer,leave:()=>{ if(left) return; left=true; if(--used.users===0) { used.stop.abort(); if(inflight.get(key)===used) inflight.delete(key); } }};
}

const settingsPartsPath='/api/settings-parts?';
export const partUrl=(company:string,part:string,with_:Record<string,string|undefined>={})=>`${settingsPartsPath}${new URLSearchParams({company,part,...Object.fromEntries(Object.entries(with_).filter((entry):entry is [string,string]=>typeof entry[1]==='string'))})}`;

// `asked` is when the overlay was last drawn on the server: a save that draws it again (router.refresh) reads the part
// again. `good` says whether an answer is a good read: the shape a part comes back in when the Engine did not answer is
// a failed read, never one to keep.
const first=<T,>(url:string):PartRead<T>=>{ const entry=keptOf(url); return {data:entry?.data as T|undefined,readAt:entry?.readAt??0,asked:0,state:'reading',kept:!!entry}; };
export function useSettingsPart<T>(url:string,asked:number,good:(data:T)=>boolean):PartRead<T> {
 // Each read belongs to its reader and its address: a part drawn again for another person, Agent or period never shows
 // the one before's.
 const id=`${readerOf}|${url}`;
 const [held,setHeld]=useState<{id:string,read:PartRead<T>}>(()=>({id,read:first<T>(url)}));
 const read=held.id===id?held.read:first<T>(url);
 // What the part shows now, for an answer that lands later to weigh itself against.
 const latest=useRef(read);
 useEffect(()=>{ latest.current=read; });
 const setRead=(next:PartRead<T>|((was:PartRead<T>)=>PartRead<T>))=>setHeld(was=>({id,read:typeof next==='function'?next(was.id===id?was.read:first<T>(url)):next}));
 useEffect(()=>{
  // The reader this read is made for, fixed when it is asked (PartsReader names the reader before any part draws).
  const reader=readerOf;
  let stopped=false; let timer:ReturnType<typeof setTimeout>|undefined; let tries=0; let leave=()=>{};
  // A failed read keeps the last good one: the one this part shows, even past the minute, else the one this browser
  // kept; with none, the part shows what the Engine answered (its own unread line).
  const fail=(answered:T|undefined)=>{
   const entry=keptOf(url);
   setRead(was=>was.kept?{...was,state:'failed'}:entry?{data:entry.data as T,readAt:entry.readAt,asked:0,state:'failed',kept:true}:{data:answered,readAt:was.readAt,asked:was.asked,state:'failed',kept:false});
   timer=setTimeout(()=>ask(`${asked}:${tries}`),againAfter[Math.min(tries++,againAfter.length-1)]);
  };
  const ask=(round:string)=>{
   const shared=share(url,round); leave=shared.leave;
   void shared.answer.then(body=>{
    if(stopped) return;
    // Kept under the reader who asked: a read that lands after another person signed in is never theirs.
    // A read some Engine call of did not answer never replaces the last good read this part shows or this browser kept: it
    // is a failed read, asked again after a pause. With nothing to keep it draws as it always has.
    const partial=body?.partial===true&&(latest.current.kept||!!keptOf(url));
    if(body&&!partial&&good(body.data as T)) { if(readerOf===reader&&body.partial!==true) kept.set(`${reader}|${url}`,{data:body.data,readAt:body.readAt,at:Date.now()}); setRead({data:body.data as T,readAt:body.readAt,asked,state:'read',kept:true}); return; }
    fail(body?.data as T|undefined);
   });
  };
  // A part this browser shows nothing of yet asks the web process for what it last read of it (#2477): no Engine call, so
  // it never waits in the queue, and it shows at once, still reading, while the queued read behind it lands. The queued
  // read starts once the answer is in (or after two seconds): the browser holds only a few connections to one address,
  // and four Engine reads held open would keep the other parts' answers waiting for one.
  const probe=new AbortController();
  if(read.data===undefined&&url.startsWith(settingsPartsPath)) {
   void fetch(`${url}&kept=1`,{cache:'no-store',signal:AbortSignal.any([probe.signal,AbortSignal.timeout(2000)])}).then(response=>response.ok?response.json() as Promise<Answer&{kept?:boolean}>:null).then(body=>{
    if(stopped||readerOf!==reader||!body?.kept||!good(body.data as T)) return;
    setRead(was=>was.state==='reading'&&!was.kept?{data:body.data as T,readAt:body.readAt,asked:0,state:'reading',kept:true}:was);
   }).catch(()=>{}).finally(()=>{ if(!stopped) ask(String(asked)); });
  } else ask(String(asked));
  return ()=>{ stopped=true; probe.abort(); clearTimeout(timer); leave(); };
 },[id,asked]); // eslint-disable-line react-hooks/exhaustive-deps
 return read;
}

// What the parts share: a read is good when the Engine found it; a part on its first read with nothing kept says so.
export const foundRead=(data:{state?:string}|null|undefined)=>data?.state==='found';
export const firstReading=(read:PartRead<unknown>)=>read.state==='reading'&&!read.kept;
export function PartReading() { const {t}=useI18n(); return <div className="panel-card"><p className="panel-empty set-part-reading" role="status">{t('settingsPartReading')}</p></div>; }
