'use client';
import type { WaitingItem } from '@/lib/approval-queue';
import Board from './board';
import type { WaitingPeople } from './waiting-rows';

// "Waiting on you" (/approvals; ADR 0013, spec #831, #846): the Company's Engine board opened on its first column, which
// holds the reader's own list. A decision made where a row waits comes back here, a failure in words above the board.
export default function Waiting({company,writer,reviewer,me,items,people,message}:{company:string,writer:boolean,reviewer:boolean,me:string,items:WaitingItem[],people:WaitingPeople,message?:string}) {
 return <>
  {message&&<p role="alert" className="work-error">{message}</p>}
  <Board company={company} slug={people.slug} writer={writer} reviewer={reviewer} me={me} own={{items,people}}/>
 </>;
}
