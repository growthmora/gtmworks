'use client';
import './reach-line.css';
import { dateFormatter } from '@/lib/date-format.mjs';
import { useI18n } from '@/lib/i18n-client';
import { useCutOffSince } from '@/lib/install-reach';
import { yearSaid } from '@/lib/work-date.mjs';

/** A moment of today by its time, and of another day with that day, its year too when it is not this one. */
function when(locale:string,at:number) {
 const today=new Date(at).toDateString()===new Date().toDateString();
 return dateFormatter(locale,{...today?{}:{day:'numeric',month:'short',...yearSaid(at)},hour:'numeric',minute:'2-digit'}).format(at);
}
/** The one quiet line of the page's own state (#5796): that it is cut off from the install and since when (lib/install-reach.ts), that what
 * it shows was read before (`readAt`, device/kept.ts), or that a new version is here to be taken (`take`, device/release.ts). The last two
 * are the Device app's. */
export function ReachLine({readAt=null,take=null}:{readAt?:number|null,take?:(()=>void)|null}) {
 const {t,locale}=useI18n(), since=useCutOffSince();
 if(since===null&&readAt===null&&!take) return null;
 return <div role="status" className="gw reach-line">
  {since!==null&&<span>{t('connectionCutSince',when(locale,since))}</span>}
  {readAt!==null&&<span>{t('connectionReadAt',when(locale,readAt))}</span>}
  {since===null&&readAt===null&&take&&<><span>{t('connectionNewVersion')}</span><button type="button" onClick={take}>{t('connectionLoadVersion')}</button></>}
 </div>;
}
