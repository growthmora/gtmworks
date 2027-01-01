'use client';
import { useI18n } from '@/lib/i18n-client';
import { counted } from '@/lib/i18n.mjs';
import type { CompanyArchive as ArchiveRead } from '@/lib/agent-archive.mjs';
import { goodInShape } from '@/lib/settings-part-good.mjs';
import { FactRow, Label } from './settings-page-parts';
import { partUrl, useSettingsPart, firstReading, PartReading } from './settings-part-read';
import { ApplyAgain, useCompanyApply } from './company-apply';
import { send } from './settings-saved';
import { whileSaving } from './while-saving';
import { TryAgain } from './try-again';

// The Company's auto-archive (#3912): one choice for every Agent, in the approved Company layout's field look. Every
// Member who opens Company reads it; an Administrator alone changes it (the route checks the Role again). Saving writes
// sessions.auto_archive, sessions.auto_archive_days (0.5 for 12 hours) and sessions.min_interval_hours (1) into every
// Agent's profile at once and logs the existing archive row for each Agent it changed; gtmworks stores no copy.
const choices=[['off','settingsCompanyArchiveOff'],['0.5','settingsCompanyArchive12h'],['1','settingsCompanyArchive1d'],
 ['3','settingsCompanyArchive3d'],['7','settingsCompanyArchive7d'],['30','settingsCompanyArchive30d']] as const;
const heldKey=(company:string,agent:string)=>`company-archive:${company}:${agent}`;
type Held={value:string|null};

function CompanyArchiveControl({company,owner,agents,readAt}:{company:string,owner:boolean,agents:{agent:string,name:string,value:string|null}[],readAt:number}) {
 const {t}=useI18n();
 const rows=agents.map(agent=>({id:agent.agent,name:agent.name,value:agent.value}));
 const apply=useCompanyApply<Held>({agents:rows,readAt,initial:'off',applied:t('settingsCompanyArchiveApplied'),writable:()=>false,
  entries:rows.map(row=>({key:heldKey(company,row.id),server:row.value===null?null:{value:row.value}})),
  valueOf:held=>held.value,heldFor:value=>({value}),
  request:value=>send('/api/agent-settings',{company,setting:'archive',value})});
 const chosen=apply.value??'off';
 const extra=choices.some(([value])=>value===chosen)?null:chosen;
 const other=extra==='1'?'settingsCompanyArchiveOtherOne':'settingsCompanyArchiveOther';
 const shown=extra?t(other,extra):t(choices.find(([value])=>value===chosen)?.[1]??'settingsCompanyArchiveOff');
 // A Member who is not an Administrator reads the Company's value as a fact (#3986, ADR 0073): no disabled select that
 // looks like a choice they could make.
 if(!owner) return <div className="panel-card set-card">
  <FactRow id="co-archive" label={t('settingsCompanyArchiveLabel')} value={shown}/>
  {apply.differ>0&&<p className="set-hint" id="co-archive-differ" role="status">{t(...counted('settingsCompanyArchiveDiffer',apply.differ))}</p>}
  {apply.unread.length>0&&<p className="set-hint" id="co-archive-unread">{t('settingsCompanyArchiveUnreadAgents',apply.unread.join(', '))}</p>}
  <p className="set-hint" id="co-archive-readonly">{t('settingsCompanyArchiveReadOnly')}</p>
 </div>;
 return <div className="panel-card set-card"><div className="set-field">
  <label className="set-label" htmlFor="co-archive">{t('settingsCompanyArchiveLabel')}</label>
  <div className="vc-row">
   <select className="set-input" id="co-archive" value={chosen} {...whileSaving(apply.applying)} aria-busy={apply.applying||undefined}
    onChange={event=>{ if(event.target.value!==chosen) apply.pick(event.target.value); }}>
    {choices.map(([value,label])=><option key={value} value={value}>{t(label)}</option>)}
    {extra&&<option value={extra}>{t(other,extra)}</option>}
   </select>
   {apply.saved&&<span className="md-saved" id="co-archive-saved" role="status">{t('settingsSavedTick')}</span>}
  </div>
  {apply.differ>0&&<p className="set-hint" id="co-archive-differ" role="status">{t(...counted('settingsCompanyArchiveDiffer',apply.differ))}</p>}
  {apply.unread.length>0&&<p className="set-hint" id="co-archive-unread">{t('settingsCompanyArchiveUnreadAgents',apply.unread.join(', '))}</p>}
  {apply.error&&<p className="set-err" role="alert">{t(apply.error==='settingNotAllowed'?'settingsCompanyArchiveReadOnly':'settingsCompanyArchiveError')}</p>}
  {apply.missed.length>0&&<p className="set-err" role="alert" id="co-archive-missed">{t('settingsApplyNotWritten',apply.missed.join(', '))}</p>}
  {!extra&&<ApplyAgain apply={apply}/>}
 </div></div>;
}

export function CompanyArchive({company,owner,asked}:{company:string,owner:boolean,asked:number}) {
 const {t}=useI18n();
 const read=useSettingsPart<ArchiveRead|null>(partUrl(company,'companyArchive'),asked,data=>goodInShape('companyArchive',data));
 const archive=read.data?.state==='found'?read.data:null;
 return <section className="dp-sec" aria-labelledby="co-h-conversations"><Label id="co-h-conversations">{t('settingsCompanyArchiveTitle')}</Label>
  {firstReading(read)?<PartReading/>
   :!archive?<div className="panel-card"><p className="panel-empty" role="alert"><span>{t('settingsCompanyArchiveUnread')}</span> <TryAgain again={read.again} asking={read.asking}/></p></div>
   :<CompanyArchiveControl key={company} company={company} owner={owner} agents={archive.agents} readAt={read.readAt}/>}
 </section>;
}
