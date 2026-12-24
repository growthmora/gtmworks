import type { ReactNode } from 'react';
import Link from '@/lib/link';
import type { I18n } from '@/lib/i18n.mjs';
import type { WaitingItem } from '@/lib/approval-queue';
import { chatPlace } from '@/lib/board-columns.mjs';
import { PageIcon } from '../log/icons';
import { settingsHref } from '@/lib/settings-sections.mjs';

// The parts of the Numbers page (page.tsx) drawn from what the server read. They import no server code, so a component
// test draws them as the page does.
type T=I18n['t'];

// Its way to Settings › Apps is drawn only for a reader whose Settings has Apps (`apps`, visibleSections): a Viewer has
// none, so they read who connects the Company's apps instead of a button that lands on another section (#3402).
export function NoApp({t,slug,apps}:{t:T,slug:string,apps:boolean}) {
 return <div className="wait-empty dash-empty"><b>{t('numbersNoApp')}</b><span>{t('numbersAppsRead')}</span>
  {apps?<Link className="btn btn--secondary btn--sm" href={settingsHref(slug,'apps')}><PageIcon name="plug"/>{t('numbersSeeApps')}</Link>:<span>{t('numbersAppsByAdmin')}</span>}</div>;
}

// One row of what waits on the reader: a chat's opens there, any other opens "Waiting on you". The old board's
// approvals are no part of it (#846), nor is an item a Channel left (#923).
function WaitingRow({slug,item,face}:{slug:string,item:WaitingItem,face:ReactNode}) {
 const href=chatPlace(slug,item)??`/c/${slug}/approvals`;
 return <Link className="panel-row" href={href} aria-describedby={item.kind==='agent_key'?'agent-key-why':undefined}>{face}
  <span className="panel-row__text"><bdi className="panel-row__t">{item.title}</bdi>{item.kind!=='agent_key'&&<span className="panel-row__d"><bdi>{item.body||item.asked_by}</bdi></span>}</span></Link>;
}

// The rows, the Agents waiting for the Company's key (#299) last under the one reason they all share: they name no Card or
// Conversation, so each opens "Waiting on you", where the way out is.
export function WaitingItems({t,slug,items,face}:{t:T,slug:string,items:WaitingItem[],face:(item:WaitingItem)=>ReactNode}) {
 const row=(item:WaitingItem)=><WaitingRow key={`${item.kind}:${item.id}`} slug={slug} item={item} face={face(item)}/>;
 const keyless=items.filter(item=>item.kind==='agent_key');
 return <>{items.filter(item=>item.kind!=='agent_key').map(row)}
  {keyless.length>0&&<p id="agent-key-why" className="panel-why">{t('waitingAgentKeyReason')}</p>}{keyless.map(row)}</>;
}
