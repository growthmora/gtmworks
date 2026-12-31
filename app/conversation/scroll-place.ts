import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject, type UIEvent } from 'react';
import { isAside, unanswered, type ConversationMessage } from '@/lib/conversations';
import { useLeftAt, useStands } from '@/app/conversation/left-at';
import { awayFrom, keepsEnd, type Asked, type Seen } from '@/lib/conversation-moves';
import type { useEnginePage } from '@/app/conversation/engine-page';
import type { useEngineRun } from '@/app/conversation/engine-run';

// Where the reader is in the Conversation's transcript while the messages before the oldest are read: the first turn
// still in view and how far its top sits from the transcript's top, so the page drawn above, or anything drawn at the
// end, leaves that turn where it is. `oldest`: the oldest message drawn when the read began; the page has landed once
// it is another. `sizes`: the transcript's scroll height and client height, read once for the page's own work (#4308).
export type Held={turn:Element|null,gap:number,oldest?:number};
type Sizes={scrollHeight:number,clientHeight:number};
function toEnd(view:HTMLElement,asked:{current:{top:number,client:number}|null},sizes:Sizes) {
 const before=view.scrollTop;
 view.scrollTop=sizes.scrollHeight;
 if(view.scrollTop!==before) asked.current={top:view.scrollTop,client:sizes.clientHeight};
}
export function placeIn(view:HTMLElement,oldest?:number):Held {
 const top=view.getBoundingClientRect().top;
 const turn=[...view.querySelectorAll('.turns > li')].find(each=>each.getBoundingClientRect().bottom>top)??null;
 return {turn,gap:turn?turn.getBoundingClientRect().top-top:0,oldest};
}

export const fromEnd=(view:HTMLElement)=>view.scrollHeight-view.scrollTop-view.clientHeight;

/** Whether a transcript is too short to scroll: what stands before its oldest message is out of a person's reach (#875). */
export const tooShort=({scrollHeight,clientHeight}:Sizes)=>scrollHeight<=clientHeight+80;
/** Whether a reader is within `ahead` pixels of the top of a transcript that scrolls, where the page before is read for them. */
export const nearTop=(view:HTMLElement,ahead=80)=>view.scrollTop<ahead&&!tooShort(view);

// The room left under the last message, for a reader whose place is further down than the content now reaches: the column is held as
// tall as it must be, so what is written next fills the room before anything moves.
const columnOf=(view:HTMLElement)=>view.querySelector<HTMLElement>('.transcript__col, .plan-run');
export function giveRoom(view:HTMLElement,more:number) {
 const column=columnOf(view); if(!column) return;
 // A chat shorter than its screen stands at the bottom of it: what it reads goes back up over room of that height, with nothing to scroll.
 if(column.offsetHeight<=view.clientHeight&&getComputedStyle(column).justifyContent==='flex-end') { column.style.paddingBottom=`${Number.parseFloat(getComputedStyle(column).paddingBottom)+more}px`; return; }
 column.style.minHeight=`${column.offsetHeight+more}px`; column.dataset.room='';
}
/** Takes away the room held under the last message, as the reader goes to the chat's end. */
export function dropRoom(view:HTMLElement) { const column=columnOf(view); if(column) { column.style.minHeight=''; column.style.paddingBottom=''; delete column.dataset.room; } }
/** Takes away what of the room the reader has left behind, or that was filled; answers whether any is left. */
export function trimRoom(view:HTMLElement) {
 const column=columnOf(view); const held=Number.parseFloat(column?.style.minHeight??'');
 if(!column||!held) return false;
 const left=held-Math.max(0,fromEnd(view));
 column.style.minHeight=`${left}px`;
 if(column.offsetHeight<=left+0.5) return true;
 dropRoom(view); return false;
}

// How long after a press came up its click may still come: a finger's comes some frames later, and a long press or a drag has none.
const clickWithin=500;
// The transcripts a press is down on.
const pressedIn=new WeakSet<HTMLElement>();
/** Whether a transcript's text is in the reader's hand: a press on it, words chosen in it, or a menu opened from it. */
export function inHand(view:HTMLElement) {
 const words=getSelection();
 return pressedIn.has(view)||!!words&&!words.isCollapsed&&view.contains(words.anchorNode)||!!view.querySelector('[aria-haspopup][aria-expanded="true"]');
}
/** The text stands still while it is in the reader's hand (#5328), whatever is written at the end meanwhile. Asked before the page
 * takes a reader to the end, it answers whether to leave them where they are. Once they let go, `letGo` puts them where they
 * belong: at the end again, or, when that is by then as far as "Scroll to bottom" shows at (`far`), where they are, as one who
 * scrolled away. A press is in their hand from when it goes down until its click (#5358), not until it comes up: the browser clicks
 * what is under the finger by then, so text let go in between slid another message under it. Nor is it `:active`, which the
 * browser keeps on for a moment after a tap's click, with no event as it goes. */
export function useStandsStill(box:RefObject<HTMLElement|null>,letGo:(view:HTMLElement,far:boolean)=>void) {
 const held=useRef(false); const go=useRef(letGo); useLayoutEffect(()=>{ go.current=letGo; });
 const stands=useCallback((view:HTMLElement)=>{
  if(inHand(view)) { held.current=true; return true; }
  if(!held.current) return false;
  held.current=false; const far=fromEnd(view)>awayFrom; if(!far) dropRoom(view); go.current(view,far);
  return true;
 },[]);
 useEffect(()=>{
  let frame=0; let noClick:ReturnType<typeof setTimeout>|undefined; let pressed:HTMLElement|null=null;
  const soon=()=>{ if(held.current&&!frame) frame=requestAnimationFrame(()=>{ frame=0; if(box.current) stands(box.current); }); };
  const release=()=>{ clearTimeout(noClick); if(pressed) pressedIn.delete(pressed); pressed=null; soon(); };
  // A press elsewhere is not this text's, nor is one on the transcript itself: its scrollbar's, whose end no event tells.
  const down=(event:PointerEvent)=>{ if(!event.isPrimary||event.target===box.current||!box.current?.contains(event.target as Node)) return; clearTimeout(noClick); pressed=box.current; pressedIn.add(pressed); };
  // The click alone ends a press at once. It may also never come: a scroll begun by the finger, the browser's own menu, another window.
  const ending=()=>{ if(!pressed) return; clearTimeout(noClick); noClick=setTimeout(release,clickWithin); };
  const heard=new AbortController(); const on={capture:true,signal:heard.signal};
  document.addEventListener('pointerdown',down,on); document.addEventListener('click',release,on);
  for(const each of ['pointerup','pointercancel','contextmenu']) document.addEventListener(each,ending,on);
  window.addEventListener('blur',ending,{signal:heard.signal});
  for(const each of ['keyup','selectionchange']) document.addEventListener(each,soon,{signal:heard.signal});
  return ()=>{ heard.abort(); clearTimeout(noClick); cancelAnimationFrame(frame); if(pressed) pressedIn.delete(pressed); };
 },[box,stands]);
 return stands;
}

/** The reader's place in the transcript: at its end while nothing they did left it, and where they are while an older page is
 * read above. `messages` are the ones drawn; `placeholder`: the transcript is not drawn yet. Answers the transcript's element
 * (`box`), its scroll (`scrolled`), the read of the messages before the oldest (`older`), and whether to stay at the end
 * (`follow`), which the rail's jumps say; `newest` takes them there. `chat`: the Conversation, which opens again where they left it. */
export function useReaderPlace({chat,engine,run,messages,placeholder}:{chat?:string,engine:ReturnType<typeof useEnginePage>,run:ReturnType<typeof useEngineRun>,messages:ConversationMessage[],placeholder:boolean}) {
 const box=useRef<HTMLDivElement>(null); const stick=useRef(true); const preserve=useRef<Held|null>(null);
 // The scrollTop this page set last, and the height it set it in, until its own scroll event comes: only the person's
 // scroll leaves the end (#1574).
 const asked=useRef<Asked|null>(null);
 // The place and size the page last saw, at every follow, size change and scroll: a size change moves the place itself and
 // its scroll event comes later, so a place the last seen size explains is not the person's (#2380).
 const known=useRef<Seen|null>(null);
 // The transcript's size is read once for the page's own work, then reused by the observer and scroll event its own
 // scroll causes in the same frame (#4308); a later change of size reads it again.
 const measured=useRef<Sizes|null>(null); const measuredTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
 const sizesOf=useCallback((view:HTMLElement):Sizes=>measured.current??{scrollHeight:view.scrollHeight,clientHeight:view.clientHeight},[]);
 const holdSizes=useCallback((sizes:Sizes)=>{ measured.current=sizes; clearTimeout(measuredTimer.current); measuredTimer.current=setTimeout(()=>{ measured.current=null; },0); },[]);
 useEffect(()=>()=>clearTimeout(measuredTimer.current),[]);
 const noted=useCallback((view:HTMLElement)=>{ const now={scrollTop:view.scrollTop,...sizesOf(view)}; known.current=now; return now; },[sizesOf]);
 const stands=useStandsStill(box,(view,far)=>{ if(far) stick.current=false; else if(stick.current) toEnd(view,asked,{scrollHeight:view.scrollHeight,clientHeight:view.clientHeight}); });
 // A card the Run waits on, and its settling, keep a reader at the bottom with it (#878).
 const askingKey=run.asking?`${run.asking.card.id}:${run.asking.settled?'settled':'open'}`:null;
 // The newest page opens on its last message; a page read above the oldest keeps the reader where they are. Until that
 // page is drawn (the oldest message drawn is another) the place stays held: a reply growing at the end, or a message
 // landing there, moves nothing above it.
 const oldest=messages[0]?.id;
 const thought=run.thoughts.reduce((sum,each)=>sum+each.text.length,0);
 const {land,waits,went,drop}=useLeftAt(chat,{count:messages.length,newest:messages.findLast(message=>message.id>0&&!isAside(message))?.id,stands:useStands({conversation:chat}),read:engine.answered});
 useLayoutEffect(()=>{
  const view=box.current; if(!view) return;
  const held=preserve.current;
  if(held) {
   if(oldest===held.oldest) return;
   preserve.current=null;
   if(held.turn?.isConnected) view.scrollTop+=held.turn.getBoundingClientRect().top-view.getBoundingClientRect().top-held.gap;
  }
  const sizes={scrollHeight:view.scrollHeight,clientHeight:view.clientHeight}; holdSizes(sizes);
  const put=land(view); if(put) stick.current=put==='end';
  if(put!=='there'&&stick.current&&(put==='end'||!held)&&!stands(view)) toEnd(view,asked,sizes);
  noted(view);
 },[messages.length,oldest,engine.page,run.reply,thought,run.view?.steps.length,askingKey,holdSizes,noted,stands,land]);
 // A newest page of only tool calls and results can be shorter than the viewport: read the older pages until the
 // transcript scrolls or the history ends, so there is no history a person cannot reach (#875).
 // A last turn stopped or cut off (#1408) whose person's message is not read yet reads on too, however long the turn
 // drew: Try again sends that message. So does a chat left at a message of an older page.
 const answeredRead=engine.page?.messages.filter(message=>!isAside(message));
 const askedUnread=unanswered(answeredRead?.at(-1))&&answeredRead?.at(-2)?.author!=='person';
 const fill=useRef<(sizes?:Sizes)=>void>(()=>{});
 useLayoutEffect(()=>{
  fill.current=(sizes?:Sizes)=>{
   const view=box.current;
   // A failed older read is not retried here: the person can scroll again, and a good refresh clears it.
   if(!view||!engine.page||engine.older||engine.moreFailed||!engine.hasMore) return;
   // A page that is going has no height, and reads nothing more.
   const now=sizes??sizesOf(view); if(!now.clientHeight) return;
   if(!engine.page.messages.length||askedUnread||waits()||tooShort(now)) void engine.more();
  };
 });
 useLayoutEffect(()=>fill.current(),[engine.page?.nextOffset,engine.hasMore,engine.older,engine.moreFailed]);
 // The transcript can stop scrolling after a page is drawn: a long message folds as it is measured (#1474), or the window
 // grows. It is looked at again whenever its height or the view's changes, and a reader who has not scrolled away is put
 // back at the end, which that change moved too (#1574): the composer takes its height as a long message is typed, a long
 // reply's picture or diagram comes in once it landed, the window changes.
 useEffect(()=>{
  const view=box.current; if(!view) return;
  const watch=new ResizeObserver(()=>{
   const sizes=sizesOf(view);
   fill.current(sizes);
   if(!preserve.current&&stick.current&&!stands(view)) toEnd(view,asked,sizes);
   known.current={scrollTop:view.scrollTop,...sizes};
  });
  watch.observe(view); if(view.firstElementChild) watch.observe(view.firstElementChild);
  return ()=>watch.disconnect();
 },[placeholder,sizesOf,stands]);
 // The messages before the oldest read, kept where the reader is once they are drawn above (#875): from a scroll to the
 // top, and from the rail when the oldest prompt read so far is pressed (#1480).
 const readOlder=async()=>{
  const view=box.current;
  if(!view||!engine.hasMore||engine.older) return false;
  preserve.current=placeIn(view,oldest);
  const added=await engine.more();
  if(!added) preserve.current=null;
  return added;
 };
 const scrolled=(event:UIEvent<HTMLElement>)=>{
  const view=event.currentTarget; const wanted=asked.current; asked.current=null;
  const was=known.current; const now=noted(view);
  // A scroll this page made to the end is not the person leaving it, though content may have shrunk or a frame changed
  // before its event came: only a scroll that neither it nor the size last seen explains moves them (#1574, #2325, #2380).
  stick.current=keepsEnd(wanted,was,now,stick.current);
  if(now.clientHeight) went(stick.current?null:view);
  // Where they are kept is where they are when the page lands, a scroll or a jump while it is read included.
  if(preserve.current) preserve.current=placeIn(view,preserve.current.oldest);
  if(nearTop(view)) void readOlder();
 };
 // To the newest message now, wherever they are (#5081): a notification's press, and a message of their own.
 const newest=useCallback(()=>{ stick.current=true; preserve.current=null; drop(); went(null); const view=box.current; if(view) { dropRoom(view); toEnd(view,asked,{scrollHeight:view.scrollHeight,clientHeight:view.clientHeight}); } },[drop,went]);
 return {box,older:readOlder,scrolled,newest,followEnd:(atEnd:boolean)=>{ stick.current=atEnd; drop(); }};
}
