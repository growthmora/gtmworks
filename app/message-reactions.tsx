'use client';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { AgentFace } from '@/components/agent-face';
import { ShellIcon, type ShellIconName } from '@/components/shell-icon';
import { reactions, type Reaction } from '@/lib/message-reactions.mjs';
import type { MessageReaction } from '@/lib/conversations';

// Reactions on a message of a private Conversation (#1492; design-reference-conversation/6-acting-on-a-message.html,
// rxRow, pickPop and sheet; NOTES.md, "Reactions"). The six, each a line mark with its name, never a glyph or a colour
// alone. Under the Agent's reply: React in its row opens the picker over the row (a sheet on a phone), and the person's
// own reaction is a chip that takes it off when pressed. The Agent's own reaction, on the person's message or its reply,
// is a chip with its small face that cannot be pressed. Hermes keeps each on the message's row (lib/conversation-react.ts);
// the page shows the person's choice at once and the Engine's answer once it comes.
type Text=(key:string,...values:unknown[])=>string;
export const reactionIcons:Record<Reaction,ShellIconName>={good:'good',notRight:'notRight',love:'love',done:'passed',looking:'eye',idea:'bulb'};
export const reactionNames:Record<Reaction,string>={good:'reactionGood',notRight:'reactionNotRight',love:'reactionLove',done:'reactionDone',looking:'reactionLooking',idea:'reactionIdea'};
const phone='(max-width: 767px)';

/** The Agent's own reaction, with its small face: it cannot be pressed. */
export function AgentReactionChip({reaction,agent,face,c}:{reaction:Reaction,agent:string,face:string,c:Text}) {
 return <span className="rx rx--agent" role="img" aria-label={c('reactionAgent',agent,c(reactionNames[reaction]))} data-reaction={reaction} data-agent>
  <span aria-hidden="true"><AgentFace agent={face} name={agent} size={16}/></span><ShellIcon name={reactionIcons[reaction]} className="rx__ic"/><span aria-hidden="true">{c(reactionNames[reaction])}</span></span>;
}
/** The chips under a message: the person's own (pressed, it is taken off where they may change it) and the Agent's, with
 * its face. */
export function ReactionRow({reaction,agent,face,c,remove}:{reaction:MessageReaction|undefined,agent:string,face:string,c:Text,remove?:()=>void}) {
 if(!reaction||!reaction.mine&&!reaction.agent) return null;
 return <div className="rx-row" data-reactions>
  {reaction.mine&&remove&&<button type="button" className="rx is-mine" aria-label={c('reactionMine',c(reactionNames[reaction.mine]))} data-reaction={reaction.mine} data-mine onClick={remove}>
   <ShellIcon name={reactionIcons[reaction.mine]} className="rx__ic"/><ShellIcon name="x" className="rx__x"/><span>{c(reactionNames[reaction.mine])}</span>
   <span className="rx__tip" aria-hidden="true">{c('reactionRemove')}</span></button>}
  {/* Where the person may not change it (they may not write in the Company), their own is drawn and not pressed. */}
  {reaction.mine&&!remove&&<span className="rx is-mine" role="img" aria-label={c('reactionYours',c(reactionNames[reaction.mine]))} data-reaction={reaction.mine} data-yours>
   <ShellIcon name={reactionIcons[reaction.mine]} className="rx__ic"/><span aria-hidden="true">{c(reactionNames[reaction.mine])}</span></span>}
  {reaction.agent&&<AgentReactionChip reaction={reaction.agent} agent={agent} face={face} c={c}/>}
 </div>;
}

/** React in the row under a reply, and the six it opens: over the row on a desktop, as a sheet on a phone. A choice
 * that is the person's own already takes it off. Arrow keys, Home and End move among the six; Esc closes. */
export function ReactButton({mine,label,c,choose}:{mine:Reaction|null,label:string,c:Text,choose:(reaction:Reaction|null)=>void}) {
 const [open,setOpen]=useState<'pop'|'sheet'|null>(null);
 const button=useRef<HTMLButtonElement>(null); const picker=useRef<HTMLDivElement>(null); const sheet=useRef<HTMLDialogElement>(null);
 const close=(back=true)=>{ setOpen(null); if(back) button.current?.focus(); };
 // The pressed choice, or the first, takes the focus as the picker opens.
 useLayoutEffect(()=>{
  if(!open) return;
  if(open==='sheet'&&sheet.current&&!sheet.current.open) sheet.current.showModal();
  const holder=open==='sheet'?sheet.current:picker.current;
  (holder?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')??holder?.querySelector<HTMLButtonElement>('.rx-opt'))?.focus();
 },[open]);
 // A press outside the picker closes it, as Esc does.
 useEffect(()=>{
  if(open!=='pop') return;
  const away=(event:PointerEvent)=>{ if(!picker.current?.contains(event.target as Node)&&!button.current?.contains(event.target as Node)) close(false); };
  document.addEventListener('pointerdown',away); return ()=>document.removeEventListener('pointerdown',away);
 },[open]);
 const pick=(reaction:Reaction)=>{ sheet.current?.close(); close(); choose(reaction===mine?null:reaction); };
 const keys=(event:KeyboardEvent<HTMLElement>)=>{
  if(event.key==='Escape') { event.preventDefault(); event.stopPropagation(); sheet.current?.close(); close(); return; }
  if(!/^(ArrowRight|ArrowLeft|ArrowDown|ArrowUp|Home|End)$/.test(event.key)) return;
  const items=[...event.currentTarget.querySelectorAll<HTMLButtonElement>('.rx-opt')];
  const at=items.indexOf(event.target as HTMLButtonElement);
  if(at<0) return;
  event.preventDefault(); event.stopPropagation();
  const rtl=getComputedStyle(event.currentTarget).direction==='rtl';
  // The sheet is three across: Up and Down move a row there, and along the six over the row.
  const step=event.key==='ArrowDown'?(open==='sheet'?3:1):event.key==='ArrowUp'?(open==='sheet'?-3:-1):event.key===(rtl?'ArrowLeft':'ArrowRight')?1:-1;
  items[event.key==='Home'?0:event.key==='End'?items.length-1:(at+step+items.length)%items.length].focus();
 };
 const options=()=>reactions.map(({id})=><button key={id} type="button" className="rx-opt" aria-pressed={mine===id} data-reaction={id} onClick={()=>pick(id)}>
  <ShellIcon name={reactionIcons[id]}/><span>{c(reactionNames[id])}</span></button>);
 return <>
  <button ref={button} type="button" className="mact" aria-haspopup="true" aria-expanded={!!open} aria-label={c('messageReact')} title={c('messageReact')} data-react
   onClick={()=>open?close(false):setOpen(window.matchMedia(phone).matches?'sheet':'pop')}><ShellIcon name="react"/></button>
  {open==='pop'&&<div ref={picker} className="pop rx-pick" role="group" aria-label={label} onKeyDown={keys}>{options()}</div>}
  {open==='sheet'&&<dialog ref={sheet} className="psheet rx-sheet" aria-label={label} onClose={()=>close()} onKeyDown={keys} onClick={event=>{ if(event.target===event.currentTarget) sheet.current?.close(); }}>
   <div className="psheet__grab" aria-hidden="true"/>
   <div className="psheet__head"><p className="psheet__t">{label}</p></div>
   <div className="rx-grid" role="group" aria-label={label}>{options()}</div>
   <button type="button" className="link-btn rx-sheet__close" onClick={()=>sheet.current?.close()}>{c('reactionClose')}</button>
  </dialog>}
 </>;
}

/**
 * The reactions the page draws, by the Engine's row of a reply: what the read gave, or the person's own choice from the
 * moment they made it until a read gives the same, so a read that left before the choice does not take it back. A
 * choice is sent one after another for a row, in the order they were made; one the Engine refused goes back to what the
 * read gave, and `failed` tells the Conversation's polite line why.
 */
// A row's drawn reaction: the person's choice, held until a read agrees, or (`fallback`) what the Engine last answered
// after a later choice failed, which the next read of the row takes over whatever it holds.
type Drawn=MessageReaction&{fallback?:boolean};
/** How a page keeps a choice: what is kept now, or why it was not. */
export type KeepReaction=(row:number,mine:Reaction|null)=>Promise<{kept:Pick<MessageReaction,'mine'|'agent'>}|{failure:string}>;
/** A private Conversation's, on the Engine's row of the message. */
const keptInConversation=(company:string,conversation:string):KeepReaction=>async(row,reaction)=>{
 const response=await fetch('/api/conversations',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,conversation,intent:'react',row,reaction})});
 const answer=await response.json().catch(()=>null) as {mine?:Reaction|null,agent?:Reaction|null,error?:string}|null;
 return response.ok?{kept:{mine:answer?.mine??null,agent:answer?.agent??null}}:{failure:answer?.error||'conversationFailed'};
};
/** `keep`: a Team chat's own way (#5083), where the reader's choice alone is held here: the other Members' and the Agent's are always
 * the latest read's. */
export function useReactions({company,conversation,failed,keep}:{company:string,conversation:string,failed:(error:string)=>void,keep?:KeepReaction}) {
 const [chosen,setChosen]=useState<Map<number,Drawn>>(()=>new Map());
 // What the Engine last answered for a row this page reacted to: a later choice it refuses goes back to this, drawn
 // until the next read of the row, so an earlier choice it kept is not lost in between.
 const confirmed=useRef(new Map<number,MessageReaction>());
 const queue=useRef(new Map<number,Promise<unknown>>());
 const shown=(reaction:MessageReaction|undefined):MessageReaction|undefined=>{
  const held=reaction?.row===undefined?undefined:chosen.get(reaction.row);
  return held&&reaction?.others?{...reaction,mine:held.mine}:held??reaction;
 };
 // A read that agrees with a choice ends it, and any read ends a fallback: the read is the Engine's own from then on,
 // and what the Engine answered before it is no longer what a refused choice goes back to.
 const settle=(read:readonly {reaction?:MessageReaction}[])=>setChosen(was=>{
  if(!was.size) return was;
  const next=new Map(was);
  for(const {reaction} of read) {
   const row=reaction?.row; const drawn=row!==undefined?next.get(row):undefined;
   if(row===undefined||!drawn) continue;
   if(drawn.fallback||drawn.mine===reaction!.mine&&(reaction!.others||drawn.agent===reaction!.agent)) { next.delete(row); confirmed.current.delete(row); }
  }
  return next.size===was.size?was:next;
 });
 const react=(reaction:MessageReaction,mine:Reaction|null)=>{
  const row=reaction.row; if(row===undefined) return;
  setChosen(was=>new Map(was).set(row,{...(was.get(row)??reaction),mine}));
  const before=queue.current.get(row)??Promise.resolve();
  const sent=before.then(async()=>{
   const answer=await (keep??keptInConversation(company,conversation))(row,mine).catch(()=>({failure:keep?'teamChatReactFailed':'conversationFailed'}));
   // The last choice made for the row is the one drawn: an earlier one's answer does not move it.
   const last=queue.current.get(row)===sent;
   if('kept' in answer) confirmed.current.set(row,{row,...answer.kept});
   if('failure' in answer) {
    if(last) setChosen(was=>{ const next=new Map(was); const kept=confirmed.current.get(row); if(kept) next.set(row,{...kept,fallback:true}); else next.delete(row); return next; });
    failed(answer.failure);
   } else if(last) setChosen(was=>new Map(was).set(row,confirmed.current.get(row)!));
  });
  queue.current.set(row,sent);
 };
 return {shown,react,settle};
}
