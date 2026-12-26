'use client';
import '@/app/skills-page.css';
import { useEffect, useId, useRef, useState } from 'react';
import { useSettingsRedraw } from '@/app/settings-redraw';
import { AgentFace } from '@/components/agent-face';
import { ShellIcon } from '@/components/shell-icon';
import { toast } from '@/app/toast';
import { holders, shownGroups, type PageAgent, type PageSkill } from '@/lib/skills-page.mjs';

// The Company's Skills page (#2039; the approved design on the issue, at 390 and 1440): an Agent picker of chips, a search,
// and the Skills in four groups, each named by its own SKILL.md. With one Agent picked each Skill is that Agent's, with its
// switch; with All agents each Skill says who has it and opens to one switch per Agent. A switch saves at once through the
// same save an Agent's Skills tab in Settings makes (POST /api/agent-page, `skill:<name>`, which asks the Engine's own
// /api/skills/toggle and logs it), shows Saved beside it and a toast with Undo. A Skill of the Company's shared folder,
// which the Engine does not switch per profile, an Agent still on the Company's shared profile, and a person whose Role
// may not change Skills (`manage` false) have no switch: a Skill that is off says so, and why there is no switch is said once
// over the Skills it covers (#4459). A Skill every Agent has on says nothing of who has it. Its words
// come from the server component (skills.en.json), so no catalogue reaches the browser.
type Words=Record<string,string>;
type Model={agents:PageAgent[],skills:PageSkill[]};
const groupWord={company:'groupCompany',team:'groupTeam',learned:'groupLearned',builtin:'groupBuiltin'} as const;
// How long Saved stays beside a switch.
const savedFor=1800;

export default function SkillsList({company,model,manage,words}:{company:string,model:Model,manage:boolean,words:Words}) {
 const s=(key:string,...values:unknown[])=>(words[key]??key).replace(/\{(\d+)\}/g,(_,at)=>String(values[Number(at)]??''));
 const redraw=useSettingsRedraw();
 const [agent,setAgent]=useState<string|null>(null);
 const [query,setQuery]=useState('');
 const [opened,setOpened]=useState<Record<string,boolean>>({});
 const [expanded,setExpanded]=useState<string|null>(null);
 // What a switch set, by `<agent>:<skill>`, over the state the page was drawn with.
 const [on,setOn]=useState<Record<string,boolean>>({});
 const [busy,setBusy]=useState<Record<string,boolean>>({});
 // The switches saving now, read live: an Undo's closure keeps the busy state of the moment its toast was raised.
 const saving=useRef(new Set<string>());
 const [saved,setSaved]=useState<string|null>(null);
 const savedClock=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
 useEffect(()=>()=>clearTimeout(savedClock.current),[]);
 const search=useRef<HTMLInputElement>(null);
 const id=useId();
 const labels=Object.fromEntries(Object.entries(groupWord).map(([group,key])=>[group,s(key)]));
 const skills=model.skills.map(skill=>({...skill,on:Object.fromEntries(Object.entries(skill.on).map(([holder,state])=>[holder,on[`${holder}:${skill.name}`]??state]))}));
 const groups=shownGroups({agents:model.agents,skills},{agent,query,labels});
 const picked=model.agents.find(one=>one.id===agent)||null;
 // The Agents whose Skills the Engine did not answer for: the list says so, and counts nothing when it has none of them.
 const unread=model.agents.filter(one=>!one.read);
 const again=<button type="button" className="sk-clear" onClick={()=>redraw.inPlace()}>{s('skillsReadAgain')}</button>;
 const agentName=(holder:string)=>model.agents.find(one=>one.id===holder)?.name||'';

 async function flip(holder:string,skill:PageSkill,next:boolean,again=true) {
  const key=`${holder}:${skill.name}`;
  // The Skill in its holder's own words, when that Agent's SKILL.md of this name says others (PageSkill `as`).
  const title=skill.as?.[holder]?.title??skill.title;
  if(saving.current.has(key)) return;
  saving.current.add(key);
  setBusy(was=>({...was,[key]:true})); setOn(was=>({...was,[key]:next}));
  let ok=false;
  // Saved, but the Engine could not ask the open Conversations to read their skills again (the Settings save says so too).
  let openKept=false;
  try {
   const answer=await fetch('/api/agent-page',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({company,agent:holder,changes:{[`skill:${skill.name}`]:next?'on':'off'}})});
   ok=answer.ok;
   if(ok) openKept=await answer.json().then((said:{openKept?:unknown})=>said?.openKept===true,()=>false);
  } catch { ok=false; }
  saving.current.delete(key);
  setBusy(was=>({...was,[key]:false}));
  if(!ok) {
   setOn(was=>({...was,[key]:!next}));
   toast(s('switchFailed',title,agentName(holder)),{icon:'x'});
   return;
  }
  // The browser keeps a page seen before for minutes: read again, so coming back shows the switch as it was left.
  redraw.inPlace();
  clearTimeout(savedClock.current); setSaved(key);
  savedClock.current=setTimeout(()=>setSaved(was=>was===key?null:was),savedFor);
  // A toast's Undo is used once: pressed again while it saves, or after, it does nothing.
  let used=false;
  const said=s(openKept?(next?'turnedOnOpenKept':'turnedOffOpenKept'):next?'turnedOn':'turnedOff',title,agentName(holder));
  // The Skill reviews need goes on for good (#5018): its Undo would be refused.
  toast(said,again&&!skill.needed?{action:{label:s('undo'),undoes:true,run:()=>{ if(used) return; used=true; void flip(holder,skill,!next,false); }}}:{});
 }

 // The control a Skill has for one Agent: its switch; or, where it has none, Off when it is off and, on the row of an Agent
 // that differs from the ones beside it, why.
 function control(holder:PageAgent,skill:PageSkill,label:string) {
  const key=`${holder.id}:${skill.name}`;
  const state=skill.on[holder.id]===true;
  if(!manage||skill.shared||!holder.own) return <span className="sk-state">{!state&&<span>{s('off')}</span>}{manage&&!skill.shared&&!picked&&<span className="sk-why">{s('whyNotOwn')}</span>}</span>;
  if(skill.needed&&state) return <span className="sk-state"><span className="sk-why">{s('whyNeeded')}</span></span>;
  return <span className="sk-ctl">
   {saved===key&&<span className="sk-saved"><ShellIcon name="check"/>{s('saved')}</span>}
   <button type="button" className="switch" role="switch" aria-checked={state} aria-label={label} aria-busy={busy[key]||undefined} onClick={()=>void flip(holder.id,skill,!state)}/>
  </span>;
 }

 const toggleGroup=(group:string,open:boolean)=>setOpened(was=>({...was,[group]:!open}));
 const clear=()=>{ setQuery(''); search.current?.focus(); };

 return <div className="sk-page">
  <div className="sk-chips" role="group" aria-label={s('agentPicker')}>
   <button type="button" className="sk-chip" aria-pressed={agent===null} onClick={()=>{ setAgent(null); setExpanded(null); }}>{s('allAgents')}</button>
   {model.agents.map(one=><button key={one.id} type="button" className="sk-chip" aria-pressed={agent===one.id} onClick={()=>{ setAgent(one.id); setExpanded(null); }}>
    <AgentFace agent={one.id} size={22}/><span dir="auto">{one.name}</span></button>)}
  </div>
  <label className="sk-search"><ShellIcon name="search"/><span className="sr-only">{s('searchLabel')}</span>
   <input ref={search} type="search" value={query} placeholder={s('searchPlaceholder')} onChange={event=>setQuery(event.target.value)} enterKeyHint="search" autoComplete="off" spellCheck={false}/></label>
  {manage&&picked?.read&&!picked.own&&<p className="sk-why">{s('whyNotOwn')}</p>}
  {!picked&&unread.length>0&&unread.length<model.agents.length&&<div className="sk-empty" role="status"><p>{s('skillsSomeNotRead',unread.map(one=>one.name).join(', '))}</p>{again}</div>}
  {(picked?!picked.read:unread.length===model.agents.length)?<div className="sk-empty" role="status"><p>{s('skillsNotRead')}</p>{again}</div>
   :groups.length===0?<div className="sk-empty" role="status"><p>{s('noSkillMatches')}</p><button type="button" className="sk-clear" onClick={clear}>{s('clearSearch')}</button></div>
   :groups.map(({group,items,count,on:onCount,open:atFirst})=>{
    const open=query?true:opened[group]??atFirst;
    const body=`${id}-${group}`;
    return <section key={group} className="sk-group" aria-labelledby={`${body}-h`}>
     <h2 className="sk-group__h" id={`${body}-h`}><button type="button" aria-expanded={open} aria-controls={body} disabled={!count} onClick={()=>toggleGroup(group,open)}>
      <span className="sk-group__t">{labels[group]}</span>
      <span className="sk-group__n num">{picked?s('onOf',onCount,count):count}</span>
      {count>0&&<ShellIcon name={open?'up':'chevronDown'} className="sk-group__c"/>}</button></h2>
     {open&&manage&&picked?.own&&items.some(({skill})=>skill.shared)&&<p className="sk-why">{s('whyShared')}</p>}
     {open&&count>0&&<ul className="sk-list" id={body}>{items.map(({skill,raw})=>{
      const text=<span className="sk-text">
       <span className="sk-title"><bdi>{skill.title}</bdi></span>
       {skill.description&&<span className="sk-desc"><bdi>{skill.description}</bdi></span>}
       {raw&&<span className="sk-raw">{s('alsoCalled',skill.name)}</span>}
      </span>;
      if(picked) return <li key={skill.name} className="sk-row">{text}{control(picked,skill,s('switchFor',skill.title,picked.name))}</li>;
      const who=holders(skill,model.agents);
      const has=model.agents.filter(one=>Object.hasOwn(skill.on,one.id));
      const shown=expanded===skill.name;
      return <li key={skill.name} className="sk-row sk-row--all">
       <button type="button" className="sk-open" aria-expanded={shown} onClick={()=>setExpanded(shown?null:skill.name)}>
        <span className="sk-text">
         <span className="sk-title"><bdi>{skill.title}</bdi></span>
         {raw&&<span className="sk-raw">{s('alsoCalled',skill.name)}</span>}
         {who.kind!=='all'&&<span className="sk-who"><span className="sk-faces" aria-hidden="true">{has.filter(one=>skill.on[one.id]).slice(0,8).map(one=><AgentFace key={one.id} agent={one.id} size={18}/>)}</span>
          <span>{who.kind==='none'?s('offAll'):s('onSome',who.on,who.total)}</span></span>}
        </span>
        <ShellIcon name={shown?'up':'chevronDown'} className="sk-row__c"/>
       </button>
       {shown&&<div className="sk-more">
        {skill.description&&<p className="sk-desc"><bdi>{skill.description}</bdi></p>}
        {manage&&skill.shared&&<p className="sk-why">{s('whyShared')}</p>}
        <ul className="sk-agents">{has.map(one=><li key={one.id} className="sk-agent"><AgentFace agent={one.id} size={22}/><span className="sk-agent__n" dir="auto">{one.name}</span>{control(one,skill,s('switchFor',skill.as?.[one.id]?.title??skill.title,one.name))}</li>)}</ul>
       </div>}
      </li>;
     })}</ul>}
    </section>;
   })}
 </div>;
}
