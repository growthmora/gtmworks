'use client';
// While an Agent works, its reader sees what it is doing, step by step (#646, #5660): the line in its reply (app/turn-work.tsx) says the
// step it is on now, over those it finished. They come from the open Run's tool calls as the Engine streams them, a
// Conversation's from its own live read (app/api/conversation-live), with the words of its own catalogue. Before the Run's first
// view the line reads "Thinking" (#756), and it never falls back to another line (#763, vault decision 0071): a stream that ends,
// cannot be read or no longer knows the Run keeps what the line shows until the reply is drawn. A line under the transcript
// says what that one cannot: what the Turn waits on, and whom the Agent works for.
import { useState, type ReactNode } from 'react';
import { AgentFace } from '@/components/agent-face';
import { useAgentState } from '@/app/sidebar-live';
import type { StepsBidiText, StepsText } from '@/app/run-steps';
import { RunningTime } from '@/app/running-time';
import type { LiveView } from '@/lib/live-steps.mjs';
import type { StepDetail } from '@/lib/step-detail.mjs';
import { anyAgent, takeFileTags } from '@/lib/media-tags.mjs';
import { AgentBubble, ReplyTurn } from '@/app/agent-reply';
import { TurnWork, type Folds, type WorkingOn } from '@/app/turn-work';
import { questionTool } from '@/lib/step-words.mjs';
import { withoutQuestions } from '@/lib/conversation-work.mjs';
import type { RunStep, Thought } from '@/lib/conversations';

// The Run's view while the place it works in waits on it, null while there is none to draw: nothing works, or no Run has
// reached the Engine yet, which the line reads as "Thinking" (#756). A view stays drawn once its Run's events end
// (`ended`), and also when the stream is cut, refused or never answers, until the reply lands (#763).
// On the Engine's socket (#1549) it says when its Turn began (`since`) and when the call made now started (its `since`), on
// the page's own clock, and once its end was read, when that was (`until`), which stops the count; `calls` holds each
// call's start by its name, so a view read again that names no call made now forgets none; `rested` (#5660) when the last call
// ended, while none runs since.
type OnClock={since?:number};
export type LiveRun=Omit<LiveView,'now'>&{now:(NonNullable<LiveView['now']>&OnClock)|null,ended?:true,until?:number,calls?:Record<string,number>,rested?:number}&OnClock;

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
// follows another Run already. The cards of its work the person opened or closed are kept here, per Run (`folds`, #5523), so a
// read again of the same Run draws them as they were. Kept as state from the render before, as React keeps it.
// `tookPlaceOf` (#5124): the Run whose live turn a stored reply replaced in one draw, whose key it keeps, so its elements
// stay under a press. A reply drawn before its live turn went keeps its own, and a Run drawn live again takes its key back.
export function useLanding<Id>({working,live,reply,newest}:{working:boolean,live:LiveRun|null,reply?:string,newest:Id|null}) {
 const [shown,setShown]=useState<string|null>(null); const [landed,setLanded]=useState<ReadonlySet<Id>>(()=>new Set());
 const [left,setLeft]=useState<{run:string,held:Folds['held']}|null>(null);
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
 const leftIn=(now:typeof left)=>now?.run===run?now.held:new Map<number,boolean>();
 const folds:Folds={held:leftIn(left),toggled:(part,open)=>{ if(run!==null) setLeft(now=>({run,held:new Map([...leftIn(now),[part,open]])})); }};
 return {view:over?null:live,folds,landed:(id:Id)=>landed.has(id),
  tookPlaceOf:(id:Id)=>[...places].find(([held,reply])=>reply===id&&held!==drawn?.run)?.[0]};
}

/** What a Turn at work does now, for the line in its reply: the call it makes since it began, else its thinking, since its last call
 * ended or, with none made yet, since the Turn began (#5660). Nothing once the reply is being written (`writing`) or the Turn ended. */
const workingOn=(view:LiveRun|null,writing:boolean):WorkingOn|undefined=>view?.until!==undefined?undefined
 :view?.now&&view.now.tool!==questionTool?{call:view.now,since:view.now.since}:writing?undefined:{call:null,since:view?.rested??(view?.steps.length?undefined:view?.since)};

// The line under the transcript, for what the line in the reply cannot say; nothing is drawn when there is no such thing. A turn that
// waits behind another person's Run says whom the Agent works for (`working`).
// `senderAbove` (#4442): the live Turn's sender line stands just above and shows the name, so the line keeps it for a screen
// reader alone.
// `open`: a Run is open and no Turn of it is drawn yet. `wait` (#2520): the Engine's own words while a provider makes the Turn wait.
// `summing` (#5481): the Engine sums up the earlier Conversation before it answers, which can take minutes, and the line says so.
// `asks` (#4665): the Turn waits on a person for a box, a permission or an answer, and the line says so in place of a time that
// counts nobody's work.
export function WorkingLine({view=null,senderAbove=false,open=false,wait='',summing=false,asks=false,working,agent,face,c}:{view?:LiveRun|null,senderAbove?:boolean,open?:boolean,wait?:string,summing?:boolean,asks?:boolean,working?:ReactNode,agent:string,face:string,c:StepsText}) {
 const key=asks?'activityAsks':summing?'activitySumming':open?'activityWriting':null;
 const [first]=useState(key);
 if(!key&&!wait&&!working) return null;
 return <p className="activity convo-status" role="status" aria-live="polite" data-live data-asks={asks||undefined}>
  <span className={`dot dot--${asks?'waiting':'working'}`} aria-hidden="true"/><span aria-hidden="true"><AgentFace agent={face} size={16}/></span>
  <bdi className={`activity__who${senderAbove?' sr-only':''}`}>{agent}</bdi>
  {asks?<span className="activity__t">{c('activityAsks')}</span>:wait?<bdi key="wait" className="activity__t activity__wait" dir="auto" data-wait>{wait}</bdi>
   :key&&<span key={key} className={`activity__t shimmer${key!==first?' is-swap':''}`}>{c(key)}…</span>}
  {/* How long the Turn has run (#1549), counted each second until it ends; read by sight only, so the live region is not told a new number each second. */}
  {!asks&&(wait||summing)&&<RunningTime since={view?.since} until={view?.until} className="activity__time" label={time=>c('activityRanFor',time)} quiet/>}
  {!asks&&working&&<span className="activity__for">{working}</span>}
 </p>;
}

// The Agent's turn while it works, from the moment the person sent (#694): its sender line, then the line of what it does now, over
// its thinking so far (`thoughts`, #1487) and the steps it finished (`view`, null until the Run's live read answers) in the order they
// happened (#5523, #5660). `works`: this is the part it works in, and no other line says what it does. `part`: which part of the Turn, cut
// where steers landed, and `last` the one it goes on in, whose rows are open until the Turn ends (#5811); `folds`: how the person left each part's card. `reply` (#876): the reply's words so far, as the model writes
// them, `writing` while they are the last thing it did.
// `children`: what the Run waits on its person for, drawn under its words (#878: a question or a request to act).
// `details` (#1475): what each call of the open Turn opens to, by its `call`, as its live read sent it; the call made now
// (a Turn on the socket names its calls) is drawn running at the end of the rows, so it opens to its arguments and fills in its answer once it ends.
// Called by Turn (app/conversation/turn.tsx), never drawn as a component of its own: the stored reply is the same Turn, so
// what is pressed or open in the live one stays (#5124).
export type LiveReply={view:LiveRun|null,agent:string,face:string,part?:number,last?:boolean,works?:boolean,folds:Folds,reply?:string,thoughts?:readonly Thought[],writing?:boolean,before?:Map<string,number>,details?:ReadonlyMap<string,StepDetail>,boards?:ReactNode,questions?:ReactNode,children?:ReactNode};
export function liveReply({view,agent,face,part=0,last=true,works=false,folds,reply,thoughts,writing=false,before,details,boards,questions,children}:LiveReply,c:StepsText,cb:StepsBidiText) {
 const written=wordsOf(reply);
 // The call made now, drawn running at the end of the rows where its view names it (#1475).
 const running=details&&view?.now?.call?view.now:null;
 const made=withoutQuestions<RunStep>(running?[...view?.steps??[],{...running,state:'started'}]:view?.steps??[],thoughts);
 return <ReplyTurn className="turn turn--agent msg" data-live
  sender={<><LiveFace face={face}/><bdi>{agent}</bdi></>}
  work={<TurnWork steps={made.steps} thoughts={made.thoughts} now={works?workingOn(view,writing):undefined} going={last&&view?.until===undefined} part={part} folds={folds} c={c} cb={cb}
   opening={details?{live:step=>step.call?details.get(step.call):undefined}:undefined}/>}
  // Drawn as Markdown as it is written (#1474), whole (#4169).
  words={!!written&&<AgentBubble text={written} c={c} writing before={before}/>} boards={boards} questions={questions}>{children}</ReplyTurn>;
}
// Its face is 24px and alive, in the state the chat's head and the sidebar show (#700): thinking until the Run's first
// step, working after it. Past replies are 20px and still.
function LiveFace({face}:{face:string}) {
 return <span aria-hidden="true"><AgentFace agent={face} size={24} state={useAgentState(face,'working')} live/></span>;
}
