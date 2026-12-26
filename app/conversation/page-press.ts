import { useEffect, useMemo, useRef, type RefObject } from 'react';
import type { PageTalk } from '@/app/agent-made-page';

/** Sends a press from the composer that holds the chat's queue (composer.tsx): why it was not sent, or null. With no `page` they are the
 * person's own words, from a window over the chat (#5242, board-put.tsx). */
export type PressNow=(words:string,page?:string)=>Promise<string|null>;

// A press on a button of a page the Agent made, in a private Conversation (#4565): sent at once by the composer while nothing
// runs, else a line of the queue above the box under the page's name. A chat that is archived, whose Agent is gone or that the
// reader does not write in says so and sends nothing; the server checks each again. One object for the page's life, as a new
// context value would draw the streamed transcript again.
export function usePagePress(chat:{agent:string|null,writer:boolean,archived:boolean,send:RefObject<PressNow|null>,quote:(text:string)=>void}):PageTalk {
 const now=useRef(chat); useEffect(()=>{ now.current=chat; });
 const {writer}=chat;
 return useMemo<PageTalk>(()=>({press:(words,page)=>{
  const {agent,writer,archived,send}=now.current;
  if(!agent) return 'pagePressAgentGone';
  if(!writer||!send.current) return 'pagePressNotYours';
  if(archived) return 'pagePressArchived';
  return send.current(words,page);
 },...(writer?{quote:(text:string)=>now.current.quote(text)}:{})}),[writer]);
}
