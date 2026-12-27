'use client';
import { useEffect, useState } from 'react';
import { ShellIcon } from '@/components/shell-icon';
import { counted } from '@/lib/i18n.mjs';
import { rawLine } from '@/app/run-steps';
import { Relay } from '@/app/turn-cards';
import { Head } from '@/app/conversation/shelf-parts';
import { useConversationText } from '@/app/conversation/text';
import type { ShelfSubagent } from '@/lib/engine/turns.mjs';

// One sub-agent on the shelf above the box (#5412), a private Conversation's (./shelf.tsx) and a Team chat's
// (app/c/[slug]/team/[agent]/team-shelf.tsx) alike: its goal, then whether it works and for how long, how many Steps it
// made and the newest, in the words its card under the reply uses (app/turn-cards.tsx). Opened, the whole goal and its
// Steps. There is no percentage: the Engine gives none.
// Where each part of the Conversation lives: docs/conversation-code.md.

/** A time as a clock reads it: "0:42", "1:02:03". */
export const ran=(ms:number)=>{ const seconds=Math.max(0,Math.floor(ms/1000)); const hours=Math.floor(seconds/3600); const minutes=Math.floor(seconds/60)%60; const rest=String(seconds%60).padStart(2,'0');
 return hours?`${hours}:${String(minutes).padStart(2,'0')}:${rest}`:`${minutes}:${rest}`; };
/** The time now, ticking each second while `on`. */
export function useNow(on:boolean) {
 const [now,setNow]=useState(()=>Date.now());
 useEffect(()=>{ if(!on) return; const timer=setInterval(()=>setNow(Date.now()),1000); return ()=>clearInterval(timer); },[on]);
 return now;
}

/** This page's Stop of a sub-agent: on its way, or unanswered. */
type SubagentStop='stopping'|'failed';

/** The sub-agents the shelf draws: each working one, and each this page saw working, however it ended, until dismissed. One
 * already ended at the first read has no row; its card tells it. `working` counts those at work. */
export function useShelfSubagents(listed:ShelfSubagent[]|undefined,dismissed:ReadonlySet<string>) {
 const [seen,setSeen]=useState<ReadonlySet<string>>(new Set());
 const all=listed??[];
 const fresh=all.filter(sub=>sub.state==='working'&&!seen.has(sub.id));
 // Set while drawing, as React's own pattern for state that follows a prop: the draw is redone at once.
 if(fresh.length) setSeen(new Set([...seen,...fresh.map(sub=>sub.id)]));
 const shown=all.filter(sub=>sub.state==='working'||seen.has(sub.id)&&!dismissed.has(sub.id));
 return {shown,working:shown.filter(sub=>sub.state==='working').length};
}

/** The Stops this page pressed, by sub-agent. `post` sends one and says what became of it: `stopped`, once the Engine took it,
 * which reads Stopping until the shelf says it stopped; `none`, when the Engine found none to stop, as it had ended, which the
 * shelf then says and is never told as stopped; or `failed`. */
export function useSubagentStops(post:(subagent:string)=>Promise<'stopped'|'none'|'failed'>) {
 const [stops,setStops]=useState<Record<string,SubagentStop>>({});
 const stop=async(id:string)=>{
  setStops(each=>({...each,[id]:'stopping'}));
  const how=await post(id);
  if(how!=='stopped') setStops(each=>{ const next={...each}; if(how==='failed') next[id]='failed'; else delete next[id]; return next; });
 };
 return {stops,stop};
}

export function SubagentRow({sub,now,open,toggle,writer,stopping,stop,dismiss}:{sub:ShelfSubagent,now:number,open:boolean,toggle:()=>void,writer:boolean,stopping?:SubagentStop,stop:()=>void,dismiss:()=>void}) {
 const {c,cb}=useConversationText();
 const name=sub.goal.split('\n').find(line=>line.trim())?.trim()||c('subagentRelay');
 const working=sub.state==='working';
 const time=working?sub.since===null?null:ran(now-sub.since):sub.seconds===null?null:ran(sub.seconds*1000);
 const newest=sub.lines.at(-1)??(sub.last?{tool:sub.last,preview:null}:null);
 const said=working?stopping==='stopping'?c('shelfProcessStopping'):time===null?c('subagentWorking'):c('shelfSubWorking',time)
  :sub.state==='done'?time===null?c('shelfGoalDone'):c('shelfSubDone',time)
  :sub.state==='failed'?time===null?c('shelfProcessFailedNoCode'):c('shelfSubFailed',time)
  :time===null?c('shelfProcessEnded'):c('shelfSubStopped',time);
 const line=<span className={`srow__m srow__m--sub${sub.state==='failed'?' srow__m--fail':''}`}>
  {working?<span className="sdot sdot--run" aria-hidden="true"/>:<ShellIcon name={sub.state==='done'?'check':sub.state==='failed'?'alert':'stop'}/>}
  <span data-sub-state>{said}</span>{sub.count>0&&<span data-sub-count>{c(...counted('shelfFoldSteps',sub.count))}</span>}
  {working&&newest&&<span className="srow__step" data-sub-step>{rawLine(newest,c,cb)}</span>}</span>;
 const end=!writer?null:working?<button type="button" className="link-btn" aria-label={c('shelfProcessStopLabel',name)} disabled={stopping==='stopping'} onClick={stop}><ShellIcon name="stop"/>{c('shelfProcessStop')}</button>
  :<button type="button" className="link-btn" aria-label={c('shelfProcessDismissLabel',name)} onClick={dismiss}><ShellIcon name="x"/>{c('shelfProcessDismiss')}</button>;
 return <li data-shelf-subagent={sub.state} data-subagent={sub.id}>
  <Head icon={<ShellIcon name="team" className="srow__ic"/>} title={name} line={line} open={open} toggle={toggle} label={c(open?'shelfClose':'shelfOpen',name)} end={end&&<span className="srow__end">{end}</span>}/>
  {/* Shown whether the row is open or not: Stop is in its head. */}
  {stopping==='failed'&&working&&<p className="sline sline--fail srow__note" role="alert">{c('shelfProcessStopFailed')}</p>}
  {open&&<div className="sbody">
   <p className="sbody__t sbody__t--goal" dir="auto">{sub.goal}</p>
   {sub.lines.length>0&&<Relay id={`shelf-${sub.id}`} lines={sub.lines} from={0} now={working} c={c} cb={cb}/>}
  </div>}
 </li>;
}
