import { startTransition } from 'react';
import { pageReadHeader } from '@/lib/page-read.mjs';
import { setPageBeingOpened } from '@/lib/page-opening';
import { deviceAppOn } from '@/lib/device-door';
import { placeAt, type Place } from './address';
import { bring } from './apart';
import { keptAt } from './kept';
import { allSaved } from './leaving';
import { readsOf, type Reads } from './reads';
import { cutOffSince, onReach } from '@/lib/install-reach';
import { onForgotten } from '@/lib/kept-reads';
import { bringOver, holdsSomething } from '@/lib/quiet-moment';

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

/** Whether any read of a place was last answered from this browser. */
const fromHere=({ask,around,frame}:Place)=>[ask,around,frame].some(read=>read!==null&&keptAt(read)!==null);

/** The Company's frame as it was last asked for: one asked afresh is the next page's too, though the page it was asked for is left before
 * it lands. */
let frame:{of:string,read:Reads['frameRead']}|undefined;
function frameOf(place:Place,read:Reads['frameRead']) {
 const mine=frame={of:place.frame,read};
 const lost=()=>{ if(frame===mine) frame=state&&{of:state.place.frame,read:state.reads.frameRead}; };
 read.then(({kind})=>{ if(kind!=='screen') lost(); },lost);
}

function readsAt(place:Place,{afresh=false,ahead=false,whole=false}:{afresh?:boolean,ahead?:boolean,whole?:boolean}={}):Reads {
 bring(place.screen);
 const held=kept.get(place.ask);
 // One given from this browser's last reads is asked again once the install can answer (device/kept.ts).
 if(held&&!afresh&&Date.now()-held.at<keptFor&&(cutOffSince()!==null||!fromHere(place))) return held.reads;
 // The Company's frame on the page stays from page to page of it; what is a page's own is asked with it.
 const frameRead=afresh?undefined:frame?.of===place.frame?frame.read:state?.place.frame===place.frame?state.reads.frameRead:undefined;
 const reads=readsOf(place,{frameRead,ahead,first:!state,whole});
 if(!frameRead) frameOf(place,reads.frameRead);
 kept.set(place.ask,{at:Date.now(),reads});
 // Only a page that can be drawn is kept: one that failed, or that sends the person elsewhere, is asked again.
 const forget=()=>{ if(kept.get(place.ask)?.reads===reads) kept.delete(place.ask); };
 reads.to.then(to=>{ if(to!==null) forget(); },forget);
 reads.screen.then(read=>Promise.all(Object.values(read?.data??{}))).catch(forget);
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
// The fragment it was asked for with, and the turn of the last page of the server's gone to.
let fragment='', left=0;
function asked(place:Place,how:'assign'|'replace',{hash='',afresh=false,whole=false}:{hash?:string,afresh?:boolean,whole?:boolean}={}):Reads {
 const first=!state, reads=readsAt(place,{afresh,whole}), mine=++turn;
 wanted=place; fragment=hash;
 reads.to.then(async to=>{
  if(to===null||mine!==turn||await reads.newer&&stays(mine)||mine!==turn) return;
  // A fragment goes on with the person, as a browser takes one through a redirect.
  const on=to.includes('#')?to:to+hash;
  // Sent on to another moved screen (Work to its board), the app opens it itself; the page's own address again is one to load anew.
  if(!first&&to!==place.href&&placeOf(new URL(on,location.href))) navigate(on,how==='assign'?'push':'replace',true); else load(how,on);
 },()=>undefined);
 return reads;
}

/** Loads an address. One that differs from the page's in its fragment alone is no load to the browser but a step of the history, which would be
 * asked for again, and again: it is written first and the page loaded from it. */
function load(how:'assign'|'replace',to:string) {
 const url=new URL(to,location.href);
 if(!url.hash||url.pathname+url.search!==location.pathname+location.search||url.origin!==location.origin) { location[how](to); return; }
 writing=true; try { history.replaceState(history.state,'',url.href); } finally { writing=false; }
 location.reload();
}

/** The page read again where it stands, and answered by a newer release, is loaded from it, but not over anything a load would cut or lose:
 * it then stays as it is, and the release is taken at a quiet moment (#5796, app/page-open.tsx). */
function stays(mine:number) {
 if(!holdsSomething()&&bringOver()) return false;
 if(mine===turn) { kept.clear(); wanted=state.place; const {pathname,search,hash}=location; startTransition(()=>draw(()=>({...state,pathname,search,hash,write:null,scroll:false,leaving:false,gone:false}))); }
 return true;
}

/** The app's first state, from the address the browser opened; null for one that is the server's. */
export function opened():State|null {
 const url=new URL(location.href), place=placeAt(url);
 return place&&(state={place,reads:asked(place,'replace',url),pathname:url.pathname,search:url.search,hash:url.hash,write:'replace',scroll:false,leaving:false});
}

/** Goes to a page of the server's by `go`, once nothing here is unsaved (device/leaving.ts). With no connection, or no
 * install at the end of it, the browser would put its own error page in the place of this one and of what is written on it, so it is waited
 * for as a page's own request waits for it, and says so (lib/link.tsx). */
function leave(pathname:string,go:()=>void) {
 const mine=left=++turn;
 startTransition(()=>draw(now=>({...now,leaving:true})));
 const connected=(navigator.onLine===false||cutOffSince()!==null)&&fetch('/manifest.webmanifest',{method:'HEAD',cache:'no-store',headers:{[pageReadHeader]:pathname}});
 // What is drawn then is no step of the history: the one this page was opened by is made.
 const saved=allSaved(()=>{ if(mine===turn) draw(now=>({...now,write:null,gone:true})); });
 Promise.all([connected,saved]).then(()=>{ if(mine===turn) go(); },()=>undefined);
}

// The switch in Settings may have turned the app off meanwhile: the next page is then the server's, whichever it is.
const placeOf=(url:URL)=>url.origin===location.origin&&deviceAppOn()?placeAt(url):null;
function navigate(href:string,write:'push'|'replace',scroll:boolean) {
 const url=new URL(href,location.href), place=placeOf(url), how=write==='push'?'assign':'replace';
 if(!place) { leave(url.pathname,()=>location[how](url.href)); return; }
 const reads=asked(place,how,url);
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
  // On its way to a page of the server's, which is drawn afresh: what is kept is let go, and the way there goes on.
  if(left===turn) { kept.clear(); return; }
  const still=wanted===state.place, place=still?placeAt(new URL(location.href))??state.place:wanted;
  kept.clear();
  const reads=asked(place,'replace',{hash:still?location.hash:fragment,afresh:true,whole:still});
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

/** Follows a component's own change of the address, which asks for no page, for the life of the page. `drawing` sets the app's state. */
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
 // The install answers again: a page drawn from the last reads is read from it.
 const off=onReach(()=>{ if(fromHere(state.place)) router.refresh(); });
 // Signed out in another tab: what this one read before is opened again by no move of its own.
 const end=onForgotten(()=>kept.clear());
 return ()=>{ off(); end(); undo.forEach(each=>each()); };
}

/** Follows the browser's own steps of its history. React draws one before the next listener of that step hears of it, so this one is
 * added after those of the page's parts, as Next's is: they know where the person is going before it is drawn. */
export function followSteps() {
 const stepped=({state:entry}:PopStateEvent)=>{
  const url=new URL(location.href), place=placeOf(url), at={pathname:url.pathname,search:url.search,hash:url.hash,write:null,scroll:false,leaving:false,gone:false};
  if((entry as Record<string,unknown>|null)?.[mark]===state.place.ask) { turn+=1; wanted=state.place; startTransition(()=>draw(()=>({...state,...at}))); return; }
  if(!place) { leave(url.pathname,()=>location.reload()); return; }
  const held=heldAs(place,entry), reads=asked(held,'replace',url);
  startTransition(()=>draw(()=>({place:held,reads,...at})));
 };
 // Back from the server's page, the browser may show this one again as it left it.
 const back=({persisted}:PageTransitionEvent)=>{ if(!persisted) return; turn+=1; wanted=state.place; setPageBeingOpened(null); startTransition(()=>draw(()=>({...state,write:null,scroll:false,leaving:false,gone:false}))); };
 addEventListener('popstate',stepped); addEventListener('pageshow',back);
 return ()=>{ removeEventListener('popstate',stepped); removeEventListener('pageshow',back); };
}
