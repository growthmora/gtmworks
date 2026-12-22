'use client';
import type { ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import Link from '@/lib/link';
import { AgentFace } from '@/components/agent-face';
import { workDate as date } from '@/lib/work-date.mjs';
import { postWaits, waitingPlace } from '@/lib/board-columns.mjs';
import type { WaitingItem } from '@/lib/approval-queue';
import type { BoardCard } from '@/app/board-read';
import { BoardCardTile, cardAddress } from '@/app/board-card';
import { AgentKeyWaitCard } from './agent-key-wait-card';

// The reader's own Waiting on you (ADR 0013, spec #831, #846): the column the Inbox opens the Engine's board on. What
// needs the reader's reply: the Cards of the Company's Engine board that wait on them (worked out from the board read in the browser, #841), each opening over the
// board, then their other rows, newest first, as waiting_list returns them. A row that is decided where it waits (a key)
// carries its own buttons; any other opens its chat. An item a Channel left, or one of the request queues (#930), never
// reaches it (lib/approval-queue.ts).
export type WaitingPeople={slug:string};

export function WaitingRows({items,cards,columnName,people,cardHref}:{items:WaitingItem[],cards:BoardCard[],columnName:(column:string)=>string,people:WaitingPeople,cardHref?:(card:BoardCard)=>string}) {
 const row=useRowView(people);
 return <>
  {cards.map(card=><BoardCardTile key={`card:${card.board?.slug??''}:${card.id}`} card={card} href={cardHref?.(card)??cardAddress(people.slug,card.id,card.board?.slug)} columnName={columnName}/>)}
  {items.map(row)}
 </>;
}

function useRowView({slug}:WaitingPeople) {
 const {t}=useI18n();
  const when=(item:WaitingItem)=><span className="mcard__time num">{date(item.created_at,{month:'short'})}</span>;
 const decidedHere:Record<string,(item:WaitingItem)=>ReactNode>={
  agent_key:item=><AgentKeyWaitCard key={`${item.kind}:${item.id}`} item={item} slug={slug}/>,
 };
 // A step an Agent handed over (#140) is tagged before its title and opens the Conversation at its card; a permission
 // request (#165) names its Agent with its face and opens the Conversation at its card; a post (lab) says what it waits
 // for and opens in the Studio. A row of no place opens nothing.
 return function WaitingRow(item:WaitingItem) {
  if(Object.hasOwn(decidedHere,item.kind)) return decidedHere[item.kind](item);
  const body=<>
   <span className="mcard__top"><span className="od-fill mcard__who">{item.agent?<span className="ln-who"><span aria-hidden="true"><AgentFace agent={item.agent.id} size={16}/></span><b dir="auto">{item.asked_by}</b></span>:<b dir="auto">{item.asked_by}</b>}</span>{when(item)}</span>
   {item.post_id&&<span className="mcard__tag">{t(postWaits[item.kind])}</span>}
   <span className="mcard__q od-clamp-3" dir="auto">{item.title||t('waitingPostUntitled')}{item.body&&<> {item.body}</>}</span>
  </>;
  const place=waitingPlace(slug,item);
  return place?<Link key={`${item.kind}:${item.id}`} className="mcard" data-kind={item.kind} href={place}>{body}</Link>
   :<div key={`${item.kind}:${item.id}`} className="mcard" data-kind={item.kind}>{body}</div>;
 };
}
