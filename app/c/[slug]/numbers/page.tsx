import '../../../log.css';
import '../../../numbers.css';
import { notFound, redirect } from 'next/navigation';
import { i18n } from '@/lib/i18n.mjs';
import { supabase } from '@/lib/supabase';
import { companyReader, removedHref } from '@/lib/company-reader';
import Page from '@/app/page-frame';
import { Arriving } from '@/lib/later';
import { approvalQueue } from '@/lib/approval-queue';
import { feedSince, parsePeriod } from '@/lib/numbers.mjs';
import type { LogRow } from '@/lib/activity-log.mjs';
import { FeedWhen } from '../log/log-client';
import { FeedText, WhoFace } from '../log/entries';
import { whoOf } from '@/lib/activity-log-line';
import { logColumns, logPeople } from '@/lib/activity-log-read';
import { SystemMark } from '../log/icons';
import { AgentFace } from '@/components/agent-face';
import { NoApp, WaitingItems } from './parts';
import { DashPlace, NumbersPlaceholder, PeriodSwitch } from './numbers-client';
import { AgentsFigures, AgentsWeek, WaitingPanel } from './numbers-board';
import { NumbersHead, NumbersTiles } from './tiles';
import { layoutOf, readNumbersLayout } from '@/lib/numbers-tiles.mjs';
import { roleAtLeast } from '@/lib/member-roles.mjs';
import { PersonFace } from '@/app/person-face';
import { pageReadAt, visibleSections } from '@/lib/settings-sections.mjs';

// The Numbers page (#35, design-reference: renderDashboard). The figures and their charts by day and by channel (#4201)
// are read only from the Company's connected apps. "The Agents' work" (#3369) is the Agents' own: the Tasks they finished
// and stopped on from the board's read, and Conversations, tokens and the Engine's estimated cost from Settings' Usage
// read, with the link there. "Waiting on you" lists the reader's rows and the Cards of the Engine's
// board that wait on them; "What the agents did this week" lists the Tasks an Agent finished or stopped on that week on
// the board, the Routines that ran that week in the Engine (#3402) and an Agent's own acts in the log (#3284): the board's
// and the Routines' are read in the browser (numbers-board.tsx), as the
// sidebar's count and Waiting on you read them. The figures are read in the browser from the Company's Meta Ads and Odoo
// apps (tiles.tsx, #4198, #4199, #4200), each a tile the Company puts where it likes (#4202); with neither, the empty state stands in the charts' place and says no app reports
// figures here, never that none is connected (#3384). They are money, so an Administrator and a Manager alone are drawn
// them, and their own routes refuse anyone else.
// The page, its title and its period switch are drawn first; the figures follow, with the reference's placeholder in
// their place until they arrive (#172).

export default async function NumbersPage({params,searchParams}:{params:Promise<{slug:string}>,searchParams:Promise<{period?:string}>}) {
 const {t}=i18n(); const {slug}=await params; const period=parsePeriod((await searchParams).period);
 const db=await supabase(); const reader=await companyReader(slug);
 if(!reader) redirect(`/sign-in?next=${encodeURIComponent(`/c/${slug}/numbers${period==='30'?'?period=30':''}`)}`);
 const {user,company,role}=reader;
 if(reader.removed) redirect(removedHref(reader.removed));
 if(!company) notFound();
 // Read beside the figures, which list it; the sidebar counts the same read (app/c/[slug]/layout.tsx).
 const queue=approvalQueue(db,company.id,user.id,role);
 return <Page title={t('numbers')} holds={{scrolls:true}} actions={<PeriodSwitch slug={slug} period={period}/>}>
  <main className="numbers-page">
   <div className="dash" data-no-head={roleAtLeast(role,'manager')?undefined:true}>
    <DashPlace/>
    <Arriving key={period} meanwhile={<>{roleAtLeast(role,'manager')&&<NumbersHead/>}<NumbersPlaceholder/></>}
     part={figures({db,person:user.id,company:company.id,slug,period,writer:roleAtLeast(role,'contributor'),role,queue,t})}/>
   </div>
  </main>
 </Page>;
}

type Db=Awaited<ReturnType<typeof supabase>>;
type I18n=import('@/lib/i18n.mjs').I18n;
async function figures({db,person,company,slug,period,writer,role,queue,t}:{db:Db,person:string,company:string,slug:string,period:'7'|'30',writer:boolean,role:string,queue:ReturnType<typeof approvalQueue>,t:I18n['t']}) {
 const seesMoney=roleAtLeast(role,'manager');
 const [{data:agentRows,error:logUnread,count:agentLines},{items,available},kept]=await Promise.all([
  db.from('company_log').select(logColumns,{count:'exact'}).eq('company_id',company).eq('actor_kind','agent').gte('created_at',feedSince()).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(500),
  queue,
  // Unread, the first layout is drawn, older than any answer a change is given.
  seesMoney?readNumbersLayout(db,company).then(kept=>kept??{...layoutOf(),revision:-1}):null,
 ]);
 const feed=(agentRows||[]) as LogRow[];
 const people=await logPeople(db,company);
 const waitFace=(item:typeof items[number])=>{
  // A permission request (#165) is its Agent's, so it shows the Agent's face (design-reference: renderDashboard's face(w.agent)).
  if(item.agent) return <span className="lg-face" aria-hidden="true"><AgentFace agent={item.agent.id} size={28}/></span>;
  if(item.asked_by) return <PersonFace name={item.asked_by} className="lg-av"/>;
  return <SystemMark/>;
 };
 const asked=pageReadAt();
 const agents=<>
  {/* The Agents' own figures for the period (#3369): from the board's read and Settings' Usage read, for the Roles that
      may open Usage. */}
  <AgentsFigures company={company} slug={slug} period={period} canUsage={seesMoney} asked={asked}/>
  <div className="dash-row">
   <AgentsWeek company={company} slug={slug} role={role} asked={asked} logUnread={!!logUnread} unlisted={Math.max(0,(agentLines??0)-feed.length)} logged={feed.map(row=>({id:row.id,at:row.created_at,node:<><WhoFace who={whoOf(row,people,t)}/><div className="feed__body"><span className="feed__t"><FeedText row={row} people={people} t={t} slug={slug} role={role}/></span><FeedWhen value={row.created_at}/></div></>}))}/>
   <WaitingPanel company={company} slug={slug} writer={writer} count={items.length} listUnread={!available}><WaitingItems t={t} slug={slug} items={items} face={waitFace}/></WaitingPanel>
  </div>
 </>;
 if(!kept) return <div className="dash__inner">{agents}</div>;
 return <NumbersTiles company={company} person={person} period={period} owner={roleAtLeast(role,'owner')} drawn={kept}
  noApp={<NoApp t={t} slug={slug} apps={visibleSections(role).some(([key])=>key==='apps')}/>}>{agents}</NumbersTiles>;
}
