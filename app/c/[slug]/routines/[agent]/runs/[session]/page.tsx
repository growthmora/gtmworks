import '../../../../../../plan-run.css';
import { notFound, redirect } from 'next/navigation';
import Link from '@/lib/link';
import { i18n } from '@/lib/i18n.mjs';
import { supabase } from '@/lib/supabase';
import { companyReader, removedHref } from '@/lib/company-reader';
import { AgentsOlderPage } from '@/app/agents-older';
import { readRoutineRun, readRoutineRuns } from '@/lib/agent-routines.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { AgentFace } from '@/components/agent-face';
import Page from '@/app/page-frame';
import { RoutineRun } from './routine-run';
import { namedTitle } from '@/lib/bidi';

// One run of a Routine (#1825), opened from its row's last result: what the Routine asked, the steps the Agent took and
// the text it ended with, read from the run's Engine session each time the page opens and kept nowhere. The session is
// held to the job the address names before any of it is read, so a session that is no run of that job is not found; so is
// an Agent the reader does not see. A run still going says so and reads again every five seconds (routine-run.tsx), as
// the row's last result does.
export const dynamic='force-dynamic';
export default async function RoutineRunPage({params,searchParams}:{params:Promise<{slug:string,agent:string,session:string}>,searchParams:Promise<{routine?:string}>}) {
 const {slug,agent,session}=await params; const {routine}=await searchParams;
 const reader=await companyReader(slug);
 if(!reader) redirect(`/sign-in?next=${encodeURIComponent(`/c/${slug}/routines/${agent}/runs/${session}${routine?`?routine=${routine}`:''}`)}`);
 if(reader.removed) redirect(removedHref(reader.removed));
 if(!reader.company||!isUuid(agent)) notFound();
 const db=await supabase();
 const read=await readRoutineRun(db,{company:reader.company.id,agent,session,routine});
 // A run that is not one of the Agent's own, or an Agent the reader is not shown, is no page of theirs.
 if(read.state==='missing'||read.state==='invalid') notFound();
 const {t}=i18n();
 const back=`/c/${slug}/settings?section=routines`;
 if(read.state!=='found') return <Page title={t('settingsRoutines')}><main className="plan-run">
  {read.state==='older'?<p className="plan-run-note"><AgentsOlderPage company={reader.company.id}/></p>:<p className="plan-run-note" role="status">{t('routineRunUnread')}</p>}
  <p><Link className="btn btn--secondary" href={back}>{t('routineRunBack')}</Link></p>
 </main></Page>;
 const run=read.run;
 const history=await readRoutineRuns(db,{company:reader.company.id,agent,routine:run.routine});
 // A history that could not be read says so.
 const earlier=history.state==='found'?{runs:history.runs,next:history.next}:history.state==='missing'||history.state==='invalid'?{runs:[],next:null}:null;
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
   <RoutineRun initial={run} earlier={earlier} now={new Date().toISOString()} company={reader.company.id} agent={agent} routine={run.routine} session={session} canWrite={reader.canWrite}/>
  </main>
 </Page>;
}
