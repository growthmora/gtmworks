'use client';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { workDate as date } from '@/lib/work-date.mjs';
import { settingsHref } from '@/lib/settings-sections.mjs';
import type { WaitingItem } from '@/lib/approval-queue';

// The Agents made while the Company had no account that gives them a model, each waiting on its own profile (#299). Every
// Agent starts with the Company's Providers as they stand (#660), so one still waiting truly lacks a subscription or key,
// and starts on its own once one is connected. They all wait for the same thing, so it is said once above them, with the
// way to Settings at Providers, and each one's card is its name (#4463).
export function AgentKeyWaits({items,slug}:{items:WaitingItem[],slug:string}) {
 const {t}=useI18n(); const providers=`${settingsHref(slug,'models')}#md-providers`;
 if(!items.length) return null;
 return <>
  <p id="agent-key-why" className="waiting-why">{t('waitingAgentKeyReason')} · <Link href={providers}>{t('waitingAgentKeyWayOut')}</Link></p>
  {items.map(item=><Link key={`${item.kind}:${item.id}`} className="mcard mcard--rule" aria-describedby="agent-key-why" data-kind={item.kind} href={providers}>
   <span className="mcard__top"><span className="od-fill mcard__who"><b dir="auto">{item.title}</b></span><span className="mcard__time num">{date(item.created_at,{month:'short'})}</span></span>
  </Link>)}
 </>;
}
