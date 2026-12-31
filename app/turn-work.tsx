'use client';
// What an Agent did in a Turn, or in the part of one a steer cut (#5523, #5660): one quiet line over the reply's words, and the card under
// it, a row for each piece of thinking and each call in the order they happened. While the Agent works the line says what
// it does now and for how long, after a small moving mark, and the card is open with no press, so each row is seen as it happens
// (#5811). Once the work ends, or a steer takes the Agent on to the next part, the card folds and the same line says what was done, by
// kind (lib/conversation-work.mjs). Words written between two calls change nothing of it. The person's own press wins: a card they
// closed, or opened, or opened a row in, stays as they left it as calls come and when the reply lands. A stored reply starts closed.
// One drawing for the Turn at work and the stored reply, in a private Conversation, its first preview, a Team chat and a
// Routine's run.
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ShellIcon } from '@/components/shell-icon';
import { thoughtLabel } from '@/lib/thinking-label.mjs';
import { workDone, workRows } from '@/lib/conversation-work.mjs';
import type { RunStep, Thought } from '@/lib/conversations';
import { RunningTime } from '@/app/running-time';
import { saidOf, Step, useCallNames, type StepOpening, type StepsBidiText, type StepsText } from '@/app/run-steps';
import { ThoughtRow } from '@/app/thinking-block';

// The cards the person themselves opened or closed in a live Turn, by the part of it each is of, kept by the page so a Turn read again,
// or cut in parts by a steer, is drawn as they left it (app/run-activity.tsx `useLanding`). One open only because the Agent works in it
// is not among them.
export type Folds={held:ReadonlyMap<number,boolean>,toggled:(part:number,open:boolean)=>void};
// What a Turn at work does now: the call it makes, or none while the model thinks, and since when on the page's own clock, when that
// is known.
export type WorkingOn={call:{tool:string,label?:string}|null,since?:number};
// How many rows the card of a live Turn shows, its newest, so a Turn of a hundred calls does not push the reply away.
const newestRows=8;

const lowered=(words:string)=>words.charAt(0).toLowerCase()+words.slice(1);
/** The line at rest: what was done by kind and how many calls failed, or how long the Agent thought when it did nothing else. A call that
 * waits for a person's yes (`waiting`) is not done, and is said alone when nothing came before it. */
function saidDone(all:readonly RunStep[],thoughts:readonly Thought[],waiting:boolean,c:StepsText) {
 const steps=waiting?all.filter(step=>step.state!=='started'):all;
 if(!steps.length&&!thoughts.length&&all.length) return saidOf(all[all.length-1],c,false);
 if(!steps.length) return c(...thoughtLabel(thoughts.reduce((sum,{ms})=>sum+(ms??NaN),0)));
 const {kinds,more,failed}=workDone(steps);
 return [...kinds.map((said,at)=>at?lowered(c(...said)):c(...said)),...(more?[c('stepsMore',more)]:[]),...(failed?[c('stepsFailed',failed)]:[])].join(', ');
}

// `now`: given while the Agent works in this part, and nothing else on the page says what it does. `going`: the Turn goes on in this
// part, whatever says so, also while it waits on the person or writes its reply. `part`: which of a live Turn's
// parts it is; a stored reply names none, and keeps what the live one it takes the place of was left as. `knowledge` (#2476): the
// Company knowledge line, the card's first row; it is no call, so the line does not count it.
export function TurnWork({steps,thoughts=[],now,going=!!now,part,folds,opening,knowledge,c,cb}:{steps:readonly RunStep[],thoughts?:readonly Thought[],now?:WorkingOn,going?:boolean,part?:number,folds?:Folds,opening?:StepOpening,knowledge?:ReactNode,c:StepsText,cb:StepsBidiText}) {
 const card=useId(); const line=useRef<HTMLButtonElement>(null); const list=useRef<HTMLOListElement>(null); const nameOf=useCallNames(steps);
 // `chosen`: how the person themselves left it, if they pressed it. `from`: the first row shown, null while the newest ones are.
 // `drawn`: open once, so its rows keep what was opened in them.
 const as=(chosen?:boolean)=>({part,chosen,drawn:false,from:going||part!==undefined?null:0});
 const [left,setLeft]=useState(()=>as(part===undefined?undefined:folds?.held.get(part)));
 const rows=workRows(steps,thoughts); const open=!!rows.length&&(left.chosen??going);
 if(part!==undefined&&left.part!==part) setLeft(as(folds?.held.get(part)));
 else if(open&&!left.drawn) setLeft({...left,drawn:true});
 // Folded under the keyboard, the line takes it.
 useLayoutEffect(()=>{ if(!open&&list.current?.contains(document.activeElement)) line.current?.focus({preventScroll:true}); },[open]);
 if(!rows.length&&!now) return null;
 const from=left.from??Math.max(0,rows.length-newestRows);
 const said=now?now.call?saidOf(now.call,c,false):c('activityThinking'):saidDone(steps,thoughts,!!opening?.live,c); const running=!!opening?.live||!!now;
 const choose=(chosen:boolean,more:{from?:number|null}={})=>{ setLeft({...left,chosen,...more}); if(part!==undefined&&left.chosen!==chosen) folds?.toggled(part,chosen); };
 const press=()=>choose(!open,open?{}:{from:as().from});
 // The rows stay where they are once the person reads one, and the card with them.
 const used=()=>choose(true,{from});
 return <div className={`steps${going?' is-going':''}`}>
  <button ref={line} type="button" className={`steps__toggle${now?' is-live':''}`} disabled={!rows.length} aria-expanded={open} aria-controls={card} onClick={press}>
   {now&&<span className="dot dot--working" aria-hidden="true"/>}<bdi className="steps__said">{said}</bdi>{now&&<RunningTime since={now.since} className="steps__time" label={time=>c('activityRanFor',time)} quiet/>}{!!rows.length&&<ShellIcon name="chevronDown" className="chev"/>}
  </button>
  {/* Told to a screen reader as it changes, never its seconds. */}
  {now&&<span className="sr-only" role="status" aria-live="polite">{said}</span>}
  <ol ref={list} className="steps__list" id={card} hidden={!open}>{(open||left.drawn)&&<>
   {knowledge&&<li className="steps__note"><ShellIcon name="book"/><span>{knowledge}</span></li>}
   {from>0&&<li className="steps__note"><button type="button" className="steps__more" onClick={()=>{ line.current?.focus(); choose(true,{from:0}); }}>{c('stepsShowEarlier',from)}</button></li>}
   {rows.slice(from).map(row=>row.thought?<ThoughtRow key={`thought ${row.at}`} thought={row.thought} used={used}/>
    :<Step key={nameOf(row.at)??row.at} step={row.step} index={row.at} opening={opening} working={running} used={used} c={c} cb={cb}/>)}</>}</ol>
 </div>;
}
