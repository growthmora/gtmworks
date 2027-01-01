'use client';
import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { useRouter } from 'next/navigation';
import { invalidateAgentAbouts } from '@/app/agent-abouts';
import { onThisClock } from '@/app/conversation/engine-run';
import type { EngineLive } from '@/app/conversation/turns';
import type { Asking } from '@/app/conversation/engine-run';
import type { LiveAsking, LiveAskingLine, LiveSettled } from '@/lib/conversation-live.mjs';
import type { LiveRun } from '@/app/run-activity';
import type { StepDetail } from '@/lib/step-detail.mjs';
import type { Thought } from '@/lib/conversations';
import { caughtUp, viewFolder, withThought } from '@/lib/live-steps.mjs';
import type { LiveDelta, LiveDetail, LiveLine, LiveSumming, LiveThought, LiveView, LiveWait } from '@/lib/live-steps.mjs';
import type { LiveBeat } from '@/lib/live-beat.mjs';
import type { TeamShelf } from '@/lib/engine/turns.mjs';
import { doubtReach, onReach } from '@/lib/install-reach';

// An Agent's Team chat Turn as it happens (#2081, ADR 0041): the page reads gtmworks's own live route
// (app/api/team-chat-live), never the Engine, and draws what it reads with the Conversation's own parts, which take the
// same `EngineLive` a private Conversation's Turn gives them (app/conversation/turns.tsx): the Steps so far and the call
// made now with Hermes's label, the thinking in its places among them (#5523), the reply's words as they are written, and what the Turn waits on. One read stays
// open while the page does, Turn after Turn, so a Turn another Member started is drawn too. Once a Turn's end is read, `ended`
// reads the session, which then holds the reply and its Steps, and only after that read are the live parts let go, so
// nothing is drawn twice or goes missing. A read that is cut or refused is asked again, more slowly each time, and the
// Turn is drawn from the session until one comes back. `began` is told when a Turn's first line is read, so the page can
// tell, as the Turn ends, whether the session holds a reply it did not hold then (a Turn queued behind another keeps the
// chat open, so "a Turn is open" never says that this Turn's reply has not landed).
// What the Turn waits on a Member for (#2083, ADR 0041 item 6) is on the same read, as a private Conversation's is: `asking` is
// each card the Turn asked, in order, while it is open and once it settled, answered here or by another Member, until the
// Turn's end (a question answered stays above the Permission request the Turn asks next); a settled card
// names who answered (`by`) once the read says it. The chat's goal and loop (`shelf`, #5069) are on it too, told as it opens and each
// time they change, whether a Turn runs or not. A question is always drawn as a card of parts, so it takes a Member's own
// words beside its choices: the composer is the chat's, never the answer's.
type Line=LiveLine|LiveDelta|LiveDetail|LiveThought|LiveWait|LiveSumming|LiveBeat|LiveAskingLine|{[other:string]:unknown};
const retryAfter=(failures:number)=>Math.min(1000*2**failures,15000);

/** A settled card, laid over the one held: a settlement a Member's own answer told first is completed by the read's, which names
 * who answered. */
function settledOver(now:Asking,settled:LiveSettled):Asking {
 if(now.card.id!==settled.id) return now;
 if(!now.settled) return {...now,settled,at:new Date().toISOString()};
 return settled.by&&!now.settled.by?{...now,settled:{...now.settled,by:settled.by}}:now;
}

export function useTeamLive({company,agent,began,ended}:{company:string,agent:string,began?:()=>void,ended:()=>Promise<unknown>}):EngineLive&{asking:readonly Asking[],settle:(settled:LiveSettled)=>void,shelf:TeamShelf|null,setShelf:Dispatch<SetStateAction<TeamShelf|null>>} {
 const [view,setView]=useState<LiveRun|null>(null);
 const [details,setDetails]=useState<ReadonlyMap<string,StepDetail>>(()=>new Map());
 const [reply,setReply]=useState('');
 const [thoughts,setThoughts]=useState<readonly Thought[]>([]);
 const [writing,setWriting]=useState(false);
 const [wait,setWait]=useState('');
 const [summing,setSumming]=useState(false);
 const [working,setWorking]=useState(false);
 const [asking,setAsking]=useState<readonly Asking[]>([]);
 const [shelf,setShelf]=useState<TeamShelf|null>(null);
 const settle=useCallback((settled:LiveSettled)=>setAsking(now=>now.map(each=>settledOver(each,settled))),[]);
 const endedRef=useRef(ended); useEffect(()=>{ endedRef.current=ended; });
 const router=useRouter(); const routerRef=useRef(router); useEffect(()=>{ routerRef.current=router; });
 const beganRef=useRef(began); useEffect(()=>{ beganRef.current=began; });

 useEffect(()=>{
  const stopped=new AbortController();
  // What is drawn of the open Turn's thinking and words, which a read of it from its start in another process has yet to reach.
  let drawn={thought:'',said:''};
  const clear=()=>{ drawn={thought:'',said:''}; setView(null); setDetails(new Map()); setReply(''); setThoughts([]); setWriting(false); setWait(''); setSumming(false); setWorking(false); setAsking([]); };
  // Over sooner once it is worth trying at once (lib/install-reach.ts), and as the chat is left.
  const rest=(ms:number)=>new Promise<void>(resolve=>{ const over=()=>{ clearTimeout(timer); off(); stopped.signal.removeEventListener('abort',over); resolve(); }, timer=setTimeout(over,ms), off=onReach(over); stopped.signal.addEventListener('abort',over); });
  const read=async()=>{
   // `moved` (#4494): another process of gtmworks's server holds the chat from here on. It is read there at once, and what is
   // drawn of the open Turn stays until that read has it.
   let open=false; let moved=false;
   for(let failures=0;!stopped.signal.aborted;) {
    let said=''; let thoughtSaid=''; let thought:Thought[]=[]; const fold=viewFolder(); let got=false; let unreachable=false; const following=moved&&open; if(!moved) open=false; moved=false;
    try {
     const response=await fetch(`/api/team-chat-live?company=${encodeURIComponent(company)}&agent=${encodeURIComponent(agent)}${following?'&following=1':''}`,{cache:'no-store',signal:stopped.signal});
     // Not allowed, or the Agent gone: no later read can answer. Signed out is asked again, slower each time (#4225): the person
     // may sign in again in another tab, and a card waiting on an answer comes back.
     if(response.status===403||response.status===404) { await response.arrayBuffer().catch(()=>{}); return; }
     if(!response.ok||!response.body) throw new Error('unread');
     const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
     let buffer='';
     for(;;) {
      const {done,value}=await reader.read();
      if(done) break;
      buffer+=value;
      for(let at=buffer.indexOf('\n');at>=0;at=buffer.indexOf('\n')) {
       const line=fold(JSON.parse(buffer.slice(0,at)) as Line); buffer=buffer.slice(at+1);
       got=true; if(!line) continue;
       if('beat' in line) continue;
       if('moved' in line) { moved=true; continue; }
       // The main Agent made or removed an Agent (#4607): the lists that show the team are read again.
       if('made' in line) { invalidateAgentAbouts(); routerRef.current.refresh(); continue; }
       // What stands on the chat, and no line of a Turn.
       if('shelf' in line) { setShelf(line.shelf as TeamShelf|null); continue; }
       if(!open) { open=true; beganRef.current?.(); }
       if('end' in line) {
        open=false;
        // The Turn's time stops at its end, while its reply is read from the session.
        if(line.end==='ended') {
         const at=Date.now(); setView(now=>now&&now.until===undefined?{...now,until:at}:now);
         // The live parts stay until a read of the session holds the reply; one that cannot answer yet is asked again.
         let outcome=await endedRef.current();
         for(let tries=0;outcome==='again'&&tries<4&&!stopped.signal.aborted;tries++) { await rest(retryAfter(tries)); outcome=await endedRef.current(); }
        }
        // The Engine cannot be reached for this Agent: a read that says so is a failed read, asked again slower each time.
        if(line.end==='unreachable') unreachable=true;
        said=''; thoughtSaid=''; thought=[]; clear();
       }
       else if('asking' in line&&line.asking&&typeof line.asking==='object') {
        const told=line.asking as LiveAsking;
        const card:LiveAsking=told.kind==='question'&&!told.parts?{...told,parts:[{text:told.text,choices:told.choices,multiple:told.multiple}]}:told;
        setAsking(now=>now.some(each=>each.card.id===card.id)?now.map(each=>each.card.id!==card.id||each.settled?each:{...each,card}):[...now,{card,settled:null,at:null}]); setWorking(true);
       }
       // The Agent reacted to a message (#4567): the session holds it on the message's row, so the chat is read again.
       else if('reacted' in line) void endedRef.current();
       else if('settled' in line&&line.settled&&typeof line.settled==='object') { const settled=line.settled as LiveSettled; setAsking(now=>now.map(each=>settledOver(each,settled))); }
       else if('wait' in line&&typeof line.wait==='string') { setWait(line.wait); if(line.wait) setWorking(true); }
       else if('summing' in line) { setSumming(line.summing===true); if(line.summing) setWorking(true); }
       else if('detail' in line&&line.detail&&typeof line.detail==='object') { const {call,...detail}=line.detail as {call:string}&StepDetail; setDetails(now=>new Map(now).set(call,detail)); }
       else if('thought' in line&&typeof line.thought==='string') { thoughtSaid+=line.thought; thought=withThought(thought,line as LiveThought); if(caughtUp(thoughtSaid,drawn.thought)) { drawn.thought=thoughtSaid; setThoughts(thought); } if(!('over' in line)) setWriting(false); setWait(''); setSumming(false); setWorking(true); }
       else if('delta' in line&&typeof line.delta==='string') { said+=line.delta; if(caughtUp(said,drawn.said)) { drawn.said=said; setReply(said); } setWriting(!('over' in line)); setWait(''); setSumming(false); setWorking(true); }
       else if('steps' in line) { const next=line as LiveView; setWait(''); setSumming(false); if(next.steps.length||next.now) setWriting(false); setView(before=>onThisClock(next,before)); setWorking(true); }
      }
     }
    } catch { if(stopped.signal.aborted) return; doubtReach(); }
    if(stopped.signal.aborted) return;
    if(moved) { failures=0; continue; }
    // A read that ended with the page still open begins again: at once after one that carried something, slower after
    // each that failed to, a read that only said the Engine is unreachable included.
    clear();
    const answered=got&&!unreachable;
    failures=answered?0:failures+1;
    await rest(answered?500:retryAfter(failures));
   }
  };
  void read();
  return ()=>{ stopped.abort(); };
 },[company,agent]);

 return {view,reply,thoughts,writing,wait,summing,working,details,asking,settle,shelf,setShelf};
}
