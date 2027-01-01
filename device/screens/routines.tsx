import type { RoutineRunScreen } from '@/app/c/[slug]/routines/[agent]/runs/[session]/screen-read';
import { apart } from '../apart';
import type { Draws, Given } from '../screens';

const useCode=apart(['routine-run'],()=>import('@/app/c/[slug]/routines/[agent]/runs/[session]/screen'));
/** A run is read afresh each time it opens, so its time is the page's (app/c/[slug]/routines/[agent]/runs/[session]/routine-run.tsx). */
function RoutineRun({slug,params,data}:Given) { const {RoutineRunView}=useCode(); return <RoutineRunView slug={slug} agent={params.agent} session={params.session} data={data as RoutineRunScreen}/>; }
export const routines:Draws<'routines'>={'routine-run':RoutineRun};
