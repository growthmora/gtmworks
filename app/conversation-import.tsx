'use client';
import { useLayoutEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { newId } from '@/app/conversation-composer';
import { continuePage } from '@/lib/page-fade';
import './archive-confirm.css';
import './conversation-import.css';

type Source='claude'|'codex';
// The refusals the import's route answers with, each a line of the catalogue; anything else is its generic line.
const said=new Set(['conversationImportNotSession','conversationImportTooLarge','conversationImportTaken','conversationImportElsewhere','conversationImportUnknown','conversationImportOff',
 'conversationImportUnreachable','conversationImportAgentGone','conversationNotAllowed']);

// Continue from another app (#1498, spec #1460 story 86, as Hermes Desktop's "Import sessions"): on an Agent's empty chat,
// a person brings a Claude Code or Codex session into a new Conversation of their own with that Agent. Desktop picks the
// session from the logs on its own machine; a browser cannot read those, so the person chooses the session's file and
// says which app it came from (a Codex log is named rollout-…, so choosing one picks Codex). The Engine imports it
// (app/api/conversation-import) and the page moves to the Conversation, whose history is the session's. A file the
// Engine finds no conversation in is refused with that reason, under the field, and the dialog stays open. The dialog is
// the rename dialog's (app/conversation-rename.tsx). Shown only where the Company's Conversations run on the Engine's
// socket (`importable` on the page).
export function ImportFromApp({slug,company,agent}:{slug:string,company:string,agent:{id:string,name:string}}) {
 const {t}=useI18n();
 const [open,setOpen]=useState(false);
 return <>
  <button type="button" className="link-btn import-open" onClick={()=>setOpen(true)}><ShellIcon name="history"/><span>{t('conversationImportOpen')}</span></button>
  {open&&<ImportDialog slug={slug} company={company} agent={agent} done={()=>setOpen(false)}/>}
 </>;
}

function ImportDialog({slug,company,agent,done}:{slug:string,company:string,agent:{id:string,name:string},done:()=>void}) {
 const {t}=useI18n(); const router=useRouter();
 const box=useRef<HTMLDialogElement>(null); const pressed=useRef(false);
 // One id for this import: a retry of the same file after a lost answer is the same import, and another file or app chosen
 // after an attempt is a new one, with an id of its own.
 const [conversation,setConversation]=useState(newId); const tried=useRef(false);
 const fresh=()=>{ if(tried.current) { tried.current=false; setConversation(newId()); } };
 const [source,setSource]=useState<Source>('claude'); const [file,setFile]=useState<File|null>(null);
 const [problem,setProblem]=useState(''); const [busy,setBusy]=useState(false);
 useLayoutEffect(()=>{ const dialog=box.current; if(dialog&&!dialog.open) dialog.showModal(); },[]);
 const choose=(chosen:File|null)=>{ fresh(); setFile(chosen); setProblem(''); if(chosen?.name.startsWith('rollout-')) setSource('codex'); };
 const submit=async()=>{
  if(busy) return;
  if(!file) { setProblem(t('conversationImportChoose')); return; }
  setBusy(true); setProblem(''); tried.current=true;
  const form=new FormData();
  form.set('company',company); form.set('conversation',conversation); form.set('agent',agent.id); form.set('source',source); form.set('file',file);
  const answer=await fetch('/api/conversation-import',{method:'POST',body:form}).then(async response=>({ok:response.ok,status:response.status,body:await response.json().catch(()=>null)}),()=>null);
  const to=answer?.ok&&typeof answer.body?.conversation==='string'?answer.body.conversation as string:null;
  // No answer, or one that names no refusal, may follow an import the server finished: that outcome is unknown, and the
  // same file again is safe. A refusal the server named is said as it is.
  const key=answer?.body?.error;
  if(!to) { setBusy(false); setProblem(t(typeof key==='string'&&said.has(key)?key:typeof key==='string'?'conversationImportFailed':answer?.ok===false&&answer.status===413?'conversationImportTooLarge':'conversationImportUnknown')); return; }
  continuePage(`/c/${slug}/conversations/${to}`);
  router.push(`/c/${slug}/conversations/${to}`);
 };
 const app=(value:Source,label:string)=><button type="button" role="radio" aria-checked={source===value} onClick={()=>{ if(value!==source) fresh(); setSource(value); setProblem(''); }}><span>{label}</span></button>;
 return <dialog ref={box} className="gw modal modal--sm cf-dlg import-dlg" aria-labelledby="im-title" aria-describedby="im-lead"
  onMouseDown={event=>{ pressed.current=event.target===event.currentTarget; }}
  onMouseUp={event=>{ const onSurface=pressed.current&&event.target===event.currentTarget; pressed.current=false; if(onSurface&&!busy) box.current?.close(); }}
  onCancel={event=>{ if(busy) event.preventDefault(); }}
  onClose={done}>
  <form className="modal__inner" onSubmit={event=>{ event.preventDefault(); void submit(); }}>
   <header className="modal__head"><div className="modal__titles"><h2 className="modal__title" id="im-title">{t('conversationImportTitle')}</h2></div></header>
   <div className="modal__body">
    <p className="import-dlg__lead" id="im-lead">{t('conversationImportLead',agent.name)}</p>
    <span className="set-label" id="im-from">{t('conversationImportFrom')}</span>
    <div className="segmented import-dlg__apps" role="radiogroup" aria-labelledby="im-from">{app('claude',t('conversationImportClaude'))}{app('codex',t('conversationImportCodex'))}</div>
    <label className="set-label" htmlFor="im-file">{t('conversationImportFile')}</label>
    <input type="file" className="set-input" id="im-file" accept=".jsonl,.json,application/x-ndjson,application/json,text/plain" aria-describedby="im-where im-err" aria-invalid={!!problem||undefined}
     disabled={busy} onChange={event=>choose(event.target.files?.[0]??null)}/>
    <span className="set-hint" id="im-where" dir="auto">{t('conversationImportWhere')}</span>
    <span className="set-err" id="im-err" role="alert" hidden={!problem}>{problem}</span>
   </div>
   <footer className="modal__foot modal__foot--end">
    <button type="button" className="btn btn--secondary" disabled={busy} onClick={()=>box.current?.close()}>{t('cancel')}</button>
    <button type="submit" className="btn btn--primary" aria-busy={busy||undefined} disabled={busy}>{t(busy?'conversationImportBusy':'conversationImportSubmit')}</button></footer>
  </form>
 </dialog>;
}
