'use client';
import { useState, type KeyboardEvent } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { effortDefault, effortHintKey, effortLabelKey } from '@/lib/engine-effort.mjs';
import { toast } from './toast';
import { Advanced } from './settings-info';
import { Label } from './settings-overlay-parts';
import { AppTile } from '@/components/app-tile';
import { markOf, modelMarkOf } from '@/lib/app-mark.mjs';
import { savedToast, send, useSave, useSaved, type Answer } from './settings-saved';
import { ApplyBar, useCompanyApply } from './company-apply';
import { sideJobName } from '@/lib/side-job-names.mjs';
import { partUrl, useSettingsPart } from './settings-part-read';
import { goodInShape } from '@/lib/settings-part-good.mjs';

// The "Subscription and models" section's defaults and speech-to-text (#29; its Providers are settings-providers.tsx) and an Agent's "Thinks with" rows: the Engine's model options for the
// Company's space and for each Agent's own profile, the model written to that profile and read back, and its sub-agent
// settings. A model is provider/model as the Engine lists and takes it. No control here carries a key, and
// a key the Owner types goes straight to the route that hands it to the Engine and is then cleared from the page.

export type ModelOption={provider:string,providerName:string,model:string};
// One way the Company can make images (#1131), as the Engine's image backend route names it; `chatgpt` is the Engine's
// own `openai_codex` marker for the backend that runs on a ChatGPT sign-in, and the only row gtmworks names in words.
export type ImageOption={name:string,chatgpt:boolean};
type ModelSetting={key:string,type:'string'|'number'|'boolean'|'select',choices:string[]|null,default:unknown,value:unknown,limits:{min?:number,max?:number,integer?:boolean}|null,label:string};
// `options`: the choices its own profile lists, read on its own page or by its picker (#2997); null when they could not be read.
export type AgentModels={id:string,name:string,own:boolean,choosable:boolean,model:string|null,options?:ModelOption[]|null,effort:string|null,settings:ModelSetting[],fallback?:{model:string|null}|null,image?:{name:string|null}|null,sideJobs?:Record<string,string|null>|null};
// One of Hermes's side jobs (#1262), as the Engine's description names it: its key and its name in the Engine's words.
export type SideJob={job:string,name:string};
// The Default's choices are null when they could not be read (#3020): the pickers that offer them say so, and every fact
// each profile holds is drawn as read.
export type ModelsData={default:{options:ModelOption[]|null},agents:AgentModels[],images?:{options:ImageOption[]}|null,sideJobs?:{jobs:SideJob[]}|null};
import type { Named } from './settings-providers';

const modelOf=(option:ModelOption)=>`${option.provider}/${option.model}`;
// A picker whose choices could not be read says so in its place (#3020); what each Agent holds is still drawn above it.
function ChoicesUnread() { const {t}=useI18n(); return <div className="panel-card"><p className="panel-empty md-choices-unread">{t('settingsModelsUnread')}</p></div>; }
// A provider's logo, or its first letter where it has none (#424). A key row names it (label); a model choice already
// says its provider in words, so there it has no label and stays out of the radio's name.
const ProviderLogo=({provider,name,label}:{provider:string,name:string,label?:string})=><AppTile app={{key:provider,mark:markOf(name)}} label={label}/>;
// The arrow keys move through a list of model choices as the reference's other radio groups do: down or right forward in
// English, down or left forward in Arabic; the first and last stop the arrow, and a group with no choice marked starts
// from the focused row. Moving selects, as the effort control does (#179).
function moveChoice(event:KeyboardEvent<HTMLButtonElement>,rtl:boolean) {
 const key=event.key;
 if(key!=='ArrowLeft'&&key!=='ArrowRight'&&key!=='ArrowUp'&&key!=='ArrowDown') return null;
 event.preventDefault();
 return key==='ArrowDown'?1:key==='ArrowUp'?-1:(key==='ArrowLeft')===rtl?1:-1;
}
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
// back: the field starts empty and is cleared after it is sent. Provider names are their own brands, in either language.
// Every provider whose key the Engine holds says so, and the Owner switches back to it with no new key (#862); removing
// one takes only its key, except Groq's, which its models share.
export type SpeechData={provider:string|null,keys:string[]|null,missing:Named[]|null};
// A shared key is also the provider's model key (Groq's), which only Model provider keys removes.
const speechRows=[['deepgram','Deepgram Nova-3','settingsSpeechDeepgram',false],['elevenlabs','ElevenLabs','',false],['openai','OpenAI','',false],['groq','Groq','settingsSpeechGroq',true]] as const;
const sharedKey=(id:string)=>speechRows.some(([row,,,shared])=>row===id&&shared);
export function SpeechToText({company,owner,data,readAt}:{company:string,owner:boolean,data:SpeechData|null,readAt:number}) {
 const {t}=useI18n();
 // The provider in use and the Agents still waiting for it, as the save's answer read them back (#663).
 const saved=useSave<SpeechData>(`speech:${company}`,{provider:data?.provider??null,keys:data?.keys??null,missing:data?.missing??null},readAt);
 const [open,setOpen]=useState(''); const [value,setValue]=useState(''); const [invalid,setInvalid]=useState(false);
 // The provider whose row says "Saving": the one being set, or the one being removed.
 const [sending,setSending]=useState('');
 const [missed,setMissed]=useState<string[]>([]);
 // A set sends the key in the form, or with `useHeld` the key the Engine already holds.
 const act=async(provider:string,intent:'set'|'remove',{useHeld=false}={})=>{
  const withKey=!useHeld;
  if(intent==='set'&&withKey&&value.trim().length<8) { setInvalid(true); return; }
  // The key leaves the page as it is sent: the form closes and the row says "Saving" while the Engine takes it.
  const key=value.trim();
  setInvalid(false); setSending(provider);
  if(withKey) { setOpen(''); setValue(''); }
  const keys=saved.value.keys??[];
  const held=intent==='set'?[...new Set([...keys,provider])]:sharedKey(provider)?keys:keys.filter(id=>id!==provider);
  const using=intent==='set'?provider:saved.value.provider===provider?null:saved.value.provider;
  const answer=await saved.save({provider:using,keys:held,missing:saved.value.missing??[]},
   ()=>send('/api/speech-provider',{company,provider,intent,...(intent==='set'&&withKey?{value:key}:{})}),
   found=>({provider:typeof found.data?.provider==='string'?found.data.provider:null,keys:Array.isArray(found.data?.keys)?found.data.keys as string[]:null,
    missing:Array.isArray(found.data?.missing)?found.data.missing as Named[]:null}));
  // A failed key opens its form again, unless the Owner already opened another one, whose key stays with it.
  if(!answer.ok) { if(answer.newest&&intent==='set'&&withKey) setOpen(current=>current||provider); return; }
  // Agents a write did not reach are named, with no success toast, so the Owner tries again.
  const failed=Array.isArray(answer.data?.failed)?(answer.data.failed as Named[]).map(item=>item.name||t('settingsModelsAnAgent')):[];
  setMissed(failed);
  if(!failed.length&&answer.newest) toast(t(intent==='set'?'settingsModelsKeySaved':'settingsModelsKeyRemoved'));
 };
 const current=saved.value;
 const error=invalid?'speechInvalid':saved.error;
 const missing=!saved.saving&&current.provider&&current.missing?.length?current.missing.map(item=>item.name||t('settingsModelsAnAgent')):[];
 return <section className="dp-sec" aria-labelledby="md-h-stt" id="md-stt"><Label id="md-h-stt" info={t('settingsSpeechHint')}>{t('settingsSpeech')}</Label>
  {data&&current.missing?<div className="panel-card md-keys" aria-busy={saved.saving||undefined}>{speechRows.map(([id,label,note,shared])=>{ const on=current.provider===id; const held=!!current.keys?.includes(id); return <div className="md-key" key={id} id={`mdl-stt-row-${id}`}>
   <div className="panel-row"><ProviderLogo provider={id} name={label} label={label}/><span className="panel-row__text"><span className="panel-row__t"><bdi>{label}</bdi></span>
    {saved.saving&&sending===id?<span className="panel-row__d is-saving" id={`mdl-stt-${id}-state`} role="status">{t('settingsSaving')}</span>
     :<span className="panel-row__d" id={`mdl-stt-${id}-state`}>{on?t('settingsSpeechInUse'):held?t('settingsSpeechKeySaved'):note?t(note):''}</span>}</span>
    {owner&&held&&!on&&<button type="button" className="btn btn--primary btn--sm" aria-label={t('settingsSpeechUseLabel',label)} onClick={()=>act(id,'set',{useHeld:true})}>{t('settingsSpeechUse')}</button>}
    {owner&&(on||held&&!shared)&&<button type="button" className="btn btn--secondary btn--sm" aria-label={t('settingsModelsKeyRemoveLabel',label)} onClick={()=>act(id,'remove')}>{t('settingsModelsKeyRemove')}</button>}
    {owner&&<button type="button" className="link-btn" aria-expanded={open===id} aria-controls={`mdl-stt-${id}-form`} onClick={()=>{ setOpen(open===id?'':id); setValue(''); setInvalid(false); }}>{t(on||held?'settingsModelsKeyReplace':'settingsSpeechUse')}</button>}
   </div>
   {owner&&open===id&&<div className="sub-step" id={`mdl-stt-${id}-form`}>
    <label className="set-label" htmlFor={`mdl-stt-${id}-value`}>{t('settingsModelsKeyValue')}</label>
    <input className="set-input" id={`mdl-stt-${id}-value`} type="password" dir="ltr" autoComplete="new-password" spellCheck={false} value={value}
     onChange={event=>setValue(event.target.value)} onKeyDown={event=>{ if(event.key==='Enter') act(id,'set'); }}/>
    <div className="panel-form__row panel-form__row--end"><button type="button" className="btn btn--primary btn--sm" onClick={()=>act(id,'set')}>{t('settingsModelsKeySave')}</button></div>
   </div>}
  </div>; })}</div>
  :<div className="panel-card"><p className="panel-empty">{t(data?'settingsSpeechUnread':'settingsModelsKeyNoEngine')}</p></div>}
  {data&&current.missing&&!current.provider&&!saved.saving&&<p className="set-hint" id="mdl-stt-none">{t('settingsSpeechNone')}</p>}
  {error&&<p className="set-err" role="alert">{t(error==='speechNotAllowed'?'settingsSpeechOwnerOnly':'settingsModelsKeyError')}</p>}
  {missed.length>0&&<p className="set-err" role="alert">{t('settingsSpeechNotReached',missed.join(', '))}</p>}
  {!owner&&<p className="set-hint">{t('settingsSpeechOwnerOnly')}</p>}
  {owner&&missing.length>0&&<ul className="set-hint md-waiting">{missing.map((name,at)=><li key={at}>{t('settingsSpeechMissing')} <bdi>{name}</bdi></li>)}</ul>}
 </section>;
}

// A model choice as the Company sections draw it: its provider's logo, the model and the provider's name.
function ModelRows({idOf,options,value,disabled,pick,extra,none}:{idOf:(option:ModelOption|null)=>string,options:(ModelOption|null)[],value:string|null,disabled:boolean,
 pick:(value:string|null)=>void,extra?:ModelOption|null,none?:{title:string,hint:string}}) {
 const {t,language}=useI18n(); const rtl=language==='ar';
 const valueOf=(option:ModelOption|null)=>option?modelOf(option):null;
 const chosenIndex=options.findIndex(option=>valueOf(option)===value);
 const move=(event:KeyboardEvent<HTMLButtonElement>,index:number)=>{
  const step=moveChoice(event,rtl); if(step===null) return;
  const next=chosenIndex<0?index:Math.max(0,Math.min(options.length-1,chosenIndex+step));
  pick(valueOf(options[next]));
  document.getElementById(idOf(options[next]))?.focus();
 };
 return <>{options.map((option,index)=>{
  const choice=valueOf(option); const on=choice===value;
  const text=option
   ?<><ProviderLogo provider={option.provider} name={option.providerName}/><span className="panel-row__text"><span className="panel-row__t"><bdi>{option.model}</bdi></span>
     <span className="panel-row__d">{option===extra?t('settingsFallbackOff'):<bdi>{option.providerName}</bdi>}</span></span></>
   :<span className="panel-row__text"><span className="panel-row__t">{none?.title}</span><span className="panel-row__d">{none?.hint}</span></span>;
  return <button type="button" className="panel-row" role="radio" id={idOf(option)} key={choice??'none'} aria-checked={on} tabIndex={on||(chosenIndex<0&&index===0)?0:-1} disabled={disabled}
   onClick={()=>pick(choice)} onKeyDown={event=>move(event,index)}>{text}{on&&<span className="panel-row__meta" aria-hidden="true">✓</span>}</button>;
 })}</>;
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

// The Company's default model (#29, #938; GLOSSARY: Default model): applied to every Agent, never stored, and no Agent follows it.
// Each Agent's profile holds its own model, read from the Engine; the section says whether they all run on one, or how
// many run on another, and an Administrator picks one of the models the Company's shared space lists and applies it
// (app/company-apply.tsx). An Agent changed on its own page keeps its model until the next apply.
export function DefaultModel({company,owner,agents,options:listed,readAt}:{company:string,owner:boolean,agents:AgentModels[],options:ModelOption[]|null,readAt:number}) {
 const {t}=useI18n();
 const apply=useCompanyApply<HeldModel>({agents,readAt,applied:t('settingsDefaultApplied'),
  entries:agents.map(agent=>({key:agentModelKey(company,agent.id),server:{model:agent.model}})),valueOf:held=>held.model,heldFor:model=>({model}),
  request:value=>send('/api/agent-settings',{company,setting:'model',value})});
 const options=listed??[];
 const extra=unlisted(apply.value,options);
 const rows=[...options,...(extra?[extra]:[])];
 return <section className="dp-sec" aria-labelledby="md-h-default" id="md-default"><Label id="md-h-default" info={t('settingsModelsDefaultHint')}>{t('settingsModelsDefault')}</Label>
  <ApplyBar apply={apply} id="md-default" owner={owner} blocked={listed===null||!rows.length} ownerOnly={t('settingsModelsOwnerOnly')} nameOf={value=>modelName(value)??t('settingsModelsNoModel')} textOf={value=>value?modelText(value):''}
   words={{all:t('settingsDefaultAll','{0}'),differKey:'settingsDefaultDiffer',unread:t('settingsDefaultUnread','{0}'),confirm:t('settingsDefaultConfirm','{0}'),
    confirmOverKey:'settingsDefaultConfirmOver',error:code=>t(code==='settingModelNotEnabled'?'settingsModelsNotEnabled':code==='settingNotAllowed'?'settingsModelsOwnerOnly':'settingsDefaultError')}}>
   {listed===null?<ChoicesUnread/>:rows.length?<div className="panel-card" role="radiogroup" aria-labelledby="md-h-default" aria-busy={apply.applying||undefined}>
    <ModelRows idOf={option=>option?`mdl-def-${option.provider}-${option.model}`:'mdl-def-none'} options={rows} value={apply.value} disabled={apply.applying} pick={apply.pick} extra={extra}/></div>
    :<div className="panel-card"><p className="panel-empty">{t('settingsModelsNoChoice')}</p></div>}
  </ApplyBar>
 </section>;
}

// The Company's Fallback model (#622, #937; GLOSSARY: Fallback model): applied to every Agent, never stored
// (app/company-apply.tsx). An Administrator picks None (the default) or one of the default model's choices, the models
// some Provider has switched on. A value no Provider offers any more stays drawn, saying Agents cannot move to it.
type HeldFallback={model:string|null};
const fallbackKey=(company:string,agent:string)=>`fallback:${company}:${agent}`;
export function FallbackModel({company,owner,agents,options:listed,readAt}:{company:string,owner:boolean,agents:AgentModels[],options:ModelOption[]|null,readAt:number}) {
 const {t}=useI18n();
 const apply=useCompanyApply<HeldFallback>({agents,readAt,applied:t('settingsFallbackApplied'),
  entries:agents.map(agent=>({key:fallbackKey(company,agent.id),server:agent.fallback??null})),valueOf:held=>held.model,heldFor:model=>({model}),
  request:value=>send('/api/fallback-model',{company,value})});
 const options=listed??[];
 const extra=unlisted(apply.value,options);
 const rows:(ModelOption|null)[]=[null,...options,...(extra?[extra]:[])];
 return <section className="dp-sec" aria-labelledby="md-h-fallback" id="md-fallback"><Label id="md-h-fallback" info={t('settingsFallbackHint')}>{t('settingsFallback')}</Label>
  <ApplyBar apply={apply} id="md-fallback" owner={owner} blocked={listed===null} ownerOnly={t('settingsModelsOwnerOnly')} nameOf={value=>modelName(value)??t('settingsFallbackNone')} textOf={value=>value?modelText(value):t('settingsFallbackNone')}
   words={{all:t('settingsFallbackAll','{0}'),differKey:'settingsFallbackDiffer',unread:t('settingsFallbackUnread','{0}'),confirm:t('settingsFallbackConfirm','{0}'),
    confirmOverKey:'settingsFallbackConfirmOver',error:code=>t(code==='settingModelNotEnabled'?'settingsModelsNotEnabled':code==='fallbackNotAllowed'?'settingsModelsOwnerOnly':'settingsFallbackError')}}>
   {listed===null?<ChoicesUnread/>:<div className="panel-card" role="radiogroup" aria-labelledby="md-h-fallback" aria-busy={apply.applying||undefined}>
    <ModelRows idOf={option=>option?`mdl-fb-${option.provider}-${option.model}`:'mdl-fb-none'} options={rows} value={apply.value} disabled={apply.applying} pick={apply.pick} extra={extra}
     none={{title:t('settingsFallbackNone'),hint:t('settingsFallbackNoneHint')}}/></div>}
  </ApplyBar>
 </section>;
}

// The Company's image backend (#1131, spec #1126; vault decision 0099): what every Agent makes images with, applied to
// every Agent and never stored. The Engine's own image backend route says which rows the Company can use now, and the
// picker names the ChatGPT sign-in one in words; a Company with none says so and what would add one. A value the Engine
// does not offer any more stays drawn, saying Agents cannot make images with it.
type HeldImage={name:string|null};
const imageKey=(company:string,agent:string)=>`image:${company}:${agent}`;
export function ImagesMadeWith({company,owner,agents,options,readAt}:{company:string,owner:boolean,agents:AgentModels[],options:ImageOption[]|null,readAt:number}) {
 const {t,language}=useI18n(); const rtl=language==='ar';
 const rows0=options??[];
 const initial=rows0.find(option=>option.chatgpt)?.name??rows0[0]?.name??null;
 const apply=useCompanyApply<HeldImage>({agents,readAt,applied:t('settingsImagesApplied'),initial,
  entries:agents.map(agent=>({key:imageKey(company,agent.id),server:agent.image??null})),valueOf:held=>held.name,heldFor:name=>({name}),
  request:value=>send('/api/image-provider',{company,value})});
 const optionsOf=(value:string|null)=>rows0.find(option=>option.name===value)??null;
 const label=(value:string|null)=>value===null?t('settingsImagesNone'):optionsOf(value)?.chatgpt?t('settingsImagesChatgpt'):<bdi>{value}</bdi>;
 const text=(value:string|null)=>value===null?t('settingsImagesNone'):optionsOf(value)?.chatgpt?t('settingsImagesChatgpt'):value;
 // Only the rows the Engine offers now are selectable; a value the Agents hold that is no longer offered stays in the
 // status line (and the apply waits for a row that can run), never as a checked choice the Engine would refuse.
 const rows=rows0;
 const chosen=rows.findIndex(option=>option.name===apply.value);
 // A value the Agents hold that the Engine no longer offers is named in the line and the hint, and nothing is written
 // until a ready row is picked.
 const heldUnavailable=typeof apply.common==='string'&&!optionsOf(apply.common)?apply.common:null;
 const move=(event:KeyboardEvent<HTMLButtonElement>,index:number)=>{
  const step=moveChoice(event,rtl); if(step===null) return;
  const next=chosen<0?index:Math.max(0,Math.min(rows.length-1,chosen+step));
  apply.pick(rows[next].name);
  document.getElementById(`mdl-img-${next}`)?.focus();
 };
 return <section className="dp-sec" aria-labelledby="md-h-images" id="md-images"><Label id="md-h-images" info={t('settingsImagesHint')}>{t('settingsImages')}</Label>
  {heldUnavailable&&<p className="set-hint">{t('settingsImagesUnavailableNow',heldUnavailable)}</p>}
  {options===null
   ?<div className="panel-card"><p className="panel-empty">{t('settingsImagesUnreadNow')}</p></div>
   :options.length===0
   ?<div className="panel-card"><p className="panel-empty">{t('settingsImagesNoBackend')}</p></div>
   :<ApplyBar apply={apply} id="md-images" owner={owner} blocked={!optionsOf(apply.value)} ownerOnly={t('settingsImagesOwnerOnly')} nameOf={label} textOf={text}
     words={{all:t('settingsImagesAll','{0}'),differKey:'settingsImagesDiffer',unread:t('settingsImagesUnread','{0}'),confirm:t('settingsImagesConfirm','{0}'),
      confirmOverKey:'settingsImagesConfirmOver',error:code=>t(code==='imageNotAllowed'?'settingsImagesOwnerOnly':code==='imageNotEnabled'?'settingsImagesNotEnabled':'settingsImagesError'),
      missing:t('settingsImagesMissing','{0}')}}>
     <div className="panel-card" role="radiogroup" aria-labelledby="md-h-images" aria-busy={apply.applying||undefined}>
      {rows.map((option,index)=>{ const on=option.name===apply.value; return <button type="button" className="panel-row" role="radio" id={`mdl-img-${index}`} key={option.name}
       aria-checked={on} tabIndex={on||(chosen<0&&index===0)?0:-1} disabled={apply.applying} onClick={()=>apply.pick(option.name)} onKeyDown={event=>move(event,index)}>
       <span className="panel-row__text"><span className="panel-row__t">{option.chatgpt?t('settingsImagesChatgpt'):<bdi>{option.name}</bdi>}</span></span>
       {on&&<span className="panel-row__meta" aria-hidden="true">✓</span>}</button>; })}
     </div>
    </ApplyBar>}
 </section>;
}

// The models of Hermes's side jobs (#1262, spec #1126; vault decisions 0099 and 0101): a Conversation's title, a summary,
// reading a picture and the others the Engine has. The jobs are the ones the Engine's own description publishes, named in
// its words (lib/side-jobs.mjs), so one a later Hermes adds shows with no change. Each is applied to every Agent and never
// stored (app/company-apply.tsx): an Administrator picks one of the models the Company can use, as the default model's
// choices, or leaves it to the Engine, which runs it on the Agent's own model. A side job nobody picks is never written.
// The look has no approved design: each job is a row of the section's card with its own picker and apply.
type HeldSideJob={model:string|null};
const sideJobKey=(company:string,agent:string,job:string)=>`side-job:${company}:${agent}:${job}`;
export function SideJobs({company,owner,agents,jobs,options,readAt}:{company:string,owner:boolean,agents:AgentModels[],jobs:SideJob[]|null,options:ModelOption[]|null,readAt:number}) {
 const {t}=useI18n();
 return <section className="dp-sec" aria-labelledby="md-h-jobs" id="md-jobs"><Label id="md-h-jobs" info={t('settingsSideJobsHint')}>{t('settingsSideJobs')}</Label>
  {jobs===null?<div className="panel-card"><p className="panel-empty">{t('settingsSideJobsUnreadAll')}</p></div>
   :!jobs.length?<div className="panel-card"><p className="panel-empty">{t('settingsSideJobsNone')}</p></div>
   :<div className="panel-card md-jobs">{jobs.map(job=><SideJobRow key={job.job} company={company} owner={owner} agents={agents} job={job} options={options} readAt={readAt}/>)}</div>}
  {!owner&&<p className="set-hint">{t('settingsSideJobsOwnerOnly')}</p>}
 </section>;
}
function SideJobRow({company,owner,agents,job:listed,options:choices,readAt}:{company:string,owner:boolean,agents:AgentModels[],job:SideJob,options:ModelOption[]|null,readAt:number}) {
 const {t}=useI18n();
 // Named in words by what it does (#2700), never by the Engine's key.
 const job={job:listed.job,name:sideJobName(t,listed)};
 const apply=useCompanyApply<HeldSideJob>({agents,readAt,applied:t('settingsSideJobsApplied',job.name),
  entries:agents.map(agent=>({key:sideJobKey(company,agent.id,job.job),server:agent.sideJobs?{model:agent.sideJobs[job.job]??null}:null})),
  valueOf:held=>held.model,heldFor:model=>({model}),request:value=>send('/api/agent-settings',{company,sideJob:job.job,value})});
 const options=choices??[];
 const extra=unlisted(apply.value,options);
 const rows=[...options,...(extra?[extra]:[])];
 const id=`md-job-${job.job}`;
 const engine=t('settingsSideJobsEngine');
 // In a sentence the Engine's choice reads as a value ("Every agent: the Engine's choice."); the picker's row says it chooses.
 const choice=t('settingsSideJobsEngineChoice');
 return <div className="md-job" id={id} role="group" aria-labelledby={`${id}-name`}>
  <p className="panel-row__t" id={`${id}-name`}><bdi>{job.name}</bdi></p>
  <ApplyBar apply={apply} id={id} owner={owner} blocked={choices===null} ownerOnly="" nameOf={value=>modelName(value)??choice} textOf={value=>value?modelText(value):choice}
   words={{all:t('settingsSideJobsAll','{0}'),differKey:'settingsSideJobsDiffer',unread:t('settingsSideJobsUnread','{0}'),confirm:t('settingsSideJobsConfirm','{0}',job.name),
    confirmOverKey:'settingsSideJobsConfirmOver',error:code=>t(code==='settingModelNotEnabled'?'settingsModelsNotEnabled':code==='settingNotAllowed'?'settingsSideJobsOwnerOnly':code==='settingUnknown'?'settingsSideJobsGone':'settingsSideJobsError')}}>
   {choices===null?<p className="panel-empty md-choices-unread">{t('settingsModelsUnread')}</p>:<label className="set-field"><span className="set-label">{t('settingsSideJobsModelField',job.name)}</span>
    <select className="set-input" id={`${id}-model`} value={apply.value??''} disabled={apply.applying} aria-busy={apply.applying||undefined}
     onChange={event=>apply.pick(event.target.value||null)}>
     <option value="">{engine}</option>
     {rows.map(option=><option key={modelOf(option)} value={modelOf(option)}>{option===extra?option.model:`${option.model} · ${option.providerName}`}</option>)}
    </select></label>}
  </ApplyBar>
 </div>;
}

// One Agent's Fallback model, as its profile holds it (#937): a fact on its page, for every Role. Only the Company's
// apply changes it, so it has no control here; a value the apply wrote since the page was read is held.
export function AgentFallbackModel({company,agent,fallback,readAt}:{company:string,agent:string,fallback:{model:string|null}|null,readAt:number}) {
 const {t}=useI18n();
 const held=useSaved<HeldFallback|null>(fallbackKey(company,agent),fallback,readAt);
 return <ul className="panel-card"><li className="panel-row"><span className="panel-row__text"><span className="panel-row__t">{t('settingsFallback')}</span>
  <span className="panel-row__d ro-val" id="set-fallback-val">{held?held.model?modelName(held.model):t('settingsFallbackNone'):t('settingsAgentFallbackUnread')}</span>
  <span className="panel-row__d">{t('settingsAgentFallbackHint')}</span></span></li></ul>;
}

// The thinking level every new Agent starts with (#179): the Engine has no setting that gives a new profile a level, so a
// new profile has none and reads as the reference's Medium. The reference's read-only form for every Role: the level and
// its line, with nothing to change (design-reference/app.js 7362-7366).
export function DefaultEffort() {
 const {t}=useI18n();
 const hint=effortHintKey(effortDefault);
 return <section className="dp-sec" aria-labelledby="md-h-eff"><h4 className="dp-label" id="md-h-eff"><span>{t('settingsModelsEffort')}</span></h4>
  <div className="panel-card set-card"><div className="set-field">
   <p className="ro-text" id="mdl-eff">{t(effortLabelKey(effortDefault))}</p>
   {hint&&<span className="set-hint" aria-live="polite">{t(hint)}</span>}
  </div></div></section>;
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
 const {t,language}=useI18n(); const rtl=language==='ar';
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
  const step=moveChoice(event,rtl); if(step===null) return;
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
export function EachAgent({company,owner,models,readAt,asked=0}:{company:string,owner:boolean,models:ModelsData,readAt:number,asked?:number}) {
 const {t}=useI18n();
 return <section className="dp-sec" aria-labelledby="md-h-each"><Label id="md-h-each" info={t('settingsModelsEachHint')}>{t('settingsModelsEach')}</Label>
  <div className="panel-card md-agents">{models.agents.map(agent=><AgentRow key={agent.id} company={company} owner={owner} agent={agent} readAt={readAt} asked={asked}/>)}</div>
  {!owner&&<p className="set-hint">{t('settingsModelsOwnerOnly')}</p>}
 </section>;
}

type OwnChoices={models:{agents:AgentModels[]}|null};
// The choices an Agent's own profile lists (#2997): given when read with the Agent (its own page), else read by its picker
// once the Owner reaches for it (the pointer over its row, or the focus in it, its Advanced opened so), with the one
// Agent's part its page reads (`agentModel`). The Company's first read asks none of them: each is the Engine's own work.
// undefined while not read yet, null when unread.
function useOwnChoices(company:string,agent:AgentModels,asked:number,wanted:boolean):ModelOption[]|null|undefined {
 const given=agent.options!==undefined;
 const read=useSettingsPart<OwnChoices>(wanted&&!given?partUrl(company,'agentModel',{agent:agent.id}):null,asked,data=>goodInShape('agentModel',data));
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
