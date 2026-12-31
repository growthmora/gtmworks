import '../../../../../../plan-run.css';
import Link from '@/lib/link';
import { i18n } from '@/lib/i18n.mjs';
import { drawnFrom } from '@/lib/screen-read';
import { AgentsOlderPage } from '@/app/agents-older';
import { AgentFace } from '@/components/agent-face';
import Page from '@/app/page-frame';
import { RoutineRun } from './routine-run';
import { routineRunScreen } from './screen-read';
import { namedTitle } from '@/lib/bidi';
import { SettingsReadAgain } from '@/app/settings-read-again';

// One run of a Routine (#1825), opened from its row's last result: what the Routine asked, the steps the Agent took and
// the text it ended with, read from the run's Engine session each time the page opens and kept nowhere. The session is
// held to the job the address names before any of it is read, so a session that is no run of that job is not found; so is
// an Agent the reader does not see. A run still going says so and reads again every five seconds (routine-run.tsx), as
// the row's last result does. What it is drawn from is its screen's read (screen-read.ts, #5790), which
// GET /api/screens/routine-run answers too.
export const dynamic='force-dynamic';
export default async function RoutineRunPage({params,searchParams}:{params:Promise<{slug:string,agent:string,session:string}>,searchParams:Promise<{routine?:string}>}) {
 const {slug,agent,session}=await params; const {routine}=await searchParams;
 const {data:{company,canWrite,run,older,earlier}}=drawnFrom(await routineRunScreen({slug,agent,session,routine}));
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
   <RoutineRun initial={run} earlier={earlier} now={new Date().toISOString()} company={company} agent={agent} routine={run.routine} session={session} canWrite={canWrite}/>
  </main>
 </Page>;
}
