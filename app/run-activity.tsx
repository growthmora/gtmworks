'use client';
// While an Agent works, its reader sees what it is doing, step by step (#646; design-reference: syncActivityKey, the live
// activity line, and stepsHTML): the line under the transcript names the Agent and the step it is on now, and the steps
// it finished in this Run fill the turn's steps list (app/run-steps.tsx) before the reply lands. Both come from the open
// Run's tool calls as the Engine streams them, a Conversation's from its own live read (app/api/conversation-live), with
// the words of its own catalogue. Before the Run's first view the line reads "Thinking" (#756), and it never falls
// back to another line (#763, vault decision 0071): a stream that ends, cannot be read or no longer knows the Run keeps
// what the line shows until the reply is drawn.
import { useState, type ReactNode } from 'react';
import { AgentFace } from '@/components/agent-face';
import { useAgentState } from '@/app/sidebar-live';
import { rawLine, type StepsBidiText, type StepsText } from '@/app/run-steps';
import { RunningTime } from '@/app/running-time';
import type { LiveView } from '@/lib/live-steps.mjs';
import type { StepDetail } from '@/lib/step-detail.mjs';
import { anyAgent, takeFileTags } from '@/lib/media-tags.mjs';
import { AgentBubble, ReplyTurn } from '@/app/agent-reply';
import { TurnWork, type Folds } from '@/app/turn-work';
import { withoutQuestions } from '@/lib/conversation-stretches.mjs';
import type { RunStep, Thought } from '@/lib/conversations';

// The Run's view while the place it works in waits on it, null while there is none to draw: nothing works, or no Run has
// reached the Engine yet, which the line reads as "Thinking" (#756). A view stays drawn once its Run's events end
// (`ended`), and also when the stream is cut, refused or never answers, until the reply lands (#763).
// On the Engine's socket (#1549) it says when its Turn began (`since`) and when the call made now started (its `since`), on
// the page's own clock, and once its end was read, when that was (`until`), which stops the count; `calls` holds each
// call's start by its name, so a view read again that names no call made now forgets none.
type OnClock={since?:number};
export type LiveRun=Omit<LiveView,'now'>&{now:(NonNullable<LiveView['now']>&OnClock)|null,ended?:true,until?:number,calls?:Record<string,number>}&OnClock;

// The words of a reply being written, as they are drawn. A MEDIA line (ADR 0028) names a file, listed under the reply once it
// lands (#880): it is never shown as words, nor is a bare path in an Agent's work folder (#1319). The page holds no profile,
// and this view serves nothing, so a path in any Agent's work folder is hidden here.
const wordsOf=(reply:string|undefined)=>reply?takeFileTags(reply,anyAgent).body:'';

// The reply that lands after live steps (#646) or live words (#4775) were drawn takes their place: the turn it is drawn in
// does not rise in again, then or as a later one lands.
// `newest` is the newest reply now, `reply` the words of the one being written. A Run whose events ended is over once a
// newer reply lands, so its view is no longer drawn, though the place may still wait on a next Run (a queued turn, or the
// next Agent a message called) that is not read yet; a Run still streaming is never taken for over, whatever else the
// place draws meanwhile. A Run drawn live has landed once it is drawn no more: nothing works, it is over, or the place
// follows another Run already. The groups of its Steps the person opened or closed are kept here, per Run (`folds`, #5523), so a
// read again of the same Run draws them as they were. Kept as state from the render before, as React keeps it.
// `tookPlaceOf` (#5124): the Run whose live turn a stored reply replaced in one draw, whose key it keeps, so its elements
// stay under a press. A reply drawn before its live turn went keeps its own, and a Run drawn live again takes its key back.
export function useLanding<Id>({working,live,reply,newest}:{working:boolean,live:LiveRun|null,reply?:string,newest:Id|null}) {
 const [shown,setShown]=useState<string|null>(null); const [landed,setLanded]=useState<ReadonlySet<Id>>(()=>new Set());
 const [left,setLeft]=useState<{run:string,held:ReadonlyMap<string,boolean>,touched:ReadonlySet<string>}|null>(null);
 const [ended,setEnded]=useState<{run:string,newest:Id|null}|null>(null);
 if(live?.ended&&ended?.run!==live.run) setEnded({run:live.run,newest});
 const [seen,setSeen]=useState(newest); const [places,setPlaces]=useState<ReadonlyMap<string,Id>>(()=>new Map());
 if(seen!==newest) setSeen(newest);
 const over=!!live?.ended&&ended?.run===live.run&&ended.newest!==newest;
 const drawn=working&&!over?live:null;
 if(shown!==null&&shown!==drawn?.run) {
  setShown(null);
  if(newest!==null) { setLanded(new Set([...landed,newest])); if(newest!==seen) setPlaces(new Map([...places,[shown,newest]])); }
 }
 else if(drawn&&shown===null&&(drawn.steps.length||wordsOf(reply))) setShown(drawn.run);
 const run=live?.run??null;
 const leftIn=(now:typeof left)=>now?.run===run?now:{held:new Map<string,boolean>(),touched:new Set<string>()};
 const folds:Folds={held:leftIn(left).held,touched:leftIn(left).touched,
  toggled:(group,open)=>{ if(run!==null) setLeft(now=>({run,touched:leftIn(now).touched,held:new Map([...leftIn(now).held,[group,open]])})); },
  touch:stretch=>{ if(run!==null) setLeft(now=>({run,held:leftIn(now).held,touched:new Set([...leftIn(now).touched,stretch])})); }};
 return {view:over?null:live,folds,landed:(id:Id)=>landed.has(id),
  tookPlaceOf:(id:Id)=>[...places].find(([held,reply])=>reply===id&&held!==drawn?.run)?.[0]};
}

// The line under the transcript while an Agent works: the live line, "Thinking" while no Run's view is drawn yet (#756).
// One element across them, so the first view read does not rise in over "Thinking". A turn that waits behind another
// person's Run says whom the Agent works for (`working`), after the line.
const beforeTheRun:LiveRun={run:'',steps:[],now:null};
// `senderAbove` (#4442): the live Turn's sender line stands just above and shows the name, so the line keeps it for a screen
// reader alone.
// `thinking` (#1487): the model reasons now, after a Step too, so the line says "Thinking" rather than "Writing the reply".
// `summing` (#5481): the Engine sums up the earlier Conversation before it answers, which can take minutes, and the line says so.
// `asks` (#4665): the Turn waits on a person for a box, a permission or an answer, and the line says so in place of a tool's name
// and a time that counts nobody's work.
export function WorkingLine({view,senderAbove,writing,thinking,wait,summing,asks,working,agent,face,c,cb}:{view:LiveRun|null,senderAbove?:boolean,writing?:boolean,thinking?:boolean,wait?:string,summing?:boolean,asks?:boolean,working?:ReactNode,agent:string,face:string,c:StepsText,cb:StepsBidiText}) {
 if(asks) return <p className="activity convo-status" role="status" aria-live="polite" data-live data-asks>
  <span className="dot dot--waiting" aria-hidden="true"/><span aria-hidden="true"><AgentFace agent={face} size={16}/></span>
  <bdi className={`activity__who${senderAbove?' sr-only':''}`}>{agent}</bdi><span className="activity__t">{c('activityAsks')}</span>
 </p>;
 return <ActivityLine view={view??beforeTheRun} senderAbove={senderAbove} writing={writing} thinking={thinking} wait={wait} summing={summing} working={working} agent={agent} face={face} c={c} cb={cb}/>;
}

// The live line (design-reference: .activity): the working dot, the Agent's face and name, then its step now as the steps
// list reads it (Hermes's label of the call, or the tool and the Engine's preview), "Writing the reply" between calls and
// after the last one, and
// "Thinking" before the first. Each new step rises in and breathes (`is-swap`); the first does not rise.
// After them, how long the Turn has run (#1549), counted each second until it ends; read by sight only, so the live region
// is not told a new number each second.
function ActivityLine({view,senderAbove=false,writing,thinking=false,wait='',summing=false,working,agent,face,c,cb}:{view:LiveRun,senderAbove?:boolean,writing?:boolean,thinking?:boolean,wait?:string,summing?:boolean,working?:ReactNode,agent:string,face:string,c:StepsText,cb:StepsBidiText}) {
 const now=view.now;
 // Hermes's own label of the call where it gave one (#1329), its raw line otherwise; opening it is the steps list's.
 const said=summing?[c('activitySumming')]:now?(now.label?[<bdi key="tool">{now.label}</bdi>]:rawLine(now,c,cb)):[c((view.steps.length||writing)&&!thinking?'activityWriting':'activityThinking')];
 const key=summing?'summing':now?`${view.steps.length}:${now.tool}:${now.label??now.preview??''}`:`${view.steps.length}:${thinking?'thinking':'none'}`;
 const [first]=useState(key);
 return <p className="activity convo-status" role="status" aria-live="polite" data-live>
  <span className="dot dot--working" aria-hidden="true"/><span aria-hidden="true"><AgentFace agent={face} size={16}/></span>
  <bdi className={`activity__who${senderAbove?' sr-only':''}`}>{agent}</bdi>
  {/* The Engine's own words while a provider makes the Turn wait (#2520), in place of the step: they say what it waits on. */}
  {wait?<bdi key="wait" className="activity__t activity__wait" dir="auto" data-wait>{wait}</bdi>:<span key={key} className={`activity__t shimmer${key!==first?' is-swap':''}`}>{said}…</span>}
  <RunningTime since={view.since} until={view.until} className="activity__time" label={time=>c('activityRanFor',time)} quiet/>
  {working&&<span className="activity__for">{working}</span>}
 </p>;
}

// The Agent's turn while it works, from the moment the person sent (#694): its sender line, then its thinking so far (`thoughts`,
// #1487) and the steps it finished (`view`, null until the Run's live read answers) in the order they happened (#5523), the last
// piece of thinking live while the model reasons now (`thinking`), the newest group of steps open (`standing`), and each group as
// the person left it for this Run (`folds`). `reply` (#876): the reply's words so far, as the model writes them.
// `children`: what the Run waits on its person for, drawn under its words (#878: a question or a request to act).
// `details` (#1475): what each call of the open Turn opens to, by its `call`, as its live read sent it; the call made now
// (a Turn on the socket names its calls) is drawn running at the end of the list, so it opens to its arguments and fills in its answer once it ends.
// Called by Turn (app/conversation/turn.tsx), never drawn as a component of its own: the stored reply is the same Turn, so
// what is pressed or open in the live one stays (#5124).
export type LiveReply={view:LiveRun|null,agent:string,face:string,standing?:boolean,folds:Folds,reply?:string,thoughts?:readonly Thought[],thinking?:boolean,before?:Map<string,number>,details?:ReadonlyMap<string,StepDetail>,boards?:ReactNode,questions?:ReactNode,children?:ReactNode};
export function liveReply({view,agent,face,standing=true,folds,reply,thoughts,thinking=false,before,details,boards,questions,children}:LiveReply,c:StepsText,cb:StepsBidiText) {
 const written=wordsOf(reply);
 // The call made now, drawn running at the end of the list where its view names it (#1475).
 const running=details&&view?.now?.call?view.now:null;
 const made=withoutQuestions<RunStep>(running?[...view?.steps??[],{...running,state:'started'}]:view?.steps??[],thoughts);
 return <ReplyTurn className="turn turn--agent msg" data-live
  sender={<><LiveFace face={face}/><bdi>{agent}</bdi></>}
  work={(!!made.steps.length||!!made.thoughts.length)&&<TurnWork thoughts={made.thoughts} thinking={thinking} standing={standing} folds={folds} steps={{list:made.steps,seconds:null}} c={c} cb={cb}
   opening={details?{live:step=>step.call?details.get(step.call):undefined,since:running?.since,until:view?.until}:undefined}/>}
  // Drawn as Markdown as it is written (#1474), whole (#4169).
  words={!!written&&<AgentBubble text={written} c={c} writing before={before}/>} boards={boards} questions={questions}>{children}</ReplyTurn>;
}
// Its face is 24px and alive, in the state the chat's head and the sidebar show (#700): thinking until the Run's first
// step, working after it. Past replies are 20px and still.
function LiveFace({face}:{face:string}) {
 return <span aria-hidden="true"><AgentFace agent={face} size={24} state={useAgentState(face,'working')} live/></span>;
}
