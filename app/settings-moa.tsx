'use client';
import { useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { moaPreset, mostAdvisers } from '@/lib/moa-line.mjs';
import { send } from './settings-saved';
import { useSettingsPart } from './settings-part-read';
import { AppliedLines, useCompanyApply } from './company-apply';
import { SettingRow } from './settings-models-rows';
import type { ModelOption } from './settings-models';
import { useFocusNext, whileSaving } from './while-saving';
import { TryAgain } from './try-again';

// Settings › Models' "Mixture of Agents" (#3707, the Models slice): the models every Agent asks for a hard question and
// the one that combines their answers, applied to every Agent at once and never stored (lib/moa-preset.mjs). An
// Administrator picks each adviser and the combiner from the models the Company's Providers offer (the Default model's
// choices), and applies the whole preset with one button; a model the Agents hold that is no longer offered stays named.
// Every other Role reads that an Administrator sets it.
type MoaData={agents:{id:string,name:string,value:string|null}[],readAt:number};
const good=(data:MoaData)=>Array.isArray(data?.agents);
type Held={line:string|null};
const pairOf=(option:ModelOption)=>`${option.provider}/${option.model}`;
// A model as a person reads it: its own name, never the provider/model id.
const nameOf=(pair:string)=>{ const at=pair.indexOf('/'); return at>=0?pair.slice(at+1):pair; };

export function MixtureOfAgents({company,owner,options,asked}:{company:string,owner:boolean,options:ModelOption[]|null,asked:number}) {
 const {t}=useI18n();
 const read=useSettingsPart<MoaData>(owner?`/api/moa?${new URLSearchParams({company})}`:null,asked,good);
 if(!owner) return <SettingRow id="md-moa" title={t('moaTitle')} value={t('moaOwnerOnly')}><p className="set-hint">{t('moaHint')}</p></SettingRow>;
 const data=read.data&&good(read.data)?read.data:undefined;
 if(!data) return <SettingRow id="md-moa" title={t('moaTitle')} value={t(read.state==='reading'?'moaReading':'moaUnreadNow')}><p className="set-hint"><span>{t('moaHint')}</span>{read.state!=='reading'&&<> <TryAgain again={read.again} asking={read.asking}/></>}</p></SettingRow>;
 return <Preset company={company} data={data} options={options}/>;
}

function Preset({company,data,options}:{company:string,data:MoaData,options:ModelOption[]|null}) {
 const {t}=useI18n();
 const apply=useCompanyApply<Held>({agents:data.agents,readAt:data.readAt,applied:t('moaApplied'),writable:value=>value!==null,
  entries:data.agents.map(agent=>({key:`moa:${company}:${agent.id}`,server:agent.value===null?null:{line:agent.value}})),valueOf:held=>held.line,heldFor:line=>({line}),
  request:(value,undo)=>send('/api/moa',{company,value,...(undo?{undo}:{})})});
 const held=moaPreset(apply.value);
 const heldPairs={advisers:held?held.advisers.map(one=>`${one.provider}/${one.model}`):[],aggregator:held?`${held.aggregator.provider}/${held.aggregator.model}`:''};
 const [draft,setDraft]=useState<{advisers:string[],aggregator:string}|null>(null);
 // A button that adds or removes an adviser, or goes with it, hands the keyboard to an adviser's choice (#3518).
 const focusNext=useFocusNext();
 const now=draft??heldPairs;
 const offered=(options??[]).map(pairOf);
 const choices=(current:string)=>current&&!offered.includes(current)?[current,...offered]:offered;
 const twice=new Set(now.advisers).size!==now.advisers.length;
 const line=!twice&&now.advisers.length&&now.advisers.every(Boolean)&&now.aggregator?`${now.advisers.join(' + ')} → ${now.aggregator}`:null;
 const valid=line!==null&&moaPreset(line)!==null;
 const value=held?(held.advisers.length===1?t('moaValueOne',nameOf(heldPairs.aggregator)):t('moaValue',String(held.advisers.length),nameOf(heldPairs.aggregator))):t('moaNone');
 const edit=(next:{advisers:string[],aggregator:string})=>setDraft(next);
 const select=(id:string,label:string,current:string,change:(pair:string)=>void)=><select className="set-input" id={id} aria-label={label} dir="ltr" value={current} {...whileSaving(apply.applying)}
  onChange={event=>{ if(!apply.applying) change(event.target.value); }}>
  {!current&&<option value="" disabled>{t('moaPickModel')}</option>}
  {choices(current).map(pair=><option key={pair} value={pair}>{offered.includes(pair)?nameOf(pair):t('moaNotOffered',nameOf(pair))}</option>)}
 </select>;
 return <SettingRow id="md-moa" title={t('moaTitle')} value={<bdi>{value}</bdi>} saved={apply.saved}>
  <p className="set-hint">{t('moaHint')}</p>
  {options!==null&&!options.length?<div className="panel-card"><p className="panel-empty">{t('moaNoModels')}</p></div>:<div className="moa-edit" role="group" aria-labelledby="md-moa-head">
   <ol className="moa-advisers">{now.advisers.map((pair,at)=><li key={at} className="moa-adviser">
    {select(`md-moa-adviser-${at}`,t('moaAdviser',String(at+1)),pair,next=>edit({...now,advisers:now.advisers.map((one,index)=>index===at?next:one)}))}
    {now.advisers.length>1&&<button type="button" className="btn btn--secondary btn--sm" {...whileSaving(apply.applying)} onClick={()=>{ if(apply.applying) return; focusNext(()=>document.getElementById(`md-moa-adviser-${Math.max(0,at-1)}`)); edit({...now,advisers:now.advisers.filter((_,index)=>index!==at)}); }}>{t('moaRemoveAdviser',String(at+1))}</button>}
   </li>)}</ol>
   {now.advisers.length<mostAdvisers&&<button type="button" className="btn btn--secondary btn--sm" {...whileSaving(apply.applying)} onClick={()=>{ if(apply.applying) return; focusNext(()=>document.getElementById(`md-moa-adviser-${now.advisers.length}`)); edit({...now,advisers:[...now.advisers,'']}); }}>{t('moaAddAdviser')}</button>}
   <div className="set-field"><label className="set-label" htmlFor="md-moa-combiner">{t('moaCombiner')}</label>
    {select('md-moa-combiner',t('moaCombiner'),now.aggregator,next=>edit({...now,aggregator:next}))}</div>
   {twice&&<p className="set-err" role="alert" id="md-moa-twice">{t('moaTwice')}</p>}
   <button type="button" className="btn btn--primary btn--sm" disabled={!apply.applying&&(!valid||line===apply.value&&!apply.uneven)} {...whileSaving(apply.applying)} aria-busy={apply.applying||undefined}
    onClick={()=>{ if(line&&!apply.applying) void apply.choose(line,{restore:apply.restorable}).then(done=>{ if(done) setDraft(null); }); }}>{t('moaSave')}</button>
  </div>}
  <AppliedLines apply={apply} id="md-moa" owner ownerOnly={t('moaOwnerOnly')} nameOf={pair=>pair===null?t('moaNone'):<bdi dir="ltr">{pair.split(' → ').map(part=>part.split(' + ').map(nameOf).join(' + ')).join(' → ')}</bdi>}
   words={{differKey:'moaDiffer',unread:t('moaUnread','{0}'),error:code=>t(code==='moaNotAllowed'?'moaOwnerOnly':code==='moaNotEnabled'?'moaNotEnabled':'moaError')}}/>
 </SettingRow>;
}
