'use client';
import { useLayoutEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useI18n } from '@/lib/i18n-client';
import { deleteConversation } from '@/app/conversation-archive-actions';
import { toast } from '@/app/toast';
import { refreshOnceReached } from '@/app/refresh-reached';
import type { ArchivedChat as Chat } from '@/app/conversation-archive';
import './archive-confirm.css';

// The words each answer that is not `done` is told in.
const refusals={busy:'conversationDeleteBusy',kept:'conversationDeleteKept',down:'conversationDeleteEngineDown',half:'conversationDeleteHalf',refused:'conversationDeleteRefused'} as const;

// Deleting and exporting one of the person's own Conversations (#1261) from the places that offer its other acts (the
// chat head's menu, All conversations). Deleting asks first, in the dialog the archive confirmation draws
// (app/archive-confirm.tsx: the reference's native dialog, modal--sm), that it cannot be undone; Cancel has the keyboard
// first, and Cancel, Escape or a press outside delete nothing. The Engine's session goes first and gtmworks's row after
// it (lib/conversation-session-marks.ts): an answer that is not `done` says why and leaves it as it was. `deleted` runs
// once it is gone, after the page's own server reads are asked again. An answer that never came says so (#4217): it may be gone, so
// the page is read again; one the reader has no more (`gone`, deleted by an earlier press or another tab) leaves the page as a deleted
// one does, said as what is known: it is no longer here.
//
// Exporting downloads the Engine's own export of the session as a file (app/c/[slug]/conversations/[id]/export); one the
// Engine cannot give says so and downloads nothing.
export function useConversationDelete(company:string,slug:string,deleted?:(id:string)=>void) {
 const {t}=useI18n(); const router=useRouter();
 const [asking,setAsking]=useState<Chat|null>(null);
 const remove=async(chat:Chat)=>{
  const answer=await deleteConversation(company,chat.id).catch(()=>null);
  if(!answer) { toast(t('conversationDeleteUnknown'),{icon:'alert'}); refreshOnceReached(()=>router.refresh()); return; }
  if(answer.state!=='done'&&answer.state!=='gone') { toast(t(refusals[answer.state]),{icon:'x'}); return; }
  router.refresh(); deleted?.(chat.id);
  toast(t(answer.state==='gone'?'conversationDeleteGone':'conversationDeletedToast'),{icon:'check'});
 };
 const exportChat=async(chat:Chat)=>{
  const response=await fetch(`/c/${encodeURIComponent(slug)}/conversations/${chat.id}/export`).catch(()=>null);
  if(!response?.ok) { toast(t('conversationExportFailed'),{icon:'x'}); return; }
  const file=await response.blob().catch(()=>null);
  if(!file) { toast(t('conversationExportFailed'),{icon:'x'}); return; }
  const named=/filename\*=UTF-8''([^;]+)/.exec(response.headers.get('Content-Disposition')??'')?.[1];
  const link=document.createElement('a');
  link.href=URL.createObjectURL(file); link.download=named?decodeURIComponent(named):'conversation.json';
  document.body.append(link); link.click(); link.remove();
  setTimeout(()=>URL.revokeObjectURL(link.href),0);
 };
 const confirm=asking?<DeleteConfirm key={asking.id} chat={asking} done={go=>{ const chat=asking; setAsking(null); if(go) void remove(chat); }}/>:null;
 return {ask:(chat:Chat)=>setAsking(chat),exportChat,confirm};
}

function DeleteConfirm({chat,done}:{chat:Chat,done:(go:boolean)=>void}) {
 const {t}=useI18n();
 const box=useRef<HTMLDialogElement>(null); const chosen=useRef(false); const pressed=useRef(false);
 useLayoutEffect(()=>{ const dialog=box.current; if(dialog&&!dialog.open) dialog.showModal(); },[]);
 const close=(go:boolean)=>{ chosen.current=go; box.current?.close(); };
 const [before,after]=t('conversationDeleteBody','{0}').split('{0}');
 const quoted=<>“<bdi>{chat.title}</bdi>”</>;
 return <dialog ref={box} className="gw modal modal--sm cf-dlg" aria-labelledby="cd-title" aria-describedby="cd-body"
  onMouseDown={event=>{ pressed.current=event.target===event.currentTarget; }}
  onMouseUp={event=>{ const onSurface=pressed.current&&event.target===event.currentTarget; pressed.current=false; if(onSurface) close(false); }}
  onClose={()=>done(chosen.current)}>
  <div className="modal__inner">
   <header className="modal__head"><div className="modal__titles"><h2 className="modal__title" id="cd-title">{t('conversationDeleteTitle')}</h2></div></header>
   <div className="modal__body"><p id="cd-body">{before}{after===undefined?null:<>{quoted}{after}</>}</p></div>
   <footer className="modal__foot modal__foot--end">
    <button type="button" className="btn btn--secondary" autoFocus onClick={()=>close(false)}>{t('cancel')}</button>
    <button type="button" className="btn btn--primary" onClick={()=>close(true)}>{t('conversationDeleteGo')}</button></footer>
  </div>
 </dialog>;
}
