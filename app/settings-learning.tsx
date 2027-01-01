import type { i18n } from '@/lib/i18n.mjs';
import type { CompanyLearning } from '@/lib/company-learning.mjs';
import Link from '@/lib/link';
import { settingsHref } from '@/lib/settings-sections.mjs';
import { Head, Label, ReadOnlyNote } from './settings-page-parts';
import { FocusReturn } from './settings-page-frame';
import { SettingsIcon } from './settings-icons';
import { useSettingsList } from './settings-list-bar';
import { byText } from '@/lib/settings-list.mjs';
import type { ReactNode } from 'react';

// Settings › Learning (#28; design-reference: sovLearnHTML, lnRowHTML): the Skills the Engine says each Agent learned on
// its own, and the two lists of what an Agent changes by itself and only with the Owner's OK. Every Agent learns by itself
// (#1483, ADR 0062): the reference's mode choice and its "Learning suggestions" are not drawn, since no management route
// lists or approves a held write, and the opening line says every save is in the Activity log. The rules an Agent was told and the
// Company's shared lessons left with the rule record (#929): an Agent keeps what it is told in its own memory, and what
// the whole team shares is written in Company knowledge.
// A learned Skill's row opens its own page (#181); it shows no restore, because the pinned Engine has no management route
// over its Skill ledger (the PR names the gap).
type T=ReturnType<typeof i18n>['t'];

// `reading`: the Engine's read is still on its way (#898), so each part the read fills says so instead of being unread.
// `readOnly` is the read-only note's key for a reader who cannot change it, named by who can (#3404).
export function LearningSection({t,slug,canManage,data,reading=false,readOnly='settingsROManagers',retry}:{t:T,slug:string,canManage:boolean,data:CompanyLearning|null,reading?:boolean,readOnly?:string,retry?:ReactNode}) {
 const found=data?.state==='found'?data:null;
 const agents=found?.agents??null;
 const learned=agents?.flatMap(agent=>(agent.learned??[]).map(skill=>({agent,skill})))??[];
 const total=learned.length;
 // Nothing learned is known for any Agent yet: the Engine's read is on its way, or it could not be read (#898).
 const unknown=!!agents?.length&&agents.every(agent=>agent.learned===null);
 return <>
  <Head title={t('settingsLearning')} info={t('settingsLearningSub')}/>
  {!canManage&&<ReadOnlyNote text={t(readOnly)}/>}
  <section className="dp-sec" aria-labelledby="ln-h-rec"><Label id="ln-h-rec">{t('settingsLearnRecent')}{total>0&&<> <span className="muted num">{total}</span></>}</Label>
   {!found||unknown?<div className="panel-card"><p className="panel-empty"><span>{t(reading?'settingsPartReading':'settingsLearnUnread')}</span>{!reading&&retry&&<> {retry}</>}</p></div>
    :total===0?<div className="panel-card"><p className="panel-empty">{t('settingsLearnNone')}</p></div>
    :<LearnedSkills t={t} slug={slug} learned={learned}/>}</section>
  <section className="dp-sec" aria-labelledby="ln-h-rules"><Label id="ln-h-rules" info={t('settingsLearnOwnerHint')}>{t('settingsLearnRules')}</Label>
   <div className="ln-rules">
    <div className="panel-card ln-rule"><b><SettingsIcon name="bulb"/>{t('settingsLearnChangesAuto')}</b>
     <ul><li>{t('settingsLearnNotes')}</li><li>{t('settingsLearnSkills')}</li></ul></div>
    <div className="panel-card ln-rule"><b><SettingsIcon name="shield"/>{t('settingsLearnChangesOwner')}</b>
     <ul><li>{t('settingsLearnModel')}</li><li>{t('settingsLearnTools')}</li><li>{t('settingsLearnInstructions')}</li></ul></div>
   </div></section>
  <FocusReturn prefix="ln-see-"/>
 </>;
}

type Learned={agent:{id:string,name:string},skill:{name:string,description?:string|null}};
// The Skills the Agents learned, with the search, sort and filter of Settings' long lists (#3427,
// app/settings-list-bar.tsx): a Skill is found by its name, its Agent's and its description; the list is in the order the
// Engine gave it or by the Skill's name; and, with more than one Agent, filtered to one Agent's Skills.
function LearnedSkills({t,slug,learned}:{t:T,slug:string,learned:Learned[]}) {
 const agents=[...new Map(learned.map(({agent})=>[agent.id,agent.name])).entries()];
 const {shown,bar,none}=useSettingsList(learned,{id:'ln-skills',label:t('settingsLearnSearch'),
  text:({agent,skill})=>`${skill.name} ${agent.name} ${skill.description??''}`,
  sorts:[{key:'given',label:t('settingsLearnSortAgent'),compare:null},{key:'name',label:t('settingsLearnSortName'),compare:byText(({skill})=>skill.name)}],
  filters:agents.length>1?agents.map(([id,name])=>({key:id,label:name,keep:({agent}:Learned)=>agent.id===id})):[]});
 return <>{bar}{none?<div className="panel-card">{none}</div>:<ol className="panel-card ln-list">
     {shown.map(({agent,skill})=><li key={`${agent.id}:${skill.name}`} className="ln-row">
      <span className="ln-ic" aria-hidden="true"><SettingsIcon name="spark"/></span>
      <div className="ln-body"><p className="ln-t" dir="ltr">{skill.name}</p>
       <p className="ln-meta"><span>{t('settingsLearnKindSkill')}</span><span aria-hidden="true">·</span>
        <span className="ln-who"><bdi>{agent.name}</bdi></span><span aria-hidden="true">·</span>
        <span className="sk-learned"><SettingsIcon name="spark"/><span>{t('settingsSkillLearned')}</span></span></p>
       {skill.description&&<p className="panel-row__d" dir="auto">{skill.description}</p>}
       <div className="ln-acts"><Link className="link-btn" id={`ln-see-${agent.id}:${skill.name}`} href={settingsHref(slug,'learning',{agent:agent.id,skill:skill.name})}>{t('settingsSkillSeeSteps')}</Link></div>
      </div></li>)}
    </ol>}</>;
}
