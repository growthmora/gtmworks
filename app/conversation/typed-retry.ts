import { useCallback, useEffect, useRef } from 'react';
import type { ConversationMessage } from '@/lib/conversations';
import type { Retry } from '@/app/conversation/rerun';

/** What the page draws as /retry is typed: a Turn it takes to be `working`, whether it shows that Turn (`shown`), whether the
 * newest message is the Agent's (`replied`), and the person's last message, which is asked again. */
type Drawn={working:boolean,shown:boolean,replied:boolean,asked:ConversationMessage|undefined,rerunning:boolean};
// A Turn's end can reach the page after its reply does (#4413): the session's read draws the reply while the live read that
// tells the end is still on its way. The page then shows no Turn and offers no Stop, but cannot say yet that none works.
const untold=(now:Drawn)=>now.working&&!now.shown&&now.replied;

/** Typed /retry (#1509): Regenerate on the person's last message, which the Engine wrote (`row`). Answers `busy` or `nothing`
 * when it asks nothing again, or null once it did. While the page has not been told how the Turn of a drawn reply ended, it
 * waits to be, and answers by what is true then: "stop it first" is never said over a reply that is done. */
export function useTypedRetry(now:Drawn,retry:Retry):()=>Promise<'busy'|'nothing'|null> {
 const drawn=useRef(now); const waiting=useRef<((now:Drawn)=>void)[]>([]);
 useEffect(()=>{ drawn.current=now; if(!untold(now)) for(const each of waiting.current.splice(0)) each(now); });
 return useCallback(async()=>{
  const {working,asked,rerunning}=untold(drawn.current)?await new Promise<Drawn>(resolve=>{ waiting.current.push(resolve); }):drawn.current;
  // It waits for the running Turn, as the Engine refuses one then (docs/engine-probes/conversation-socket.md, line 21.19): also
  // before its stream is followed, where no Stop is offered yet (#1918).
  if(working) return 'busy';
  if(!asked) return 'nothing';
  // One sent here the Engine has not written yet, or a Regenerate still on its way, waits for the reply.
  if(asked.row===undefined||rerunning) return 'busy';
  await retry(asked);
  return null;
 },[retry]);
}
