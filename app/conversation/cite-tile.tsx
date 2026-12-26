'use client';
// A cite in the message box (#5034): its tile among what the message carries, and the small field its comment is written in, over
// the box where a file's preview opens. Its words are selected in the transcript (./cites.tsx).
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { useFitBox } from '@/lib/fit-box';
import { citesOf, withCites, type Cite } from '@/lib/cites.mjs';
import { newId } from '@/lib/new-id';

type HeldCite=Cite&{id:string};
/** The cites a message box holds beside its words, and the message the two make. */
export function useCites() {
 const [cites,setCites]=useState<HeldCite[]>([]);
 return {cites,
  /** The message as it is sent and kept. */
  carry:(words:string)=>withCites(words,cites),
  /** Takes a sent or kept message's cites into the box and gives its words. */
  take(message:string) { const held=citesOf(message); setCites(held.cites.map(cite=>({...cite,id:newId()}))); return held.words; },
  /** Adds one, or finds the same words cited already, and gives its id. */
  add(cite:Omit<Cite,'comment'>) {
   const same=cites.find(each=>each.reply===cite.reply&&each.at===cite.at&&each.quote===cite.quote);
   if(same) return same.id;
   const id=newId(); setCites(current=>[...current,{...cite,comment:'',id}]);
   return id;
  },
  change:(id:string,comment:string)=>setCites(current=>current.map(each=>each.id===id?{...each,comment}:each)),
  remove:(id:string)=>setCites(current=>current.filter(each=>each.id!==id)),
  clear:()=>setCites([])};
}
const lineOf=(words:string)=>words.replace(/\s+/g,' ').trim();

export function CiteTile({cite,open,onOpen,onRemove}:{cite:Cite,open:boolean,onOpen:()=>void,onRemove:()=>void}) {
 const {t}=useI18n(); const quote=lineOf(cite.quote), comment=lineOf(cite.comment); const named=quote.length>60?`${quote.slice(0,59)}…`:quote;
 return <div className={`att att--ref${open?' is-open':''}`} role="listitem">
  <button type="button" className="att__open" aria-expanded={open} aria-label={comment?t('citeTileCommented',named,comment):t('citeTile',named)} onClick={onOpen}><span className="att__mark"><ShellIcon name="quote"/></span>
   <span className="att__txt"><bdi className="att__n" dir="auto">{quote}</bdi><span className="att__m"><bdi dir="auto">{comment||t('citeNoComment')}</bdi></span></span></button>
  <button type="button" className="att__x" aria-label={t('citeRemoveNamed',named)} title={t('citeRemove')} onClick={onRemove}><ShellIcon name="x"/></button>
 </div>;
}

// What is written is the cite's at once, so a reload or Send keeps it: Escape puts back the comment there was. An Enter that ends
// a composed word is the keyboard's own; Safari tells it by its key code alone.
export function CiteEditor({cite,agent,change,close,send,remove}:{cite:Cite,agent?:string,change:(comment:string)=>void,close:()=>void,send:()=>void,remove:()=>void}) {
 const {t}=useI18n(); const field=useRef<HTMLTextAreaElement>(null); const was=useRef(cite.comment);
 useFitBox(field,cite.comment);
 useEffect(()=>{ const box=field.current; box?.focus(); box?.setSelectionRange(box.value.length,box.value.length); },[]);
 const cancel=()=>{ change(was.current); close(); };
 const keys=(event:KeyboardEvent)=>{
  if(event.nativeEvent.isComposing||event.keyCode===229) return;
  if(event.key==='Escape') { event.preventDefault(); event.stopPropagation(); cancel(); }
  else if(event.key==='Enter'&&event.target===field.current&&!event.shiftKey) { event.preventDefault(); if(event.ctrlKey||event.metaKey) send(); else close(); }
 };
 return <div className="strip"><section className="apv cite-edit" aria-label={t('citeEdit')} onKeyDown={keys}>
  <blockquote className="cite-edit__q" dir="auto" tabIndex={0}>{cite.quote}</blockquote>
  <textarea ref={field} className="cite-edit__in" data-pasted="words" rows={1} dir="auto" aria-label={t('citeComment')} placeholder={agent?t('citeCommentFor',agent):t('citeComment')} value={cite.comment} onChange={event=>change(event.target.value)}/>
  <div className="apv__foot"><button type="button" className="sbtn sbtn--quiet" onClick={remove}>{t('citeRemove')}</button><span className="apv__fill"/><button type="button" className="sbtn sbtn--quiet" onClick={cancel}>{t('cancel')}</button><button type="button" className="sbtn sbtn--primary" onClick={close}>{t('citeSave')}</button></div>
 </section></div>;
}
