'use client';
import { useContext, useEffect, useId, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { useAppsReader } from '@/app/apps-sheet-open';
import { ShellIcon } from '@/components/shell-icon';
import { named } from '@/lib/bidi';
import type { SkillOffer, SkillOffered } from '@/lib/engine/skill-offers.mjs';
import { ChatSay, letGo, presses, RequestBox, setPress, usePress, usePressers } from '@/app/conversation/request-box';
import en from '@/lib/messages/skill-box.en.json';

// The box an Agent puts in its reply when a Skill of the hub would do what was asked (#4563, ADR 0083): the App's box with a
// Skill's rows. Every reader sees what the Skill does, where it is from and what the Engine's install check found, all read by
// the Engine from the Skill's id (gtmworks-plugin/skill_box.py). An Administrator chooses this Agent or every Agent and presses
// Install, which is the Skills screen's own install (/api/skill-hub). While the Turn waits, gtmworks's plugin sees the Skill and
// the same Turn carries on; a box pressed later sends one short message, as an App's does.

const say=(key:string,...values:unknown[])=>(en as Record<string,string>)[key].replace(/\{(\d+)\}/g,(_,index)=>String(values[Number(index)]??''));
// What a refused press says; anything else is the Engine's own failure.
const refusals:Record<string,string>={skillHubRefused:'refusedNow',skillHubShared:'shared',skillHubNotOwn:'notOwn',skillHubNotAllowed:'notAllowed'};

// `card`: the Engine's own id of the card, the same while the Turn waits and in the session after it.
type Box={company:string,agent:{id:string,name:string},card:string,skill:SkillOffer&Partial<SkillOffered>,live?:boolean,waits?:boolean,writer:boolean,leave?:()=>Promise<string|null>};
export function SkillBox({installed=false,...box}:Box&{installed?:boolean}) {
 const {skill}=box;
 if(installed&&!skill.already) return <Frame skill={skill} done/>;
 return installed||skill.why?<Frame skill={skill} done={false} closed={say(skill.why??'already')}/>:<SkillPress {...box}/>;
}
function Frame({skill,...box}:{skill:SkillOffer}&Omit<Parameters<typeof RequestBox>[0],'tile'|'title'|'named'|'words'|'use'|'facts'>) {
 const {check}=skill;
 return <RequestBox {...box} named={skill.id} words={{done:say('installed'),who:names=>named(say,'who',names)}}
  tile={<span className="tool-tile tool-tile--lg" aria-hidden><ShellIcon name="book"/></span>} title={<bdi dir="ltr">{skill.name}</bdi>} use={skill.description&&<span dir="auto">{skill.description}</span>}
  facts={<div className="app-box__facts">
   <p>{say(skill.source)}{' · '}<bdi dir="ltr">{skill.id}</bdi></p>
   {check&&check.found.length>0?<details><summary>{say('found')}</summary><ul dir="ltr">{check.found.map((one,at)=><li key={at}>{one}</li>)}</ul></details>
    :<p>{say(check?.status==='passed'?'passed':'unchecked')}</p>}
  </div>}/>;
}
function SkillPress({company,agent,card,skill,live=false,waits=false,writer,leave}:Box) {
 const {t}=useI18n(); const chatSay=useContext(ChatSay); const {person}=useAppsReader(company); const forWhom=useId();
 // A press is its own box's: another box of the same Skill neither shows it nor tells the Agent of it.
 const key=`${card}:${skill.id}`; const press=usePress(key);
 const [here,setHere]=useState(false); const [everyone,setEveryone]=useState(false);
 const [leaving,setLeaving]=useState(false); const [refused,setRefused]=useState('');
 // A box its reply left may have been pressed since, by anyone, here or on the Skills screen: it is asked for before a button is
 // drawn. While the Turn waits, the Skill is not there: the Engine looks for it each second.
 const [read,setRead]=useState(waits);
 useEffect(()=>{
  if(waits) return;
  let gone=false;
  void fetch(`/api/skill-box?${new URLSearchParams({company,agent:agent.id,skill:skill.id})}`,{cache:'no-store'}).then(answer=>answer.ok?answer.json() as Promise<{installed:boolean|null}>:null).catch(()=>null)
   .then(answer=>{ if(gone) return; if(answer?.installed) setHere(true); setRead(true); });
  return ()=>{ gone=true; };
 },[waits,company,agent.id,skill.id]);
 const done=here||press?.at==='connected';
 const pressable=usePressers(company,person); const pressers=read?pressable:null;
 // A press that installed it after its Turn went on tells the Agent once, from whichever box shows it then.
 const tell=press?.at==='connected'&&!press.told&&!live&&writer;
 useEffect(()=>{
  const now=presses.get(key);
  if(!tell||!now||now.told||!chatSay) return;
  letGo(key,'told'); chatSay(say('carryOn',skill.name));
 },[tell,key,skill.name,chatSay]);
 useEffect(()=>{ if(waits&&press?.at==='connected'&&!press.told) letGo(key,'told'); },[waits,key,press]);
 const installing=press?.at==='connecting';
 const install=async()=>{
  if(installing) return;
  setRefused(''); setPress(key,{at:'connecting'});
  let error='failed';
  try {
   const answer=await fetch('/api/skill-hub',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,action:'install',agent:everyone?'company':agent.id,identifier:skill.id})});
   // One that is there already is what was asked for.
   const body=answer.ok?null:await answer.json() as {error?:string};
   if(!body||body.error==='skillHubExists') { setPress(key,{at:'connected'}); return; }
   error=body.error??error;
  } catch { /* said below */ }
  setPress(key,{at:'failed',error});
 };
 const later=leave&&writer?async()=>{ if(leaving) return; setLeaving(true); setRefused(''); const failure=await leave(); if(failure) { setLeaving(false); setRefused(failure); } }:undefined;
 return <Frame skill={skill} done={done} pressers={pressers} left={later?{label:say('later'),run:()=>void later(),busy:leaving}:undefined}
  error={refused?t(refused):press?.at==='failed'?press.error==='agentsOlder'?t('agentsOlder'):say(refusals[press.error??'']??'failed'):undefined}>
  <div className="app-box__for"><span id={forWhom}>{say('for')}</span>
   <div className="segmented" role="group" aria-labelledby={forWhom}>
    <button type="button" aria-pressed={!everyone} aria-disabled={installing} onClick={()=>{ if(!installing) setEveryone(false); }}><bdi>{agent.name}</bdi></button>
    <button type="button" aria-pressed={everyone} aria-disabled={installing} onClick={()=>{ if(!installing) setEveryone(true); }}>{say('everyone')}</button>
   </div></div>
  <div className="card__actions">
   <button type="button" className="btn btn--primary" aria-label={installing?undefined:say('installLabel',skill.name)} aria-disabled={installing} onClick={()=>void install()}>{say(installing?'installing':'install')}</button>
   {later&&!installing&&<button type="button" className="btn btn--secondary" aria-disabled={leaving} onClick={()=>void later()}>{say('later')}</button>}
  </div>
 </Frame>;
}

/** The Skills a reply offered (its steps' `skills`): one box for each, as its last call left it, installed if any of them did. */
export function SkillBoxes({skills,...box}:{skills:SkillOffered[],company:string,agent:{id:string,name:string},writer:boolean}) {
 const offered=new Map<string,SkillOffered>();
 for(const skill of skills) if(!offered.get(skill.id)?.installed) offered.set(skill.id,skill);
 return [...offered.values()].map(skill=><SkillBox key={skill.id} {...box} card={skill.card} skill={skill} installed={skill.installed}/>);
}
