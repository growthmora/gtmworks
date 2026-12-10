import { NextRequest } from 'next/server';
import { routePermission } from '@/lib/route-permissions.mjs';
import { changeOrchestrationDescription, describeOrchestrationAgent } from '@/lib/company-orchestration.mjs';
import { reply, writing } from '../../guard';

// The Agents' descriptions the Kanban orchestrator reads (spec #2118, #2163): an Administrator writes one by hand
// (PATCH) or asks the Engine's own describer to write one (POST), for one of the Company's Agents. The description is the
// Agent's About in its Engine profile (lib/agent-about.mjs); gtmworks keeps no copy, and each write is in the Activity log
// under the Administrator's name, once the Engine holds it. Both are the Administrator's alone: a Manager, a Contributor
// and a Viewer are refused before anything reaches the Engine, and a person who is no Member finds no such board. No
// answer names a profile, the Engine's address or its key.
const file='app/api/board/orchestration/description/route.ts';
const descriptionRefusals:Record<string,[string,number]>={invalid:['orchestrationInvalid',400],notOwn:['orchestrationAgentShared',409],notAllowed:['boardNotAllowed',403],
 noEngine:['boardNoEngine',503],unreachable:['boardUnreachable',503],refused:['orchestrationFailed',502],failed:['orchestrationFailed',502]};

export async function PATCH(request:NextRequest) {
 try {
  const who=await writing(request,({db,company,person})=>routePermission(db,file,'PATCH',company,person)); if('answer' in who) return who.answer;
  const written=await changeOrchestrationDescription(who.db,{company:who.company,agent:String(who.sent.agent??''),description:who.sent.description as string});
  if(written.state==='written') return reply({saved:{description:written.description},logged:written.logged});
  const [error,status]=descriptionRefusals[written.state]??['orchestrationFailed',500]; return reply({error},status);
 } catch { return reply({error:'orchestrationFailed'},500); }
}

export async function POST(request:NextRequest) {
 try {
  const who=await writing(request,({db,company,person})=>routePermission(db,file,'POST',company,person),{raw:8192,error:'orchestrationInvalid'}); if('answer' in who) return who.answer;
  const overwrite=who.sent.overwrite===undefined?false:who.sent.overwrite;
  if(typeof overwrite!=='boolean') return reply({error:'orchestrationInvalid'},400);
  const described=await describeOrchestrationAgent(who.db,{company:who.company,agent:String(who.sent.agent??''),overwrite});
  if(described.state==='described') return reply({described:true,description:described.description,logged:described.logged});
  if(described.state==='notDescribed') return reply({described:false,reason:described.reason});
  const [error,status]=descriptionRefusals[described.state]??['orchestrationFailed',500]; return reply({error},status);
 } catch { return reply({error:'orchestrationFailed'},500); }
}
