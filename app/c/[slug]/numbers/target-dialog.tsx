'use client';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import type { OwnFigure, SavedFigure } from '@/lib/engine/figures.mjs';
import { AgentsOlder } from '@/app/agents-older';
import { whileSaving } from '@/app/while-saving';
import { directionOf } from '@/lib/bidi';
import { ShellIcon } from '@/components/shell-icon';
import { CheckedBy, Doubts, Windows } from './saved-parts';
import { press, told } from './target';
import { say, type Figures } from './saved-words';

// A figure's Target and the Agent that looks after it (#5940, ADR 0112), an Administrator's to set. A Saved figure is shown with what it
// counts, its last windows and who checked it, since the number is judged by them.
const money=['revenue','costPerLead','costPerSale'];
const plain=/^\d{1,15}(\.\d{1,4})?$/;

export default function TargetDialog({company,figure,name,figures,saved,closed}:{company:string,figure:OwnFigure|SavedFigure,name:string,figures:Figures,saved:()=>void,closed:()=>void}) {
 const {t}=useI18n(); const id=useId(); const box=useRef<HTMLDialogElement>(null), field=useRef<HTMLInputElement>(null), currency=useRef<HTMLInputElement>(null);
 const own='in_use' in figure?figure:null, kind=own?own.window.kind:figure.targets.find(one=>one.target)?.window??'month';
 const standing=(window:'week'|'month')=>figure.targets.find(one=>one.window===window)?.target??null;
 const [window,setWindow]=useState<'week'|'month'>(kind); const [number,setNumber]=useState(standing(kind)?.number??''); const [unit,setUnit]=useState(standing(kind)?.unit??'');
 const [only,setOnly]=useState(standing(kind)?.only??false); const [agent,setAgent]=useState(figure.looks_after);
 const [saving,setSaving]=useState(false); const [wrong,setWrong]=useState<'number'|'unit'|'second'|'unread'|'older'|null>(null);
 useLayoutEffect(()=>{ const dialog=box.current; if(dialog&&!dialog.open) { dialog.showModal(); field.current?.focus(); } },[]);
 const needsUnit=!own&&money.includes(figure.key), before=standing(window);
 const pick=(one:'week'|'month')=>{ if(saving) return; const there=standing(one); setWindow(one); setNumber(there?.number??''); setUnit(there?.unit??unit); setOnly(there?.only??false); setWrong(null); };
 const save=async(none=false)=>{
  const asked=number.trim(), changes=none||asked!==(before?.number??'')||!!before&&(only!==before.only||needsUnit&&unit!==before.unit);
  if(!none&&changes&&!plain.test(asked)) { setWrong('number'); field.current?.focus(); return; }
  if(!none&&changes&&needsUnit&&!/^[A-Z]{3}$/.test(unit)) { setWrong('unit'); currency.current?.focus(); return; }
  setSaving(true); setWrong(null);
  const acts=[...(changes?[{do:'target' as const,key:figure.key,window,number:none?null:asked,...(needsUnit&&!none?{unit}:{}),only:!none&&only}]:[]),...(agent!==figure.looks_after?[{do:'looks_after' as const,key:figure.key,profile:agent}]:[])];
  for(const act of acts) {
   const said=await press(company,act);
   if(said.state==='saved') continue;
   setSaving(false);
   // What was saved before this one is on the page already.
   if(act!==acts[0]) saved();
   if(said.state==='refused'&&(said.why==='second'||said.why==='number')) setWrong(said.why);
   else if(said.state==='unread'||said.state==='older') setWrong(said.state);
   else { told(said); saved(); box.current?.close(); }
   return;
  }
  setSaving(false); if(acts.length) { told({state:'saved'}); saved(); } box.current?.close();
 };
 const choice=(group:string,label:string,on:boolean,choose:()=>void)=><label className="ad-row"><input type="radio" name={`${id}-${group}`} checked={on} {...whileSaving(saving)} onChange={()=>{ if(!saving) choose(); }}/><span className="ad-row__text">{label}</span></label>;
 return <dialog ref={box} className="gw modal modal--sm cf-dlg ad-dlg" aria-labelledby={`${id}-title`} onClose={closed}>
  <form className="modal__inner" noValidate onSubmit={event=>{ event.preventDefault(); if(!saving) void save(); }}>
   <header className="modal__head"><div className="modal__titles"><h2 className="modal__title" id={`${id}-title`}><bdi>{say('numbersTargetOf',name)}</bdi></h2><p className="modal__sub">{say('numbersTargetSub')}</p></div>
    <button type="button" className="ibtn" aria-label={t('close')} onClick={()=>box.current?.close()}><ShellIcon name="x"/></button></header>
   <div className="modal__body" aria-busy={saving}>
    {own?.in_use&&<div className="figs__known"><p dir="auto">{own.sentence}</p><Doubts of={own} unit={own.unit} figures={figures}/><CheckedBy version={own.in_use} unit={own.unit} figures={figures}/>
     <Windows unit={own.unit} rows={own.series.filter(one=>!one.open).slice(-8)} of={own.in_use} figures={figures}/></div>}
    {!own&&<fieldset className="rule-part"><legend>{say('numbersTargetWindow')}</legend>{choice('window',say('numbersTargetEachWeek'),window==='week',()=>pick('week'))}{choice('window',say('numbersTargetEachMonth'),window==='month',()=>pick('month'))}</fieldset>}
    <div className="target-fields">
     <span><label className="set-label" htmlFor={`${id}-number`}>{say(figure.better==='more'?'numbersTargetNumberLeast':'numbersTargetNumberMost')}{own&&<> (<bdi>{own.unit}</bdi>)</>}</label>
      <input ref={field} id={`${id}-number`} className="set-input" dir="ltr" inputMode="decimal" autoComplete="off" maxLength={20} readOnly={saving} value={number} onChange={event=>setNumber(event.target.value)} {...(wrong==='number'?{'aria-invalid':true,'aria-describedby':`${id}-wrong`}:{})}/></span>
     {needsUnit&&<span><label className="set-label" htmlFor={`${id}-unit`}>{say('numbersTargetCurrency')}</label>
      <input ref={currency} id={`${id}-unit`} className="set-input" dir="ltr" autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={3} readOnly={saving} value={unit} onChange={event=>setUnit(event.target.value.toUpperCase().replace(/[^A-Z]/g,''))} {...(wrong==='unit'?{'aria-invalid':true,'aria-describedby':`${id}-wrong`}:{})}/></span>}</div>
    {(wrong==='number'||wrong==='unit')&&<span className="set-err" role="alert" id={`${id}-wrong`}>{say(wrong==='number'?'numbersTargetNumberWrong':'numbersTargetCurrencyWrong')}</span>}
    <fieldset className="rule-part"><legend className="sr-only">{say('numbersTarget')}</legend>{choice('only',say('numbersTargetEvery'),!only,()=>setOnly(false))}{choice('only',say('numbersTargetOnly'),only,()=>setOnly(true))}</fieldset>
    <label className="set-label" htmlFor={`${id}-agent`}>{say('numbersTargetLooksAfter')}</label>
    <select id={`${id}-agent`} className="set-input" value={agent} {...whileSaving(saving)} onChange={event=>{ if(!saving) setAgent(event.target.value); }}>{figures.agents.map(one=><option key={one.profile} value={one.profile} dir={directionOf(one.name,'ltr')}>{one.name}</option>)}</select>
    {wrong==='second'&&<span className="set-err" role="alert">{say('numbersTargetMainSecond')}</span>}
    {wrong==='unread'&&<span className="set-err" role="alert">{say('numbersSavedUnsaved')}</span>}
    {wrong==='older'&&<AgentsOlder company={company} onUpdated={()=>setWrong(null)}/>}
   </div>
   <footer className="modal__foot modal__foot--end">{before&&<button type="button" className="btn btn--ghost target-none" {...whileSaving(saving)} onClick={()=>{ if(!saving) void save(true); }}>{say('numbersTargetNone')}</button>}
    <button type="button" className="btn btn--secondary" onClick={()=>box.current?.close()}>{t('cancel')}</button>
    <button type="submit" className="btn btn--primary" {...whileSaving(saving)}>{t('numbersAdAccountsSave')}</button></footer>
  </form>
 </dialog>;
}
