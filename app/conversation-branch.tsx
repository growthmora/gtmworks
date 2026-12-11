'use client';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ShellIcon } from '@/components/shell-icon';
import { useI18n } from '@/lib/i18n-client';
import { toast } from '@/app/toast';
import { useSidebarRefresh } from '@/app/sidebar-live';
import { useConversationText } from '@/app/conversation/text';
import { clockOf, useZone } from '@/app/agent-made';
import type { ConversationMessage } from '@/lib/conversations';
import type { ConversationBranches } from '@/lib/conversation-branch';
import './archive-confirm.css';

// Branch into a new Conversation (#1491; design-reference-conversation/6-acting-on-a-message.html: morePop, branchDlg,
// doBranch, the branch note and .bnote). The Conversation's page reads where it parts from its person's other
// Conversations on a request of its own after its messages (ADR 0030), and the thread draws the two lines from it.
export type Branching={lines:ConversationBranches|null,ask:(reply:ConversationMessage)=>void};

const empty:ConversationBranches={may:false,complete:true,from:null,branches:[]};
export function useConversationBranches(company:string,conversation:string) {
 const [lines,setLines]=useState<ConversationBranches|null>(null);
 // Read once each time the Conversation opens (it reads every branch's session): a read that failed, or that the Engine
 // could not answer whole yet, is asked again.
 const asked=useRef(false);
 const read=async()=>{
  if(asked.current) return; asked.current=true;
  try {
   const response=await fetch(`/api/conversations?company=${encodeURIComponent(company)}&conversation=${encodeURIComponent(conversation)}&intent=branches`,{cache:'no-store'});
   if(!response.ok) { asked.current=false; await response.arrayBuffer().catch(()=>{}); return; }
   const body=await response.json() as Partial<ConversationBranches>;
   setLines({...empty,...body,may:body.may===true});
   // A read the Engine could not answer whole is asked again with the next read of the messages.
   if(body.complete===false) asked.current=false;
  } catch { asked.current=false; }
 };
 return {lines,read};
}

type Asked={reply:ConversationMessage,branch:string,count:number|null,files:string[]};
// What the confirm says the new Conversation starts with: the messages drawn up to the reply (their number only when the
// whole Conversation is drawn) and the files its Agent wrote in them. The Engine carries a message with words: an Agent's
// reply that only names files has them (their tags), and a person's image with no words has none, so it is not carried.
export function branchAsked(messages:readonly ConversationMessage[],reply:ConversationMessage,whole:boolean,branch:string):Asked {
 const upTo=messages.slice(0,messages.indexOf(reply)+1).filter(message=>(message.author==='person'||message.author==='agent')&&!message.kind&&(!!message.body.trim()||message.author==='agent'&&!!message.files?.length));
 const files=[...new Set(upTo.flatMap(message=>message.author==='agent'?(message.files??[]).flatMap(file=>file.name&&!('image' in file&&file.image)?[file.name]:[]):[]))];
 return {reply,branch,count:whole?upTo.length:null,files};
}

/** The confirm before a branch is made (design: branchDlg), in the product's one dialog (DESIGN.md, Dialog: the archive
 * confirmation's `.gw.modal.cf-dlg`): what the new Conversation starts with, that this one stays
 * as it is, and Branch, which has the keyboard first. Cancel, Escape or a press outside makes nothing. The same press
 * asked again names the same branch, so it never makes a second one. */
export function BranchConfirm({company,slug,conversation,asked,agent,close}:{company:string,slug:string,conversation:string,asked:Asked,agent:string,close:()=>void}) {
 const {t,language}=useI18n(); const zone=useZone(); const {c:own}=useConversationText();
 const router=useRouter(); const refreshList=useSidebarRefresh();
 const box=useRef<HTMLDialogElement>(null); const pressed=useRef(false);
 const [busy,setBusy]=useState(false); const [failed,setFailed]=useState<string|null>(null);
 const branchButton=useRef<HTMLButtonElement>(null);
 // Branch has the keyboard first (design: focus = 'br-go'), once the dialog is open over the page.
 useLayoutEffect(()=>{ const dialog=box.current; if(dialog&&!dialog.open) dialog.showModal(); branchButton.current?.focus(); },[]);
 const at=clockOf(asked.reply.created_at,language,zone,'2-digit');
 const go=async()=>{
  setBusy(true); setFailed(null);
  try {
   const response=await fetch('/api/conversations',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({company,intent:'branch',conversation,reply:asked.reply.id,branch:asked.branch})});
   const body=await response.json().catch(()=>({})) as {state?:string,conversation?:string,error?:string};
   // The id answered may be another than the one asked (#1694): the worker adopted this branch after a lost row write,
   // and the person opens what was adopted rather than a second Conversation or a refusal.
   if(!response.ok||body.state!=='branched'||typeof body.conversation!=='string'||!body.conversation) { setFailed(typeof body.error==='string'?body.error:'conversationBranchFailed'); setBusy(false); return; }
   toast(own('conversationBranched'),{icon:'branch',opensPage:true});
   refreshList?.();
   router.push(`/c/${slug}/conversations/${body.conversation}`);
  } catch { setFailed('conversationBranchFailed'); setBusy(false); return; }
 };
 return <dialog ref={box} className="gw modal modal--sm cf-dlg branch-dlg" aria-labelledby="branch-title" aria-describedby="branch-body"
  onMouseDown={event=>{ pressed.current=event.target===event.currentTarget; }}
  onMouseUp={event=>{ const onSurface=pressed.current&&event.target===event.currentTarget; pressed.current=false; if(onSurface&&!busy) box.current?.close(); }}
  onCancel={event=>{ if(busy) event.preventDefault(); }}
  onClose={close}>
  <div className="modal__inner">
   <header className="modal__head"><div className="modal__titles"><h2 className="modal__title" id="branch-title">{own('conversationBranchAsk')}</h2></div></header>
   <div className="modal__body" id="branch-body"><p>{own('conversationBranchBody',agent)}</p>
    <ul className="branch-dlg__list">
     <li><ShellIcon name="chat"/><span>{asked.count===1?own('conversationBranchOneMessage',agent,at):asked.count===null?own('conversationBranchAllMessages',agent,at):own('conversationBranchMessages',asked.count,agent,at)}</span></li>
     {asked.files.map(file=><li key={file}><ShellIcon name="file"/><span>{own('conversationBranchFile',file,agent)}</span></li>)}
    </ul>
    <p className="branch-dlg__m">{own('conversationBranchStays')}</p>
    {failed&&<p className="branch-dlg__m" role="alert" data-outcome="failed">{t(failed)}</p>}
   </div>
   <footer className="modal__foot modal__foot--end">
    <button type="button" className="btn btn--secondary" disabled={busy} onClick={()=>box.current?.close()}>{own('conversationBranchCancel')}</button>
    <button type="button" ref={branchButton} className="btn btn--primary" aria-busy={busy||undefined} disabled={busy} onClick={()=>void go()}>{own('conversationBranchGo')}</button>
   </footer>
  </div>
 </dialog>;
}


// ⋯ under a reply (design: the reply's .more-menu, and the sheet it opens as on a phone). Its one item is Branch into a
// new Conversation. Beside a wide screen's reply it opens as the menu MoreMenu draws; on a phone as a sheet from the
// bottom, a native dialog in the page's top layer, so the transcript's fading edge (its mask) never clips it. Escape, a
// press outside or the item closes it and gives ⋯ the keyboard back.
const phone='(max-width: 767px)';
export function ReplyMore({label,item,note,run}:{label:string,item:string,note:string,run:()=>void}) {
 const [open,setOpen]=useState<'menu'|'sheet'|null>(null); const id=useId();
 const wrap=useRef<HTMLDivElement>(null); const button=useRef<HTMLButtonElement>(null); const sheet=useRef<HTMLDialogElement>(null);
 useLayoutEffect(()=>{
  if(open==='sheet'&&sheet.current&&!sheet.current.open) sheet.current.showModal();
  (open==='sheet'?sheet.current:wrap.current)?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  if(open!=='menu') return;
  const outside=(event:PointerEvent)=>{ if(!wrap.current?.contains(event.target as Node)) setOpen(null); };
  document.addEventListener('pointerdown',outside);
  return ()=>document.removeEventListener('pointerdown',outside);
 },[open]);
 const close=()=>{ if(sheet.current?.open) sheet.current.close(); setOpen(null); button.current?.focus(); };
 const choose=()=>{ close(); run(); };
 const choice=<button type="button" className="menu__item" role="menuitem" onClick={choose}><ShellIcon name="branch"/><span className="menu__t"><span>{item}</span><span className="menu__d">{note}</span></span></button>;
 return <div ref={wrap} className="more-menu mact-more" onKeyDown={event=>{ if(event.key==='Escape'&&open==='menu') { event.preventDefault(); event.stopPropagation(); close(); } if(event.key==='Tab'&&open==='menu') setOpen(null); }}>
  <button ref={button} type="button" className="mact" aria-label={label} title={label} aria-haspopup="menu" aria-expanded={!!open} aria-controls={open?id:undefined}
   onClick={()=>setOpen(open?null:window.matchMedia(phone).matches?'sheet':'menu')}><ShellIcon name="dots"/></button>
  {open==='menu'&&<div className="menu more-menu__pop" id={id} role="menu" aria-label={label}>{choice}</div>}
  {open==='sheet'&&<dialog ref={sheet} id={id} className="psheet rsheet" aria-label={label} onClose={()=>{ setOpen(null); button.current?.focus(); }} onClick={event=>{ if(event.target===event.currentTarget) sheet.current?.close(); }}>
   <div className="psheet__grab" aria-hidden="true"/>
   <div className="menu__list" role="menu" aria-label={label}>{choice}</div>
  </dialog>}
 </div>;
}
