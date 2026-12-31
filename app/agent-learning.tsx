'use client';
import { useState, type ReactNode } from 'react';
import Link from '@/lib/link';
import { useRouter } from 'next/navigation';
import { useI18n } from '@/lib/i18n-client';
import type { AgentLearning, CuratorAction, CuratorView } from '@/lib/agent-learning.d.mts';
import type { LearningStep } from '@/lib/engine.mjs';
import { sayHref } from '@/lib/said-command.mjs';
import { PartUnread, usePart } from './agent-details-parts';
import { send } from './settings-saved';
import { toast } from './toast';
import { whileSaving } from './while-saving';

// What an Agent's Learning tab shows around its Skills (#3707; design-reference-layout/app/agent-memory.js "What it
// learned, and when", "Teach it now", Bundles and "The curator's upkeep"): its learning graph in time order and the curator
// that tidies its Skills, read for every Member who sees the Agent (lib/agent-learning.mjs). The Engine teaches only
// through a chat's commands (/refine, /learn, /bundles), so each teaching button opens a chat with the command written in
// its box for the person to send (lib/said-command.mjs); a Viewer, who writes in no chat, is offered none. A Manager or an
// Administrator pauses, resumes or runs the curator, as /curator in a chat allows them (#3736), each in the Activity log.
type Loaded=Extract<AgentLearning,{state:'found'}>;
const loadedOf=(body:unknown)=>{ const read=body as Partial<Loaded>|null; return read?.state==='found'&&typeof read.own==='boolean'?read as Loaded:null; };
// An Agent on a shared profile is answered with neither, for good; its own profile's are null only while the Engine does not answer (#5356).
const unreadOf=(loaded:Loaded)=>loaded.own?(['journey','curator'] as const).filter(key=>!loaded[key]):[];
const stepWords=(step:LearningStep)=>step.kind==='note'?'learningStepNote':step.kind==='person'?'learningStepPerson'
 :step.by==='agent'?'learningStepMade':step.by==='learn'?'learningStepLearned':'learningStepUsed';
const day=(at:number)=>new Date(at).toLocaleDateString('en-US',{year:'numeric',month:'short',day:'numeric'});
const curatorToasts:Record<CuratorAction,string>={run:'curatorStarted',pause:'curatorPausedToast',resume:'curatorResumedToast'};
const refusalWords=(error:string)=>error==='learningNotAllowed'?'curatorManagersOnly':error==='learningShared'?'learningShared':'curatorFailed';

export function AgentLearning({company,agent,name,chatHref,lastChatHref,writer,manager,children}:{company:string,agent:string,name:string,chatHref:string,lastChatHref:string|null,writer:boolean,manager:boolean,children:ReactNode}) {
 const {t}=useI18n();
 const [read,reread,asking]=usePart(`/api/agent-learning?company=${company}&agent=${agent}`,loadedOf,{unreadOf});
 const loaded=read.state==='found'?read.value:null;
 const unread=read.state==='loading'||loaded&&!loaded.own?<div className="panel-card"><p className="panel-empty">{t(loaded?'learningShared':'learningReading')}</p></div>
  :<PartUnread words={t('learningUnread')} again={reread} asking={asking}/>;
 return <>
  <section className="dp-sec" aria-labelledby="lj-h" aria-busy={read.state==='loading'||undefined}>
   <h3 className="dp-label" id="lj-h"><span>{t('learningJourney')}</span></h3>
   {loaded?.journey?<Journey steps={loaded.journey} name={name}/>:unread}
  </section>
  {writer&&<Teach name={name} chatHref={chatHref} lastChatHref={lastChatHref}/>}
  {children}
  {writer&&<section className="dp-sec" aria-labelledby="lb-h">
   <h3 className="dp-label" id="lb-h"><span>{t('learningBundles')}</span></h3>
   <p className="ag-more"><Link className="btn btn--secondary btn--sm" href={sayHref(chatHref,'bundles')}>{t('learningBundlesList',name)}</Link></p>
  </section>}
  <section className="dp-sec" aria-labelledby="cu-h">
   <h3 className="dp-label" id="cu-h"><span>{t('curator')}</span></h3>
   {loaded?.curator?<Curator company={company} agent={agent} curator={loaded.curator} canChange={manager&&loaded.own} reread={reread}/>:unread}
   {!manager&&<p className="ag-note" id="cu-managers">{t('curatorManagersOnly')}</p>}
  </section>
 </>;
}

function Journey({steps,name}:{steps:LearningStep[],name:string}) {
 const {t}=useI18n();
 if(!steps.length) return <div className="panel-card"><p className="panel-empty">{t('learningJourneyEmpty',name)}</p></div>;
 // Steps of one kind in a row say what they are, and their day, once, over the first of them (#4459).
 const head=(step:LearningStep)=>`${stepWords(step)}|${step.at===null?'':day(step.at)}`;
 return <ol className="ag-journey" aria-labelledby="lj-h">{steps.map((step,at)=><li key={`${step.kind}:${step.id}`} className="ag-journey__i">
  {(at===0||head(steps[at-1])!==head(step))&&<p className="ag-journey__k">{t(stepWords(step))}{step.at!==null&&<> · <time dateTime={new Date(step.at).toISOString()}>{day(step.at)}</time></>}</p>}
  <p className="ag-journey__t" dir="auto">{step.label}{step.pinned&&<> <span className="badge">{t('learningPinned')}</span></>}</p>
 </li>)}</ol>;
}

// /refine reviews the chat it is sent in, so it is offered in the person's last chat with the Agent; /learn makes a
// Skill from what the person names, in a new chat.
function Teach({name,chatHref,lastChatHref}:{name:string,chatHref:string,lastChatHref:string|null}) {
 const {t}=useI18n(); const router=useRouter();
 const [about,setAbout]=useState('');
 return <section className="dp-sec" aria-labelledby="lt-h">
  <h3 className="dp-label" id="lt-h"><span>{t('learningTeach')}</span></h3>
  <div className="panel-card ag-teach">
   <div className="ag-teach__row">
    <span className="panel-row__text"><span className="panel-row__t">{t('learningRefine')}</span>{!lastChatHref&&<span className="panel-row__d">{t('learningRefineNone',name)}</span>}</span>
    {lastChatHref?<Link className="btn btn--secondary btn--sm" href={sayHref(lastChatHref,'refine')}>{t('learningRefineOpen')}</Link>
     :<button type="button" className="btn btn--secondary btn--sm" disabled>{t('learningRefineOpen')}</button>}
   </div>
   <form className="ag-teach__row" onSubmit={event=>{ event.preventDefault(); if(about.trim()) router.push(sayHref(chatHref,'learn',about)); }}>
    <span className="panel-row__text"><label className="panel-row__t" htmlFor="lt-about">{t('learningLearnFrom')}</label></span>
    <span className="ag-teach__ask"><input className="set-input" id="lt-about" dir="auto" maxLength={500} value={about} placeholder={t('learningLearnPlaceholder')} onChange={event=>setAbout(event.target.value)}/>
     <button type="submit" className="btn btn--primary btn--sm" disabled={!about.trim()}>{t('learningLearnMake')}</button></span>
   </form>
  </div>
 </section>;
}

function Curator({company,agent,curator,canChange,reread}:{company:string,agent:string,curator:CuratorView,canChange:boolean,reread:()=>void}) {
 const {t}=useI18n();
 const [busy,setBusy]=useState(false); const [error,setError]=useState('');
 const act=async(action:CuratorAction)=>{
  if(busy) return;
  setBusy(true); setError('');
  const answer=await send('/api/agent-learning',{company,agent,action});
  setBusy(false);
  if(!answer.ok) { setError(t(refusalWords(answer.error))); return; }
  toast(t(curatorToasts[action]));
  reread();
 };
 const every=curator.intervalHours===null?t('learningUnknown'):curator.intervalHours%24===0?t(curator.intervalHours===24?'curatorEveryDaysOne':'curatorEveryDays',String(curator.intervalHours/24)):t(curator.intervalHours===1?'curatorEveryHoursOne':'curatorEveryHours',String(curator.intervalHours));
 const state=!curator.enabled?t('curatorOff'):curator.paused?t('curatorPaused'):t('curatorOn');
 const rows:[string,string][]=[[t('curatorState'),state],[t('curatorRuns'),every],
  [t('curatorLastRun'),curator.lastRunAt&&Number.isFinite(Date.parse(curator.lastRunAt))?day(Date.parse(curator.lastRunAt)):t('curatorNever')],
  [t('curatorArchives'),curator.staleAfterDays!==null&&curator.archiveAfterDays!==null?t(curator.staleAfterDays===1?'curatorArchivesAfterOne':'curatorArchivesAfter',String(curator.staleAfterDays),String(curator.archiveAfterDays)):t('learningUnknown')]];
 return <div className="panel-card" aria-busy={busy||undefined}>
  <dl className="ag-kv">{rows.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
  <div className="ag-teach__row ag-teach__end">
   <button type="button" className="btn btn--secondary btn--sm" disabled={!canChange||!curator.enabled} {...whileSaving(busy)} onClick={()=>act('run')}>{t('curatorRun')}</button>
   <button type="button" className="btn btn--secondary btn--sm" disabled={!canChange||!curator.enabled} {...whileSaving(busy)} onClick={()=>act(curator.paused?'resume':'pause')}>{t(curator.paused?'curatorResume':'curatorPause')}</button>
  </div>
  {error&&<p className="set-err" role="alert">{error}</p>}
 </div>;
}
