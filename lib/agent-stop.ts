import 'server-only';
import type { supabase } from './supabase';
import { agentEngine, stoppableTurn } from './engine/handle.mjs';
import { openTurnsRead } from './open-turns-read.mjs';

type Database=Awaited<ReturnType<typeof supabase>>;

// Stop what an Agent is running now (#3997): every open Turn of the Agent on the Engine's socket, private or Team, stopped
// with the Engine's own stop. Only a Manager reaches this (the route's permission), and no Conversation id leaves here: the
// page names only the Agent, so a Manager stops work in another person's private Conversation without learning which it is.
export async function stopAgent(db:Database,{company,agent,render=null}:{company:string,agent:string,render?:string|null}):Promise<{stopped:boolean,state:'stopped'|'none'|'unreachable'|'failed'}> {
 const turns=(await openTurnsRead(company,{render})).filter(turn=>turn.agent===agent);
 if(!turns.length) return {stopped:false,state:'none'};
 const target=await agentEngine(db,{company,agent});
 if(target.state!=='found') return {stopped:false,state:target.state==='noEngine'?'unreachable':'failed'};
 let stopped=false; let failed=false;
 for(const turn of turns) {
  try {
   if(turn.team) {
    const result=await target.engine.teamChat.stop(agent);
    if(result.state==='stopped'||result.state==='over') stopped=true;
    else if(result.state==='unreachable') failed=true;
   } else {
    const which=stoppableTurn(turn.conversation);
    if(!which) continue;
    const result=await target.engine.turns.stop({conversation:turn.conversation,turn:which});
    if(result==='stopped') stopped=true;
    else if(result==='unreachable') failed=true;
   }
  } catch { failed=true; }
 }
 if(stopped) return {stopped:true,state:'stopped'};
 return {stopped:false,state:failed?'failed':'none'};
}
