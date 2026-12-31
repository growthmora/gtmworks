'use client';
import { useActionState, useRef, useState } from 'react';
import { useHydrated } from '@/lib/hydrated';
import { useI18n } from '@/lib/i18n-client';
import { Label } from './settings-page-parts';
import { SetCount } from './settings-count';
import { SettingsReadAgain } from './settings-read-again';
import { useSettingsRedraw } from './settings-redraw';
import { saveMemberNote } from './member-note-actions';
import { useKeptField } from './kept-text';
import { focusBack, whileSaving } from './while-saving';
import { noteLimit, secretLike } from '@/lib/secret-text.mjs';
import en from '@/lib/messages/member-note.en.json';
import { saveFormKey } from '@/lib/save-key';

// A Member's own note for the Agents in this Company, laid out as the reference lays out standing instructions (a quiet
// label over a card holding the text, a hint with the count, and Save). It is checked here for length and anything
// that looks like a secret before it is sent; the server action and the database check both again. It loads only when
// the account section is open (settings-page.tsx), so no other page carries it, nor its strings: they live in
// member-note.en.json, in this component's own chunk, not in the catalogue every route loads.
const text:Record<string,string>=en;
const t=(key:string,...values:unknown[])=>text[key].replace(/\{(\d+)\}/g,(_,index)=>String(values[Number(index)] ?? ''));
export default function MemberNote({company,person='',note}:{company:string,person?:string,note:string|null}) {
 // The note as it was first read: until then there is no box, since a save from an empty one would replace the note kept.
 const [read,setRead]=useState(note);
 if(read===null&&note!==null) setRead(note);
 return read===null?<section className="dp-sec" aria-labelledby="ac-h-note"><Label id="ac-h-note">{t('memberNote')}</Label>
  <div className="panel-card"><p className="panel-empty" role="alert">{t('memberNoteUnread')} <SettingsReadAgain/></p></div></section>
  :<NoteForm company={company} person={person} note={read}/>;
}
function NoteForm({company,person,note}:{company:string,person:string,note:string}) {
 const {locale,t:say}=useI18n(); const redraw=useSettingsRedraw();
 // Typed over the note saved, it is kept in the person's browser until it is saved (#5222).
 const [held,setHeld]=useState(note); const box=useKeptField(person,`note:${company}`,held); const value=box.value; const sent=useRef(note); const field=useRef<HTMLTextAreaElement>(null); const button=useRef<HTMLButtonElement>(null);
 const [message,save,pending]=useActionState(async(before:Awaited<ReturnType<typeof saveMemberNote>>,form:FormData)=>{
  const answer=await saveMemberNote(before,form).catch(()=>'memberNoteFailed' as const);
  // The browser keeps the pages it has shown: without this the note saved before comes back with the page, and a save
  // from there puts it over this one.
  if(answer==='memberNoteSaved') { focusBack(field.current,button.current); setHeld(sent.current); box.saved(sent.current); redraw.inPlace(); }
  return answer;
 },'');
 const [edited,setEdited]=useState(false);
 // Read-only until hydrated: text typed into the server-drawn form before this chunk arrives would be lost.
 const hydrated=useHydrated();
 const local=value.trim().length>noteLimit?'memberNoteTooLong':secretLike(value)?'memberNoteSecret':'';
 const shown=edited?local:local||message;
 const count=(number:number)=>new Intl.NumberFormat(locale).format(number);
 const failed=shown&&shown!=='memberNoteSaved';
 // Nothing to save, so Save rests, as the page's other Saves do; a refused save can be sent again.
 const same=value.trim()===held.trim();
 return <section className="dp-sec" aria-labelledby="ac-h-note"><Label id="ac-h-note" info={t('memberNoteD')}>{t('memberNote')}</Label>
  <form className="panel-card set-card" action={form=>{ if(pending) return; setEdited(false); sent.current=value; save(form); }}>
   <div className="set-field">
    <label className="sr-only" htmlFor="ac-note">{t('memberNote')}</label>
    <input type="hidden" name="company" value={company}/>
    <textarea ref={field} className="set-input set-textarea" id="ac-note" name="note" rows={6} dir="auto" placeholder={t('memberNotePlaceholder')} aria-describedby="ac-note-count ac-note-status" aria-invalid={!!failed||undefined} readOnly={!hydrated} value={value} onChange={event=>{ box.type(event.target.value); setEdited(true); }} onKeyDown={saveFormKey}/>
    <div className="set-hint-row"><SetCount id="ac-note-count" count={value.trim().length} limit={noteLimit}/></div>
   </div>
   <p id="ac-note-status" className={failed?'set-err':'set-hint'} role={failed?'alert':'status'}>{shown?t(shown,count(noteLimit)):box.restored?say('settingsSaveBar'):null}</p>
   <button type="submit" className="btn btn--primary btn--sm" ref={button} disabled={!hydrated||(!pending&&(!!local||same))} {...whileSaving(pending)}>{t('memberNoteSave')}</button>
  </form>
 </section>;
}
