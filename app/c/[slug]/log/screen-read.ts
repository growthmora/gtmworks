import { i18n } from '@/lib/i18n.mjs';
import { supabase } from '@/lib/supabase';
import { mustRead } from '@/lib/read-failed';
import { actionsOfKind, outsideKind, parseBefore, parseKind, parseLogPeriod, parseWho, whoValue } from '@/lib/activity-log.mjs';
import { entryOf, logPeople, readKnowledgeEdits, readLogPage, type LiveRoutines } from '@/lib/activity-log-read';
import type { LogEntryData } from '@/lib/log-entry';
import { outwardBefore, readOutward } from '@/lib/log-outside';
import type { OutwardEntry } from '@/lib/log-outside-entry';
import { readCompanyRoutines } from '@/lib/agent-routines.mjs';
import { readTasksSeen } from '@/lib/company-board.mjs';
import { boardSlugOf } from '@/lib/board-slug.mjs';
import { roleAtLeast } from '@/lib/member-roles.mjs';
import type { ScreenInParts } from '@/lib/screen-read';
import { screenReader } from '@/lib/screen-reader';
import type { LogFilterState } from './log-client';

type Named={id:string,name:string|null};
export type LogHead={role:string,
 /** The filters in force; the zone while a period is chosen, and the two days of a chosen range alone. */
 filter:LogFilterState,
 /** Whether the address names a place below the newest rows. */
 below:boolean};
export type LogRest={
 entries:LogEntryData[],
 /** Under the filter of what Agents changed outside, those lines in place of the rows (#5939), or that the Engine did not answer. */
 outside?:{state:'read'|'unread',entries:OutwardEntry[]},
 /** How many rows match the filters, and how many the Company's whole log has. */
 count:number,total:number|null,
 /** The place the older rows start at; null when these are the oldest. */
 next:string|null,
 /** Whom the log is filtered by: the Members of now, those who left, the Agents. A name not known is null. */
 people:Named[],former:Named[],agents:{id:string,name:string}[],
};

/** All that the Activity log is drawn from, with the values of its address. */
export async function logScreen({slug,asked}:{slug:string,asked:Record<string,string|undefined>}):Promise<ScreenInParts<LogHead,LogRest>> {
 // Signing in comes back to the same filters.
 const filters=new URLSearchParams(Object.entries(asked).filter((entry):entry is [string,string]=>typeof entry[1]==='string'));
 const [db,{reader,ends}]=await Promise.all([supabase(),screenReader(slug,`/c/${slug}/log${filters.size?`?${filters}`:''}`)]);
 if(ends) return ends;
 const {user,company,role}=reader;
 const who=parseWho(asked.who), kind=parseKind(asked.kind), span=parseLogPeriod(asked);
 const before=kind===outsideKind?null:parseBefore(asked.before), older=kind===outsideKind?outwardBefore(asked.before):null;
 const filter:LogFilterState={who:whoValue(who),kind,period:span.key,...(span.key==='range'?{from:span.fromDay,to:span.toDay}:{}),...(span.key==='all'?{}:{zone:span.zone})};
 return {kind:'screen',person:user.id,data:{role,filter,below:!!before||older!==null},
  rest:kind===outsideKind?outsideRest({db,company:company.id,me:user.id,slug,role,who,before:older,span}):logRest({db,company:company.id,me:user.id,role,who,before,kind,span})};
}

const filteredBy=(people:Awaited<ReturnType<typeof logPeople>>):Pick<LogRest,'people'|'former'|'agents'>=>{
 const nameOf=(member:typeof people.members[number]):Named=>({id:member.person_id,name:member.people?.name||null});
 const live=people.members.filter(member=>!member.removed_at), now=new Set(live.map(member=>member.person_id));
 // Those who left did what the log says of them, so it is filtered by them too, apart from the Members of now.
 const former=[...new Map(people.members.filter(member=>!now.has(member.person_id)).map(member=>[member.person_id,nameOf(member)])).values()];
 return {people:live.map(nameOf),former,agents:people.agents.map(({id,name})=>({id,name}))};
};

async function outsideRest({db,company,...asked}:{db:Awaited<ReturnType<typeof supabase>>}&Omit<Parameters<typeof readOutward>[1],'people'>):Promise<LogRest> {
 const people=await logPeople(db,company);
 const {state,entries,count,total,next}=await readOutward(db,{company,...asked,people});
 return {entries:[],outside:{state,entries},count,total,next,...filteredBy(people)};
}

async function logRest({db,company,me,role,who,before,kind,span}:{db:Awaited<ReturnType<typeof supabase>>,company:string,me:string,role:string,who:ReturnType<typeof parseWho>,before:ReturnType<typeof parseBefore>,kind:string,span:ReturnType<typeof parseLogPeriod>}):Promise<LogRest> {
 const [{error,entries:rows,count,total,next},people]=await Promise.all([
  readLogPage(db,company,who,before,{...(span.key==='all'?{}:{from:span.from,to:span.to}),actions:actionsOfKind(kind)}),
  logPeople(db,company),
 ]);
 // A log that could not be read is the error page with Try again, never one with nothing in it.
 mustRead({data:null,error},'the Activity log');
 // A Routine's line opens the Routine the Engine holds for its Agent (#3384): its ids are read once, and only when the
 // page names a Routine. An Engine that does not answer leaves every link the row already carries, and it may not hold
 // the log for longer than `engineWait`: a link is no reason to wait on the Engine. The boards of the Tasks the page names
 // are read beside it, the same way (#5283); a deleted Task's line opens nothing, so its board is not read for it.
 const named=rows.some(row=>row.subject==='agent'&&typeof row.details?.routine_id==='string');
 const boards=[...new Set(rows.filter(row=>row.action!=='task_deleted').map(row=>boardSlugOf(row.details?.board)).filter(board=>board!==null))];
 const engineWait=2000;
 const [routinesRead,tasks]=await Promise.all([named?Promise.race([readCompanyRoutines(db,{company}).catch(()=>null),
   new Promise<null>(resolve=>setTimeout(()=>resolve(null),engineWait))]):null,
  boards.length?readTasksSeen(db,{company,me,boards,wait:engineWait}).catch(()=>undefined):undefined]);
 const routineAgents=routinesRead?.state==='found'?routinesRead.agents:null;
 const routines: LiveRoutines|undefined=routineAgents
  ?new Map(routineAgents.filter(agent=>agent.routines).map(agent=>[agent.agent,new Set((agent.routines??[]).map(routine=>routine.id))])):undefined;
 // A knowledge edit's old and new text are shown only to a reader who may read the Company knowledge (#3996): an active
 // Contributor, Manager or Owner. A row with no kept text is an older edit, and says so; a failed read keeps silent.
 const edits=roleAtLeast(role,'contributor')?await readKnowledgeEdits(db,company,rows):null;
 const {t}=i18n();
 const entries=rows.map(row=>entryOf(edits&&row.action==='company_knowledge_changed'
  ?{...row,knowledge:(typeof row.source_id==='number'?edits.get(row.source_id):undefined)??'older'}:row,people,t,routines,tasks));
 return {entries,count,total,next,...filteredBy(people)};
}
