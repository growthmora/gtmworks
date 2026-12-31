'use client';
import { useEffect } from 'react';
import { deviceAppOn } from './device-door';

// When a page may load itself to take a new version (#5814, ADR 0088, app/page-open.tsx): at a moment that is *quiet*, when
// nobody would lose anything by it. What is asked, of the page and of every page of gtmworks's own in a frame of it (the
// page beside, Lead's dock, the Plan board):
//  - nothing there would ask the person before leaving: the browser's own question is put to the page as an event, and
//    whoever would answer it does (a Settings field not saved, a Plan board's write);
//  - nothing says it is busy: a part that is (a reply that runs, a write on its way, a microphone that is open) refuses the
//    event `gtmworks:may-load` while it is (`keepsPage`), so each part answers for itself, a frame's page in its own way;
//  - no field holds words typed into it. One that keeps them in the browser, or asks before they are lost, says so as it
//    does (`wordsKept`) and no longer counts. In an open window they always do, and so does a file chosen there: the window
//    itself does not come back;
//  - no sound or video plays on it;
//  - and the page is out of sight, or was not touched for a minute. What a person does in a frame of another site, or in a
//    page an Agent made, is not told here: while the keyboard is in one, the page counts as touched.
// What only the page's memory holds and is to be there after the load goes over with it: `bringOver` asks each part for its
// own (`goesOver`), and the page loaded finds it (`broughtOver`).
//
// The same goes over between the two doors (#5792, ADR 0115): while some screens are the server's pages and others the Device app's
// (lib/device-screens.mjs), a way from one to the other loads the window anew, where one within either keeps its memory. So on a
// device with the app on each page hands over as it goes, and the next takes it where that page's own link, or Back or Forward,
// brought the person: an address typed, a link from elsewhere and the person's own reload begin as ever.
const mayLoad='gtmworks:may-load', loads='gtmworks:loads';
const untouched=60_000;
const windows='dialog,[role="dialog"],[role="alertdialog"],[aria-modal="true"],[popover]';
const notWords=new Set(['checkbox','radio','range','color','button','submit','reset','image','hidden']);
const touches=['pointerdown','pointermove','keydown','wheel','touchstart'] as const;

// On the document, where the page around a frame finds what the frame's own code or itself noted there.
type Noted={typed:Set<Element>,touched:number};
type Noting=Document&{gtmworksNoted?:Noted};
/** The document in a frame, once it is a page of gtmworks's own; null for any other. */
function pageIn(frame:unknown):Noting|null {
 try { const page=(frame as HTMLIFrameElement).contentDocument; return page&&page.URL!=='about:blank'?page:null; } catch { return null; }
}
const framesOf=(page:Document)=>[...page.querySelectorAll('iframe')].flatMap(frame=>pageIn(frame)??[]);
function note(page:Noting):Noted {
 if(page.gtmworksNoted) return page.gtmworksNoted;
 const noted:Noted=page.gtmworksNoted={typed:new Set(),touched:Date.now()}; const on={capture:true,passive:true};
 page.addEventListener('input',event=>{ noted.typed.add(event.composedPath()[0] as Element); },on);
 for(const each of touches) page.addEventListener(each,()=>{ noted.touched=Date.now(); },on);
 page.addEventListener('load',event=>{ const inside=pageIn(event.target); if(inside) note(inside); },true);
 for(const inside of framesOf(page)) if(inside.readyState==='complete') note(inside);
 return noted;
}
/** What is typed and touched on this page, and in its frames, is noted from here on. */
export const notePage=()=>void note(document);

const wordsOf=(field:Element)=>('value' in field?String(field.value):field.textContent??'').trim();
/** Whether words typed here would be lost: a search typed over a list outside a window is no one's writing. */
function holdsWords(page:Noting) {
 const {typed}=note(page);
 for(const field of typed) if(!field.isConnected||notWords.has((field as HTMLInputElement).type)||field.tagName==='SELECT') typed.delete(field);
 // A file input is often emptied once its file is taken in.
 return [...typed].some(field=>{ const {type}=field as HTMLInputElement, inWindow=!!field.closest(windows); return type==='file'?inWindow:wordsOf(field)&&(inWindow||type!=='search'); });
}
/** Whether the keyboard is in a frame this page cannot read. */
const inOther=(page:Document)=>{ const at=page.activeElement; return at?.tagName==='IFRAME'&&page.hasFocus()&&!pageIn(at); };
const plays=(page:Document)=>[...page.querySelectorAll<HTMLMediaElement>('audio,video')].some(one=>!one.paused&&!one.ended&&(one.tagName==='VIDEO'||!one.muted));
/** Whether this page would ask the person before they left. */
function asksFirst(page:Document) {
 const leaving=page.createEvent('BeforeUnloadEvent') as BeforeUnloadEvent; leaving.initEvent('beforeunload',false,true);
 return !!page.defaultView&&(!page.defaultView.dispatchEvent(leaving)||leaving.returnValue!=='');
}
/** Whether a part of this page is busy, or would ask the person before they left. */
const refuses=(page:Document)=>asksFirst(page)||page.defaultView?.dispatchEvent(new Event(mayLoad,{cancelable:true}))===false;
/** Whether this page, or one of gtmworks's own in a frame of it, holds what is not saved yet. */
export const unsaved=(page:Document=document):boolean=>asksFirst(page)||framesOf(page).some(unsaved);
/** Whether this moment is quiet. */
export function quiet(page:Document=document):boolean {
 const all=(at:Document):Document[]=>[at,...framesOf(at).flatMap(all)]; const pages=all(page), now=Date.now();
 return (page.hidden||pages.every(one=>now-note(one).touched>=untouched&&!inOther(one)))&&!pages.some(one=>holdsWords(one)||plays(one)||refuses(one));
}

/** While `busy` answers yes, the page does not load itself. Answers how to end it. */
export function keepsPage(busy:()=>boolean):()=>void {
 if(typeof window==='undefined') return ()=>{};
 const asked=(event:Event)=>{ if(busy()) event.preventDefault(); };
 window.addEventListener(mayLoad,asked); return ()=>window.removeEventListener(mayLoad,asked);
}
export function useKeepsPage(busy:boolean) { useEffect(()=>busy?keepsPage(()=>true):undefined,[busy]); }
/** What `field` holds is kept, or asks before it is lost: it holds the page no more, until something else is typed in it. */
export function wordsKept(field:Element|null) { if(field&&!field.closest(windows)) (document as Noting).gtmworksNoted?.typed.delete(field); }

// What goes over a load, in the tab's own storage. Read as the page starts, and only that of a load just made: the person's own
// reload, or a link opened later, begins as it always did. Each name begins with the window's own: the page and the one in Lead's dock may show the same chat.
const overKey='gtmworks:over-load', overFor=60_000, ownName=(view:Window)=>`${view.name}|`;
type Over=Record<string,unknown>;
/** What this page was loaded by: `crossing` where it came over from the other door, by a `link` or by `back` (Back or Forward). */
let crossing:'link'|'back'|null=null;
function crossed(from:string) {
 // A page in a frame came over with the one around it.
 const top=window.top!, [entry]=top.performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
 return entry?.type==='back_forward'?'back':entry?.type==='navigate'&&top.document.referrer===from?'link':null;
}
const brought:Map<string,unknown>=(()=>{
 try { const {at,over,from}=JSON.parse(sessionStorage.getItem(overKey)??'null') as {at:number,over:Over,from?:string}; const own=ownName(window);
  if(from!==undefined&&!(crossing=crossed(from))) return new Map();
  return new Map(Object.entries(Date.now()-at<overFor?over:{}).flatMap(([key,value])=>key.startsWith(own)?[[key.slice(own.length),value]]:[]));  } catch { return new Map(); }
})();
// Gone with the page that found it, so the person's own reload of that page begins as any other. The page in a frame reads it too.
const forget=()=>{ try { sessionStorage.removeItem(overKey); } catch { /* none was kept */ } };
if(brought.size&&window.top===window.self) window.addEventListener('pagehide',forget);
/** Whether a link of the other door's page opened this one: what is put back where it was left is put back by Back and Forward alone. */
export const cameByLink=()=>crossing==='link';
/** What went over this page's load under names that begin with `name`, once: [the rest of its name, its value]. */
export function broughtOver<T>(name:string):[string,T][] {
 const found=[...brought].filter(([key])=>key.startsWith(name)); for(const [key] of found) brought.delete(key);
 return found.map(([key,value])=>[key.slice(name.length),value as T]);
}
/** Asked as the page loads itself: `give` puts what is to go over in `over`, by name. Answers how to end it. */
export function goesOver(give:(over:Over)=>void):()=>void {
 if(typeof window==='undefined') return ()=>{};
 const asked=(event:Event)=>give((event as CustomEvent<Over>).detail);
 window.addEventListener(loads,asked); return ()=>window.removeEventListener(loads,asked);
}
// The page loads itself, so its end is no way to the other door.
let loading=false;
// What nobody here has taken goes on to the next page, whose it may be.
goesOver(over=>{ for(const [key,value] of brought) over[key]=value; });
/** Takes over what the parts of this page, and of the pages in its frames, give; false when the browser refused to hold it. `from`: this
 * page's address, for a load that is not its own but a way to the other door. */
export function bringOver(page:Document=document,from?:string):boolean {
 const over:Over={};
 const ask=(at:Document)=>{ const view=at.defaultView; if(!view) return; const own:Over={}; view.dispatchEvent(new CustomEvent(loads,{detail:own})); for(const [key,value] of Object.entries(own)) over[ownName(view)+key]=value; framesOf(at).forEach(ask); };
 loading=from===undefined; ask(page); window.removeEventListener('pagehide',forget); try { sessionStorage.setItem(overKey,JSON.stringify({at:Date.now(),over,from})); return true; } catch { return false; }
}
if(typeof window!=='undefined'&&window.top===window.self) window.addEventListener('pagehide',()=>{ if(!loading&&deviceAppOn()) bringOver(document,location.href.split('#')[0]); });
