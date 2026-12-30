'use client';
import { useEffect, useRef, useState, type MouseEvent } from 'react';
import Link from '@/lib/link';
import { ShellIcon } from '@/components/shell-icon';
import { roomForBoth, useOpenMade } from '@/app/artifact-area';
import { useBoardBeside } from '@/app/beside-board';
import { useReads } from '@/app/settled';
import { counted } from '@/lib/i18n.mjs';
import { useConversationText } from '@/app/conversation/text';

// The whiteboards an Agent made or changed in a turn (#5051), a card each under its reply, and as it works. The chat holds a
// board's id alone: its name is read here by the reader's own right, so in a Team chat somebody else's private board says no more
// than that it cannot be opened. Of what the turn wrote there, the card counts what waits for a person's yes now (#5242). Pressed, the
// board opens on the first of those, beside the chat; where the chat is too narrow for both, on its own page.
type Told={name:string|null,shared:boolean,proposed:string[]}|'closed'|'failed';
const asked=new Map<string,{answer:Promise<Told>,before?:true}>();
/** The board's name, whose it is and which of its nodes wait for a yes, read once for the cards of a chat that ask together. `anew`:
 * what was asked before this moment may be over, answered or not. */
function told(company:string,board:string,anew:boolean) {
 const key=`${company}:${board}`; const known=asked.get(key); if(known&&!(anew&&known.before)) return known.answer;
 const now=fetch(`/api/whiteboards/${board}?company=${encodeURIComponent(company)}&proposed=1`,{cache:'no-store'}).then(async response=>{
  if(response.status===404||response.status===403) return 'closed'; if(!response.ok) return 'failed';
  // One nobody has named goes by its central topic, as in Work and on its tab.
  // A server not updated yet says nothing of what waits.
  const {board:read,proposed=[]}=await response.json() as {board:{title:string|null,topic?:string|null,shared:boolean},proposed?:string[]}; return {name:read.title??read.topic??null,shared:read.shared,proposed};
 },()=>'failed' as const).then(answer=>{ setTimeout(()=>{ if(asked.get(key)===held) asked.delete(key); },2000); return answer as Told; });
 const held:{answer:Promise<Told>,before?:true}={answer:now}; asked.set(key,held); queueMicrotask(()=>{ held.before=true; }); return now;
}
const said=(count:number)=>counted('boardWaiting',count) as [string,number];
function BoardCard({board,things,company,slug}:{board:string,things:string[],company:string,slug:string}) {
 const {c}=useConversationText(); const openMade=useOpenMade(); const [reads]=useReads(); const [state,setState]=useState<Told|null>(null);
 // Read again once the turn wrote more, and as the board beside the chat is closed: its person may have agreed there.
 const beside=useBoardBeside(); const open=beside?.kind==='whiteboard'&&beside.id===board; const wrote=things.length; const drawn=useRef(false);
 useEffect(()=>{ const anew=drawn.current; drawn.current=true; return reads.ask(()=>told(company,board,anew),setState); },[company,board,reads,open,wrote]);
 const waits=state&&typeof state==='object'?state.proposed.filter(id=>things.some(short=>id.startsWith(short))):[]; const node=waits[0];
 const name=state&&typeof state==='object'?state.name??c('boardUntitled'):c('boardKind');
 const press=(event:MouseEvent<HTMLElement>)=>{
  if(event.metaKey||event.ctrlKey||event.shiftKey||event.altKey) return;
  const chat=event.currentTarget.closest('.convo'); if(!chat||chat.clientWidth<roomForBoth) return;
  event.preventDefault(); openMade({board,company,slug,node},event.currentTarget);
 };
 return <section className="tcard" aria-label={c('boardLabel',`\u2068${name}\u2069`)} data-card="whiteboard">
  <div className="tcard__head"><span className="tcard__ic"><ShellIcon name="board"/></span>
   <span className="tcard__titles"><span className="tcard__t" dir="auto">{name}</span><span className="tcard__m" role="status">{state===null?'':state==='closed'?c('boardClosed'):state==='failed'?c('boardFailed'):`${c(state.shared?'boardKind':'boardPrivate')}${waits.length?` · ${c(...said(waits.length))}`:''}`}</span></span>
   {state!=='closed'&&<span className="tcard__end"><Link className="tcard__btn" href={`/c/${slug}/work/whiteboards/${board}${node?`?node=${node}`:''}`} onClick={press}>{c('boardOpen')}</Link></span>}</div>
 </section>;
}
/** One card for each board of a turn's Steps, in the order they were drawn. */
export function BoardCards({steps,company,slug}:{steps?:{whiteboard?:string,whiteboardThings?:string[]}[],company:string,slug:string}) {
 const boards=new Map<string,string[]>(); for(const {whiteboard,whiteboardThings=[]} of steps??[]) if(whiteboard) boards.set(whiteboard,[...boards.get(whiteboard)??[],...whiteboardThings]);
 return boards.size?<div className="tcards">{[...boards].map(([board,things])=><BoardCard key={board} board={board} things={things} company={company} slug={slug}/>)}</div>:null;
}
