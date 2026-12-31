'use client';
import { readOrder } from '@/lib/read-order';
import { speechProviders } from '@/lib/settings-voice-providers.mjs';
import { settingsReads } from '@/lib/settings-part-queue.mjs';
import { withinLimit } from '@/lib/within-limit';
import { useEffect, useState, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import type { CompanyVoice } from '@/lib/company-speech.mjs';
import { settingsHref } from '@/lib/settings-sections.mjs';
import { InfoTip } from './settings-info';
import { Label } from './settings-page-parts';
import { send, useSave } from './settings-saved';
import { toast } from './toast';
import { TryAgain } from './try-again';

// Settings → Voice (#863, vault decision 0075): Hermes's own speech-to-text options for the whole Company, as Hermes
// names and orders them and nothing new: the provider it transcribes with (one whose key Providers holds), that
// provider's model, the language (blank is automatic), the vocabulary (`stt.prompt`) and the silence trim. The page is
// drawn at once and filled by its own read (ADR 0030). Each change is saved at once to every profile of the Company;
// the Owner changes them, a Manager reads them.

type Provider=NonNullable<CompanyVoice['provider']>;
const providerName=(id:string)=>speechProviders.find(row=>row.id===id)?.name??id;
type Read={data:CompanyVoice|null,readAt:number,state:'reading'|'read'|'failed'};
const unread:CompanyVoice={provider:null,keys:null,language:null,model:null,prompt:null,trimSilence:null,languages:null,models:null,live:null,liveReady:null,liveApart:null};
const voiceOf=(data:Record<string,unknown>|null):CompanyVoice=>({...unread,...(data as Partial<CompanyVoice>|null)});

export function VoiceSettings({company,slug,owner}:{company:string,slug:string,owner:boolean}) {
 const {t}=useI18n();
 const [read,setRead]=useState<Read>({data:null,readAt:0,state:'reading'});
 const [asked,setAsked]=useState(0); const [reads]=useState(readOrder);
 // A read that fails keeps the last good one (ADR 0030); with none, the page says it could not read.
 useEffect(()=>{
  // One of the page's Engine reads, in Settings' queue of four (#898), its answer's body read inside its turn. Leaving
  // the section aborts it, even while the body is still arriving: that rejection is caught with any other (#2437), never
  // left to the page as an unhandled one. One never answered is over at its limit, and gives its place in the queue back
  // (lib/within-limit.ts, #5022).
  return reads.ask(signal=>settingsReads(()=>withinLimit(signal,until=>fetch(`/api/voice-settings?company=${encodeURIComponent(company)}`,{cache:'no-store',signal:until})
   .then(async response=>response.ok?await response.json() as {data:CompanyVoice,readAt:number}:null)),signal).then(body=>body&&body.data.keys!==null?body:null),
   body=>setRead({data:body.data,readAt:body.readAt,state:'read'}),{failed:()=>setRead(was=>({...was,state:'failed'}))});
 },[company,asked,reads]);
 const saved=useSave<CompanyVoice>(`voice:${company}`,read.data??unread,read.readAt);
 const [vocabulary,setVocabulary]=useState<string|null>(null);
 // The Agents a change missed, and that change, which Try again sends again as it was (a switch turned Off is sent Off
 // again while the Company already reads Off).
 const [missed,setMissed]=useState<{names:string[],change:Partial<Pick<CompanyVoice,'language'|'model'|'prompt'|'trimSilence'|'live'>>}|null>(null);
 const current=saved.value;
 // Agents the Company's GPT-Live switch missed, read with the page, so the switch can be sent again after a reload.
 const apart=current.liveApart?.length?{names:current.liveApart.map(item=>item.name||t('settingsModelsAnAgent')),change:{live:current.live===true}}:null;
 const shownMissed=missed??apart;
 // One option, saved at once to every profile; the answer is the Engine's own read-back.
 const change=async(options:Partial<Pick<CompanyVoice,'language'|'model'|'prompt'|'trimSilence'|'live'>>)=>{
  const answer=await saved.save({...current,...options},()=>send('/api/voice-settings',{company,...options}),found=>voiceOf(found.data));
  if(!answer.ok) return false;
  const failed=Array.isArray(answer.data?.failed)?(answer.data.failed as {name:string|null}[]).map(item=>item.name||t('settingsModelsAnAgent')):[];
  setMissed(failed.length?{names:failed,change:options}:null);
  if(!failed.length&&answer.newest) toast(t('settingsVoiceSaved'));
  return true;
 };
 // A provider is chosen with the key the Company already holds (#862); the page then reads itself again, as the
 // language and the model it offers are the new provider's.
 const choose=async(provider:Provider)=>{
  const answer=await saved.save({...current,provider},()=>send('/api/speech-provider',{company,provider,intent:'set'}),found=>({...current,provider:typeof found.data?.provider==='string'?found.data.provider as CompanyVoice['provider']:current.provider}));
  if(answer.ok) setAsked(value=>value+1);
 };
 const languageLabel=(value:string)=>!value?t('settingsVoiceAutomatic')
  :value==='ar'?t(current.provider==='deepgram'?'settingsVoiceArabicEgypt':'settingsVoiceArabic')
  :value==='en'?t('settingsVoiceEnglish')
  :(()=>{ try { return new Intl.DisplayNames(['en'],{type:'language'}).of(value)||value; } catch { return value; } })();
 const keys=speechProviders.map(row=>row.id as Provider).filter(id=>current.keys?.includes(id));
 const words=vocabulary??current.prompt??'';
 // A save refused or not sent puts the typed words back in their box, unless more were typed meanwhile.
 const saveWords=async()=>{ if(vocabulary===null) return; const typed=vocabulary; setVocabulary(null);
  if(!await change({prompt:typed})) setVocabulary(now=>now??typed); };
 const row=(id:string,title:string,hint:string,control:ReactNode,tip?:string)=><li className="panel-row" id={`vc-${id}-row`}>
  <span className="panel-row__text"><span className="panel-row__t"><span id={`vc-${id}-t`}>{title}</span>{tip&&<InfoTip about={title} id={`vc-${id}-tip`}>{tip}</InfoTip>}</span>
   {(id==='live'||id==='engine')&&<span className="panel-row__d" id={`vc-${id}-d`}>{hint}</span>}</span>{control}</li>;
 const shown=(value:string)=><span className="panel-row__meta"><bdi>{value}</bdi></span>;
 const busy=saved.saving||undefined;
 let body;
 if(read.state==='reading'&&!read.data) body=<div className="panel-card"><p className="panel-empty">{t('settingsPartReading')}</p></div>;
 else if(!read.data) body=<div className="panel-card"><p className="panel-empty"><span>{t('settingsVoiceUnread')}</span> <TryAgain again={()=>setAsked(count=>count+1)}/></p></div>;
 else if(!keys.length) body=<div className="panel-card"><p className="panel-empty" id="vc-none"><span>{t('settingsVoiceNoProvider')}</span> {owner&&<a className="link-btn" href={settingsHref(slug,'models')}>{t('settingsVoiceAddKey')}</a>}</p></div>;
 else body=<ul className="panel-card vc-card" aria-busy={busy}>
  {row('provider',t('settingsVoiceProvider'),t('settingsVoiceProviderD'),owner
   ?<select className="set-input vsel" id="vc-provider" value={current.provider??''} aria-labelledby="vc-provider-t" onChange={event=>choose(event.target.value as Provider)}>
     {!current.provider&&<option value="">—</option>}
     {keys.map(id=><option key={id} value={id}>{providerName(id)}</option>)}</select>
   :shown(current.provider?providerName(current.provider):'—'))}
  {current.provider&&current.models&&current.models.length>0&&row('model',t('settingsVoiceModel'),t('settingsVoiceModelD'),owner
   ?<select className="set-input vsel" id="vc-model" dir="ltr" value={current.model??''} aria-labelledby="vc-model-t" onChange={event=>change({model:event.target.value})}>
     {current.models.map(model=><option key={model} value={model}>{model}</option>)}</select>
   :<span className="panel-row__meta"><bdi dir="ltr">{current.model}</bdi></span>)}
  {current.provider&&current.language!==null&&row('language',t('settingsVoiceLanguage'),t('settingsVoiceLanguageD'),owner
   ?<select className="set-input vsel" id="vc-language" value={current.language} aria-labelledby="vc-language-t" onChange={event=>change({language:event.target.value})}>
     {(current.languages??[]).map(value=><option key={value||'automatic'} value={value}>{languageLabel(value)}</option>)}
     {!(current.languages??[]).includes(current.language)&&<option value={current.language}>{languageLabel(current.language)}</option>}</select>
   :shown(languageLabel(current.language)))}
  {current.provider&&row('vocabulary',t('settingsVoiceVocabulary'),t('settingsVoiceVocabularyD'),owner
   ?<span className="vc-words"><input className="set-input vc-input" id="vc-vocabulary" dir="auto" value={words} aria-labelledby="vc-vocabulary-t"
      onChange={event=>setVocabulary(event.target.value)} onKeyDown={event=>{ if(event.key==='Enter') void saveWords(); }}/>
     {vocabulary!==null&&vocabulary!==current.prompt&&<button type="button" className="btn btn--primary btn--sm" id="vc-vocabulary-save" onClick={()=>void saveWords()}>{t('settingsSave')}</button>}</span>
   :shown(current.prompt||'—'),t('settingsVoiceVocabularyTip'))}
  {current.provider&&row('trim',t('settingsVoiceTrim'),t('settingsVoiceTrimD'),owner
   ?<button type="button" className="switch" role="switch" id="vc-trim" aria-checked={current.trimSilence!==false} aria-labelledby="vc-trim-t" onClick={()=>change({trimSilence:current.trimSilence===false})}/>
   :shown(t(current.trimSilence===false?'settingsVoiceTrimOff':'settingsVoiceTrimOn')))}
 </ul>;
 // Live voice conversations with GPT-Live (#1496): the Administrator's switch, off until turned on, as it is billed by the
 // minute on the Company's own OpenAI key. It turns on only with a speech-to-text provider and an OpenAI key the Engine
 // finds; a Manager reads it as On or Off.
 const liveOk=!!current.provider&&current.liveReady===true;
 const liveOn=current.live===true;
 const live=read.data&&<section className="dp-sec" aria-labelledby="vc-live-l"><Label id="vc-live-l">{t('settingsLiveVoice')}</Label>
  <ul className="panel-card" aria-busy={busy}>
   {row('live',t('settingsLiveVoiceSwitch'),t('settingsLiveVoiceSwitchD'),owner
    ?<button type="button" className="switch" role="switch" id="vc-live" aria-checked={liveOn} aria-labelledby="vc-live-t" aria-disabled={!liveOk&&!liveOn||undefined}
      onClick={()=>{ if(!liveOk&&!liveOn) return; void change({live:!liveOn}); }}/>
    :shown(t(liveOn?'settingsVoiceTrimOn':'settingsVoiceTrimOff')))}
   {!liveOk&&!liveOn&&<li className="panel-row" id="vc-live-need"><span className="panel-row__text"><span className="panel-row__d">{t('settingsLiveVoiceNeeds')}</span></span></li>}
   {liveOn&&row('engine',t('settingsLiveVoiceEngine'),t('settingsLiveVoiceEngineD'),<span className="panel-row__meta"><bdi dir="ltr">{t('settingsLiveVoiceSwitch')}</bdi></span>)}
  </ul></section>;
 return <><section className="dp-sec" aria-labelledby="sov-h">
  {body}
  {saved.saving&&<p className="set-hint is-saving" role="status">{t('settingsSaving')}</p>}
  {read.state==='failed'&&read.data&&<p className="set-hint" role="status"><span>{t('settingsPartReadAgain')}</span> <TryAgain again={()=>setAsked(count=>count+1)}/></p>}
  {saved.error&&<p className="set-err" role="alert">{t(saved.error==='speechNotAllowed'?'settingsVoiceOwnerOnly':saved.error==='liveVoiceNotReady'?'settingsLiveVoiceNeeds':'settingsVoiceError')}</p>}
  {shownMissed&&<p className="set-err" role="alert">{t('settingsSpeechNotReached',shownMissed.names.join(', '))}{owner&&<> <button type="button" className="link-btn" onClick={()=>void change(shownMissed.change)}>{t('tryAgain')}</button></>}</p>}
  {!owner&&<p className="set-hint">{t('settingsVoiceOwnerOnly')}</p>}
 </section>{live}</>;
}
