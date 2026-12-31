import { drawnFrom } from '@/lib/screen-read';
import { RoutineRunView } from './screen';
import { routineRunScreen } from './screen-read';

// One run of a Routine (#1825), opened from its row's last result: what the Routine asked, the steps the Agent took and
// the text it ended with, read from the run's Engine session each time the page opens and kept nowhere. The session is
// held to the job the address names before any of it is read, so a session that is no run of that job is not found; so is
// an Agent the reader does not see. A run still going says so and reads again every five seconds (routine-run.tsx), as
// the row's last result does. What it is drawn from is its screen's read (screen-read.ts, #5790), which
// GET /api/screens/routine-run answers too.
export const dynamic='force-dynamic';
export default async function RoutineRunPage({params,searchParams}:{params:Promise<{slug:string,agent:string,session:string}>,searchParams:Promise<{routine?:string}>}) {
 const {slug,agent,session}=await params; const {routine}=await searchParams;
 return <RoutineRunView slug={slug} agent={agent} session={session} {...drawnFrom(await routineRunScreen({slug,agent,session,routine}))} now={new Date().toISOString()}/>;
}
