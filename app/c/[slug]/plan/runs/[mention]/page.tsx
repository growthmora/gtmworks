import { isUuid } from '@/lib/uuid.mjs';
import '../../../../../plan-run.css';
import { notFound, redirect } from 'next/navigation';
import Link from '@/lib/link';
import { i18n } from '@/lib/i18n.mjs';
import { supabase } from '@/lib/supabase';
import { companyReader, removedHref } from '@/lib/company-reader';
import { companyEngine } from '@/lib/engine/handle.mjs';
import { planBoardAnswer, planBoardPrefix } from '@/lib/plan-board-gate.mjs';
import { planRunRead } from '@/lib/plan-board-agent.mjs';
import { requiredFor, routePermissions } from '@/lib/route-permissions.mjs';
import { runMessages, runSteps, type RunStep } from '@/lib/plan-board-run.mjs';
import { commentPath } from '@/addons/plan-board/public/page/note-path.js';
import { AgentFace } from '@/components/agent-face';
import Page from '@/app/page-frame';
import { namedTitle } from '@/lib/bidi';

// The Run behind an Agent's comment on a Plan card (#1384, spec #1365): what the Agent a Member mentioned there did, read
// from its session in the Company's Engine each time the page opens (nothing of it is kept in gtmworks), with how it went
// and the way back to the card. Any active Member to whom the Agent is shown (public.plan_board_mention_read) and who reads
// both the board the Run was asked on and the card's board now, as the Add-on answers them through the gate, may open it:
// what the Agent wrote in its Run may tell of the board it read. Anyone else gets the missing page.
export const dynamic='force-dynamic';
export default async function PlanRunPage({params}:{params:Promise<{slug:string,mention:string}>}) {
 const {slug,mention}=await params;
 const reader=await companyReader(slug);
 if(!reader) redirect(`/sign-in?next=${encodeURIComponent(`/c/${slug}/plan/runs/${mention}`)}`);
 if(reader.removed) redirect(removedHref(reader.removed));
 if(!reader.company||!isUuid(mention)) notFound();
 const company=reader.company;
 const db=await supabase();
 const run=await planRunRead(company.id,mention,reader.user.id);
 if(!run) notFound();
 // Whether the person reads the boards is the Add-on's: asked through the gate as the person, by the board the Run was
 // asked on and by the card's history, whichever board it is on now.
 const reads=async(path:string)=>{
  const asked=`${planBoardPrefix(slug)}/api/${path}`;
  const answer=await planBoardAnswer(new Request(new URL(asked,'http://gtmworks.invalid')),{db,person:reader.user.id,slug,pathname:asked,search:'',
   required:requiredFor(routePermissions,'app/c/[slug]/plan/addon/[[...path]]/route.ts','GET')}).catch(()=>null);
  await answer?.body?.cancel();
  return answer?.status===200;
 };
 const readable=await Promise.all([reads(`boards/${run.board_id}/members`),reads(`cards/${run.card_id}/history`)]);
 if(!readable.every(Boolean)) notFound();
 const [{data:agent},{data:person}]=await Promise.all([
  db.from('hermes_agents').select('id,name,profile').eq('company_id',company.id).eq('id',run.agent_id).maybeSingle(),
  // One a rule another Agent made asked (#5563) names no person.
  run.person_id?db.from('people').select('name').eq('id',run.person_id).maybeSingle():{data:null},
 ]);
 if(!agent) notFound();
 const {t}=i18n();
 /** What the session holds now: its steps, none while it has not started, or null when the Engine did not answer. */
 let steps:RunStep[]|null=[];
 if(run.session&&run.started_at) {
  const engine=await companyEngine(company.id).catch(()=>null);
  const messages=await runMessages(engine?.on(run.profile??agent.profile),run.session);
  steps=messages?runSteps(messages):null;
 }
 const state=run.outcome??(run.started_at?'working':'waiting');
 const card=`/c/${slug}/plan/${commentPath(run.card_id,run.comment_id)}`;
 const shown=namedTitle(t,'planRunTitle',agent.name);
 return <Page title={t('planRunTitle',agent.name)} shown={shown}>
  <main className="plan-run">
   <header className="plan-run-head">
    <AgentFace agent={agent.id} size={40}/>
    <div>
     <h1 className="page-title">{shown}</h1>
     <p className="page-sub"><bdi>{run.person_id?t('planRunAskedBy',person?.name??t('logSomeone')):t('planRunAskedByRule')}</bdi> · <span className={`plan-run-state ${state}`}>{t(`planRunState_${state}`)}</span></p>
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
