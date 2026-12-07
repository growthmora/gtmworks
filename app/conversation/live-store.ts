import type { ConversationRecord } from '@/lib/conversation-frame';
import type { Send } from '@/lib/sending';
import type { Steer } from '@/app/conversation/composer';

// The record as the loaded transcript keeps it current, and how it asks for the reply after a send.
// `turn`: whether a Turn runs, and whether a reply waits to be continued, for the queue above the box (#1500).
// `asked` follows the Turn a send started, by its name where the answer gave one (#1511).
type Live={record:ConversationRecord,asked:(turn?:string)=>void,sending:Send,engine?:true,steer?:Steer,turn?:{busy:boolean,held:boolean}};
// The record, and the sends made before it arrived, reach the title, the corner and the composer through this store,
// not through this frame's state or its context value: the transcript arrives while the page still streams in, and a
// render of this frame then would make React draw the transcript again in the browser, leaving the streamed copy hidden
// in the page (#172, #253, #297).
// A send made before the transcript arrived keeps the name of the Turn it started (#1511), so the transcript follows that
// Turn by its name and is told its end even when it already ended (`earlyTurn`).
export type LiveStore={get:()=>Live|undefined,set:(live:Live)=>void,early:()=>number,earlyTurn:()=>string|null,earlier:(turn?:string)=>void,subscribe:(listener:()=>void)=>()=>void};
export function newLive():LiveStore {
 let live:Live|undefined; let early=0; let earlyTurn:string|null=null; const listeners=new Set<()=>void>();
 const changed=(next:()=>void)=>{ next(); listeners.forEach(listener=>listener()); };
 return {get:()=>live,set:value=>changed(()=>{live=value;}),early:()=>early,earlyTurn:()=>earlyTurn,earlier:turn=>changed(()=>{early+=1; earlyTurn=turn??null;}),
  subscribe:listener=>{ listeners.add(listener); return ()=>{listeners.delete(listener);}; }};
}
