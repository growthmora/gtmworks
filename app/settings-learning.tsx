import type { i18n } from '@/lib/i18n.mjs';
import type { CompanyLearning } from '@/lib/company-learning.mjs';
import Link from '@/lib/link';
import { overlayHref } from '@/lib/settings-overlay.mjs';
import { Head, Label } from './settings-overlay-parts';
import { FocusReturn } from './settings-overlay-frame';
import { LearningModes } from './settings-lazy';
import { SettingsIcon } from './settings-icons';

// Settings › Learning (#28; design-reference: sovLearnHTML, lnRowHTML): the Company's mode and each Agent's, the Skills
// the Engine says each Agent learned on its own, and the two lists of what an Agent changes by itself and only with the
// Owner's OK. The Owner changes the mode; everyone who may open the section reads it. The rules an Agent was told and the
// Company's shared lessons left with the rule record (#929): an Agent keeps what it is told in its own memory, and what
// the whole team shares is written in Company knowledge.
// A learned Skill's row opens its own page (#181); it shows no restore, because the pinned Engine has no management route
// over its Skill ledger (the PR names the gap).
type T=ReturnType<typeof i18n>['t'];

// `reading`: the Engine's read is still on its way (#898), so each part the read fills says so instead of being unread.
export function LearningSection({t,slug,company,canManage,owner,data,readAt,reading=false}:{t:T,slug:string,company:string,canManage:boolean,owner:boolean,data:CompanyLearning|null,readAt:number,reading?:boolean}) {
 const found=data?.state==='found'?data:null;
 const agents=found?.agents??null;
 const learned=agents?.flatMap(agent=>(agent.learned??[]).map(skill=>({agent,skill})))??[];
 const total=learned.length;
 return <>
  <Head title={t('settingsLearning')} info={t('settingsLearningSub')}/>
  {!canManage&&<p className="ro-note"><SettingsIcon name="shield"/><span>{t('settingsRO')}</span></p>}
  {/* #1312: in "Asks first" the pinned Engine stages every note or Skill write in the profile's pending folder
      (v0.23.0 tools/write_approval.py), and a Run through its API is never asked inline. Its management listener has no
      route that lists or approves a staged write, so the section says the write is held and not saved, and draws no
      list or approve this version cannot read or send. */}
  <section className="dp-sec ln-sugg" aria-labelledby="ln-h-sug"><Label id="ln-h-sug" info={t('settingsLearnSuggestHint')}>{t('settingsLearnSuggestions')}</Label>
   <div className="panel-card"><p className="panel-empty">{t('settingsLearnSuggestNone')}</p></div></section>
  {/* The Company's mode and each Agent's are drawn on the page, so a saved mode is held there with no read (#663). Only
      the fields the modes need cross to the page, not each Agent's learned Skills. */}
  {reading?<div className="panel-card"><p className="panel-empty">{t('settingsPartReading')}</p></div>
   :<LearningModes company={company} owner={owner} readAt={readAt} agents={agents?.map(({id,name,own,shared,mode})=>({id,name,own,shared,mode}))??null}/>}
  <section className="dp-sec" aria-labelledby="ln-h-rec"><Label id="ln-h-rec">{t('settingsLearnRecent')}{total>0&&<> <span className="muted num">{total}</span></>}</Label>
   {!found?<div className="panel-card"><p className="panel-empty">{t(reading?'settingsPartReading':'settingsLearnUnread')}</p></div>
    :total===0?<div className="panel-card"><p className="panel-empty">{t('settingsLearnNone')}</p></div>
    :<ol className="panel-card ln-list">
     {learned.map(({agent,skill})=><li key={`${agent.id}:${skill.name}`} className="ln-row">
      <span className="ln-ic" aria-hidden="true"><SettingsIcon name="spark"/></span>
      <div className="ln-body"><p className="ln-t" dir="ltr">{skill.name}</p>
       <p className="ln-meta"><span>{t('settingsLearnKindSkill')}</span><span aria-hidden="true">·</span>
        <span className="ln-who"><bdi>{agent.name}</bdi></span><span aria-hidden="true">·</span>
        <span className="sk-learned"><SettingsIcon name="spark"/><span>{t('settingsSkillLearned')}</span></span></p>
       {skill.description&&<p className="panel-row__d" dir="auto">{skill.description}</p>}
       <div className="ln-acts"><Link className="link-btn" id={`ln-see-${agent.id}:${skill.name}`} href={overlayHref(slug,'learning',{agent:agent.id,skill:skill.name})}>{t('settingsSkillSeeSteps')}</Link></div>
      </div></li>)}
    </ol>}</section>
  <section className="dp-sec" aria-labelledby="ln-h-rules"><Label id="ln-h-rules" info={<><span className="info__p">{t('settingsLearnAskHint')}</span><span className="info__p">{t('settingsLearnOwnerHint')}</span></>}>{t('settingsLearnRules')}</Label>
   <div className="ln-rules">
    <div className="panel-card ln-rule"><b><SettingsIcon name="bulb"/>{t('settingsLearnChangesAuto')}</b>
     <ul><li>{t('settingsLearnNotes')}</li><li>{t('settingsLearnSkills')}</li></ul></div>
    <div className="panel-card ln-rule"><b><SettingsIcon name="shield"/>{t('settingsLearnChangesOwner')}</b>
     <ul><li>{t('settingsLearnModel')}</li><li>{t('settingsLearnTools')}</li><li>{t('settingsLearnInstructions')}</li></ul></div>
   </div></section>
  <FocusReturn prefix="ln-see-"/>
 </>;
}
