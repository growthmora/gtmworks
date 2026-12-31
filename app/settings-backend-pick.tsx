'use client';
import { useI18n } from '@/lib/i18n-client';
import { send } from './settings-saved';
import { partUrl, useSettingsPart } from './settings-part-read';
import { goodInShape } from '@/lib/settings-part-good.mjs';
import { AppliedLines, ApplyAgain, useCompanyApply } from './company-apply';
import { whileSaving } from './while-saving';
import { TryAgain } from './try-again';

// One of the Engine's own backends, picked on Settings › Tools for every Agent at once and never stored (#3707): what the
// Agents search the web with (lib/web-search.mjs) and what they make videos with (lib/video-provider.mjs). The part reads
// the backends the Engine says the Company can use now, by its own row names, and what each Agent's profile holds; a pick
// is applied through its route. An Agent for whom nothing was picked holds none (a fresh profile makes videos with nothing),
// which is said as it is and never drawn as the first backend, so that one can be picked too. A backend the Agents hold that is no longer offered stays named in the line.
// `words` is the message prefix of the picker's words and of the route's error codes (`<words>NotAllowed`, …).
type Option={key:string,name:string};
type PickData={options:Option[],agents:{id:string,name:string,value:string|null,unread?:boolean}[],readAt:number};
type Held={key:string|null};

export function BackendPick({company,asked,part,route,id,words}:{company:string,asked:number,part:'webSearch'|'videoBackend',route:string,id:string,words:string}) {
 const {t}=useI18n();
 const good=(data:PickData)=>goodInShape(part,data);
 const read=useSettingsPart<PickData>(partUrl(company,part),asked,good);
 // An answer not in the route's shape (one the read kept while a new one failed) is an unread part, never drawn.
 const data=read.data&&good(read.data)?read.data:undefined;
 if(!data&&read.state==='reading') return <div className="ws-pick" aria-busy="true">
  {/* The field in its place while it is read, so the keys under it do not move when it comes. */}
  <div className="set-field"><label className="set-label" htmlFor={`${id}-reading`}>{t(`${words}Uses`)}</label>
   <select className="set-input" id={`${id}-reading`} disabled><option>{t(`${words}Reading`)}</option></select></div>
 </div>;
 if(!data) return <p className="set-hint" id={`${id}-unread`}><span>{t(`${words}UnreadNow`)}</span> <TryAgain again={read.again} asking={read.asking}/></p>;
 return <Picker company={company} data={data} route={route} id={id} words={words}/>;
}

function Picker({company,data,route,id,words}:{company:string,data:PickData,route:string,id:string,words:string}) {
 const {t}=useI18n();
 const options=data.options;
 const heldKey=(agent:string)=>`${id}:${company}:${agent}`;
 const apply=useCompanyApply<Held>({agents:data.agents,readAt:data.readAt,applied:t(`${words}Applied`),writable:value=>value!==null,
  entries:data.agents.map(agent=>({key:heldKey(agent.id),server:agent.unread?null:{key:agent.value}})),valueOf:held=>held.key,heldFor:key=>({key}),
  request:(value,undo)=>send(route,{company,value,...(undo?{undo}:{})})});
 const nameOf=(key:string|null)=>key===null?t(`${words}Unset`):<bdi>{options.find(option=>option.key===key)?.name??key}</bdi>;
 const offered=options.some(option=>option.key===apply.value);
 return <div className="ws-pick" id={id}>
  {options.length?<div className="set-field">
   <label className="set-label" htmlFor={`${id}-uses`}>{t(`${words}Uses`)}</label>
   <select className="set-input" id={`${id}-uses`} value={apply.value??''} {...whileSaving(apply.applying)} aria-busy={apply.applying||undefined}
    onChange={event=>apply.pick(event.target.value)}>
    {apply.value===null&&<option value="" disabled>{apply.common===undefined?'—':t(`${words}Unset`)}</option>}
    {!offered&&apply.value&&<option value={apply.value} disabled>{t(`${words}Other`,apply.value)}</option>}
    {options.map(option=><option key={option.key} value={option.key}>{option.name}</option>)}
   </select>
  </div>:<p className="set-hint" id={`${id}-none`}>{t(`${words}None`)}</p>}
  {words==='videoBackend'&&<p className="set-hint" id={`${id}-hint`}>{t(`${words}Hint`)}</p>}
  <AppliedLines apply={apply} id={id} owner ownerOnly="" nameOf={nameOf}
   words={{differKey:`${words}Differ`,unread:t(`${words}Unread`,'{0}'),missing:t(`${words}Missing`,'{0}'),
    error:code=>t(code===`${words}NotAllowed`?`${words}OwnerOnly`:code===`${words}NotEnabled`?`${words}NotEnabled`:`${words}Error`)}}/>
  {options.length>0&&offered&&<ApplyAgain apply={apply}/>}
 </div>;
}
