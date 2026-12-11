'use client';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { clockOf, useZone } from '@/app/agent-made';
import { useConversationText } from '@/app/conversation/text';
import { prefersReducedMotion } from '@/lib/motion';
import { firstLine, newBelow, placeOf, promptsOf, railFrom, type Drawn, type Place, type Prompt } from '@/lib/conversation-moves';

// Moving inside a long Conversation (#1480; design-reference-conversation/7-conversations-list.html, "The long
// Conversation"), around the transcript it is given:
// - the rail: one mark per prompt the person sent, from four prompts, that jumps to it; on a phone, "Your prompts" in the
//   head opens the same list as a sheet;
// - the kept prompt: while the prompt in view has scrolled up under the head and its answer is still on screen, one line
//   at the top that goes back up to it;
// - Scroll to bottom: once the reader is more than 240px from the end, with the count of the messages that landed below
//   since they went. The transcript itself never moves them while they read (conversation.tsx keeps them where they are).
// Pressing the oldest prompt read so far, or the up arrow on its mark, reads the messages before it (`older`), so the
// prompts before it join the rail; the prompt pressed stays where it landed.
// What scrolls, and where it lands: under reduced motion it is there at once. `follow`: told when a jump of the person's
// (a mark, a link back up) leaves the end, and when Scroll to bottom takes it again, so a transcript that changes size
// meanwhile neither pulls them back nor leaves the end they asked for (#1574).
const glide=():ScrollBehavior=>prefersReducedMotion()?'auto':'smooth';
export function TranscriptMoves({box,messages,hasOlder,older,follow,children}:{box:RefObject<HTMLDivElement|null>,messages:readonly Drawn[],hasOlder:boolean,older:()=>Promise<boolean>,follow?:(atEnd:boolean)=>void,children:ReactNode}) {
 const {c}=useConversationText(); const {language}=useI18n(); const zone=useZone();
 const prompts=useMemo(()=>promptsOf(messages),[messages]);
 const [place,setPlace]=useState<Place>({current:null,kept:null,away:false});
 // What the transcript drew when the reader went away from the end (the running Turn's live reply among it), and how many
 // messages it drew below since: its own turns, so a live reply counts as it starts.
 const seen=useRef<{turns:ReadonlySet<Element>,live?:{key:Element,after?:Element}}|null>(null);
 const [fresh,setFresh]=useState(0);
 const [said,setSaid]=useState('');
 const [sheet,setSheet]=useState(false);
 // The mark whose card shows: under the pointer, or reached with the keyboard.
 const [hint,setHint]=useState<{id:number,at:number}|null>(null);
 const list=useRef<HTMLOListElement>(null); const sighted=useRef<number|null>(null);
 const rail=prompts.length>=railFrom;
 const time=(prompt:Prompt)=>clockOf(prompt.at,language,zone,'2-digit');
 const promptAt=(id:number)=>box.current?.querySelector<HTMLElement>(`[data-prompt="${id}"]`)??null;

 // Where the reader is, measured once a frame at most, on a scroll and whenever the transcript's content changes size.
 const measure=()=>{
  const view=box.current; if(!view) return;
  const frame=view.getBoundingClientRect();
  const boxes=[...view.querySelectorAll<HTMLElement>('[data-prompt]')].map(element=>{
   const at=element.getBoundingClientRect();
   return {id:Number(element.dataset.prompt),top:at.top-frame.top+view.scrollTop,bottom:at.bottom-frame.top+view.scrollTop};
  });
  const head=parseFloat(getComputedStyle(view).getPropertyValue('--gw-head-h'))||0;
  const now=placeOf(boxes,{scrollTop:view.scrollTop,clientHeight:view.clientHeight,scrollHeight:view.scrollHeight,head});
  setPlace(was=>was.current===now.current&&was.kept===now.kept&&was.away===now.away?was:now);
  // The rail of a long Conversation scrolls in its own column: a new prompt in view brings its mark into sight.
  const column=list.current, mark=column?.querySelector<HTMLElement>(`[data-to="${now.current}"]`);
  if(column&&mark&&sighted.current!==now.current) {
   sighted.current=now.current;
   if(mark.offsetTop<column.scrollTop) column.scrollTop=mark.offsetTop;
   else if(mark.offsetTop+mark.offsetHeight>column.scrollTop+column.clientHeight) column.scrollTop=mark.offsetTop+mark.offsetHeight-column.clientHeight;
  }
  // The messages it draws, a live reply among them; not the lines a message's steps add under it (a routine, a Card).
  const turns=[...view.querySelectorAll<HTMLElement>('.turns > li[data-author]')];
  if(!now.away) seen.current=null;
  else if(!seen.current) {
   const at=turns.findIndex(turn=>'live' in turn.dataset);
   seen.current={turns:new Set(turns),live:at<0?undefined:{key:turns[at],after:turns[at-1]}};
  }
  setFresh(seen.current?newBelow(seen.current.turns,turns.map(turn=>({key:turn,mine:turn.dataset.author==='person'})),seen.current.live):0);
 };
 // The page's newest measure and landing, for the listeners and frames that outlive a render.
 const latest=useRef<{measure:()=>void,land:(id:number)=>void,landsOn:(wait:{id:number,next?:number})=>number}>({measure,land:()=>{},landsOn:wait=>wait.id});
 useEffect(()=>{
  const view=box.current; if(!view) return;
  let asked=0;
  const soon=()=>{ if(!asked) asked=requestAnimationFrame(()=>{ asked=0; latest.current.measure(); }); };
  view.addEventListener('scroll',soon,{passive:true});
  const sized=new ResizeObserver(soon); sized.observe(view);
  if(view.firstElementChild) sized.observe(view.firstElementChild);
  soon();
  return ()=>{ view.removeEventListener('scroll',soon); sized.disconnect(); cancelAnimationFrame(asked); };
 },[box]);
 // A jump that waits for the messages before the oldest prompt: it lands once they are drawn (the oldest message drawn
 // is another) and the transcript has kept the reader's place (conversation.tsx's own layout effect, which runs after
 // this one). `next`: the prompt after it, for a retry's row the page replaces with the original under its own id.
 const waiting=useRef<{id:number,first?:number,next?:number}|null>(null);
 const frame=useRef(0);
 const settle=()=>{ waiting.current=null; cancelAnimationFrame(frame.current); frame.current=0; };
 const land=(id:number)=>{
  const view=box.current; const element=promptAt(id);
  if(!view||!element) return;
  const top=Math.max(0,view.scrollTop+element.getBoundingClientRect().top-view.getBoundingClientRect().top-parseFloat(getComputedStyle(view).paddingTop));
  // They asked to read there: the end is not kept for them while they do — unless the jump lands on the end the view is
  // already at, which moves nothing and so leaves it theirs (#1574).
  follow?.(top>=view.scrollHeight-view.clientHeight-1);
  const behavior=glide();
  view.scrollTo({top,behavior});
  // Its bubble rings where it lands, once (the animation's own end takes the mark away).
  if(behavior==='smooth') {
   delete element.dataset.flash; void element.offsetWidth; element.dataset.flash='';
   element.addEventListener('animationend',()=>{ delete element.dataset.flash; },{once:true});
  }
  const prompt=prompts.find(each=>each.id===id);
  if(prompt) setSaid(c('movesAt',time(prompt),firstLine(prompt)));
 };
 // The prompt a waiting jump lands on once the page is read: itself, else the one now drawn just before the prompt after it.
 const landsOn=(wait:{id:number,next?:number})=>{
  if(prompts.some(prompt=>prompt.id===wait.id)) return wait.id;
  const next=wait.next===undefined?prompts.length:prompts.findIndex(prompt=>prompt.id===wait.next);
  return prompts[next-1]?.id??wait.id;
 };
 useLayoutEffect(()=>{ latest.current={measure,land,landsOn}; });
 useLayoutEffect(()=>{
  const wait=waiting.current; if(!wait||messages[0]?.id===wait.first) return;
  waiting.current=null;
  frame.current=requestAnimationFrame(()=>{ frame.current=0; latest.current.land(latest.current.landsOn(wait)); });
 },[messages]);
 useEffect(()=>()=>cancelAnimationFrame(frame.current),[]);
 // Up from the oldest mark: once the marks before it are drawn, the keyboard moves to the one just above, if it is still there.
 const above=useRef<{within:HTMLElement,selector:string,oldest:HTMLElement}|null>(null);
 useLayoutEffect(()=>{
  const up=above.current; if(!up) return;
  const now=[...up.within.querySelectorAll<HTMLElement>(up.selector)], was=now.indexOf(up.oldest);
  if(was===0) return;
  above.current=null;
  if(was>0&&document.activeElement===up.oldest) now[was-1].focus();
 },[messages]);
 // A later jump takes the place of one still waiting.
 const jump=(id:number)=>{
  settle();
  if(id===prompts[0]?.id&&hasOlder) {
   const wait={id,first:messages[0]?.id,next:prompts[1]?.id}; waiting.current=wait;
   void older().then(added=>{ if(!added&&waiting.current===wait) { waiting.current=null; latest.current.land(id); } });
  } else land(id);
 };

 // The end is where the reader means to be now: a jump still waiting for older messages is dropped, and it is there at
 // once, so a reply landing meanwhile is followed rather than left above an animation that aimed at where it was (#1574).
 const toBottom=()=>{
  const view=box.current; if(!view) return;
  settle();
  follow?.(true);
  view.scrollTo({top:view.scrollHeight,behavior:'auto'});
  seen.current=null; setFresh(0);
 };

 // The arrow keys, Home and End move between the marks of the rail or the rows of the sheet, never the thread; up from the
 // oldest reads the messages before it and moves to the mark just above once it is drawn.
 const moveIn=(event:KeyboardEvent<HTMLElement>,selector:string)=>{
  if(!/^(ArrowDown|ArrowUp|Home|End)$/.test(event.key)) return;
  const items=[...event.currentTarget.querySelectorAll<HTMLElement>(selector)];
  const at=items.indexOf(document.activeElement as HTMLElement); if(at<0) return;
  event.preventDefault();
  if(event.key==='ArrowUp'&&at===0&&hasOlder) {
   above.current={within:event.currentTarget,selector,oldest:items[0]};
   void older().then(added=>{ if(!added) above.current=null; });
   return;
  }
  const next=event.key==='Home'?0:event.key==='End'?items.length-1:Math.min(items.length-1,Math.max(0,at+(event.key==='ArrowDown'?1:-1)));
  items[next].focus();
 };
 // A mark's card sits beside it, outside the rail's own scrolling column, so it is never cut off.
 const show=(id:number,mark:HTMLElement)=>{
  const nav=mark.closest('.rail'); if(!nav) return;
  const box=mark.getBoundingClientRect();
  setHint({id,at:box.top+box.height/2-nav.getBoundingClientRect().top});
 };

 // Pressing the kept line goes back up to its prompt; the keyboard goes to that prompt's mark, or to the prompt itself
 // where no rail is drawn (a phone, a short Conversation), until it leaves it.
 const back=(id:number)=>{
  jump(id);
  const mark=list.current?.querySelector<HTMLElement>(`.rail__m[data-to="${id}"]`);
  if(mark?.offsetParent) { mark.focus(); return; }
  const prompt=promptAt(id);
  if(!prompt) return;
  prompt.tabIndex=-1; prompt.focus({preventScroll:true});
  prompt.addEventListener('blur',()=>prompt.removeAttribute('tabindex'),{once:true});
 };

 const kept=place.kept!==null?prompts.find(prompt=>prompt.id===place.kept):undefined;
 const total=prompts.length;
 const hinted=hint&&prompts.findIndex(prompt=>prompt.id===hint.id);
 const below=fresh?c(fresh===1?'movesNewOne':'movesNewMany',fresh):'';
 return <div className={`transcript-pane${rail?' has-rail':''}${kept?' has-kept':''}`}>
  {children}
  {rail&&<button type="button" className="circle-btn moves-prompts" aria-label={c('movesPrompts')} aria-haspopup="dialog" aria-expanded={sheet} onClick={()=>setSheet(true)}><ShellIcon name="prompts"/></button>}
  {rail&&<nav className="rail" aria-label={c('movesRail')}><ol ref={list} className="rail__list" onKeyDown={event=>moveIn(event,'.rail__m')} onScroll={()=>setHint(null)}>{prompts.map((prompt,index)=>{
   const current=prompt.id===place.current;
   return <li key={prompt.id} className="rail__i"><button type="button" className={`rail__m${current?' is-cur':''}`} data-to={prompt.id} aria-current={current?'true':undefined}
    aria-label={c('movesMark',index+1,total,time(prompt),firstLine(prompt))} onClick={()=>jump(prompt.id)}
    onPointerEnter={event=>{ if(event.pointerType==='mouse') show(prompt.id,event.currentTarget); }} onPointerLeave={()=>setHint(null)}
    onFocus={event=>{ if(event.currentTarget.matches(':focus-visible')) show(prompt.id,event.currentTarget); }} onBlur={()=>setHint(null)}><span className="rail__tick"/></button></li>;
  })}</ol>
   {hint&&hinted!==null&&hinted>=0&&<span className="rail__card" style={{top:hint.at}} aria-hidden="true"><span className="rail__when">{c('movesCardWhen',time(prompts[hinted]),hinted+1,total)}</span><bdi className="rail__txt" dir="auto">{firstLine(prompts[hinted])}</bdi></span>}</nav>}
  {kept&&<div className="kept-wrap"><button type="button" className="kept" aria-label={c('movesKeptLabel',time(kept),firstLine(kept))} onClick={()=>back(kept.id)}>
   <ShellIcon name="up"/><span className="kept__who">{c('movesKept',time(kept))}</span><bdi className="kept__t" dir="auto">{firstLine(kept)}</bdi></button></div>}
  {place.away&&(fresh
   ?<button type="button" className="tobot tobot--n" aria-label={c('movesBottomNew',below)} onClick={toBottom}><ShellIcon name="arrowDown"/><span>{below}</span></button>
   :<button type="button" className="tobot" aria-label={c('movesBottom')} title={c('movesBottom')} onClick={toBottom}><ShellIcon name="arrowDown"/></button>)}
  {sheet&&<PromptSheet prompts={prompts} current={place.current} time={time} close={()=>setSheet(false)} go={jump} keys={event=>moveIn(event,'.plist__b')}/>}
  {/* What a jump reached, and the count of messages that landed below, spoken. */}
  <p className="sr-only" aria-live="polite">{said}</p>
  <p className="sr-only" aria-live="polite">{place.away?below:''}</p>
 </div>;
}

// The phone's list of the person's prompts (design-reference-conversation: promptsSheet), a modal sheet from the bottom
// that holds the keyboard until it closes, then gives it back to "Your prompts".
function PromptSheet({prompts,current,time,close,go,keys}:{prompts:readonly Prompt[],current:number|null,time:(prompt:Prompt)=>string,close:()=>void,go:(id:number)=>void,keys:(event:KeyboardEvent<HTMLElement>)=>void}) {
 const {c}=useConversationText();
 const box=useRef<HTMLDialogElement>(null);
 const opener=useRef<HTMLElement|null>(null);
 useLayoutEffect(()=>{
  const dialog=box.current; if(!dialog||dialog.open) return;
  opener.current=document.activeElement as HTMLElement|null;
  dialog.showModal();
  dialog.querySelector<HTMLElement>('[aria-current="true"]')?.focus();
 },[]);
 const closed=()=>{ close(); opener.current?.focus(); };
 return <dialog ref={box} className="psheet" aria-labelledby="psheet-title" onClose={closed} onClick={event=>{ if(event.target===event.currentTarget) box.current?.close(); }}>
  <div className="psheet__grab" aria-hidden="true"/>
  <div className="psheet__head"><h2 className="psheet__t" id="psheet-title">{c('movesPromptsCount',prompts.length)}</h2>
   <button type="button" className="circle-btn" aria-label={c('movesClose')} onClick={()=>box.current?.close()}><ShellIcon name="x"/></button></div>
  <ol className="plist" onKeyDown={keys}>{prompts.map((prompt,index)=>{
   const here=prompt.id===current;
   return <li key={prompt.id}><button type="button" className="plist__b" aria-current={here?'true':undefined} onClick={()=>{ box.current?.close(); go(prompt.id); }}>
    <span className="plist__n">{index+1}</span><span className="plist__txt"><bdi className="plist__t" dir="auto">{firstLine(prompt)}</bdi><span className="plist__m">{here?c('movesHere',time(prompt)):time(prompt)}</span></span></button></li>;
  })}</ol>
 </dialog>;
}

