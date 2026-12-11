'use client';
import { useEffect, useRef, useState } from 'react';
import { onThisClock } from '@/app/conversation/engine-run';
import type { EngineLive } from '@/app/conversation/turns';
import type { LiveRun } from '@/app/run-activity';
import type { StepDetail } from '@/lib/step-detail.mjs';
import type { Thought } from '@/lib/conversations';
import type { LiveDelta, LiveDetail, LiveLine, LiveThought, LiveView, LiveWait } from '@/lib/live-steps.mjs';
import type { LiveBeat } from '@/lib/live-beat.mjs';

// An Agent's Team chat Turn as it happens (#2081, ADR 0041): the page reads gtmworks's own live route
// (app/api/team-chat-live), never the Engine, and draws what it reads with the Conversation's own parts, which take the
// same `EngineLive` a private Conversation's Turn gives them (app/conversation/turns.tsx): the Steps so far and the call
// made now with Hermes's label, the thinking, the reply's words as they are written, and what the Turn waits on. One read stays
// open while the page does, Turn after Turn, so a Turn another Member started is drawn too. Once a Turn's end is read, `ended`
// reads the session, which then holds the reply and its Steps, and only after that read are the live parts let go, so
// nothing is drawn twice or goes missing. A read that is cut or refused is asked again, more slowly each time, and the
// Turn is drawn from the session until one comes back. `began` is told when a Turn's first line is read, so the page can
// tell, as the Turn ends, whether the session holds a reply it did not hold then (a Turn queued behind another keeps the
// chat open, so "a Turn is open" never says that this Turn's reply has not landed).
type Line=LiveLine|LiveDelta|LiveDetail|LiveThought|LiveWait|LiveBeat|{[other:string]:unknown};
const retryAfter=(failures:number)=>Math.min(1000*2**failures,15000);

export function useTeamLive({company,agent,began,ended}:{company:string,agent:string,began?:()=>void,ended:()=>Promise<unknown>}):EngineLive {
 const [view,setView]=useState<LiveRun|null>(null);
 const [details,setDetails]=useState<ReadonlyMap<string,StepDetail>>(()=>new Map());
 const [reply,setReply]=useState('');
 const [thought,setThought]=useState<Thought|null>(null);
 const [thinking,setThinking]=useState(false);
 const [wait,setWait]=useState('');
 const [working,setWorking]=useState(false);
 const endedRef=useRef(ended); useEffect(()=>{ endedRef.current=ended; });
 const beganRef=useRef(began); useEffect(()=>{ beganRef.current=began; });

 useEffect(()=>{
  const stopped=new AbortController();
  const clear=()=>{ setView(null); setDetails(new Map()); setReply(''); setThought(null); setThinking(false); setWait(''); setWorking(false); };
  const rest=(ms:number)=>new Promise<void>(resolve=>{ const timer=setTimeout(resolve,ms); stopped.signal.addEventListener('abort',()=>{ clearTimeout(timer); resolve(); },{once:true}); });
  const read=async()=>{
   for(let failures=0;!stopped.signal.aborted;) {
    let said=''; let thoughtSaid=''; let got=false; let unreachable=false; let open=false;
    try {
     const response=await fetch(`/api/team-chat-live?company=${encodeURIComponent(company)}&agent=${encodeURIComponent(agent)}`,{cache:'no-store',signal:stopped.signal});
     // Not allowed, or the Agent gone: no later read can answer.
     if(response.status===401||response.status===403||response.status===404) { await response.arrayBuffer().catch(()=>{}); return; }
     if(!response.ok||!response.body) throw new Error('unread');
     const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
     let buffer='';
     for(;;) {
      const {done,value}=await reader.read();
      if(done) break;
      buffer+=value;
      for(let at=buffer.indexOf('\n');at>=0;at=buffer.indexOf('\n')) {
       const line=JSON.parse(buffer.slice(0,at)) as Line; buffer=buffer.slice(at+1);
       got=true;
       if('beat' in line) continue;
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
        said=''; thoughtSaid=''; clear();
       }
       else if('wait' in line&&typeof line.wait==='string') { setWait(line.wait); if(line.wait) setWorking(true); }
       else if('detail' in line&&line.detail&&typeof line.detail==='object') { const {call,...detail}=line.detail as {call:string}&StepDetail; setDetails(now=>new Map(now).set(call,detail)); }
       else if('thought' in line&&typeof line.thought==='string') { thoughtSaid+=line.thought; setThought({text:thoughtSaid,...('ms' in line&&typeof line.ms==='number'?{ms:line.ms}:{})}); setThinking(true); setWait(''); setWorking(true); }
       else if('delta' in line&&typeof line.delta==='string') { said+=line.delta; setReply(said); setThinking(false); setWait(''); setWorking(true); }
       else if('steps' in line) { const next=line as LiveView; setWait(''); if(next.steps.length||next.now) setThinking(false); setView(before=>onThisClock(next,before)); setWorking(true); }
      }
     }
    } catch { if(stopped.signal.aborted) return; }
    if(stopped.signal.aborted) return;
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

 return {view,reply,thought,thinking,wait,working,details};
}
