'use client';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { usageMoney } from '@/lib/settings-sections.mjs';
import { agentPageHref } from '@/lib/agent-page.mjs';
import type { ProfileUsage } from '@/lib/engine/sessions.mjs';
import { partUrl, useSettingsPart } from './settings-part-read';
import { AgentsOlder } from './agents-older';
import { useState } from 'react';
import { usePart } from './agent-details-parts';
import { readRoutinesOf, type RoutinesRead } from './agent-routines-read';
import { CauseFix, routineCauseKey } from './run-cause';
import { TryAgain } from './try-again';

// One Agent's own usage on its page (#3996), read live from its Engine profile by the reader's session (agentUsage part):
// an Agent hidden from the reader reads nothing (lib/company-apps.mjs readAgentUsage). The route is the same Settings
// part read, so a hidden Agent has no row and a slow Engine never holds up the page.
type UsageAnswer={state:string,usage:ProfileUsage|null};
export function AgentUsagePart({company,agent,asked=0}:{company:string,agent:string,asked?:number}) {
 const {t,locale}=useI18n(); const [updated,setUpdated]=useState(0);
 const read=useSettingsPart<UsageAnswer>(partUrl(company,'agentUsage',{agent,period:'30'}),asked+updated,data=>data?.state==='found');
 const usage=read.data?.state==='found'&&read.data.usage?.state==='found'?read.data.usage:null;
 const count=(value:number)=>new Intl.NumberFormat(locale).format(value);
 const figure=(name:string,label:string,value:number|null,shown:string)=>{
  return <div className="agent-use__figure" data-figure={name} key={name}><dt>{label}</dt>
   <dd className={value===null?'num agent-use__none':'num'} aria-label={value===null?t('unavailable'):undefined}>{value===null?t('unavailable'):shown}</dd></div>;
 };
 // While it is read the section is the busy region and says so in words, as the Files tab does (#4011): the drawn lines are
 // a picture, never a placeholder standing for the page. The loading and unread words share one status region (#4149).
 const reading=!usage&&read.state==='reading';
 const status=!usage?(reading?t('agentUsageLoading'):t('agentUsageUnread')):'';
 return <section className="dp-sec agent-use" aria-labelledby="dp-use-h" aria-busy={reading||undefined}>
  <h3 className="dp-label" id="dp-use-h"><span>{t('agentUsage')} <span className="muted">{t('agentUsagePeriod',30)}</span></span></h3>
  <div className={status&&!reading?'panel-card':'sr-only'} role="status">{status&&(reading?<span>{status}</span>:<p className="panel-empty"><span>{status}</span> <TryAgain again={read.again} asking={read.asking}/></p>)}</div>
  {reading&&<div className="panel-card sk-hold" aria-hidden="true"><div className="agent-use__sk sk sk-line"/></div>}
  {usage&&<div className="panel-card"><dl className="agent-use__figures">
    {figure('tokens',t('usageTokens'),usage.input===null||usage.output===null?null:usage.input+usage.output,count(usage.input+usage.output))}
    {figure('apiCalls',t('usageApiCalls'),usage.apiCalls,usage.apiCalls===null?t('unavailable'):count(usage.apiCalls))}
    {figure('cost',t('usageCost'),usage.cost,usage.cost===null?t('unavailable'):usageMoney(usage.cost,locale))}
    {figure('sessions',t('usageSessions'),usage.sessions,count(usage.sessions))}
   </dl>{usage.older&&<p className="panel-empty"><AgentsOlder company={company} onUpdated={()=>setUpdated(count=>count+1)}/></p>}</div>}
 </section>;
}

const routinesOf=(read:unknown)=>Array.isArray(read)?read as Exclude<RoutinesRead,string>:null;
// "Needs your attention" on an Agent's page (#3996): each of its Routines whose last run failed, read from the Engine
// when the page is drawn, as Hermes Desktop's Agent overview says it. An Agent hidden from the reader has no Routines
// from the route, so nothing shows.
export function AgentNeeds({company,agent,slug}:{company:string,agent:string,slug:string}) {
 const {t,locale}=useI18n();
 const [read]=usePart(`/api/agent-routines?company=${encodeURIComponent(company)}&agent=${encodeURIComponent(agent)}`,routinesOf,{shared:()=>readRoutinesOf(company,agent)});
 if(read.state!=='found') return null;
 const failed=read.value.filter(routine=>routine.lastStatus==='failed');
 const unsent=read.value.filter(routine=>routine.lastStatus==='unsent');
 if(!failed.length&&!unsent.length) return null;
 const list=(of:typeof failed)=>new Intl.ListFormat(locale,{type:'unit'}).format(of.map(routine=>routine.name||routine.prompt));
 const open=<Link className="link-btn" href={agentPageHref(slug,agent,'routines')}>{t('agentRoutineOpen')}</Link>;
 // Why, when the model provider refused every one of them the same way (#5382).
 const cause=failed.every(routine=>routine.lastCause===failed[0]?.lastCause)?failed[0]?.lastCause:null;
 // One whose run finished and whose result could not be sent did not fail: it is said apart.
 return <>{failed.length>0&&<p className="ag-attn" role="status" data-routine-failed=""><span>{t('agentRoutineFailed',list(failed))}{cause&&<> {t(routineCauseKey[cause])}<CauseFix cause={cause}/></>}</span> {open}</p>}
  {unsent.length>0&&<p className="ag-attn" role="status" data-routine-unsent=""><span>{t('agentRoutineUnsent',list(unsent))}</span> {open}</p>}</>;
}
