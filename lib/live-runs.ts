import { useEffect, useId, useRef, useSyncExternalStore } from 'react';
import type { FaceState } from '@/components/face-life';

// What the chat a person has open knows of its Agents before any read of the server does (#700, spec #694): the Agent
// listens while the person types to it, thinks until its Run's first step, works after it, and is done for a moment
// when a Run the person watched ended well. Every face of that Agent on the page (the chat's head, the sidebar's tile,
// the reply being worked on) reads it here, beside the state the sidebar's poll keeps (app/sidebar-live), and shows the
// one `shownState` gives, so they agree at every moment. Leaving the chat forgets what it told, so nothing is done
// that nobody saw end.

// A Run the open chat watches: open before its first step, open after it, open while it waits out the Engine's retry of
// a provider's usage limit (#3194: the Engine's own "rate limited … retrying in 600s" line, which the chat already draws),
// ended well, or ended any other way (failed, stopped, paused for a question). Only a Run seen open, then ended well, is
// done.
export type WatchedRun='thinking'|'working'|'limited'|'well'|'ended';
type Phase='thinking'|'working'|'limited'|'done';
const open=(run:WatchedRun|Phase|undefined):run is 'thinking'|'working'|'limited'=>run==='thinking'||run==='working'||run==='limited';

// The Engine's wait line that says a provider's usage limit holds the Turn until its retry (lib/engine/turns/events.mjs
// waitLine, told without its marker): any other wait (a slow or overloaded provider) is the Turn still thinking.
const limitWait=/^rate limited\b/i;
// How the open chat's Run is now, from what its live read says (app/conversation/turns.tsx): waiting on its person's
// answer has ended for the face; open, it waits on a usage limit while the Engine says so, works once it has a step, and
// thinks before; closed, it failed, waits on a question, or ended well.
export function watchedRun({waitsOnPerson,working,stepped,wait,failed,asking}:{waitsOnPerson:boolean,working:boolean,stepped:boolean,wait?:string,failed:boolean,asking:boolean}):WatchedRun {
 if(waitsOnPerson) return 'ended';
 if(working) return limitWait.test(wait?.trim()??'')?'limited':stepped?'working':'thinking';
 return failed||asking?'ended':'well';
}
const doneMs=1600;
// How long the chat keeps an Agent whose watched Run ended from being drawn working again by a read the server answered
// before it heard of that end (#3558): until a read says the Agent is no longer working, at most this long.
const endedHoldMs=15000;

const runs=new Map<string,Phase>();
const ended=new Map<string,number>();
const cancels=new Map<string,()=>void>();
const typing=new Map<string,Set<string>>();
const listeners=new Set<()=>void>();
const enders=new Set<()=>void>();
const subscribe=(listener:()=>void)=>{listeners.add(listener);return ()=>{listeners.delete(listener);};};
const told=()=>listeners.forEach(listener=>listener());

// Done lasts doneMs from the frame that shows it, not from the moment it is told: the render that draws it (often with
// the Run's reply) can take tens of milliseconds on a busy page, and would otherwise come out of the face's moment. A
// hidden page draws no frame, so a Run that ended while it was hidden is done for its moment when the page is shown.
function setPhase(agent:string,phase:Phase|undefined) {
 cancels.get(agent)?.(); cancels.delete(agent);
 if(phase) runs.set(agent,phase); else runs.delete(agent);
 told();
 if(phase!=='done') return;
 let timer=0; const frame=window.requestAnimationFrame(()=>{ timer=window.setTimeout(()=>setPhase(agent,undefined),doneMs); });
 cancels.set(agent,()=>{ window.cancelAnimationFrame(frame); window.clearTimeout(timer); });
}

// The Agents whose watched Run ended and that no read has yet said left it (#3558). The page's own news of an end comes a
// moment before the server's: a read asked as the Run ended can still answer it working, and nothing would ask again
// until the next poll. A new Run the chat watches, a read that says the Agent left it, or the hold's end forgets it.
function markEnded(agent:string) {
 window.clearTimeout(ended.get(agent));
 ended.set(agent,window.setTimeout(()=>forgetEnded(agent),endedHoldMs));
}
export function forgetEnded(agent:string) {
 const timer=ended.get(agent); if(timer===undefined) return;
 window.clearTimeout(timer); ended.delete(agent); told();
}
// The Agents the sidebar should not yet believe working (app/sidebar-live): it asks again soon while one is.
export const endedAgents=()=>[...ended.keys()];

function report(agent:string,run:WatchedRun) {
 const was=runs.get(agent);
 if(open(run)) { if(ended.has(agent)) forgetEnded(agent); if(was!==run) setPhase(agent,run); return; }
 if(!open(was)) return;
 markEnded(agent);
 setPhase(agent,run==='well'?'done':undefined);
 // However it ended, the server's state for it changed (idle, stuck, waiting): the sidebar asks again at once.
 enders.forEach(ender=>ender());
}

// The sidebar is told when a watched Run ends, so it reads every Agent's state again at once (app/sidebar-live).
export function onWatchedRunEnded(ender:()=>void) { enders.add(ender); return ()=>{ enders.delete(ender); }; }

// The open chat tells, for each Agent whose Run it watches, how that Run is now (`runs`, by Agent id).
function useReportRuns(watched:Record<string,WatchedRun>) {
 const key=JSON.stringify(Object.entries(watched).sort());
 const watching=useRef<string[]>([]);
 useEffect(()=>{
  const now=JSON.parse(key) as [string,WatchedRun][];
  // An Agent the chat no longer watches (the place moved on to another) is forgotten, as on leaving.
  for(const agent of watching.current) if(!now.some(([one])=>one===agent)&&runs.has(agent)) setPhase(agent,undefined);
  for(const [agent,run] of now) report(agent,run);
  watching.current=now.map(([agent])=>agent);
 },[key]);
 useEffect(()=>()=>{ for(const agent of watching.current) if(runs.has(agent)) setPhase(agent,undefined); watching.current=[]; },[]);
}
export function useReportRun(agent:string|null|undefined,run:WatchedRun) {
 useReportRuns(agent?{[agent]:run}:{});
}

// A composer tells the Agents its person writes to now (none while the field is empty); sending empties the field.
export function useReportTyping(agents:string[]) {
 const source=useId(); const key=[...new Set(agents)].sort().join('\n');
 useEffect(()=>{
  if(!key) return;
  const to=key.split('\n');
  for(const agent of to) { const set=typing.get(agent)??new Set(); set.add(source); typing.set(agent,set); }
  told();
  return ()=>{ for(const agent of to) { const set=typing.get(agent); set?.delete(source); if(!set?.size) typing.delete(agent); } told(); };
 },[key,source]);
}

// What the open chat knows of one Agent now.
// `ended`: a Run it watched ended and no read has said the Agent left it since (#3558).
export type ChatKnows={run?:Phase,listening:boolean,ended?:boolean};
const nothing:ChatKnows={listening:false};
const known=new Map<string,ChatKnows>();
function knows(agent:string):ChatKnows {
 const run=runs.get(agent); const listening=!!typing.get(agent)?.size; const over=ended.has(agent);
 if(!run&&!listening&&!over) return nothing;
 const was=known.get(agent);
 if(was&&was.run===run&&was.listening===listening&&!!was.ended===over) return was;
 const now={run,listening,...(over?{ended:true}:{})}; known.set(agent,now); return now;
}
export function useChatKnows(agent:string|null|undefined):ChatKnows {
 return useSyncExternalStore(subscribe,()=>agent?knows(agent):nothing,()=>nothing);
}

// The one state an Agent's face shows, from the state the server last told (`shared`) and what the open chat knows.
// Waiting on the person comes first; then the chat's own Run (thinking, working, waiting on a usage limit, done), which
// is newer than any read;
// listening shows only over idle and asleep, so typing to an Agent that works, waits or is stuck changes nothing.
// A Run the chat saw end is not drawn working or thinking again from a read that still holds it (#3558): it is idle.
export function shownState(shared:FaceState,chat:ChatKnows):FaceState {
 if(shared==='waiting') return shared;
 if(chat.run) return chat.run;
 if(chat.ended&&(shared==='working'||shared==='thinking')) return 'idle';
 if(chat.listening&&(shared==='idle'||shared==='asleep')) return 'listening';
 return shared;
}

