'use client';
import type { MouseEvent } from 'react';
import { useI18n } from '@/lib/i18n-client';
import Link from '@/lib/link';
import { AgentFace } from '@/components/agent-face';
import { workDate as date } from '@/lib/work-date.mjs';
import { chatPlace } from '@/lib/board-columns.mjs';
import type { WaitingItem } from '@/lib/approval-queue';
import type { BoardCard } from '@/app/board-read';
import { BoardCardTile } from '@/app/board-card';
import { cardAddress } from '@/lib/card-address.mjs';
import { AgentKeyWaits } from './agent-key-wait-card';

// The reader's own Waiting on you (ADR 0013, spec #831, #846): the column the Inbox opens the Engine's board on. What
// needs the reader's reply: the Cards of the Company's Engine board that wait on them (worked out from the board read in the browser, #841), each opening over the
// board, then their other rows, newest first, as waiting_list returns them, each opening its
// chat, then the Agents that wait for a key, under the one reason they share. A question an Agent left (#5559)
// is no row here: its card stands above them (question-cards.tsx). An item a Channel left, or one of the request queues (#930), never
// reaches it (lib/approval-queue.ts).
export type WaitingPeople={slug:string};

export function WaitingRows({items,cards,columnName,people,cardHref,openCard}:{items:WaitingItem[],cards:BoardCard[],columnName:(column:string)=>string,people:WaitingPeople,cardHref?:(card:BoardCard)=>string,openCard?:(event:MouseEvent<HTMLAnchorElement>,card:BoardCard)=>void}) {
 const row=useRowView(people);
 return <>
  {cards.map(card=><BoardCardTile key={`card:${card.board?.slug??''}:${card.id}`} card={card} href={cardHref?.(card)??cardAddress(people.slug,card.id,card.board?.slug)} open={openCard&&(event=>openCard(event,card))} columnName={columnName}/>)}
  {items.filter(item=>item.kind!=='agent_key'&&item.kind!=='agent_question').map(row)}
  <AgentKeyWaits items={items.filter(item=>item.kind==='agent_key')} slug={people.slug}/>
 </>;
}

function useRowView({slug}:WaitingPeople) {
  const when=(item:WaitingItem)=><span className="mcard__time num">{date(item.created_at,{month:'short'})}</span>;
 // A step an Agent handed over (#140) is tagged before its title and opens the Conversation at its card; a permission
 // request (#165) names its Agent with its face and opens the Conversation at its card. A row of no chat opens nothing.
 return function WaitingRow(item:WaitingItem) {
  const body=<>
   <span className="mcard__top"><span className="od-fill mcard__who">{item.agent?<span className="ln-who"><span aria-hidden="true"><AgentFace agent={item.agent.id} size={16}/></span><b dir="auto">{item.asked_by}</b></span>:<b dir="auto">{item.asked_by}</b>}</span>{when(item)}</span>
   <span className="mcard__q od-clamp-3" dir="auto">{item.title}{item.body&&<> {item.body}</>}</span>
  </>;
  const place=chatPlace(slug,item);
  return place?<Link key={`${item.kind}:${item.id}`} className="mcard" data-kind={item.kind} href={place}>{body}</Link>
   :<div key={`${item.kind}:${item.id}`} className="mcard" data-kind={item.kind}>{body}</div>;
 };
}
