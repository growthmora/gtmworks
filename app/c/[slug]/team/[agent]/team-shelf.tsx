'use client';
import { useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { AgentsOlder, agentsOlder } from '@/app/agents-older';
import { ShellIcon } from '@/components/shell-icon';
import { useShelfKept } from '@/app/conversation/shelf-store';
import { GoalRow, Head, ShelfFrame } from '@/app/conversation/shelf-parts';
import { SubagentRow, useNow, useShelfSubagents, type SubagentStop } from '@/app/conversation/shelf-subagents';
import { useConversationText } from '@/app/conversation/text';
import { useI18n } from '@/lib/i18n-client';
import { counted, locale } from '@/lib/i18n.mjs';
import type { TeamShelf, TeamShelfAct } from '@/lib/engine/turns.mjs';

// The shelf above a Team chat's box (#5069, ADR 0097): the goal and the loop the Agent works on by itself, for every Member who
// reads the chat, in the private Conversation's own shelf (app/conversation/shelf-parts.tsx). What it shows is on the chat's live
// read (./team-live.ts), so each Member's follows every act without a reload. Any Member who may write pauses either, clears the
// goal and stops the loop, whoever set them; `resumes` says which of them this Member may set going again. A Viewer has no button.
// The sub-agents working on the chat are on it too (#5412), each row the private Conversation's own, and any Member who may
// write stops one.
type Loop=NonNullable<TeamShelf['loop']>;
export type ShelfResumes={goal:boolean,loop:boolean};

const unit=(value:number,name:'hour'|'minute'|'second')=>new Intl.NumberFormat(locale,{style:'unit',unit:name,unitDisplay:'short'}).format(value);
/** The time between two runs: "30 sec", "5 min", "1 hr 30 min". */
const between=(seconds:number)=>[[Math.floor(seconds/3600),'hour'],[Math.floor(seconds/60)%60,'minute'],[seconds%60,'second']].flatMap(([value,name])=>value?[unit(value as number,name as 'hour')]:[]).join(' ');
// A loop that runs less often than twice a day says the day of its next run too.
const dayAhead=12*3600;

export function TeamShelfPanel({company,agent,agentName,person,shelf,setShelf,writer,resumes}:{company:string,agent:string,agentName:string,person:string|null,shelf:TeamShelf|null,setShelf:Dispatch<SetStateAction<TeamShelf|null>>,writer:boolean,resumes:ShelfResumes}) {
 const {t}=useI18n(); const {c}=useConversationText();
 const kept=useShelfKept(person,`team-chat:${agent}`);
 const [open,setOpen]=useState<'goal'|'loop'|null>(null);
 // What a Member is asked to confirm is for the one they saw: another set in its place takes the question away.
 const [asking,setAsking]=useState<{row:'goal'|'loop',setAt:number|null}|null>(null);
 const [acting,setActing]=useState(false);
 const [failed,setFailed]=useState<{row:'goal'|'loop',error:string}|null>(null);
 const subagents=useShelfSubagents(shelf?.subagents,kept.dismissed);
 const [subOpen,setSubOpen]=useState<string|null>(null);
 const [subStops,setSubStops]=useState<Record<string,SubagentStop>>({});
 const now=useNow(subagents.working>0);
 const stopSub=async(id:string)=>{
  setSubStops(each=>({...each,[id]:'stopping'}));
  const response=await fetch('/api/team-chat-shelf',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,agent,act:'subagent.stop',subagent:id})}).catch(()=>null);
  const body=await response?.json().catch(()=>null) as {stopped?:string}|null;
  // As a private Conversation's: Stopping until the live read says it stopped, and never told as stopped when the Engine
  // found none to stop, whose shelf the live read then says.
  if(!response?.ok||body?.stopped!=='stopped') setSubStops(each=>{ const next={...each}; if(!response?.ok) next[id]='failed'; else delete next[id]; return next; });
 };
 const act=async(what:TeamShelfAct)=>{
  const row=what.startsWith('goal')?'goal':'loop'; const seen=shelf;
  setActing(true); setFailed(null);
  const response=await fetch('/api/team-chat-shelf',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,agent,act:what,setAt:seen?.[row]?.setAt??null})}).catch(()=>null);
  const body=await response?.json().catch(()=>null) as {shelf?:TeamShelf|null,error?:string}|null;
  setActing(false); setAsking(null);
  // One the live read told meanwhile is the newer of the two.
  if(response?.ok&&body&&body.shelf!==undefined) { const after=body.shelf; setShelf(now=>now===seen?after:now); }
  else setFailed({row,error:body?.error===agentsOlder||typeof body?.error==='string'&&/^(teamChat[A-Za-z]+|signedOut)$/.test(body.error)?body.error:'teamChatShelfFailed'});
 };
 const said=(row:'goal'|'loop'):ReactNode=>failed?.row!==row?null:failed.error===agentsOlder?<AgentsOlder company={company} onUpdated={()=>setFailed(null)}/>:t(failed.error);
 const row=(name:'goal'|'loop')=>({open:open===name,toggle:()=>setOpen(open===name?null:name),writer,resumes:resumes[name],acting,failed:said(name),confirm:asking?.row===name&&asking.setAt===(shelf?.[name]?.setAt??null),setConfirm:(on:boolean)=>setAsking(on?{row:name,setAt:shelf?.[name]?.setAt??null}:null)});
 const rows:ReactNode[]=[];
 if(shelf?.goal) rows.push(<GoalRow key="goal" {...row('goal')} goal={shelf.goal} agent={agentName} act={what=>void act(`goal.${what}`)}/>);
 if(shelf?.loop) rows.push(<LoopRow key="loop" {...row('loop')} loop={shelf.loop} agent={agentName} act={what=>void act(`loop.${what}`)}/>);
 for(const sub of subagents.shown) rows.push(<SubagentRow key={sub.id} sub={sub} now={now} open={subOpen===sub.id} toggle={()=>setSubOpen(subOpen===sub.id?null:sub.id)} writer={writer}
  stopping={subStops[sub.id]} stop={()=>void stopSub(sub.id)} dismiss={()=>kept.dismiss(sub.id)}/>);
 return <ShelfFrame agent={agentName} agentId={agent} kept={kept} rows={rows} holds={[shelf?.goal&&c('shelfGoal'),shelf?.loop&&t('teamShelfLoop'),subagents.working&&c(...counted('shelfFoldSubagents',subagents.working))]}/>;
}

/** A loop: its words, how often it runs, its runs of the most it may do, when the next is due and its state; opened, the whole of it,
 * what ends it and its actions. */
function LoopRow({loop,agent,open,toggle,writer,resumes,acting,failed,confirm,setConfirm,act}:{loop:Loop,agent:string,open:boolean,toggle:()=>void,writer:boolean,resumes:boolean,acting:boolean,failed:ReactNode,confirm:boolean,setConfirm:(on:boolean)=>void,act:(act:'pause'|'resume'|'stop')=>void}) {
 const {t}=useI18n(); const {c}=useConversationText();
 const state={active:c('shelfGoalActive'),waiting:t('teamShelfLoopWaiting'),paused:c('shelfGoalPaused'),done:c('shelfGoalDone')}[loop.state];
 const next=loop.next===null?null:new Date(loop.next).toLocaleString(locale,{...(loop.every!==null&&loop.every>=dayAhead?{weekday:'short'}:{}),hour:'numeric',minute:'2-digit'});
 return <li data-shelf-loop>
  <Head icon={<ShellIcon name="repeat" className="srow__ic"/>} title={loop.title} open={open} toggle={toggle} label={c(open?'shelfClose':'shelfOpen',t('teamShelfLoop'))}
   line={<span className="srow__m srow__m--loop"><span>{loop.every===null?t('teamShelfOwnPace'):t('teamShelfEvery',between(loop.every))}</span>
    <span>{loop.most===null?t('teamShelfRunsOpen',loop.runs??t('unavailable')):t('teamShelfRuns',loop.runs??t('unavailable'),loop.most)}</span>{next&&<span>{t('teamShelfNext',next)}</span>}
    <span className={`tag${loop.state==='waiting'?' tag--wait':loop.state==='active'?' tag--ink':''}`} data-loop-state={loop.state}>{loop.state==='active'&&<span className="sdot sdot--run" aria-hidden="true"/>}{state}</span></span>}/>
  {open&&<div className="sbody">
   <p className="sbody__t" dir="auto">{loop.title}</p>
   {loop.until&&<p className="sbody__m" dir="auto">{t('teamShelfLoopUntil',loop.until)}</p>}
   {loop.state==='waiting'&&<p className="sline sline--wait"><ShellIcon name="hourglass"/><span>{t('teamShelfLoopWaitingWhy')}</span></p>}
   {loop.why&&<p className="sline"><ShellIcon name={loop.state==='done'?'check':'alert'}/><span dir="auto">{c(loop.state==='done'?'shelfGoalDoneBecause':'shelfGoalPausedBecause',loop.why)}</span></p>}
   {writer&&loop.state==='paused'&&!resumes&&<p className="sbody__m">{t('teamShelfLoopResumeRole')}</p>}
   {failed&&<p className="sline sline--fail" role="alert">{failed}</p>}
   {writer&&(confirm?<div className="sconfirm" role="group"><p>{t('teamShelfLoopStopAsk',agent)}</p><div className="sacts">
     <button type="button" className="sbtn sbtn--danger" disabled={acting} onClick={()=>act('stop')}><ShellIcon name="stop"/>{t('teamShelfLoopStop')}</button>
     <button type="button" className="sbtn" disabled={acting} onClick={()=>setConfirm(false)}>{t('teamShelfLoopKeep')}</button></div></div>
    :<div className="sacts">
     {(loop.state==='active'||loop.state==='waiting')&&<button type="button" className="sbtn" disabled={acting} onClick={()=>act('pause')}><ShellIcon name="pause"/>{c('shelfGoalPause')}</button>}
     {loop.state==='paused'&&resumes&&<button type="button" className="sbtn" disabled={acting} onClick={()=>act('resume')}><ShellIcon name="play"/>{c('shelfGoalResume')}</button>}
     {/* One that ended by itself has nothing to stop: this only takes its row away. */}
     {loop.state==='done'?<button type="button" className="sbtn" disabled={acting} onClick={()=>act('stop')}><ShellIcon name="x"/>{c('shelfGoalClear')}</button>
      :<button type="button" className="sbtn" disabled={acting} onClick={()=>setConfirm(true)}><ShellIcon name="stop"/>{c('shelfProcessStop')}</button>}</div>)}
  </div>}
 </li>;
}
