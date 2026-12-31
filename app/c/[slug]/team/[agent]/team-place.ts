import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { useLeftAt, useStands } from '@/app/conversation/left-at';
import { teamNear } from '@/lib/conversation-moves';
import { dropRoom, nearTop, placeIn, tooShort, useStandsStill, type Held } from '@/app/conversation/scroll-place';

// How long the slow scroll to a cite's words may take.
const jumpFor=1000;

/** The reader's place in a Team chat: at its end, following each message as it lands, until they scroll away from it; then
 * where they are, whoever writes meanwhile, and on the same turn when the messages before it are read above. A message the
 * Member sends takes them to the end. `oldest`: the oldest message drawn; `rows`: what is drawn under it, another string for each
 * change; `sent`: how many of the Member's own messages wait to be stored; `gone`: the chat is not drawn; `earlier`: reads the
 * messages before the oldest, null while there are none or they are on their way. It is called for a reader who comes within a
 * screen of the top, never for one at the end, and (`filling`) while the chat is too short to scroll (#5142). Answers the
 * transcript's element (`box`), its scroll (`scrolled`), what an older page's read calls before it draws it (`hold`) and waits
 * for before that (`settled`), and whether to stay at the end (`followEnd`), which going to a cite's words says (#5034);
 * `newest` takes them there. `agent`: whose chat it is, which opens again where they left it, while its last message (`last`) is the same; `count`: how many are drawn;
 * `read`: the page has read the chat itself, so `last` is not only what it was opened with. */
export function useTeamPlace({agent,oldest,last,count=0,read,rows,sent,gone,earlier}:{agent?:string,oldest:number|undefined,last?:number,count?:number,read?:boolean,rows:string,sent:number,gone:boolean,earlier:((filling:boolean)=>void)|null}) {
 const box=useRef<HTMLDivElement>(null); const atEnd=useRef(true); const held=useRef<Held|null>(null); const was=useRef(sent);
 // The sizes last seen: a scroll is judged by them, never by one that changed since and is not followed yet. The chat grown
 // shorter under its own scroll to the end is no reader leaving it.
 const seen=useRef({height:0,client:0});
 const see=(view:HTMLElement)=>{ seen.current={height:view.scrollHeight,client:view.clientHeight}; };
 const asks=useRef(earlier); useLayoutEffect(()=>{ asks.current=earlier; });
 const stands=useStandsStill(box,(view,far)=>{ if(far) atEnd.current=false; else if(atEnd.current) view.scrollTop=view.scrollHeight; see(view); });
 const {land,waits,went,drop}=useLeftAt(agent&&`team/${agent}`,{count,newest:last,stands:useStands({agent}),read});
 const look=useCallback(()=>{
  const view=box.current; if(!view?.clientHeight) return;
  if(tooShort(view)||waits()) asks.current?.(true);
  else if(!atEnd.current&&nearTop(view,view.clientHeight)) asks.current?.(false);
 },[waits]);
 useLayoutEffect(()=>{
  const view=box.current; if(!view) return;
  const own=sent>was.current; if(own) { atEnd.current=true; drop(); went(null); dropRoom(view); }
  was.current=sent;
  const place=held.current;
  if(place&&place.oldest!==oldest) {
   held.current=null; atEnd.current=false;
   if(place.turn?.isConnected) view.scrollTop+=place.turn.getBoundingClientRect().top-view.getBoundingClientRect().top-place.gap;
  }
  const put=land(view); if(put) atEnd.current=put==='end';
  if(put!=='there'&&atEnd.current) {
   // What is written while the text stands still is not followed yet: no scroll is judged by its size.
   if(!own&&stands(view)) return;
   view.scrollTop=view.scrollHeight;
  }
  see(view);
 },[oldest,rows,sent,stands,land,drop,went]);
 // Looked at again once a page is drawn or a read is over: a short page may leave the reader near the top still.
 const free=earlier!==null;
 useLayoutEffect(()=>{ if(free) look(); },[free,oldest,look]);
 // A reply's image comes in once the reply landed (#4445), and the chat itself grows shorter as a phone's keyboard opens, a
 // long message is written or a note comes in over the box: a reader at the chat's end stays there.
 useEffect(()=>{
  const view=box.current; if(!view?.firstElementChild) return;
  const watch=new ResizeObserver(()=>{ if(!atEnd.current) see(view); else if(!stands(view)) { view.scrollTop=view.scrollHeight; see(view); } look(); });
  watch.observe(view.firstElementChild); watch.observe(view);
  return ()=>watch.disconnect();
 },[gone,look,stands]);
 const scrolled=useCallback(()=>{
  const view=box.current; if(!view) return;
  atEnd.current=view.scrollTop+Math.max(view.clientHeight,seen.current.client)>=seen.current.height-teamNear;
  if(view.clientHeight) went(atEnd.current?null:view);
  look();
 },[look,went]);
 const drawn=useRef(oldest); useLayoutEffect(()=>{ drawn.current=oldest; },[oldest]);
 // A chat filled for a reader at its end keeps them there.
 const hold=useCallback((filling:boolean)=>{ if(box.current&&!(filling&&atEnd.current)) held.current=placeIn(box.current,drawn.current); },[]);
 // A page drawn while the reader is taken to a cite's words would stop them short of it.
 const jumping=useRef(0);
 const followEnd=useCallback((end:boolean)=>{ atEnd.current=end; drop(); jumping.current=end?0:Date.now()+jumpFor; },[drop]);
 const settled=useCallback(async()=>{ while(jumping.current>Date.now()) await new Promise(done=>setTimeout(done,jumping.current-Date.now())); },[]);
 // To the newest message now, wherever they are (#5081).
 const newest=useCallback(()=>{ atEnd.current=true; held.current=null; drop(); went(null); if(box.current) { dropRoom(box.current); box.current.scrollTop=box.current.scrollHeight; } },[drop,went]);
 return {box,scrolled,hold,settled,newest,followEnd};
}
