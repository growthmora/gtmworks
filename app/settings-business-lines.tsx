'use client';
import { useEffect, useState, useTransition, type FormEvent } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { AgentsOlder, agentsOlder } from './agents-older';
import type { BusinessLine, BusinessLines as LinesRead } from '@/lib/business-lines.mjs';
import { Label } from './settings-page-parts';
import { SettingsIcon } from './settings-icons';
import { countBusinessLineCards, editBusinessLine, makeBusinessLine, removeBusinessLine } from './business-lines-actions';
import { partUrl, useSettingsPart, firstReading, PartReading } from './settings-part-read';
import { toast } from './toast';
import { rereadBoard } from './board-read';
import { counted } from '@/lib/i18n.mjs';
import { useSettingsList } from './settings-list-bar';
import { byText } from '@/lib/settings-list.mjs';
import { focusBack, whileSaving } from './while-saving';
import { TryAgain } from './try-again';

// Settings → Business lines (#1157, spec #1050): the Company's lines, read from the business-lines Skill of its shared
// space in the Engine (lib/business-lines.mjs), each with its name and its short description; the slug its Cards carry is
// the Engine's and is not drawn (#4457).
// Every Role reads them; an Administrator adds one with a name and a short description, or edits a line's name and
// description in its row (#1159), or removes one no open Card carries after being told how many Cards carry it (#1160),
// and the list is read again from the Engine once it changes, so it shows what every
// Agent reads, and so is the board behind Settings, whose line filter offers it at once (#1158). The server checks the
// Role again.
const good=(data:LinesRead)=>Array.isArray(data?.lines);
const madeOutcomes=['businessLineMade','businessLineNumbered','businessLineMadeOpenKept','businessLineNumberedOpenKept'];

export function BusinessLines({company,owner,asked}:{company:string,owner:boolean,asked:number}) {
 const {t}=useI18n();
 const [again,setAgain]=useState(0);
 const read=useSettingsPart<LinesRead>(partUrl(company,'lines'),asked+again,good);
 const lines=read.data?.lines;
 // The search and sort of Settings' long lists (#3427, app/settings-list-bar.tsx): a line is found by what its row shows,
 // its name and its short description; the list is in the Company's own order or by name. A line has no state
 // to filter by, so no filter is offered. A line the search leaves out stays drawn, hidden, so an edit open in it (its words,
 // a refusal, the line as another Administrator left it) is there when the search is cleared.
 const {ordered,hides,bar,none}=useSettingsList(lines??[],{id:'bl',label:t('linesSearch'),text:line=>`${line.name} ${line.description} ${line.slug}`,
  sorts:[{key:'given',label:t('linesSortGiven'),compare:null},{key:'name',label:t('linesSortName'),compare:byText(line=>line.name)}]});
 let list;
 if(firstReading(read)) list=<PartReading/>;
 else if(!lines) list=<div className="panel-card"><p className="panel-empty" id="bl-unread"><span>{t('linesUnread')}</span> <TryAgain again={read.again} asking={read.asking}/></p></div>;
 else if(!lines.length) list=<div className="panel-card"><p className="panel-empty" id="bl-none">{t('linesNone')}</p></div>;
 else list=<>{bar}{none&&<div className="panel-card">{none}</div>}<ul className="panel-card" id="bl-list" hidden={!!none||undefined}>{ordered.map(line=><LineRow key={`${line.slug} ${line.instance??''}`} hidden={hides(line)} company={company} line={line} owner={owner} onChanged={()=>{ setAgain(value=>value+1); rereadBoard(company); }}/>)}</ul></>;
 return <>
  {!owner&&<p className="ro-note"><SettingsIcon name="shield"/><span>{t('linesOwnerOnly')}</span></p>}
  <section className="dp-sec" id="bl-lines" tabIndex={-1} aria-label={t('settingsLines')}>
   {list}
   {read.state==='failed'&&lines&&<p className="set-hint" role="status"><span>{t('settingsPartReadAgain')}</span> <TryAgain again={read.again} asking={read.asking}/></p>}
  </section>
  {owner&&<NewLine company={company} onMade={()=>{ setAgain(value=>value+1); rereadBoard(company); }}/>}
 </>;
}

// One line: its name and its short description. An Administrator opens its form to edit the
// name and the description; the slug never changes, so no Card moves. A refusal stays in the row with the text kept. The
// save says what name and description the form opened: when another Administrator changed the line meanwhile the server
// refuses it with the line as it is now (#1437), which is shown under the form and taken as what the form opened, so the
// next save is made over it. A row is keyed by the line's instance too, and the edit and the removal send it (#3482): a
// line removed and made again at its slug by another Administrator is a new row, and a form still open on the old one
// is refused as gone, so it never lands on the new line.
function LineRow({company,line,owner,hidden,onChanged}:{company:string,line:BusinessLine,owner:boolean,hidden:boolean,onChanged:()=>void}) {
 const {t}=useI18n();
 const [open,setOpen]=useState(false); const [removing,setRemoving]=useState(false);
 const [name,setName]=useState(line.name); const [description,setDescription]=useState(line.description);
 const [error,setError]=useState(''); const [pending,startTransition]=useTransition();
 const [opened,setOpened]=useState({instance:line.instance,name:line.name,description:line.description}); const [now,setNow]=useState<BusinessLine|null>(null);
 const id=`bl-${line.slug}`;
 const toggle=()=>{ setOpen(!open); setRemoving(false); setName(line.name); setDescription(line.description); setError('');
  setOpened({instance:line.instance,name:line.name,description:line.description}); setNow(null); };
 const toggleRemove=()=>{ setRemoving(!removing); setOpen(false); };
 // The form's buttons keep the keyboard focus while it is saved (whileSaving, #3518); the form closed, by a save or by
 // Cancel, gives it to the line's Edit, so the next Tab goes on from the row.
 const close=()=>{ toggle(); focusBack(document.getElementById(`${id}-edit`),document.getElementById(`${id}-form`)); };
 const save=(event:FormEvent)=>{ event.preventDefault(); if(pending) return; startTransition(async()=>{
  const answer:{outcome:string,slug?:string,line?:BusinessLine}=await editBusinessLine(company,line.slug,opened,name,description).catch(()=>({outcome:'businessLineFailed'}));
  // A line gone meanwhile leaves the list once it is read again, so its answer is a toast, not the row's error.
  if(answer.outcome==='businessLineGone') { toast(t(answer.outcome)); onChanged(); return; }
  // Changed by someone else: the person's words stay in the fields, and the line as it is now is shown under them.
  if(answer.outcome==='businessLineChanged'&&answer.line) { const held=answer.line; setOpened({instance:held.instance,name:held.name,description:held.description}); setNow(held); setError(answer.outcome); onChanged(); return; }
  if(answer.outcome!=='businessLineEdited'&&answer.outcome!=='businessLineEditedOpenKept'&&answer.outcome!=='businessLineUnchanged') { setError(answer.outcome); return; }
  setError(''); setNow(null); setOpen(false); focusBack(document.getElementById(`${id}-edit`),document.getElementById(`${id}-form`));
  toast(t(answer.outcome,name.trim(),line.slug));
  onChanged();
 }); };
 return <li className="bl-line" id={id} hidden={hidden||undefined}><div className="panel-row">
  <span className="panel-row__text">
   <span className="panel-row__t"><bdi>{line.name}</bdi></span>
   <span className="panel-row__d" dir="auto">{line.description}</span>
  </span>
  {owner&&<span><button type="button" className="link-btn" id={`${id}-edit`} aria-expanded={open} aria-controls={`${id}-form`}
   aria-label={t('linesEditLabel',line.name)} onClick={toggle}>{t('linesEdit')}</button>
   {' · '}<button type="button" className="link-btn" id={`${id}-remove`} aria-expanded={removing} aria-controls={`${id}-removal`}
   aria-label={t('linesRemoveLabel',line.name)} onClick={toggleRemove}>{t('linesRemove')}</button></span>}</div>
  {owner&&removing&&<RemoveLine company={company} line={line} id={id} onCancel={()=>{ document.getElementById(`${id}-remove`)?.focus(); toggleRemove(); }} onChanged={onChanged}/>}
  {owner&&open&&<form className="sub-step" id={`${id}-form`} onSubmit={save} aria-busy={pending||undefined}>
   <div className="set-field"><label className="set-label" htmlFor={`${id}-name`}>{t('linesName')}</label>
    <input className="set-input" id={`${id}-name`} type="text" dir="auto" autoComplete="off" value={name} readOnly={pending}
     aria-describedby={`${id}-err`} aria-invalid={!!error||undefined} onChange={event=>{ setName(event.target.value); setError(''); }}/></div>
   <div className="set-field"><label className="set-label" htmlFor={`${id}-description`}>{t('linesDescription')}</label>
    <input className="set-input" id={`${id}-description`} type="text" dir="auto" autoComplete="off" value={description} readOnly={pending}
     aria-describedby={`${id}-err`} aria-invalid={!!error||undefined} onChange={event=>{ setDescription(event.target.value); setError(''); }}/></div>
   {error&&<p className="set-err" id={`${id}-err`} role="alert">{t(error)}</p>}
   {now&&<div className="set-field" id={`${id}-now`} role="group" aria-label={t('linesNow')}><span className="set-label">{t('linesNow')}</span>
    <span className="panel-row__t"><bdi>{now.name}</bdi></span><span className="panel-row__d" dir="auto">{now.description}</span></div>}
   <div className="panel-form__row panel-form__row--end">
    <button type="button" className="btn btn--secondary btn--sm" id={`${id}-cancel`} {...whileSaving(pending)} onClick={()=>{ if(!pending) close(); }}>{t('cancel')}</button>
    <button type="submit" className="btn btn--primary btn--sm" id={`${id}-save`} {...whileSaving(pending)}>{t('save')}</button></div>
  </form>}
 </li>;
}

// A line's removal (#1160): the Cards that carry it are counted first, open and archived, and the Administrator is told
// how many before they confirm. A line an open Card carries cannot be removed: no confirm is offered, and the server
// refuses one sent meanwhile with how many open Cards carry it, which the panel then shows. Archived Cards keep the slug.
function RemoveLine({company,line,id,onCancel,onChanged}:{company:string,line:BusinessLine,id:string,onCancel:()=>void,onChanged:()=>void}) {
 const {t}=useI18n();
 const [count,setCount]=useState<{open:number,archived:number}|null>(null);
 const [error,setError]=useState(''); const [pending,startTransition]=useTransition();
 useEffect(()=>{
  let live=true;
  countBusinessLineCards(company,line.slug).catch(()=>({outcome:'businessLineCardsUnread'} as {outcome:string,open?:number,archived?:number})).then(answer=>{
   if(!live) return;
   if(answer.outcome==='businessLineCards'&&typeof answer.open==='number'&&typeof answer.archived==='number') setCount({open:answer.open,archived:answer.archived});
   else setError(answer.outcome);
  });
  return ()=>{ live=false; };
 },[company,line.slug]);
 const remove=()=>{ if(pending) return; startTransition(async()=>{
  const answer=await removeBusinessLine(company,line.slug,line.instance).catch(()=>({outcome:'businessLineFailed'} as {outcome:string,open?:number}));
  // The line's row leaves with its buttons: the list has the keyboard, so the next Tab goes on from it.
  if(answer.outcome==='businessLineRemoved'||answer.outcome==='businessLineRemovedOpenKept'||answer.outcome==='businessLineGone') { focusBack(document.getElementById('bl-lines'),document.getElementById(id)); toast(t(answer.outcome,line.name)); onChanged(); return; }
  if(answer.outcome==='businessLineInUse'&&typeof answer.open==='number') { setCount(now=>({open:answer.open??0,archived:now?.archived??0})); setError('businessLineInUse'); return; }
  setError(answer.outcome);
 }); };
 let told='';
 if(count) told=count.open?t(...counted('linesRemoveOpen',count.open))
  :count.archived?t(...counted('linesRemoveArchived',count.archived)):t('linesRemoveNone');
 const refusal=error==='businessLineInUse'?t(...counted(error,count?.open??0)):error?t(error):'';
 return <div className="sub-step danger-confirm" id={`${id}-removal`} role="group" aria-label={t('linesRemoveLabel',line.name)} aria-busy={pending||!count&&!error||undefined}>
  {!count&&!error&&<p id={`${id}-counting`} role="status">{t('linesRemoveCounting')}</p>}
  {count&&error!=='businessLineInUse'&&<p id={`${id}-count`} role="status">{told}</p>}
  {error===agentsOlder?<p className="set-hint" id={`${id}-remove-err`}><AgentsOlder company={company} onUpdated={()=>setError('')}/></p>:refusal&&<p className="set-err" id={`${id}-remove-err`} role="alert">{refusal}</p>}
  <div className="panel-form__row panel-form__row--end">
   <button type="button" className="btn btn--secondary btn--sm" id={`${id}-remove-cancel`} {...whileSaving(pending)} onClick={()=>{ if(!pending) onCancel(); }}>{t('cancel')}</button>
   {count&&!count.open&&<button type="button" className="btn btn--primary btn--sm" id={`${id}-remove-go`} {...whileSaving(pending)} onClick={remove}>{t('linesRemoveConfirm')}</button>}</div>
 </div>;
}

// The Administrator's form: a name and a short description, each on one line. Their limits are the server's to say
// (check_business_line): a refusal stays under the form, with the text kept to put right.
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
     aria-describedby="bl-err" aria-invalid={!!error||undefined} onChange={event=>{ setName(event.target.value); setError(''); }}/></div>
   <div className="set-field"><label className="set-label" htmlFor="bl-description">{t('linesDescription')}</label>
    <input className="set-input" id="bl-description" type="text" dir="auto" autoComplete="off" value={description} readOnly={pending}
     aria-describedby="bl-err" aria-invalid={!!error||undefined} onChange={event=>{ setDescription(event.target.value); setError(''); }}/></div>
   {error&&<p className="set-err" id="bl-err" role="alert">{t(error)}</p>}
   <div className="panel-form__row panel-form__row--end"><button type="submit" className="btn btn--primary btn--sm" id="bl-add" {...whileSaving(pending)}>{t('linesAdd')}</button></div>
  </form>
 </section>;
}
