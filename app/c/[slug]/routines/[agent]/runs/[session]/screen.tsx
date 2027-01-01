import '@/app/plan-run.css';
import Link from '@/lib/link';
import { i18n } from '@/lib/i18n.mjs';
import { namedTitle } from '@/lib/bidi';
import { AgentsOlderPage } from '@/app/agents-older';
import { AgentFace } from '@/components/agent-face';
import Page from '@/app/page-frame';
import { SettingsReadAgain } from '@/app/settings-read-again';
import { RoutineRun } from './routine-run';
import type { RoutineRunScreen } from './screen-read';

/** A Routine's run, by the `agent` and `session` of its address, drawn from its read, by its page and by the Device app
 * (device/screens.tsx). `now` is when the server drew it; the browser takes its own time. */
export function RoutineRunView({slug,agent,session,data:{company,canWrite,run,older,earlier},now}:{slug:string,agent:string,session:string,data:RoutineRunScreen,now?:string}) {
 const {t}=i18n();
 const back=`/c/${slug}/settings?section=routines`;
 if(!run) return <Page title={t('settingsRoutines')}><main className="plan-run">
  {older?<p className="plan-run-note"><AgentsOlderPage company={company}/></p>:<p className="plan-run-note" role="status"><span>{t('routineRunUnread')}</span> <SettingsReadAgain/></p>}
  <p><Link className="btn btn--secondary" href={back}>{t('routineRunBack')}</Link></p>
 </main></Page>;
 const shown=namedTitle(t,'routineRunTitle',run.routineName);
 return <Page title={t('routineRunTitle',run.routineName)} shown={shown}>
  <main className="plan-run">
   <header className="plan-run-head">
    <AgentFace agent={run.agent} size={40}/>
    <div>
     <h1 className="page-title">{shown}</h1>
     <p className="page-sub"><bdi>{run.agentName}</bdi></p>
    </div>
    <Link className="btn btn--secondary" href={back}>{t('routineRunBack')}</Link>
   </header>
   <RoutineRun initial={run} earlier={earlier} now={now} company={company} agent={agent} routine={run.routine} session={session} canWrite={canWrite}/>
  </main>
 </Page>;
}
