import { isUuid } from '@/lib/uuid.mjs';
import { supabase } from '@/lib/supabase';
import { companyReader, removedHref } from '@/lib/company-reader';
import { companyEngine } from '@/lib/engine/handle.mjs';
import { openPage, planBoardAnswer, planBoardPrefix } from '@/lib/plan-board-gate.mjs';
import { planRunRead } from '@/lib/plan-board-agent.mjs';
import { requiredFor, routePermissions } from '@/lib/route-permissions.mjs';
import { runMessages, runSteps, type RunStep } from '@/lib/plan-board-run.mjs';
import { mustRead, ReadFailed } from '@/lib/read-failed';
import type { ScreenRead } from '@/lib/screen-read';

export type PlanRunScreen={
 agent:{id:string,name:string},
 /** The Member who mentioned the Agent, their name null when the reader may not see it; null when a rule another Agent made asked (#5563). */
 asked:{name:string|null}|null,
 state:'waiting'|'working'|'completed'|'failed'|'refused',
 /** The Agent's comment, which the way back leads to. */
 comment:{card:string,id:string},
 /** What the session holds now: none while it has not started, null when the Engine did not answer. */
 steps:RunStep[]|null,
};

/** All that the Run behind an Agent's comment is drawn from (#5789), with the values of its address. */
export async function planRunScreen({slug,mention}:{slug:string,mention:string}):Promise<ScreenRead<PlanRunScreen>> {
 const reader=await companyReader(slug);
 if(!reader) return {kind:'go',to:`/sign-in?next=${encodeURIComponent(`/c/${slug}/plan/runs/${mention}`)}`};
 if(reader.removed) return {kind:'go',to:removedHref(reader.removed)};
 if(!reader.company||!isUuid(mention)) return {kind:'missing'};
 const company=reader.company;
 const db=await supabase();
 const run=await planRunRead(company.id,mention,reader.user.id);
 if(!run) return {kind:'missing'};
 // Whether the person reads the boards is the Add-on's: asked through the gate as the person, by the board the Run was
 // asked on and by the card's history, whichever board it is on now. Asked as an open page asks, so that a gate or an Add-on
 // that could not tell answers 5xx and is a read that failed.
 const reads=async(path:string)=>{
  const asked=`${planBoardPrefix(slug)}/api/${path}`;
  const answer=await planBoardAnswer(new Request(new URL(asked,'http://gtmworks.invalid'),{headers:{[openPage]:'1'}}),{db,person:reader.user.id,slug,pathname:asked,search:'',
   required:requiredFor(routePermissions,'app/c/[slug]/plan/addon/[[...path]]/route.ts','GET')});
  await answer.body?.cancel();
  if(answer.status>=500) throw new ReadFailed('who reads the Run\'s boards');
  return answer.status===200;
 };
 const readable=await Promise.all([reads(`boards/${run.board_id}/members`),reads(`cards/${run.card_id}/history`)]);
 if(!readable.every(Boolean)) return {kind:'missing'};
 const [agentRead,personRead]=await Promise.all([
  db.from('hermes_agents').select('id,name,profile').eq('company_id',company.id).eq('id',run.agent_id).maybeSingle(),
  run.person_id?db.from('people').select('name').eq('id',run.person_id).maybeSingle():{data:null,error:null},
 ]);
 const agent=mustRead(agentRead,'the Run\'s Agent');
 const person=mustRead(personRead,'who mentioned the Agent');
 if(!agent) return {kind:'missing'};
 let steps:RunStep[]|null=[];
 if(run.session&&run.started_at) {
  const engine=await companyEngine(company.id).catch(()=>null);
  const messages=await runMessages(engine?.on(run.profile??agent.profile),run.session);
  steps=messages?runSteps(messages):null;
 }
 return {kind:'screen',person:reader.user.id,data:{agent:{id:agent.id,name:agent.name},asked:run.person_id?{name:person?.name??null}:null,
  state:run.outcome??(run.started_at?'working':'waiting'),comment:{card:run.card_id,id:run.comment_id},steps}};
}
