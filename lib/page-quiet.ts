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
//    does (`wordsKept`) and no longer counts. In an open window they always do: the window itself does not come back;
//  - and the page is out of sight, or was not touched for a minute.
// What only the page's memory holds and is to be there after the load goes over with it: `bringOver` asks each part for its
// own (`goesOver`), and the page loaded finds it (`broughtOver`).
const mayLoad='gtmworks:may-load', loads='gtmworks:loads';
const untouched=60_000;
const windows='dialog,[role="dialog"],[role="alertdialog"],[aria-modal="true"],[popover]';
const notWords=new Set(['checkbox','radio','range','color','file','button','submit','reset','image','hidden']);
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
 return [...typed].some(field=>wordsOf(field)&&(field.closest(windows)||(field as HTMLInputElement).type!=='search'));
}
/** Whether a part of this page is busy, or would ask the person before they left. */
function refuses(page:Document) {
 const view=page.defaultView; if(!view) return false;
 const leaving=page.createEvent('BeforeUnloadEvent') as BeforeUnloadEvent; leaving.initEvent('beforeunload',false,true);
 return !view.dispatchEvent(leaving)||leaving.returnValue!==''||!view.dispatchEvent(new Event(mayLoad,{cancelable:true}));
}
/** Whether this moment is quiet. */
export function quiet(page:Document=document):boolean {
 const all=(at:Document):Document[]=>[at,...framesOf(at).flatMap(all)]; const pages=all(page), now=Date.now();
 return (page.hidden||pages.every(one=>now-note(one).touched>=untouched))&&!pages.some(one=>holdsWords(one)||refuses(one));
}

/** While `busy` answers yes, the page does not load itself. Answers how to end it. */
export function keepsPage(busy:()=>boolean):()=>void {
 if(typeof window==='undefined') return ()=>{};
 const asked=(event:Event)=>{ if(busy()) event.preventDefault(); };
 window.addEventListener(mayLoad,asked); return ()=>window.removeEventListener(mayLoad,asked);
}
export function useKeepsPage(busy:boolean) { useEffect(()=>busy?keepsPage(()=>true):undefined,[busy]); }
/** `text` is kept in the browser, or asks before it is lost: the field it was just typed in holds the page no more. */
export function wordsKept(text:string) {
 if(typeof document==='undefined') return;
 const field=document.activeElement; if(field&&!field.closest(windows)&&text.includes(wordsOf(field))) (document as Noting).gtmworksNoted?.typed.delete(field);
}

// What goes over a load, in the tab's own storage. Read as the page starts, and only that of a load just made: the person's own
// reload, or a link opened later, begins as it always did.
const overKey='gtmworks:over-load', overFor=60_000;
type Over=Record<string,unknown>;
const brought:Map<string,unknown>=(()=>{
 try { const {at,over}=JSON.parse(sessionStorage.getItem(overKey)??'null') as {at:number,over:Over}; return new Map(Object.entries(Date.now()-at<overFor?over:{})); } catch { return new Map(); }
})();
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
/** Takes over what the parts of this page, and of the pages in its frames, give. */
export function bringOver(page:Document=document) {
 const over:Over={}; const ask=(at:Document)=>{ at.defaultView?.dispatchEvent(new CustomEvent(loads,{detail:over})); framesOf(at).forEach(ask); };
 ask(page); try { sessionStorage.setItem(overKey,JSON.stringify({at:Date.now(),over})); } catch { /* the page opens as any other */ }
}
