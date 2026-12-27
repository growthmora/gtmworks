'use client';
import { readOrder } from '@/lib/read-order';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ShellIcon } from '@/components/shell-icon';
import { counted } from '@/lib/i18n.mjs';
import { useConversationText } from '@/app/conversation/text';
import { useShelfKept } from '@/app/conversation/shelf-store';
import { GoalRow, Head, ShelfFrame } from '@/app/conversation/shelf-parts';
import { ran, SubagentRow, useNow, useShelfSubagents, type SubagentStop } from '@/app/conversation/shelf-subagents';
import type { ShelfView } from '@/lib/engine/turns.mjs';

// The shelf above the box (#1508; spec #1460 A133, A134, A138, B11, B12; design-reference-conversation:
// 3-steer-queue-shelf.html and NOTES.md "Shelf: Mira's work"): "<Agent>'s work", the Agent's goal, its to-do list, each
// working sub-agent (#5412) and each background process it started, read from the Conversation's session through gtmworks's server (app/api/
// conversation-shelf), which follows it on the Engine's socket; the page never reaches the Engine. Each row has two lines,
// what it is and its state, and opens in place. Hide makes it one small "Show <Agent>'s work" pill, remembered for the
// person in their browser (shelf-store.ts), as is each ended process or sub-agent they dismissed.
//  - A sub-agent (./shelf-subagents.tsx): after the to-do list; Stop on it stops that one alone.
//  - A background process: running with its time so far and Stop, which goes through "Stopping…" to "Stopped by you";
//    ended, "Finished · exit code 0" or "Failed · exit code 1", with Dismiss. Opened, its command and its output.
//  - "Will resume when N background tasks finish" leads the shelf when no Turn runs and processes the Agent asked to be
//    told of still run: the Engine begins a Turn of its own as each ends (section 13 of the probe, line 20.4).
//  - The goal: its first words, its turn count and its state; opened, the whole goal, what it waits on or why it stopped,
//    its criteria under "Done when", and Pause, Resume (Try again when blocked) and Clear, which asks once in place. The
//    Engine keeps no count of criteria met, so none is shown (written on #1460).
//  - The to-do list: the to-do the Agent is on now, "N of M done" and a thin bar; opened, every to-do with its mark. A
//    finished list shows while this page saw it being worked on; one read already finished is the sidebar's "Tasks
//    completed" instead.
// Its frame and its goal's row are ./shelf-parts.tsx, which a Team chat's shelf draws too.
// Where each part of the Conversation lives: docs/conversation-code.md.
type Shelf=ShelfView;
type Process=Shelf['processes'][number];
type Todo=NonNullable<Shelf['todos']>[number];
type Act={act:'stop',process:string}|{act:'stopSubagent',subagent:string}|{act:'pause'|'resume'|'clear'};
// Between reads after a failure: the next read waits this long; while a process runs or a sub-agent works, the shelf is
// read this often.
const againAfter=5000; const runningAfter=3000;
// A shelf shown while no Turn runs is read again at this pace (#3028 review): a goal paused or cleared from another tab
// reaches the Engine, and no Turn's live read tells this tab, so it would show the old goal until the next Turn.
const idleAfter=15000;

// The Turn's live read (app/conversation/engine-run.ts) says when the shelf changed (`{shelf}`, #3028): the shelf of that
// Conversation is read again then. Its first read's number, `seen`, goes back on the live read so a change heard between
// the two is told and a Turn that touches no shelf part sends no shelf line (#3891).
const changes=new Map<string,Set<()=>void>>();
const seenByConversation=new Map<string,number>();
export function shelfChanged(conversation:string) { for(const heard of changes.get(conversation)??[]) heard(); }
export const shelfSeenOf=(conversation:string)=>seenByConversation.get(conversation);
function onShelfChange(conversation:string,heard:()=>void) {
 const set=changes.get(conversation)??new Set(); set.add(heard); changes.set(conversation,set);
 return ()=>{ set.delete(heard); if(!set.size) changes.delete(conversation); };
}

// Where this page's Stop of a process got to: on its way, ended by it, not this Conversation's, or unanswered.
type StopState='stopping'|'stopped'|'gone'|'failed';
async function post(company:string,conversation:string,act:Act):Promise<{error?:string,stopped?:string}|null> {
 try {
  const answer=await fetch('/api/conversation-shelf',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({company,conversation,...act})});
  const body=await answer.json().catch(()=>({})) as {error?:string,stopped?:string};
  return answer.ok?body:{error:body.error??'conversationFailed'};
 } catch { return null; }
}

// The shelf as the server reads it, which answers at once (#3028): no read is held open waiting for a change, so the
// page never holds more of the browser's few connections than its live reads. It is read again when the Turn's live read
// says it changed (shelfChanged), and every few seconds while a process runs, since the Engine tells no process's end,
// or a sub-agent works, whose Steps mark nothing (#3891, #5412),
// and every 15 seconds while one is shown with no Turn running (`idleAfter`). A Conversation with no session yet answers
// no shelf, and is read again shortly while a Turn runs, since its first Turn makes the session. Each wait ends when the
// page leaves; a Turn beginning or ending only re-times the wait, without reading the shelf again (#3891).
function useShelf(company:string,conversation:string,busy:boolean) {
 const [shelf,setShelf]=useState<Shelf|null>(null);
 const [nudge,setNudge]=useState(0);
 const busyRef=useRef(busy); const rewake=useRef<()=>void>(()=>{});
 useEffect(()=>{ if(busyRef.current===busy) return; busyRef.current=busy; rewake.current(); },[busy]);
 useEffect(()=>{
  const stop=new AbortController(); const reads=readOrder();
  // A change told while a read is on its way is kept, so the next wait does not wait for it.
  let wake=()=>{}; let changed=false;
  const off=onShelfChange(conversation,()=>{ changed=true; wake(); });
  // Until the shelf changed, the wait next asks for has passed (none: wait for a change or a Turn's end), or the page left.
  const rest=(next:()=>number|null)=>new Promise<void>(resolve=>{
   if(changed) { resolve(); return; }
   let timer:ReturnType<typeof setTimeout>|undefined;
   const done=()=>{ if(timer) clearTimeout(timer); stop.signal.removeEventListener('abort',done); wake=()=>{}; rewake.current=()=>{}; resolve(); };
   const arm=()=>{ if(timer) { clearTimeout(timer); timer=undefined; } const ms=next(); if(ms!==null) timer=setTimeout(done,ms); };
   wake=()=>{ changed=true; done(); };
   rewake.current=arm;
   stop.signal.addEventListener('abort',done,{once:true});
   arm();
  });
  void (async()=>{
   while(!stop.signal.aborted) {
    changed=false;
    try {
     const query=new URLSearchParams({company,conversation});
     const taken=await reads.take(async signal=>{
      const answer=await fetch(`/api/conversation-shelf?${query}`,{signal,cache:'no-store'});
      return answer.ok?await answer.json() as {shelf?:Shelf|null,seen?:number}:null;
     },stop.signal);
     const body=taken?.answer;
     if(!body) throw new Error('unread');
     if(typeof body.seen==='number') seenByConversation.set(conversation,body.seen);
     const shown=body.shelf??null; setShelf(shown);
     const running=!!shown?.processes.some(each=>each.state==='running')||!!shown?.subagents?.some(each=>each.state==='working');
     await rest(()=>running?runningAfter:shown&&!busyRef.current?idleAfter:shown||!busyRef.current?null:againAfter);
    } catch {
     if(stop.signal.aborted) return;
     await rest(()=>againAfter);
    }
   }
  })();
  return ()=>{ off(); stop.abort(); rewake.current=()=>{}; };
 },[company,conversation,nudge]);
 return {shelf,read:()=>setNudge(count=>count+1)};
}

const firstLine=(text:string)=>text.split('\n').find(line=>line.trim())?.trim()??text;

/** The shelf above the box: shown while the Agent has work to show, for the Conversation's own person. `busy` while a Turn
 * runs; `writer` acts (Stop, Dismiss, the goal's actions); `person` is whose browser keeps it hidden. */
export function ShelfPanel({company,conversation,agent,agentId,person,busy,writer}:{company:string,conversation:string,agent:string,agentId:string|null,person:string,busy:boolean,writer:boolean}) {
 const {c}=useConversationText();
 const {shelf,read}=useShelf(company,conversation,busy);
 const kept=useShelfKept(person,conversation);
 const [open,setOpen]=useState<string|null>(null);
 const [stopping,setStopping]=useState<Record<string,StopState>>({});
 const [goalFailed,setGoalFailed]=useState(false);
 const [goalActing,setGoalActing]=useState(false);
 const [confirm,setConfirm]=useState(false);
 // A to-do list this page saw being worked on shows once finished too; one already finished at the first read does not.
 const [sawActive,setSawActive]=useState(false);
 const processes=(shelf?.processes??[]).filter(each=>!kept.dismissed.has(each.id));
 const subagents=useShelfSubagents(shelf?.subagents,kept.dismissed);
 const [subStops,setSubStops]=useState<Record<string,SubagentStop>>({});
 const now=useNow(subagents.working>0||processes.some(each=>each.state==='running'));
 const todos=shelf?.todos??null;
 const todosActive=!!todos?.some(todo=>todo.state==='now'||todo.state==='next');
 // Set while drawing, as React's own pattern for state that follows a prop: the draw is redone at once.
 if(todosActive&&!sawActive) setSawActive(true);
 const showTodos=!!todos&&(todosActive||sawActive);
 const goal=shelf?.goal??null;
 const resumes=busy?0:processes.filter(each=>each.resumes).length;
 const toggle=(id:string)=>setOpen(open===id?null:id);
 const stop=async(process:Process)=>{
  setStopping(now=>({...now,[process.id]:'stopping'}));
  const answer=await post(company,conversation,{act:'stop',process:process.id});
  // Stopped by this click, or already ended (the read again shows how), or not this Conversation's, or no answer.
  const stopped=answer&&!answer.error?answer.stopped==='stopped'?'stopped':undefined:answer?.error==='shelfProcessGone'?'gone':'failed';
  setStopping(now=>{ const next={...now}; if(stopped) next[process.id]=stopped; else delete next[process.id]; return next; });
  read();
 };
 const stopSub=async(id:string)=>{
  setSubStops(now=>({...now,[id]:'stopping'}));
  const answer=await post(company,conversation,{act:'stopSubagent',subagent:id});
  // Taken: it reads Stopping until the shelf says it stopped. One the Engine found none of had ended: the shelf is read
  // again and says how, and it is never told as stopped.
  if(!answer||answer.error||answer.stopped!=='stopped') setSubStops(now=>{ const next={...now}; if(!answer||answer.error) next[id]='failed'; else delete next[id]; return next; });
  read();
 };
 const actGoal=async(act:'pause'|'resume'|'clear')=>{
  setGoalActing(true); setGoalFailed(false);
  const answer=await post(company,conversation,{act});
  setGoalActing(false); setConfirm(false);
  if(!answer||answer.error) setGoalFailed(true);
  read();
 };
 const rows:ReactNode[]=[];
 if(resumes) rows.push(<li key="resumes" className="srow"><div className="srow__open"><ShellIcon name="hourglass" className="srow__ic"/>
  <span className="srow__txt"><span className="srow__t" role="status">{c(...counted('shelfResumes',resumes))}</span></span></div></li>);
 if(goal) rows.push(<GoalRow key="goal" goal={goal} agent={agent} open={open==='goal'} toggle={()=>toggle('goal')} writer={writer} acting={goalActing} failed={goalFailed&&c('shelfGoalFailed',agent)} confirm={confirm} setConfirm={setConfirm} act={actGoal}/>);
 if(showTodos&&todos) rows.push(<TodosRow key="todos" todos={todos} open={open==='todos'} toggle={()=>toggle('todos')}/>);
 for(const sub of subagents.shown) rows.push(<SubagentRow key={sub.id} sub={sub} now={now} open={open===sub.id} toggle={()=>toggle(sub.id)} writer={writer}
  stopping={subStops[sub.id]} stop={()=>void stopSub(sub.id)} dismiss={()=>kept.dismiss(sub.id)}/>);
 for(const process of processes) rows.push(<ProcessRow key={process.id} process={process} agent={agent} now={now} open={open===process.id} toggle={()=>toggle(process.id)} writer={writer}
  stopping={stopping[process.id]} stop={()=>void stop(process)} dismiss={()=>kept.dismiss(process.id)}/>);
 const running=processes.filter(each=>each.state==='running').length;
 return <ShelfFrame agent={agent} agentId={agentId} kept={kept} rows={rows}
  holds={[goal&&c('shelfGoal'),showTodos&&todos&&c(...counted('shelfFoldSteps',todos.length)),subagents.working&&c(...counted('shelfFoldSubagents',subagents.working)),running&&c(...counted('shelfFoldRunning',running))]}/>;
}

function TodosRow({todos,open,toggle}:{todos:Todo[],open:boolean,toggle:()=>void}) {
 const {c}=useConversationText();
 const left=todos.filter(todo=>todo.state!=='dropped'); const done=left.filter(todo=>todo.state==='done').length;
 const now=todos.find(todo=>todo.state==='now')??todos.find(todo=>todo.state==='next');
 const title=now?c('shelfTodosNow',now.text):c('shelfTodosAllDone');
 const mark={done:'passed',now:'todoNow',next:'todo',dropped:'x'} as const;
 const word={done:'shelfTodoDone',now:'shelfTodoNow',next:'shelfTodoNext',dropped:'shelfTodoDropped'} as const;
 // Nested to-dos sit under their parent, as the Engine names it.
 const depth=(todo:Todo,seen=0):number=>{ const parent=todo.parent&&todos.find(each=>each.id===todo.parent); return parent&&seen<4?1+depth(parent,seen+1):0; };
 return <li data-shelf-todos>
  <Head icon={<ShellIcon name="checklist" className="srow__ic"/>} title={title} open={open} toggle={toggle} label={c(open?'shelfClose':'shelfOpen',c('shelfTodos'))}
   line={<span className="srow__m"><span data-todo-count>{c('shelfTodosCount',done,left.length)}</span>
    <span className="sprog" aria-hidden="true"><span className="sprog__fill" style={{'--p':left.length?done/left.length:0} as CSSProperties}/></span></span>}/>
  {open&&<div className="sbody"><ul className="schecks">{todos.map(todo=><li key={todo.id} className={`is-${todo.state}`} data-todo={todo.state} style={{paddingInlineStart:`${depth(todo)*16}px`}}>
   <ShellIcon name={mark[todo.state]}/><span dir="auto">{todo.text}<span className="sr-only"> ({c(word[todo.state])})</span></span></li>)}</ul></div>}
 </li>;
}

function ProcessRow({process,agent,now,open,toggle,writer,stopping,stop,dismiss}:{process:Process,agent:string,now:number,open:boolean,toggle:()=>void,writer:boolean,stopping?:StopState,stop:()=>void,dismiss:()=>void}) {
 const {c}=useConversationText();
 const name=firstLine(process.command);
 const running=process.state==='running'&&stopping!=='stopped';
 const line=running?stopping==='stopping'?<span className="srow__m">{c('shelfProcessStopping')}</span>
  :<span className="srow__m"><span className="sdot sdot--run" aria-hidden="true"/>{c('shelfProcessRunning',process.since?ran(now-process.since):'0:00')}</span>
  :process.state==='stopped'||stopping==='stopped'?<span className="srow__m">{c(stopping==='stopped'?'shelfProcessStopped':'shelfProcessEnded')}</span>
  :process.state==='done'?<span className="srow__m"><ShellIcon name="check"/>{c('shelfProcessDone',process.exitCode??0)}</span>
  :<span className="srow__m srow__m--fail"><ShellIcon name="alert"/>{process.exitCode===null?c('shelfProcessFailedNoCode'):c('shelfProcessFailed',process.exitCode)}</span>;
 const end=writer?running?<button type="button" className="link-btn" aria-label={c('shelfProcessStopLabel',name)} disabled={stopping==='stopping'} onClick={stop}><ShellIcon name="stop"/>{c('shelfProcessStop')}</button>
  :<button type="button" className="link-btn" aria-label={c('shelfProcessDismissLabel',name)} onClick={dismiss}><ShellIcon name="x"/>{c('shelfProcessDismiss')}</button>:null;
 return <li data-shelf-process={process.state} data-process-command={name}>
  <Head icon={<ShellIcon name="terminal" className="srow__ic"/>} title={name} line={line} open={open} toggle={toggle} label={c(open?'shelfClose':'shelfOpen',name)} end={end&&<span className="srow__end">{end}</span>}/>
  {/* Shown whether the row is open or not: Stop is in its head. */}
  {(stopping==='failed'||stopping==='gone')&&<p className="sline sline--fail srow__note" role="alert">{c(stopping==='gone'?'shelfProcessGone':'shelfProcessStopFailed')}</p>}
  {open&&<div className="sbody">
   {running&&process.resumes&&<p className="sbody__m">{c('shelfProcessResumes',agent)}</p>}
   <p className="sbody__h">{c('shelfProcessCommand')}</p><pre className="scode">{process.command}</pre>
   <p className="sbody__h">{c('shelfProcessOutput')}</p>{process.output?<pre className="scode">{process.output}</pre>:<p className="sbody__m">{c('shelfProcessNoOutput')}</p>}
  </div>}
 </li>;
}
