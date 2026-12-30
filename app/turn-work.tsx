'use client';
// What an Agent did in a Turn, in the order it happened (#5523; design-reference-conversation/NOTES.md "Where each part sits in a
// Turn"): a thinking line, the calls it led to, the next thinking line, the next calls. One drawing for the Turn at work and the
// stored reply, in a private Conversation and a Team chat. While the Agent works the newest group of calls stands open
// (`standing`); the groups before it fold, and so does every group once the reply is in, except one the person opened or closed,
// which stays as they left it. A long Turn shows its newest stretches (lib/conversation-stretches.mjs), and the earlier ones stand behind one line.
import { useId, useState, type ReactNode } from 'react';
import { ShellIcon } from '@/components/shell-icon';
import { counted } from '@/lib/i18n.mjs';
import { foldedStretches, turnStretches } from '@/lib/conversation-stretches.mjs';
import type { RunSteps, Thought } from '@/lib/conversations';
import { StepsList, useCallNames, type StepOpening, type StepsBidiText, type StepsText } from '@/app/run-steps';
import { ThinkingBlock } from '@/app/thinking-block';

// The groups of calls the person opened or closed in a live Turn, by the call each begins with, kept by the page so a Turn read
// again, or cut in parts by a steer, is drawn as they left it (app/run-activity.tsx `useLanding`). `touched`: the stretches they
// pressed something in. The line of earlier stretches is held as `earlier`.
export type Folds={held:ReadonlyMap<string,boolean>,toggled:(group:string,open:boolean)=>void,touched:ReadonlySet<string>,touch:(stretch:string)=>void};
const earlier='earlier';

// `thinking`: the model reasons now, so the last piece is drawn as it is written. `knowledge`: the first row of the newest group.
export function TurnWork({steps,thoughts,thinking=false,standing=false,folds,opening,knowledge,c,cb}:{steps:RunSteps,thoughts?:readonly Thought[],thinking?:boolean,standing?:boolean,folds?:Folds,opening?:StepOpening,knowledge?:ReactNode,c:StepsText,cb:StepsBidiText}) {
 const list=useId(); const [earlierShown,setEarlierShown]=useState(()=>folds?.held.get(earlier)??false);
 // A stretch the person opened or closed something in is not put behind the line: it stays where they left it.
 const [touched,setTouched]=useState<ReadonlySet<string>>(()=>folds?.touched??new Set());
 const nameOf=useCallNames(steps.list); const callAt=(at:number)=>nameOf(at)??`${at}`;
 const stretches=turnStretches(steps.list,thoughts); const groups=stretches.filter(stretch=>stretch.steps.length); const newest=groups.at(-1);
 // Drawn by the call before it, which stays while its own calls come; what the person pressed is known by the stretch's own first
 // call, which stays its own in the part a steer cuts, and by the call before while it has none.
 const drawn=stretches.map(stretch=>{ const key=stretch.from?callAt(stretch.from-1):'first'; const after=`after ${key}`; const own=stretch.steps.length?callAt(stretch.from):after; return {...stretch,key,own,left:touched.has(own)||touched.has(after)}; });
 const folded=foldedStretches(stretches.length); const behind=new Set(drawn.slice(0,folded).filter(stretch=>!stretch.left).map(stretch=>stretch.key));
 const touch=(own:string)=>{ if(touched.has(own)) return; setTouched(new Set([...touched,own])); folds?.touch(own); };
 const load=opening?.load;
 return <>
  {behind.size>0&&<div className="steps"><button type="button" className="steps__toggle" aria-expanded={earlierShown} aria-controls={list} onClick={()=>{ setEarlierShown(!earlierShown); folds?.toggled(earlier,!earlierShown); }}>
   <span>{c('stepsEarlier',c(...counted('stepsUsed',drawn.reduce((sum,stretch)=>behind.has(stretch.key)?sum+stretch.steps.length:sum,0))))}</span><ShellIcon name="chevronDown" className="chev"/></button></div>}
  <div className="work" id={list}>{drawn.map((stretch,at)=><div key={stretch.key} className="work__stretch" hidden={behind.has(stretch.key)&&!earlierShown}>
   {stretch.thought&&<ThinkingBlock thought={stretch.thought} live={thinking&&at===drawn.length-1&&!stretch.steps.length} toggled={()=>touch(stretch.own)} c={c}/>}
   {!!stretch.steps.length&&<StepsList key={callAt(stretch.from)} steps={{list:stretch.steps,seconds:groups.length===1?steps.seconds:steps.took?.[groups.findIndex(group=>group.from===stretch.from)]||null}} c={c} cb={cb}
    opened={folds?.held.get(callAt(stretch.from))} standing={standing&&stretch.from===newest?.from} toggled={open=>{ touch(stretch.own); folds?.toggled(callAt(stretch.from),open); }}
    opening={opening&&load?{...opening,load:index=>load(stretch.from+index)}:opening} knowledge={stretch.from===newest?.from?knowledge:undefined}/>}
  </div>)}</div>
 </>;
}
