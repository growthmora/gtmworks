'use client';
import { useId, useRef, useState, useTransition } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { saveFormKey } from '@/lib/save-key';
import { toast } from './toast';
import { useSettingsRedraw } from './settings-redraw';
import { focusBack, whileSaving } from './while-saving';
import { FactRow } from './settings-page-parts';
import { useKeptField } from './kept-text';

// Settings › Company beside the name (#3704): short name, website, description and logo, and the Company-wide AI switch.
// Every Member reads them; only the Administrator changes them (the others see the fields read-only and the switch disabled
// with its reason). The server checks the Administrator again (/api/company-profile, /api/company-ai, /api/company-logo).
export type CompanyDetails={shortName:string,website:string,description:string,logo:string|null,ai:boolean};
const send=async(url:string,method:string,body?:BodyInit,type?:string)=>{
 const response=await fetch(url,{method,headers:type?{'Content-Type':type}:{},body});
 const answer=await response.json().catch(()=>({})) as Record<string,unknown>&{error?:string};
 return {ok:response.ok,answer};
};
export function CompanyProfile({company,person='',companyName,details,owner}:{company:string,person?:string,companyName:string,details:CompanyDetails,owner:boolean}) {
 const {t}=useI18n(); const id=useId(); const redraw=useSettingsRedraw();
 const [kept,setKept]=useState(details);
 const [shortName,setShort]=useState(details.shortName); const [website,setWebsite]=useState(details.website);
 // Typed over the one saved, it is kept in the person's browser until it is saved (#5222).
 const about=useKeptField(person,`company:${company}:description`,kept.description); const description=about.value;
 const [logo,setLogo]=useState(details.logo); const [ai,setAi]=useState(details.ai);
 const [error,setError]=useState(''); const [logoError,setLogoError]=useState(''); const [aiError,setAiError]=useState('');
 const [pending,startTransition]=useTransition(); const [logoPending,startLogo]=useTransition(); const [aiPending,startAi]=useTransition();
 const file=useRef<HTMLInputElement>(null);
 // Save details and Remove logo are left with nothing to do, or go: the focus goes on from them (#3518).
 const saveButton=useRef<HTMLButtonElement>(null); const uploadButton=useRef<HTMLButtonElement>(null); const removeButton=useRef<HTMLButtonElement>(null);
 // Only what was edited here is sent: a field another Administrator, or another tab, saved since is left as they wrote it.
 const edits={...(shortName.trim()!==kept.shortName?{shortName}:{}),...(website.trim()!==kept.website?{website}:{}),...(description.trim()!==kept.description?{description}:{})};
 const changed=Object.keys(edits).length>0;
 const save=()=>{ if(!pending) startTransition(async()=>{
  try {
   const {ok,answer}=await send('/api/company-profile','POST',JSON.stringify({company,...edits}),'application/json');
   if(!ok) { setError(String(answer.error||'companyProfileFailed')); return; }
   const now={...kept,shortName:String(answer.shortName??''),website:String(answer.website??''),description:String(answer.description??'')};
   setKept(now); setShort(now.shortName); setWebsite(now.website); about.saved(description); setError(''); focusBack(document.getElementById(`${id}-short`),saveButton.current); toast(t('companyDetailsSaved')); redraw.inPlace();
  } catch { setError('companyProfileFailed'); }
 }); };
 const choose=(picked:File|undefined)=>{
  if(file.current) file.current.value='';
  if(!picked||logoPending) return;
  setLogoError('');
  startLogo(async()=>{
   try {
    const {ok,answer}=await send(`/api/company-logo?company=${company}`,'PUT',picked,picked.type||'application/octet-stream');
    if(!ok) { setLogoError(String(answer.error||'companyLogoFailed')); return; }
    setLogo(String(answer.logo)); toast(t('companyLogoSaved')); redraw.inPlace();
   } catch { setLogoError('companyLogoFailed'); }
  });
 };
 const removeLogo=()=>{ if(!logoPending) startLogo(async()=>{
  try {
   const {ok,answer}=await send(`/api/company-logo?company=${company}`,'DELETE');
   if(!ok) { setLogoError(String(answer.error||'companyLogoFailed')); return; }
   focusBack(uploadButton.current,removeButton.current); setLogo(null); setLogoError(''); toast(t('companyLogoRemoved')); redraw.inPlace();
  } catch { setLogoError('companyLogoFailed'); }
 }); };
 const flip=()=>{ if(aiPending) return; startAi(async()=>{
  const next=!ai; setAi(next); setAiError('');
  try {
   const {ok,answer}=await send('/api/company-ai','POST',JSON.stringify({company,enabled:next}),'application/json');
   if(!ok||typeof answer.enabled!=='boolean') { setAi(!next); setAiError(String(answer.error||'companyAiFailed')); return; }
   setAi(answer.enabled); toast(t(answer.enabled?'companyAiOn':'companyAiOff'));
  } catch { setAi(!next); setAiError('companyAiFailed'); }
 }); };
 const field=(key:string,label:string,value:string,set:(v:string)=>void,extra:{hint?:string,type?:string,max:number,area?:boolean,dir?:'auto'|'ltr'})=>{
  const common={className:'set-input',id:`${id}-${key}`,value,maxLength:extra.max,dir:extra.dir??'auto',onChange:(event:{target:{value:string}})=>{ set(event.target.value); setError(''); }};
  return <div className="set-field"><label className="set-label" htmlFor={`${id}-${key}`}>{t(label)}</label>
   {extra.area?<textarea rows={3} {...common} className="set-input set-textarea" onKeyDown={saveFormKey}/>:<input type={extra.type??'text'} {...common}/>}
   </div>;
 };
 // Anyone but an Administrator reads these as facts, never as fields to type in or a switch to press (ADR 0073).
 if(!owner) return <>
  <section className="dp-sec" aria-labelledby={`${id}-h`}><h4 className="dp-label" id={`${id}-h`}>{t('companyDetails')}</h4>
   <div className="panel-card">
    {([['companyShortName',details.shortName],['companyWebsite',details.website],['companyDescription',details.description]] as const).map(([label,value])=><FactRow key={label} label={t(label)} value={value?<bdi>{value}</bdi>:'—'}/>)}
    {logo&&<FactRow label={t('companyLogo')} value={<span className="me__av pp-av"><img src={logo} alt="" className="co-logo"/></span>}/>}
   </div></section>
  <section className="dp-sec" aria-labelledby={`${id}-ai-h`}><h4 className="dp-label" id={`${id}-ai-h`}>{t('companyAiTitle')}</h4>
   <div className="panel-card"><FactRow label={t('companyAiLabel')} value={t(ai?'companyAiIsOn':'companyAiIsOff')}/></div></section>
 </>;
 return <>
  <section className="dp-sec" aria-labelledby={`${id}-h`}><h4 className="dp-label" id={`${id}-h`}>{t('companyDetails')}</h4>
   <div className="panel-card set-card">
    <form noValidate onSubmit={event=>{ event.preventDefault(); save(); }}>
     {field('short','companyShortName',shortName,setShort,{max:20,dir:'ltr'})}
     {field('web','companyWebsite',website,setWebsite,{type:'url',max:200,dir:'ltr'})}
     {field('desc','companyDescription',description,about.type,{max:280,area:true})}
     {about.restored&&<p className="set-hint" role="status">{t('settingsSaveBar')}</p>}
     {error&&<p className="set-err" role="alert">{t(error)}</p>}
     <button ref={saveButton} type="submit" className="btn btn--primary btn--sm" disabled={!pending&&!changed} {...whileSaving(pending)}>{t('saveCompanyDetails')}</button>
    </form>
    <div className="set-field"><span className="set-label" id={`${id}-logo`}>{t('companyLogo')}</span>
     <div className="panel-row">
      <span className="me__av pp-av" aria-hidden="true">{logo?<img src={logo} alt="" width={36} height={36} style={{objectFit:'cover',borderRadius:'inherit',width:'100%',height:'100%'}}/>:companyName.trim().slice(0,1).toUpperCase()}</span>
      <span className="panel-row__text"><span className="panel-row__d">{t('companyLogoHint')}</span></span>
      <span className="pf-photo__acts">
       <input ref={file} type="file" className="sr-only" accept="image/png,image/jpeg,image/webp" tabIndex={-1} aria-hidden="true" aria-labelledby={`${id}-logo`} data-testid="company-logo-file" onChange={event=>choose(event.target.files?.[0])}/>
       <button ref={uploadButton} type="button" className="btn btn--secondary btn--sm" {...whileSaving(logoPending)} aria-describedby={`${id}-logo`} onClick={()=>{ if(!logoPending) file.current?.click(); }}>{t(logo?'companyLogoChange':'companyLogoUpload')}</button>
       {logo&&<button ref={removeButton} type="button" className="btn btn--secondary btn--sm" {...whileSaving(logoPending)} onClick={removeLogo}>{t('companyLogoRemove')}</button>}
      </span>
     </div>
     {logoError&&<p className="set-err" role="alert">{t(logoError)}</p>}
    </div>
   </div></section>
  <section className="dp-sec" aria-labelledby={`${id}-ai-h`}><h4 className="dp-label" id={`${id}-ai-h`}>{t('companyAiTitle')}</h4>
   <div className="panel-card"><div className="panel-row">
    <span className="panel-row__text"><span className="panel-row__t" id={`${id}-ai`}>{t('companyAiLabel')}</span></span>
    <button type="button" role="switch" className="switch" aria-checked={ai} aria-labelledby={`${id}-ai`} {...whileSaving(aiPending)} onClick={flip}/>
   </div></div>
   {aiError&&<p className="set-err" role="alert">{t(aiError)}</p>}
  </section></>;
}
