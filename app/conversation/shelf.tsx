'use client';
import { readOrder } from '@/lib/read-order';
import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { ShellIcon } from '@/components/shell-icon';
import { AgentFace } from '@/components/agent-face';
import { counted, locale } from '@/lib/i18n.mjs';
import { useI18n } from '@/lib/i18n-client';
import { useConversationText } from '@/app/conversation/text';
import { useShelfKept } from '@/app/conversation/shelf-store';
import type { ShelfView } from '@/lib/engine/turns.mjs';

// The shelf above the box (#1508; spec #1460 A133, A134, A138, B11, B12; design-reference-conversation:
// 3-steer-queue-shelf.html and NOTES.md "Shelf: Mira's work"): "<Agent>'s work", the Agent's goal, its to-do list and each
// background process it started, read from the Conversation's session through gtmworks's server (app/api/
// conversation-shelf), which follows it on the Engine's socket; the page never reaches the Engine. Each row has two lines,
// what it is and its state, and opens in place. Hide makes it one small "Show <Agent>'s work" pill, remembered for the
// person in their browser (shelf-store.ts), as is each ended process they dismissed.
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
// Where each part of the Conversation lives: docs/conversation-code.md.
type Shelf=ShelfView;
type Process=Shelf['processes'][number];
type Goal=NonNullable<Shelf['goal']>;
type Todo=NonNullable<Shelf['todos']>[number];
type Act={act:'stop',process:string}|{act:'pause'|'resume'|'clear'};
// Between reads after a failure: the next read waits this long; while a process runs, the shelf is read this often.
const againAfter=5000; const runningAfter=3000;
// A shelf shown while no Turn runs is read again at this pace (#3028 review): a goal paused or cleared from another tab
// reaches the Engine, and no Turn's live read tells this tab, so it would show the old goal until the next Turn.
const idleAfter=15000;

// A phone's width, as the frame reads it (app/frame.tsx).
const narrowQuery='(max-width: 767px)';
const onNarrow=(notify:()=>void)=>{ const media=window.matchMedia(narrowQuery); media.addEventListener('change',notify); return ()=>media.removeEventListener('change',notify); };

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
     const running=!!shown?.processes.some(each=>each.state==='running');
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

// The time a running process has run, ticking each second while one runs.
function useNow(on:boolean) {
 const [now,setNow]=useState(()=>Date.now());
 useEffect(()=>{ if(!on) return; const timer=setInterval(()=>setNow(Date.now()),1000); return ()=>clearInterval(timer); },[on]);
 return now;
}
const ran=(ms:number)=>{ const seconds=Math.max(0,Math.floor(ms/1000)); const hours=Math.floor(seconds/3600); const minutes=Math.floor(seconds/60)%60; const rest=String(seconds%60).padStart(2,'0');
 return hours?`${hours}:${String(minutes).padStart(2,'0')}:${rest}`:`${minutes}:${rest}`; };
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
 const now=useNow(processes.some(each=>each.state==='running'));
 const todos=shelf?.todos??null;
 const todosActive=!!todos?.some(todo=>todo.state==='now'||todo.state==='next');
 // Set while drawing, as React's own pattern for state that follows a prop: the draw is redone at once.
 if(todosActive&&!sawActive) setSawActive(true);
 const showTodos=!!todos&&(todosActive||sawActive);
 const goal=shelf?.goal??null;
 // On a phone the shelf starts folded into one row that says what is in it (#3706, CRITIQUE Fix 6), so the transcript keeps
 // the screen; a tap opens it for this page. A computer shows it open.
 const narrow=useSyncExternalStore(onNarrow,()=>window.matchMedia(narrowQuery).matches,()=>false);
 const [unfolded,setUnfolded]=useState(false);
 // Unfolded by a tap, the focus moves to the shelf that took the fold's place, so it is not left on a button now gone.
 const section=useRef<HTMLElement>(null);
 useEffect(()=>{ if(unfolded) section.current?.focus(); },[unfolded]);
 if(!goal&&!showTodos&&!processes.length) return null;
 if(kept.hidden) return <div className="strip"><button type="button" className="shelf-pill" data-shelf-show onClick={()=>kept.hide(false)}>
  <ShellIcon name="eye"/>{c('shelfShow',agent)}</button></div>;
 if(narrow&&!unfolded) {
  const running=processes.filter(each=>each.state==='running').length;
  const said=[c('shelfPanel',agent),goal&&c('shelfGoal'),showTodos&&todos&&c(...counted('shelfFoldSteps',todos.length)),running&&c(...counted('shelfFoldRunning',running))].filter(Boolean).join(' · ');
  return <div className="strip"><button type="button" className="shelf-fold" aria-expanded="false" onClick={()=>setUnfolded(true)}>
   <AgentFace agent={agentId} name={agent} size={16}/><span className="shelf-fold__t">{said}</span><ShellIcon name="chevronDown"/></button></div>;
 }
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
 if(goal) rows.push(<GoalRow key="goal" goal={goal} agent={agent} open={open==='goal'} toggle={()=>toggle('goal')} writer={writer} acting={goalActing} failed={goalFailed} confirm={confirm} setConfirm={setConfirm} act={actGoal}/>);
 if(showTodos&&todos) rows.push(<TodosRow key="todos" todos={todos} open={open==='todos'} toggle={()=>toggle('todos')}/>);
 for(const process of processes) rows.push(<ProcessRow key={process.id} process={process} agent={agent} now={now} open={open===process.id} toggle={()=>toggle(process.id)} writer={writer}
  stopping={stopping[process.id]} stop={()=>void stop(process)} dismiss={()=>kept.dismiss(process.id)}/>);
 return <div className="strip"><section ref={section} tabIndex={-1} className="shelf" aria-label={c('shelfPanel',agent)} data-shelf>
  <div className="shelf__head"><h2 className="shelf__t"><AgentFace agent={agentId} name={agent} size={16}/>{c('shelfPanel',agent)}</h2>
   <button type="button" className="link-btn" aria-label={c('shelfHideLabel',agent)} onClick={()=>kept.hide(true)}><ShellIcon name="eyeOff"/>{c('shelfHide')}</button></div>
  <ul className="shelf__rows">{rows}</ul>
 </section></div>;
}

// One row's head: what it is, then its state; a button that opens its detail in place.
function Head({icon,title,line,open,toggle,label,end}:{icon:ReactNode,title:string,line:ReactNode,open:boolean,toggle:()=>void,label:string,end?:ReactNode}) {
 return <div className="srow"><button type="button" className="srow__open" aria-expanded={open} aria-label={label} onClick={toggle}>
  {icon}<span className="srow__txt"><span className="srow__t" dir="auto">{title}</span>{line}</span>
  <ShellIcon name="chevronDown" className="srow__ic"/></button>{end}</div>;
}

function GoalRow({goal,agent,open,toggle,writer,acting,failed,confirm,setConfirm,act}:{goal:Goal,agent:string,open:boolean,toggle:()=>void,writer:boolean,acting:boolean,failed:boolean,confirm:boolean,setConfirm:(on:boolean)=>void,act:(act:'pause'|'resume'|'clear')=>void}) {
 const {c}=useConversationText();  const state={active:'shelfGoalActive',waiting:'shelfGoalWaiting',paused:'shelfGoalPaused',blocked:'shelfGoalBlocked',done:'shelfGoalDone'}[goal.state];
 const tag=<span className={`tag${goal.state==='blocked'||goal.state==='waiting'?' tag--wait':goal.state==='active'?' tag--ink':''}`} data-goal-state={goal.state}>
  {goal.state==='active'&&<span className="sdot sdot--run" aria-hidden="true"/>}{c(state)}</span>;
 const waiting=goal.waiting?goal.waiting.reason?c('shelfGoalWaitingFor',goal.waiting.reason):goal.waiting.kind==='until'&&goal.waiting.until
  ?c('shelfGoalWaitingUntil',new Date(goal.waiting.until).toLocaleTimeString(locale,{hour:'numeric',minute:'2-digit'})):c(goal.waiting.kind==='session'?'shelfGoalWaitingSession':'shelfGoalWaitingProcess'):null;
 const why=goal.why?c(goal.state==='blocked'?'shelfGoalBlockedBecause':goal.state==='done'?'shelfGoalDoneBecause':'shelfGoalPausedBecause',goal.why):null;
 const label={outcome:'shelfGoalOutcome',verification:'shelfGoalVerification',constraints:'shelfGoalConstraints',boundaries:'shelfGoalBoundaries',stopWhen:'shelfGoalStopWhen'};
 return <li data-shelf-goal>
  <Head icon={<ShellIcon name="spark" className="srow__ic"/>} title={goal.title} open={open} toggle={toggle} label={c(open?'shelfClose':'shelfOpen',c('shelfGoal'))}
   line={<span className="srow__m">{goal.most>0&&<span>{c('shelfGoalTurns',goal.turns,goal.most)}</span>}{tag}</span>}/>
  {open&&<div className="sbody">
   <p className="sbody__t" dir="auto">{goal.title}</p>
   {waiting&&<p className="sline sline--wait"><ShellIcon name="hourglass"/><span dir="auto">{waiting}</span></p>}
   {why&&<p className={`sline${goal.state==='blocked'?' sline--wait':''}`}><ShellIcon name={goal.state==='done'?'check':'alert'}/><span dir="auto">{why}</span></p>}
   {(goal.criteria.length>0||goal.subgoals.length>0)&&<><p className="sbody__h">{c('shelfGoalDoneWhen')}</p>
    <ul className="schecks">{goal.criteria.map(each=><li key={each.kind}><ShellIcon name="check"/><span dir="auto"><span className="schecks__k">{c(label[each.kind])}: </span>{each.text}</span></li>)}
     {goal.subgoals.map((each,at)=><li key={`sub-${at}`}><ShellIcon name="check"/><span dir="auto"><span className="schecks__k">{c('shelfGoalSubgoal')}: </span>{each}</span></li>)}</ul></>}
   {failed&&<p className="sline sline--fail" role="alert">{c('shelfGoalFailed',agent)}</p>}
   {writer&&(confirm?<div className="sconfirm" role="group"><p>{c('shelfGoalClearAsk',agent)}</p><div className="sacts">
     <button type="button" className="sbtn sbtn--danger" disabled={acting} onClick={()=>act('clear')}><ShellIcon name="trash"/>{c('shelfGoalClearYes')}</button>
     <button type="button" className="sbtn" disabled={acting} onClick={()=>setConfirm(false)}>{c('shelfGoalClearNo')}</button></div></div>
    :<div className="sacts">
     {(goal.state==='active'||goal.state==='waiting')&&<button type="button" className="sbtn" disabled={acting} onClick={()=>act('pause')}><ShellIcon name="pause"/>{c('shelfGoalPause')}</button>}
     {(goal.state==='paused'||goal.state==='blocked')&&<button type="button" className="sbtn" disabled={acting} onClick={()=>act('resume')}><ShellIcon name="play"/>{c(goal.state==='blocked'?'shelfGoalTryAgain':'shelfGoalResume')}</button>}
     <button type="button" className="sbtn" disabled={acting} onClick={()=>setConfirm(true)}><ShellIcon name="x"/>{c('shelfGoalClear')}</button></div>)}
  </div>}
 </li>;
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
