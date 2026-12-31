import 'server-only';
import type { supabase } from './supabase';
import { agentEngine, companyEngine, stoppableTurn } from './engine/handle.mjs';
import { stopCard } from './company-card-talk.mjs';
import { openWorkRead } from './open-turns-read.mjs';
import { stopTeamChat } from './team-chat';

type Database=Awaited<ReturnType<typeof supabase>>;

// Stop what an Agent is running now (#3997): every open Turn of the Agent on the Engine's socket, private or Team, stopped
// with the Engine's own stop, every run of a Routine of it, cancelled with the Engine's own cancel, and every Task it works
// on, stopped as the Task's own Stop does (lib/company-card-talk.mjs), which holds it until a person lets it go on. Only a Manager reaches this (the route's permission), and no Conversation id leaves here: the
// page names only the Agent, so a Manager stops work in another person's private Conversation without learning which it is.
// A Team chat's Turn is stopped by the chat's own Stop, which keeps who pressed it, so every Member reads it as their stop.
export async function stopAgent(db:Database,{company,agent,person,render=null}:{company:string,agent:string,person:string,render?:string|null}):Promise<{stopped:boolean,state:'stopped'|'none'|'unreachable'|'failed',held?:true}> {
 const open=await openWorkRead(company,{render});
 const turns:{conversation:string,team:boolean}[]=open.turns.filter(turn=>turn.agent===agent);
 // A Team chat's message the Engine runs with no page on the chat is stopped as one a page holds.
 if(open.works.includes(agent)&&!turns.some(turn=>turn.team)) turns.push({conversation:'',team:true});
 const target=await agentEngine(db,{company,agent});
 if(target.state!=='found') return {stopped:false,state:target.state==='noEngine'?'unreachable':'failed'};
 let stopped=false; let failed=false; let held=false;
 for(const turn of turns) {
  try {
   if(turn.team) {
    // The Stop goes through the watch on the chat: one is held for it, and let go after.
    const watching=target.engine.teamChat.watch({agent,company});
    try {
     const result=await stopTeamChat(db,{company,agent,person});
     if(result.state==='stopped'||result.state==='over') stopped=true;
     else if(result.state!=='none'&&result.state!=='declined') failed=true;
    } finally { watching.leave(); }
   } else {
    const which=stoppableTurn(turn.conversation);
    if(!which) continue;
    const result=await target.engine.turns.stop({conversation:turn.conversation,turn:which});
    if(result==='stopped') stopped=true;
    else if(result==='unreachable') failed=true;
   }
  } catch { failed=true; }
 }
 // A Routine's run holds no Turn: the Engine is asked which run now, and each is cancelled, its schedule kept.
 try {
  const read=await target.engine.routines.running();
  if(read.state!=='found') failed=true;
  else for(const {id} of read.running) {
   const {state}=await target.engine.routines.cancel({id});
   if(state==='stopped') stopped=true;
   else if(state!=='none') failed=true;
  }
 } catch { failed=true; }
 try {
  const read=await (await companyEngine(company))?.boards.running();
  if(read?.state!=='found') failed=true;
  else for(const task of read.running.filter(({profile}:{profile:string})=>profile===target.agent.profile)) {
   const {state}=await stopCard(db,{company,person,card:task.id,board:task.board});
   if(state==='stopped') stopped=held=true;
   else if(state!=='idle') failed=true;
  }
 } catch { failed=true; }
 if(stopped) return {stopped:true,state:'stopped',...held?{held:true as const}:{}};
 return {stopped:false,state:failed?'failed':'none'};
}
