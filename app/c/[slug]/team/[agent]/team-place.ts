import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { placeIn, type Held } from '@/app/conversation/scroll-place';

// How far from the chat's end a reader may be and still be at it.
const near=40;

/** The reader's place in a Team chat: at its end, following each message as it lands, until they scroll away from it; then
 * where they are, whoever writes meanwhile, and on the same turn when the messages before it are read above. A message the
 * Member sends takes them to the end. `oldest`: the oldest message drawn; `rows`: what is drawn under it, another string for each
 * change; `sent`: how many of the Member's own messages wait to be stored; `gone`: the chat is not drawn. Answers the
 * transcript's element (`box`), its scroll (`scrolled`) and what an older page's read calls before it draws it (`hold`). */
export function useTeamPlace({oldest,rows,sent,gone}:{oldest:number|undefined,rows:string,sent:number,gone:boolean}) {
 const box=useRef<HTMLDivElement>(null); const atEnd=useRef(true); const held=useRef<Held|null>(null); const was=useRef(sent);
 // The height last seen: a scroll is judged by it, never by one that grew since and is not followed yet.
 const height=useRef(0);
 useLayoutEffect(()=>{
  const view=box.current; if(!view) return;
  if(sent>was.current) atEnd.current=true;
  was.current=sent;
  const place=held.current;
  if(place&&place.oldest!==oldest) {
   held.current=null; atEnd.current=false;
   if(place.turn?.isConnected) view.scrollTop+=place.turn.getBoundingClientRect().top-view.getBoundingClientRect().top-place.gap;
  } else if(atEnd.current) view.scrollTop=view.scrollHeight;
  height.current=view.scrollHeight;
 },[oldest,rows,sent]);
 // A reply's image comes in once the reply landed (#4445): a reader at the chat's end stays there as it grows.
 useEffect(()=>{
  const view=box.current; if(!view?.firstElementChild) return;
  const watch=new ResizeObserver(()=>{ if(atEnd.current) view.scrollTop=view.scrollHeight; height.current=view.scrollHeight; });
  watch.observe(view.firstElementChild);
  return ()=>watch.disconnect();
 },[gone]);
 const scrolled=useCallback(()=>{ const view=box.current; if(view) atEnd.current=view.scrollTop+view.clientHeight>=height.current-near; },[]);
 const hold=useCallback(()=>{ if(box.current) held.current=placeIn(box.current,oldest); },[oldest]);
 return {box,scrolled,hold};
}
