'use client';
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { ShellIcon } from '@/components/shell-icon';
import { AgentFace } from '@/components/agent-face';
import { locale } from '@/lib/i18n.mjs';
import { useConversationText } from '@/app/conversation/text';
import type { ShelfView } from '@/lib/engine/turns.mjs';

// The parts of the shelf above the box that a private Conversation's (./shelf.tsx) and a Team chat's
// (app/c/[slug]/team/[agent]/team-shelf.tsx, #5069) both draw: its frame, a row's head and the goal's row.
type Goal=NonNullable<ShelfView['goal']>;

// A phone's width, as the frame reads it (app/frame.tsx).
const narrowQuery='(max-width: 767px)';
const onNarrow=(notify:()=>void)=>{ const media=window.matchMedia(narrowQuery); media.addEventListener('change',notify); return ()=>media.removeEventListener('change',notify); };

/** The shelf round its rows: nothing with none; one small pill while the person keeps it hidden (`kept`). `holds`: what is in it, for
 * the one row a phone starts with. */
export function ShelfFrame({agent,agentId,kept,rows,holds}:{agent:string,agentId:string|null,kept:{hidden:boolean,hide:(on:boolean)=>void},rows:ReactNode[],holds:(string|false|null|undefined|0)[]}) {
 const {c}=useConversationText();
 // On a phone the shelf starts folded into one row that says what is in it (#3706, CRITIQUE Fix 6), so the transcript keeps
 // the screen; a tap opens it for this page. A computer shows it open.
 const narrow=useSyncExternalStore(onNarrow,()=>window.matchMedia(narrowQuery).matches,()=>false);
 const [unfolded,setUnfolded]=useState(false);
 // Unfolded by a tap, the focus moves to the shelf that took the fold's place, so it is not left on a button now gone.
 const section=useRef<HTMLElement>(null);
 useEffect(()=>{ if(unfolded) section.current?.focus(); },[unfolded]);
 if(!rows.length) return null;
 if(kept.hidden) return <div className="strip"><button type="button" className="shelf-pill" data-shelf-show onClick={()=>kept.hide(false)}>
  <ShellIcon name="eye"/>{c('shelfShow',agent)}</button></div>;
 if(narrow&&!unfolded) return <div className="strip"><button type="button" className="shelf-fold" aria-expanded="false" onClick={()=>setUnfolded(true)}>
  <AgentFace agent={agentId} name={agent} size={16}/><span className="shelf-fold__t">{[c('shelfPanel',agent),...holds].filter(Boolean).join(' · ')}</span><ShellIcon name="chevronDown"/></button></div>;
 return <div className="strip"><section ref={section} tabIndex={-1} className="shelf" aria-label={c('shelfPanel',agent)} data-shelf>
  <div className="shelf__head"><h2 className="shelf__t"><AgentFace agent={agentId} name={agent} size={16}/>{c('shelfPanel',agent)}</h2>
   <button type="button" className="link-btn" aria-label={c('shelfHideLabel',agent)} onClick={()=>kept.hide(true)}><ShellIcon name="eyeOff"/>{c('shelfHide')}</button></div>
  <ul className="shelf__rows">{rows}</ul>
 </section></div>;
}

/** One row's head: what it is, then its state; a button that opens its detail in place. */
export function Head({icon,title,line,open,toggle,label,end}:{icon:ReactNode,title:string,line:ReactNode,open:boolean,toggle:()=>void,label:string,end?:ReactNode}) {
 return <div className="srow"><button type="button" className="srow__open" aria-expanded={open} aria-label={label} onClick={toggle}>
  {icon}<span className="srow__txt"><span className="srow__t" dir="auto">{title}</span>{line}</span>
  <ShellIcon name="chevronDown" className="srow__ic"/></button>{end}</div>;
}

/** The goal: its first words, its turn count and its state; opened, the whole of it, and for a `writer` its actions. `resumes`: they
 * may set it going again; `failed`: what the last act came to when it did not go. */
export function GoalRow({goal,agent,open,toggle,writer,resumes=true,acting,failed,confirm,setConfirm,act}:{goal:Goal,agent:string,open:boolean,toggle:()=>void,writer:boolean,resumes?:boolean,acting:boolean,failed:ReactNode,confirm:boolean,setConfirm:(on:boolean)=>void,act:(act:'pause'|'resume'|'clear')=>void}) {
 const {c}=useConversationText(); const state={active:'shelfGoalActive',waiting:'shelfGoalWaiting',paused:'shelfGoalPaused',blocked:'shelfGoalBlocked',done:'shelfGoalDone'}[goal.state];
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
   {failed&&<p className="sline sline--fail" role="alert">{failed}</p>}
   {writer&&(confirm?<div className="sconfirm" role="group"><p>{c('shelfGoalClearAsk',agent)}</p><div className="sacts">
     <button type="button" className="sbtn sbtn--danger" disabled={acting} onClick={()=>act('clear')}><ShellIcon name="trash"/>{c('shelfGoalClearYes')}</button>
     <button type="button" className="sbtn" disabled={acting} onClick={()=>setConfirm(false)}>{c('shelfGoalClearNo')}</button></div></div>
    :<div className="sacts">
     {(goal.state==='active'||goal.state==='waiting')&&<button type="button" className="sbtn" disabled={acting} onClick={()=>act('pause')}><ShellIcon name="pause"/>{c('shelfGoalPause')}</button>}
     {resumes&&(goal.state==='paused'||goal.state==='blocked')&&<button type="button" className="sbtn" disabled={acting} onClick={()=>act('resume')}><ShellIcon name="play"/>{c(goal.state==='blocked'?'shelfGoalTryAgain':'shelfGoalResume')}</button>}
     <button type="button" className="sbtn" disabled={acting} onClick={()=>setConfirm(true)}><ShellIcon name="x"/>{c('shelfGoalClear')}</button></div>)}
  </div>}
 </li>;
}
