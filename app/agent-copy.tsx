'use client';
import { useLayoutEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useI18n } from '@/lib/i18n-client';
import { named } from '@/lib/bidi';
import { useCompanyHere } from './company-here';
import Link from '@/lib/link';
import { ShellIcon } from '@/components/shell-icon';
import { toast } from './toast';
import { useFocusNext, whileSaving } from './while-saving';
import './archive-confirm.css';
import './conversation-import.css';
import './agent-copy.css';

// An Agent copied to another Company (#3998): an Administrator downloads a clean Agent file from the Agent's page and
// imports it from the Agents page in a Company where they are also an Administrator. Before the export the dialog says
// what travels (instructions, own Skills, settings) and what does not (keys, sign-ins, conversations, memory, uploaded
// files, Company knowledge, people, Apps, Routines). The import dialog says the imported Agent starts with no connected
// App and no active Routine and links to the pages that connect them.

const exportSaid=new Set(['agentExportInvalid','agentExportNotFound','agentExportNotAllowed','agentExportNoEngine','agentExportUnreachable','agentExportFailed']);
const importSaid=new Set(['agentImportTooLarge','agentImportInvalid','agentImportTaken','agentImportNotAllowed','agentImportNoEngine','agentImportUnreachable','agentImportFailed']);

export function ExportAgent({company,agent}:{company:string,agent:{id:string,name:string}}) {
 const {t}=useI18n(); const [open,setOpen]=useState(false);
 return <>
  <button type="button" className="ag-head-btn agent-copy-open" aria-label={t('agentExportAsk',agent.name)} onClick={()=>setOpen(true)}>
   <ShellIcon name="download"/><span className="ag-head-btn__t">{t('agentExportOpen')}</span>
  </button>
  {open&&<ExportDialog company={company} agent={agent} done={()=>setOpen(false)}/>}
 </>;
}

function ExportDialog({company,agent,done}:{company:string,agent:{id:string,name:string},done:()=>void}) {
 const {t}=useI18n();
 const box=useRef<HTMLDialogElement>(null); const pressed=useRef(false);
 const [problem,setProblem]=useState(''); const [busy,setBusy]=useState(false);
 useLayoutEffect(()=>{ const dialog=box.current; if(dialog&&!dialog.open) dialog.showModal(); },[]);
 const submit=async()=>{
  if(busy) return;
  setBusy(true); setProblem('');
  const answer=await fetch('/api/agent-export',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,agent:agent.id})}).catch(()=>null);
  if(!answer?.ok) {
   const said=await answer?.json().catch(()=>null) as {error?:string}|null;
   const key=said?.error;
   setBusy(false); setProblem(t(typeof key==='string'&&exportSaid.has(key)?key:answer?.status===403?'agentExportNotAllowed':'agentExportFailed'));
   return;
  }
  const file=await answer.blob().catch(()=>null);
  if(!file) { setBusy(false); setProblem(t('agentExportFailed')); return; }
  const named=/filename\*=UTF-8''([^;]+)/.exec(answer.headers.get('Content-Disposition')??'')?.[1];
  const address=URL.createObjectURL(file);
  const link=document.createElement('a'); link.href=address; link.download=named?decodeURIComponent(named):`${agent.name}.tar.gz`;
  document.body.append(link); link.click(); link.remove();
  setTimeout(()=>URL.revokeObjectURL(address),0);
  setBusy(false); toast(t('agentExported',agent.name),{icon:'download'}); done();
 };
 return <dialog ref={box} className="gw modal modal--sm cf-dlg import-dlg agent-copy-dlg" aria-labelledby="ex-title" aria-describedby="ex-lead ex-travels ex-not"
  onMouseDown={event=>{ pressed.current=event.target===event.currentTarget; }}
  onMouseUp={event=>{ const onSurface=pressed.current&&event.target===event.currentTarget; pressed.current=false; if(onSurface&&!busy) box.current?.close(); }}
  onCancel={event=>{ if(busy) event.preventDefault(); }} onClose={done}>
  <div className="modal__inner">
   <header className="modal__head"><div className="modal__titles"><h2 className="modal__title" id="ex-title">{t('agentExportTitle',agent.name)}</h2></div></header>
   <div className="modal__body">
    <p className="import-dlg__lead" id="ex-lead">{t('agentExportLead')}</p>
    <ul className="agent-copy-list" id="ex-travels" aria-label={t('agentExportTravels')}>
     <li>{t('agentExportTravels')}</li>
     <li id="ex-not">{t('agentExportNot')}</li>
    </ul>
    {problem&&<span className="set-err" id="ex-err" role="alert">{problem}</span>}
   </div>
   <footer className="modal__foot modal__foot--end">
    <button type="button" className="btn btn--secondary" disabled={busy} onClick={()=>box.current?.close()}>{t('cancel')}</button>
    <button type="button" className="btn btn--primary" aria-busy={busy||undefined} {...whileSaving(busy)} onClick={()=>void submit()}>{t(busy?'agentExportBusy':'agentExportSubmit')}</button>
   </footer>
  </div>
 </dialog>;
}

export function ImportAgent({slug,company}:{slug:string,company:string}) {
 const {t}=useI18n(); const [open,setOpen]=useState(false);
 return <>
  <button type="button" className="ag-head-btn agent-copy-open" aria-label={t('agentImportOpen')} onClick={()=>setOpen(true)}>
   <ShellIcon name="copy"/><span className="ag-head-btn__t">{t('agentImportOpen')}</span>
  </button>
  {open&&<ImportDialog slug={slug} company={company} done={()=>setOpen(false)}/>}
 </>;
}

function ImportDialog({slug,company,done}:{slug:string,company:string,done:()=>void}) {
 const {t}=useI18n(); const router=useRouter();
 // Which Company the Agent goes to, for a person in more than one (#5463).
 const into=useCompanyHere();
 const box=useRef<HTMLDialogElement>(null); const pressed=useRef(false);
 const [file,setFile]=useState<File|null>(null); const [problem,setProblem]=useState(''); const [busy,setBusy]=useState(false);
 const [made,setMade]=useState<{id:string,name:string}|null>(null); const focusNext=useFocusNext();
 useLayoutEffect(()=>{ const dialog=box.current; if(dialog&&!dialog.open) dialog.showModal(); },[]);
 const submit=async()=>{
  if(busy) return;
  if(!file) { setProblem(t('agentImportChoose')); return; }
  setBusy(true); setProblem('');
  const form=new FormData(); form.set('company',company); form.set('file',file);
  const answer=await fetch('/api/agent-import',{method:'POST',body:form}).catch(()=>null);
  const body=await answer?.json().catch(()=>null) as {agent?:{id:string,name:string},error?:string}|null;
  setBusy(false);
  if(answer?.ok&&body?.agent?.id&&typeof body.agent.name==='string') {
   // The press takes its button away: the keyboard goes to the one drawn in its place.
   focusNext(()=>box.current?.querySelector<HTMLElement>('[data-done]'));
   setMade(body.agent); setFile(null); router.refresh(); return;
  }
  const key=body?.error;
  setProblem(t(typeof key==='string'&&importSaid.has(key)?key:answer?.ok===false&&answer.status===413?'agentImportTooLarge':'agentImportFailed'));
 };
 return <dialog ref={box} className="gw modal modal--sm cf-dlg import-dlg agent-copy-dlg" aria-labelledby="im-title" aria-describedby="im-starts"
  onMouseDown={event=>{ pressed.current=event.target===event.currentTarget; }}
  onMouseUp={event=>{ const onSurface=pressed.current&&event.target===event.currentTarget; pressed.current=false; if(onSurface&&!busy) box.current?.close(); }}
  onCancel={event=>{ if(busy) event.preventDefault(); }} onClose={done}>
  <form className="modal__inner" onSubmit={event=>{ event.preventDefault(); void submit(); }}>
   <header className="modal__head"><div className="modal__titles"><h2 className="modal__title" id="im-title">{into?named(t,'agentImportTitleInto',into):t('agentImportTitle')}</h2></div></header>
   {made?<div className="modal__body agent-copy-done" role="status">
     <p className="import-dlg__lead">{t('agentImportDone',made.name)}</p>
     <p className="agent-copy-note" id="im-connect">{t('agentImportDoneConnect',made.name)}</p>
     <div className="agent-copy-links">
      <Link className="btn btn--secondary" href={`/c/${encodeURIComponent(slug)}/agents/${encodeURIComponent(made.id)}/tools`} onClick={done}>{t('agentImportTools')}</Link>
      <Link className="btn btn--secondary" href={`/c/${encodeURIComponent(slug)}/agents/${encodeURIComponent(made.id)}/routines`} onClick={done}>{t('agentImportRoutines')}</Link>
     </div>
    </div>
    :<div className="modal__body">
     <p className="import-dlg__lead" id="im-starts">{t('agentImportStarts')}</p>
     <label className="set-label" htmlFor="im-file">{t('agentImportFile')}</label>
     <input type="file" className="set-input" id="im-file" accept=".tar.gz,.tgz,application/gzip,application/x-gzip" aria-describedby="im-err" aria-invalid={!!problem||undefined}
      disabled={busy} onChange={event=>{ setFile(event.target.files?.[0]??null); setProblem(''); }}/>
     <span className="set-err" id="im-err" role="alert" hidden={!problem}>{problem}</span>
    </div>}
   <footer className="modal__foot modal__foot--end">
    {made?<button type="button" className="btn btn--primary" data-done onClick={()=>box.current?.close()}>{t('close')}</button>
     :<><button type="button" className="btn btn--secondary" disabled={busy} onClick={()=>box.current?.close()}>{t('cancel')}</button>
      <button type="submit" className="btn btn--primary" aria-busy={busy||undefined} {...whileSaving(busy)}>{t(busy?'agentImportBusy':'agentImportSubmit')}</button></>}
   </footer>
  </form>
 </dialog>;
}
