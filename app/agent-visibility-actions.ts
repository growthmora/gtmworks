'use server';
import { withActionLog, logActionFailure } from '@/lib/diagnostics.mjs';
import { supabase } from '@/lib/supabase';
import { actionAllowed, actionPermission } from '@/lib/route-permissions.mjs';
import { agentSeers, agentSeersPage, type AgentSeers } from '@/lib/agent-seers.mjs';
import { memberRefusal, type MemberRefusal } from '@/lib/member-refusal.mjs';

// One switch of the Member × Agent table in Company settings (#15): shows one Agent to one Member, or hides it. The
// database checks the Role again, refuses the main Agent, an Owner's row and the caller's own (#3465), and finds no Agent
// hidden from the caller. A refusal of the row as it stands now says what happened (lib/member-refusal.mjs): the Member
// is no longer in the team, the caller's Role no longer allows it, or the row changed; the table is then drawn again.
export const setAgentVisible=withActionLog('setAgentVisible',async function setAgentVisible(company:string,person:string,agent:string,visible:boolean):Promise<''|'agentVisibilityFailed'|MemberRefusal> {
 const db=await supabase();
 const may=await actionPermission(db,'setAgentVisible',company);
 if(may!=='allowed') return may==='refused'?'memberNotAllowedNow':'agentVisibilityFailed';
 const {error}=await db.rpc('set_agent_visible',{c:company,person,agent,visible});
 if(error) { logActionFailure('setAgentVisible',{code:error.code,message:'set_agent_visible refused'}); return memberRefusal(error)??'agentVisibilityFailed'; }
 return '';
});

// Who sees an Agent, for its "Agent made" card (#1548): the Members who are not Administrators with a switch each for a
// reader who may change them, by setAgentVisible's own rule, and agent_audience's answer for anyone else. A refused or
// failed read is null and the card draws no row rather than a guess.
export const readAgentSeers=withActionLog('readAgentSeers',async function readAgentSeers(company:string,agent:string):Promise<AgentSeers|null> {
 const db=await supabase();
 if(!await actionAllowed(db,'readAgentSeers',company)) return null;
 const choose=await actionAllowed(db,'setAgentVisible',company);
 return agentSeers(db,{company,agent,choose}).catch((error:{code?:string})=>{ logActionFailure('readAgentSeers',{code:error?.code,message:'who sees the Agent was not read'}); return null; });
});

// The Members who see an Agent, Administrators included, on the Agent's page (#3486): a Manager's and an
// Administrator's alone, as setAgentVisible's own rule keeps who may choose who sees an Agent.
export const readAgentSeersPage=withActionLog('readAgentSeersPage',async function readAgentSeersPage(company:string,agent:string):Promise<AgentSeers|null> {
 const db=await supabase();
 if(!await actionAllowed(db,'readAgentSeersPage',company)) return null;
 return agentSeersPage(db,{company,agent}).catch((error:{code?:string})=>{ logActionFailure('readAgentSeersPage',{code:error?.code,message:'who sees the Agent was not read'}); return null; });
});
