'use client';
// How long a running Turn or Step has run (#1549; Hermes Desktop's TurnActivityRow and ActivityTimerText): drawn by the
// live line (app/run-activity.tsx) and by the Step running now (app/run-steps.tsx), counted on the page's own clock from
// the start its live read named.
import { useEffect, useState } from 'react';

// How long something running has run (#1549; Hermes Desktop's ActivityTimerText): whole seconds from `since` to now, counted
// on once a second, and held at `until` once it ended; null when its start is not known. Only the number changes.
function useRunningTime(since?:number,until?:number) {
 const [now,setNow]=useState(()=>Date.now());
 useEffect(()=>{
  if(since===undefined||until!==undefined) return;
  const tick=()=>setNow(Date.now());
  const first=setTimeout(tick,0); const every=setInterval(tick,1000);
  return ()=>{ clearTimeout(first); clearInterval(every); };
 },[since,until]);
 return since===undefined?null:Math.max(0,Math.floor(((until??now)-since)/1000));
}
// A running time as a clock reads it, the same in both languages: 0:07, 1:12, 1:02:05.
const runningClock=(seconds:number)=>{
 const hours=Math.floor(seconds/3600); const minutes=Math.floor(seconds%3600/60); const rest=String(seconds%60).padStart(2,'0');
 return hours?`${hours}:${String(minutes).padStart(2,'0')}:${rest}`:`${minutes}:${rest}`;
};
// The time drawn: left to right in either direction, its digits Latin as the catalogue's numbers are, named in words on hover.
// `quiet`: read by sight only, so a live region it sits in is not told a new number each second.
export function RunningTime({since,until,className,label,quiet=false}:{since?:number,until?:number,className:string,label:(time:string)=>string,quiet?:boolean}) {
 const seconds=useRunningTime(since,until);
 if(seconds===null) return null;
 const time=runningClock(seconds);
 return <span className={className} title={label(time)} aria-hidden={quiet||undefined}><bdi dir="ltr">{time}</bdi></span>;
}
