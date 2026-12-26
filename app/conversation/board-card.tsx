'use client';
import { useEffect, useState, type MouseEvent } from 'react';
import Link from '@/lib/link';
import { ShellIcon } from '@/components/shell-icon';
import { roomForBoth, useOpenMade } from '@/app/artifact-area';
import { useReads } from '@/app/settled';
import { useConversationText } from '@/app/conversation/text';

// The whiteboards an Agent made or changed in a turn (#5051), a card each under its reply, and as it works. The chat holds a
// board's id alone: its name is read here by the reader's own right, so in a Team chat somebody else's private board says no more
// than that it cannot be opened. Pressed, it opens beside the chat; where the chat is too narrow for both, on the board's own page.
type Told={name:string|null,shared:boolean}|'closed'|'failed';
const asked=new Map<string,Promise<Told>>();
const change=9007199254740991;
/** The board's name and whose it is, read once for the cards of a chat that ask together. */
function told(company:string,board:string) {
 const key=`${company}:${board}`; const known=asked.get(key); if(known) return known;
 // Nothing on it is asked for: all that is there came before the change named.
 const now=fetch(`/api/whiteboards/${board}?company=${encodeURIComponent(company)}&since=${change}`,{cache:'no-store'}).then(async response=>{
  if(response.status===404||response.status===403) return 'closed'; if(!response.ok) return 'failed';
  // One nobody has named goes by its central topic, as in Work and on its tab.
  const {board:read}=await response.json() as {board:{title:string|null,topic?:string|null,shared:boolean}}; return {name:read.title??read.topic??null,shared:read.shared};
 },()=>'failed' as const).then(answer=>{ setTimeout(()=>asked.delete(key),2000); return answer as Told; });
 asked.set(key,now); return now;
}
function BoardCard({board,company,slug}:{board:string,company:string,slug:string}) {
 const {c}=useConversationText(); const openMade=useOpenMade(); const [reads]=useReads(); const [state,setState]=useState<Told|null>(null);
 useEffect(()=>reads.ask(()=>told(company,board),setState),[company,board,reads]);
 const name=state&&typeof state==='object'?state.name??c('boardUntitled'):c('boardKind');
 const press=(event:MouseEvent<HTMLElement>)=>{
  if(event.metaKey||event.ctrlKey||event.shiftKey||event.altKey) return;
  const chat=event.currentTarget.closest('.convo'); if(!chat||chat.clientWidth<roomForBoth) return;
  event.preventDefault(); openMade({board,company,slug},event.currentTarget);
 };
 return <section className="tcard" aria-label={c('boardLabel',`\u2068${name}\u2069`)} data-card="whiteboard">
  <div className="tcard__head"><span className="tcard__ic"><ShellIcon name="board"/></span>
   <span className="tcard__titles"><span className="tcard__t" dir="auto">{name}</span><span className="tcard__m" role="status">{state===null?'':state==='closed'?c('boardClosed'):state==='failed'?c('boardFailed'):c(state.shared?'boardKind':'boardPrivate')}</span></span>
   {state!=='closed'&&<span className="tcard__end"><Link className="tcard__btn" href={`/c/${slug}/work/whiteboards/${board}`} onClick={press}>{c('boardOpen')}</Link></span>}</div>
 </section>;
}
/** One card for each board of a turn's Steps, in the order they were drawn. */
export function BoardCards({steps,company,slug}:{steps?:{whiteboard?:string}[],company:string,slug:string}) {
 const boards=[...new Set(steps?.flatMap(step=>step.whiteboard??[]))];
 return boards.length?<div className="tcards">{boards.map(board=><BoardCard key={board} board={board} company={company} slug={slug}/>)}</div>:null;
}
