import { startTransition } from 'react';
import { toast } from '@/app/toast';
import { i18n } from '@/lib/i18n.mjs';
import { setPageBeingOpened } from '@/lib/page-opening';
import { placeAt, type Place } from './address';
import { allSaved } from './leaving';
import { readsOf, type Reads } from './reads';

// The Device app's router (#5783). It keeps gtmworks's own addresses, and moves between the screens of the one list
// (lib/device-screens.mjs) as Next does between the server's: the page stays until what the next one is drawn from has come,
// then the address and the page change together. An address not on the list is loaded from the server, in this window.

/** What the app draws: a place from its reads, at the address the browser shows, whose query a component may have changed since.
 * `write` is how the browser's history says it, once it is drawn; `leaving` while the server's page is loading in its place, and `gone` where
 * this one was taken away meanwhile, to save what it held (device/leaving.ts). */
export type State={place:Place,reads:Reads,pathname:string,search:string,hash:string,write:'push'|'replace'|null,scroll:boolean,leaving:boolean,gone?:boolean};

// A page asked for in the last five minutes is opened as it was kept (next.config.mjs staleTimes), until something asks afresh.
const keptFor=300_000;
const kept=new Map<string,{at:number,reads:Reads}>();
// A history entry of this app names what it was drawn from, so a step back to one is told from an entry of the server's.
const mark='gwDevice';

/** The state on the page. */
let state:State;
let draw:(next:(state:State)=>State)=>void=()=>{};
/** Told by the app at each commit. */
export const committed=(now:State)=>{ state=now; };

function readsAt(place:Place,{afresh=false,ahead=false}:{afresh?:boolean,ahead?:boolean}={}):Reads {
 const held=kept.get(place.ask);
 if(held&&!afresh&&Date.now()-held.at<keptFor) return held.reads;
 const reads=readsOf(place,{frame:!afresh&&state?.place.frame===place.frame?state.reads.frame:undefined,ahead,first:!state});
 kept.set(place.ask,{at:Date.now(),reads});
 // Only a page that can be drawn is kept: one that failed, or that sends the person elsewhere, is asked again.
 const forget=()=>{ if(kept.get(place.ask)?.reads===reads) kept.delete(place.ask); };
 reads.to.then(to=>{ if(to!==null) forget(); },forget); reads.draw.catch(forget);
 reads.screen.then(screen=>screen?.rest).catch(forget);
 return reads;
}

/** Whether a step of the browser's history is to a page still held as it was drawn, the address it stands at having been changed in
 * place since (a board named, the Plan board's own pages): it is drawn from the same reads, as Next draws it. */
const heldAs=(place:Place,entry:unknown)=>{
 const ask=(entry as Record<string,unknown>|null)?.[mark], held=typeof ask==='string'?kept.get(ask):undefined;
 return held&&Date.now()-held.at<keptFor&&String(ask).split('?')[0]===place.ask.split('?')[0]?{...place,ask:String(ask)}:place;
};

// The last page asked for is the one that may send the person elsewhere, and the one a refresh asks for again: while it is not
// the one on the page, it is still being opened.
let turn=0;
let wanted:Place;
function asked(place:Place,how:'assign'|'replace',afresh=false):Reads {
 const first=!state, reads=readsAt(place,{afresh}), mine=++turn;
 wanted=place;
 reads.to.then(to=>{
  if(to===null||mine!==turn) return;
  // Sent on to another moved screen (Work to its board), the app opens it itself; the page's own address again is one to load anew.
  if(!first&&to!==place.href&&placeOf(new URL(to,location.href))) navigate(to,how==='assign'?'push':'replace',true); else location[how](to);
 },()=>undefined);
 return reads;
}

/** The app's first state, from the address the browser opened; null for one that is the server's. */
export function opened():State|null {
 const url=new URL(location.href), place=placeAt(url);
 return place&&(state={place,reads:asked(place,'replace'),pathname:url.pathname,search:url.search,hash:url.hash,write:'replace',scroll:false,leaving:false});
}

const placeOf=(url:URL)=>url.origin===location.origin?placeAt(url):null;
function navigate(href:string,write:'push'|'replace',scroll:boolean) {
 const url=new URL(href,location.href), place=placeOf(url), how=write==='push'?'assign':'replace';
 if(!place) {
  const mine=++turn; startTransition(()=>draw(now=>({...now,leaving:true})));
  void allSaved(()=>draw(now=>({...now,gone:true})),()=>{ if(mine===turn) toast(i18n().t('somethingWentWrongCheckYourConnectionAndTryAgain'),{icon:'alert'}); }).then(()=>{ if(mine===turn) location[how](url.href); });
  return;
 }
 const reads=asked(place,how);
 startTransition(()=>draw(()=>({place,reads,pathname:url.pathname,search:url.search,hash:url.hash,write:url.href===location.href?'replace':write,scroll,leaving:false})));
}

/** What `useRouter` of next/navigation gives, one object for the life of the page. */
export const router={
 push:(href:string,options?:{scroll?:boolean})=>navigate(href,'push',options?.scroll!==false),
 replace:(href:string,options?:{scroll?:boolean})=>navigate(href,'replace',options?.scroll!==false),
 back:()=>history.back(),
 forward:()=>history.forward(),
 /** Asks the frame's read and the screen's again, for the address as it is now, and draws them in place. While a page is being
  * opened, or refreshed, it is that one that is asked again, and it opens as it was asked for. */
 refresh() {
  const still=wanted===state.place, place=still?placeAt(new URL(location.href))??state.place:wanted;
  kept.clear();
  const reads=asked(place,'replace',true);
  startTransition(()=>draw(now=>still?{...now,place,reads,write:'replace',scroll:false}:{...now,place,reads}));
 },
 /** Asks for a screen before it is pressed; a page of the server's is not prepared. */
 prefetch(href:string) { const place=placeOf(new URL(href,location.href)); if(place) readsAt(place,{ahead:true}); },
};

let writing=false;
/** Says the state in the browser's history, as it is drawn and before any component reads the address. */
export function written({place,pathname,search,hash,write}:State) {
 if(!write) return;
 writing=true;
 try { history[write==='push'?'pushState':'replaceState']({...(write==='replace'?history.state as object|null:null),[mark]:place.ask},'',pathname+search+hash); }
 finally { writing=false; }
}

/** Follows the browser's history for the life of the page: a step of it, and a component's own change of the address, which
 * asks for no page. `drawing` sets the app's state. */
export function follow(drawing:(next:(state:State)=>State)=>void) {
 draw=drawing;
 const undo=(['pushState','replaceState'] as const).map(name=>{
  const before=history[name];
  history[name]=(data:unknown,title:string,url?:string|URL|null)=>{
   if(writing) { before.call(history,data,title,url); return; }
   const {ask}=state.place;
   before.call(history,{...(data as object|null),[mark]:ask},title,url);
   const {pathname,search,hash}=location;
   if(url) startTransition(()=>draw(now=>now.place.ask===ask?{...now,pathname,search,hash,write:null,scroll:false}:now));
  };
  return ()=>{ history[name]=before; };
 });
 const stepped=({state:entry}:PopStateEvent)=>{
  const url=new URL(location.href), place=placeAt(url), at={pathname:url.pathname,search:url.search,hash:url.hash,write:null,scroll:false,leaving:false,gone:false};
  if((entry as Record<string,unknown>|null)?.[mark]===state.place.ask) { turn+=1; wanted=state.place; startTransition(()=>draw(()=>({...state,...at}))); return; }
  if(!place) { location.reload(); return; }
  const held=heldAs(place,entry), reads=asked(held,'replace');
  startTransition(()=>draw(()=>({place:held,reads,...at})));
 };
 // Back from the server's page, the browser may show this one again as it left it.
 const back=({persisted}:PageTransitionEvent)=>{ if(!persisted) return; setPageBeingOpened(null); startTransition(()=>draw(()=>({...state,write:null,scroll:false,leaving:false,gone:false}))); };
 addEventListener('popstate',stepped); addEventListener('pageshow',back);
 return ()=>{ undo.forEach(each=>each()); removeEventListener('popstate',stepped); removeEventListener('pageshow',back); };
}
