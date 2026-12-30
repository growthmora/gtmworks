import { hex } from './words.mjs';
import { previewOf, planOf } from './model.mjs';

// Part of the fake Engine's chat socket (tests/fake-hermes-socket.mjs, #1462), a file per concern since #1753: the
// sub-agents delegate_task hands work to (#1488), and `subagent.list` and `subagent.interrupt` on those working (#5412),
// as docs/engine-probes/conversation-socket.md recorded them (lines 16.x and section 26), on a private session and on a
// Bot Chat alike.

/**
 * Where one delegate_task's sub-agents live: the session that owns them (`stored`), how their events are sent, what runs
 * once the dispatching turn ended (`after`), and what their result comes back as.
 * @typedef {{stored:string,live:string,profile:string,model:string,after:(()=>Promise<any>)[],emit:(type:string,payload:any)=>void,
 *  finished:(delegation:string,subs:any[],failed:number,seconds:number)=>any}} SubagentPort
 */

/**
 * @param {any} ctx the fake chat socket's parts, which tests/fake-hermes-socket.mjs puts together
 */
export function subagentsOf(ctx) {
 const {settings,state,at}=ctx;
 // delegate_task on the socket always runs in the background (line 16.1): it answers at once, its sub-agents' spawn and
 // start come while the Turn runs, and the rest of their events after it ended (16.2).
 function delegate(/** @type {SubagentPort} */ port,/** @type {any} */ args) {
  // Each task's goal is the words the card shows; what the fake plays (CALL, DELAY, FAIL, REPLY lines) is its context,
  // or its goal when it has none.
  const tasks=Array.isArray(args?.tasks)?args.tasks:[args];
  const goals=tasks.map((/** @type {any} */ task)=>String(task?.goal??''));
  const delegation=`deleg_${hex(8)}`;
  const subs=tasks.map((/** @type {any} */ task,/** @type {number} */ index)=>({id:`sa-${index}-${hex(8)}`,goal:goals[index],script:String(task?.context||task?.goal||''),index,
   session:`${port.stored.split('_').slice(0,2).join('_')}_${hex(6)}`}));
  for(const sub of subs) {
   // Each sub-agent writes a session of its own (#3400): source subagent, its parent the dispatching session, marked
   // model_config._delegate_from as the probe read it right after (docs/engine-probes/conversation-socket.md section 8);
   // `markless` drops the mark, as a live row was seen to lose it, so a read resolved forward lands in it.
   settings.sessions.set(sub.session,{profile:port.profile,messages:[],started_at:at(),source:'subagent',model:port.model,parent_session_id:port.stored,
    ...(state.markless?{}:{delegate_from:port.stored})});
   state.made.add(sub.session);
   state.subagents.set(sub.id,{goal:sub.goal,delegation,live:port.live,stored:port.stored,session:sub.session,model:port.model,started:Date.now()/1000,count:0,last:null,done:false,interrupted:false});
   const base={goal:sub.goal,task_count:subs.length,task_index:sub.index,subagent_id:sub.id,depth:0,model:port.model,text:sub.goal};
   port.emit('subagent.spawn_requested',base);
   port.emit('subagent.start',{...base,delegation_id:delegation});
  }
  port.after.push(()=>children(port,delegation,subs));
  return {status:'dispatched',mode:'background',count:subs.length,delegation_id:delegation,goals,
   note:'Subagent is running in the background; its full result re-enters the conversation as a new message when it finishes.',
   subagent_ids:subs.map((/** @type {any} */ sub)=>sub.id),control_hint:'',live_transcripts:[],live_transcripts_hint:''};
 }
 // The sub-agents of one delegate_task, run: each sends its Steps (subagent.tool), its progress and its end on the
 // parent's session, or `interrupted` as soon as subagent.interrupt reaches it (26.6).
 async function children(/** @type {SubagentPort} */ port,/** @type {string} */ delegation,/** @type {any[]} */ subs) {
  const started=Date.now(); let failed=0;
  await Promise.all(subs.map(async sub=>{
   const held=state.subagents.get(sub.id);
   const plan=planOf(sub.script);
   const base={goal:sub.goal,task_count:subs.length,task_index:sub.index,subagent_id:sub.id,delegation_id:delegation,depth:0,model:port.model};
   port.emit('subagent.thinking',{...base,text:'reasoning...'});
   // Its lines in order: each CALL its Step, and a DELAY holds it there until the test releases it.
   for(const line of sub.script.split('\n')) {
    if(held.interrupted) break;
    if(line.startsWith('DELAY')) await new Promise(resolve=>state.held.set(sub.id,resolve));
    if(held.interrupted) break;
    for(const call of planOf(line).calls) {
     held.count++; held.last=call.name;
     port.emit('subagent.tool',{...base,tool_name:call.name,tool_preview:previewOf(call.args),text:previewOf(call.args)});
    }
   }
   held.done=true; state.held.delete(sub.id);
   const stopped=held.interrupted;
   if(!stopped&&plan.calls.length) port.emit('subagent.progress',{...base,text:`🔀 [set 1] ${plan.calls.map(call=>call.name).join(', ')}`});
   // The sub-agent's own rows: its goal as its message, its reply as its answer.
   for(const row of [{role:'user',content:sub.goal},{role:'assistant',content:stopped?'':plan.reply,finish_reason:'stop'}]) { const rowId=++state.rows; settings.sessions.get(sub.session)?.messages.push({...row,id:rowId,row_id:rowId,timestamp:at()}); }
   const status=stopped?'interrupted':/^FAIL\b/m.test(sub.script)?'failed':'completed';
   if(status!=='completed') {
    failed++;
    // What `delegations` lists of one that did not finish (26.8).
    state.failedDelegations.push({stored:port.stored,row:{completed_at:Date.now()/1000,delegation_id:delegation,dispatched_at:held.started,error:status,goal:sub.goal,status,task_index:sub.index}});
   }
   port.emit('subagent.complete',{...base,status,summary:stopped?'':plan.reply,duration_seconds:(Date.now()-started)/1000,api_calls:plan.calls.length+1,tool_count:held.count,
    output_tail:plan.calls.map(call=>({tool:call.name,preview:'{"success": true}',is_error:false}))});
  }));
  return port.finished(delegation,subs,failed,(Date.now()-started)/1000);
 }
 const working=(/** @type {string} */ stored)=>[...state.subagents].filter(([,sub])=>sub.stored===stored&&!sub.done);
 /** `subagent.list` of the session (26.2). A test refuses it with `refuseSubagentList`. */
 const list=(/** @type {string} */ stored)=>({
  subagents:state.listedSubagents.length?state.listedSubagents:working(stored).map(([id,sub])=>({accepting_steer:true,child_session_id:sub.session,delegation_id:sub.delegation,depth:0,goal:sub.goal,
   last_tool:sub.last,model:sub.model,parent_id:null,started_at:sub.started,status:'running',subagent_id:id,tool_count:sub.count})),
  delegations:state.failedDelegations.filter((/** @type {any} */ one)=>one.stored===stored).map((/** @type {any} */ one)=>one.row)});
 /** `subagent.interrupt` (26.5 to 26.7): found only for a working one of this session; it ends `interrupted`. */
 function interrupt(/** @type {string} */ stored,/** @type {unknown} */ id) {
  const sub=working(stored).find(([one])=>one===id)?.[1];
  if(!sub||typeof id!=='string') return {found:false,subagent_id:id};
  sub.interrupted=true;
  const go=state.held.get(id); state.held.delete(id); go?.();
  return {found:true,subagent_id:id};
 }
 return {subagents:{delegate,list,interrupt}};
}
