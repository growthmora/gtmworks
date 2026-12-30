import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { agentEngine } from './engine/handle.mjs';
import type { TeamShelf, TeamShelfAct } from './engine/turns.mjs';
import { mayRun } from './engine-commands.mjs';
import { roleOf } from './conversation-commands.mjs';
import { roleAtLeast } from './member-roles.mjs';

// The acts on the shelf of an Agent's Team chat (#5069, ADR 0097): its goal and its loop, whoever set them. Any Member who may
// write pauses either, clears the goal and stops the loop; a goal or a loop is set going again only by a Role that may start one
// (lib/engine-commands.mjs). The Role is read at each act. What the shelf shows comes on the chat's live read, never from here.

const starts:Partial<Record<TeamShelfAct,string>>={'goal.resume':'/goal','loop.resume':'/loop'};
// Every act of the type, or this does not compile.
const acts:Record<TeamShelfAct,true>={'goal.pause':true,'goal.resume':true,'goal.clear':true,'loop.pause':true,'loop.resume':true,'loop.stop':true};
export const isShelfAct=(act:unknown):act is TeamShelfAct=>typeof act==='string'&&Object.hasOwn(acts,act);

/** Whether a person of `role` may do `act`. */
export const mayAct=(role:unknown,act:TeamShelfAct)=>roleAtLeast(role,'contributor')&&(!starts[act]||mayRun(role,starts[act]));
/** What of the shelf a person of `role` may set going again, for the page to draw. */
export const shelfResumes=(role:unknown)=>({goal:mayAct(role,'goal.resume'),loop:mayAct(role,'loop.resume')});

const failures={
 older:{error:'agentsOlder',status:409},
 declined:{error:'teamChatUnsettled',status:409},
 unreachable:{error:'teamChatShelfFailed',status:503},
 replaced:{error:'teamChatShelfReplaced',status:409},
 failed:{error:'teamChatShelfFailed',status:502},
} as const;

// The act on one of the chat's working sub-agents (#5412), beside the six on its goal and loop: any Member who may write.
export const subagentStop='subagent.stop';
/** One working sub-agent of the Agent's Team chat stopped for a Member who may write, with the shelf after it. `ended`: the
 * Engine found none to stop. */
export async function stopTeamShelfSubagent(db:SupabaseClient,{company,agent,person,subagent}:{company:string,agent:string,person:string,subagent:string}):Promise<{state:'done',stopped:'stopped'|'ended',shelf:TeamShelf|null}|{state:'refused',error:string,status:number}> {
 const role=await roleOf(db,company,person);
 if(!role||!roleAtLeast(role,'contributor')) return {state:'refused',error:'teamChatNotAllowed',status:403};
 const target=await teamChatEngine(db,company,agent);
 if(target.state==='refused') return target;
 const done=await target.engine.teamChat.stopSubagent({agent,company,subagent});
 return done.state==='stopped'||done.state==='ended'?{state:'done',stopped:done.state,shelf:done.shelf}:{state:'refused',...failures[done.state]};
}

async function teamChatEngine(db:SupabaseClient,company:string,agent:string) {
 const target=await agentEngine(db,{company,agent});
 if(target.state==='missing'||target.state==='invalid'||target.state==='profileMissing') return {state:'refused' as const,error:'teamChatNotFound',status:404};
 return target.state==='found'?target:{state:'refused' as const,...failures.unreachable};
}

/** `act` done on the Agent's Team chat, on the goal or the loop set at `setAt` when the page says which, with the shelf after it; or why it was not, in the catalogue's words. */
export async function actOnTeamShelf(db:SupabaseClient,{company,agent,person,act,setAt}:{company:string,agent:string,person:string,act:TeamShelfAct,setAt?:number|null}):Promise<{state:'done',shelf:TeamShelf|null}|{state:'refused',error:string,status:number}> {
 const role=await roleOf(db,company,person);
 if(!role||!mayAct(role,act)) return {state:'refused',error:'teamChatNotAllowed',status:403};
 const target=await teamChatEngine(db,company,agent);
 if(target.state==='refused') return target;
 const done=await target.engine.teamChat.control({agent,company,act,...(typeof setAt==='number'?{setAt}:{})});
 return done.state==='done'?done:{state:'refused',...failures[done.state]};
}
