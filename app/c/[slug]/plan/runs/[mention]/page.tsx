import { isUuid } from '@/lib/uuid.mjs';
import '../../../../../plan-run.css';
import { notFound, redirect } from 'next/navigation';
import Link from '@/lib/link';
import { getI18n } from '@/lib/i18n-server';
import { supabase } from '@/lib/supabase';
import { companyReader } from '@/lib/company-reader';
import { companyEngine } from '@/lib/engine/handle.mjs';
import { planBoardAnswer, planBoardPrefix } from '@/lib/plan-board-gate.mjs';
import { routePermission } from '@/lib/route-permissions.mjs';
import { runSteps, type RunStep } from '@/lib/plan-board-run.mjs';
import { AgentFace } from '@/components/agent-face';
import Page from '@/app/page-frame';

// The Run behind an Agent's comment on a Plan card (#1384, spec #1365): what the Agent a Member mentioned there did, read
// from its session in the Company's Engine each time the page opens (nothing of it is kept in gtmworks), with how it went
// and the way back to the card. Any active Member to whom the Agent is shown (public.plan_board_mention_read) and who reads
// the card's board, as the Add-on answers them through the gate, may open it; anyone else gets the missing page.
export const dynamic='force-dynamic';
export default async function PlanRunPage({params}:{params:Promise<{slug:string,mention:string}>}) {
 const {slug,mention}=await params;
 const reader=await companyReader(slug);
 if(!reader) redirect(`/sign-in?next=${encodeURIComponent(`/c/${slug}/plan/runs/${mention}`)}`);
 if(!reader.company||!isUuid(mention)) notFound();
 const company=reader.company;
 const db=await supabase();
 const {data}=await db.rpc('plan_board_mention_read',{c:company.id,asked:mention.toLowerCase()});
 const run=Array.isArray(data)?data[0]:null;
 if(!run) notFound();
 // Whether the person reads the card's board is the Add-on's: asked through the gate as the person, by the card's history.
 const history=`${planBoardPrefix(slug)}/api/cards/${run.card_id}/history`;
 const readable=await planBoardAnswer(new Request(new URL(history,'http://gtmworks.invalid')),{db,person:reader.user.id,slug,pathname:history,search:'',
  allowed:id=>routePermission(db,'app/c/[slug]/plan/addon/[[...path]]/route.ts','GET',id,reader.user.id)}).catch(()=>null);
 await readable?.body?.cancel();
 if(readable?.status!==200) notFound();
 const [{data:agent},{data:person}]=await Promise.all([
  db.from('hermes_agents').select('id,name,profile').eq('company_id',company.id).eq('id',run.agent_id).maybeSingle(),
  db.from('people').select('name').eq('id',run.person_id).maybeSingle(),
 ]);
 if(!agent) notFound();
 const {t}=await getI18n();
 /** What the session holds now: its steps, none while it has not started, or null when the Engine did not answer. */
 let steps:RunStep[]|null=[];
 if(run.session&&run.started_at) {
  const engine=await companyEngine(company.id).catch(()=>null);
  const read=await engine?.on(agent.profile)?.sessions.messages(run.session,{offset:0}).catch(()=>null);
  steps=read?.state==='found'?runSteps(read.messages):read?.state==='missing'?[]:null;
 }
 const state=run.outcome??(run.started_at?'working':'waiting');
 const card=`/c/${slug}/plan/c/${run.card_id}#comment-${run.comment_id}`;
 return <Page title={t('planRunTitle',agent.name)}>
  <main className="plan-run">
   <header className="plan-run-head">
    <AgentFace agent={agent.id} size={40}/>
    <div>
     <h1 className="page-title"><bdi>{t('planRunTitle',agent.name)}</bdi></h1>
     <p className="page-sub"><bdi>{t('planRunAskedBy',person?.name??t('logSomeone'))}</bdi> · <span className={`plan-run-state ${state}`}>{t(`planRunState_${state}`)}</span></p>
    </div>
    <Link className="btn btn--secondary" href={card}>{t('planRunBack')}</Link>
   </header>
   {steps===null?<p className="plan-run-note" role="status">{t('planRunUnread')}</p>
    :!steps.length?<p className="plan-run-note">{t(state==='waiting'?'planRunNotStarted':'planRunEmpty')}</p>
    :<ol className="plan-run-steps">{steps.map((step,index)=><li key={index} className={`plan-run-step ${step.kind}`}>
     {step.kind==='tool'?<p><span className="plan-run-tool">{t('planRunTool')}</span> <code dir="ltr">{step.text}</code></p>
      :<><p className="plan-run-who">{step.kind==='asked'?t('planRunAsked'):<bdi>{agent.name}</bdi>}</p><p className="plan-run-text" dir="auto">{step.text}</p></>}
    </li>)}</ol>}
  </main>
 </Page>;
}
