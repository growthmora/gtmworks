'use client';
import { useCallback, useRef, useState } from 'react';
import Link from 'next/link';
import { useI18n } from '@/lib/i18n-client';
import { named } from '@/lib/bidi';
import { ShellIcon } from '@/components/shell-icon';
import { agentPageHref } from '@/lib/agent-page.mjs';
import { settingsHref } from '@/lib/settings-sections.mjs';
import { noteWhen as when } from './plan-notes';

// The Administrators' part of the bell (#4438, app/shell-bell.tsx): what stopped the Company's Agents and needs one of
// them, whether or not the Company has the Plan board. The worker makes and ends each alert (lib/company-alerts.mjs), and
// app/api/company-alerts answers nobody but an Administrator. Reading one takes it off the count and leaves it here until
// its fault is over; a request from outside, which may never be sent again, can also be marked handled (#4440). Each kind
// has the words of its reasons and the place that puts it right, found from its `subject` (lib/company-work-faults.mjs).
export type CompanyAlert={id:string,kind:string,subject:string,reason:string,names:string[],raised_at:string,read:boolean};
// `handled`: an Administrator may end it by hand. `apart`: its names each have a place in its words, not one list.
const kinds:Record<string,{place:(slug:string,subject:string)=>string,reasons:Record<string,readonly [string,string]>,apart?:true,handled?:true}>={
 ai_account:{place:slug=>`${settingsHref(slug,'models')}#md-providers`,reasons:{
  quota:['bellAccountQuota','bellAccountQuotaFix'],signed_out:['bellAccountSignedOut','bellAccountSignedOutFix'],key_refused:['bellAccountKeyRefused','bellAccountKeyRefusedFix']}},
 app:{place:(slug,app)=>settingsHref(slug,'apps',{app}),reasons:{disconnected:['bellAppDisconnected','bellAppDisconnectedFix']}},
 routine:{place:(slug,subject)=>{ const [agent,routine]=subject.split('/'); return settingsHref(slug,'routines',{agent,routine}); },apart:true,
  reasons:{failed:['bellRoutineFailed','bellRoutineFailedFix']}},
 request:{place:(slug,subject)=>{ const [agent,webhook]=subject.split('/'); return `${agentPageHref(slug,agent,'tools')}#ag-wh-${webhook}`; },apart:true,handled:true,
  reasons:{failed:['bellRequestFailed','bellRequestFailedFix']}},
};

/** The open alerts of the Company named, read when asked and marked for this Administrator; null before the first answer,
 * and always null for a reader who is no Administrator (no `company`), for whom nothing is asked. */
export function useCompanyAlerts(company:string|undefined) {
 const [alerts,setAlerts]=useState<CompanyAlert[]|null>(null);
 const asks=useRef(0);
 const ask=useCallback(async(init?:RequestInit)=>{
  const mine=++asks.current;
  const response=await fetch(init?'/api/company-alerts':`/api/company-alerts?company=${company}`,{cache:'no-store',...init});
  if(!response.ok) throw new Error('alerts');
  const answered=(await response.json()).alerts as CompanyAlert[];
  // An answer asked before a later one never takes its place: a slow read does not undo a mark.
  if(mine!==asks.current) return;
  // An alert this page has no words for (a newer release's, before the page is loaded again) is not drawn or counted.
  setAlerts(answered.filter(alert=>kinds[alert.kind]?.reasons[alert.reason]));
 },[company]);
 // A read that failed leaves what is shown: an alert is taken away only by an answer that lacks it.
 const read=useCallback(()=>{ if(company) void ask().catch(()=>{}); },[ask,company]);
 const act=(body:{alert:string|null,read?:boolean,handled?:true})=>ask({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,...body})});
 /** One alert, or every one (null), marked read or unread. */
 const mark=(alert:string|null,to:boolean)=>act({alert,read:to});
 /** A request's alert ended by hand. */
 const handle=(alert:string)=>act({alert,handled:true});
 return {alerts,read,mark,handle};
}

export function BellAlerts({slug,alerts,onMark,onHandle,onOpen}:{slug:string,alerts:CompanyAlert[],onMark:(alert:CompanyAlert,read:boolean)=>void,onHandle:(alert:CompanyAlert)=>void,onOpen:()=>void}) {
 const {t}=useI18n();
 return <ul className="bell-notes bell-alerts" aria-label={t('bellAlerts')}>{alerts.map(alert=>{
  const {place,reasons,apart,handled}=kinds[alert.kind]; const [said,fix]=reasons[alert.reason]; const mark=t(alert.read?'bellMarkUnread':'bellMarkRead');
  return <li key={alert.id} className={`bell-note${alert.read?'':' is-unread'}`} data-alert={alert.id} data-kind={alert.kind}>
   <span className="bell-note__face bell-note__face--alert" aria-hidden="true"><ShellIcon name="alert"/></span>
   <Link className="bell-note__t" href={place(slug,alert.subject)} onClick={()=>{ onOpen(); if(!alert.read) onMark(alert,true); }}>
    <span className="bell-note__said">{named(t,said,...apart?alert.names:[alert.names.join(', ')])}</span>
    <span className="bell-note__due">{t(fix)}</span>
    <time className="bell-note__at" dateTime={alert.raised_at}>{when(alert.raised_at,t)}</time>
   </Link>
   <button type="button" className="bell-icon-btn" aria-label={mark} title={mark} onClick={()=>onMark(alert,!alert.read)}><ShellIcon name={alert.read?'unread':'check'}/></button>
   {handled&&<div className="bell-note__act"><button type="button" className="btn btn--secondary btn--sm" aria-label={t('bellMarkHandledOf',alert.names[0])} onClick={()=>onHandle(alert)}>{t('bellMarkHandled')}</button></div>}
  </li>;
 })}</ul>;
}
