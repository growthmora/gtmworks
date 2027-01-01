import { supabase } from '@/lib/supabase';
import { readRoutineRun, readRoutineRuns } from '@/lib/agent-routines.mjs';
import type { RoutineRunSummary } from '@/lib/engine.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import type { ScreenRead } from '@/lib/screen-read';
import { screenReader } from '@/lib/screen-reader';
import type { RoutineRunData } from './routine-run';

export type RoutineRunScreen={
 company:string,
 /** Whether the reader may write in a chat, and so ask an Agent about the run. */
 canWrite:boolean,
 /** The run; null when the Engine did not say it, `older` when that is for an Agents' part older than gtmworks. */
 run:RoutineRunData|null,older:boolean,
 /** The Routine's other runs; null when they could not be read. */
 earlier:{runs:RoutineRunSummary[],next:number|null}|null,
};

/** All that a Routine's run is drawn from, with the values of its address. It is the Engine's, read each time and kept nowhere. */
export async function routineRunScreen({slug,agent,session,routine}:{slug:string,agent:string,session:string,routine?:string}):Promise<ScreenRead<RoutineRunScreen>> {
 const {reader,ends}=await screenReader(slug,`/c/${slug}/routines/${agent}/runs/${session}${routine?`?routine=${routine}`:''}`);
 if(ends) return ends;
 if(!isUuid(agent)) return {kind:'missing'};
 const db=await supabase(), company=reader.company.id;
 const read=await readRoutineRun(db,{company,agent,session,routine});
 // A run that is not one of the Agent's own, or an Agent the reader is not shown, is no page of theirs.
 if(read.state==='missing'||read.state==='invalid') return {kind:'missing'};
 const screen=(data:Pick<RoutineRunScreen,'run'|'older'|'earlier'>):ScreenRead<RoutineRunScreen>=>({kind:'screen',person:reader.user.id,data:{company,canWrite:reader.canWrite,...data}});
 if(read.state!=='found') return screen({run:null,older:read.state==='older',earlier:null});
 const history=await readRoutineRuns(db,{company,agent,routine:read.run.routine});
 // A history that could not be read says so.
 const earlier=history.state==='found'?{runs:history.runs,next:history.next}:history.state==='missing'||history.state==='invalid'?{runs:[],next:null}:null;
 return screen({run:read.run,older:false,earlier});
}
