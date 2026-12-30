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
import { SentCarried } from '@/app/conversation/sent-carried';
import { SentFiles } from '@/app/conversation/sent-files';
import { sentImage } from '@/lib/sent-images';
import { sameSentWords } from '@/lib/reference-text.mjs';
import type { ConversationMessage, MessageFile, Thought } from '@/lib/conversations';
import { useConversationText } from '@/app/conversation/text';

// The small line over a steer's bubble: waiting for its Step, or landed.
export function SteerTag({waiting=false}:{waiting?:boolean}) {
 const {c}=useConversationText();
 return <span className="steer-in__tag"><ShellIcon name="steer"/><span>{waiting?c('conversationSteering'):c('conversationSteered')}</span></span>;
}

/** The steers of the open Turn with the files the session holds of each (#5168): a page opened after a steer landed has none of
 * the sender's own copies, and draws its images from the session's row of it. */
export function withStoredFiles(steers:readonly ShownSteer[],messages:readonly ConversationMessage[]):readonly ShownSteer[] {
 if(!steers.some(steer=>steer.files)) return steers;
 const stored=messages.slice(messages.findLastIndex(message=>message.author==='person'&&!message.steer)+1).filter(message=>message.steer);
 return steers.map(steer=>{
  if(!steer.files||steer.state!=='landed'||steer.files.some(sentImage)) return steer;
  const files=stored.find(message=>sameSentWords(message.body,steer.text))?.files;
  return files?.length?{...steer,files}:steer;
 });
}

// A steer of the open Turn, drawn as the person's own message.
export function SteerIn({steer,slug,href}:{steer:ShownSteer,slug:string,href:(file:MessageFile)=>string}) {
 const waiting=steer.state==='waiting';
 return <li className={`turn turn--user msg steer-in${waiting?' is-pending':''}`} data-author="person" data-kind="steer" data-steer={steer.state}>
  <SteerTag waiting={waiting}/>
  <Bubble className="bubble bubble--user" dir={ownDirection(steer.text)}><Words text={steer.text}/></Bubble>
  {/* What it carries (#5168), as a message's files are drawn. */}
  <SentCarried carries={steer.carries} slug={slug}/>
  <SentFiles message={{id:0,author:'person',author_name:'',body:steer.text,created_at:'',kind:'sending',files:steer.files}} slug={slug} href={href}/>
 </li>;
}

// The open Turn's view cut where its steers landed (in the order they landed): the Steps before each, then what came after
// the last, which alone carries the call made now. One part per landed steer and one more. Each has the thinking of its own
// Steps (#5523), its place counted among them; thinking that came as a steer landed is after it.
export function viewParts(view:LiveRun|null,thoughts:readonly Thought[],landed:readonly ShownSteer[]):{view:LiveRun|null,thoughts:readonly Thought[]}[] {
 if(!view||!landed.length) return [{view,thoughts}];
 const parts:{view:LiveRun,thoughts:readonly Thought[]}[]=[]; let from=0;
 const within=(to:number)=>thoughts.flatMap(thought=>thought.after>=from&&thought.after<to?[{...thought,after:thought.after-from}]:[]);
 for(const steer of landed) { const to=Math.max(from,Math.min(steer.after??from,view.steps.length)); parts.push({view:{...view,steps:view.steps.slice(from,to),now:null},thoughts:within(to)}); from=to; }
 parts.push({view:{...view,steps:view.steps.slice(from)},thoughts:within(Infinity)});
 return parts;
}
