'use client';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { ConversationRecord } from '@/lib/conversation-frame';
import { sentHere } from '@/lib/sending';
import { useSentIntoNewChat } from '@/lib/arrivals';
import { isAsked } from '@/lib/conversations';

// A Conversation whose messages are the Engine's (#875): the page draws its frame, Agent and composer from the database
// and this reads the last 50 messages from the Agent's session on a request of its own (ADR 0030). Scroll to the top
// reads the 50 before. The last good read stays in this browser while a new read runs, and a read that fails after one
// says it could not refresh. A Conversation with no Engine session yet holds no message; a first read that fails says it
// could not be read, with Try again, or, while the page follows a Turn, is read again (useReadAgain, #1921).
type EnginePage={messages:ConversationRecord['messages'],nextOffset:number,hasMore:boolean};
export type Refreshed='read'|'again'|'stop';
type EngineRead=(EnginePage&{state:'found'})|{state:'none'|'notSeen'|'missing'|'agentMissing'|'refused'|'unreachable'|'unread'};
const engineReads=new Map<string,EnginePage>();
const noChange=()=>()=>{};
// A question a stopped Turn's row draws closed (#1330) is read from the whole Turn, the page before included, so a person
// who scrolls back to the row that asked it (#2373), or whose newest read brings the stop after they did, has the question
// twice: that row's card and the stopped row's, which carry the one id (lib/conversation-messages.ts). The stopped row
// keeps it, where the stop closes it; the row that asked it keeps the words the Agent wrote beside it, and goes when it
// has none.
type Card=NonNullable<ConversationRecord['messages'][number]['cards']>[number];
const questionId=(card:Card)=>card.kind==='reply'?card.card.id:null;
function oneQuestionEach(messages:ConversationRecord['messages']):ConversationRecord['messages'] {
 const stopped=new Set(messages.flatMap(message=>message.stopped?(message.cards??[]).flatMap(card=>questionId(card)??[]):[]));
 const closedBelow=(card:Card)=>{ const id=questionId(card); return id!==null&&stopped.has(id); };
 if(!messages.some(message=>isAsked(message)&&message.cards?.some(closedBelow))) return messages;
 return messages.flatMap(message=>{
  if(!isAsked(message)||!message.cards?.some(closedBelow)) return [message];
  const {cards,...rest}=message;
  const open=cards.filter(card=>!closedBelow(card));
  return open.length?[{...rest,cards:open}]:message.body||message.files?.length||message.missed?.length?[rest]:[];
 });
}
export const engineKey=(company:string,conversation:string)=>`gw-conversation:${company}:${conversation}`;
function rememberedPage(storage:string):EnginePage|null {
 const held=engineReads.get(storage);
 if(held) return held;
 try {
  const raw=sessionStorage.getItem(storage); if(!raw) return null;
  const page=JSON.parse(raw) as EnginePage;
  return Array.isArray(page?.messages)&&Number.isSafeInteger(page.nextOffset)?page:null;
 } catch { return null; }
}
// The same question asked by the server's placeholder as the browser parses it (#1072): is there a read this page draws
// at once? Then the placeholder is marked held and stays out of sight until it does.
export const heldAsk=(storage:string)=>`(function(s){try{var p=JSON.parse(sessionStorage.getItem(${JSON.stringify(storage).replaceAll('<','\\u003c')})||'null');`
 +`if(p&&Array.isArray(p.messages)&&Number.isSafeInteger(p.nextOffset))s.parentElement.setAttribute('data-held','')}catch(e){}})(document.currentScript)`;
function rememberPage(storage:string,page:EnginePage) {
 // The last reads of the conversations this tab opened, ten of them: enough to go back to one, never a growing copy.
 if(engineReads.size>=10) { const oldest=engineReads.keys().next().value; if(oldest) { engineReads.delete(oldest); try { sessionStorage.removeItem(oldest); } catch { /* Nothing kept. */ } } }
 engineReads.set(storage,page);
 try { sessionStorage.setItem(storage,JSON.stringify(page)); } catch { /* The last read stays in memory. */ }
}
// A cut asks a read of its own, and until that read lands what this browser kept is the page before the cut, which a
// reload would draw again (#1914): the remembered page goes as the cut is asked, not once a read lands.
function forgetPage(storage:string) {
 engineReads.delete(storage);
 try { sessionStorage.removeItem(storage); } catch { /* Nothing kept. */ }
}
// The messages' own read, kept beside the frame: `page` is what is drawn, `mode` whether it was read (`unread`: a first
// read failed), `failed` a read that failed after a good one, and `more` the 50 before the oldest drawn.
export function useEnginePage(company:string,conversation:string,besides?:()=>void) {
 const storage=engineKey(company,conversation);
 // A chat this page just started with its first message (#1072) holds nothing but that message, which the page draws as
 // it sends: its transcript starts as read and empty, never as the placeholder, and its first read lands in it. A
 // message with images is handed too, its words and their names drawn until the Engine's own row is read (#1101).
 const sentInto=useSentIntoNewChat(conversation);
 // A chat reached inside the page (not the server's HTML being hydrated) draws the read this browser kept in its first
 // frame, rather than after it: the placeholder never stands while the answer is already here.
 const inPage=useSyncExternalStore(noChange,()=>true,()=>false);
 const [first]=useState<EnginePage|null>(()=>sentInto&&sentHere(conversation)?{messages:[],nextOffset:0,hasMore:false}:inPage?rememberedPage(storage):null);
 const [page,setPage]=useState<EnginePage|null>(first);
 const [mode,setMode]=useState<'reading'|'engine'|'unread'|'missing'>(first?'engine':'reading');
 // A first read that failed and may answer later (`again`), unlike one that never will (`stop`, #1921).
 const [unreadAgain,setUnreadAgain]=useState(false);
 const [failed,setFailed]=useState(false);
 const [older,setOlder]=useState(false);
 // The newest reads still out, counted for the transcript's `aria-busy` (#2752): the page is settled once none is out, no older
 // page is being read and the first read has been asked. `newestReads` below counts the same for the cut's waiters, in a ref.
 const [asking,setAsking]=useState(0); const [began,setBegan]=useState(false);
 const [moreFailed,setMoreFailed]=useState(false);
 const [usage,setUsage]=useState<ConversationRecord['usage']>(null);
 const pageRef=useRef<EnginePage|null>(page); const modeRef=useRef(mode); const olderRef=useRef(false); const lastAsk=useRef(0);
 // A cut (#1509) starts a new generation of reads: a read asked before it may still hold the rows /undo took, so its answer
 // is dropped. A cut whose read failed stays owed, and the next read that lands is read as that cut.
 const generation=useRef(0); const owedCut=useRef(false);
 // Which newest read was asked last, and which one's page was drawn last: a read asked before another must not draw its
 // older page after it, or it takes back a reply the newer read drew (#1699 review). A discarded answer can still be
 // newer than the page drawn (the Engine may answer the two in either order), so one that names a message the page lacks
 // asks again until a read lands, and the live view waits for that read.
 const readOrder=useRef(0); const drawnOrder=useRef(0); const askAgain=useRef(false);
 const askAgainTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined); const askAgainDone=useRef(false);
 const refreshRef=useRef<(cutNow?:boolean)=>Promise<Refreshed>>(async()=>'again');
 // An older page asked while a cut is owed (#1930) waits for the next newest read of the cut's generation to land, then
 // reads from the page that read drew; these are its waiters. `newestReads` counts the newest reads still out.
 const landings=useRef<((outcome:Refreshed)=>void)[]>([]); const newestReads=useRef(0);
 useEffect(()=>{ pageRef.current=page; },[page]);
 useEffect(()=>{ modeRef.current=mode; },[mode]);
 useEffect(()=>()=>{ askAgainDone.current=true; if(askAgainTimer.current) clearTimeout(askAgainTimer.current); },[]);
 const read=async(offset:number):Promise<EngineRead>=>{
  try {
   const response=await fetch(`/api/conversations?company=${encodeURIComponent(company)}&conversation=${encodeURIComponent(conversation)}&intent=read&offset=${offset}&limit=50`,{cache:'no-store'});
   if(!response.ok) { await response.arrayBuffer().catch(()=>{}); return {state:response.status===404?'notSeen':response.status===401||response.status===403?'refused':'unread'}; }
   return await response.json() as EngineRead;
  } catch { return {state:'unread'}; }
 };
 // The token use is the session detail's, on a request of its own, so a slow detail never holds the messages (ADR 0030).
 const readUsage=async()=>{
  try {
   const response=await fetch(`/api/conversations?company=${encodeURIComponent(company)}&conversation=${encodeURIComponent(conversation)}&intent=usage`,{cache:'no-store'});
   if(!response.ok) { await response.arrayBuffer().catch(()=>{}); return; }
   const body=await response.json() as {usage?:ConversationRecord['usage']};
   if(body.usage) setUsage(body.usage);
  } catch { /* The last usage read stays. */ }
 };
 // Answers how the Engine's read went: `read`, so a Run's end lets go of its live words only once the session holds them;
 // `again` for a read that may answer later (the Engine slow or not reached, or a cut asked since, #1906); `stop` for one that never will (signed out,
 // no longer allowed, the Conversation or its session gone).
 // `cutNow` (#1509; the hook's `cut()`): the session lost rows to /undo, so the read that lands next for it (`cut`, owed until one
 // lands, #1906) is its whole history now, even an empty one, not a page that adds to what is drawn: what was drawn goes.
 // `stale`: a cut was asked after this read began, so its answer was dropped and a read asked since draws the page.
 const readNewest=async(cutNow:boolean,order:number):Promise<Refreshed|'stale'>=>{
  if(cutNow) { generation.current+=1; owedCut.current=true; forgetPage(storage); }
  const asked=generation.current;
  const held=rememberedPage(storage);
  if(held&&!pageRef.current) { pageRef.current=held; setPage(held); setMode('engine'); }
  void readUsage(); besides?.();
  const readNow=await read(0);
  // A cut asked after this read began: its answer may hold the rows the cut took, and a read asked since draws the page.
  if(asked!==generation.current) return 'stale';
  // A read asked after this one already drew a newer page: this answer must not replace it. It can still be the newer
  // snapshot though, if the Engine answered this read later: a message the page lacks or holds differently, or one the
  // page has and this answer no longer does (an /undo). Compare the newest page only, past the older pages a scroll kept,
  // and ask again rather than leave the page behind.
  if(order<drawnOrder.current) {
   // A failed read says nothing of the session: it may answer later, so it is not the page the live read waits for.
   if(readNow.state==='unread'||readNow.state==='unreachable') return 'again';
   const current=pageRef.current;
   const from=current&&readNow.state==='found'?current.messages.findIndex(drawn=>readNow.messages.some(message=>message.id===drawn.id)):-1;
   const drawn=from>=0?current!.messages.slice(from):current?.messages??[];
   const differs=readNow.state==='none'?!!current?.messages.length
    :readNow.state==='found'&&(drawn.some(message=>{
     const fresh=readNow.messages.find(fresh=>fresh.id===message.id);
     return !fresh||JSON.stringify(fresh)!==JSON.stringify(message);
    })||readNow.messages.some(message=>!drawn.some(drawn=>drawn.id===message.id)));
   if(!differs) return 'read';
   if(!askAgain.current) {
    askAgain.current=true;
    const again=async(wait:number):Promise<void>=>{
     if(askAgainDone.current) return;
     if(await refreshRef.current()!=='again'||askAgainDone.current) { askAgain.current=false; return; }
     askAgainTimer.current=setTimeout(()=>void again(Math.min(wait*2,15000)),wait);
    };
    askAgainTimer.current=setTimeout(()=>void again(1000),0);
   }
   return 'again';
  }
  const cut=owedCut.current;
  if(readNow.state==='none'||readNow.state==='found') owedCut.current=false;
  // The Engine no longer holds the Agent's profile (#1058): it is not made again, and the page says it is missing. No
  // later read can answer, so the read ends.
  if(readNow.state==='agentMissing') { drawnOrder.current=order; setMode('missing'); return 'stop'; }
  // A Conversation whose session the Engine has not made yet (no Run started on it) holds no message.
  if(readNow.state==='none') {
   drawnOrder.current=order;
   if(!pageRef.current||cut) { const empty={messages:[],nextOffset:0,hasMore:false}; pageRef.current=empty; setPage(empty); if(cut) rememberPage(storage,empty); }
   setMode('engine'); setFailed(false); return 'read';
  }
  if(readNow.state==='found') {
   drawnOrder.current=order;
   // A page of only tool calls draws nothing, and a page with messages after it is not the end: an empty page is the
   // first page all the same, so the read goes on to the page before it (#875).
   if(readNow.messages.length||readNow.hasMore) {
    // A refresh keeps the pages the person scrolled back through: the newest page is merged into what is drawn, its
    // duplicates by id dropped, and the older cursor and its history kept (#875).
    const current=pageRef.current;
    const fresh=new Set(readNow.messages.map(message=>message.id));
    // A reply that is in the fresh page supersedes the interim reply the same turn drew before (its words are not a
    // second answer); the turn's own person message stays.
    const freshTurns=new Set(readNow.messages.flatMap(message=>message.turn?[message.turn]:[]));
    // More than a page can arrive while the tab is away: with nothing in common the newest page replaces what was drawn,
    // so the history stays contiguous instead of leaving a gap behind. A page that draws nothing keeps what is there.
    const overlaps=!!current&&(!readNow.messages.length||current.messages.some(message=>fresh.has(message.id)));
    // A person scrolling back asks for the page before the one drawn (#875): that read answers from the window it was
    // asked for, so a newest page that cannot be joined to it must not replace it while the read is out, or the page
    // drawn before them is one they never saw and the page before theirs is still missing (#2208). A cut takes the
    // window as it comes; the read asks again once the scroll's own read has landed, and draws the newest page then.
    if(current&&!overlaps&&!cut&&olderRef.current) { setFailed(false); setMode('engine'); return 'again'; }
    // A question the Agent asked in that turn (#1328) is no reply: it is kept by its own id while its turn is not in the
    // fresh page. Where the fresh page covers it, the reader itself says whether it still asks it — a stopped turn moves
    // its words onto the stopped row (#1637) — so a copy the newest page no longer asks is not kept. A row older than the
    // window the fresh page joins is outside what that read judged: a question the person scrolled back to stays (#2211).
    // The fresh page is the session's newest: a person's message drawn after the first one it holds, and missing from it,
    // is no longer the session's, as one a retry at a rate limit's reset cut to send it again (#1493); so is a reply
    // after it, as one a regenerate or an edit cut (#1504).
    const from=overlaps?current!.messages.findIndex(message=>fresh.has(message.id)):-1;
    const gone=(message:EnginePage['messages'][number],at:number)=>from>=0&&at>from&&(message.author==='person'||message.author==='agent'&&!isAsked(message));
    // A cut took rows out of the session, so the older pages' cursor, which counts the session's rows from its newest end,
    // no longer points where they end: the newest page alone is drawn, and the older ones are read again from it.
    const wasCut=overlaps&&current!.messages.some((message,at)=>message.author==='person'&&!fresh.has(message.id)&&gone(message,at));
    const kept=overlaps?current!.messages.filter((message,at)=>!fresh.has(message.id)&&!gone(message,at)&&!(at>=from&&message.author==='agent'&&message.turn&&freshTurns.has(message.turn))):[];
    const older=overlaps&&current!.nextOffset>readNow.nextOffset;
    // After /undo the newest page is the whole of what is drawn: what the cut took is gone even when that page draws
    // nothing and older rows remain, which a later scroll reads from its cursor.
    const next=overlaps&&!wasCut&&!cut?{messages:[...kept,...readNow.messages],nextOffset:Math.max(readNow.nextOffset,current!.nextOffset),hasMore:older?current!.hasMore:readNow.hasMore}:{messages:readNow.messages,nextOffset:readNow.nextOffset,hasMore:readNow.hasMore};
    pageRef.current=next; setPage(next); setMode('engine'); setFailed(false); setMoreFailed(false);
    if(readNow.messages.length||cut) rememberPage(storage,{messages:readNow.messages,nextOffset:readNow.nextOffset,hasMore:readNow.hasMore});
   } else if(modeRef.current==='engine'&&pageRef.current&&!cut) setFailed(false);
   else { const empty={messages:[],nextOffset:0,hasMore:false}; pageRef.current=empty; setPage(empty); setMode('engine'); setFailed(false); if(cut) rememberPage(storage,empty); }
   return 'read';
  }
  const again=readNow.state==='unread'||readNow.state==='unreachable';
  if(pageRef.current||modeRef.current==='engine') setFailed(true);
  else { setMode('unread'); setUnreadAgain(again); }
  return again?'again':'stop';
 };
 const refresh=async(cutNow=false):Promise<Refreshed>=>{
  newestReads.current+=1; setBegan(true); setAsking(count=>count+1);
  const order=++readOrder.current;
  let outcome:Refreshed|'stale';
  try { outcome=await readNewest(cutNow,order); } finally { newestReads.current-=1; setAsking(count=>count-1); }
  if(outcome==='stale') return 'again';
  // A read that failed while another is still out (a tab's refresh beside the cut's own read) leaves the older page
  // waiting for that one; the last one out answers it either way.
  if(outcome==='again'&&owedCut.current&&newestReads.current>0) return outcome;
  const waiting=landings.current; landings.current=[];
  for(const land of waiting) land(outcome);
  return outcome;
 };
 useEffect(()=>{ refreshRef.current=refresh; });
 // The last good read this browser kept shows at once, then a read asks the Engine again (and a tab that comes back
 // asks once more).
 useEffect(()=>{
  // Another Conversation owes no cut, and a read asked for the one before is not drawn here.
  generation.current+=1; owedCut.current=false;
  lastAsk.current=Date.now();
  void refreshRef.current();
  // A tab that comes back asks once, whichever of the two events arrives first (they fire together). A read that may
  // answer later — the Engine slow, or an older page being read as they came back (#2208) — is asked again until one
  // lands, since nothing else asks for a person who just came back.
  let stopped=false; let timer:ReturnType<typeof setTimeout>|undefined;
  const readAgain=async(wait:number)=>{
   if(stopped||await refreshRef.current()!=='again'||stopped) return;
   timer=setTimeout(()=>void readAgain(Math.min(wait*2,15000)),wait);
  };
  const shown=()=>{
   if(document.visibilityState!=='visible') return;
   const now=Date.now(); if(now-lastAsk.current<1000) return;
   lastAsk.current=now; void readAgain(1000);
  };
  window.addEventListener('focus',shown);
  document.addEventListener('visibilitychange',shown);
  // A read this mount left out is dropped when it goes (#1914): a later mount's cut may have forgotten the kept page,
  // and a read asked before it must not write it back.
  return ()=>{ stopped=true; if(timer) clearTimeout(timer); generation.current+=1; window.removeEventListener('focus',shown); document.removeEventListener('visibilitychange',shown); };
 },[company,conversation]);
 const more=async()=>{
  if(!pageRef.current?.hasMore||olderRef.current) return false;
  olderRef.current=true; setOlder(true);
  try {
   // While a cut is owed (#1930), what is drawn and its cursor are from before it: an older page read from that cursor
   // would count rows the cut took and skip the ones before the cut's page. The read waits for the cut's own read to
   // land and reads from its page's cursor. A cut whose read already failed is read again by the scroll itself, so it
   // never waits on nothing; a read that fails again ends this scroll, and the next one asks again.
   while(owedCut.current) {
    const landed=new Promise<Refreshed>(land=>landings.current.push(land));
    if(!newestReads.current) void refresh();
    if(await landed!=='read') return false;
   }
   let current=pageRef.current;
   if(!current?.hasMore) return false;
   // A page can hold only tool calls, tool results or hidden messages: read on until a page has something to draw, or
   // the history ends, so the messages before it are never lost. Twenty pages at a time; a later scroll goes on.
   const asked=generation.current;
   for(let step=0;step<20;step++) {
    const readNow=await read(current.nextOffset);
    // An older page read before a cut counts rows the cut took: it is dropped, and the cut's own page is kept.
    if(asked!==generation.current) return false;
    if(readNow.state!=='found'||!pageRef.current) { setMoreFailed(true); return false; }
    setMoreFailed(false);
    const seen=new Set(pageRef.current.messages.map(message=>message.id));
    // New messages can shift the newest-relative offset while the tab is open: only messages older than the oldest
    // drawn, and of a turn not already drawn, are prepended; a newer one waits for the refresh that shows it.
    const oldest=pageRef.current.messages[0]?.created_at;
    const turns=new Set(pageRef.current.messages.flatMap(message=>message.turn?[message.turn]:[]));
    // A question the Agent asked (#1328) is no reply of a turn already drawn: it is carried by its own id.
    const carried=readNow.messages.filter(message=>!seen.has(message.id)&&(!oldest||message.created_at<=oldest)&&(isAsked(message)||!(message.author==='agent'&&message.turn&&turns.has(message.turn))));
    if(carried.length) {
     // An older page whose only rows are copies of a question a stopped row draws adds nothing to see (#2373): the page keeps
     // them, and the read goes on to the page before, as it does for a page that holds nothing to draw.
     const drew=oneQuestionEach([...carried,...pageRef.current.messages]).length>oneQuestionEach(pageRef.current.messages).length;
     current={messages:[...carried,...pageRef.current.messages],nextOffset:readNow.nextOffset,hasMore:readNow.hasMore};
     pageRef.current=current; setPage(current);
     if(drew) return true;
     if(!readNow.hasMore) return false;
     continue;
    }
    current={...pageRef.current,nextOffset:readNow.nextOffset,hasMore:readNow.hasMore};
    pageRef.current=current; setPage(current);
    if(!readNow.hasMore) return false;
   }
   return false;
  } finally { olderRef.current=false; setOlder(false); }
 };
 // What is drawn is the page with each question once; the page kept and compared is the one the Engine's reads made.
 const drawn=useMemo(()=>page&&{...page,messages:oneQuestionEach(page.messages)},[page]);
 return {page:drawn,busy:!began||asking>0||older,mode,unreadAgain,failed,older,moreFailed,more,usage,refresh:()=>refreshRef.current(),cut:()=>refreshRef.current(true),hasMore:page?.hasMore??false};
}

// A first read that failed while the page follows a Turn (#1921: the Engine slow, or still making the session on another
// server) is read again on its own, a second after, then less often, up to every ten seconds, until a read lands, one
// answers it never will (`stop`: signed out, no longer allowed, gone), or the Turn is no longer followed; the Turn's end
// reads it once more as it does any Conversation.
export function useReadAgain(refresh:()=>Promise<Refreshed>,on:boolean) {
 const refreshRef=useRef(refresh);
 useEffect(()=>{ refreshRef.current=refresh; });
 useEffect(()=>{
  if(!on) return;
  let done=false; let timer:ReturnType<typeof setTimeout>|undefined;
  const after=(wait:number)=>{ timer=setTimeout(()=>{ void refreshRef.current().then(outcome=>{ if(!done&&outcome==='again') after(Math.min(wait*2,10000)); }); },wait); };
  after(1000);
  return ()=>{ done=true; clearTimeout(timer); };
 },[on]);
}
