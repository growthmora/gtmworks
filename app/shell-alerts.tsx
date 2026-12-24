'use client';
import { readOrder } from '@/lib/read-order';
import { useCallback, useEffect, useRef, useState } from 'react';
import { read as readRoute } from '@/lib/together.mjs';
import Link from 'next/link';
import { useI18n } from '@/lib/i18n-client';
import { named } from '@/lib/bidi';
import { ShellIcon } from '@/components/shell-icon';
import { settingsHref } from '@/lib/settings-sections.mjs';
import { alertKinds as kinds, alertSaid } from '@/lib/company-alert-words.mjs';
import { refreshPush } from '@/addons/plan-board/public/page/push-client.js';
import { noteWhen as when } from './plan-notes';

// The Administrators' part of the bell (#4438, app/shell-bell.tsx): what stopped the Company's Agents and needs one of
// them, whether or not the Company has the Plan board. The worker makes and ends each alert (lib/company-alerts.mjs), and
// app/api/company-alerts answers nobody but an Administrator. Reading one takes it off the count and leaves it here until
// its fault is over; a request from outside, which may never be sent again, can also be marked handled (#4440). Each kind
// has the words of its reasons and the place that puts it right, found from its `subject` (lib/company-alert-words.mjs),
// which the push to the Administrators' phones says too (#4439); one with no device turned on is told so here.
export type CompanyAlert={id:string,kind:string,subject:string,reason:string,names:string[],raised_at:string,read:boolean};
type Alerts={alerts:CompanyAlert[],device:boolean|null};

/** The open alerts of the Company named, read when asked and marked for this Administrator; null before the first answer,
 * and always null for a reader who is no Administrator (no `company`), for whom nothing is asked. `device`: whether a
 * browser of theirs is sent them with gtmworks closed, null while not known. */
export function useCompanyAlerts(slug:string,company:string|undefined) {
 const [alerts,setAlerts]=useState<CompanyAlert[]|null>(null);
 const [device,setDevice]=useState<boolean|null>(null);
 // An answer asked before a later one never takes its place: a slow read does not undo a mark (lib/read-order.ts).
 const [reads]=useState(readOrder);
 const lay=useCallback((answered:Alerts)=>{
  // An alert this page has no words for (a newer release's, before the page is loaded again) is not drawn or counted.
  setAlerts(answered.alerts.filter(alert=>kinds[alert.kind]?.reasons[alert.reason]));
  setDevice(answered.device);
 },[]);
 // A read that failed leaves what is shown: an alert is taken away only by an answer that lacks it.
 // The first read in each Company also renews this browser when it has notifications on, as a page of the Plan board does: a Company
 // without the Plan board opens none.
 const renewed=useRef('');
 const read=useCallback(()=>{
  if(!company) return;
  if(renewed.current!==slug) { renewed.current=slug; void refreshPush(`/c/${slug}/plan/addon/`); }
  reads.ask(async signal=>{ const response=await readRoute(`/api/company-alerts?company=${company}`,{signal}); return response.ok?await response.json() as Alerts:null; },lay);
 },[reads,lay,company,slug]);
 // The alerts of a Company left, or of a reader who is no Administrator any more, are not drawn.
 useEffect(()=>()=>{ reads.fence(); },[reads,company]);
 const act=async(body:{alert:string|null,read?:boolean,handled?:true})=>{
  const drawn=await reads.change(async()=>{
   const response=await fetch('/api/company-alerts',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,...body})});
   if(!response.ok) throw new Error('alerts');
   return await response.json() as Alerts;
  },lay);
  if(!drawn) read();
 };
 /** One alert, or every one (null), marked read or unread. */
 const mark=(alert:string|null,to:boolean)=>act({alert,read:to});
 /** A request's alert ended by hand. */
 const handle=(alert:string)=>act({alert,handled:true});
 return {alerts,device,read,mark,handle};
}

export function BellAlerts({slug,alerts,onMark,onHandle,onOpen}:{slug:string,alerts:CompanyAlert[],onMark:(alert:CompanyAlert,read:boolean)=>void,onHandle:(alert:CompanyAlert)=>void,onOpen:()=>void}) {
 const {t}=useI18n();
 return <ul className="bell-notes bell-alerts" aria-label={t('bellAlerts')}>{alerts.map(alert=>{
  const {place,reasons,handled}=kinds[alert.kind]; const [said,fix]=reasons[alert.reason]; const mark=t(alert.read?'bellMarkUnread':'bellMarkRead');
  return <li key={alert.id} className={`bell-note${alert.read?'':' is-unread'}`} data-alert={alert.id} data-kind={alert.kind}>
   <span className="bell-note__face bell-note__face--alert" aria-hidden="true"><ShellIcon name="alert"/></span>
   <Link className="bell-note__t" href={place(slug,alert.subject)} onClick={()=>{ onOpen(); if(!alert.read) onMark(alert,true); }}>
    <span className="bell-note__said">{named(t,said,...alertSaid(alert))}</span>
    {fix&&<span className="bell-note__due">{t(fix)}</span>}
    <time className="bell-note__at" dateTime={alert.raised_at}>{when(alert.raised_at,t)}</time>
   </Link>
   <button type="button" className="bell-icon-btn" aria-label={mark} title={mark} onClick={()=>onMark(alert,!alert.read)}><ShellIcon name={alert.read?'unread':'check'}/></button>
   {handled&&<div className="bell-note__act"><button type="button" className="btn btn--secondary btn--sm" aria-label={t('bellMarkHandledOf',alert.names[0])} onClick={()=>onHandle(alert)}>{t('bellMarkHandled')}</button></div>}
  </li>;
 })}</ul>;
}

/** Told to an Administrator none of whose browsers is sent the alerts (#4439), with the way to the switch. */
export function BellNoDevice({slug,onOpen}:{slug:string,onOpen:()=>void}) {
 const {t}=useI18n();
 return <p className="bell-device">{t('bellNoDevice')} <Link href={`${settingsHref(slug,'account')}#account-notifications`} onClick={onOpen}>{t('bellNoDeviceOn')}</Link></p>;
}
