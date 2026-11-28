'use client';
import { useState, useTransition, type KeyboardEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useI18n } from '@/lib/i18n-client';
import type { LearningAgent } from '@/lib/company-learning.mjs';
import { SettingsIcon } from './settings-icons';
import { Label } from './settings-overlay-parts';
import { send, useSave, type Answer } from './settings-saved';
import { ApplyBar, useCompanyApply } from './company-apply';

// The Learning section's controls (#28, #938): the Owner's mode applied to every Agent or chosen for one Agent, and an Owner's or a
// Manager's "Forget this" and "Bring it back" on a rule. Each sends one request to a route that checks the Role again
// (/api/agent-settings, /api/agent-rules). A mode is marked at once and says "Saving" while the Engine writes it, and is
// then held on the page (app/settings-saved.ts, #663); a rule's change reads the page again.
async function sendRule(method:'POST'|'PUT',body:object) {
 try {
  const response=await fetch('/api/agent-rules',{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  return response.ok;
 } catch { return false; }
}
type Mode='auto'|'ask';
type Read=Mode|'mixed'|null;
const modeLabels=['auto','ask'] as const;
const modeName={auto:'settingsLearnOnItsOwn',ask:'settingsLearnAsks'} as const;
const modeWords={auto:'settingsLearnAutoD',ask:'settingsLearnAskD'} as const;
const modeKey={auto:'settingsLearnOnItsOwn',ask:'settingsLearnAsks',mixed:'settingsLearnMixed'} as const;
// Arrow keys move the choice as the reference's other segmented controls do: forward is left in Arabic and right in
// English, the first and last choice stop the arrow, and a group with no choice selected gives its first one the Tab stop
// so the keyboard can reach it. Moving selects, as the effort control does (#179).
function arrowChoice(event:KeyboardEvent<HTMLButtonElement>,rtl:boolean) {
 if(event.key!=='ArrowLeft'&&event.key!=='ArrowRight') return null;
 event.preventDefault();
 return (event.key==='ArrowLeft')===rtl?1:-1;
}
// What a mode save or the Company's apply leaves one Agent on, held under its key: the mode its profile reads.
type Held={mode:Read};
const agentKey=(company:string,agent:string)=>`learning:${company}:${agent}`;
const modeOf=(answer:Answer,fallback:Read):Read=>answer.data?.mode==='auto'||answer.data?.mode==='ask'?answer.data.mode:fallback;
const Saving=({className}:{className:string})=>{ const {t}=useI18n(); return <span className={`${className} is-saving`} role="status">{t('settingsSaving')}</span>; };

export type ModeAgent=Pick<LearningAgent,'id'|'name'|'own'|'shared'|'mode'>;
// The Company's mode and each Agent's (sovLearnHTML's "For the whole company" and "Each agent"). `readAt` is the
// server's time the page was read, so a mode saved after it stands over what the page read (#663).
export function LearningModes({company,owner,readAt,agents}:{company:string,owner:boolean,readAt:number,agents:ModeAgent[]|null}) {
 const {t}=useI18n();
 return <>
  <section className="dp-sec" aria-labelledby="ln-h-co" id="ln-co"><Label id="ln-h-co" info={t('settingsLearnTapHint')}>{t('settingsLearnCompany')}</Label>
   {!agents?<div className="panel-card"><p className="panel-empty">{t('settingsLearnUnread')}</p></div>
    :<CompanyLearningMode company={company} owner={owner} readAt={readAt} agents={agents}/>}</section>
  <section className="dp-sec" aria-labelledby="ln-h-per"><Label id="ln-h-per">{t('settingsLearnPerAgent')}</Label>
   {!agents?<div className="panel-card"><p className="panel-empty">{t('settingsLearnUnread')}</p></div>
    :agents.length===0?<div className="panel-card"><p className="panel-empty">{t('noAgentsYet')}</p></div>
    :<div className="panel-card">{agents.map(agent=><AgentLearningRow key={agent.id} company={company} owner={owner} readAt={readAt} agent={agent}/>)}</div>}</section>
 </>;
}

// The Company's mode (#28, #938; GLOSSARY: Learning mode): applied to every Agent, never stored, and no Agent follows it
// (app/company-apply.tsx). Each Agent's profile holds its own mode; the section says whether they all hold one, or how
// many learn another way. "Learns on its own" and "Asks first" are each a card of the approved reference (cr-kind): an
// Administrator picks one and presses "Apply to every agent"; reading Roles see the cards with no choice.
function CompanyLearningMode({company,owner,readAt,agents}:{company:string,owner:boolean,readAt:number,agents:ModeAgent[]}) {
 const {t,language}=useI18n(); const rtl=language==='ar';
 const apply=useCompanyApply<Held>({agents,readAt,applied:t('settingsLearnApplied'),
  entries:agents.map(agent=>({key:agentKey(company,agent.id),server:agent.mode?{mode:agent.mode}:null})),valueOf:held=>held.mode,heldFor:mode=>({mode:mode as Read}),
  request:mode=>send('/api/agent-settings',{company,mode})});
 const chosen=apply.value==='auto'||apply.value==='ask'?apply.value:null;
 const pick=(next:Mode)=>{ if(owner&&!apply.applying) apply.pick(next); };
 // The arrow key selects the choice it reaches, the Tab stop's when no choice is marked; a reader with no choice moves the
 // focus alone.
 const move=(event:KeyboardEvent<HTMLButtonElement>,index:number)=>{
  const direction=arrowChoice(event,rtl); if(direction===null) return;
  const next=chosen===null?index:Math.max(0,Math.min(modeLabels.length-1,modeLabels.indexOf(chosen)+direction));
  pick(modeLabels[next]);
  document.getElementById(`ln-co-${modeLabels[next]}`)?.focus();
 };
 const nameOf=(mode:string|null)=>t(mode==='auto'||mode==='ask'?modeName[mode]:mode==='mixed'?'settingsLearnMixedName':'settingsLearnUnread');
 const cards=<div className="cr-kinds" role="radiogroup" aria-labelledby="ln-h-co" aria-busy={apply.applying||undefined}>{modeLabels.map((key,index)=>{
  const on=chosen===key;
  return <button type="button" key={key} className="cr-kind" role="radio" id={`ln-co-${key}`} aria-checked={on} tabIndex={on||(chosen===null&&index===0)?0:-1} aria-disabled={owner?undefined:true} onClick={()=>pick(key)} onKeyDown={event=>move(event,index)}>
   <span className="cr-kind__t">{t(modeName[key])}</span><span className="cr-kind__d">{t(modeWords[key])}</span>
   {on&&<span className="cr-kind__check" aria-hidden="true"><SettingsIcon name="check"/></span>}
  </button>;})}</div>;
 return <>
  {!owner&&cards}
  <ApplyBar apply={apply} id="ln-co" owner={owner} blocked={!chosen} ownerOnly={t('settingsLearnOwnerOnly')} nameOf={nameOf} textOf={nameOf}
   words={{all:t('settingsLearnAll','{0}'),differ:t('settingsLearnDiffer','{0}','{1}','{2}'),unread:t('settingsLearnUnreadOf','{0}'),confirm:t('settingsLearnConfirm','{0}'),
    confirmOver:t('settingsLearnConfirmOver','{0}'),error:()=>t('settingsLearnModeFailed')}}>{cards}</ApplyBar>
 </>;
}

// One Agent's row: its name and the mode its profile holds, and for the Owner its own switch. An Agent on another Agent's
// shared profile has no switch, since a write there would change both. A mode set here stays until the Company's mode is
// applied again (#938).
function AgentLearningRow({company,owner,readAt,agent}:{company:string,owner:boolean,readAt:number,agent:ModeAgent}) {
 const {t}=useI18n();
 const saved=useSave<Held>(agentKey(company,agent.id),{mode:agent.mode},readAt);
 const choose=async(next:Mode)=>{
  await saved.save({mode:next},()=>send('/api/agent-settings',{company,agent:agent.id,mode:next}),answer=>({mode:modeOf(answer,next)}));
 };
 const {mode}=saved.value;
 return <div className="panel-row ln-ag">
  <span className="panel-row__text"><span className="panel-row__t" id={`ln-ag-t-${agent.id}`}><bdi>{agent.name}</bdi></span>
   {saved.saving?<Saving className="panel-row__d"/>:<span className="panel-row__d" id={`ln-ag-mode-${agent.id}`}>{mode?t(modeKey[mode]):t('settingsLearnUnread')}</span>}</span>
  {owner&&agent.own&&!agent.shared&&mode?<AgentLearningMode agent={agent.id} labelId={`ln-ag-t-${agent.id}`} mode={mode} busy={saved.saving} onChoose={choose}/>:null}
  {saved.error&&<p className="set-err" role="alert">{t('settingsLearnModeFailed')}</p>}
 </div>;
}

// One Agent's mode, as its own profile reads: the reference's segmented control, "Learns on its own" or "Asks first". A
// second choice made while one is saving is marked at once and sent after it (app/settings-saved.ts), so nothing here
// waits or greys out.
export function AgentLearningMode({agent,labelId,mode,busy=false,onChoose}:{agent:string,labelId:string,mode:Read,busy?:boolean,onChoose:(next:Mode)=>void}) {
 const {t,language}=useI18n(); const rtl=language==='ar';
 const choose=(next:Mode)=>{ if(mode!==next) onChoose(next); };
 const chosen=mode==='auto'||mode==='ask'?mode:null;
 const idOf=(choice:Mode)=>`ln-${agent}-${choice}`;
 // The arrow key selects the choice it reaches, as the effort control does; with no choice marked the first has the Tab
 // stop and the arrow selects it.
 const move=(event:KeyboardEvent<HTMLButtonElement>,index:number)=>{
  const direction=arrowChoice(event,rtl); if(direction===null) return;
  const next=chosen===null?index:Math.max(0,Math.min(modeLabels.length-1,index+direction));
  choose(modeLabels[next]);
  document.getElementById(idOf(modeLabels[next]))?.focus();
 };
 return <div className="segmented segmented--field ln-seg" role="radiogroup" aria-labelledby={labelId} aria-busy={busy||undefined}>{modeLabels.map((choice,index)=>
   <button type="button" key={choice} role="radio" id={idOf(choice)} aria-checked={chosen===choice} tabIndex={chosen===choice||(chosen===null&&index===0)?0:-1}
    onClick={()=>choose(choice)} onKeyDown={event=>move(event,index)}>{t(modeName[choice])}</button>)}
  </div>;
}

// "Forget this" on a rule, and "Bring it back" on one that was forgotten (reference: ln-forget, ln-unforget). The
// server checks the Role again (remove_agent_rule, restore_agent_rule); the focus moves to the next rule's control, or
// to the list's heading when none is left.
export function RuleActions({company,rule,body,removed}:{company:string,rule:string,body:string,removed:boolean}) {
 const {t}=useI18n(); const router=useRouter(); const [pending,startTransition]=useTransition(); const [failed,setFailed]=useState(false);
 const act=(button:HTMLButtonElement)=>startTransition(async()=>{
  setFailed(false);
  if(!await sendRule(removed?'PUT':'POST',{company,rule})) { setFailed(true); return; }
  const buttons=[...document.querySelectorAll<HTMLButtonElement>('.ln-rule-act')]; const at=buttons.indexOf(button);
  (buttons[at+1]||buttons[at-1]||document.getElementById('ln-h-rec'))?.focus();
  router.refresh();
 });
 const name=body.length>40?`${body.slice(0,40)}…`:body;
 return <span className="ln-acts">{failed&&<span className="set-err" role="alert">{t(removed?'settingsLearnBringBackFailed':'settingsLearnForgetFailed')}</span>}
  <button type="button" className="link-btn ln-rule-act" disabled={pending} aria-label={t(removed?'settingsLearnBringBackLabel':'settingsLearnForgetLabel',name)} onClick={event=>act(event.currentTarget)}>{t(removed?'settingsLearnBringBack':'settingsLearnForget')}</button></span>;
}
