import type { ConversationRecord } from '@/lib/conversation-frame';
import type { Accepted, Carried, Send } from '@/lib/sending';
import type { Steer } from '@/app/conversation/composer';

// The record as the loaded transcript keeps it current, and how it asks for the reply after a send.
// `turn`: whether a Turn runs, and whether a reply waits to be continued, for the queue above the box (#1500).
// `asked` follows the Turn a send started, by its name where the answer gave one (#1511).
// `newest` takes the reader to the end, where a message of their own is drawn (#5328).
type Live={record:ConversationRecord,asked:(turn?:string)=>void,sending:Send,newest?:()=>void,engine?:true,steer?:Steer,turn?:{busy:boolean,held:boolean}};
// A message sent before the transcript arrived (#1896): kept here with its send's answer once it came, and handed to the
// transcript as it arrives (`drawEarly`), which draws it as sent like any other, so it is in the thread while its Turn
// runs. The transcript's first read can begin before the Engine made the session, and finds nothing of it.
type Early={key:string,body:string,files:readonly {name:string}[],carried?:Carried,answer?:[string|null,Accepted|null|undefined],settle?:ReturnType<Send>};
// The record, and the sends made before it arrived, reach the title, the corner and the composer through this store,
// not through this frame's state or its context value: the transcript arrives while the page still streams in, and a
// render of this frame then would make React draw the transcript again in the browser, leaving the streamed copy hidden
// in the page (#172, #253, #297).
// A send made before the transcript arrived keeps the name of the Turn it started (#1511), so the transcript follows that
// Turn by its name and is told its end even when it already ended (`earlyTurn`).
export type LiveStore={get:()=>Live|undefined,set:(live:Live)=>void,early:()=>number,earlyTurn:()=>string|null,earlier:(turn?:string)=>void,sendEarly:Send,drawEarly:(start:Send)=>void,subscribe:(listener:()=>void)=>()=>void};
export function newLive():LiveStore {
 let live:Live|undefined; let early=0; let earlyTurn:string|null=null; let undrawn:Early[]=[]; const listeners=new Set<()=>void>();
 const changed=(next:()=>void)=>{ next(); listeners.forEach(listener=>listener()); };
 // A refused one is let go: the box takes its words back. One answered before the transcript came is drawn with its answer.
 // Once the transcript has drawn what came before it, a send goes straight to it: the composer keeps this path until the
 // transcript's live value reaches it a frame later (#2171), and an entry only drawEarly drains would never be drawn.
 let started:Send|undefined;
 const sendEarly:Send=(key,body,files,carried)=>{
  if(started) return started(key,body,files,carried);
  const entry:Early={key,body,files:[...files],...(carried?{carried}:{})}; undrawn=[...undrawn.filter(each=>each.key!==key),entry];
  return (failure,accepted)=>{
   if(entry.settle) return entry.settle(failure,accepted);
   if(failure) undrawn=undrawn.filter(each=>each!==entry); else entry.answer=[failure,accepted];
   return false;
  };
 };
 const drawEarly=(start:Send)=>{
  started=start;
  const taken=undrawn; undrawn=[];
  for(const entry of taken) {
   entry.settle=start(entry.key,entry.body,entry.files,entry.carried);
   if(entry.answer) entry.settle(...entry.answer);
  }
 };
 return {get:()=>live,set:value=>changed(()=>{live=value;}),early:()=>early,earlyTurn:()=>earlyTurn,earlier:turn=>changed(()=>{early+=1; earlyTurn=turn??null;}),sendEarly,drawEarly,
  subscribe:listener=>{ listeners.add(listener); return ()=>{listeners.delete(listener);}; }};
}
