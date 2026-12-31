import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useAgentState, useSidebarChats, useSidebarTabs, useSidebarTeam } from '@/app/sidebar-live';
import { standingOf, type Standing } from '@/lib/sidebar.mjs';
import { heldFor, heldUnder, holdFor } from '@/app/visit-state';
import { broughtOver, goesOver } from '@/lib/quiet-moment';
import { messageParam } from '@/lib/team-chat-sought';

// Where a reader left each chat they were not at the end of (#5339), so that a look at another chat costs them nothing: it opens
// there again, as a tab of Hermes Desktop stays as it was left. `message`: the first message that stood in view, and `gap`: how far
// its top was from the view's; `newest`, `count` and `stands`: the chat's last message, how many were drawn and how the chat stood
// for them, then. The open page's memory alone (app/visit-state.ts): a reload begins with none, and opens
// at the last message (#3891); only a load the page makes of itself, for a new version, brings them along (#5814).
type Left={message:number,gap:number,newest:number|undefined,count:number,stands:Standing};
const mark='left:', keyOf=(chat:string)=>mark+chat;
// Every chat's place goes over the load a page makes of itself (#5814); the open one's is as it stands then, below.
for(const [chat,left] of broughtOver<Left>(mark)) holdFor(keyOf(chat),left);
goesOver(over=>Object.assign(over,Object.fromEntries(heldUnder(mark))));
// How far a turn's top is from the view's: where it stands, not where it is drawn while it still rises into its place (lib/arrivals).
const gapOf=(view:HTMLElement,turn:Element)=>turn.getBoundingClientRect().top-new DOMMatrix(getComputedStyle(turn).transform).m42-view.getBoundingClientRect().top;
const turnOf=(message:number)=>`.turns > li:is([data-prompt="${message}"],[data-reply="${message}"])`;

type Place=Pick<Left,'message'|'gap'>;
function placeOf(view:HTMLElement):Place|null {
 const top=view.getBoundingClientRect().top; const turns=[...view.querySelectorAll<HTMLElement>('.turns > li:is([data-prompt],[data-reply])')];
 // The first turn not all above the view, by halves: this is asked at every scroll, in a chat of any length.
 let from=0, to=turns.length; while(from<to) { const half=from+to>>1; if(turns[half].getBoundingClientRect().bottom>top) to=half; else from=half+1; }
 // A message this page has not seen stored yet has no number to find it by.
 const turn=turns.slice(from).find(each=>Number(each.dataset.prompt??each.dataset.reply)>0);
 return turn?{message:Number(turn.dataset.prompt??turn.dataset.reply),gap:gapOf(view,turn)}:null;
}

/** How this chat stands for its person, as the side panel's poll last read it: it waits on them, or was answered since they read it,
 * or their message got no reply. */
export function useStands({conversation,agent}:{conversation?:string,agent?:string|null}):Standing {
 const chats=useSidebarChats(), tabs=useSidebarTabs(), team=useSidebarTeam(), state=useAgentState(!conversation&&agent||'');
 if(!conversation) return state==='waiting'?'waiting':agent&&team?.[agent]?'finished':'';
 const chat=chats?.find(one=>one.id===conversation)??tabs?.[conversation];
 return chat?standingOf(chat):'';
}

// Whether a Turn was at work in a chat as its page last drew it. Leaving a chat reads it, for the answer that landed while it was
// open; one still being written is not read by that, so whatever it comes to, an answer or none, is new to the person who left.
const workKey=(chat:string)=>`at-work:${chat}`;
export function useAtWork(chat:string,working:boolean) { useLayoutEffect(()=>holdFor(workKey(chat),working||undefined),[chat,working]); }
export const leftAtWork=(chat:string)=>heldFor<true>(workKey(chat))===true;

/** Takes the reader back to where they left the chat `chat`. `count`: how many messages are drawn, `newest` the last of them; `stands`:
 * how the chat stands for them; `read`: the chat's own read has answered, so `newest` is the chat's and not only what this browser
 * kept of it. `land`, asked once messages are drawn, puts them there and says so (`there`), or, once that read brings a message
 * written since, says they belong at the chat's end after all (`end`); `waits`: the message is older than
 * those drawn, so the page before is to be read; `went`: they scrolled, away from the chat's end in `view`, or back to it (null);
 * `drop`: they are being taken somewhere else. */
export function useLeftAt(chat:string|undefined,{count,newest,stands,read=true}:{count:number,newest:number|undefined,stands:Standing,read?:boolean}) {
 const sought=!!useSearchParams()?.get(messageParam);
 const [first]=useState(()=>{
  const at=chat&&!sought?heldFor<Left>(keyOf(chat)):undefined;
  // The side panel says something in it is new to them since: it is at the chat's end.
  return at&&(at.stands===stands||!stands||stands==='working')?at:null;
 });
 // `place`: where they are, noted as they scroll: a page that goes can be hidden, with no size, before it is told.
 const wait=useRef(first), place=useRef<Place|null>(null);
 // Where they were put back by the messages this browser kept, until the chat's own read answers.
 const kept=useRef<Left|null>(null);
 const land=useCallback((view:HTMLElement):'there'|'end'|null=>{
  const put=kept.current; if(put&&newest!==put.newest) { kept.current=null; place.current=null; return 'end'; }
  if(read) kept.current=null;
  const at=wait.current; if(!at||newest===undefined) return null;
  const turn=newest===at.newest?view.querySelector(turnOf(at.message)):null;
  // Somebody wrote since, or the message is there no more: the chat opens at its end.
  if(turn||newest!==at.newest||count>=at.count) wait.current=null;
  if(!turn) return null;
  view.scrollTop+=gapOf(view,turn)-at.gap; place.current=at; if(!read) kept.current=at;
  return 'there';
 },[count,newest,read]);
 const now=useRef({newest,count,stands}); useLayoutEffect(()=>{ now.current={newest,count,stands}; });
 useLayoutEffect(()=>{
  // Gone again before the message was drawn: they left it where they had left it.
  const leave=(put:(key:string,left:Left|undefined)=>void)=>{ if(chat&&!wait.current) put(keyOf(chat),place.current?{message:place.current.message,gap:place.current.gap,...now.current}:undefined); };
  const loads=goesOver(over=>leave((key,left)=>{ over[key]=left; }));
  return ()=>{ loads(); leave(holdFor); };
 },[chat]);
 const waits=useCallback(()=>wait.current!==null,[]), drop=useCallback(()=>{ wait.current=null; kept.current=null; },[]);
 const went=useCallback((view:HTMLElement|null)=>{
  if(view) wait.current=null;
  place.current=view&&placeOf(view);
  // The scroll that put them back is not theirs: only one that leaves that place is.
  const put=kept.current, at=place.current; if(put&&!(at?.message===put.message&&Math.abs(at.gap-put.gap)<2)) kept.current=null;
 },[]);
 return {land,waits,went,drop};
}
