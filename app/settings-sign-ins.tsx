'use client';
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import type { readSavedSignIns } from '@/lib/saved-sign-ins.mjs';
import type { SavedSignIn } from '@/lib/engine/saved-sign-ins.mjs';
import { isolate } from '@/lib/bidi';
import { goodInShape, waitingInShape } from '@/lib/settings-part-good.mjs';
import { signInSite, siteWords } from '@/lib/sign-in-site.mjs';
import { madeDay, ReaderLine, useToday, useZone } from './agent-made';
import { send } from './settings-saved';
import { firstReading, partUrl, PartReading, useSettingsPart } from './settings-part-read';
import { Label } from './settings-page-parts';
import { toast } from './toast';
import { focusBack, whileSaving } from './while-saving';
import { TryAgain } from './try-again';

// Settings → Saved sign-ins (#5403, ADR 0098): the names and passwords the Company's Agents use to sign in to sites, read from the
// Engine's own vault each time the page is shown and kept nowhere here. An Administrator sees each one's site, its name and
// when it was saved, never its password, and adds, changes or removes one. The site is cut to its origin before anything is
// sent and shown under the field; the server cuts it again. A password typed here stays in its field alone until it is sent, and
// the field is emptied once it is saved.
type Read=Awaited<ReturnType<typeof readSavedSignIns>>;
const good=(data:Read)=>goodInShape('savedSignIns',data);
const waiting=(data:Read)=>waitingInShape('savedSignIns',data);
const listId='si-list';
const byPlace=(one:SavedSignIn,other:SavedSignIn)=>siteWords(one.site).localeCompare(siteWords(other.site))||one.name.localeCompare(other.name);

export function SavedSignIns({company,asked}:{company:string,asked:number}) {
 const {t}=useI18n();
 const [again,setAgain]=useState(0); const reread=()=>setAgain(value=>value+1);
 // Read by this page alone (`own`): what another Administrator removed is never drawn from a list kept before.
 const read=useSettingsPart<Read>(partUrl(company,'savedSignIns'),asked+again,good,waiting,false,true);
 const found=read.data?.state==='found'?read.data.signIns:null;
 const empty=(id:string,words:string,retry?:ReactNode)=><div className="panel-card" role="status"><p className="panel-empty" id={id}><span>{t(words)}</span>{retry&&<> {retry}</>}</p></div>;
 let list:ReactNode;
 if(firstReading(read)) list=<PartReading/>;
 else if(read.data?.state==='unopened') list=empty('si-unopened','signInsUnopened');
 else if(!found) list=empty('si-unreachable','signInsUnreachable',<TryAgain again={read.again} asking={read.asking}/>);
 else if(!found.length) list=empty('si-none','signInsNone');
 else list=<ul className="panel-card">{[...found].sort(byPlace).map(one=><SignInRow key={one.id} company={company} signIn={one} changed={reread}/>)}</ul>;
 return <>
  {/* A sign-in removed takes its row away: the focus goes to the list, so the next Tab goes on from it. */}
  <section className="dp-sec" id={listId} tabIndex={-1} aria-label={t('signInsList')}>
   {list}
   {read.state==='failed'&&found&&<p className="set-hint" role="status">{t('settingsPartReadAgain')}</p>}
   <p className="set-hint" id="si-read">{t('signInsRead')}</p>
   <p className="set-hint" id="si-backup">{t('signInsBackup')}</p>
  </section>
  {found&&<NewSignIn company={company} added={reread}/>}
 </>;
}

// One act sent, and why it was not done: the page's own words for each answer; one with no words, or no answer, is not known done.
const codes=new Set(['noSite','invalid','notAllowed','gone','same','changedSince','unopened','refused','unsure','unreachable','signedOut']);
async function act(company:string,body:object):Promise<string> {
 const answer=await send('/api/saved-sign-ins',{company,...body});
 return answer.ok?'':codes.has(answer.error)?answer.error:'unsure';
}
type Fields={site?:string,name:string,password:string,label:string};
const typed=(form:HTMLFormElement):Fields=>Object.fromEntries([...new FormData(form)].map(([key,value])=>[key,key==='password'?String(value):String(value).trim()])) as Fields;

// The fields both forms have. Neither offers what the browser holds for gtmworks itself, nor keeps what is typed.
function SignInFields({id,words,error,saving,hint}:{id:string,words:{name:string,password:string,label:string},error:string,saving:boolean,hint?:ReactNode}) {
 const {t}=useI18n();
 const lacks=error==='needAll'||error==='same'||error==='invalid';
 const field=(name:'name'|'password'|'label',more:object)=><div className="set-field"><label className="set-label" htmlFor={`${id}-${name}`}>{t(words[name])}</label>
  <input className="set-input" id={`${id}-${name}`} name={name} readOnly={saving} spellCheck={false} autoCapitalize="none" {...more}/></div>;
 return <>
  {field('name',{type:'text',dir:'auto',autoComplete:'off','aria-invalid':lacks||undefined,'aria-describedby':`${id}-err`})}
  {field('password',{type:'password',dir:'ltr',autoComplete:'new-password','aria-invalid':error==='needAll'||undefined,'aria-describedby':`${id}-err`})}
  {field('label',{type:'text',dir:'auto',autoComplete:'off',maxLength:100,'aria-describedby':`${id}-hint`})}
  <p className="set-hint" id={`${id}-hint`}>{hint}</p>
  {error&&<p className="set-err" id={`${id}-err`} role="alert">{t(`signInsError.${error}`)}</p>}
 </>;
}

// One sign-in: its site, the name it signs in with, a label a person gave it, and when it was saved.
function SignInRow({company,signIn,changed}:{company:string,signIn:SavedSignIn,changed:()=>void}) {
 const {t}=useI18n();
 const [open,setOpen]=useState<'change'|'remove'|null>(null); const [error,setError]=useState(''); const [saving,setSaving]=useState(false); const [gone,setGone]=useState(false);
 const id=`si-${signIn.id}`; const site=siteWords(signIn.site); const today=useToday(useZone());
 const toggle=(which:'change'|'remove')=>{ if(saving) return; setError(''); setOpen(open===which?null:which); };
 const close=()=>{ if(saving||!open) return; toggle(open); focusBack(document.getElementById(`${id}-${open}`),document.getElementById(`${id}-form`)); };
 // True once there is nothing left to do here. A sign-in someone removed or changed meanwhile is read again; one gone takes its row
 // away at once, and gives the focus to the list.
 const run=async(body:{intent:'change'|'remove'}&Record<string,unknown>,done:string)=>{
  setSaving(true); setError('');
  const why=await act(company,{id:signIn.id,...body});
  setSaving(false);
  if(why==='gone') toast(t('signInsError.gone')); else if(why) setError(why); else toast(t(done,site));
  if(why!=='unreachable'&&why!=='invalid') changed();
  if(!why||why==='gone') { if(why||body.intent==='remove') { focusBack(document.getElementById(listId),document.getElementById(`${id}-form`)); setGone(true); } return true; }
  return false;
 };
 const save=async(event:FormEvent<HTMLFormElement>)=>{
  event.preventDefault(); if(saving) return;
  const form=event.currentTarget; const given=typed(form);
  if(!given.name&&!given.password&&!given.label) { setError('needOne'); document.getElementById(`${id}-name`)?.focus(); return; }
  if(!await run({intent:'change',revision:signIn.revision,...given},'signInsChanged')) return;
  focusBack(document.getElementById(`${id}-change`),form); setOpen(null);
 };
 const remove=()=>{ if(!saving) void run({intent:'remove'},'signInsRemoved'); };
 if(gone) return null;
 const button=(which:'change'|'remove',words:string,label:string)=><button type="button" className="link-btn" id={`${id}-${which}`} aria-expanded={open===which} aria-controls={`${id}-form`}
  aria-label={t(label,signIn.name,site)} onClick={()=>toggle(which)}>{t(words)}</button>;
 return <li className="panel-row" id={id}>
  <span className="panel-row__text">
   <span className="panel-row__t"><bdi dir="ltr">{site}</bdi></span>
   <span className="panel-row__d"><bdi>{signIn.name}</bdi>{signIn.label&&<> · <bdi>{signIn.label}</bdi></>}</span>
   {signIn.savedAt&&<span className="panel-row__d"><ReaderLine at={signIn.savedAt} words={day=>t('signInsSaved',day)} format={(at,zone)=>madeDay(String(at),zone,today)}/></span>}
  </span>
  {button('change','signInsChange','signInsChangeLabel')}{button('remove','signInsRemove','signInsRemoveLabel')}
  {open==='change'&&<form className="sub-step" id={`${id}-form`} method="post" autoComplete="off" onSubmit={save} aria-busy={saving||undefined} aria-label={t('signInsChangeLabel',signIn.name,site)}>
   <SignInFields id={id} words={{name:'signInsNewName',password:'signInsNewPassword',label:'signInsNewLabel'}} error={error} saving={saving} hint={t('signInsKeep')}/>
   <div className="panel-form__row panel-form__row--end">
    <button type="button" className="btn btn--secondary btn--sm" {...whileSaving(saving)} onClick={close}>{t('cancel')}</button>
    <button type="submit" className="btn btn--primary btn--sm" id={`${id}-save`} {...whileSaving(saving)}>{t('save')}</button></div>
  </form>}
  {open==='remove'&&<div className="sub-step danger-confirm" id={`${id}-form`} role="group" aria-label={t('signInsRemoveLabel',signIn.name,site)} aria-busy={saving||undefined}>
   <p role="status">{isolate(t('signInsRemoveAsk',signIn.name,site),false)} {t('signInsRemoveNote',site)}</p>
   {error&&<p className="set-err" role="alert">{t(`signInsError.${error}`)}</p>}
   <div className="panel-form__row panel-form__row--end">
    <button type="button" className="btn btn--secondary btn--sm" {...whileSaving(saving)} onClick={close}>{t('cancel')}</button>
    <button type="button" className="btn btn--primary btn--sm" id={`${id}-remove-go`} {...whileSaving(saving)} onClick={remove}>{t('signInsRemove')}</button></div>
  </div>}
 </li>;
}

function NewSignIn({company,added}:{company:string,added:()=>void}) {
 const {t}=useI18n();
 const [address,setAddress]=useState(''); const [error,setError]=useState(''); const [saving,setSaving]=useState(false); const form=useRef<HTMLFormElement>(null);
 const site=signInSite(address); const focus=(field:string)=>document.getElementById(`si-new-${field}`)?.focus();
 const add=async(event:FormEvent)=>{
  event.preventDefault(); if(saving||!form.current) return;
  const given=typed(form.current);
  if(!site) { setError('noSite'); focus('site'); return; }
  if(!given.name||!given.password) { setError('needAll'); focus(given.name?'password':'name'); return; }
  setSaving(true); setError('');
  const why=await act(company,{intent:'add',...given,site});
  setSaving(false);
  if(why) { setError(why); if(why==='unsure'||why==='unopened'||why==='same') added(); return; }
  form.current?.reset(); setAddress(''); toast(t('signInsAdded',siteWords(site)));
  focusBack(document.getElementById('si-new-site'),form.current);
  added();
 };
 return <section className="dp-sec" aria-labelledby="si-new-h"><Label id="si-new-h">{t('signInsAddTitle')}</Label>
  <form className="panel-card set-card" id="si-new" ref={form} method="post" autoComplete="off" onSubmit={add} aria-busy={saving||undefined}>
   <div className="set-field"><label className="set-label" htmlFor="si-new-site">{t('signInsSite')}</label>
    <input className="set-input" id="si-new-site" name="site" type="text" inputMode="url" dir="ltr" autoComplete="off" autoCapitalize="none" spellCheck={false} value={address} readOnly={saving}
     aria-invalid={error==='noSite'||undefined} aria-describedby="si-new-works si-new-err" onChange={event=>{ setAddress(event.target.value); setError(''); }}/>
    <p className="set-hint" id="si-new-works" role="status">{site?t('signInsSiteWorks',siteWords(site)):t('signInsSiteHint')}</p></div>
   <SignInFields id="si-new" words={{name:'signInsName',password:'signInsPassword',label:'signInsLabel'}} error={error} saving={saving} hint={t('signInsLabelHint')}/>
   <div className="panel-form__row panel-form__row--end"><button type="submit" className="btn btn--primary btn--sm" id="si-add" {...whileSaving(saving)}>{t('signInsAdd')}</button></div>
  </form>
 </section>;
}
