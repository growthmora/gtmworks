import { hex } from './words.mjs';
import { goalOf } from './shelf.mjs';

// Part of the fake Engine's chat socket (tests/fake-hermes-socket.mjs), a file per concern since #1753: a goal and a loop on a Bot
// Chat (#5069), as docs/engine-probes/team-chat-viewer.md question 7 recorded them on the pinned Engine.
//
// Each is set by its command, read and acted on with `session.control.read` and `session.control`, and told to the chat's viewers
// as `session.control.update`. The Engine begins their Turns by itself: a goal's next once the Turn before it ended, a loop's run
// when it is due and no goal is active. The message that begins one is the Engine's own (hermes_cli/goals/manager.py and
// hermes_cli/loops.py, their words), stored as a notice; a resumed goal's is sent by the client that resumed it, hidden. An
// interrupt that says `hold_queue` pauses the goal, and never a loop.
// A loop's run after its first comes on the clock, or at once when a test asks (`state.team.run(chat)`, which says whether one begins, as `goOn` does for a goal).

const steering='If the user interrupts, address their message before doing more goal work. Answer questions first; never infer permission to resume from a notification.';
const contractLines=contract=>[['Outcome','outcome'],['Verification','verification'],['Constraints','constraints'],['Boundaries','boundaries'],['Stop when','stop_when']].flatMap(([name,key])=>contract[key]?[`- ${name}: ${contract[key]}`]:[]).join('\n');
/** The Engine's message for a goal's next Turn. */
export const goalMessage=goal=>{
 const block=contractLines(goal.contract); const head=`[Continuing toward your standing goal]\nGoal: ${goal.title}\n\n${steering}\n\n`;
 return block?`${head}Completion contract:\n${block}\n\nContinue working toward the outcome above. Take the next concrete step. Stay within the stated boundaries and do not violate the constraints.`
  :`${head}Continue working toward this goal. Take the next concrete step. If you believe the goal is complete, state so explicitly and stop. If you are blocked and need input from the user, say so clearly and stop.`;
};
const cadence=loop=>loop.mode==='interval'?`every ${loop.interval_seconds%3600===0?`${loop.interval_seconds/3600}h`:loop.interval_seconds%60===0?`${loop.interval_seconds/60}m`:`${loop.interval_seconds}s`}`:'self-paced';
/** The Engine's message for a loop's run. */
export const loopMessage=loop=>`[/loop wakeup #${loop.ticks_fired}, ${cadence(loop)}]\nRecurring task: ${loop.prompt}\n\n${loop.until?`Stop condition: ${loop.until}\n\n`:''}This is an automatic wakeup from the /loop the user set. Perform the task now against the CURRENT state (re-check files, processes, or services fresh — do not assume anything from earlier iterations still holds). Report concisely what you found or did this iteration.\nIf the task is now complete, no longer applicable, or the thing you were watching has finished, say so and end your reply with LOOP_COMPLETE on its own line — that stops the loop.`;

const seconds=()=>Date.now()/1000;
const every=/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/;

/** @param {any} ctx the fake chat socket's parts @param {any} watch the Bot Chat's watch (./watch.mjs) */
export function teamShelfOf(ctx,watch) {
 const {settings}=ctx;
 /** @type {Map<string,{goal:any,loop:any,going:boolean,timer:any}>} */ const chats=new Map();
 const of=id=>{ if(!chats.has(id)) chats.set(id,{goal:null,loop:null,going:false,timer:null}); return /** @type {any} */(chats.get(id)); };
 const control=id=>{ const {goal,loop}=of(id); return {goal:goal&&structuredClone(goal),loop:loop&&{...loop,deferred_by_goal:goal?.status==='active'},heartbeat:null,revision:goal||loop?hex(16):'',updated_at:seconds()}; };
 const changed=id=>watch.publish(id,'session.control.update',{control:control(id)});
 // One Turn of the goal at a time waits or runs, however many of the Members' Turns end meanwhile.
 const goOn=(id,hidden=false)=>{
  const chat=of(id); const goal=chat.goal; if(chat.going||goal?.status!=='active') return false;
  chat.going=true;
  setTimeout(()=>void settings.engineTurn(id,{input:goalMessage(goal),hidden,skip:()=>chat.goal!==goal||goal.status!=='active'}).then(()=>{ chat.going=false; goOn(id); due(id); }),settings.goalPause).unref?.();
  return true;
 };
 const due=id=>{
  const chat=of(id); clearTimeout(chat.timer); const loop=chat.loop;
  if(loop?.status!=='active'||loop.awaiting_response||chat.goal?.status==='active') return;
  chat.timer=setTimeout(()=>run(id),Math.max(0,loop.next_due_at*1000-Date.now())); chat.timer.unref?.();
 };
 const run=id=>{
  const chat=of(id); const loop=chat.loop;
  if(loop?.status!=='active'||loop.awaiting_response||chat.goal?.status==='active') return false;
  clearTimeout(chat.timer);
  loop.ticks_fired++; Object.assign(loop,{awaiting_response:true,last_fired_at:seconds()}); changed(id);
  void settings.engineTurn(id,{input:loopMessage(loop),skip:()=>chat.loop!==loop||loop.status!=='active'}).then(turn=>{
   loop.awaiting_response=false; loop.next_due_at=seconds()+(loop.interval_seconds||60);
   if(chat.loop!==loop) return;
   if(loop.status==='active'&&/^\s*LOOP_COMPLETE\s*[.!]?\s*$/im.test(turn.output??'')) Object.assign(loop,{status:'done',last_stop_reason:'agent signaled the task is complete'});
   else if(loop.status==='active'&&loop.times&&loop.ticks_fired>=loop.times) Object.assign(loop,{status:'done',last_stop_reason:`completed the requested ${loop.times} runs`});
   changed(id); due(id);
  });
  return true;
 };
 /** An act of the shelf's or a typed one; null for one that finds nothing. */
 const act=(id,kind,verb,why='user-paused')=>{
  const chat=of(id); const one=chat[kind];
  if(verb==='clear'||verb==='stop') { chat[kind]=null; clearTimeout(kind==='loop'?chat.timer:undefined); if(one) changed(id); due(id); return one; }
  if(!one||one.status==='done') return null;
  if(verb==='pause') Object.assign(one,{status:'paused',paused_reason:why});
  else { one.status='active'; delete one.paused_reason; if(kind==='loop') Object.assign(one,{next_due_at:seconds()}); }
  changed(id);
  if(verb==='resume'&&kind==='goal') goOn(id,true); else due(id);
  return one;
 };
 const commands={
  goal(id,arg) {
   const words=arg.trim(); const chat=of(id); const verb=words.split(/\s+/)[0].toLowerCase();
   if(!words||verb==='status') return {type:'exec',output:chat.goal?`⊙ Goal (${chat.goal.status}): ${chat.goal.title}`:'No active goal. Set one with /goal <text>.'};
   if(verb==='pause'||verb==='resume') { const goal=act(id,'goal',verb); return {type:'exec',output:goal?`${verb==='pause'?'⏸ Goal paused':'▶ Goal resumed'}: ${goal.title}`:'No goal set.'}; }
   if(words==='clear'||words==='stop'||words==='done') return {type:'exec',output:act(id,'goal','clear')?'✓ Goal cleared.':'No active goal.'};
   // Every gate removed; with `noGateClear` the Engine keeps them.
   if(words==='gate clear') { const had=chat.goal?.gates.length??0; if(!had||settings.noGateClear) return {type:'exec',output:'/goal gate clear: refused'}; chat.goal.gates=[]; changed(id); return {type:'exec',output:`✓ Cleared ${had} gate${had===1?'':'s'}.`}; }
   const {title,contract}=goalOf(words);
   chat.goal={title,status:'active',turns_used:0,max_turns:250,contract,subgoals:[],gates:[],created_at:seconds()};
   changed(id);
   return {type:'send',notice:`⊙ Goal set (250-turn budget): ${title}`,message:title};
  },
  subgoal(id,arg) {
   const {goal}=of(id); if(!goal) return {type:'exec',output:'No active goal. Set one with /goal <text>.'};
   if(!arg.trim()) return {type:'exec',output:goal.subgoals.join('\n')};
   goal.subgoals.push(arg.trim()); changed(id);
   return {type:'exec',output:`✓ Added subgoal ${goal.subgoals.length}: ${arg.trim()}`};
  },
  loop(id,arg) {
   const words=arg.trim(); const chat=of(id);
   if(!words||words==='status') return {type:'exec',output:chat.loop?`↻ Loop (${chat.loop.status}): ${chat.loop.prompt}`:'No active loop.'};
   if(['pause','resume','stop'].includes(words)) { const loop=act(id,'loop',words); return {type:'exec',output:loop?`Loop ${words}: ${loop.prompt}`:'No active loop.'}; }
   const [, until='']=/\s--until\s+([\s\S]+)$/.exec(words)??[]; const [, times='']=/\s--times\s+(\d+)/.exec(words)??[];
   const rest=words.replace(/\s--until\s+[\s\S]+$/,'').replace(/\s--times\s+\d+/,'');
   const at=every.exec(rest.split(/\s+/)[0]); const interval=at?Number(at[1]??0)*3600+Number(at[2]??0)*60+Number(at[3]??0):0;
   chat.loop={prompt:interval?rest.replace(/^\S+\s+/,''):rest,status:'active',mode:interval?'interval':'self_paced',interval_seconds:interval,current_delay:interval,times:Number(times)||0,until,max_ticks:100,
    ticks_fired:0,created_at:seconds(),last_fired_at:0,next_due_at:seconds(),awaiting_response:false};
   changed(id); due(id);
   return {type:'exec',output:`↻ Loop set (${cadence(chat.loop)}): ${chat.loop.prompt}`};
  },
 };
 return {
  commands,
  /** A Turn of the chat ended: the goal it was for counts it and goes on. */
  ended(id) {
   const goal=chats.get(id)?.goal; if(goal?.status!=='active') return;
   goal.turns_used++;
   if(goal.turns_used>=goal.max_turns) Object.assign(goal,{status:'paused',paused_reason:`turn budget exhausted (${goal.turns_used}/${goal.max_turns})`});
   changed(id); goOn(id);
  },
  /** The Engine's own pause of the goal at a person's Stop. */
  interrupted:id=>act(id,'goal','pause','Interrupted by user. Use /goal resume to continue.'),
  /** The plugin's pause of what stands round a Stop (team_watch.py `pause`). */
  hold:(id,kinds)=>{ for(const kind of kinds) if(of(id)[kind]?.status==='active') act(id,kind,'pause'); },
  control,act,
  state:{
   control:(/** @type {string} */ id)=>control(id),
   run:(/** @type {string} */ id)=>run(id),
   // The goal's next Turn asked for now, as at a Turn's end: whether one begins.
   goOn:(/** @type {string} */ id)=>goOn(id),
   /** A test lays the goal or the loop as the Engine would have it. */
   set:(/** @type {string} */ id,/** @type {any} */ given)=>{ Object.assign(of(id),given); changed(id); },
   /** The goal changed with no watch told. */
   unseen:(/** @type {string} */ id,/** @type {any} */ more)=>{ Object.assign(of(id).goal,more); },
   clear:(/** @type {string} */ id)=>{ act(id,'goal','clear'); act(id,'loop','stop'); },
  },
 };
}
