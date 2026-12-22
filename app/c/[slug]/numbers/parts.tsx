import type { ReactNode } from 'react';
import Link from '@/lib/link';
import type { I18n } from '@/lib/i18n.mjs';
import type { WaitingItem } from '@/lib/approval-queue';
import { postWaits, waitingPlace } from '@/lib/board-columns.mjs';

// The parts of the Numbers page (page.tsx) drawn from what the server read. They import no server code, so a component
// test draws them as the page does.
type T=I18n['t'];

// One row of what waits on the reader: a chat's opens there, any other opens "Waiting on you". The old board's
// approvals are no part of it (#846), nor is an item a Channel left (#923). An Agent waiting for the Company's key (#299)
// names no Card or Conversation, so it gives its reason and opens "Waiting on you", where its card says how the wait ends.
export function WaitingRow({t,slug,writer,item,face}:{t:T,slug:string,writer:boolean,item:WaitingItem,face:ReactNode}) {
 const href=waitingPlace(slug,item)??`/c/${slug}/approvals`;
 const detail=item.kind==='agent_key'?t('waitingAgentKeyReason'):item.post_id?<>{t(postWaits[item.kind])}{item.body&&<> <bdi>{item.body}</bdi></>}</>:<bdi>{item.body||item.asked_by}</bdi>;
 return <Link className="panel-row" href={href}>{face}
  <span className="panel-row__text"><bdi className="panel-row__t">{item.title||t('waitingPostUntitled')}</bdi><span className="panel-row__d">{detail}</span></span>
  <span className="panel-row__meta panel-row__meta--wait"><span className="dot dot--waiting" aria-hidden="true"/>{t(writer?'numbersWaitingOnYou':'numbersWaiting')}</span></Link>;
}
