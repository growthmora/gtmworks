import type { Moved } from './chat-choice';
import type { BoardCarried } from './carried-boards.mjs';
import { useEffect, useState } from 'react';
import { reportWait } from './waits';
import { newFiling, type Filing } from './turn-filing';
import { keepSentImages } from './sent-images';

// A message drawn the moment its person sends it (#756), before the send is answered: the place it is sent to (a
// Conversation) draws it from here, with the text and the names of the files it carries, until its own record
// holds it. The send is answered only once the message is stored, so a read of the record begun after that answer holds
// it, and that read, once drawn, takes the drawn message's place (`reading`); a read begun before may not, and leaves it.
// While the send is on its way the message is `posting`; refused, it goes, and the composer takes its words back.
// Kept by its send key, so sending the same key again (a retry) draws it once.
// `id` is the drawn message's own, in the order sent, so one going leaves the others' as they were.
// A send the Engine took as a Run names it (`run`, #877), and whether the Engine queued it behind another (`queued`).
// A Run the Engine accepted may end before its message is in the session: one that failed before its model call never
// stores the message at all (#1101), so it stays drawn as the person's (`ended`) and the Agent is not shown working on
// it any more. What the Engine accepted is kept in this tab's sessionStorage, as the last read of a Conversation is
// (app/c/[slug]/conversations/[id]/conversation.tsx): a reload shows the words the Engine dropped.
// After a reload (#1500) a send the Engine queued behind another Turn is still drawn as waiting its turn (`kept`): it is
// ended only by its own Run's end, a Stop that let it go, or a live read that finds no Turn open (`settle`).
// A send whose answer was lost and whose Turn never began (#1940) is `lost`: the Engine may never have had it. While no
// read of the session holds it, it is drawn as not sent, with "Send again"; kept too, so a reload offers its words again.
// A send the Engine took as a Turn on its socket (#1511) names the Engine's row of its message too (`row`): the session's
// copy of it carries that row and no Run's stamp.
// `carries` (#5173): the board beside the chat and the Tasks and nodes put into the message, drawn under it and sent again with it.
// `pressed` (#4565): the page whose button the person pressed, kept with the words so "Send again" sends them as a press still.
export type Sending={id:number,key:string,body:string,files:string[],at:string,posting:boolean,run?:string,row?:number,queued?:true,ended?:true,handed?:true,kept?:true,lost?:true,pressed?:string,carries?:readonly BoardCarried[]};
// What a send carried besides its words, as this tab chose it (#1940): its files, links and linked Conversations, kept in
// this tab's memory only, so "Send again" sends them with the words while the tab that chose them holds them.
export type Carried={files:File[],links:string[],chats:string[],pressed?:string,carries?:readonly BoardCarried[]};
// `again` (#1500): the server had taken this send already, and answered the Turn it started then.
// `moved` (#5604): the Conversation's model was gone, and the message goes to its Agent's.
export type Accepted={run?:string,queued?:boolean,row?:number,again?:boolean,running?:boolean,moved?:Moved};
// The answer to a send says whether the Run it names had already ended (true): its end can reach the page first.
export type Send=(key:string,body:string,files:readonly {name:string}[],carried?:Carried)=>(failure:string|null,accepted?:Accepted|null)=>boolean;
const carriedBy=new Map<string,Carried>();
const carriedKey=(conversation:string|undefined,key:string)=>`${conversation??''}:${key}`;
/** What this tab still holds of a send's files, links and linked Conversations; nothing after a reload. */
export const carriedOf=(conversation:string,key:string):Carried=>carriedBy.get(carriedKey(conversation,key))??{files:[],links:[],chats:[]};
// The messages this tab sent to one Conversation, as it keeps them: every accepted send, until a read of the session
// holds it and the page lets it go.
const keptAt=(conversation:string)=>`gw-sending:${conversation}`;
function remembered(conversation:string|undefined):Sending[] {
 if(!conversation||typeof window==='undefined') return [];
 try {
  const raw=sessionStorage.getItem(keptAt(conversation)); if(!raw) return [];
  const held=JSON.parse(raw) as Sending[];
  return Array.isArray(held)?held.filter(sending=>Number.isSafeInteger(sending?.id)&&typeof sending.body==='string'&&typeof sending.key==='string'&&(typeof sending.run==='string'||sending.handed===true)).map(sending=>sending.queued===true&&!sending.ended&&typeof sending.run==='string'?{...sending,posting:false,kept:true as const}:{...sending,posting:false,queued:undefined,ended:true as const}):[];
 } catch { return []; }
}
// In a Conversation (`place`), the time from the press until the message is drawn is reported once (#762).
// `release` (#876) lets go of the drawn messages a read already holds, by their drawn ids, and of no other. `unbegun`
// (#1855) lets go of the messages kept under a Run the Engine never began, from the list as it is now.
// `end` (#1101) marks the messages a Run of this page carried as ended: whatever the Engine kept or dropped, they are the
// person's, never the Agent working, once their Run is over; a send answered after its Run's end is ended as it is answered.
// `settle` (#1500) ends the queued sends a reload kept once no Turn is open: the Engine holds none of them any more.
// `end` told `lost` (#1940) marks them lost as well: their answer was lost and their Turn never began.
export function useSending(place?:{company:string;conversation:string},shared?:Filing):{list:Sending[],start:Send,reading:()=>()=>void,release:(ids:readonly number[])=>void,unbegun:(run:string)=>void,end:(run:string|null,lost?:boolean,key?:string)=>void,claim:(run:string)=>void,handed:(key:string,body:string,run?:string,files?:readonly string[],row?:number,carries?:readonly BoardCarried[])=>void,settle:()=>void} {
 const conversation=place?.conversation;
 // What this tab sent is read here, before the first drawn transcript: the page draws the placeholder until the
 // Engine's read lands, so what this browser kept of its own sends changes no streamed HTML.
 const [list,setList]=useState<Sending[]>(()=>remembered(conversation));
 const [pressed]=useState(()=>new Map<number,number>());
 // Each send's Turn, filed by the send's key (lib/turn-filing.ts, ADR 0063): the Conversation store's, or a part's own when drawn alone.
 const [own]=useState(newFiling); const filing=shared??own;
 const change=(next:(current:Sending[])=>Sending[])=>setList(next);
 // Kept where it changes, accepted sends only: a send still on its way, or one refused, is not a message of the Engine's
 // session. A tab that cannot keep it draws the sends it made this time and no more.
 useEffect(()=>{
  try { sessionStorage.setItem(keptAt(conversation??''),JSON.stringify(list.filter(sending=>(sending.run||sending.handed)&&!sending.posting))); } catch { /* The list stays in memory. */ }
 },[list,conversation]);
 const [calls]=useState(()=>{
  const accepted=new Set<string>();
  // A Run can fail and end before the send that started it is answered, while the page still follows the Conversation after
  // an earlier reply (#1101): its end is filed by the send's key (or its name), and the answer naming that Run then ends its
  // message at once, whatever order the end and the answer came in.
  // Above the ids kept from an earlier page load (#1101): a new send must not share a kept message's id, or letting its
  // stored row go would remove the kept one.
  let sent=list.reduce((high,sending)=>Math.max(high,sending.id),0);
  const start:Send=(key,body,files,carried)=>{
   accepted.delete(key); filing.sent(key); const id=++sent; pressed.set(id,performance.now());
   if(carried&&(carried.files.length||carried.links.length||carried.chats.length)) carriedBy.set(carriedKey(conversation,key),carried);
   keepSentImages(key,carried?.files??files);
   // One entry per send key, and every send keeps its own history: the same words said twice are two messages.
   change(current=>[...current.filter(sending=>sending.key!==key),{id,key,body,files:files.map(file=>file.name),at:new Date().toISOString(),posting:true,...(carried?.pressed?{pressed:carried.pressed}:{}),...(carried?.carries?.length?{carries:carried.carries}:{})}]);
   return (failure,answer)=>{
    if(failure) { change(current=>current.filter(sending=>sending.key!==key)); return false; }
    accepted.add(key);
    const run=typeof answer?.run==='string'?answer.run:undefined;
    const row=typeof answer?.row==='number'?answer.row:undefined;
    const filed=filing.answered(key,{...(run?{turn:run}:{}),...(row!==undefined?{row}:{})});
    const ended=filed.phase==='ended';
    change(current=>current.map(sending=>{
     if(sending.key!==key) return sending;
     const next={...sending,posting:false,...(run?{run}:{}),...(row!==undefined?{row}:{}),...(run&&answer?.queued===true?{queued:true as const}:{})};
     // A Run answers its message: whatever end a Run before it had marked is not this send's, unless it is its own.
     if(ended) next.ended=true; else delete next.ended;
     if(ended&&filed.lost) next.lost=true; else delete next.lost;
     return next;
    }));
    return ended;
   };
  };
  // A read of the record begins: what was answered by now is in it. Call what it returns once that read is drawn.
  const reading=()=>{
   const held=new Set(accepted);
   return ()=>{
    if(!held.size) return;
    for(const key of held) { accepted.delete(key); filing.release(key); }
    change(current=>current.filter(sending=>!held.has(sending.key)));
   };
  };
  const release=(ids:readonly number[])=>{
   if(!ids.length) return;
   change(current=>{ const gone=current.filter(sending=>ids.includes(sending.id)); for(const sending of gone) { accepted.delete(sending.key); filing.release(sending.key); } return current.filter(sending=>!ids.includes(sending.id)); });
  };
  const unbegun=(run:string)=>{
   change(current=>{ const gone=current.filter(sending=>sending.run===run); for(const sending of gone) { accepted.delete(sending.key); filing.release(sending.key); } return gone.length?current.filter(sending=>sending.run!==run):current; });
  };
  const end=(run:string|null,lost=false,key?:string)=>{
   if(!run) return;
   filing.frame(key,{kind:'end',turn:run,...(lost?{lost:true}:{})});
   // A message handed from the Agent's empty chat carries no Run id (#876) until the live read names it; the Run that
   // just ended is then its own. A send still on its way is left for its answer.
   change(current=>current.map(sending=>sending.run===run||(key!==undefined&&sending.key===key)||(sending.handed&&!sending.run&&!sending.posting)?{...sending,ended:true as const,...(lost?{lost:true as const}:{})}:sending));
  };
  // A Run the live read names is the one a handed message (#876) started: it is kept under that Run like a send's own.
  const claim=(run:string)=>{
   change(current=>current.map(sending=>sending.handed&&!sending.run&&!sending.ended?{...sending,run}:sending));
  };
  // A message handed from the Agent's empty chat, drawn at once while its Run works (#876; app/agent-chat.tsx). Its Run
  // comes with the send's answer, so it is kept under it from the start, and an image's names draw with its words (#1101).
  // So does the Engine's row of it (#1511): the session's copy is that row whenever the Conversation's first read is drawn,
  // before or after the message is, so the two are drawn once (#3301).
  const handed=(key:string,body:string,run?:string,files:readonly string[]=[],row?:number,carries?:readonly BoardCarried[])=>{
   const id=++sent;
   change(current=>[...current.filter(sending=>sending.key!==key),{id,key,body,files:[...files],at:new Date().toISOString(),posting:false,handed:true as const,...(run?{run}:{}),...(row!==undefined?{row}:{}),...(carries?.length?{carries}:{})}]);
  };
  const settle=()=>{
   change(current=>current.some(sending=>sending.kept&&!sending.ended)?current.map(sending=>sending.kept&&!sending.ended?{...sending,queued:undefined,ended:true as const}:sending):current);
  };
  return {start,reading,release,unbegun,end,claim,handed,settle};
 });
 const company=place?.company;
 useEffect(()=>{
  if(!company||!conversation) return;
  for(const sending of list) {
   const at=pressed.get(sending.id); if(at===undefined) continue;
   pressed.delete(sending.id);
   // Drawn once the browser paints the frame that holds it.
   requestAnimationFrame(()=>reportWait({event:'message_drawn',company,conversation,ms:performance.now()-at}));
  }
 },[list,pressed,company,conversation]);
 return {list,...calls};
}
// A new Conversation's first message (#876), handed from the Agent's empty chat to the Conversation the page moves to,
// so it is drawn there at once while its Run works. Kept in the page's memory for a short time only, never stored.
// `draft`: the words typed after an Enter pressed before the chat's code had loaded (#1417), which open that
// Conversation's box as the next message's start.
type Handed={key:string,body:string,run?:string,row?:number,files?:string[],draft?:string,carries?:readonly BoardCarried[]};
const handed=new Map<string,Handed>();
export function handSent(conversation:string,sent:Handed) { handed.set(conversation,sent); setTimeout(()=>handed.delete(conversation),15000); }
// Whether a first message waits to be handed to this Conversation: its Run is this page's own send (#1066).
export function sentHere(conversation:string) { return handed.has(conversation); }
// The Turn that first message started, by its name, which the Conversation's page follows even when it already ended (#1511).
export function sentTurn(conversation:string) { return handed.get(conversation)?.run??null; }
export function takeSent(conversation:string) { const sent=handed.get(conversation); handed.delete(conversation); return sent??null; }
