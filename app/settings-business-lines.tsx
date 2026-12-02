'use client';
import { useState, useTransition, type FormEvent } from 'react';
import { useI18n } from '@/lib/i18n-client';
import type { BusinessLines as LinesRead } from '@/lib/business-lines.mjs';
import { Label } from './settings-overlay-parts';
import { SettingsIcon } from './settings-icons';
import { makeBusinessLine } from './business-lines-actions';
import { partUrl, useSettingsPart, firstReading, PartReading } from './settings-part-read';
import { toast } from './toast';
import { rereadBoard } from './board-read';

// Settings → Business lines (#1157, spec #1050): the Company's lines, read from the business-lines Skill of its shared
// space in the Engine (lib/business-lines.mjs), each with its name, its short description and the slug its Cards carry.
// Every Role reads them; an Administrator adds one with a name and a short description, and the list is read again from
// the Engine once it is made, so it shows what every Agent reads, and so is the board behind Settings, whose line filter
// offers it at once (#1158). The server checks the Role again.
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
 else list=<ul className="panel-card" id="bl-list">{lines.map(line=><li key={line.slug} className="panel-row" id={`bl-${line.slug}`}>
  <span className="panel-row__icon"><SettingsIcon name="layers"/></span>
  <span className="panel-row__text">
   <span className="panel-row__t"><bdi>{line.name}</bdi></span>
   <span className="panel-row__d" dir="auto">{line.description}</span>
   <span className="panel-row__d">{t('linesSlug')} <bdi dir="ltr"><code>{line.slug}</code></bdi></span>
  </span></li>)}</ul>;
 return <>
  {!owner&&<p className="ro-note"><SettingsIcon name="shield"/><span>{t('linesOwnerOnly')}</span></p>}
  <section className="dp-sec" aria-label={t('settingsLines')}>
   {list}
   {read.state==='failed'&&lines&&<p className="set-hint" role="status">{t('settingsPartReadAgain')}</p>}
  </section>
  {owner&&<NewLine company={company} onMade={()=>{ setAgain(value=>value+1); rereadBoard(company); }}/>}
 </>;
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
