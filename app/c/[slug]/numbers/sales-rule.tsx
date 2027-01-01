'use client';
import { AgentsOlder } from '@/app/agents-older';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { formatNumber } from '@/lib/numbers.mjs';
import type { RuleSaved, SalesRule } from '@/lib/engine/sales.mjs';
import { browserZone } from '@/lib/time-zone.mjs';
import { repositoryUrl } from '@/lib/repository.mjs';
import { saveFormKey } from '@/lib/save-key';
import { ShellIcon } from '@/components/shell-icon';
import { ask } from './app-read';
import { whileSaving } from '@/app/while-saving';

// What counts as a sale and as a lead (#4199), an Administrator's to set: the rule a Company starts with, or an Odoo filter
// with the date an order counts on. Odoo counts by the rule before it is kept, so one it refuses is not saved and its reason
// is shown, and one it takes shows at once what it counts in the last 30 days. A part another person changed since the form opened is
// not written over unasked: theirs is shown, and Save again puts this one in its place.
const example='[["state", "=", "sale"]]';
const leadsExample='[["type", "=", "opportunity"]]';
const firstSales={filter:'[["state", "in", ["sale", "done"]]]',date:'date_order'};

export function SalesRuleDialog({company,rule,saved,closed}:{company:string,rule:SalesRule,saved:()=>void,closed:()=>void}) {
 const {t,locale}=useI18n(); const id=useId(); const box=useRef<HTMLDialogElement>(null), done=useRef<HTMLButtonElement>(null);
 const [ownSales,setOwnSales]=useState(rule.sales!==null); const [sales,setSales]=useState(rule.sales??firstSales);
 const [ownLeads,setOwnLeads]=useState(rule.leads!==null); const [leads,setLeads]=useState(rule.leads?.filter??'');
 const [was,setWas]=useState(rule); const [saving,setSaving]=useState(false); const [answer,setAnswer]=useState<RuleSaved|null>(null);
 useLayoutEffect(()=>{ const dialog=box.current; if(dialog&&!dialog.open) dialog.showModal(); },[]);
 const counted=answer?.state==='saved'?answer:null, refused=answer?.state==='refused'?answer:null, theirs=answer?.state==='changed'?answer.rule:null;
 // The button pressed goes away with the form, so the focus goes to the one that takes its place.
 useLayoutEffect(()=>{ if(counted) done.current?.focus(); },[counted]);
 const save=async()=>{
  const own:SalesRule={sales:ownSales?sales:null,leads:ownLeads?{filter:leads}:null};
  setSaving(true); setAnswer(null);
  const said=await ask<RuleSaved>('/api/numbers/sales',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,...own,was,tz:browserZone()})});
  setSaving(false); setAnswer(said??{state:'unread'});
  if(said?.state==='changed') setWas(said.rule);
  if(said?.state==='saved') { setWas(own); saved(); }
 };
 const reason=refused&&(refused.why==='not_filter'?t('numbersRuleNotFilter',example):refused.why==='mixed'?t('numbersRuleMixed'):refused.why==='no_field'?t('numbersRuleNoField',refused.field??''):refused.why==='not_date'?t('numbersRuleNotDate',refused.field??''):t('numbersRuleOdoo',refused.said??''));
 const wrong=(part:'sales'|'leads')=>refused?.part===part&&<span className="set-err" role="alert" id={`${id}-${part}-wrong`}>{reason}</span>;
 const ofDate=refused?.why==='no_field'||refused?.why==='not_date';
 const held=(part:'sales'|'leads',date=false)=>refused?.part===part&&ofDate===date?{'aria-invalid':true,'aria-describedby':`${id}-${part}-wrong`}:{};
 const choice=(name:string,label:string,on:boolean,pick:()=>void)=><label className="ad-row"><input type="radio" name={`${id}-${name}`} checked={on} {...whileSaving(saving)} onChange={()=>{ if(!saving) pick(); }}/><span className="ad-row__text">{label}</span></label>;
 const figure=(label:string,value:number|null)=><div><dt>{label}</dt><dd>{value===null?t('numbersUnread'):formatNumber(value,0,locale)}</dd></div>;
 return <dialog ref={box} className="gw modal modal--sm cf-dlg ad-dlg" aria-labelledby={`${id}-title`} onClose={closed}>
  <form className="modal__inner" onSubmit={event=>{ event.preventDefault(); if(!counted&&!saving) void save(); }}>
   <header className="modal__head"><div className="modal__titles"><h2 className="modal__title" id={`${id}-title`}>{t('numbersRule')}</h2><p className="modal__sub">{t('numbersRuleSub')}</p></div>
    <button type="button" className="ibtn" aria-label={t('close')} onClick={()=>box.current?.close()}><ShellIcon name="x"/></button></header>
   <div className="modal__body" aria-busy={saving}>
    {counted?<div role="status"><p className="ad-note">{t('numbersRuleSaved',counted.days)}</p><dl className="rule-count">{figure(t('numbersSales'),counted.sales)}{figure(t('numbersLeads'),counted.leads)}</dl></div>:<>
     <fieldset className="rule-part"><legend>{t('numbersSales')}</legend>
      {choice('sales',t('numbersRuleSalesFirst'),!ownSales,()=>setOwnSales(false))}
      {choice('sales',t('numbersRuleSalesOwn'),ownSales,()=>setOwnSales(true))}
      {ownSales&&<div className="rule-own">
       <label className="set-label" htmlFor={`${id}-sales`}>{t('numbersRuleFilter')}</label>
       <textarea id={`${id}-sales`} className="set-input set-textarea rule-text" dir="ltr" rows={3} onKeyDown={saveFormKey} maxLength={2000} spellCheck={false} required readOnly={saving} value={sales.filter} onChange={event=>setSales({...sales,filter:event.target.value})} {...held('sales')}/>
       <label className="set-label" htmlFor={`${id}-date`}>{t('numbersRuleDate')}</label>
       <input id={`${id}-date`} className="set-input rule-text" dir="ltr" maxLength={500} spellCheck={false} autoCapitalize="none" autoComplete="off" required readOnly={saving} value={sales.date} onChange={event=>setSales({...sales,date:event.target.value})} {...held('sales',true)}/></div>}
      {wrong('sales')}</fieldset>
     <fieldset className="rule-part"><legend>{t('numbersLeads')}</legend>
      {choice('leads',t('numbersRuleLeadsFirst'),!ownLeads,()=>setOwnLeads(false))}
      {choice('leads',t('numbersRuleLeadsOwn'),ownLeads,()=>setOwnLeads(true))}
      {ownLeads&&<div className="rule-own">
       <label className="set-label" htmlFor={`${id}-leads`}>{t('numbersRuleFilter')}</label>
       <textarea id={`${id}-leads`} className="set-input set-textarea rule-text" dir="ltr" rows={3} onKeyDown={saveFormKey} maxLength={2000} spellCheck={false} required readOnly={saving} value={leads} placeholder={leadsExample} onChange={event=>setLeads(event.target.value)} {...held('leads')}/></div>}
      {wrong('leads')}</fieldset>
     {(ownSales||ownLeads)&&<a className="link-btn rule-guide" href={`${repositoryUrl}/blob/main/docs/odoo.md#filters-to-copy`} target="_blank" rel="noreferrer">{t('numbersRuleGuide')}</a>}
     {theirs&&<div className="set-err" role="alert"><p>{t('numbersRuleChanged')}</p>
      {(['sales','leads'] as const).map(part=><p key={part}>{t(part==='sales'?'numbersSales':'numbersLeads')}: {theirs[part]?<code dir="ltr">{theirs[part].filter}{'date' in theirs[part]&&` · ${theirs[part].date}`}</code>:t(part==='sales'?'numbersRuleSalesFirst':'numbersRuleLeadsFirst')}</p>)}</div>}
     {answer?.state==='older'&&<AgentsOlder company={company} onUpdated={()=>setAnswer(null)}/>}
     {(answer?.state==='unread'||answer?.state==='no_app')&&<span className="set-err" role="alert">{t('numbersRuleUnread')}</span>}</>}
   </div>
   <footer className="modal__foot modal__foot--end">{counted?<>
     <button type="button" className="btn btn--secondary" onClick={()=>setAnswer(null)}>{t('numbersRuleChange')}</button>
     <button type="button" className="btn btn--primary" ref={done} onClick={()=>box.current?.close()}>{t('numbersRuleDone')}</button></>:<>
     <button type="button" className="btn btn--secondary" onClick={()=>box.current?.close()}>{t('cancel')}</button>
     <button type="submit" className="btn btn--primary" {...whileSaving(saving)}>{t(saving?'numbersRuleCounting':'numbersAdAccountsSave')}</button></>}</footer>
  </form>
 </dialog>;
}
