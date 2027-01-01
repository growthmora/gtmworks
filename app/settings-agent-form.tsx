'use client';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { markHolder } from './holder-mark';
import { saveKey } from '@/lib/save-key';
import { settingsHref } from '@/lib/settings-sections.mjs';
import { toast } from './toast';
import { useSettingsRedraw } from './settings-redraw';
import { AgentsOlder, agentsOlder } from './agents-older';
import { reflow } from '@/lib/motion';
import { invalidateAgentAbouts } from './agent-abouts';
import { agentRenamed } from './agent-renames';
import { SettingsIcon } from './settings-icons';
import { GuardedSectionLink } from './settings-guard-link';
import { SetCount } from './settings-count';
import { changedMeanwhile, changedValues, commitDraft, openedOn, pressSave, useDraftNow, draftStamp, focusFirstField, isCurrentDraft, registerFirstField, registerSave, restoreDraft, seedDraft, setDraftFailure, setDraftValue, useBarFlash, useDraftDirty, useDraftFailure, useDraftState, useDraftValue } from './settings-draft';
import { useSettingsList } from './settings-list-bar';
import { byText } from '@/lib/settings-list.mjs';
import { refreshOnceReached } from './refresh-reached';
import { whileSaving } from './while-saving';
import { partsSaved } from './settings-part-read';

// An Agent's page in Settings (#161, #176, #180; design-reference: settingsHTML's About, How it works and Skills, and
// sovAgentHTML's save bar). The fields hold a draft until Save, and the bar appears at the bottom of the page as soon as
// one differs from what was saved. The Voice section (#162, settings-agent-voice.tsx) and later fields join this draft and bar.

// About is the description of the Agent's own Engine profile, with the reference's placeholder and hint.
export function AgentAbout({agent,name,description}:{agent:string,name:string,description:string}) {
 const {t}=useI18n();
 const about=useDraftValue(agent,'about',description); const now=useDraftNow(agent,'about');
 const field=useRef<HTMLTextAreaElement>(null);
 // The draft starts from what the server read, once for this Agent; a read that changed while nothing is unsaved wins.
 useEffect(()=>{ seedDraft(agent,{about:description}); },[agent,description]);
 useEffect(()=>{ registerFirstField(field.current); return ()=>registerFirstField(null); },[]);
 return <div className="panel-card set-card"><div className="set-field">
  <label className="sr-only" htmlFor="set-desc">{t('settingsAboutFor',name)}</label>
  <textarea className="set-input set-textarea" id="set-desc" rows={3} dir="auto" value={about} placeholder={t('settingsAboutPh')} aria-describedby="set-desc-hint"
   onChange={event=>setDraftValue(agent,'about',event.target.value)} onKeyDown={event=>saveKey(event,pressSave)} ref={field}/>
  {now!==undefined&&<div id="set-desc-now"><p className="set-hint">{t('settingsNowText')}</p><p className="ro-text ro-text--lines" dir="auto">{now||t('settingsNowEmpty')}</p></div>}
 </div></div>;
}

// The Agent's name (#1569): its Engine profile's name to show and gtmworks's own, for the Owner and the Managers, saved with
// the bar. The handle people call it by in messages follows the draft (lib/composer-mentions.mjs: @ and the name,
// lowercased). The Engine keeps 64 characters at most; the server says why it refuses a name, and the bar shows it.
export function AgentName({agent,name}:{agent:string,name:string}) {
 const {t}=useI18n();
 const value=useDraftValue(agent,'name',name);
 useEffect(()=>{ seedDraft(agent,{name}); },[agent,name]);
 return <li className="panel-row"><div className="set-field od-fill">
  <label className="set-label" htmlFor="set-name">{t('settingsName')}</label>
  <input className="set-input" id="set-name" type="text" dir="auto" maxLength={64} autoComplete="off" spellCheck={false} value={value} aria-describedby="set-name-hint"
   onChange={event=>setDraftValue(agent,'name',event.target.value)}/>
  <span className="set-hint" id="set-name-hint">{t('settingsNameHandle')} <bdi dir="ltr">{`@${value.trim().toLowerCase()}`}</bdi></span>
 </div></li>;
}

// The refusals of a name the server explains (app/api/agent-page/route.ts); any other refusal is the bar's own line.
const nameRefusals=new Set([agentsOlder,'agentNameEmpty','agentNameTooLong','agentNameSecret','agentNameTaken','agentNameUnsettled']);

// The Skills section of an Agent's page (#180; design-reference: settingsHTML's Skills, skLearnedHTML and the set-skill
// handler): the heading counts the switches that are on of all, the rows are the Engine's own order with its description,
// and a skill the Engine says the Agent learned on its own carries the mark. Every switch is one key of the page's draft
// (`skill:<name>` = on|off) and is saved with the bar; a person below Manager, or an Agent still on the Company's shared
// profile, reads On and Off instead of a switch, as does everyone for the Skill the Engine's reviews need while it is on (#5018). The Engine's essential skill never reaches here (the Engine driver, lib/engine/), and
// the Company's shared skills stay on the team's page. A learned Skill's mark carries "See the steps" (#181) for everyone
// who has the Learning section: it opens that Skill's page there, and a draft that differs holds the page first.
export type AgentSkillRow={name:string,description:string,enabled:boolean,learned:boolean,needed?:true};
function SkillRow({agent,slug,learning,skill,editable,index}:{agent:string,slug:string,learning:boolean,skill:AgentSkillRow,editable:boolean,index:number}) {
 const {t}=useI18n();
 const field=`skill:${skill.name}`;
 const on=useDraftValue(agent,field,skill.enabled?'on':'off')==='on';
 const title=`set-skill-t-${index}`;
 return <li className="panel-row">
  <span className="panel-row__text">
   <span className="panel-row__t" id={title} dir="auto">{skill.name}</span>
   {skill.description&&<span className="panel-row__d" dir="auto">{skill.description}</span>}
   {skill.learned&&<span className="sk-learned"><SettingsIcon name="spark"/><span>{t('settingsSkillLearned')}</span>
    {learning&&<GuardedSectionLink className="link-btn" id={`sk-see-${skill.name}`} href={settingsHref(slug,'learning',{agent,skill:skill.name})} current={false}>{t('settingsSkillSeeSteps')}</GuardedSectionLink>}
   </span>}
  </span>
  {editable&&!(skill.needed&&skill.enabled)?<button type="button" className="switch" role="switch" aria-checked={on} aria-labelledby={title} onClick={()=>setDraftValue(agent,field,on?'off':'on')}/>
   :<span className="panel-row__meta">{on?t('settingsSkillOn'):t('settingsSkillOff')}</span>}
 </li>;
}
export function AgentSkills({agent,name,slug,learning,skills,editable,retry}:{agent:string,name:string,slug:string,learning:boolean,skills:AgentSkillRow[]|null,editable:boolean,retry?:ReactNode}) {
 const {t}=useI18n();
 const draftState=useDraftState(agent);
 // The draft starts from what the server read, and this section seeds only its own keys so a later field never wipes it.
 useEffect(()=>{
  if(skills) seedDraft(agent,Object.fromEntries(skills.map(skill=>[`skill:${skill.name}`,skill.enabled?'on':'off'])));
 },[agent,skills]);
 const on=(skill:AgentSkillRow)=>draftState?draftState.draft[`skill:${skill.name}`]??(skill.enabled?'on':'off'):skill.enabled?'on':'off';
 const count=skills?skills.filter(skill=>on(skill)==='on').length:0;
 // The search, sort and filter of Settings' long lists (#3427, app/settings-list-bar.tsx): a Skill is found by its name and
 // its description; the list is in the Engine's order or by name; and filtered to the Skills on, off or learned. A Skill's
 // switch keeps its index in the whole list, so its label stays its own while the list is narrowed.
 const rows=(skills??[]).map((skill,index)=>({skill,index}));
 const {shown,bar,none}=useSettingsList(rows,{id:'set-skills',label:t('settingsSkillsSearch'),text:({skill})=>`${skill.name} ${skill.description??''}`,
  sorts:[{key:'given',label:t('settingsSkillsSortGiven'),compare:null},{key:'name',label:t('settingsSkillsSortName'),compare:byText(({skill})=>skill.name)}],
  filters:[{key:'on',label:t('settingsSkillOn'),keep:({skill})=>on(skill)==='on'},{key:'off',label:t('settingsSkillOff'),keep:({skill})=>on(skill)==='off'},
   ...skills?.some(skill=>skill.learned)?[{key:'learned',label:t('settingsSkillLearned'),keep:({skill}:{skill:AgentSkillRow})=>!!skill.learned}]:[]]});
 return <section className="dp-sec" aria-labelledby="set-h-skills">
  <h5 className="dp-label" id="set-h-skills" tabIndex={-1}><span>{t('settingsSkills')}{skills&&<> <span className="muted num">{count}/{skills.length}</span></>}</span></h5>
  {!skills?<div className="panel-card"><p className="panel-empty"><span>{t('settingsSkillsUnread')}</span>{retry&&<> {retry}</>}</p></div>
   :skills.length===0?<div className="panel-card"><p className="panel-empty">{editable?t('settingsSkillsEmpty',name):t('noSkillsYet')}</p></div>
   :<>{bar}{none?<div className="panel-card">{none}</div>:<ul className="panel-card">{shown.map(({skill,index})=><SkillRow key={skill.name} agent={agent} slug={slug} learning={learning} skill={skill} editable={editable} index={index}/>)}</ul>}</>}
 </section>;
}

// How it works is the Agent's profile SOUL.md outside gtmworks's section (#176), with the reference's tall field,
// its hint and a counter of the whole file against the size the Engine loads (the section counts). The field takes
// no text that would push the file past that size; there is no placeholder (the reference's name demo Agents).
export function AgentInstructions({agent,name,instructions,sectionChars,limit}:{agent:string,name:string,instructions:string,sectionChars:number,limit:number}) {
 const {t}=useI18n();
 const text=useDraftValue(agent,'instructions',instructions); const now=useDraftNow(agent,'instructions');
 // The draft starts from what the server read, once for this Agent; a read that changed while nothing is unsaved wins.
 useEffect(()=>{ seedDraft(agent,{instructions}); },[agent,instructions]);
 const allowed=Math.max(0,limit-sectionChars);
 return <div className="panel-card set-card"><div className="set-field">
  <label className="sr-only" htmlFor="set-instr">{t('settingsHowFor',name)}</label>
  <textarea className="set-input set-textarea set-textarea--tall" id="set-instr" data-pasted="markdown" rows={6} dir="auto" value={text} maxLength={allowed}
   aria-describedby="set-instr-hint set-instr-count" onChange={event=>setDraftValue(agent,'instructions',event.target.value.slice(0,allowed))} onKeyDown={event=>saveKey(event,pressSave)}/>
  <div className="set-hint-row set-hint-row--end"><SetCount id="set-instr-count" count={text.length+sectionChars} limit={limit}/></div>
  {now!==undefined&&<div id="set-instr-now"><p className="set-hint">{t('settingsNowText')}</p><p className="ro-text ro-text--lines" dir="auto">{now||t('settingsNowEmpty')}</p></div>}
 </div></div>;
}

// What every other Role reads in its place: the text with its line breaks kept, or the reference's empty line.
export function AgentInstructionsReadOnly({instructions,empty}:{instructions:string,empty:string}) {
 return <div className="panel-card"><p className="ro-text ro-text--lines" id="set-how">{instructions||empty}</p></div>;
}

// The page's save bar: hidden until the draft differs. Cancel puts back what was saved and the focus on the first field;
// Save sends every changed field in one request, then shows what the Engine kept. Every key of the draft is its own part
// of `changes` (About, How it works, the thinking level and each Skill's switch), except the Voice section's keys, which
// go as one `voice` object with the section's values, and archiving's two (#1470), which go as one `archive` object.
// Every way out of the page asks the shared store first, which
// flashes this bar and focuses Save.
export function AgentSaveBar({company,agent,name}:{company:string,agent:string,name:string}) {
 const {t}=useI18n();
 const speed=useDraftValue(agent,'voice.speed','1');
 const voice=useDraftValue(agent,'voice.voice','');
 const archiveOn=useDraftValue(agent,'archive.on','off');
 const archiveDays=useDraftValue(agent,'archive.days','');
 const dirty=useDraftDirty(agent);
 const flash=useBarFlash();
 const [saving,setSaving]=useState(false);
 // Why the last save failed, as a message key: a refused name says why, anything else is the bar's own line. It is the
 // draft's, so the bar mounted anew when the page is read again still says it (#3139).
 const failed=useDraftFailure(agent);
 const setFailed=(key:string|null)=>setDraftFailure(agent,key);
 const redraw=useSettingsRedraw();
 // A saved name is drawn at once: the page is read again, and the sidebar, which Settings at their own address do not read
 // again (app/settings-redraw.ts, #3035), is given it now (#3139).
 const renamed=(to:string)=>{ agentRenamed(agent,to); redraw.inPlace(); };
 const bar=useRef<HTMLDivElement>(null);
 // The page keeps what is written under the bar above it while it shows (app/settings.css).
 useLayoutEffect(()=>dirty?markHolder(bar.current,'.sov-main, .ag-page','data-savebar'):undefined,[dirty]);
 const save=useRef<HTMLButtonElement>(null);
 useEffect(()=>{ registerSave(save.current); return ()=>registerSave(null); },[]);
 // The same flash runs again on every held way out, as the reference removes the class and reads the width. The bar that
 // goes away with the draft comes back without it.
 useEffect(()=>{
  const element=bar.current;
  if(!element) return;
  if(!dirty) { element.classList.remove('is-flash'); return; }
  if(!flash) return;
  element.classList.remove('is-flash'); reflow(element); element.classList.add('is-flash');
 },[flash,dirty]);
 // The browser's own ways out ask too (#4332): a closed tab, a reload, the address bar. Only while something is unsaved, so a page with
 // nothing to lose holds no departure back (#4303).
 useEffect(()=>{
  if(!dirty) return;
  const leaving=(event:BeforeUnloadEvent)=>event.preventDefault();
  window.addEventListener('beforeunload',leaving); return ()=>window.removeEventListener('beforeunload',leaving);
 },[dirty]);
 // While a save is on its way there is nothing to go back to yet (#4220): the Engine may hold the new values already.
 const discard=()=>{ if(saving) return; setFailed(null); restoreDraft(); toast(t('settingsBackSaved'),{icon:'x'}); };
 const write=async()=>{
  // The request belongs to this Agent's draft as it is now: a response that arrives after another Agent was opened
  // or Cancel is dropped, and the values it carried are the snapshot a later edit is compared with.
  const changed=changedValues(agent);
  const stamp=draftStamp(agent);
  const changes:Record<string,unknown>=Object.fromEntries(Object.entries(changed).filter(([key])=>!key.startsWith('voice.')&&!key.startsWith('archive.')));
  // Only what was changed goes here too: the other may have changed elsewhere since the page was opened.
  if(Object.keys(changed).some(key=>key.startsWith('voice.'))) changes.voice={...('voice.speed' in changed?{speed}:{}),...('voice.voice' in changed&&voice?{voice}:{})};
  // Only what was changed goes, so a draft older than someone else's save sends back nothing it did not change.
  if(Object.keys(changed).some(key=>key.startsWith('archive.'))) changes.archive={...('archive.on' in changed?{on:archiveOn==='on'}:{}),...('archive.days' in changed?{days:Number(archiveDays)}:{})};
  if(saving||!Object.keys(changes).length) return;
  const texts=['about','instructions'].filter(key=>key in changes);
  setSaving(true); setFailed(null);
  try {
   const response=await fetch('/api/agent-page',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,agent,changes,...(texts.length?{was:openedOn(agent,texts)}:{})})});
   const answer=await response.json().catch(()=>null);
   if(!isCurrentDraft(stamp)) return;
   const kept=answer?.saved&&typeof answer.saved==='object'?answer.saved as Record<string,unknown>:null;
   // What the Engine keeps of each field sent, and the draft value it answers; a field with no such answer was not written.
   const patch:Record<string,string>={};
   const sent:Record<string,string>={};
   const unwritten:string[]=[];
   for(const key of Object.keys(changes)) {
    if(key==='voice') {
     const keptVoice=kept?.voice as {speed?:unknown,voice?:unknown}|null|undefined;
     if(!keptVoice||typeof keptVoice.speed!=='number') { unwritten.push(key); continue; }
     patch['voice.speed']=String(keptVoice.speed);
     sent['voice.speed']=speed;
     if(typeof keptVoice.voice==='string') {
      patch['voice.voice']=keptVoice.voice;
      if(voice) sent['voice.voice']=voice;
     }
    } else if(key==='archive') {
     const keptArchive=kept?.archive as {on?:unknown,days?:unknown}|null|undefined;
     if(typeof keptArchive?.on!=='boolean'||typeof keptArchive.days!=='number') { unwritten.push(key); continue; }
     patch['archive.on']=keptArchive.on?'on':'off'; patch['archive.days']=String(keptArchive.days);
     sent['archive.on']=archiveOn; sent['archive.days']=archiveDays;
    } else {
     if(typeof kept?.[key]!=='string') { unwritten.push(key); continue; }
     patch[key]=kept[key] as string;
     sent[key]=changed[key];
    }
   }
   if(Object.keys(patch).length) { commitDraft(patch,sent,stamp); partsSaved(company,agent); }
   // A saved About is asked for again wherever gtmworks shows the Agent, including a list this page opens next.
   if('about' in patch) invalidateAgentAbouts();
   // Someone else saved a text this page also changed (#4292): nothing was written over it, and the page shows both.
   if(answer?.error==='agentPageChanged'&&answer.now&&typeof answer.now==='object') {
    changedMeanwhile(Object.fromEntries(Object.entries(answer.now as Record<string,unknown>).filter((entry):entry is [string,string]=>typeof entry[1]==='string')),stamp);
    setFailed('settingsChangedMeanwhile');
    if(typeof patch.name==='string') renamed(patch.name);
    return;
   }
   // Written before another field was refused (#4220): what was is saved, and the rest stays on the bar with its own line.
   if(!response.ok||!kept||unwritten.length) {
    const some=Object.keys(patch).length>0;
    setFailed(some?Object.keys(patch).join()==='name'?'settingsNameSavedRestFailed':'settingsSomeSaved':typeof answer?.error==='string'&&nameRefusals.has(answer.error)?answer.error:'settingsSaveFailed');
    if(typeof patch.name==='string') renamed(patch.name);
    return;
   }
   // Save keeps the focus while it is sent (whileSaving, #3518); saved with nothing left to save, the bar goes, and a focus
   // it held goes to the first field.
   if(!Object.keys(changedValues(agent)).length&&bar.current?.contains(document.activeElement)) focusFirstField();
   toast(t(answer.openKept===true?'settingsSavedOpenKept':'settingsSaved',typeof kept.name==='string'?kept.name:name));
   // A new name is drawn on the page's heading and the sidebar at once, and on every other screen once it is read.
   if('name' in changes&&typeof kept.name==='string') renamed(kept.name);
  } catch {
   // No answer came: some of it may be saved. The page is read again once the server is reached, and what was kept is saved.
   if(isCurrentDraft(stamp)) setFailed('settingsSaveUnknown');
   refreshOnceReached(redraw.inPlace);
  } finally { setSaving(false); }
 };
 return <div className="dp-savebar sov-savebar" id="dp-savebar" role="region" aria-label={t('settingsSaveLabel')} hidden={!dirty} ref={bar}>
  <span className="dp-savebar__t">{t('settingsSaveBar')}{failed===agentsOlder?<span className="set-hint" id="set-save-err"><AgentsOlder company={company} onUpdated={()=>setFailed(null)}/></span>:failed&&<span className="set-err" role="alert" id="set-save-err">{t(failed)}</span>}</span>
  <button type="button" className="btn btn--secondary btn--sm" id="set-cancel" onClick={discard} {...whileSaving(saving)}>{t('settingsCancel')}</button>
  <button type="button" className="btn btn--primary btn--sm" id="set-save" onClick={write} {...whileSaving(saving)} ref={save}>{t('settingsSave')}</button>
 </div>;
}

// The Memory tab is not built yet; drawn, disabled, saying Soon. Pressed while the draft differs it keeps the page, as
// every way out does (sovDirty), and gives the bar its nudge.
