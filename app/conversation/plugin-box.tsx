'use client';
import { readOrder } from '@/lib/read-order';
import { useContext, useEffect, useId, useState, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { useAppsReader } from '@/app/apps-sheet-open';
import { ShellIcon } from '@/components/shell-icon';
import { named } from '@/lib/bidi';
import type { PluginOffer, PluginOffered } from '@/lib/engine/agent-plugin-offers.mjs';
import { boxOfEach, ChatSay, letGo, presses, RequestBox, setPress, usePress, usePressers } from '@/app/conversation/request-box';
import en from '@/lib/messages/plugin-box.en.json';

// The box an Agent puts in its reply when a plugin of Hermes's own catalogue has the tool it is missing (#4564, ADR 0087): the
// App's box with a plugin's rows. Every reader sees what it adds, who keeps it, its tier, what the security check found, the keys
// it needs and that its code runs beside the Company's sign-ins, all read by the Engine from the plugin's name
// (gtmworks-plugin/plugin_box.py). An Administrator types its keys here and presses Install: they go to gtmworks's server and from
// there to the Agent's Engine (/api/agent-plugins), never into a message. The Engine is then asked whether it still answers and
// whether the plugin runs; one that does not is switched off again and the box says so. While the Turn waits, the same Turn carries
// on once the plugin runs; a box pressed later sends one short message, as an App's does.

const say=(key:string,...values:unknown[])=>(en as Record<string,string>)[key].replace(/\{(\d+)\}/g,(_,index)=>String(values[Number(index)]??''));
/** What a refused press says, where it is not the Engine's own sentence. */
const refusals:Record<string,string>={agentPluginNotOwn:'notOwn',agentPluginNotAllowed:'notAllowed',agentPluginHeldOff:'off',moved:'moved',dangerous:'blocked'};
const shown=4;

type Box={company:string,agent:{id:string,name:string},card:string,plugin:PluginOffer&Partial<PluginOffered>,live?:boolean,waits?:boolean,writer:boolean,leave?:()=>Promise<string|null>};
export function PluginBox({installed=false,...box}:Box&{installed?:boolean}) {
 const {plugin}=box;
 if(installed&&!plugin.already) return <Frame plugin={plugin} done/>;
 return installed||plugin.why?<Frame plugin={plugin} done={false} closed={plugin.why==='broken'?<Broken pressed={pressKey(box.card,plugin.id)}/>:say(plugin.why??'already')}/>:<PluginPress {...box}/>;
}
// A press is its own box's: another box of the same plugin neither shows it nor tells the Agent of it.
const pressKey=(card:string,plugin:string)=>`${card}:${plugin}`;
/** That it did not run and is switched off, with why in the Engine's words. The closed card does not carry them: they are in the
 * press's own answer, which can come after the reply went on (#4951). */
function Broken({pressed}:{pressed:string}) {
 const press=usePress(pressed); const why=press?.error==='broken'?press.why:'';
 return <>{say('broken')}{why&&<> <bdi dir="auto">{why}</bdi></>}</>;
}
/** What it adds, the first few by name. */
function added({tools,skills,servers}:PluginOffer) {
 const all=[...tools,...skills.map(one=>say('skill',one)),...servers.map(one=>say('server',one))];
 const some=new Intl.ListFormat('en',{type:'conjunction'}).format(all.slice(0,shown));
 return !all.length?'':say('adds',all.length>shown?say('more',all.slice(0,shown).join(', '),all.length-shown):some);
}
function Frame({plugin,typing=false,...box}:{plugin:PluginOffer,typing?:boolean}&Omit<Parameters<typeof RequestBox>[0],'tile'|'title'|'named'|'words'|'use'|'facts'>) {
 const {check}=plugin; const adds=added(plugin); const needs=plugin.keys.filter(one=>!one.set).map(one=>one.name);
 return <RequestBox {...box} named={plugin.id} words={{done:say('installed'),who:names=>named(say,'who',names)}}
  tile={<span className="tool-tile tool-tile--lg" aria-hidden><ShellIcon name="plug"/></span>} title={<bdi dir="auto">{plugin.name}</bdi>} use={plugin.description&&<span dir="auto">{plugin.description}</span>}
  facts={<div className="app-box__facts">
   <p>{say(plugin.tier)}{plugin.maintainer&&<>{' · '}{named(say,'keeper',plugin.maintainer)}</>}</p>
   {adds&&<p><bdi dir="ltr">{adds}</bdi></p>}
   {check&&check.found.length>0?<details><summary>{say('found')}</summary><ul dir="ltr">{check.found.map((one,at)=><li key={at}>{one}</li>)}</ul></details>:check&&<p>{say('passed')}</p>}
   {!typing&&needs.length>0&&<p><bdi dir="ltr">{say('needs',needs.join(', '))}</bdi></p>}
   <p className="app-box__care"><ShellIcon name="shield"/>{say('beside')}</p>
  </div>}/>;
}
function PluginPress({company,agent,card,plugin,live=false,waits=false,writer,leave}:Box) {
 const {t}=useI18n(); const chatSay=useContext(ChatSay); const {person}=useAppsReader(company); const field=useId();
 const key=pressKey(card,plugin.id); const press=usePress(key);
 const [now,setNow]=useState<{on:boolean,why:string,trying:boolean}|null>(null);
 const [keys,setKeys]=useState<Record<string,string>>({}); const [warned,setWarned]=useState(false);
 const [leaving,setLeaving]=useState(false); const [refused,setRefused]=useState('');
 // A box its reply left may have been pressed since, by anyone: what the Agent has is asked before a button is drawn.
 const [read,setRead]=useState(waits); const [reads]=useState(readOrder);
 useEffect(()=>{
  if(waits) return;
  return reads.ask(()=>fetch(`/api/agent-plugins?${new URLSearchParams({company,agent:agent.id})}`,{cache:'no-store'}).then(answer=>answer.ok?answer.json() as Promise<{plugins:{name:string,on:boolean,why:string,trying:boolean}[]}>:null),
   answer=>{ setNow(answer.plugins.find(one=>one.name===plugin.id&&!one.trying)??null); setRead(true); },{failed:()=>{ setNow(null); setRead(true); }});
 },[waits,company,agent.id,plugin.id,reads]);
 const done=press?.at==='connected'||!press&&!!now?.on&&!now.why;
 const pressable=usePressers(company,person); const pressers=read?pressable:null;
 // A press that installed it after its Turn went on tells the Agent once, from whichever box shows it then.
 const tell=press?.at==='connected'&&!press.told&&!live&&writer;
 useEffect(()=>{
  const held=presses.get(key);
  if(!tell||!held||held.told||!chatSay) return;
  letGo(key,'told'); chatSay(say('carryOn',plugin.id));
 },[tell,key,plugin.id,chatSay]);
 useEffect(()=>{ if(waits&&press?.at==='connected'&&!press.told) letGo(key,'told'); },[waits,key,press]);
 const installing=press?.at==='connecting'; const fields=plugin.keys.filter(one=>!one.set); const ready=plugin.keys.filter(one=>one.set).map(one=>one.name);
 const install=async()=>{
  if(installing) return;
  if(!warned&&fields.some(one=>!keys[one.name]?.trim())) { setWarned(true); return; }
  setWarned(false); setRefused(''); setPress(key,{at:'connecting'});
  let failure:{error:string,why?:string}={error:'failed'};
  try {
   const typed=Object.fromEntries(Object.entries(keys).map(([name,value])=>[name,value.trim()]).filter(([,value])=>value));
   const answer=await fetch('/api/agent-plugins',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,action:'install',agent:agent.id,plugin:plugin.id,commit:plugin.commit,keys:typed})});
   const body=await answer.json() as {state?:string,error?:string,why?:string,said?:string};
   if(answer.ok) setKeys({});
   // One that is there already is what was asked for.
   if(answer.ok&&body.state==='on'||body.error==='agentPluginExists') { setPress(key,{at:'connected'}); return; }
   failure=answer.ok?{error:'broken',why:body.why}:{error:body.error==='agentPluginKept'?refusals[body.why??'']??'kept':body.error??'failed',why:body.said};
  } catch { /* said below */ }
  setPress(key,{at:'failed',...failure});
 };
 const later=leave&&writer?async()=>{ if(leaving) return; setLeaving(true); setRefused(''); const failed=await leave(); if(failed) { setLeaving(false); setRefused(failed); } }:undefined;
 // Installed and switched off again: nothing is left to press here, and the box says what happened.
 const stopped=press?.at==='failed'&&press.error==='broken'?<Broken pressed={key}/>:now&&!press&&!done?say('off'):undefined;
 const word=press?.at==='failed'?press.error??'failed':'';
 const why:ReactNode=refused?t(refused):word==='agentsOlder'?t('agentsOlder'):word?<>{say(refusals[word]??(word in en?word:'failed'),agent.name)}{word==='kept'&&press?.why&&<> <bdi dir="auto">{press.why}</bdi></>}</>:warned?say('without'):undefined;
 return <Frame plugin={plugin} done={done} closed={stopped} typing={!!pressers?.may} pressers={pressers} left={later?{label:say('later'),run:()=>void later(),busy:leaving}:undefined} error={why}>
  <form className="app-box__form" onSubmit={event=>{ event.preventDefault(); void install(); }}>
   {fields.map((one,at)=><label key={one.name} className="app-box__field"><span>{one.says?<><bdi dir="auto">{one.says}</bdi> (<bdi dir="ltr">{one.name}</bdi>)</>:<bdi dir="ltr">{one.name}</bdi>}{one.url&&<> <a className="link-btn" href={one.url} target="_blank" rel="noopener noreferrer">{say('getKey')}</a></>}</span>
    <input className="set-input" type="password" autoComplete="off" dir="ltr" readOnly={installing} aria-describedby={at===fields.length-1?`${field}-hint`:undefined} aria-invalid={warned&&!keys[one.name]?.trim()||undefined}
     value={keys[one.name]??''} onChange={event=>{ const next=event.target.value; setWarned(false); setKeys(held=>({...held,[one.name]:next})); }}/></label>)}
   {fields.length>0&&<p className="app-box__hint" id={`${field}-hint`}>{named(say,'private',agent.name)}</p>}
   {ready.length>0&&<p className="app-box__hint"><bdi dir="ltr">{say('has',ready.join(', '))}</bdi></p>}
   <div className="card__actions">
    <button type="submit" className="btn btn--primary" aria-label={installing?undefined:say('installLabel',plugin.name,agent.name)} aria-disabled={installing}>{say(installing?'installing':'install')}</button>
    {later&&!installing&&<button type="button" className="btn btn--secondary" aria-disabled={leaving} onClick={()=>void later()}>{say('later')}</button>}
   </div>
  </form>
 </Frame>;
}

/** The plugins a reply offered (its steps' `plugins`): one box for each, as its last call left it, installed if any of them did. */
export function PluginBoxes({plugins,...box}:{plugins:PluginOffered[],company:string,agent:{id:string,name:string},writer:boolean}) {
 return boxOfEach(plugins,plugin=>plugin.id,plugin=>plugin.installed).map(plugin=><PluginBox key={plugin.id} {...box} card={plugin.card} plugin={plugin} installed={plugin.installed}/>);
}
