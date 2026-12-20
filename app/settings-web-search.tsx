'use client';
import { useI18n } from '@/lib/i18n-client';
import { send } from './settings-saved';
import { useSettingsPart } from './settings-part-read';
import { AppliedLines, useCompanyApply } from './company-apply';

// Settings › Tools' "Web search uses" (#3707, the Tools and safety slice; design-reference-layout/app/settings-engine.js):
// what every Agent searches the web with, applied to every Agent at once and never stored (lib/web-search.mjs). The
// backends are the ones the Engine says the Company can search with now, by its own row names, so one appears here once
// its key is given in the group below; a backend the Agents hold that is no longer offered stays named in the line.
type Option={key:string,name:string};
type WebSearchData={options:Option[],agents:{id:string,name:string,value:string|null}[],readAt:number};
const good=(data:WebSearchData)=>Array.isArray(data?.options)&&Array.isArray(data?.agents);
type Held={key:string|null};
const heldKey=(company:string,agent:string)=>`web-search:${company}:${agent}`;

export function WebSearchUses({company,asked}:{company:string,asked:number}) {
 const {t}=useI18n();
 const read=useSettingsPart<WebSearchData>(`/api/web-search?${new URLSearchParams({company})}`,asked,good);
 // An answer not in the route's shape (one the read kept while a new one failed) is an unread part, never drawn.
 const data=read.data&&good(read.data)?read.data:undefined;
 if(!data&&read.state==='reading') return <p className="set-hint" id="ws-reading">{t('webSearchReading')}</p>;
 if(!data) return <p className="set-hint" id="ws-unread">{t('webSearchUnreadNow')}</p>;
 return <Picker company={company} data={data}/>;
}

function Picker({company,data}:{company:string,data:WebSearchData}) {
 const {t}=useI18n();
 const options=data.options;
 const apply=useCompanyApply<Held>({agents:data.agents,readAt:data.readAt,applied:t('webSearchApplied'),initial:options[0]?.key??null,writable:value=>value!==null,
  entries:data.agents.map(agent=>({key:heldKey(company,agent.id),server:agent.value===null?null:{key:agent.value}})),valueOf:held=>held.key,heldFor:key=>({key}),
  request:(value,undo)=>send('/api/web-search',{company,value,...(undo?{undo}:{})})});
 const nameOf=(key:string|null)=>key===null?t('webSearchNone'):<bdi>{options.find(option=>option.key===key)?.name??key}</bdi>;
 const offered=options.some(option=>option.key===apply.value);
 return <div className="ws-pick" id="ws">
  {options.length?<div className="set-field">
   <label className="set-label" htmlFor="ws-uses">{t('webSearchUses')}</label>
   <select className="set-input" id="ws-uses" value={apply.value??''} disabled={apply.applying} aria-busy={apply.applying||undefined} aria-describedby="ws-hint"
    onChange={event=>apply.pick(event.target.value)}>
    {!offered&&apply.value&&<option value={apply.value} disabled>{t('webSearchOther',apply.value)}</option>}
    {options.map(option=><option key={option.key} value={option.key}>{option.name}</option>)}
   </select>
  </div>:<p className="set-hint" id="ws-none">{t('webSearchNone')}</p>}
  <p className="set-hint" id="ws-hint">{t('webSearchHint')}</p>
  <AppliedLines apply={apply} id="ws" owner ownerOnly="" nameOf={nameOf}
   words={{differKey:'webSearchDiffer',unread:t('webSearchUnread','{0}'),missing:t('webSearchMissing','{0}'),
    error:code=>t(code==='webSearchNotAllowed'?'webSearchOwnerOnly':code==='webSearchNotEnabled'?'webSearchNotEnabled':'webSearchError')}}/>
 </div>;
}
