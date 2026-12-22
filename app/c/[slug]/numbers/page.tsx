import '../../../log.css';
import '../../../numbers.css';
import '@/app/studio/ui.css';
import '@/app/results/results.css';
import { Suspense } from 'react';
import { notFound, redirect } from 'next/navigation';
import { i18n } from '@/lib/i18n.mjs';
import { supabase } from '@/lib/supabase';
import { companyReader, removedHref } from '@/lib/company-reader';
import Page from '@/app/page-frame';
import { approvalQueue } from '@/lib/approval-queue';
import { feedSince, parsePeriod } from '@/lib/numbers.mjs';
import { sidebarReads } from '@/app/shell';
import { NumbersBoard, type Results } from '@/app/results/numbers';
import { cleanKit } from '@/lib/studio/brand.mjs';
import { cleanContent, placeIn, type Post } from '@/lib/studio/posts.mjs';
import type { LogRow } from '@/lib/activity-log.mjs';
import { FeedWhen } from '../log/log-client';
import { FeedText, WhoFace } from '../log/entries';
import { logColumns, logPeople, whoOf } from '@/lib/activity-log-read';
import { SystemMark } from '../log/icons';
import { AgentFace } from '@/components/agent-face';
import { WaitingRow } from './parts';
import { DashPlace, NumbersPlaceholder } from './numbers-client';
import { AgentsWeek, WaitingPanel } from './numbers-board';
import { roleAtLeast } from '@/lib/member-roles.mjs';
import { PersonFace } from '@/app/person-face';
import { pageReadAt } from '@/lib/settings-sections.mjs';

// The Numbers page (#35; lab): what the marketing brought in, from whoever keeps it here (a person's sheet, a typed day, an
// Agent that reads the account: public.results), drawn by app/results/numbers.tsx. It replaces four figures read only from
// connected apps, which no app ever reported. "The Agents' work" (#3369) stays the Agents' own: the Tasks they finished
// and stopped on from the board's read, and runs, tokens and the Engine's estimated cost from Settings' Usage read.
// "Waiting on you" lists the reader's rows and the Cards of the Engine's board that wait on them; "What the agents did this
// week" lists the Tasks an Agent finished or stopped on that week, the Routines that ran (#3402) and an Agent's own acts in
// the log (#3284). The page's title is drawn first; the figures follow, with a placeholder in their place (#172).

export default async function NumbersPage({params,searchParams}:{params:Promise<{slug:string}>,searchParams:Promise<{period?:string}>}) {
 const {t}=i18n(); const {slug}=await params; const period=parsePeriod((await searchParams).period);
 const db=await supabase(); const reader=await companyReader(slug);
 if(!reader) redirect(`/sign-in?next=${encodeURIComponent(`/c/${slug}/numbers${period==='30'?'':`?period=${period}`}`)}`);
 if(reader.removed) redirect(removedHref(reader.removed));
 if(!reader.company) notFound();
 // Read beside the figures, which list it; the sidebar counts the same read (app/c/[slug]/layout.tsx).
 const queue=approvalQueue(db,reader.company.id,reader.user.id,reader.role);
 return <Page title={t('numbers')}>
  <main className="numbers-page">
   <div className="dash">
    <DashPlace/>
    <Suspense fallback={<NumbersPlaceholder/>}><Figures db={db} reader={{...reader,company:reader.company}} slug={slug} period={period} queue={queue}/></Suspense>
   </div>
  </main>
 </Page>;
}

type Read=NonNullable<Awaited<ReturnType<typeof companyReader>>>;
type Reader=Omit<Read,'company'>&{company:NonNullable<Read['company']>};
async function Figures({db,reader,slug,period,queue}:{db:Awaited<ReturnType<typeof supabase>>,reader:Reader,slug:string,period:'7'|'30'|'90',queue:ReturnType<typeof approvalQueue>}) {
 const {t}=i18n(), {company:{id:company,name},role}=reader, writer=roleAtLeast(role,'contributor');
 const [{data:agentRows},results,brand,posts,[[agents]],{items},people]=await Promise.all([
  db.from('company_log').select(logColumns).eq('company_id',company).eq('actor_kind','agent').gte('created_at',feedSince()).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(500),
  db.rpc('results_read',{c:company,since:null}),db.rpc('brand_read',{c:company}),db.rpc('posts_read',{c:company}),sidebarReads(company),queue,logPeople(db,company),
 ]);
 const feed=(agentRows||[]) as LogRow[], kit=cleanKit((brand.data as {kit?:unknown}|null)?.kit), zone=kit.rhythm.zone||'UTC';
 const waitFace=(item:typeof items[number])=>{
  // A permission request (#165) is its Agent's, so it shows the Agent's face (design-reference: renderDashboard's face(w.agent)).
  if(item.agent) return <span className="lg-face" aria-hidden="true"><AgentFace agent={item.agent.id} size={28}/></span>;
  if(item.asked_by) return <PersonFace name={item.asked_by} className="lg-av"/>;
  return <SystemMark/>;
 };
 return <div className="gw st rs">
  <NumbersBoard period={Number(period) as 7|30|90} first={(results.data as Results|null)??{rows:[],goals:{},currency:'',keeps:[]}} posts={((posts.data as {posts:Post[]|null}|null)?.posts??[]).filter(post=>post.status==='published').map(post=>({...post,content:cleanContent(post.content)}))}
   place={{company,slug,name,kit,zone,today:placeIn(pageReadAt(),zone).day,canWrite:reader.canWrite,manage:reader.manage,people:reader.faces.map(({id,name})=>({id,name})),agents:agents.map(({id,name,is_default})=>({id,name,main:!!is_default}))}}>
   <div className="dash-row">
    <AgentsWeek company={company} slug={slug} role={role} asked={pageReadAt()} logged={feed.map(row=>({id:row.id,at:row.created_at,node:<><WhoFace who={whoOf(row,people,t)}/><div className="feed__body"><span className="feed__t"><FeedText row={row} people={people} t={t} slug={slug} role={role}/></span><FeedWhen value={row.created_at}/></div></>}))}/>
    <WaitingPanel company={company} slug={slug} writer={writer} count={items.length}>{items.map(item=><WaitingRow key={`${item.kind}:${item.id}`} t={t} slug={slug} writer={writer} item={item} face={waitFace(item)}/>)}</WaitingPanel>
   </div>
  </NumbersBoard>
 </div>;
}
