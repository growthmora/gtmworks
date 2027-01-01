import { readOrder, unreadAfter } from '@/lib/read-order';
import { newFiling, type Filing } from '@/lib/turn-filing';
import { holdsNewer, joinNewest, joinOlder, oneQuestionEach, type Page } from '@/app/conversation/store-rows';

// The Conversation store (ADR 0063): every read of a Conversation (the newest page, an older page, the catch-up read, the
// title) takes its number from here when it is asked for and hands its answer back with it. The store gives the page one
// view, and an answer from an older read never replaces rows a newer read drew. No hook or component merges a
// Conversation's rows itself: the rules of how a page joins the rows are in store-rows.ts, which only this file calls.
//
// `page`: the rows drawn, each question once; `mode`: whether they were read (`unread`: a first read failed, `missing`: the
// Engine no longer holds the Agent's profile, #1058); `needsNewer`: the last read needs a
// newer version of the Company's Agents (#4491); `failed`: the page says it could not refresh after a good read (`newest`); `older`: the page
// before the oldest drawn is being read; `moreFailed`: that read failed; `title`: the newest title a read of the
// Conversation's session held, or null while none did.
type Mode='reading'|'engine'|'unread'|'missing';
export type Refreshed='read'|'again'|'stop';
export type EngineRead=(Page&{state:'found'})|{state:'none'|'notSeen'|'missing'|'agentMissing'|'refused'|'unreachable'|'unread'|'older'};
type View={page:Page|null,mode:Mode,unreadAgain:boolean,needsNewer:boolean,failed:boolean,older:boolean,moreFailed:boolean,hasMore:boolean,title:string|null};
// What this browser keeps of the newest page between loads (engine-page.ts): the store tells it what to keep or forget.
export type Keep={remember:(page:Page)=>void,forget:()=>void};
// How a newest read's answer was taken. `stale`: a cut or a leave came after the read began, so its answer was dropped.
// `reconcile`: the answer was older than the page drawn and holds something the page lacks, so a read must be asked again.
type Landed={outcome:Refreshed|'stale',reconcile?:true};
// How an older page's answer was taken: `drew` something to see, `more` rows that draw nothing yet (read the page before
// it), `end` of the history, `failed`, or `stale` (a cut came after the read began).
type OlderLanded='drew'|'more'|'end'|'failed'|'stale';

const empty:Page={messages:[],nextOffset:0,hasMore:false};
export type ConversationStore={
 view:()=>View,
 subscribe:(listener:()=>void)=>()=>void,
 /** A newest read being asked for: its number. */
 read:()=>number,
 /** A cut (#1509) asked: every read numbered before it is dropped, and its own read owes the whole history (#1906). */
 cut:()=>number,
 /** The Conversation changed or the page left: every read asked before is dropped, and no cut is owed. */
 leave:()=>void,
 /** A cut was asked and its read has not landed. */
 owed:()=>boolean,
 /** A read numbered at or after this one has landed with the session and is drawn (#2857): a Turn's end waits for the
  * first read asked after it to land, its own or another's, so a slow answer never keeps the live turn beside the reply. */
 drawnSince:(order:number)=>boolean,
 /** Told each time a read lands with the session and is drawn, whether or not the view changed (#2857): the end's wait
  * listens here, since a later read that draws the rows already shown changes no view and tells no view's listener. */
 onDrawn:(listener:()=>void)=>()=>void,
 /** The page this browser kept, drawn at once when nothing is drawn yet. */
 seed:(held:Page)=>void,
 /** A newest read's answer. One missed read is a moment on the network (#5826): over a page drawn, a read that may answer later
  * is said to have failed only as the `unreadAfter`th in a row. An answer that asking again will not change, one from older
  * Agents and one the person asked for by a press (`pressed`) are said at once. */
 newest:(order:number,read:EngineRead,pressed?:boolean)=>Landed,
 /** An older page being asked for: false while one is out or nothing is before the oldest drawn. */
 olderBegin:()=>boolean,
 olderEnd:()=>void,
 /** Where the page before the oldest drawn is read from. */
 cursor:()=>number|null,
 olderLanded:(order:number,read:EngineRead)=>OlderLanded,
 /** A title a read held; null when that read's list does not hold the session yet. */
 titled:(order:number,title:string|null)=>void,
 /** Each send's Turn, filed by the send's key (lib/turn-filing.ts, #2755), so a Turn's frames join its message in any order. */
 filing:Filing,
};

export function createConversationStore(first:Page|null,keep:Keep):ConversationStore {
 const order=readOrder(); const filing=newFiling();
 let page=first; let mode:Mode=first?'engine':'reading'; let unreadAgain=false; let needsNewer=false; let failed=false; let missed=0; let missedBy=0; let olderOut=false; let moreFailed=false;
 let title:string|null=null; let titleOrder=0;
 // The reads numbered up to `fenced` were asked before a cut or a leave: their answers are dropped.
 let last=0; let fenced=0; let owedCut=false;
 // The newest read that landed with the session and was drawn.
 let drawnRead=0;
 const listeners=new Set<()=>void>(); const drawnListeners=new Set<()=>void>();
 const drew=(asked:number)=>{ drawnRead=Math.max(drawnRead,asked); drawnListeners.forEach(listener=>listener()); };
 let rawPage:Page|null|undefined; let drawnPage:Page|null=null;
 const build=():View=>{
  if(page!==rawPage) { rawPage=page; drawnPage=page&&{...page,messages:oneQuestionEach(page.messages)}; }
  return {page:drawnPage,mode,unreadAgain,needsNewer,failed,older:olderOut,moreFailed,hasMore:page?.hasMore??false,title};
 };
 let snapshot=build();
 const publish=()=>{
  const next=build();
  if((Object.keys(next) as (keyof View)[]).every(key=>next[key]===snapshot[key])) return;
  snapshot=next; listeners.forEach(listener=>listener());
 };
 const next=()=>{ const taken=order.next(); last=taken; return taken; };
 return {
  filing,
  view:()=>snapshot,
  subscribe:listener=>{ listeners.add(listener); return ()=>{ listeners.delete(listener); }; },
  read:next,
  cut:()=>{ fenced=last; owedCut=true; keep.forget(); return next(); },
  leave:()=>{ fenced=last; owedCut=false; },
  owed:()=>owedCut,
  drawnSince:asked=>drawnRead>=asked,
  onDrawn:listener=>{ drawnListeners.add(listener); return ()=>{ drawnListeners.delete(listener); }; },
  seed:held=>{ if(page) return; page=held; mode='engine'; publish(); },
  newest:(asked,read,pressed=false)=>{
   if(asked<=fenced) return {outcome:'stale'};
   // A read asked before one already drawn: its answer must not replace that page. It can still be the newer snapshot though,
   // if the Engine answered it later: a message the page lacks or holds differently, or one the page has and the answer no
   // longer does (an /undo). Ask again rather than leave the page behind. A failed read says nothing of the session: it may
   // answer later, so it is not the page the live read waits for.
   if(order.older(asked)) {
    if(read.state==='unread'||read.state==='unreachable'||read.state==='older') return {outcome:'again'};
    const differs=read.state==='none'?holdsNewer(page,'none'):read.state==='found'&&holdsNewer(page,read);
    return differs?{outcome:'again',reconcile:true}:{outcome:'read'};
   }
   const again=read.state==='unread'||read.state==='unreachable';
   // Reads out together that all fail are one miss: the next is of a read asked after it was counted.
   if(!again) missed=0; else if(asked>missedBy) { missed++; missedBy=last; }
   if(again&&missed<unreadAfter&&!pressed&&(page||mode==='engine')) return {outcome:'again'};
   // The Agents' plugin does not read a session this way yet (#4491): asked again, and said in its own line meanwhile.
   needsNewer=read.state==='older';
   const cut=owedCut;
   if(read.state==='none'||read.state==='found') owedCut=false;
   // The Engine no longer holds the Agent's profile (#1058): it is not made again, and the page says it is missing. No later
   // read can answer, so the read ends.
   if(read.state==='agentMissing') { order.draw(asked); mode='missing'; publish(); return {outcome:'stop'}; }
   // A Conversation whose session the Engine has not made yet (no Run started on it) holds no message.
   if(read.state==='none') {
    order.draw(asked);
    if(!page||cut) { page=empty; if(cut) keep.remember(empty); }
    mode='engine'; failed=false; publish(); drew(asked); return {outcome:'read'};
   }
   if(read.state==='found') {
    order.draw(asked);
    // A page of only tool calls draws nothing, and a page with messages after it is not the end: an empty page is the first
    // page all the same, so the read goes on to the page before it (#875).
    if(read.messages.length||read.hasMore) {
     const joined=joinNewest(page,read,cut,olderOut);
     if(joined==='wait') { failed=false; mode='engine'; publish(); return {outcome:'again'}; }
     page=joined; mode='engine'; failed=false; moreFailed=false;
     if(read.messages.length||cut) keep.remember({messages:read.messages,nextOffset:read.nextOffset,hasMore:read.hasMore});
    } else if(mode==='engine'&&page&&!cut) failed=false;
    else { page=empty; mode='engine'; failed=false; if(cut) keep.remember(empty); }
    publish(); drew(asked); return {outcome:'read'};
   }
   if(page||mode==='engine') failed=true; else { mode='unread'; unreadAgain=again||needsNewer; }
   publish(); return {outcome:again||needsNewer?'again':'stop'};
  },
  olderBegin:()=>{
   if(!page?.hasMore||olderOut) return false;
   olderOut=true; publish(); return true;
  },
  olderEnd:()=>{ olderOut=false; publish(); },
  cursor:()=>page?.hasMore?page.nextOffset:null,
  olderLanded:(asked,read)=>{
   // An older page read before a cut counts rows the cut took: it is dropped, and the cut's own page is kept.
   if(asked<=fenced) return 'stale';
   if(read.state!=='found'||!page) { moreFailed=true; publish(); return 'failed'; }
   moreFailed=false;
   const joined=joinOlder(page,read); page=joined.page; publish();
   return joined.drew?'drew':read.hasMore?'more':'end';
  },
  titled:(asked,held)=>{
   // A list that does not hold the session yet says nothing of its title (#1228); an older answer never replaces a newer.
   if(held===null||held===''||asked<titleOrder) return;
   titleOrder=asked; title=held; publish();
  },
 };
}
