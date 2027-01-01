'use client';
import { useEffect } from 'react';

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
const mayLoad='gtmworks:may-load', loads='gtmworks:loads';
const untouched=60_000;
const windows='dialog,[role="dialog"],[role="alertdialog"],[aria-modal="true"],[popover]';
const notWords=new Set(['checkbox','radio','range','color','button','submit','reset','image','hidden']);
const touches=['pointerdown','pointermove','keydown','wheel','touchstart'] as const;

// On the document, where the page around a frame finds what the frame's own code or itself noted there.
type Noted={typed:Set<Element>,kept:Map<Element,number>,touched:number};
type Noting=Document&{gtmworksNoted?:Noted};
/** The document in a frame, once it is a page of gtmworks's own; null for any other. */
function pageIn(frame:unknown):Noting|null {
 try { const page=(frame as HTMLIFrameElement).contentDocument; return page&&page.URL!=='about:blank'?page:null; } catch { return null; }
}
const framesOf=(page:Document)=>[...page.querySelectorAll('iframe')].flatMap(frame=>pageIn(frame)??[]);
function note(page:Noting):Noted {
 if(page.gtmworksNoted) return page.gtmworksNoted;
 const noted:Noted=page.gtmworksNoted={typed:new Set(),kept:new Map(),touched:Date.now()}; const on={capture:true,passive:true};
 page.addEventListener('input',event=>{ noted.typed.add(event.composedPath()[0] as Element); },on);
 for(const each of touches) page.addEventListener(each,()=>{ noted.touched=Date.now(); },on);
 page.addEventListener('load',event=>{ const inside=pageIn(event.target); if(inside) note(inside); },true);
 for(const inside of framesOf(page)) if(inside.readyState==='complete') note(inside);
 return noted;
}
/** What is typed and touched on this page, and in its frames, is noted from here on. */
export const notePage=()=>void note(document);

const wordsOf=(field:Element)=>('value' in field?String(field.value):field.textContent??'').trim();
// Words kept in the browser would be back after the load, so they hold no page the server draws. The Device app does not load over them
// while they are fresh (#5796): a person who stopped to think finds the page as they left it. Not for good: a draft left behind would hold the release for days.
let keptHold=0;
/** From here on, what a person wrote or chose and has not sent holds the page for so long after, in ms, even where the browser keeps it. */
export const keptWordsHold=(ms:number)=>{ keptHold=ms; };
/** Whether what was written or chosen at that time holds the page still. */
export const stillHolds=(at:number)=>keptHold>0&&Date.now()-at<keptHold;
/** Whether words typed here would be lost: a search typed over a list outside a window is no one's writing. */
function holdsWords(page:Noting) {
 const {typed,kept}=note(page);
 for(const [field,at] of kept) if(!field.isConnected||!stillHolds(at)) kept.delete(field);
 if([...kept.keys()].some(wordsOf)) return true;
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
const withFrames=(at:Document):Document[]=>[at,...framesOf(at).flatMap(withFrames)];
const holds=(pages:Document[])=>pages.some(one=>refuses(one)||holdsWords(one)||plays(one));
/** Whether a load would cut or lose something on this page, used this moment or not. */
export const holdsSomething=()=>holds(withFrames(document));
/** Whether this moment is quiet. */
export function quiet(page:Document=document):boolean {
 const pages=withFrames(page), now=Date.now();
 return (page.hidden||pages.every(one=>now-note(one).touched>=untouched&&!inOther(one)))&&!holds(pages);
}

/** While `busy` answers yes, the page does not load itself. Answers how to end it. */
export function keepsPage(busy:()=>boolean):()=>void {
 if(typeof window==='undefined') return ()=>{};
 const asked=(event:Event)=>{ if(busy()) event.preventDefault(); };
 window.addEventListener(mayLoad,asked); return ()=>window.removeEventListener(mayLoad,asked);
}
export function useKeepsPage(busy:boolean) { useEffect(()=>busy?keepsPage(()=>true):undefined,[busy]); }
/** What `field` holds is kept, or asks before it is lost: it holds the page no more, until something else is
 * typed in it, but for the Device app's time (`keptWordsHold`). `asks`: the part asks before they are lost for as long as they are not
 * saved, so they hold no longer than that. */
export function wordsKept(field:Element|null,asks=false) {
 const noted=(document as Noting).gtmworksNoted;
 if(field&&!field.closest(windows)&&noted?.typed.delete(field)&&keptHold&&!asks) noted.kept.set(field,Date.now());
}

// What goes over a load, in the tab's own storage. Read as the page starts, and only that of a load just made: the person's own
// reload, or a link opened later, begins as it always did. Each name begins with the window's own: the page and the one in Lead's dock may show the same chat.
const overKey='gtmworks:over-load', overFor=60_000, ownName=(view:Window)=>`${view.name}|`;
type Over=Record<string,unknown>;
const kept=(key:string):Over=>{ try { return (JSON.parse(sessionStorage.getItem(key)??'null')??{}) as Over; } catch { return {}; } };
// A page of the Device app and one the server draws are each a load for the other (#5793, ADR 0115): where a list stood is left in the
// tab's storage as a page goes, and only one that Back or Forward loads finds it. A link, or the person's own reload, begins at the top.
const behindKey='gtmworks:left-behind';
const steppedTo=()=>typeof performance!=='undefined'&&(performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming|undefined)?.type==='back_forward';
const brought:Map<string,unknown>=(()=>{
 if(typeof window==='undefined') return new Map();
 const {at,over:loaded}=kept(overKey) as {at?:number,over?:Over}, own=ownName(window);
 const over=at&&loaded&&overFor>Date.now()-at?loaded:steppedTo()?kept(behindKey):{};
 return new Map(Object.entries(over).flatMap(([key,value])=>key.startsWith(own)?[[key.slice(own.length),value]]:[]));
})();
/** Leaves what the parts of this page would take over a load, of the names given, for the page Back or Forward loads. */
export function leaveBehind(names:readonly string[]) {
 const own=ownName(window), given:Over={}; window.dispatchEvent(new CustomEvent(loads,{detail:given}));
 const over=Object.fromEntries(Object.entries(given).filter(([key])=>names.some(name=>key.startsWith(name))).map(([key,value])=>[own+key,value]));
 try { sessionStorage.setItem(behindKey,JSON.stringify({...kept(behindKey),...over})); } catch { /* the browser keeps nothing: the page opens at its top */ }
}
// Gone with the page that found it, so the person's own reload of that page begins as any other. The page in a frame reads it too.
const forget=()=>{ try { sessionStorage.removeItem(overKey); } catch { /* none was kept */ } };
if(brought.size&&window.top===window.self) window.addEventListener('pagehide',forget);
/** What went over this page's load under names that begin with `name`, once: [the rest of its name, its value]. */
export function broughtOver<T>(name:string):[string,T][] {
 const found=[...brought].filter(([key])=>key.startsWith(name)); for(const [key] of found) brought.delete(key);
 return found.map(([key,value])=>[key.slice(name.length),value as T]);
}
// What a press hands to the page it opens (the words for a message box, the page that stands beside) is in this page's memory, and lost
// when that page comes in a document of its own, as between the Device app and a page of the server's (#5791, ADR 0115). So it is left in
// the tab's storage as this page goes, and only the document this one led to finds it.
const handedKey='gtmworks:handed-on', hands=new Map<string,()=>unknown>();
let handed:Over|null=null;
function handedHere():Over {
 const key=ownName(window)+handedKey, {from,over}=kept(key) as {from?:string,over?:Over};
 try { sessionStorage.removeItem(key); } catch { /* none was kept */ }
 window.addEventListener('pagehide',()=>{
  const given=Object.fromEntries([...hands].map(([name,give])=>[name,give()] as const).filter(([,value])=>value!==null));
  try { if(Object.keys(given).length) sessionStorage.setItem(key,JSON.stringify({from:location.href.split('#')[0],over:given})); } catch { /* the page that opens starts with nothing */ }
 });
 const opening=(performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming|undefined)?.type;
 return over&&opening==='navigate'&&from===document.referrer?over:{};
}
/** What the page before handed on by this name, once; and what this page hands to the next, asked as it goes: null for nothing. */
export function handsOn<T>(name:string,give:()=>T|null):T|null {
 if(typeof window==='undefined') return null;
 handed??=handedHere(); hands.set(name,give);
 const found=handed[name] as T|undefined; delete handed[name]; return found??null;
}
/** Asked as the page loads itself: `give` puts what is to go over in `over`, by name. Answers how to end it. */
export function goesOver(give:(over:Over)=>void):()=>void {
 if(typeof window==='undefined') return ()=>{};
 const asked=(event:Event)=>give((event as CustomEvent<Over>).detail);
 window.addEventListener(loads,asked); return ()=>window.removeEventListener(loads,asked);
}
/** Takes over what the parts of this page, and of the pages in its frames, give; false when the browser refused to hold it. */
export function bringOver(page:Document=document):boolean {
 const over:Over={};
 const ask=(at:Document)=>{ const view=at.defaultView; if(!view) return; const own:Over={}; view.dispatchEvent(new CustomEvent(loads,{detail:own})); for(const [key,value] of Object.entries(own)) over[ownName(view)+key]=value; framesOf(at).forEach(ask); };
 ask(page); window.removeEventListener('pagehide',forget); try { sessionStorage.setItem(overKey,JSON.stringify({at:Date.now(),over})); return true; } catch { return false; }
}
