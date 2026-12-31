'use client';
// One piece of the Agent's thinking in a Turn (#1487, #5523, #5660), a row among its Steps in the card they open to (app/turn-work.tsx): the
// start of the thought on one line in quiet grey, which opens to the whole text, as a model's reasoning can be thousands of
// characters long. A piece opens or stays folded as its person last left one (lib/thinking-fold.ts) when it is first drawn; a press
// here folds or opens this one alone and is their preference for the pieces drawn from then on, so reading one never opens or
// folds the others around it.
import { useId, useState } from 'react';
import { useHydrated } from '@/lib/hydrated';
import { ShellIcon } from '@/components/shell-icon';
import { keepThinkingOpen, useThinkingOpen } from '@/lib/thinking-fold';
import type { Thought } from '@/lib/conversations';

// The model's own notes (#5220): each paragraph takes the side of its own words, and one that is a bold heading alone is bold
// with no stars. No other Markdown is read.
const headingAlone=/^\*\*([^*]+)\*\*$/;
const paragraphs=(text:string)=>text.split(/\n(?:[^\S\n]*\n)+/).filter(part=>part.trim());
function ThoughtText({text}:{text:string}) {
 return paragraphs(text).map((part,at)=>{ const heading=headingAlone.exec(part.trim())?.[1]; return <p key={at} dir="auto">{heading?<strong>{heading}</strong>:part}</p>; });
}
// How much of a thought its line is given: more than the widest chat shows. One as short as a phone's line shows all of it there.
const lineMost=240; const lineLeast=40;
const opening=(text:string)=>(paragraphs(text)[0]??'').trim().replace(headingAlone,'$1').replace(/\s+/g,' ').slice(0,lineMost);

// `used`: told as it is opened.
export function ThoughtRow({thought,used}:{thought:Pick<Thought,'text'>,used:()=>void}) {
 const body=useId();
 const preferred=useThinkingOpen();
 // The preference as this piece was first drawn in the browser (the server knows none), then this piece's own presses.
 const drawn=useHydrated();
 const [shown,setShown]=useState<boolean|null>(null);
 if(shown===null&&drawn) setShown(preferred);
 const start=opening(thought.text); const more=paragraphs(thought.text).length>1||thought.text.trim().length>lineLeast;
 const open=more&&(shown??preferred);
 if(!more) return <li className="step think"><div className="step__line"><bdi className="think__start" dir="auto">{start}</bdi></div></li>;
 return <li className={`step think${open?' is-open':''}`}>
  <button type="button" className="step__open" aria-expanded={open} aria-controls={body} onClick={()=>{ setShown(!open); keepThinkingOpen(!open); if(!open) used(); }}>
   <bdi className="think__start" dir="auto">{start}</bdi><ShellIcon name="chevronDown" className="chev"/>
  </button>
  <div className="think__body" id={body} hidden={!open}><ThoughtText text={thought.text}/></div>
 </li>;
}
