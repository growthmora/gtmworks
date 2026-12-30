import { hex } from './words.mjs';
import { planOf } from './model.mjs';

// Part of the fake Engine's chat socket (tests/fake-hermes-socket.mjs, #1462), a file per concern since #1753: Hermes's
// own side tasks and read-outs beside a session (#1502, the probe's lines 17.x).

/**
 * Hermes's side tasks (/btw, /bg) and what runs beside a session (/agents).
 * @param {any} ctx the fake chat socket's parts, which tests/fake-hermes-socket.mjs puts together
 * @returns {[string[],(call:any)=>any][]} each method this part answers, by its names
 */
export function sideCalls(ctx) {
 const {settings,state,at,emit,push}=ctx;
 return [
  // A side task (lines 17.x): its id at once, its answer later on the asking session (_spawn_side_agent). /bg runs the
  // prompt in a stored session of its own, `bg_<6 hex>`, of the same profile, which any socket may resume (17.1 to 17.7);
  // /btw answers from the session as it is, adds no row to it and leaves its turn running (17.8 to 17.12).
  [['prompt.background','prompt.btw'],({method,params,ok,fail,chatOf})=>{
   const chat=chatOf(); if(!chat) return true;
   const text=typeof params.text==='string'?params.text:'';
   if(!text) return fail(4012,'text required'),true;
   const background=method==='prompt.background';
   const task=`${background?'bg':'btw'}_${hex(6)}`;
   state.sides.push({method,text,task});
   // `backgroundFirst`: the task's end is sent before its id is answered, as two frames read together may be taken.
   if(!(background&&state.backgroundFirst)) ok({task_id:task});
   if(background) {
    settings.sessions.set(task,{profile:chat.profile,messages:[],started_at:at(),source:'tui',model:chat.model});
    const side={stored:task};
    push(side,{role:'user',content:text});
    const reply=planOf(text).reply;
    // Held while `holdBackground` (a side agent still working), until released by the name 'bg'.
    const finish=()=>{ push(side,{role:'assistant',content:reply,finish_reason:'stop'}); emit(chat,'background.complete',{task_id:task,text:reply}); };
    if(state.backgroundFirst) { finish(); ok({task_id:task}); }
    else if(state.holdBackground) state.held.set('bg',finish); else setImmediate(finish);
   } else {
    const answer=()=>emit(chat,'btw.complete',{task_id:task,question:text,text:state.btwAnswer});
    if(state.holdBtw) state.held.set('btw',answer); else setImmediate(answer);
   }
   return true;
  }],
  // What runs beside the session (/agents and the shelf above the box, 17.13 and section 26).
  [['subagent.list'],({ok,fail,chatOf})=>{
   const chat=chatOf(); if(!chat) return true;
   return state.refuseSubagentList?fail(5000,'the list is not read'):ok(ctx.subagents.list(chat.stored)),true;
  }],
  [['subagent.interrupt'],({params,ok,chatOf})=>{
   const chat=chatOf(); if(!chat) return true; return ok(ctx.subagents.interrupt(chat.stored,params.subagent_id)),true;
  }],
 ];
}
