import '../../../log.css';
import { Suspense } from 'react';
import { notFound, redirect } from 'next/navigation';
import Link from '@/lib/link';
import { i18n } from '@/lib/i18n.mjs';
import { supabase } from '@/lib/supabase';
import { companyReader, removedHref } from '@/lib/company-reader';
import { mustRead } from '@/lib/read-failed';
import Page from '@/app/page-frame';
import { actionsOfKind, logEmptyNote, parseBefore, parseKind, parseLogPeriod, parseWho, whoValue, type LogRow } from '@/lib/activity-log.mjs';
import type { LiveRoutines } from '@/lib/activity-log-line';
import { logPeople, readKnowledgeEdits, readLogPage } from '@/lib/activity-log-read';
import { readCompanyRoutines } from '@/lib/agent-routines.mjs';
import { readTasksSeen } from '@/lib/company-board.mjs';
import { boardSlugOf } from '@/lib/board-slug.mjs';
import { roleAtLeast } from '@/lib/member-roles.mjs';
import { LogDays, LogFilters } from './log-client';
import { LogEntry } from './entries';
import { PageIcon } from './icons';
import { LogEmpty, LogLoading } from './parts';
import { counted } from '@/lib/i18n.mjs';
import { compareNames } from '@/lib/arabic-search.mjs';

// The Company's Activity log (#11, design-reference: renderLogPage): every change, newest first, filtered by who did it,
// by the kind of act and by the period it happened in (#3370), every choice kept in the address. Read with the signed-in
// person's session, so the database shows only their own Company's rows. The page and its head are drawn first, and the
// filters and rows follow with their loading frame in their place (#3385), as Numbers does (#172).
/** Choices of the Who list, by name. */
const byLabel=<T extends {label:string},>(options:T[])=>[...options].sort((a,b)=>compareNames(a.label,b.label));

export default async function ActivityLogPage({params,searchParams}:{params:Promise<{slug:string}>,searchParams:Promise<{who?:string,before?:string,kind?:string,period?:string,from?:string,to?:string,tz?:string}>}) {
 const {t}=i18n(); const {slug}=await params; const query=await searchParams;
 const db=await supabase(); const reader=await companyReader(slug);
 // Signing in comes back to the same filters.
 const filters=new URLSearchParams(Object.entries(query).filter((entry):entry is [string,string]=>typeof entry[1]==='string'));
 if(!reader) redirect(`/sign-in?next=${encodeURIComponent(`/c/${slug}/log${filters.size?`?${filters}`:''}`)}`);
 const {user,company,role}=reader;
 if(reader.removed) redirect(removedHref(reader.removed));
 if(!company) notFound();
 const who=parseWho(query.who); const before=parseBefore(query.before);
 const kind=parseKind(query.kind); const span=parseLogPeriod(query);
 return <Page title={t('activityLog')} holds={{scrolls:true}}>
  <main className="log-page">
   <div className="lgp">
    <Suspense fallback={<LogLoading t={t}/>}>
     <LogBody db={db} slug={slug} company={company.id} me={user.id} role={role} who={who} before={before} kind={kind} span={span} t={t}/>
    </Suspense>
   </div>
  </main>
 </Page>;
}

type Db=Awaited<ReturnType<typeof supabase>>;
type I18n=import('@/lib/i18n.mjs').I18n;
async function LogBody({db,slug,company:companyId,me,role,who,before,kind,span,t}:{db:Db,slug:string,company:string,me:string,role:string,who:ReturnType<typeof parseWho>,before:ReturnType<typeof parseBefore>,kind:string,span:ReturnType<typeof parseLogPeriod>,t:I18n['t']}) {
 const spanFilter=span.key==='all'?{}:{from:span.from,to:span.to};
 const [{error,entries:rows,count:n,total,older,next:olderCursor},people]=await Promise.all([
  readLogPage(db,companyId,who,before,{...spanFilter,actions:actionsOfKind(kind)}),
  logPeople(db,companyId),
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
 const [routinesRead,tasks]=await Promise.all([named?Promise.race([readCompanyRoutines(db,{company:companyId}).catch(()=>null),
   new Promise<null>(resolve=>setTimeout(()=>resolve(null),engineWait))]):null,
  boards.length?readTasksSeen(db,{company:companyId,me,boards,wait:engineWait}).catch(()=>undefined):undefined]);
 const routineAgents=routinesRead?.state==='found'?routinesRead.agents:null;
 const routines: LiveRoutines|undefined=routineAgents
  ?new Map(routineAgents.filter(agent=>agent.routines).map(agent=>[agent.agent,new Set((agent.routines??[]).map(routine=>routine.id))])):undefined;
 // A knowledge edit's old and new text are shown only to a reader who may read the Company knowledge (#3996): an active
 // Contributor, Manager or Owner. A row with no kept text is an older edit, and says so; a failed read keeps silent.
 const canReadKnowledge=roleAtLeast(role,'contributor');
 const edits=canReadKnowledge?await readKnowledgeEdits(db,companyId,rows):null;
 const entries=canReadKnowledge&&edits?rows.map(row=>{
  if(row.action!=='company_knowledge_changed') return row;
  const kept=typeof row.source_id==='number'?edits.get(row.source_id):undefined;
  return {...row,knowledge:kept??'older' as const};
 }):rows;
 const live=people.members.filter(member=>!member.removed_at);
 const peopleOptions=byLabel(live.map(member=>({value:`p:${member.person_id}`,label:member.people?.name||t('logSomeone')})));
 // Those who left did what the log says of them, so it is filtered by them too, apart from the Members of now.
 const now=new Set(live.map(member=>member.person_id));
 const formerOptions=[...new Map(people.members.filter(member=>!now.has(member.person_id)).map(member=>[member.person_id,{value:`p:${member.person_id}`,label:member.people?.name||t('logSomeone')}])).values()];
 const agentOptions=byLabel(people.agents.map(agent=>({value:`a:${agent.id}`,label:agent.name})));
 // Everything about each Agent, what anyone did to it too (#3284), as its details panel lists it and opens here.
 const aboutOptions=byLabel(people.agents.map(agent=>({value:`t:${agent.id}`,label:t('logAboutAgent',agent.name)})));
 const filter=whoValue(who);
 // Every filter stays in the address, on an older page as on the newest (#3370).
 const filterState={who:filter,kind,period:span.key,from:span.key==='range'?span.fromDay:undefined,to:span.key==='range'?span.toDay:undefined,zone:span.key==='all'?undefined:span.zone};
 const pageLink=(cursor:string|null)=>{ const next=new URLSearchParams(); if(filter!=='all') next.set('who',filter); if(kind!=='all') next.set('kind',kind);
  if(span.key==='range'){next.set('from',span.fromDay);next.set('to',span.toDay);next.set('tz',span.zone);} else if(span.key!=='all'){next.set('period',span.key);next.set('tz',span.zone);}
  if(cursor) next.set('before',cursor); return `/c/${slug}/log${next.size?`?${next}`:''}`; };
 return <>
  <LogFilters slug={slug} filters={filterState} people={peopleOptions} former={formerOptions} agents={agentOptions} about={aboutOptions} count={n}/>
  <div className="lgp-body">
   {entries.length?<LogDays items={entries.map(row=>({id:row.id,at:row.created_at,node:<LogEntry row={row as LogRow} people={people} me={me} t={t} slug={slug} role={role} routines={routines} tasks={tasks}/>}))}/>
    :<LogEmpty t={t} slug={slug} note={logEmptyNote({companyRows:total})}/>}
   {(older||before)&&<nav className="lg-pages" aria-label={t('logPages')}>
    <p className="lg-more">{before?t(...counted('logShowingOlder',entries.length)):t('logShowing',entries.length)}</p>
    {before&&<Link className="btn btn--secondary btn--sm" href={pageLink(null)}>{t('logNewest')}</Link>}
    {older&&<Link className="btn btn--secondary btn--sm lg-older" rel="next" href={pageLink(olderCursor)}>{t('logOlder')}</Link>}
   </nav>}
   <p className="lg-forever"><PageIcon name="lock"/><span>{t('logForever')}</span></p>
  </div>
 </>;
}
