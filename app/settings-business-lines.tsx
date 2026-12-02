'use client';
import { useState, useTransition, type FormEvent } from 'react';
import { useI18n } from '@/lib/i18n-client';
import type { BusinessLine, BusinessLines as LinesRead } from '@/lib/business-lines.mjs';
import { Label } from './settings-overlay-parts';
import { SettingsIcon } from './settings-icons';
import { editBusinessLine, makeBusinessLine } from './business-lines-actions';
import { partUrl, useSettingsPart, firstReading, PartReading } from './settings-part-read';
import { toast } from './toast';
import { rereadBoard } from './board-read';

// Settings → Business lines (#1157, spec #1050): the Company's lines, read from the business-lines Skill of its shared
// space in the Engine (lib/business-lines.mjs), each with its name, its short description and the slug its Cards carry.
// Every Role reads them; an Administrator adds one with a name and a short description, or edits a line's name and
// description in its row (#1159), and the list is read again from the Engine once it changes, so it shows what every
// Agent reads, and so is the board behind Settings, whose line filter offers it at once (#1158). The server checks the
// Role again.
const good=(data:LinesRead)=>Array.isArray(data?.lines);
const madeOutcomes=['businessLineMade','businessLineNumbered'];

export function BusinessLines({company,owner,asked}:{company:string,owner:boolean,asked:number}) {
 const {t}=useI18n();
 const [again,setAgain]=useState(0);
 const read=useSettingsPart<LinesRead>(partUrl(company,'lines'),asked+again,good);
 const lines=read.data?.lines;
 let list;
 if(firstReading(read)) list=<PartReading/>;
 else if(!lines) list=<div className="panel-card"><p className="panel-empty" id="bl-unread">{t('linesUnread')}</p></div>;
 else if(!lines.length) list=<div className="panel-card"><p className="panel-empty" id="bl-none">{t('linesNone')}</p></div>;
 else list=<ul className="panel-card" id="bl-list">{lines.map(line=><LineRow key={line.slug} company={company} line={line} owner={owner} onChanged={()=>{ setAgain(value=>value+1); rereadBoard(company); }}/>)}</ul>;
 return <>
  {!owner&&<p className="ro-note"><SettingsIcon name="shield"/><span>{t('linesOwnerOnly')}</span></p>}
  <section className="dp-sec" aria-label={t('settingsLines')}>
   {list}
   {read.state==='failed'&&lines&&<p className="set-hint" role="status">{t('settingsPartReadAgain')}</p>}
  </section>
  {owner&&<NewLine company={company} onMade={()=>{ setAgain(value=>value+1); rereadBoard(company); }}/>}
 </>;
}

// One line: its name, its short description and the slug its Cards carry. An Administrator opens its form to edit the
// name and the description; the slug never changes, so no Card moves. A refusal stays in the row with the text kept.
function LineRow({company,line,owner,onChanged}:{company:string,line:BusinessLine,owner:boolean,onChanged:()=>void}) {
 const {t}=useI18n();
 const [open,setOpen]=useState(false);
 const [name,setName]=useState(line.name); const [description,setDescription]=useState(line.description);
 const [error,setError]=useState(''); const [pending,startTransition]=useTransition();
 const id=`bl-${line.slug}`;
 const toggle=()=>{ setOpen(!open); setName(line.name); setDescription(line.description); setError(''); };
 const save=(event:FormEvent)=>{ event.preventDefault(); if(pending) return; startTransition(async()=>{
  const answer=await editBusinessLine(company,line.slug,name,description).catch(()=>({outcome:'businessLineFailed',slug:undefined}));
  // A line gone meanwhile leaves the list once it is read again, so its answer is a toast, not the row's error.
  if(answer.outcome==='businessLineGone') { toast(t(answer.outcome)); onChanged(); return; }
  if(answer.outcome!=='businessLineEdited'&&answer.outcome!=='businessLineUnchanged') { setError(answer.outcome); return; }
  setError(''); setOpen(false);
  toast(t(answer.outcome,name.trim(),line.slug));
  onChanged();
 }); };
 return <li className="bl-line" id={id}><div className="panel-row">
  <span className="panel-row__icon"><SettingsIcon name="layers"/></span>
  <span className="panel-row__text">
   <span className="panel-row__t"><bdi>{line.name}</bdi></span>
   <span className="panel-row__d" dir="auto">{line.description}</span>
   <span className="panel-row__d">{t('linesSlug')} <bdi dir="ltr"><code>{line.slug}</code></bdi></span>
  </span>
  {owner&&<span><button type="button" className="link-btn" id={`${id}-edit`} aria-expanded={open} aria-controls={`${id}-form`}
   aria-label={t('linesEditLabel',line.name)} onClick={toggle}>{t('linesEdit')}</button></span>}</div>
  {owner&&open&&<form className="sub-step" id={`${id}-form`} onSubmit={save} aria-busy={pending||undefined}>
   <div className="set-field"><label className="set-label" htmlFor={`${id}-name`}>{t('linesName')}</label>
    <input className="set-input" id={`${id}-name`} type="text" dir="auto" autoComplete="off" value={name} readOnly={pending}
     aria-describedby={`${id}-name-hint ${id}-err`} aria-invalid={!!error||undefined} onChange={event=>{ setName(event.target.value); setError(''); }}/>
    <span className="set-hint" id={`${id}-name-hint`}>{t('linesEditHint',line.slug)}</span></div>
   <div className="set-field"><label className="set-label" htmlFor={`${id}-description`}>{t('linesDescription')}</label>
    <input className="set-input" id={`${id}-description`} type="text" dir="auto" autoComplete="off" value={description} readOnly={pending}
     aria-describedby={`${id}-err`} aria-invalid={!!error||undefined} onChange={event=>{ setDescription(event.target.value); setError(''); }}/></div>
   {error&&<p className="set-err" id={`${id}-err`} role="alert">{t(error)}</p>}
   <div className="panel-form__row panel-form__row--end">
    <button type="button" className="btn btn--secondary btn--sm" id={`${id}-cancel`} disabled={pending} onClick={toggle}>{t('cancel')}</button>
    <button type="submit" className="btn btn--primary btn--sm" id={`${id}-save`} disabled={pending}>{t('save')}</button></div>
  </form>}
 </li>;
}

// The Administrator's form: a name and a short description, each on one line. Their limits are the server's to say
// (check_business_line): a refusal stays under the form, in the interface's language, with the text kept to put right.
function NewLine({company,onMade}:{company:string,onMade:()=>void}) {
 const {t}=useI18n();
 const [name,setName]=useState(''); const [description,setDescription]=useState('');
 const [error,setError]=useState(''); const [pending,startTransition]=useTransition();
 const add=(event:FormEvent)=>{ event.preventDefault(); if(pending) return; startTransition(async()=>{
  const answer=await makeBusinessLine(company,name,description).catch(()=>({outcome:'businessLineFailed',slug:undefined}));
  if(!madeOutcomes.includes(answer.outcome)) { setError(answer.outcome); return; }
  setError(''); setName(''); setDescription('');
  toast(t(answer.outcome,name.trim(),answer.slug??''));
  onMade();
 }); };
 return <section className="dp-sec" aria-labelledby="bl-new-h"><Label id="bl-new-h">{t('linesAddTitle')}</Label>
  <form className="panel-card set-card" id="bl-new" onSubmit={add} aria-busy={pending||undefined}>
   <div className="set-field"><label className="set-label" htmlFor="bl-name">{t('linesName')}</label>
    <input className="set-input" id="bl-name" type="text" dir="auto" autoComplete="off" value={name} readOnly={pending}
     aria-describedby="bl-name-hint bl-err" aria-invalid={!!error||undefined} onChange={event=>{ setName(event.target.value); setError(''); }}/>
    <span className="set-hint" id="bl-name-hint">{t('linesNameHint')}</span></div>
   <div className="set-field"><label className="set-label" htmlFor="bl-description">{t('linesDescription')}</label>
    <input className="set-input" id="bl-description" type="text" dir="auto" autoComplete="off" value={description} readOnly={pending}
     aria-describedby="bl-err" aria-invalid={!!error||undefined} onChange={event=>{ setDescription(event.target.value); setError(''); }}/></div>
   {error&&<p className="set-err" id="bl-err" role="alert">{t(error)}</p>}
   <div className="panel-form__row panel-form__row--end"><button type="submit" className="btn btn--primary btn--sm" id="bl-add" disabled={pending}>{t('linesAdd')}</button></div>
  </form>
 </section>;
}
