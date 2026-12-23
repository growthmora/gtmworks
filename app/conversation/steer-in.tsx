'use client';
// Steer in the thread (#1499; design-reference-conversation/3-steer-queue-shelf.html: .steer-in). A person's words sent into
// the Agent's running Turn are their own message, set where they landed: after the Steps already done, before the Steps
// and words that answer them, with a small "Steer" line that tells them from a message of their own Turn. Until the
// Step the Agent is on ends, the steer waits faded at the end of the Turn, marked "Steering · lands after this step".
// Where each part of the Conversation lives: docs/conversation-code.md.
import { ShellIcon } from '@/components/shell-icon';
import { Bubble, Words } from '@/app/reply-markdown';
import { ownDirection } from '@/lib/bidi';
import type { LiveRun } from '@/app/run-activity';
import type { ShownSteer } from '@/app/conversation/engine-run';
import { useConversationText } from '@/app/conversation/text';

// The small line over a steer's bubble: waiting for its Step, or landed.
export function SteerTag({waiting=false}:{waiting?:boolean}) {
 const {c}=useConversationText();
 return <span className="steer-in__tag"><ShellIcon name="steer"/><span>{waiting?c('conversationSteering'):c('conversationSteered')}</span></span>;
}

// A steer of the open Turn, drawn as the person's own message.
export function SteerIn({steer}:{steer:ShownSteer}) {
 const {c}=useConversationText();
 const waiting=steer.state==='waiting';
 return <li className={`turn turn--user msg steer-in${waiting?' is-pending':''}`} data-author="person" data-kind="steer" data-steer={steer.state}>
  <SteerTag waiting={waiting}/>
  <Bubble className="bubble bubble--user" c={c} dir={ownDirection(steer.text)}><Words text={steer.text}/></Bubble>
 </li>;
}

// The open Turn's view cut where its steers landed (in the order they landed): the Steps before each, then what came after
// the last, which alone carries the call made now. One part per landed steer and one more.
export function viewParts(view:LiveRun|null,landed:readonly ShownSteer[]):(LiveRun|null)[] {
 if(!view||!landed.length) return [view];
 const parts:LiveRun[]=[]; let from=0;
 for(const steer of landed) { const to=Math.max(from,Math.min(steer.after??from,view.steps.length)); parts.push({...view,steps:view.steps.slice(from,to),now:null}); from=to; }
 parts.push({...view,steps:view.steps.slice(from)});
 return parts;
}
