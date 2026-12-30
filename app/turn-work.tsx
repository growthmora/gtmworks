'use client';
// What an Agent did in a Turn, in the order it happened (#5523; design-reference-conversation/NOTES.md "Where each part sits in a
// Turn"): a thinking line, the calls it led to, the next thinking line, the next calls. One drawing for the Turn at work and the
// stored reply, in a private Conversation and a Team chat. While the Agent works the newest group of calls stands open
// (`standing`); the groups before it fold, and so does every group once the reply is in, except one the person opened or closed,
// which stays as they left it. A long Turn shows its newest rounds (lib/conversation-rounds.mjs), and the earlier ones stand behind one line.
import { useId, useState, type ReactNode } from 'react';
import { ShellIcon } from '@/components/shell-icon';
import { counted } from '@/lib/i18n.mjs';
import { foldedRounds, turnRounds } from '@/lib/conversation-rounds.mjs';
import type { RunSteps, Thought } from '@/lib/conversations';
import { StepsList, type StepOpening, type StepsBidiText, type StepsText } from '@/app/run-steps';
import { ThinkingBlock } from '@/app/thinking-block';

// The groups of calls the person opened or closed in a live Turn, by the call each begins with, kept by the page so a Turn read
// again is drawn as they left it (app/run-activity.tsx `useLanding`).
export type Folds={held:ReadonlyMap<string,boolean>,toggled:(group:string,open:boolean)=>void};

// `thinking`: the model reasons now, so the last piece is drawn as it is written. `knowledge`: the first row of the newest group.
export function TurnWork({steps,thoughts,thinking=false,standing=false,folds,opening,knowledge,c,cb}:{steps:RunSteps,thoughts?:readonly Thought[],thinking?:boolean,standing?:boolean,folds?:Folds,opening?:StepOpening,knowledge?:ReactNode,c:StepsText,cb:StepsBidiText}) {
 const list=useId(); const [earlierShown,setEarlierShown]=useState(false);
 // A round the person opened or closed something in is not put behind the line: it stays where they left it.
 const [touched,setTouched]=useState<ReadonlySet<string>>(()=>new Set());
 // A stored Step names no call, so each round keeps the name it had in the live Turn it takes the place of, by its place (#5124).
 const [calls,setCalls]=useState<string[]>([]);
 const named=steps.list.flatMap(step=>step.call??[]);
 if(named.length&&named.join('\n')!==calls.join('\n')) setCalls(named);
 const held=calls.length===steps.list.length?calls:[];
 const callAt=(at:number)=>steps.list[at]?.call??held[at]??`${at}`;
 const rounds=turnRounds(steps.list,thoughts); const groups=rounds.filter(round=>round.steps.length); const newest=groups.at(-1);
 // Known by the call before it, which stays while its own calls come.
 const drawn=rounds.map(round=>({...round,key:round.from?callAt(round.from-1):'first'}));
 const folded=foldedRounds(rounds.length); const behind=new Set(drawn.slice(0,folded).filter(round=>!touched.has(round.key)).map(round=>round.key));
 const touch=(key:string)=>{ if(!touched.has(key)) setTouched(new Set([...touched,key])); };
 const load=opening?.load;
 return <>
  {behind.size>0&&<div className="steps"><button type="button" className="steps__toggle" aria-expanded={earlierShown} aria-controls={list} onClick={()=>setEarlierShown(!earlierShown)}>
   <span>{c('stepsEarlier',c(...counted('stepsUsed',drawn.reduce((sum,round)=>behind.has(round.key)?sum+round.steps.length:sum,0))))}</span><ShellIcon name="chevronDown" className="chev"/></button></div>}
  <div className="work" id={list}>{drawn.map((round,at)=><div key={round.key} className="work__round" hidden={behind.has(round.key)&&!earlierShown}>
   {round.thought&&<ThinkingBlock thought={round.thought} live={thinking&&at===drawn.length-1&&!round.steps.length} toggled={()=>touch(round.key)} c={c}/>}
   {!!round.steps.length&&<StepsList key={callAt(round.from)} steps={{list:round.steps,seconds:groups.length===1?steps.seconds:steps.took?.[groups.findIndex(group=>group.from===round.from)]??null}} c={c} cb={cb}
    opened={folds?.held.get(callAt(round.from))} standing={standing&&round.from===newest?.from} toggled={open=>{ touch(round.key); folds?.toggled(callAt(round.from),open); }}
    opening={opening&&load?{...opening,load:index=>load(round.from+index)}:opening} knowledge={round.from===newest?.from?knowledge:undefined}/>}
  </div>)}</div>
 </>;
}
