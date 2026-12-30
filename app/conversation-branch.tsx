'use client';
import { readOrder } from '@/lib/read-order';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { read as readRoute } from '@/lib/together.mjs';
import { useRouter } from 'next/navigation';
import { ShellIcon } from '@/components/shell-icon';
import { useI18n } from '@/lib/i18n-client';
import { toast } from '@/app/toast';
import { useSidebarRefresh } from '@/app/sidebar-live';
import { MoreMenuItems, useMoreMenu, type MoreMenuItem } from '@/app/more-menu';
import { useConversationText } from '@/app/conversation/text';
import { clockOf, useZone } from '@/app/agent-made';
import { startedHere } from '@/app/conversation-places';
import type { ConversationMessage } from '@/lib/conversations';
import type { ConversationBranches } from '@/lib/conversation-branch';
import './archive-confirm.css';

// Branch into a new Conversation (#1491; design-reference-conversation/6-acting-on-a-message.html: morePop, branchDlg,
// doBranch, the branch note and .bnote). The Conversation's page reads where it parts from its person's other
// Conversations on a request of its own after its messages (ADR 0030), and the thread draws the two lines from it.
export type Branching={lines:ConversationBranches|null,ask:(reply:ConversationMessage)=>void};

const empty:ConversationBranches={may:false,complete:true,from:null,branches:[]};
export function useConversationBranches(company:string,conversation:string) {
 const [lines,setLines]=useState<ConversationBranches|null>(null); const [reads]=useState(readOrder);
 // Read once each time the Conversation opens (it reads every branch's session): a read that failed, or that the Engine
 // could not answer whole yet, is asked again.
 const asked=useRef(false);
 const read=async()=>{
  if(asked.current) return; asked.current=true;
  const taken=await reads.take(async()=>{
   const response=await readRoute(`/api/conversations?company=${encodeURIComponent(company)}&conversation=${encodeURIComponent(conversation)}&intent=branches`);
   if(!response.ok) { await response.arrayBuffer().catch(()=>{}); return null; }
   return await response.json() as Partial<ConversationBranches>;
  });
  if(!taken) return;
  const body=taken.answer;
  if(body) setLines({...empty,...body,may:body.may===true});
  // A read the Engine could not answer whole is asked again with the next read of the messages.
  if(!body||body.complete===false) asked.current=false;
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
 const {t}=useI18n(); const zone=useZone(); const {c:own}=useConversationText();
 const router=useRouter(); const refreshList=useSidebarRefresh();
 const box=useRef<HTMLDialogElement>(null); const pressed=useRef(false);
 const [busy,setBusy]=useState(false); const [failed,setFailed]=useState<string|null>(null);
 const branchButton=useRef<HTMLButtonElement>(null);
 // Branch has the keyboard first (design: focus = 'br-go'), once the dialog is open over the page.
 useLayoutEffect(()=>{ const dialog=box.current; if(dialog&&!dialog.open) dialog.showModal(); branchButton.current?.focus(); },[]);
 const at=clockOf(asked.reply.created_at,zone);
 const go=async()=>{
  setBusy(true); setFailed(null);
  try {
   const response=await fetch('/api/conversations',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({company,intent:'branch',conversation,reply:asked.reply.id,branch:asked.branch})});
   const body=await response.json().catch(()=>({})) as {state?:string,conversation?:string,error?:string};
   // The id answered may be another than the one asked (#1694): the worker adopted this branch after a lost row write,
   // and the person opens what was adopted rather than a second Conversation or a refusal.
   if(!response.ok||body.state!=='branched'||typeof body.conversation!=='string'||!body.conversation) { setFailed(typeof body.error==='string'?body.error:'conversationBranchFailed'); setBusy(false); return; }
   toast(own('conversationBranched'),{icon:'branch',opensPage:true});
   startedHere(body.conversation); refreshList?.();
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
   <div className="modal__body" id="branch-body"><p>{own('conversationBranchBody')}</p>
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


// ⋯ under a reply (design: the reply's .more-menu, and the sheet it opens as on a phone). It holds Branch into a new
// Conversation, where the reply can be branched from, and Hand to an Agent (#5150). Beside a wide screen's reply it opens as the menu MoreMenu draws; on a phone as a sheet from the
// bottom, a native dialog in the page's top layer, so the transcript's fading edge (its mask) never clips it. Escape, a
// press outside or the item closes it and gives ⋯ the keyboard back. The same menu opens by a right-click on the reply,
// a long press on it and Shift+F10 on its focus, at the pointer, through the one opener (#2534; app/more-menu.tsx,
// ADR 0053), and there on a phone too.
const phone='(max-width: 767px)';
export function ReplyMore({label,items}:{label:string,items:MoreMenuItem[]}) {
 const id=useId(); const [sheeted,setSheeted]=useState(false);
 const {open,box,button,pop,close,keys,toggle,under}=useMoreMenu({area:'.turn--agent',keep:'.bubble--agent a[href], .pv-fig img'});
 const sheet=useRef<HTMLDialogElement>(null);
 useLayoutEffect(()=>{
  if(!sheeted) return;
  if(sheet.current&&!sheet.current.open) sheet.current.showModal();
  sheet.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
 },[sheeted]);
 const closeSheet=()=>{ if(sheet.current?.open) sheet.current.close(); setSheeted(false); button.current?.focus(); };
 const choice=<MoreMenuItems items={items} close={()=>{ if(sheeted) closeSheet(); else close(); }}/>;
 return <div ref={box} className="more-menu mact-more">
  <button ref={button} type="button" className="mact" aria-label={label} title={label} aria-haspopup="menu" aria-expanded={under||sheeted} aria-controls={under||sheeted?id:undefined}
   onClick={()=>{ if(sheeted) closeSheet(); else if(window.matchMedia(phone).matches) { if(open) close(); setSheeted(true); } else toggle(); }}><ShellIcon name="dots"/></button>
  {open&&<div ref={pop} className="menu more-menu__pop" id={under?id:undefined} role="menu" aria-label={label} onKeyDown={keys}>{choice}</div>}
  {sheeted&&<dialog ref={sheet} id={id} className="psheet rsheet" aria-label={label} onClose={()=>{ setSheeted(false); button.current?.focus(); }} onClick={event=>{ if(event.target===event.currentTarget) sheet.current?.close(); }}>
   <div className="psheet__grab" aria-hidden="true"/>
   <div className="menu__list" role="menu" aria-label={label}>{choice}</div>
  </dialog>}
 </div>;
}
