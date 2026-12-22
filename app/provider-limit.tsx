'use client';
import { useEffect, useState } from 'react';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { locale } from '@/lib/i18n.mjs';
import { dateFormatter } from '@/lib/activity-log.mjs';
import { settingsHref } from '@/lib/settings-sections.mjs';
import { ShellIcon } from '@/components/shell-icon';
import { clockOf, useZone } from '@/app/agent-made';
import type { ProviderLimits } from '@/lib/provider-limit';

const aDay=24*60*60*1000;
// The active provider limits: a reset already passed is gone, and a limit the Engine named no reset for keeps null.
function active(limits:ProviderLimits|null,now:number) {
 const rows=Object.entries(limits??{}).filter(([,at])=>at===null||at===undefined||Date.parse(at)>now);
 return rows.length?rows:null;
}
function nextReset(limits:ProviderLimits|null,now:number) {
 const times=Object.values(limits??{}).flatMap(at=>{ const when=at?Date.parse(at):NaN; return Number.isFinite(when)&&when>now?[when]:[]; });
 return times.length?Math.min(...times):null;
}

// The provider limit and reset the Engine reports, said before a press in the ready-made gallery and above a new chat's
// composer (#3997): it leaves once the reset passes, and invents no time when the Engine gave none.
export function ProviderLimitLine({limits,owner,where,slug}:{limits:ProviderLimits|null,owner:boolean,where:'composer'|'gallery',slug:string}) {
 const {t}=useI18n();
 const zone=useZone();
 const [now,setNow]=useState(()=>Date.now());
 useEffect(()=>{
  const next=nextReset(limits,now);
  if(next===null) return;
  const timer=setTimeout(()=>setNow(Date.now()),Math.min(Math.max(0,next-now)+200,2147483647));
  return ()=>clearTimeout(timer);
 },[limits,now]);
 const rows=active(limits,now);
 if(!rows) return null;
 // If any limited provider has no reset time, show none rather than inventing one for it.
 const times=rows.every(([,at])=>typeof at==='string')?rows.map(([,at])=>Date.parse(at as string)).filter(Number.isFinite):[];
 const when=times.length?Math.max(...times):null;
 const date=when!==null?new Date(when):null;
 const time=date?clockOf(date,zone,'2-digit'):'';
 const at=date?(Math.abs(date.getTime()-now)<aDay?time:`${dateFormatter(locale,{weekday:'long',day:'numeric',month:'short',timeZone:zone}).format(date)} at ${time}`):'';
 const line=at?t('providerLimitUntil',at):t('providerLimitLine');
 return <div className={`new-hint provider-limit provider-limit--${where}`} role="note" data-provider-limit>
  <ShellIcon name="clock" className="new-hint__ic"/>
  <p className="new-hint__t">{line}{!owner&&!at&&` ${t('providerLimitAskOwner')}`}</p>
  {owner&&<Link className="new-hint__alt" href={`${settingsHref(slug,'models')}#md-providers`}>{t('providerLimitProviders')}</Link>}
 </div>;
}
