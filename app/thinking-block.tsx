'use client';
// One piece of the Agent's thinking in a Turn (#1487; design-reference-conversation/5-reading-a-reply.html: the thinking line),
// drawn above the Steps it led to (app/turn-work.tsx, #5523): "Thinking" with its newest three lines rolling in, faint, while the model reasons; then one fold,
// "Thought for 12s", that opens to the whole text. A finished block opens or stays folded as its person last left one
// (lib/thinking-fold.ts) when it is first drawn; a press here folds or opens this one alone and is their preference for
// the blocks drawn from then on, so reading one never opens or folds the others around it.
import { useId, useState } from 'react';
import { useHydrated } from '@/lib/hydrated';
import { ShellIcon } from '@/components/shell-icon';
import { thoughtLabel } from '@/lib/thinking-label.mjs';
import { keepThinkingOpen, useThinkingOpen } from '@/lib/thinking-fold';
import type { Thought } from '@/lib/conversations';
import type { StepsText } from '@/app/run-steps';


// The model's own notes (#5220): each paragraph takes the side of its own words, and one that is a bold heading alone is bold
// with no stars. No other Markdown is read.
const headingAlone=/^\*\*([^*]+)\*\*$/;
function ThoughtText({text}:{text:string}) {
 return text.split(/\n(?:[^\S\n]*\n)+/).filter(part=>part.trim()).map((part,at)=>{ const heading=headingAlone.exec(part.trim())?.[1]; return <p key={at} dir="auto">{heading?<strong>{heading}</strong>:part}</p>; });
}

// `toggled` hears each press.
export function ThinkingBlock({thought,live=false,toggled,c}:{thought:Pick<Thought,'text'|'ms'>,live?:boolean,toggled?:()=>void,c:StepsText}) {
 const body=useId();
 const preferred=useThinkingOpen();
 // The preference as this block was first drawn in the browser (the server knows none), then this block's own presses.
 const drawn=useHydrated();
 const [shown,setShown]=useState<boolean|null>(null);
 if(shown===null&&drawn) setShown(preferred);
 const open=shown??preferred;
 if(!thought.text.trim()) return null;
 if(live) return <div className="think" data-thinking="live">
  <p className="think__live"><ShellIcon name="thought"/><span>{c('activityThinking')}</span></p>
  <div className="think__body think__body--live" aria-hidden="true"><ThoughtText text={thought.text}/></div>
 </div>;
 return <div className="think" data-thinking="done">
  <button type="button" className="steps__toggle" aria-expanded={open} aria-controls={body} onClick={()=>{ setShown(!open); keepThinkingOpen(!open); toggled?.(); }}>
   <ShellIcon name="thought"/><span>{c(...thoughtLabel(thought.ms))}</span><ShellIcon name="chevronDown" className="chev"/>
  </button>
  <div className="think__body" id={body} hidden={!open}><ThoughtText text={thought.text}/></div>
 </div>;
}
