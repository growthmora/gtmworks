import '../../../log.css';
import '../../../numbers.css';
import { Suspense } from 'react';
import { notFound, redirect } from 'next/navigation';
import { getI18n } from '@/lib/i18n-server';
import { supabase } from '@/lib/supabase';
import { companyReader } from '@/lib/company-reader';
import Page from '@/app/page-frame';
import { approvalQueue } from '@/lib/approval-queue';
import { localeFor } from '@/lib/i18n.mjs';
import { feedSince, parsePeriod, readNumbers } from '@/lib/numbers.mjs';
import type { LogRow } from '@/lib/activity-log.mjs';
import { FeedWhen } from '../log/log-client';
import { FeedText, WhoFace } from '../log/entries';
import { logColumns, logPeople, whoOf } from '@/lib/activity-log-read';
import { SystemMark } from '../log/icons';
import { AgentFace } from '@/components/agent-face';
import { NoApp, NumbersFigures, NumbersHead, WaitingRow } from './parts';
import { DashPlace, NumbersPlaceholder } from './numbers-client';
import { AgentsFigures, AgentsWeek, WaitingPanel } from './numbers-board';
import { roleAtLeast } from '@/lib/member-roles.mjs';
import { PersonFace } from '@/app/person-face';
import { pageReadAt, visibleSections } from '@/lib/settings-overlay.mjs';

// The Numbers page (#35, design-reference: renderDashboard). The four figures, the leads chart and the channel table
// are read only from the Company's connected apps. "The Agents' work" (#3369) is the Agents' own: the Tasks they finished
// and stopped on from the board's read, and Conversations, tokens and the Engine's estimated cost from Settings' Usage
// read, with the link there. "Waiting on you" lists the reader's rows and the Cards of the Engine's
// board that wait on them; "What the agents did this week" lists the Tasks an Agent finished or stopped on that week on
// the board, the Routines that ran that week in the Engine (#3402) and an Agent's own acts in the log (#3284): the board's
// and the Routines' are read in the browser (numbers-board.tsx), as the
// sidebar's count and Waiting on you read them. The app figures are read through readNumbers (lib/numbers.mjs), which
// reads no connected app yet (#3384), so the empty state says no app reports figures here and never that none is
// connected.
// The page, its title and its period switch are drawn first; the figures follow, with the reference's placeholder in
// their place until they arrive (#172).

export default async function NumbersPage({params,searchParams}:{params:Promise<{slug:string}>,searchParams:Promise<{period?:string}>}) {
 const {t,language}=await getI18n(); const {slug}=await params; const period=parsePeriod((await searchParams).period);
 const db=await supabase(); const reader=await companyReader(slug);
 if(!reader) redirect(`/sign-in?next=${encodeURIComponent(`/c/${slug}/numbers${period==='30'?'?period=30':''}`)}`);
 const {user,company,role}=reader;
 if(!company) notFound();
 // Read beside the figures, which list it; the sidebar counts the same read (app/c/[slug]/layout.tsx).
 const queue=approvalQueue(db,company.id,user.id,role);
 return <Page title={t('numbers')}>
  <main className="numbers-page">
   <div className="dash">
    <DashPlace/>
    <NumbersHead t={t} slug={slug} period={period}/>
    <Suspense key={period} fallback={<NumbersPlaceholder/>}>
     <Figures db={db} company={company.id} slug={slug} period={period} writer={roleAtLeast(role,'contributor')} role={role} queue={queue} t={t} language={language}/>
    </Suspense>
   </div>
  </main>
 </Page>;
}

type Db=Awaited<ReturnType<typeof supabase>>;
type I18n=Awaited<ReturnType<typeof getI18n>>;
async function Figures({db,company,slug,period,writer,role,queue,t,language}:{db:Db,company:string,slug:string,period:'7'|'30',writer:boolean,role:string,queue:ReturnType<typeof approvalQueue>,t:I18n['t'],language:I18n['language']}) {
 const [{data:agentRows},{connected,tiles},{items}]=await Promise.all([
  db.from('company_log').select(logColumns).eq('company_id',company).eq('actor_kind','agent').gte('created_at',feedSince()).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(6),
  readNumbers({company,period}),
  queue,
 ]);
 const feed=(agentRows||[]) as LogRow[];
 const people=await logPeople(db,company);
 const locale=localeFor(language);
 const noApp=<NoApp t={t} slug={slug} apps={visibleSections(role).some(([key])=>key==='apps')}/>;
 const waitFace=(item:typeof items[number])=>{
  // A permission request (#165) is its Agent's, so it shows the Agent's face (design-reference: renderDashboard's face(w.agent)).
  if(item.agent) return <span className="lg-face" aria-hidden="true"><AgentFace agent={item.agent.id} size={28}/></span>;
  if(item.asked_by) return <PersonFace name={item.asked_by} className="lg-av"/>;
  return <SystemMark/>;
 };
 return <div className="dash__inner">
  <NumbersFigures t={t} language={language} locale={locale} period={period} connected={connected} tiles={tiles}/>
  {/* The Agents' own figures for the period (#3369): from the board's read and Settings' Usage read, for the Roles that
      may open Usage. */}
  <AgentsFigures company={company} slug={slug} period={period} canUsage={roleAtLeast(role,'manager')}/>
  <div className="dash-row">
   <section className="panel" aria-labelledby="h-chart"><div className="panel__h"><h2 id="h-chart">{t('numbersLeadsPerDay')}</h2></div>
    <div className="chart-empty">{noApp}</div></section>
   <WaitingPanel company={company} slug={slug} writer={writer} count={items.length}>{items.map(item=><WaitingRow key={`${item.kind}:${item.id}`} t={t} slug={slug} writer={writer} item={item} face={waitFace(item)}/>)}</WaitingPanel>
  </div>
  <div className="dash-row">
   <section className="panel" aria-labelledby="h-chan"><div className="panel__h"><h2 id="h-chan">{t('numbersByChannel')}</h2></div>
    {/* No app reports a channel yet (#30), so no table is drawn: its seven columns would be wider than a phone and cut the
        empty state across them (#3284). The table arrives with the first app. */}
    {noApp}</section>
   <AgentsWeek company={company} slug={slug} role={role} asked={pageReadAt()} logged={feed.map(row=>({id:row.id,at:row.created_at,node:<><WhoFace who={whoOf(row,people,t)}/><div className="feed__body"><span className="feed__t"><FeedText row={row} people={people} t={t} language={language} slug={slug} role={role}/></span><FeedWhen value={row.created_at}/></div></>}))}/>
  </div>
 </div>;
}
