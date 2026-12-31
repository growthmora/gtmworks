'use client';
import { Fragment, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { speechProviders } from '@/lib/settings-voice-providers.mjs';
import { companyEffortOf, companyEfforts, effortHintKey, effortLabelKey } from '@/lib/engine-effort.mjs';
import { counted } from '@/lib/i18n.mjs';
import { toast } from './toast';
import { Advanced } from './settings-info';
import { FactRow, Label } from './settings-page-parts';
import { AppTile } from '@/components/app-tile';
import { useFocusNext, whileSaving } from './while-saving';
import { markOf, modelMarkOf } from '@/lib/app-mark.mjs';
import { savedToast, send, useSave, useSaved, useSavedEach, type Answer } from './settings-saved';
import { AppliedLines, useCompanyApply } from './company-apply';
import { ModelPicker, SettingRow, moveChoice, type ChoiceGroup } from './settings-models-rows';
import { sideJobName } from '@/lib/side-job-names.mjs';
import { partUrl, useSettingsPart } from './settings-part-read';
import { goodInShape, waitingInShape } from '@/lib/settings-part-good.mjs';

// The "Subscription and models" section's defaults and speech-to-text (#29; its Providers are settings-providers.tsx) and an Agent's "Thinks with" rows: the Engine's model options for the
// Company's space and for each Agent's own profile, the model written to that profile and read back, and its sub-agent
// settings. A model is provider/model as the Engine lists and takes it. No control here carries a key, and
// a key the Owner types goes straight to the route that hands it to the Engine and is then cleared from the page.

export type ModelOption={provider:string,providerName:string,model:string};
// One way the Company can make images (#1131), as the Engine's image backend route names it; `chatgpt` is the Engine's
// own `openai_codex` marker for the backend that runs on a ChatGPT sign-in, and the only row gtmworks names in words.
type ImageOption={name:string,chatgpt:boolean};
// What each Agent's profile makes images with, by its id, null when unread; `options` null when the Engine did not say.
export type CompanyImages={options:ImageOption[]|null,agents:Record<string,{name:string|null}|null>|null};
type ModelSetting={key:string,type:'string'|'number'|'boolean'|'select',choices:string[]|null,default:unknown,value:unknown,limits:{min?:number,max?:number,integer?:boolean}|null,label:string};
// `options`: the choices its own profile lists, read on its own page or by its picker (#2997); null when they could not be read.
// `sideJobsRefused`: the side jobs whose chosen model its provider refused, each with the model that did the work (#5481).
export type AgentModels={id:string,name:string,own:boolean,choosable:boolean,model:string|null,options?:ModelOption[]|null,effort:string|null,settings:ModelSetting[],fallback?:{model:string|null}|null,sideJobs?:Record<string,string|null>|null,sideJobsRefused?:Record<string,string>|null};
// One of Hermes's side jobs (#1262), as the Engine's description names it: its key and its name in the Engine's words.
export type SideJob={job:string,name:string};
// The Default's choices are null when they could not be read (#3020): the pickers that offer them say so, and every fact
// each profile holds is drawn as read.
// `limits`: when each provider whose every account is out is back (#2705), by the Engine's provider id; null when unread.
// `usage`: how much of each subscription is spent (#3707, app/settings-accounts.ts usageOf); null when unread.
export type ModelsData={default:{options:ModelOption[]|null},agents:AgentModels[],sideJobs?:{jobs:SideJob[]}|null,limits?:Record<string,string>|null,usage?:ProvidersUsage|null};
import type { Named } from './settings-providers';
import type { ProvidersUsage } from './settings-accounts';
import { SettingsReadAgain } from './settings-read-again';

const modelOf=(option:ModelOption)=>`${option.provider}/${option.model}`;
// A picker whose choices could not be read says so in its place (#3020); what each Agent holds is still drawn above it.
function ChoicesUnread() { const {t}=useI18n(); return <div className="panel-card"><p className="panel-empty md-choices-unread"><span>{t('settingsModelsUnread')}</span> <SettingsReadAgain/></p></div>; }
// A provider's logo, or its first letter where it has none (#424). A key row names it (label); a model choice already
// says its provider in words, so there it has no label and stays out of the radio's name.
const ProviderLogo=({provider,name,label}:{provider:string,name:string,label?:string})=><AppTile app={{key:provider,mark:markOf(name)}} label={label}/>;
// The route's error code, as the line under the control that made the change: a refusal is the Owner's line, an Agent
// that keeps the Company profile says why, and anything else is that control's own retry line.
function reasonKey(code:string) {
 if(code==='settingNotAllowed') return 'settingsModelsOwnerOnly';
 if(code==='settingAgentShared') return 'settingsModelsShared';
 if(code==='settingNoEngine') return 'settingsModelsNoChoice';
 if(code==='settingModelNotEnabled') return 'settingsModelsNotEnabled';
 return 'settingsModelsError';
}

// The Company's speech-to-text provider (#430): the Owner picks one and pastes its key once, and every Agent transcribes
// with it in its own speaking language. Deepgram comes first, for Arabic. As with model keys, the value is never drawn
// back: the field starts empty and is cleared after it is sent. Provider names are their own brands.
// Every provider whose key the Engine holds says so, and the Owner switches back to it with no new key (#862); removing
// one takes only its key, except Groq's, which its models share.
export type SpeechData={provider:string|null,keys:string[]|null,missing:Named[]|null,kept?:string[]|null};
// A shared key, one given elsewhere in Settings, or one the read says stays (OpenAI on its model key alone) is not removed
// here: the button only turns such a provider off, and says so.
const staying=(id:string,kept?:string[]|null)=>!!kept?.includes(id)||speechProviders.some(row=>row.id===id&&(row.shared||row.keptIn));
export function SpeechToText({company,owner,data,readAt}:{company:string,owner:boolean,data:SpeechData|null,readAt:number}) {
 const {t}=useI18n();
 // The provider in use and the Agents still waiting for it, as the save's answer read them back (#663).
 const saved=useSave<SpeechData>(`speech:${company}`,{provider:data?.provider??null,keys:data?.keys??null,missing:data?.missing??null,kept:data?.kept??null},readAt);
 const [open,setOpen]=useState(''); const [value,setValue]=useState(''); const [invalid,setInvalid]=useState(false);
 // The provider whose row says "Saving": the one being set, or the one being removed.
 const [sending,setSending]=useState('');
 const [missed,setMissed]=useState<string[]>([]);
 // A press takes its control away (the form closes, Use, Turn off or Remove goes): the row's last control has the
 // keyboard then, never the page (#3518).
 const focusNext=useFocusNext();
 // A set sends the key in the form, or with `useHeld` the key the Engine already holds.
 const act=async(provider:string,intent:'set'|'remove',{useHeld=false}={})=>{
  const withKey=!useHeld;
  if(intent==='set'&&withKey&&value.trim().length<8) { setInvalid(true); return; }
  // The key leaves the page as it is sent: the form closes and the row says "Saving" while the Engine takes it.
  const key=value.trim();
  focusNext(()=>document.querySelector<HTMLElement>(`#mdl-stt-row-${provider} .panel-row button:last-of-type`));
  setInvalid(false); setSending(provider);
  if(withKey) { setOpen(''); setValue(''); }
  const keys=saved.value.keys??[];
  const stays=staying(provider,saved.value.kept);
  const held=intent==='set'?[...new Set([...keys,provider])]:stays?keys:keys.filter(id=>id!==provider);
  const kept=intent==='set'&&withKey?saved.value.kept?.filter(id=>id!==provider):saved.value.kept;
  const using=intent==='set'?provider:saved.value.provider===provider?null:saved.value.provider;
  const answer=await saved.save({provider:using,keys:held,missing:saved.value.missing??[],kept},
   ()=>send('/api/speech-provider',{company,provider,intent,...(intent==='set'&&withKey?{value:key}:{})}),
   found=>({provider:typeof found.data?.provider==='string'?found.data.provider:null,keys:Array.isArray(found.data?.keys)?found.data.keys as string[]:null,
    missing:Array.isArray(found.data?.missing)?found.data.missing as Named[]:null,kept:Array.isArray(found.data?.kept)?found.data.kept as string[]:null}));
  // A failed key opens its form again, unless the Owner already opened another one, whose key stays with it.
  if(!answer.ok) { if(answer.newest&&intent==='set'&&withKey) setOpen(current=>current||provider); return; }
  // Agents a write did not reach are named, with no success toast, so the Owner tries again.
  const failed=Array.isArray(answer.data?.failed)?(answer.data.failed as Named[]).map(item=>item.name||t('settingsModelsAnAgent')):[];
  setMissed(failed);
  if(!failed.length&&answer.newest) toast(t(intent==='set'?'settingsModelsKeySaved':stays?'settingsSpeechTurnedOff':'settingsModelsKeyRemoved'));
 };
 const current=saved.value;
 const error=invalid?'speechInvalid':saved.error;
 const missing=!saved.saving&&current.provider&&current.missing?.length?current.missing.map(item=>item.name||t('settingsModelsAnAgent')):[];
 // Voice (#2705): a closed row whose value is the speech-to-text provider in use, or Off; replies are read aloud in each
 // Agent's own voice, which its page in Settings › Agents sets.
 const inUse=speechProviders.find(row=>row.id===current.provider)?.name;
 // A provider whose key is given elsewhere is a row only once it has one: nothing here could give it.
 const rows=speechProviders.filter(row=>!row.keptIn||current.keys?.includes(row.id)||current.provider===row.id);
 return <SettingRow id="md-voice" title={t('settingsVoiceRow')} value={data===null||!current.missing?t('settingsVoiceRowUnread'):inUse?t('settingsVoiceRowValue',inUse):t('settingsVoiceRowOff')}>
  <div className="md-row__sec" id="md-stt" role="group" aria-labelledby="md-h-stt"><Label id="md-h-stt" info={t('settingsSpeechHint')}>{t('settingsSpeech')}</Label>
  {data&&current.missing?<div className="panel-card md-keys" aria-busy={saved.saving||undefined}>{rows.map(({id,name:label,shared,keptIn})=>{ const on=current.provider===id; const held=!!current.keys?.includes(id); const stays=staying(id,current.kept);
   const note=id==='deepgram'?t('settingsSpeechDeepgram'):shared?t('settingsSpeechGroq'):keptIn?t(keptIn==='tools'?'settingsSpeechFromTools':'settingsSpeechFromProviders'):''; return <div className="md-key" key={id} id={`mdl-stt-row-${id}`}>
   <div className="panel-row"><ProviderLogo provider={id} name={label} label={label}/><span className="panel-row__text"><span className="panel-row__t"><bdi>{label}</bdi></span>
    {saved.saving&&sending===id?<span className="panel-row__d is-saving" id={`mdl-stt-${id}-state`} role="status">{t('settingsSaving')}</span>
     :<span className="panel-row__d" id={`mdl-stt-${id}-state`}>{on?t('settingsSpeechInUse'):held&&!keptIn?t('settingsSpeechKeySaved'):note}</span>}</span>
    {owner&&held&&!on&&<button type="button" className="btn btn--primary btn--sm" aria-label={t('settingsSpeechUseLabel',label)} onClick={()=>act(id,'set',{useHeld:true})}>{t('settingsSpeechUse')}</button>}
    {owner&&(on||held&&!stays)&&<button type="button" className="btn btn--secondary btn--sm" aria-label={t(stays?'settingsSpeechTurnOffLabel':'settingsModelsKeyRemoveLabel',label)} onClick={()=>act(id,'remove')}>{t(stays?'settingsSpeechTurnOff':'settingsModelsKeyRemove')}</button>}
    {owner&&!keptIn&&<button type="button" className="link-btn" aria-expanded={open===id} aria-controls={`mdl-stt-${id}-form`} onClick={()=>{ setOpen(open===id?'':id); setValue(''); setInvalid(false); }}>{t(on||held?'settingsModelsKeyReplace':'settingsSpeechUse')}</button>}
   </div>
   {owner&&open===id&&<div className="sub-step" id={`mdl-stt-${id}-form`}>
    <label className="set-label" htmlFor={`mdl-stt-${id}-value`}>{t('settingsModelsKeyValue')}</label>
    <input className="set-input" id={`mdl-stt-${id}-value`} type="password" dir="ltr" autoComplete="new-password" spellCheck={false} value={value}
     onChange={event=>setValue(event.target.value)} onKeyDown={event=>{ if(event.key==='Enter') { event.preventDefault(); act(id,'set'); } }}/>
    <div className="panel-form__row panel-form__row--end"><button type="button" className="btn btn--primary btn--sm" onClick={()=>act(id,'set')}>{t('settingsModelsKeySave')}</button></div>
   </div>}
  </div>; })}</div>
  :<div className="panel-card"><p className="panel-empty"><span>{t(data?'settingsSpeechUnread':'settingsModelsKeyNoEngine')}</span> <SettingsReadAgain/></p></div>}
  {data&&current.missing&&!current.provider&&!saved.saving&&<p className="set-hint" id="mdl-stt-none">{t('settingsSpeechNone')}</p>}
  {error&&<p className="set-err" role="alert">{t(error==='speechNotAllowed'?'settingsSpeechOwnerOnly':'settingsModelsKeyError')}</p>}
  {missed.length>0&&<p className="set-err" role="alert">{t('settingsSpeechNotReached',missed.join(', '))}</p>}
  {!owner&&<p className="set-hint">{t('settingsSpeechOwnerOnly')}</p>}
  {owner&&missing.length>0&&<ul className="set-hint md-waiting">{missing.map((name,at)=><li key={at}>{t('settingsSpeechMissing')} <bdi>{name}</bdi></li>)}</ul>}
  </div>
 </SettingRow>;
}

// A value no option lists any more, drawn as a row of its own so the picker still shows what the Agents hold.
const unlisted=(value:string|null,options:ModelOption[]):ModelOption|null=>{
 if(!value||!value.includes('/')||options.some(option=>modelOf(option)===value)) return null;
 const at=value.indexOf('/'); return {provider:value.slice(0,at),providerName:value.slice(0,at),model:value.slice(at+1)};
};
// A model as a person reads it (#2700): the model's own name, as the choice rows show it, never the Engine's
// provider/model id ("opencode-go/deepseek-v4.1-flash"). A side job's "auto/" (no provider of its own) is left out too.
// A choice is provider/model; a Fallback chain several entries long reads "a, b" (lib/fallback-model.mjs chainText), each
// entry named by its own model (#2965).
const entryText=(value:string)=>{ const at=value.indexOf('/'); return at>=0&&at<value.length-1?value.slice(at+1):value; };
const modelText=(value:string)=>value.split(', ').map(entryText).join(', ');
const modelName=(value:string|null)=>value?<bdi dir="ltr">{modelText(value)}</bdi>:null;

// What a picker says of each account's group (#2705): its name and state, from the status part's one list of accounts.
export type GroupOf=(provider:string,name:string)=>ChoiceGroup&{rank:number};
// A group named by the provider alone, for a picker drawn with no list of accounts.
const plainGroup:GroupOf=(_provider,name)=>({name,state:'',dot:'',rank:0});
const groupsBy=(groupOf:GroupOf)=>(providers:string[])=>[...providers].sort((one,other)=>groupOf(one,one).rank-groupOf(other,other).rank);

// The Company's default model (#29, #938; GLOSSARY: Default model): applied to every Agent, never stored, and no Agent follows it.
// Each Agent's profile holds its own model, read from the Engine; the row shows the one most of them run on, and an
// Administrator picks one of the models the providers serve, grouped by account, and it is applied at once
// (app/company-apply.tsx). An Agent changed on its own page keeps its model until the next choice here.
export function DefaultModel({company,owner,agents,options:listed,readAt,groupOf=plainGroup}:{company:string,owner:boolean,agents:AgentModels[],options:ModelOption[]|null,readAt:number,groupOf?:GroupOf}) {
 const {t}=useI18n();
 const apply=useCompanyApply<HeldModel>({agents,readAt,applied:t('settingsDefaultApplied'),writable:value=>value!==null,
  entries:agents.map(agent=>({key:agentModelKey(company,agent.id),server:{model:agent.model}})),valueOf:held=>held.model,heldFor:model=>({model}),
  request:(value,undo)=>send('/api/agent-settings',{company,setting:'model',value,...(undo?{undo}:{})})});
 const options=listed??[];
 const extra=unlisted(apply.value,options);
 return <SettingRow id="md-default" title={t('settingsModelsDefault')} value={modelName(apply.value)??t('settingsModelsNoModel')} saved={apply.saved}>
  {owner&&(listed===null?<ChoicesUnread/>:options.length||extra?<ModelPicker id="mdl-def" label={t('settingsModelsDefault')} choices={options} extra={extra} value={apply.value}
   disabled={apply.applying} pick={value=>{ if(value) apply.pick(value); }} groupOf={groupOf} order={groupsBy(groupOf)}/>
   :<div className="panel-card"><p className="panel-empty">{t('settingsModelsNoChoice')}</p></div>)}
  <AppliedLines apply={apply} id="md-default" owner={owner} ownerOnly={t('settingsModelsOwnerOnly')} nameOf={value=>modelName(value)??t('settingsModelsNoModel')}
   words={{differKey:'settingsDefaultDiffer',unread:t('settingsDefaultUnread','{0}'),
    error:code=>t(code==='settingModelNotEnabled'?'settingsModelsNotEnabled':code==='settingNotAllowed'?'settingsModelsOwnerOnly':'settingsDefaultError')}}/>
 </SettingRow>;
}

// The Company's Fallback model (#622, #937; GLOSSARY: Fallback model): applied to every Agent, never stored
// (app/company-apply.tsx). An Administrator picks None (the default: the Agents wait until the account is back) or one of
// the models the providers serve, the other accounts' first, working ones before the rest. A value no Provider offers any
// more stays drawn, saying Agents cannot move to it. The status part sets it too (app/settings-providers-status.tsx),
// through the same held values, so both draw one value.
type HeldFallback={model:string|null};
// The provider most Agents' own model is on, the first among equals.
const mostProvider=(models:(string|null)[])=>{ const counts=new Map<string,number>(); for(const model of models) { const at=model?.indexOf('/')??-1; if(model&&at>0) counts.set(model.slice(0,at),(counts.get(model.slice(0,at))??0)+1); }
 return [...counts].reduce<[string|null,number]>((best,next)=>next[1]>best[1]?next:best,[null,0])[0]; };
export const fallbackKey=(company:string,agent:string)=>`fallback:${company}:${agent}`;
// The words for a Fallback model apply the route refused, by its code: one line for the row and the status part.
export const fallbackErrorKey=(code:string)=>code==='settingModelNotEnabled'?'settingsModelsNotEnabled':code==='fallbackNotAllowed'?'settingsModelsOwnerOnly':'settingsFallbackError';
export function useFallbackApply(company:string,agents:AgentModels[],readAt:number) {
 const {t}=useI18n();
 return useCompanyApply<HeldFallback>({agents,readAt,applied:t('settingsFallbackApplied'),writable:value=>value===null||!value.includes(', '),
  entries:agents.map(agent=>({key:fallbackKey(company,agent.id),server:agent.fallback??null})),valueOf:held=>held.model,heldFor:model=>({model}),
  request:(value,undo)=>send('/api/fallback-model',{company,value,...(undo?{undo}:{})})});
}
export function FallbackModel({company,owner,agents,options:listed,readAt,groupOf=plainGroup}:{company:string,owner:boolean,agents:AgentModels[],options:ModelOption[]|null,readAt:number,groupOf?:GroupOf}) {
 const {t}=useI18n();
 const apply=useFallbackApply(company,agents,readAt);
 const defaultProvider=mostProvider(useSavedEach(agents.map(agent=>({key:agentModelKey(company,agent.id),server:{model:agent.model}})),readAt).map(held=>held.model));
 const options=listed??[];
 const extra=unlisted(apply.value,options);
 // The default model's own account last: when it is out, a model of another account is the one that answers.
 const order=(providers:string[])=>{ const sorted=groupsBy(groupOf)(providers); return defaultProvider&&sorted.includes(defaultProvider)?[...sorted.filter(one=>one!==defaultProvider),defaultProvider]:sorted; };
 return <SettingRow id="md-fallback" title={t('settingsFallback')} value={modelName(apply.value)??t('settingsFallbackNone')} saved={apply.saved}>
  {owner&&(listed===null?<ChoicesUnread/>:<ModelPicker id="mdl-fb" label={t('settingsFallback')} choices={options} extra={extra} value={apply.value} disabled={apply.applying} pick={apply.pick}
   none={{title:t('settingsFallbackNone'),hint:t('settingsFallbackNoneHint')}} groupOf={groupOf} order={order}/>)}
  <AppliedLines apply={apply} id="md-fallback" owner={owner} ownerOnly={t('settingsModelsOwnerOnly')} nameOf={value=>modelName(value)??t('settingsFallbackNone')}
   words={{differKey:'settingsFallbackDiffer',unread:t('settingsFallbackUnread','{0}'),
    error:code=>t(fallbackErrorKey(code))}}/>
 </SettingRow>;
}

// The Company's image backend (#1131, spec #1126; vault decision 0099): what every Agent makes images with, applied to
// every Agent at once and never stored. The Engine's own image backend route says which rows the Company can use now, and
// the picker names the ChatGPT sign-in one in words; a Company with none says so and what would add one. A value the
// Engine does not offer any more stays named in the row, saying Agents cannot make images with it. The row's value is
// what the Agents hold, never the choice the picker starts on. `reading`: nothing of it is read yet, as the screen's other
// rows do not wait for it (#4510).
type HeldImage={name:string|null};
const imageKey=(company:string,agent:string)=>`image:${company}:${agent}`;
export function ImagesMadeWith({company,owner,agents,images,reading,readAt}:{company:string,owner:boolean,agents:AgentModels[],images:CompanyImages|null,reading:boolean,readAt:number}) {
 const {t}=useI18n();
 const options=images?.options??null;
 const rows=options??[];
 const initial=rows.find(option=>option.chatgpt)?.name??rows[0]?.name??null;
 const apply=useCompanyApply<HeldImage>({agents,readAt,applied:t('settingsImagesApplied'),initial,writable:value=>value!==null,
  entries:agents.map(agent=>({key:imageKey(company,agent.id),server:images?.agents?.[agent.id]??null})),valueOf:held=>held.name,heldFor:name=>({name}),
  request:(value,undo)=>send('/api/image-provider',{company,value,...(undo?{undo}:{})})});
 const optionsOf=(value:string|null)=>rows.find(option=>option.name===value)??null;
 const label=(value:string|null)=>value===null?t('settingsImagesNone'):optionsOf(value)?.chatgpt?t('settingsImagesChatgpt'):<bdi>{value}</bdi>;
 // Only the rows the Engine offers now are selectable; a value the Agents hold that is no longer offered stays in the
 // line, never as a checked choice the Engine would refuse.
 const chosen=rows.findIndex(option=>option.name===apply.value);
 const heldUnavailable=typeof apply.common==='string'&&!optionsOf(apply.common)?apply.common:null;
 const move=(event:KeyboardEvent<HTMLButtonElement>,index:number)=>{
  const step=moveChoice(event); if(step===null||apply.applying) return;
  const next=chosen<0?index:Math.max(0,Math.min(rows.length-1,chosen+step));
  apply.pick(rows[next].name);
  document.getElementById(`mdl-img-${next}`)?.focus();
 };
 if(reading) return <SettingRow id="md-images" title={t('settingsImages')} value={t('settingsPartReading')}><div className="panel-card"><p className="panel-empty">{t('settingsPartReading')}</p></div></SettingRow>;
 return <SettingRow id="md-images" title={t('settingsImages')} value={options===null?t('settingsImagesUnreadNow'):typeof apply.common==='string'?label(apply.common):!rows.length?t('settingsImagesNone'):label(apply.common===undefined?apply.value:apply.common)} saved={apply.saved}>
  {heldUnavailable&&<p className="set-hint">{t('settingsImagesUnavailableNow',heldUnavailable)}</p>}
  {options===null?<div className="panel-card"><p className="panel-empty">{t('settingsImagesUnreadNow')}</p></div>
   :!rows.length?<div className="panel-card"><p className="panel-empty">{t('settingsImagesNoBackend')}</p></div>
   :owner&&<div className="panel-card" role="radiogroup" aria-labelledby="md-images-head" aria-busy={apply.applying||undefined}>
    {rows.map((option,index)=>{ const on=option.name===apply.value; return <button type="button" className="panel-row" role="radio" id={`mdl-img-${index}`} key={option.name}
     aria-checked={on} tabIndex={on||(chosen<0&&index===0)?0:-1} {...whileSaving(apply.applying)} onClick={()=>apply.pick(option.name)} onKeyDown={event=>move(event,index)}>
     <span className="panel-row__text"><span className="panel-row__t">{option.chatgpt?t('settingsImagesChatgpt'):<bdi>{option.name}</bdi>}</span></span>
     {on&&<span className="panel-row__meta" aria-hidden="true">✓</span>}</button>; })}
   </div>}
  <AppliedLines apply={apply} id="md-images" owner={owner} ownerOnly={t('settingsImagesOwnerOnly')} nameOf={label}
   words={{differKey:'settingsImagesDiffer',unread:t('settingsImagesUnread','{0}'),missing:t('settingsImagesMissing','{0}'),
    error:code=>t(code==='imageNotAllowed'?'settingsImagesOwnerOnly':code==='imageNotEnabled'?'settingsImagesNotEnabled':'settingsImagesError')}}/>
 </SettingRow>;
}

// The models of Hermes's side jobs (#1262, spec #1126; vault decisions 0099 and 0101): a Conversation's title, a summary,
// reading a picture and the others the Engine has. The jobs are the ones the Engine's own description publishes, named in
// plain words (lib/side-job-names.mjs), never by the Engine's keys, so one a later Hermes adds shows with no change. Each
// is applied to every Agent at once and never stored (app/company-apply.tsx): an Administrator picks one of the models the
// Company can use, or leaves it to the Engine, which runs it on the Agent's own model. A closed row (#2705) whose value
// says how many have a model of their own; each job's select has its own "Saved" tick.
type HeldSideJob={model:string|null};
const sideJobKey=(company:string,agent:string,job:string)=>`side-job:${company}:${agent}:${job}`;
const mixedValue='(mixed)';
export function SideJobs({company,owner,agents,jobs,options,readAt}:{company:string,owner:boolean,agents:AgentModels[],jobs:SideJob[]|null,options:ModelOption[]|null,readAt:number}) {
 const {t}=useI18n();
 const listed=jobs??[];
 const held=useSavedEach<HeldSideJob|null>(listed.flatMap(job=>agents.map(agent=>({key:sideJobKey(company,agent.id,job.job),server:agent.sideJobs?{model:agent.sideJobs[job.job]??null}:null}))),readAt);
 const own=listed.filter((_,at)=>held.slice(at*agents.length,(at+1)*agents.length).some(one=>one?.model)).length;
 // "On each agent's own model" only of profiles read: one not read leaves the Engine's choice for it unknown.
 const value=jobs===null?t('settingsSideJobsUnreadAll'):!listed.length?t('settingsSideJobsNone'):own?t('settingsSideJobsOwn',String(own),String(listed.length))
  :held.some(one=>one===null)?t('settingsSideJobsUnreadAll'):t('settingsSideJobsAllOwn');
 const refused=listed.some((job,at)=>refusedOf(agents,job.job,agents.map((_,index)=>held[at*agents.length+index]?.model)).length>0);
 return <SettingRow id="md-jobs" title={t('settingsSideJobs')} value={refused?t('settingsSideJobsRefusedRow',value):value}>
  {jobs===null?<div className="panel-card"><p className="panel-empty"><span>{t('settingsSideJobsUnreadAll')}</span> <SettingsReadAgain/></p></div>
   :!jobs.length?<div className="panel-card"><p className="panel-empty">{t('settingsSideJobsNone')}</p></div>
   :<div className="panel-card md-jobs">{jobs.map(job=><SideJobRow key={job.job} company={company} owner={owner} agents={agents} job={job} options={options} readAt={readAt}/>)}</div>}
  {!owner&&<p className="set-hint">{t('settingsSideJobsOwnerOnly')}</p>}
 </SettingRow>;
}
// One model under two names: the Engine writes some without their maker, or with dashes for dots.
const sameModel=(one:string,other:string)=>{ const [a,b]=[one,other].map(name=>name.slice(name.lastIndexOf('/')+1).replaceAll('.','-').toLowerCase()); return a===b; };
// The refused choices of one side job (#5481), one for each model asked and the one that did the work, with the Agents it was
// for. `values` is what each Agent holds now: a choice changed on this page since it was read is not the one refused.
function refusedOf(agents:AgentModels[],job:string,values:(string|null|undefined)[]) {
 const found=new Map<string,{asked:string,served:string,names:string[]}>();
 agents.forEach((agent,index)=>{
  const asked=agent.sideJobs?.[job]; const served=agent.sideJobsRefused?.[job];
  if(!asked||!served||values[index]!==asked) return;
  const key=JSON.stringify([asked,served]); const one=found.get(key)??{asked,served,names:[]};
  one.names.push(agent.name); found.set(key,one);
 });
 return [...found.values()];
}
function SideJobRow({company,owner,agents,job:listed,options:choices,readAt}:{company:string,owner:boolean,agents:AgentModels[],job:SideJob,options:ModelOption[]|null,readAt:number}) {
 const {t}=useI18n();
 // Named in words by what it does (#2700), never by the Engine's key.
 const job={job:listed.job,name:sideJobName(t,listed)};
 const apply=useCompanyApply<HeldSideJob>({agents,readAt,applied:t('settingsSideJobsApplied',job.name),
  entries:agents.map(agent=>({key:sideJobKey(company,agent.id,job.job),server:agent.sideJobs?{model:agent.sideJobs[job.job]??null}:null})),
  valueOf:held=>held.model,heldFor:model=>({model}),request:(value,undo)=>send('/api/agent-settings',{company,sideJob:job.job,value,...(undo?{undo}:{})})});
 const options=choices??[];
 const extra=unlisted(apply.value,options);
 const rows=[...options,...(extra?[extra]:[])];
 const id=`md-job-${job.job}`;
 const refused=refusedOf(agents,job.job,apply.values);
 const engine=t('settingsSideJobsEngine');
 // In a sentence the Engine's choice reads as a value; the picker's row says it chooses.
 const choice=t('settingsSideJobsEngineChoice');
 // A select fires no change when its shown value is chosen again: while the Agents hold different models, or one was left
 // unwritten, it shows "choose one", so any model, the one most hold included, applies to every Agent or retries.
 const mixed=apply.uneven;
 return <div className="md-job" id={id} role="group" aria-labelledby={`${id}-name`}>
  <p className="md-job__head"><span className="panel-row__t" id={`${id}-name`}><bdi>{job.name}</bdi></span>
   {apply.saved&&<span className="md-saved" role="status">{t('settingsSavedTick')}</span>}</p>
  {!owner?<p className="panel-row__d" id={`${id}-value`}>{modelName(apply.value)??choice}</p>
   :choices===null?<p className="panel-empty md-choices-unread"><span>{t('settingsModelsUnread')}</span> <SettingsReadAgain/></p>:<label className="set-field"><span className="set-label">{t('settingsSideJobsModelField',job.name)}</span>
    <select className="set-input" id={`${id}-model`} value={mixed?mixedValue:apply.value??''} {...whileSaving(apply.applying)} aria-busy={apply.applying||undefined}
     onChange={event=>{ if(event.target.value!==mixedValue) apply.pick(event.target.value||null); }}>
     {mixed&&<option value={mixedValue} disabled>{t('settingsSideJobsMixed')}</option>}
     <option value="">{engine}</option>
     {rows.map(option=><option key={modelOf(option)} value={modelOf(option)}>{option===extra?option.model:`${option.model} · ${option.providerName}`}</option>)}
    </select></label>}
  <AppliedLines apply={apply} id={id} owner={owner} ownerOnly="" nameOf={value=>modelName(value)??choice}
   words={{differKey:'settingsSideJobsDiffer',unread:t('settingsSideJobsUnread','{0}'),
    error:code=>t(code==='settingModelNotEnabled'?'settingsModelsNotEnabled':code==='settingNotAllowed'?'settingsSideJobsOwnerOnly':code==='settingUnknown'?'settingsSideJobsGone':'settingsSideJobsError')}}/>
  {refused.length>0&&<div id={`${id}-refused`}>{refused.map(({asked,served,names})=><p className="set-err" key={`${asked} ${served}`}>{t(sameModel(asked,served)?'settingsSideJobsRefusedSame':'settingsSideJobsRefused','{0}','{1}','{2}').split(/(\{\d\})/).map((part,at)=>
   <Fragment key={at}>{part==='{0}'?modelName(asked):part==='{1}'?<bdi>{names.join(', ')}</bdi>:part==='{2}'?modelName(served):part}</Fragment>)}</p>)}</div>}
 </div>;
}

// One Agent's Fallback model, as its profile holds it (#937): a fact on its page, for every Role. Only the Company's
// apply changes it, so it has no control here; a value the apply wrote since the page was read is held.
export function AgentFallbackModel({company,agent,fallback,readAt}:{company:string,agent:string,fallback:{model:string|null}|null,readAt:number}) {
 const {t}=useI18n();
 const held=useSaved<HeldFallback|null>(fallbackKey(company,agent),fallback,readAt);
 return <ul className="panel-card"><li className="panel-row"><span className="panel-row__text"><span className="panel-row__t">{t('settingsFallback')}</span>
  <span className="panel-row__d ro-val" id="set-fallback-val">{held?held.model?modelName(held.model):t('settingsFallbackNone'):<><span>{t('settingsAgentFallbackUnread')}</span> <SettingsReadAgain/></>}</span>
</span></li></ul>;
}

// The Company's default thinking level for a new Agent (#179, #3986; ADR 0073): the Engine has no setting that gives a
// new profile a level, so gtmworks keeps this choice on the Company and writes it into each new Agent's profile. The
// Owner chooses Low, Medium or High as radios; after a change, the row offers once to apply the new level to the Agents
// still using the old default, with each Agent's overrides unticked unless chosen. Every other Role reads it as a fact.
export function DefaultEffort({company,owner,effort,agents,readAt}:{company:string,owner:boolean,effort:string,agents:AgentModels[],readAt:number}) {
 const {t}=useI18n();
 const saved=useSave<string>(`company-effort:${company}`,companyEffortOf(effort),readAt);
 const current=saved.value;
 const [offer,setOffer]=useState<{from:string,to:string}|null>(null);
 const [picked,setPicked]=useState<Set<string>|null>(null);
 const [applying,setApplying]=useState(false);
 // The offer goes with the press that answers it: the level chosen has the keyboard then (#3518).
 const focusNext=useFocusNext();
 const toLevel=()=>focusNext(()=>document.getElementById(`mdl-eff-${current}`));
 const [tick,setTick]=useState(false);
 const tickTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
 useEffect(()=>()=>{ if(tickTimer.current) clearTimeout(tickTimer.current); },[]);
 const showTick=()=>{ setTick(true); if(tickTimer.current) clearTimeout(tickTimer.current); tickTimer.current=setTimeout(()=>setTick(false),2500); };
 const list=agents.filter(agent=>agent.choosable&&agent.effort);
 const hint=effortHintKey(current);
 if(!owner) return <SettingRow id="md-effort" title={t('settingsThinkingRow')} value={t(effortLabelKey(current))}>
  <FactRow id="mdl-eff" label={t('settingsEffortFactLabel')} value={<span id="mdl-eff-value">{t(effortLabelKey(current))}</span>} hint={hint?t(hint):undefined}/>
  <p className="set-hint">{t('settingsEffortOwnerOnly')}</p>
 </SettingRow>;
 const change=async(level:string)=>{
  if(level===current||saved.saving) return;
  const before=current;
  const answer=await saved.save(level,()=>send('/api/company-effort',{company,effort:level}),found=>companyEffortOf(found.data?.effort));
  if(!answer.ok||!answer.newest) return;
  showTick();
  setOffer({from:before,to:level});
  setPicked(null);
 };
 const chosenIndex=companyEfforts.indexOf(current as typeof companyEfforts[number]);
 const move=(event:KeyboardEvent<HTMLButtonElement>,index:number)=>{
  const step=moveChoice(event); if(step===null||saved.saving) return;
  const next=Math.max(0,Math.min(companyEfforts.length-1,index+step));
  void change(companyEfforts[next]);
  document.getElementById(`mdl-eff-${companyEfforts[next]}`)?.focus();
 };
 const selected=picked??new Set(list.filter(agent=>agent.effort===offer?.from).map(agent=>agent.id));
 const toggle=(id:string)=>{ const next=new Set(selected); if(next.has(id)) next.delete(id); else next.add(id); setPicked(next); };
 const apply=async()=>{
  if(!offer||!selected.size||applying) return;
  const names=new Map(list.map(agent=>[agent.id,agent.name]));
  const chosen=[...selected].filter(id=>names.has(id));
  setApplying(true);
  const answers=await Promise.all(chosen.map(async id=>({id,answer:await send('/api/agent-settings',{company,agent:id,setting:'agent.reasoning_effort',value:offer.to})})));
  setApplying(false);
  const failed=answers.filter(found=>!found.answer.ok);
  // The offer stays for the Agents that did not take the level, those alone ticked, so it can be pressed again.
  if(failed.length) { setPicked(new Set(failed.map(found=>found.id))); toast(t('settingsEffortApplyMissed',failed.map(found=>names.get(found.id)??found.id).join(', '))); return; }
  toLevel(); setOffer(null); setPicked(null);
  if(chosen.length) toast(t('settingsEffortApplied'));
 };
 return <SettingRow id="md-effort" title={t('settingsThinkingRow')} value={t(effortLabelKey(current))} saved={tick}>
  <div className="panel-card" role="radiogroup" aria-label={t('settingsThinkingRow')} aria-busy={saved.saving||undefined}>
   {companyEfforts.map((level,index)=>{ const line=effortHintKey(level); const on=level===current;
    return <button type="button" className="panel-row" role="radio" key={level} id={`mdl-eff-${level}`} aria-checked={on}
     tabIndex={on||(chosenIndex<0&&index===0)?0:-1} {...whileSaving(saved.saving)} onClick={()=>{ if(!on&&!saved.saving) void change(level); }} onKeyDown={event=>move(event,index)}>
     <span className="panel-row__text"><span className="panel-row__t">{t(effortLabelKey(level))}</span>
      {line&&<span className="panel-row__d">{t(line)}</span>}</span>
     {on&&<span className="panel-row__meta" aria-hidden="true">✓</span>}
    </button>; })}
  </div>
  {offer&&list.length>0&&<div className="panel-card md-effort-apply" id="md-effort-apply">
   <p className="set-label" id="md-effort-apply-title">{t('settingsEffortApplyOffer',t(effortLabelKey(offer.from)))}</p>
   <div role="group" aria-labelledby="md-effort-apply-title">
    {list.map(agent=>{ const on=selected.has(agent.id);
     return <button type="button" className="panel-row" role="checkbox" key={agent.id} id={`mdl-eff-apply-${agent.id}`} aria-checked={on} onClick={()=>toggle(agent.id)}>
      <span className="panel-row__text"><span className="panel-row__t"><bdi>{agent.name}</bdi></span>
       <span className="panel-row__d">{t(effortLabelKey(agent.effort))}</span></span>
      {on&&<span className="panel-row__meta" aria-hidden="true">✓</span>}
     </button>; })}
   </div>
   <div className="panel-form__row panel-form__row--end">
    <button type="button" className="btn btn--secondary btn--sm" {...whileSaving(applying)} onClick={()=>{ if(applying) return; toLevel(); setOffer(null); setPicked(null); }}>{t('settingsEffortApplyDismiss')}</button>
    <button type="button" className="btn btn--primary btn--sm" id="md-effort-apply-btn" disabled={!applying&&!selected.size} {...whileSaving(applying)} onClick={()=>void apply()}>
     {t(...counted('settingsEffortApply',selected.size))}</button>
   </div>
  </div>}
  {saved.error&&<p className="set-err" role="alert">{t(saved.error==='companyEffortNotAllowed'?'settingsEffortOwnerOnly':'settingsEffortError')}</p>}
 </SettingRow>;
}

// What one Agent's save confirmed, held under these keys until the page is read again (app/settings-saved.ts, #661): the
// model its profile holds (an apply of the default model holds it too), its sub-agents switch and each sub-agent setting.
type HeldModel={model:string|null};
const agentModelKey=(company:string,agent:string)=>`model:${company}:${agent}`;
const settingKey=(company:string,agent:string,setting:string)=>`setting:${company}:${agent}:${setting}`;
// The model a save leaves the Agent on, from the route's answer.
const heldModelOf=(answer:Answer,fallback:HeldModel):HeldModel=>({model:typeof answer.data?.running==='string'?answer.data.running:fallback.model});
// An Agent's choices with the model it holds, when no choice lists it any more, so the picker still shows it.
const withHeld=(options:ModelOption[],held:string|null)=>{ const extra=unlisted(held,options); return extra?[...options,extra]:options; };
// The "Saving" mark a control shows on its row while the Engine writes and reads the value back (#661).
function Saving({id}:{id?:string}) { const {t}=useI18n(); return <span className="panel-row__meta is-saving" id={id} role="status">{t('settingsSaving')}</span>; }

// One Agent's model rows, for its "Thinks with" section (#29): the Engine's choices for that Agent's own profile, the main
// Agent's `co-` one included (#425). An Agent that shares a profile it does not keep has no model of its own and says so.
export function AgentModel({company,agent,name,model,options:listed,choosable,owner,readAt}:{company:string,agent:string,name:string,model:string|null,options:ModelOption[]|null,choosable:boolean,owner:boolean,readAt:number}) {
 const {t}=useI18n();
 const saved=useSave<HeldModel>(agentModelKey(company,agent),{model},readAt);
 const options=withHeld(listed??[],saved.value.model);
 const choose=async(value:string)=>{
  const answer=await saved.save({model:value},()=>send('/api/agent-settings',{company,agent,setting:'model',value}),found=>heldModelOf(found,{model:value}));
  if(answer.ok&&answer.newest) savedToast(t,answer,t('settingsModelsSaved'));
 };
 const current=saved.value.model;
 if(!choosable||!owner) return <div className="panel-card"><p className="ro-text" id="set-model">{modelName(current)??t('settingsModelsNoModel')}</p></div>;
 // Choices that could not be read (#3020): the model it holds, and the line that says its choices are unread.
 if(listed===null) return <><div className="panel-card"><p className="ro-text" id="set-model">{modelName(current)??t('settingsModelsNoModel')}</p></div><ChoicesUnread/></>;
 if(!options.length) return <div className="panel-card"><p className="panel-empty">{t('settingsModelsNoChoice')}</p></div>;
 const idOf=(option:ModelOption)=>`set-model-${option.provider}-${option.model}`;
 const chosenIndex=options.findIndex(option=>modelOf(option)===current);
 const move=(event:KeyboardEvent<HTMLButtonElement>,index:number)=>{
  const step=moveChoice(event); if(step===null) return;
  const next=chosenIndex<0?index:Math.max(0,Math.min(options.length-1,index+step));
  if(next!==chosenIndex) choose(modelOf(options[next]));
  document.getElementById(idOf(options[next]))?.focus();
 };
 const row=(option:ModelOption,index:number)=>{
  const value=modelOf(option); const on=value===current; const text=<><AppTile app={{key:modelMarkOf(option),mark:markOf(option.providerName)}}/><span className="panel-row__text"><span className="panel-row__t"><bdi>{option.model}</bdi></span><span className="panel-row__d"><bdi>{option.providerName}</bdi></span></span></>;
  return <button type="button" className="panel-row" role="radio" id={idOf(option)} key={value} aria-checked={on} tabIndex={on||(chosenIndex<0&&index===0)?0:-1} onClick={()=>{ if(!on) choose(value); }} onKeyDown={event=>move(event,index)}>{text}{on&&(saved.saving?<Saving id="set-model-saving"/>:<span className="panel-row__meta" aria-hidden="true">✓</span>)}</button>;
 };
 return <div className="md-agent-model" id="set-model">
  <div className="panel-card" role="radiogroup" aria-label={t('settingsModelsChoose',name)} aria-busy={saved.saving||undefined}>{options.map(row)}</div>
  {saved.error&&<p className="set-err" role="alert">{t(reasonKey(saved.error))}</p>}
 </div>;
}

// Each Agent's model and its sub-agent settings. Every Agent has sub-agents (#1055), so the Engine's settings for them
// are drawn for each, under Advanced. A member below Owner reads the value and no control.
// `asked` is the drawing the section was read for: each Agent's own choices are read again with it.
// A closed row (#2705) whose value names the Agents; each Agent's own model is also on its page in Settings › Agents.
export function EachAgent({company,owner,models,readAt,asked=0}:{company:string,owner:boolean,models:ModelsData,readAt:number,asked?:number}) {
 const {t}=useI18n();
 return <SettingRow id="md-each" title={t('settingsModelsEach')} value={t(...counted('settingsModelsEachValue',models.agents.length))}>
  <div className="panel-card md-agents">{models.agents.map(agent=><AgentRow key={agent.id} company={company} owner={owner} agent={agent} readAt={readAt} asked={asked}/>)}</div>
  {!owner&&<p className="set-hint">{t('settingsModelsOwnerOnly')}</p>}
 </SettingRow>;
}

type OwnChoices={models:{agents:AgentModels[]}|null};
// The choices an Agent's own profile lists (#2997): given when read with the Agent (its own page), else read by its picker
// once the Owner reaches for it (the pointer over its row, or the focus in it, its Advanced opened so), with the one
// Agent's part its page reads (`agentModel`). The Company's first read asks none of them: each is the Engine's own work.
// undefined while not read yet, null when unread.
function useOwnChoices(company:string,agent:AgentModels,asked:number,wanted:boolean):ModelOption[]|null|undefined {
 const given=agent.options!==undefined;
 const read=useSettingsPart<OwnChoices>(wanted&&!given?partUrl(company,'agentModel',{agent:agent.id}):null,asked,data=>goodInShape('agentModel',data),data=>waitingInShape('agentModel',data));
 if(given) return agent.options;
 const own=read.data?.models?.agents[0];
 return own?own.options??null:read.state==='failed'?null:undefined;
}

function AgentRow({company,owner,agent,readAt,asked}:{company:string,owner:boolean,agent:AgentModels,readAt:number,asked:number}) {
 const {t}=useI18n();
 const [wanted,setWanted]=useState(false);
 const reach=owner&&agent.choosable&&!wanted?()=>setWanted(true):undefined;
 const options=useOwnChoices(company,agent,asked,owner&&agent.choosable&&wanted);
 const model=useSave<HeldModel>(agentModelKey(company,agent.id),{model:agent.model},readAt);
 const chooseModel=async(value:string)=>{
  const optimistic={model:value};
  const answer=await model.save(optimistic,()=>send('/api/agent-settings',{company,agent:agent.id,setting:'model',value}),found=>heldModelOf(found,optimistic));
  if(answer.ok&&answer.newest) savedToast(t,answer,t('settingsModelsSaved'));
 };
 const held=model.value;
 const choices=withHeld(options??[],held.model);
 return <div className="md-agent" id={`mdl-agent-${agent.id}`} onPointerEnter={reach} onFocus={reach}>
  <div className="panel-row">
   <span className="panel-row__text"><span className="panel-row__t"><bdi>{agent.name}</bdi></span>
    <span className="panel-row__d" id={`mdl-agent-${agent.id}-model`}>{modelName(held.model)??t('settingsModelsNoModel')}{agent.effort&&<> · {t(effortLabelKey(agent.effort))}</>}</span></span>
   {model.saving&&<Saving id={`mdl-agent-${agent.id}-saving`}/>}
   {owner&&agent.choosable?<label className="md-agent__pick"><span className="set-label">{t('settingsModelsModelField',agent.name)}</span>
    <select className="set-input" value={held.model??''} aria-busy={model.saving||undefined} aria-label={t('settingsModelsModelField',agent.name)}
     onChange={event=>{ if(event.target.value) chooseModel(event.target.value); }}>
     {!held.model&&<option value="">{t('settingsModelsNoModel')}</option>}
     {choices.map(option=><option key={modelOf(option)} value={modelOf(option)}>{option.model}</option>)}
     {wanted&&options===undefined&&<option disabled value="-reading">{t('settingsPartReading')}</option>}
     {options===null&&<option disabled value="-unread">{t('settingsModelsUnread')}</option>}
    </select></label>
   :<span className="panel-row__meta">{modelName(held.model)??t('settingsModelsNoModel')}</span>}
  </div>
  {/* The sub-agents' own model, provider, limits and level are rarely changed (#614): under Advanced, closed at first.
      An Agent on a shared profile has no settings of its own to change, and the server refuses every write: it reads
      its state and gets no control, as a member below Owner does. */}
  {agent.choosable&&<Advanced id={`mdl-sub-${agent.id}-advanced`}><SubagentFields company={company} owner={owner} agent={agent} options={options} reading={wanted&&options===undefined} settings={agent.settings} readAt={readAt}/></Advanced>}
  {model.error&&<p className="set-err" role="alert">{t(reasonKey(model.error))}</p>}
  {!agent.choosable&&<p className="set-hint">{t('settingsModelsShared')}</p>}
 </div>;
}

const effortLabel=(choice:string)=>choice?`settingsEffort${choice[0].toUpperCase()}${choice.slice(1)}`:'settingsEffortInherit';
// A field's "Saving" line under its label while the Engine writes it (#661).
function FieldSaving({on}:{on:boolean}) { const {t}=useI18n(); return on?<span className="set-hint is-saving" role="status">{t('settingsSaving')}</span>:null; }
function SubagentFields({company,owner,agent,options:listed,reading,settings,readAt}:{company:string,owner:boolean,agent:AgentModels,options:ModelOption[]|null|undefined,reading:boolean,settings:ModelSetting[],readAt:number}) {
 const {t}=useI18n();
 const setting=(key:string)=>settings.find(found=>found.key===key);
 const model=setting('delegation.model'); const provider=setting('delegation.provider');
 const effort=setting('delegation.reasoning_effort');
 const children=setting('delegation.max_concurrent_children'); const depth=setting('delegation.max_spawn_depth');
 // The sub-agent model is two Engine keys: its model id and the provider it runs on (config_defaults.py 1316-1317), so
 // one choice from the list saves both in one request, and both are held as one value.
 const pair=useSave<{provider:string,model:string}>(settingKey(company,agent.id,'delegation.model'),{provider:typeof provider?.value==='string'?provider.value:'',model:typeof model?.value==='string'?model.value:''},readAt);
 const level=useSave<string>(settingKey(company,agent.id,'delegation.reasoning_effort'),String(effort?.value??''),readAt);
 const atOnce=useSave<unknown>(settingKey(company,agent.id,'delegation.max_concurrent_children'),children?.value??children?.default??'',readAt);
 const deep=useSave<unknown>(settingKey(company,agent.id,'delegation.max_spawn_depth'),depth?.value??depth?.default??'',readAt);
 const done=(answer:Answer&{newest:boolean})=>{ if(answer.ok&&answer.newest) savedToast(t,answer,t('settingsSubagentsSaved')); };
 // The Agent's own choices, once its picker read them (useOwnChoices); until then only what it holds is offered.
 const options=listed??[];
 const writePair=async(next:{provider:string,model:string})=>done(await pair.save(next,()=>send('/api/agent-settings',{company,agent:agent.id,settings:{'delegation.provider':next.provider,'delegation.model':next.model}})));
 const writeModel=(value:string)=>{
  const chosen=options.find(option=>modelOf(option)===value);
  return writePair(chosen?{provider:chosen.provider,model:chosen.model}:{provider:'',model:''});
 };
 const heldModel=pair.value.model; const heldProvider=pair.value.provider;
 const providers=[...new Map(options.map(option=>[option.provider,option.providerName])).entries()];
 const heldChoice=heldModel?options.find(option=>option.model===heldModel&&(!heldProvider||option.provider===heldProvider)):undefined;
 const modelChoices=[...options, ...(heldModel&&!heldChoice?[{provider:heldProvider,providerName:heldProvider,model:heldModel}]:[])];
 const providerNames=heldProvider&&!providers.some(([slug])=>slug===heldProvider)?[...providers,[heldProvider,heldProvider]]:providers;
 const numbers=[['max_concurrent_children',children,atOnce],['max_spawn_depth',depth,deep]] as const;
 const error=pair.error||level.error||atOnce.error||deep.error;
 return <div className="sub-step md-subagent" id={`mdl-sub-${agent.id}-settings`}>
  <div className="set-field"><label className="set-label" htmlFor={`mdl-sub-${agent.id}-model`}>{t('settingSubagentModel')}</label>
   {owner?<select className="set-input" id={`mdl-sub-${agent.id}-model`} value={heldChoice?modelOf(heldChoice):heldModel?`${heldProvider}/${heldModel}`:''} aria-busy={pair.saving||undefined} onChange={event=>writeModel(event.target.value)}>
    <option value="">{t('settingsSubagentSameModel')}</option>
    {modelChoices.map(choice=><option key={modelOf(choice)} value={modelOf(choice)}>{choice.model}</option>)}
    {reading&&<option disabled value="-reading">{t('settingsPartReading')}</option>}
    {listed===null&&<option disabled value="-unread">{t('settingsModelsUnread')}</option>}
   </select>:<p className="ro-text">{heldModel?<bdi dir="ltr">{heldModel}</bdi>:t('settingsSubagentSameModel')}</p>}
   <FieldSaving on={pair.saving}/>
  </div>
  <div className="set-field"><label className="set-label" htmlFor={`mdl-sub-${agent.id}-provider`}>{t('settingSubagentProvider')}</label>
   {owner?<select className="set-input" id={`mdl-sub-${agent.id}-provider`} value={heldProvider} aria-busy={pair.saving||undefined} onChange={event=>{ const next=event.target.value; writePair(next?{provider:next,model:heldModel}:{provider:'',model:''}); }}>
    <option value="">{t('settingsSubagentSameModel')}</option>
    {providerNames.map(([slug,name])=><option key={slug} value={slug}>{name}</option>)}
   </select>:<p className="ro-text">{heldProvider||'—'}</p>}
  </div>
  {numbers.map(([key,entry,saved])=>entry&&<div className="set-field" key={key}><label className="set-label" htmlFor={`mdl-sub-${agent.id}-${key}`}>{t(entry.label)}</label>
   {/* Keyed by the value it shows, so a save that fails puts the field back on the value held before it. */}
   {owner?<input className="set-input" id={`mdl-sub-${agent.id}-${key}`} key={String(saved.value)} type="number" inputMode="numeric" min={1} defaultValue={String(saved.value)} aria-busy={saved.saving||undefined}
    onBlur={event=>{ const next=Number(event.target.value); if(Number.isInteger(next)&&next>=1&&next!==saved.value) saved.save(next,()=>send('/api/agent-settings',{company,agent:agent.id,setting:entry.key,value:next})).then(done); }}/>
    :<p className="ro-text">{String(saved.value)}</p>}
   <FieldSaving on={saved.saving}/>
   {key==='max_concurrent_children'&&<span className="set-hint">{t('settingsSubagentsAtOnce',String(entry.default??10))}</span>}
  </div>)}
  {effort&&<div className="set-field"><label className="set-label" htmlFor={`mdl-sub-${agent.id}-effort`}>{t(effort.label)}</label>
   {owner?<select className="set-input" id={`mdl-sub-${agent.id}-effort`} value={level.value} aria-busy={level.saving||undefined} onChange={event=>{ const next=event.target.value; level.save(next,()=>send('/api/agent-settings',{company,agent:agent.id,setting:'delegation.reasoning_effort',value:next})).then(done); }}>
    {(effort.choices??['']).map(choice=><option key={choice||'inherit'} value={choice}>{t(effortLabel(choice))}</option>)}
   </select>:<p className="ro-text">{t(effortLabel(level.value))}</p>}
   <FieldSaving on={level.saving}/>
  </div>}
  {error&&<p className="set-err" role="alert">{t(reasonKey(error))}</p>}
 </div>;
}
