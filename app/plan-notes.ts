'use client';
import { useCallback, useEffect, useState } from 'react';
import { readOrder } from '@/lib/read-order';
import { yearSaid } from '@/lib/work-date.mjs';
import { notePath } from '@/addons/plan-board/public/page/note-path.js';

// The person's own Plan board notifications (#3706), read and marked through the Plan board Add-on's routes behind this
// Company's gate (addons/plan-board/routes/notifications.mjs), which answer only the signed-in person's. The top bar's bell
// (app/shell-bell) and Inbox's Mentions and Board updates (app/inbox) read them here; their words are the Plan board's own
// (note-words.js and its catalogue), loaded when first shown.
export type Note={id:number,kind:string,at:string,read:boolean,board:{id:string,name:string},card:{id:string,name:string|null}|null,
 actor:{name:string|null,agent?:boolean,for?:string|null,itself?:boolean}|null,about:Record<string,unknown>};
export type NoteWords={said:(note:Note)=>string,quote:(note:Note)=>string};
export const pageSize=50;

/** One call of the Plan board Add-on's own API, through the gate of this Company's address. */
export async function addon<T>(slug:string,method:'GET'|'PUT'|'POST',path:string,body?:object):Promise<T> {
 const answer=await fetch(`/c/${slug}/plan/addon/api/${path}`,{method,credentials:'same-origin',cache:'no-store',
  headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined});
 if(!answer.ok) throw new Error(String(answer.status));
 return await answer.json() as T;
}

/** The Plan board's words for a notification, read once: its sentences (note-words.js) filled from its own catalogue. */
let wordsRead:Promise<NoteWords>|null=null;
export function noteWords():Promise<NoteWords> {
 wordsRead??=Promise.all([import('@/addons/plan-board/public/page/note-words.js'),import('@/addons/plan-board/messages/notifications.en.json'),
  import('@/addons/plan-board/messages/agent.en.json'),import('@/addons/plan-board/messages/board.en.json')]).then(([module,notes,agent,board])=>{
  const words:Record<string,string>={...board.default,...agent.default,...notes.default};
  const t=(name:string,...values:string[])=>(words[name]??name).replace(/\{(\d)\}/g,(_,at:string)=>values[Number(at)]??'');
  return {said:note=>module.noteQuote(module.noteSaid(note,t).text),quote:note=>typeof note.about?.text==='string'&&note.about.text.trim()?module.noteQuote(note.about.text):''};
 });
 // A load that failed is let go, so the next one tries again.
 wordsRead.catch(()=>{ wordsRead=null; });
 return wordsRead;
}

const asked=(filter:string,unreadOnly:boolean)=>{ const query=new URLSearchParams(); if(unreadOnly) query.set('unread','1'); if(filter) query.set('filter',filter); return query; };

/** The person's notifications of one kind of the bell's filters ('' for every kind), only the unread ones or all, newest
 * first: `held` is null while reading and false when the Plan board does not answer; `more` says a page older than these
 * waits, which `next` reads; `reread` reads them again from the newest. Only the newest request's answer is kept, and a
 * change of kind clears what the last kind held (CodeRabbit on #3726). They follow what comes while the page is open as the
 * bell's count does (each minute, when the window comes back, and when a Plan board page says so): what is new joins what is
 * shown, and one of these reads that fails changes nothing. */
export function usePlanNotes(slug:string,filter:string,unreadOnly:boolean,on=true) {
 const [notes,setNotes]=useState<{notes:Note[],unread:number,more:boolean}|null|false>(null);
 // The pages asked for, and what comes while the page is open, each in its order (lib/read-order.ts).
 const [pages]=useState(readOrder); const [follows]=useState(readOrder);
 const read=useCallback((from:Note[])=>{
  if(!on) return;
  // From the newest again, or of another kind: an answer to the question before is not drawn.
  if(!from.length) { pages.fence(); follows.fence(); setNotes(null); }
  const query=asked(filter,unreadOnly);
  const last=from.at(-1); if(last) query.set('before',String(last.id));
  // An older page joins the notes as they are when it lands, with what came meanwhile.
  pages.ask(()=>addon<{unread:number,notifications:Note[]}>(slug,'GET',`notifications?${query}`),({unread,notifications})=>setNotes(held=>({
   notes:[...(held?held.notes:[]).filter(note=>!notifications.some(one=>one.id===note.id)),...notifications],unread,more:notifications.length>=pageSize})),{failed:()=>setNotes(false)});
 },[slug,filter,unreadOnly,on,pages,follows]);
 const reread=useCallback(()=>read([]),[read]);
 const next=useCallback(()=>{ if(notes&&notes.more) read(notes.notes); },[notes,read]);
 useEffect(()=>{ queueMicrotask(reread); },[reread]);
 useEffect(()=>{
  if(!on) return;
  const follow=()=>{
   if(document.visibilityState!=='visible') return;
   follows.ask(()=>addon<{unread:number,notifications:Note[]}>(slug,'GET',`notifications?${asked(filter,unreadOnly)}`),({unread,notifications})=>{
    setNotes(held=>{
     if(!held) return held;
     // A whole page: older ones already shown stay under it. Less than one is every one there is.
     const whole=notifications.length>=pageSize, last=notifications.at(-1), older=whole&&last?held.notes.filter(note=>note.id<last.id):[];
     return {notes:[...notifications,...older],unread,more:whole&&(!older.length||held.more)};
    });
   });
  };
  const every=setInterval(follow,60000);
  document.addEventListener('visibilitychange',follow); window.addEventListener('planboard:notes',follow);
  return ()=>{ follows.fence(); clearInterval(every); document.removeEventListener('visibilitychange',follow); window.removeEventListener('planboard:notes',follow); };
 },[slug,filter,unreadOnly,on,follows]);
 return {held:notes,reread,next};
}

/** When a notification came, as the bell says it: minutes or hours today, Yesterday, else its date. */
export function noteWhen(at:string,t:(name:string,...values:string[])=>string):string {
 const then=new Date(at), now=new Date(), minutes=Math.max(0,Math.round((now.getTime()-then.getTime())/60000));
 if(minutes<1) return t('bellNow');
 if(minutes<60) return t('bellMinutes',String(minutes));
 if(then.toDateString()===now.toDateString()) return t('bellHours',String(Math.floor(minutes/60)));
 const yesterday=new Date(now); yesterday.setDate(now.getDate()-1);
 if(then.toDateString()===yesterday.toDateString()) return t('bellYesterday');
 return then.toLocaleDateString('en',{month:'short',day:'numeric',...yearSaid(then)});
}

// Where a note opens on the Plan board: its card, at the comment it is about, or its board when it is about the board (#3706).
export const noteHref=(slug:string,plan:string,note:Note)=>`/c/${slug}/${plan}/${notePath(note)}`;
// The first letter of who did it, for the note's face.
export const noteFace=(note:Note)=>(note.actor?.name||'·').slice(0,1).toUpperCase();
// Said on the window when notes were marked read, so Inbox's panel, title and list read them again.
const notesReadEvent='inbox:read';
export const notesRead=()=>window.dispatchEvent(new Event(notesReadEvent));
export function onNotesRead(again:()=>void) {
 window.addEventListener(notesReadEvent,again);
 return ()=>window.removeEventListener(notesReadEvent,again);
}
