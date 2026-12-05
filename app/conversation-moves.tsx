'use client';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { clockOf, useZone } from '@/app/agent-made';
import { useConversationText } from '@/app/conversation-thread';
import { prefersReducedMotion } from '@/lib/motion';
import { firstLine, keyOf, newBelow, placeOf, promptsOf, railFrom, type Place, type Prompt } from '@/lib/conversation-moves';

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
type Drawn=Parameters<typeof promptsOf>[0][number];
export function TranscriptMoves({box,messages,hasOlder,older,children}:{box:RefObject<HTMLDivElement|null>,messages:readonly Drawn[],hasOlder:boolean,older:()=>Promise<boolean>,children:ReactNode}) {
 const {c}=useConversationText(); const {language}=useI18n(); const zone=useZone();
 const prompts=useMemo(()=>promptsOf(messages),[messages]);
 const [place,setPlace]=useState<Place>({current:null,kept:null,away:false});
 // The messages drawn when the reader went away from the end: what came after them is new.
 const [seen,setSeen]=useState<ReadonlySet<string>|null>(null);
 const [said,setSaid]=useState('');
 const [sheet,setSheet]=useState(false);
 const rail=prompts.length>=railFrom;
 const time=(prompt:Prompt)=>clockOf(prompt.at,language,zone,'2-digit');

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
  setSeen(was=>now.away?was??new Set(messages.map(keyOf)):null);
 };
 // The page's newest measure and landing, for the listeners and frames that outlive a render.
 const latest=useRef<{measure:()=>void,land:(id:number)=>void}>({measure,land:()=>{}});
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

 // A jump that waits for the messages before the oldest prompt: it lands once they are drawn and the transcript has kept
 // the reader's place (conversation.tsx's own layout effect, which runs after this one).
 const waiting=useRef<{id:number,drawn:number}|null>(null);
 const land=(id:number)=>{
  const view=box.current; const element=view?.querySelector<HTMLElement>(`[data-prompt="${id}"]`);
  if(!view||!element) return;
  const top=view.scrollTop+element.getBoundingClientRect().top-view.getBoundingClientRect().top-parseFloat(getComputedStyle(view).paddingTop);
  const still=prefersReducedMotion();
  view.scrollTo({top:Math.max(0,top),behavior:still?'auto':'smooth'});
  // Its bubble rings where it lands, once (the animation's own end takes the mark away).
  if(!still) {
   delete element.dataset.flash; void element.offsetWidth; element.dataset.flash='';
   element.addEventListener('animationend',()=>{ delete element.dataset.flash; },{once:true});
  }
  const prompt=prompts.find(each=>each.id===id);
  if(prompt) setSaid(c('movesAt',time(prompt),firstLine(prompt)));
 };
 useLayoutEffect(()=>{ latest.current={measure,land}; });
 useLayoutEffect(()=>{
  const wait=waiting.current; if(!wait||messages.length<=wait.drawn) return;
  waiting.current=null;
  requestAnimationFrame(()=>latest.current.land(wait.id));
 },[messages]);
 const jump=(id:number)=>{
  if(id===prompts[0]?.id&&hasOlder) {
   const wait={id,drawn:messages.length}; waiting.current=wait;
   void older().then(added=>{ if(!added&&waiting.current===wait) { waiting.current=null; latest.current.land(id); } });
  } else land(id);
 };

 const toBottom=()=>{
  const view=box.current; if(!view) return;
  view.scrollTo({top:view.scrollHeight,behavior:prefersReducedMotion()?'auto':'smooth'});
  setSeen(null);
 };
 const fresh=place.away&&seen?newBelow(seen,messages):0;

 // The arrow keys, Home and End move between the marks of the rail or the rows of the sheet; up from the oldest reads the
 // messages before it.
 const moveIn=(event:KeyboardEvent<HTMLElement>,selector:string)=>{
  if(!/^(ArrowDown|ArrowUp|Home|End)$/.test(event.key)) return;
  const items=[...event.currentTarget.querySelectorAll<HTMLElement>(selector)];
  const at=items.indexOf(document.activeElement as HTMLElement); if(at<0) return;
  event.preventDefault();
  if(event.key==='ArrowUp'&&at===0&&hasOlder) { void older(); return; }
  const next=event.key==='Home'?0:event.key==='End'?items.length-1:Math.min(items.length-1,Math.max(0,at+(event.key==='ArrowDown'?1:-1)));
  items[next].focus();
 };

 // Pressing the kept line goes back up to its prompt; the keyboard goes to that prompt's mark, or to the prompt itself
 // where no rail is drawn (a phone, a short Conversation).
 const markOf=(id:number)=>box.current?.parentElement?.querySelector<HTMLElement>(`.rail__m[data-to="${id}"]`);
 const back=(id:number)=>{
  jump(id);
  const mark=markOf(id);
  if(mark?.offsetParent) { mark.focus(); return; }
  const prompt=box.current?.querySelector<HTMLElement>(`[data-prompt="${id}"]`);
  if(prompt) { prompt.tabIndex=-1; prompt.focus({preventScroll:true}); }
 };

 const kept=place.kept!==null?prompts.find(prompt=>prompt.id===place.kept):undefined;
 const total=prompts.length;
 const label=(prompt:Prompt,index:number)=>c('movesMark',index+1,total,time(prompt),firstLine(prompt));
 return <div className={`transcript-pane${rail?' has-rail':''}`}>
  {children}
  {rail&&<button type="button" className="circle-btn moves-prompts" aria-label={c('movesPrompts')} aria-haspopup="dialog" aria-expanded={sheet} onClick={()=>setSheet(true)}><ShellIcon name="prompts"/></button>}
  {rail&&<nav className="rail" aria-label={c('movesRail')}><ol className="rail__list" onKeyDown={event=>moveIn(event,'.rail__m')}>{prompts.map((prompt,index)=>{
   const current=prompt.id===place.current;
   return <li key={prompt.id} className="rail__i"><button type="button" className={`rail__m${current?' is-cur':''}`} data-to={prompt.id} aria-current={current?'true':undefined} aria-label={label(prompt,index)} onClick={()=>jump(prompt.id)}><span className="rail__tick"/></button>
    <span className="rail__card" aria-hidden="true"><span className="rail__when">{c('movesCardWhen',time(prompt),index+1,total)}</span><bdi className="rail__txt" dir="auto">{firstLine(prompt)}</bdi></span></li>;
  })}</ol></nav>}
  {kept&&<div className="kept-wrap"><button type="button" className="kept" aria-label={c('movesKeptLabel',time(kept),firstLine(kept))} onClick={()=>back(kept.id)}>
   <ShellIcon name="up"/><span className="kept__who">{c('movesKept',time(kept))}</span><bdi className="kept__t" dir="auto">{firstLine(kept)}</bdi></button></div>}
  {place.away&&(fresh
   ?<button type="button" className="tobot tobot--n" aria-label={c('movesBottomNew',c(fresh===1?'movesNewOne':'movesNewMany',fresh))} onClick={toBottom}><ShellIcon name="arrowDown"/><span>{c(fresh===1?'movesNewOne':'movesNewMany',fresh)}</span></button>
   :<button type="button" className="tobot" aria-label={c('movesBottom')} title={c('movesBottom')} onClick={toBottom}><ShellIcon name="arrowDown"/></button>)}
  {sheet&&<PromptSheet prompts={prompts} current={place.current} time={time} close={()=>setSheet(false)} go={jump} keys={event=>moveIn(event,'.plist__b')}/>}
  <p className="sr-only" aria-live="polite">{said}</p>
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

