'use client';
import { useEffect, useRef, useState, useTransition, type KeyboardEvent, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { opensHere } from '@/lib/opens-here';
import { saveKey } from '@/lib/save-key';
import { useSaidWhen } from './agent-made';
import { SettingsIcon } from './settings-icons';
import { InfoTip } from './settings-info';
import { SetCount } from './settings-count';
import { knowledgeCharacters, knowledgeEnter, knowledgeLimit } from '@/lib/company-knowledge.mjs';
import { saveCompanyKnowledge } from './company-knowledge-actions';
import { useKeptText } from './kept-text';
import { toast } from './toast';
import { useSettingsRedraw } from './settings-redraw';

type KnowledgeOutcome=Awaited<ReturnType<typeof saveCompanyKnowledge>>;
const saved:KnowledgeOutcome[]=['companyKnowledgeSaved','companyKnowledgeCleared','companyKnowledgeSavedOpenKept','companyKnowledgeClearedOpenKept','companyKnowledgeUnchanged'];

// One part of the Company knowledge as an Owner or a Manager sees it (#27; design-reference: sovKnowHTML, saveKnow): the
// page with its Edit button, which turns it into a text field. Escape cancels, Ctrl or Cmd with S or Enter saves; focus goes back to
// Edit either way. The server checks the Role again, and the page is read again once it has saved. The save says what
// text the editor opened: when someone else changed the page meanwhile the server refuses it (#1359), the person's words
// stay in the field, and the page is read again and shown under it; the next save is made over that text. Edit is offered
// only on this visit's own read (`fresh`); an editor already open stays when a read again fails. The page is shown as it
// is now, and taken as what the editor opened, only once a read made after the refusal has come back (its `readAt`): a
// read again that fails keeps the text from before, which is never shown as the page now. The refusal is set against the
// latest read when it comes back, not the one its save was sent from, so a read that landed on the way is not taken as
// newer. Once taken, the page stays shown under the field while a later read fails: the read kept is that same page.
// After a good save the editor stays open on the saved words, read-only and busy, until the read made after the save
// comes back (`fresh` for a newer drawing of the page, `asked`), then closes on it; it cannot be closed meanwhile: the old text is never shown, and Edit never opens on it,
// so the next save is made over the text just saved (#1924).
export default function KnowledgeEditor({company,part,title,body,person,fresh,readAt,asked,children}:{company:string,part:string,title:string,body:string,person:string,fresh:boolean,readAt:number,asked:number,children:ReactNode}) {
 const {t}=useI18n(); const redraw=useSettingsRedraw();
 const [draft,setDraft]=useState<string|null>(null); const [error,setError]=useState<KnowledgeOutcome|''>('');
 // `behind`: the read the page held when a save was refused as changed; `now`: a read made since has come back.
 const [opened,setOpened]=useState(body); const [behind,setBehind]=useState<number|null>(null);
 const latestRead=useRef(readAt); useEffect(()=>{ latestRead.current=readAt; },[readAt]);
 const latestAsked=useRef(asked); useEffect(()=>{ latestAsked.current=asked; },[asked]);
 const now=behind!==null&&readAt!==behind;
 // `savedOver`: the drawing the page was on when a save landed; the editor closes once a newer drawing's read is back. A
 // read asked before the save (one tried again after it failed) answers that same drawing, so it never closes it.
 const [savedOver,setSavedOver]=useState<number|null>(null); const closing=savedOver!==null;
 const shut=()=>{ setError(''); setBehind(null); setSavedOver(null); setDraft(null); };
 if(closing&&fresh&&asked!==savedOver) shut();
 // Refused as changed, the editor takes the page as read again (shown under the field) as what it now opened.
 if(now&&fresh&&opened!==body) setOpened(body);
 const [pending,startTransition]=useTransition();
 const editButton=useRef<HTMLButtonElement>(null); const field=useRef<HTMLTextAreaElement>(null); const moved=useRef(false);
 const busy=pending||closing;
 const kept=useKeptText(person,`knowledge:${company}:${part}`); const fromDraft=useRef(false);
 // An unsaved page comes back after a reload or Back with its editor open, over the page it opened on (#1746): the save
 // made from it is refused as changed if the page changed meanwhile, as any save over a change is (#1359).
 useEffect(()=>{
  if(fromDraft.current||!kept.restored||!fresh||draft!==null) return;
  fromDraft.current=true; moved.current=true;
  setError(''); setBehind(null); setOpened(kept.from??body); setDraft(kept.text);
 },[kept.restored,fresh]); // eslint-disable-line react-hooks/exhaustive-deps -- once, when a kept page and this visit's read are both here
 // A refusal as changed takes the page as it is now as what the editor opened (#1359): the kept draft follows it.
 useEffect(()=>{ if(draft!==null&&draft===kept.text) kept.write(draft,opened); },[opened]); // eslint-disable-line react-hooks/exhaustive-deps -- only when the text the editor opened moved
 // Saved words waiting for the page read again are not unsaved: a link out of Settings is not held back for them.
 const editing=draft!==null; const dirty=draft!==null&&!closing&&draft.trim()!==body.trim();
 useEffect(()=>{ if(moved.current) (editing?field:editButton).current?.focus(); },[editing]);
 // A link that would leave the page with the text changed keeps the person here: the reference's sovDirty (#169), a
 // section's or, beside the Settings page, the rail's and the top bar's (#3812).
 useEffect(()=>{
  if(!dirty) return;
  const leaving=(event:MouseEvent)=>{
   const target=event.target instanceof Element?event.target.closest('a[href]'):null;
   if(!(target instanceof HTMLAnchorElement)||!opensHere(event,target)) return;
   event.preventDefault(); event.stopPropagation(); event.stopImmediatePropagation();
   toast(t('knowSaveOrCancel'));
   document.getElementById('know-save')?.focus();
  };
  document.addEventListener('click',leaving,true);
  return ()=>document.removeEventListener('click',leaving,true);
 },[dirty,t]);
 const open=()=>{ moved.current=true; setError(''); setBehind(null); setOpened(body); setDraft(body); };
 const close=()=>{ if(busy) return; moved.current=true; kept.clear(); shut(); };
 const save=()=>{ if(draft===null||busy) return; startTransition(async()=>{
  const outcome=await saveCompanyKnowledge(company,part,opened,draft).catch(():KnowledgeOutcome=>'companyKnowledgeFailed');
  if(outcome==='companyKnowledgeChanged') { setBehind(latestRead.current); redraw.inPlace(); }
  if(!saved.includes(outcome)) { setError(outcome); field.current?.focus(); return; }
  toast(t(outcome,title));
  // The page leaves edit mode once the text is read again after the save, so the old text is never shown in between.
  kept.clear(); moved.current=true; setError(''); setBehind(null); setSavedOver(latestAsked.current); redraw.inPlace();
 }); };
 const keys=(event:KeyboardEvent<HTMLElement>)=>{
  if(event.key==='Escape') { event.preventDefault(); close(); }
  // By the key's place, not its letter, so Ctrl+S also saves on an Arabic keyboard (where that key types seen).
  else if((event.ctrlKey||event.metaKey)&&event.code==='KeyS') { event.preventDefault(); save(); }
 };
 // #2069: Enter at the end of a "•" line starts the next "• " line, and Enter on the empty bullet ends the list. The edit
 // is made natively, so one Ctrl+Z takes the "• " back; every other Enter is the browser's own.
 const enter=(event:KeyboardEvent<HTMLTextAreaElement>)=>{
  saveKey(event,save);
  if(busy||event.key!=='Enter'||event.shiftKey||event.altKey||event.ctrlKey||event.metaKey||event.nativeEvent.isComposing||event.nativeEvent.keyCode===229) return;
  const box=event.currentTarget; if(box.selectionStart!==box.selectionEnd) return;
  const edit=knowledgeEnter(box.value,box.selectionStart); if(!edit) return;
  event.preventDefault();
  box.setSelectionRange(edit.from,edit.to);
  if(edit.insert) document.execCommand('insertText',false,edit.insert); else document.execCommand('delete');
 };
 return <article className="know-page" aria-labelledby={editing?'know-edit-l':'know-h'} aria-busy={busy||undefined} onKeyDown={editing?keys:undefined}>
  {editing?<>
   <div className="set-field"><span className="set-label-row"><label className="set-label" htmlFor="know-edit" id="know-edit-l">{t('knowEditPart',title)}</label>
    <InfoTip about={title} id="know-edit-hint">{t('knowEditHint')}</InfoTip></span>
    <textarea ref={field} className="set-input set-textarea know-ta" id="know-edit" data-pasted="markdown" rows={12} dir="auto" aria-describedby="know-edit-hint know-edit-count know-edit-err" aria-invalid={!!error||undefined} readOnly={busy}
     value={draft} onChange={event=>{ setDraft(event.target.value); setError(''); kept.write(event.target.value,opened); }} onKeyDown={enter}/>
    <div className="set-hint-row set-hint-row--end"><SetCount id="know-edit-count" count={knowledgeCharacters(draft)} limit={knowledgeLimit}/></div>
    {error&&<span className="set-err" id="know-edit-err" role="alert">{t(error)}</span>}
   </div>
   <div className="panel-form__row panel-form__row--end"><button type="button" className="btn btn--secondary btn--sm" disabled={busy} onClick={close}>{t('cancel')}</button>
    <button type="button" className="btn btn--primary btn--sm" id="know-save" disabled={busy} onClick={save}>{t('save')}</button></div>
   {now&&<div className="know-now">{children}</div>}
  </>:<>
   <div className="know-page__top"><h4 className="know-page__h" id="know-h">{title}</h4>
    {fresh&&<button ref={editButton} type="button" className="btn btn--secondary btn--sm" id="know-edit-btn" onClick={open}><SettingsIcon name="pencil"/><span>{t('knowEdit')}</span></button>}</div>
   {children}
  </>}
 </article>;
}

// When the part was last edited, as a rule's row says when it was said (app/agent-made.tsx useSaidWhen): in the
// reader's own zone once the page has hydrated, today and yesterday with the time, an older day without it.
export function KnowledgeEditedAt({at}:{at:string}) {
 const {zone,when}=useSaidWhen(at);
 return <time dateTime={at} data-utc={zone}>{when}</time>;
}
