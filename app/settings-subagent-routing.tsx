'use client';
import { readOrder } from '@/lib/read-order';
import { withinLimit } from '@/lib/within-limit';
import { useEffect, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { SettingRow } from './settings-models-rows';
import { TryAgain } from './try-again';

// Settings › Providers: where sub-tasks go (#3707 closing slice; design-reference-layout/app/settings-engine.js "Send
// sub-tasks to"; docs/engine-probes/models.md M6). The Engine's own delegation routing for the Company's main Agent
// profile, read-only: the backend in use and every backend the Engine registered. Routing a sub-agent to another model
// or Agent profile is held by ADR 0076: the pinned Engine ships only its default backend.
type Backend={name:string,label:string,description:string,available:boolean,reason:string};
type Read={state:'reading'|'found'|'failed',configured:string,blockedReason:string|null,backends:Backend[]};

export function SubagentRouting({company}:{company:string}) {
 const {t}=useI18n();
 const [read,setRead]=useState<Read>({state:'reading',configured:'',blockedReason:null,backends:[]}); const [reads]=useState(readOrder); const [tries,setTries]=useState(0);
 // A read never answered is over at its limit, and the row says it could not be read (lib/within-limit.ts, #5060).
 useEffect(()=>reads.ask(asked=>withinLimit(asked,signal=>fetch(`/api/subagent-routing?company=${encodeURIComponent(company)}`,{cache:'no-store',signal})
   .then(async response=>{ const body=await response.json().catch(()=>({})) as {configured?:string,blockedReason?:string|null,backends?:Backend[]};
    if(!response.ok||!Array.isArray(body.backends)) return null;
    return {state:'found' as const,configured:body.configured??'default',blockedReason:body.blockedReason??null,backends:body.backends}; })),
  setRead,{failed:()=>setRead({state:'failed',configured:'',blockedReason:null,backends:[]})}),[company,reads,tries]);
 const chosen=read.backends.find(backend=>backend.name===read.configured);
 return <SettingRow id="md-routing" title={t('settingsSubagentRouting')} value={read.state==='found'?chosen?.label??read.configured:read.state==='failed'?t('settingsSubagentRoutingUnread'):'—'}>
  {read.state==='found'?<ul className="panel-card" aria-label={t('settingsSubagentRoutingList')}>
   {read.backends.map(backend=><li key={backend.name} className="panel-row">
    <span className="panel-row__text"><span className="panel-row__t"><bdi>{backend.label}</bdi></span>
     {backend.description&&<span className="panel-row__d">{backend.description}</span>}
     {backend.reason&&<span className="panel-row__d">{backend.reason}</span>}</span>
    <span className="panel-row__meta">{backend.available?t('settingsSubagentBackendAvailable'):t('settingsSubagentBackendUnavailable')}</span>
   </li>)}
  </ul>:read.state==='failed'?<div className="panel-card"><p className="panel-empty" role="alert"><span>{t('settingsSubagentRoutingUnread')}</span> <TryAgain again={()=>setTries(count=>count+1)}/></p></div>:null}
  <p className="set-hint">{t('settingsSubagentRoutingHeld')}</p>
 </SettingRow>;
}
