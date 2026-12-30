import { goalSeenKick, hex } from './words.mjs';
import { goalMessage } from './team-shelf.mjs';

// Part of the fake Engine's chat socket (tests/fake-hermes-socket.mjs, #1462), a file per concern since #1753: what Hermes
// Desktop's status stack above its composer shows (#1508, docs/engine-probes/conversation-socket.md section 13, lines
// 20.x): a session's background processes, its goal and its to-do list.
//
// A background process: `terminal` with `background: true` in a turn answers at once with the process's own id and pid
// (20.1); it runs until the test ends it (`state.endProcess(<its command>, <exit code>)`), or a `process.kill` does. One
// that asked `notify_on_complete` is told on its session as it ends (`status.update {kind: process}`) and the Engine
// begins a Turn of its own there (20.4). The goal: `/goal <words>` (command.dispatch) keeps it, its `verify:`,
// `constraints:` … lines its criteria (`contract`), and answers `type: send` (20.8, 20.9); session.control reads and acts on
// it, each change sent as `session.control.update`. `/loop <words>` (slash.exec) keeps a loop on the session and
// answers words, no message (hermes_cli/loops.py, #4828); `stop` lets it go. The to-do list: `todo_list` (through tool_call, 20.15) keeps the whole
// list with its revision and sends it as `todo.updated`; session.resume carries it as `todo_state` (20.17).

const contractFields={outcome:'outcome',goal:'outcome','done when':'outcome',verification:'verification',verify:'verification',
 constraints:'constraints',constraint:'constraints',boundaries:'boundaries','stop when':'stop_when',stop_when:'stop_when'};
/** The goal's headline and its criteria, as hermes_cli/goals.py parse_contract splits the person's words. */
export function goalOf(text) {
 const contract={outcome:'',verification:'',constraints:'',boundaries:'',stop_when:''};
 const head=[];
 for(const raw of text.split('\n')) {
  const line=raw.trim(); if(!line) continue;
  const at=line.indexOf(':'); const field=at>0?contractFields[line.slice(0,at).trim().toLowerCase()]:undefined;
  if(field) contract[field]=line.slice(at+1).trim(); else head.push(line);
 }
 return {title:head.join(' '),contract};
}

/**
 * The shelf's parts a turn and a command reach (ctx): a background process started, the to-do list written, a goal set.
 * @param {any} ctx the fake chat socket's parts
 */
export function shelfOf(ctx) {
 const {state,emit,settings}=ctx;
 const goals=/** @type {Map<string,any>} */(state.goals);
 const loops=/** @type {Map<string,any>} */(state.loops);
 const control=chat=>{ const goal=goals.get(chat.stored)??null; const loop=loops.get(chat.stored)??null; return {goal,loop,heartbeat:null,revision:goal||loop?hex(16):'',updated_at:0}; };
 const changed=chat=>emit(chat,'session.control.update',{control:control(chat)});
 // A process ends: its exit code and output kept on its row, and a notice asked for told on its session, which then runs
 // a Turn of the Engine's own (20.3, 20.4).
 // `which` names it by its id, or by its command (the first running one).
 state.endProcess=(/** @type {string} */ which,/** @type {number} */ code,reason='exited')=>{
  const row=state.processes.find(each=>each.session_id===which&&each.status==='running')??state.processes.find(each=>each.command===which&&each.status==='running');
  if(!row) return false;
  Object.assign(row,{status:'exited',exit_code:code,completion_reason:reason,output_tail:row.output_tail??''});
  const chat=[...state.live.values()].find(each=>each.stored===row.owner);
  if(chat&&row.notify_on_complete&&reason==='exited') {
   emit(chat,'status.update',{kind:'process',text:`Background Process ${code?'Failed':'Completed'} (exit ${code}): ${row.command}`});
   state.begin(chat,`[SYSTEM: Background process ${row.session_id} finished with exit ${code}]`);
  }
  return true;
 };
 return {
  startProcess(chat,args) {
   const id=`proc_${hex(12)}`; const pid=1000+state.processes.length;
   state.processes.push({session_id:id,owner:chat.stored,command:String(args?.command??''),cwd:'/work',pid,status:'running',started_at:new Date().toISOString(),
    uptime_seconds:0,output_preview:'',output_tail:'',...(args?.notify_on_complete?{notify_on_complete:true}:{})});
   return {output:'Background process started',session_id:id,pid,exit_code:0,error:null,...(args?.notify_on_complete?{notify_on_complete:true}:{})};
  },
  writeTodos(chat,args) {
   const before=state.todos.get(chat.stored);
   const todos=Array.isArray(args?.todos)?args.todos.map(each=>({id:String(each.id),content:String(each.content??''),status:String(each.status??'pending')})):before?.todos??[];
   const kept={todos,revision:(before?.revision??0)+1};
   state.todos.set(chat.stored,kept);
   emit(chat,'todo.updated',kept);
   return {...kept,summary:{total:todos.length}};
  },
  // `/loop <words>`: kept on the session; `stop` lets it go, and `status` says what is kept.
  loopCommand(chat,arg) {
   const words=arg.trim(); const kept=loops.get(chat.stored);
   if(!words) return 'Usage: /loop [interval] <prompt> — see /loop help.';
   if(words==='status') return kept?`↻ Loop (active): ${kept.prompt}`:'No active loop.';
   if(words==='stop') { loops.delete(chat.stored); changed(chat); return kept?'✓ Loop stopped.':'No active loop.'; }
   loops.set(chat.stored,{prompt:words,status:'active',created_at:Date.now()/1000}); changed(chat);
   return `↻ Loop set: ${words}`;
  },
  // `/goal <words>` (20.8): kept active, its turn count from 0 of 250, and sent as the person's message.
  goalCommand(chat,arg,ok,fail) {
   const words=arg.trim();
   if(!words) return goals.has(chat.stored)?ok({type:'exec',output:`⊙ Goal (${goals.get(chat.stored).status}): ${goals.get(chat.stored).title}`}):ok({type:'exec',output:'No active goal.'});
   const verb=words.split(/\s+/)[0].toLowerCase();
   if(['pause','resume','clear','unwait'].includes(verb)) return act(chat,verb,ok,fail);
   if(verb==='wait') {
    const goal=goals.get(chat.stored); if(!goal) return ok({type:'exec',output:'No active goal.'});
    const [, pid, ...reason]=words.split(/\s+/);
    goal.wait_barrier={type:'pid',target:Number(pid),reason:reason.join(' ')}; changed(chat);
    return ok({type:'exec',output:`⏳ Goal parked on pid ${pid} (${reason.join(' ')}). Loop pauses until it exits.`});
   }
   // `/goal gate …` (hermes_cli/goal_command.py `_gate`): `clear` removes every gate; with `noGateClear` the Engine refuses it.
   if(verb==='gate') {
    const goal=goals.get(chat.stored); if(!goal) return fail(4004,'/goal gate clear: no active goal');
    if(words.toLowerCase()!=='gate clear'||settings.noGateClear) return fail(4004,'/goal gate: refused');
    const had=goal.gates.length; goal.gates=[]; changed(chat);
    return ok({type:'exec',output:`✓ Cleared ${had} gate${had===1?'':'s'}.`});
   }
   const {title,contract}=goalOf(words);
   goals.set(chat.stored,{title,status:'active',turns_used:0,max_turns:250,contract,subgoals:[],gates:[],created_at:Date.now()/1000});
   changed(chat);
   // goal_kick_prompt (hermes_cli/goals/manager.py, read in the image of v1.1.0): a goal of 400 characters or more that the
   // last message already said is answered with an instruction in its place.
   const last=String((settings.sessions.get(chat.stored)?.messages??[]).findLast(row=>row.role==='user')?.content??'').split(/\s+/).join(' ');
   const seen=title.length>=400&&last.includes(title)&&title.length>=0.8*last.length;
   return ok({type:'send',notice:`⊙ Goal set (250-turn budget): ${title}`,message:seen?goalSeenKick:title});
  },
 };
 function act(chat,verb,ok,fail) {
  const goal=goals.get(chat.stored);
  if(verb==='clear') { const had=goals.delete(chat.stored); changed(chat); return ok({type:'exec',output:had?'✓ Goal cleared.':'No active goal.'}); }
  if(!goal) return ok({type:'exec',output:'No active goal.'});
  if(verb==='unwait') { delete goal.wait_barrier; changed(chat); return ok({type:'exec',output:'▶ Wait barrier cleared — goal loop resumes.'}); }
  if(verb==='pause') { Object.assign(goal,{status:'paused',paused_reason:'user-paused'}); changed(chat); return ok({type:'exec',output:`⏸ Goal paused: ${goal.title}`}); }
  goal.status='active'; delete goal.paused_reason;
  changed(chat);
  // A resume answers the goal's next message and its token, and begins nothing itself: the client that resumed it sends it.
  return ok({type:'send',notice:`▶ Goal resumed: ${goal.title}`,message:goalMessage(goal),goal_resume:hex(16),display:'/goal resume'});
 }
}

/**
 * The shelf's methods (20.x).
 * @param {any} ctx the fake chat socket's parts
 * @returns {[string[],(call:any)=>any][]}
 */
export function shelfCalls(ctx) {
 const {state}=ctx;
 // A session's own processes; a row a test gives with no owner is every session's (the /agents read, 17.13).
 const own=chat=>state.processes.filter(row=>!row.owner||row.owner===chat.stored);
 return [
  [['process.list'],({ok,chatOf})=>{ const chat=chatOf(); if(!chat) return true; return ok({processes:own(chat).map(({owner:_owner,...row})=>row)}),true; }],
  // One process of the session stopped (20.5, 20.6): killed, then read exited -15; one ended already says so; another
  // session's is not found.
  [['process.kill'],({params,ok,fail,chatOf})=>{
   const chat=chatOf(); if(!chat) return true;
   const id=String(params.process_id??''); if(!id) return fail(4012,'process_id required'),true;
   const row=own(chat).find(each=>each.session_id===id&&each.owner);
   if(!row) return fail(4044,`no such process: ${id}`),true;
   if(row.status!=='running') return ok({status:'already_exited',session_id:id,exit_code:row.exit_code}),true;
   state.endProcess(row.session_id,-15,'killed');
   return ok({status:'killed',session_id:id,command:row.command,completion_reason:'killed',termination_source:'process.kill',output:''}),true;
  }],
  [['session.control.read'],({ok,chatOf})=>{
   const chat=chatOf(); if(!chat) return true;
   const goal=state.goals.get(chat.stored)??null; const loop=state.loops.get(chat.stored)??null;
   return ok({control:{goal,loop,heartbeat:null,revision:goal||loop?'r':'',updated_at:0}}),true;
  }],
  // goal.pause, goal.resume and goal.clear as /goal's own words run them (20.11 to 20.13); any other action is refused.
  [['session.control'],({params,ok,fail,chatOf})=>{
   const action=String(params.action??'');
   if(!['goal.pause','goal.resume','goal.clear','goal.unwait'].includes(action)) return fail(4004,`unknown action: ${action}`),true;
   const chat=chatOf(); if(!chat) return true;
   let said={};
   ctx.goalCommand(chat,action.slice(5),answer=>{ said=answer; },fail);
   const goal=state.goals.get(chat.stored)??null;
   const {type='exec',output='',notice=null,message=null,display=null,goal_resume:token}=said;
   return ok({control:{goal,loop:null,heartbeat:null,revision:goal?'r':'',updated_at:0},dispatch:{type,output,notice,message,display},...(token?{goal_resume:token}:{})}),true;
  }],
 ];
}
