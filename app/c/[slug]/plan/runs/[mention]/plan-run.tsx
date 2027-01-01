'use client';
import '@/app/plan-run.css';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { commentPath } from '@/addons/plan-board/public/page/note-path.js';
import { AgentFace } from '@/components/agent-face';
import { namedTitle } from '@/lib/bidi';
import { SettingsReadAgain } from '@/app/settings-read-again';
import type { PlanRunScreen } from './screen-read';

/** What the Agent mentioned in a Plan card's comment did (#1384), from the screen's read. */
export function PlanRun({slug,run:{agent,asked,state,comment,steps}}:{slug:string,run:PlanRunScreen}) {
 const {t}=useI18n();
 return <main className="plan-run">
  <header className="plan-run-head">
   <AgentFace agent={agent.id} size={40}/>
   <div>
    <h1 className="page-title">{namedTitle(t,'planRunTitle',agent.name)}</h1>
    <p className="page-sub"><bdi>{asked?t('planRunAskedBy',asked.name??t('logSomeone')):t('planRunAskedByRule')}</bdi> · <span className={`plan-run-state ${state}`}>{t(`planRunState_${state}`)}</span></p>
   </div>
   <Link className="btn btn--secondary" href={`/c/${slug}/plan/${commentPath(comment.card,comment.id)}`}>{t('planRunBack')}</Link>
  </header>
  {steps===null?<p className="plan-run-note" role="status"><span>{t('planRunUnread')}</span> <SettingsReadAgain/></p>
   :!steps.length?<p className="plan-run-note">{t(state==='waiting'?'planRunNotStarted':'planRunEmpty')}</p>
   :<ol className="plan-run-steps">{steps.map((step,index)=><li key={index} className={`plan-run-step ${step.kind}`}>
    {step.kind==='tool'?<p><span className="plan-run-tool">{t('planRunTool')}</span> <code dir="ltr">{step.text}</code></p>
     :<><p className="plan-run-who">{step.kind==='asked'?t('planRunAsked'):<bdi>{agent.name}</bdi>}</p><p className="plan-run-text" dir="auto">{step.text}</p></>}
   </li>)}</ol>}
 </main>;
}
