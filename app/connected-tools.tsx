'use client';
// An Agent's "Connected tools" in its details' Activity tab (#204; design-reference: activityHTML's toolsSec, noToolsText,
// the manage-tools, disconnect and connect cases, connectTool). The rows are the apps of this Agent's own Engine profile
// and the listed apps it was made to use and lacks (lib/company-apps.mjs readAgentTools), read from GET /api/company-apps
// after the section is drawn, so no page waits on the Engine (#201). The Owner
// has Manage, which turns each row that is there into Disconnect, and Connect on a row not connected: the same sign-in
// as Settings, Apps for this Agent only (app/app-sign-in.ts). /api/company-apps checks the Owner again and logs both.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from '@/lib/link';
import { ShellIcon } from '@/components/shell-icon';
import { AppTile } from '@/components/app-tile';
import { useI18n } from '@/lib/i18n-client';
import { settingsHref } from '@/lib/settings-sections.mjs';
import { toast } from '@/app/toast';
import { signInToApp } from '@/app/app-sign-in';
import { removeAgentApp } from '@/app/agent-app-remove';
import { appsChanged, onForAnother, useAppsChanges, useAppsFollowed, useHeldApps, warmApps } from '@/app/company-apps-read';
import { useAppsReader, useAppsSheet } from '@/app/apps-sheet-open';
import { useAgentToolsRead, settledState, type AgentToolItem } from '@/app/agent-tools-read';
import type { AppState } from '@/lib/app-catalogue.mjs';
import type { AppItem } from '@/app/settings-apps-client';
import { TryAgain } from './try-again';

export type { AgentToolItem };
// The state the sheet holds for one App and this Agent (#1592), or undefined when the sheet has not read it.
const sheetStateOf=(held:AppItem[]|null|undefined,agent:string,key:string):AppState|null|undefined=>
 held?.find(item=>item.key===key)?.agents.find(one=>one.id===agent)?.state;
type State=AgentToolItem['state']|'connecting';

export function ConnectedTools({company,agent,owner,tools:given,tests=true,slug,canOpen=false}:{company:string,agent:string,owner:boolean,tools?:AgentToolItem[]|null,tests?:boolean,slug?:string,canOpen?:boolean}) {
 const {t}=useI18n(); const openSheet=useAppsSheet(); const reader=useAppsReader(company);
 const [managing,setManaging]=useState(false); const [states,setStates]=useState<Record<string,State>>({}); const [error,setError]=useState('');
 const manage=useRef<HTMLButtonElement>(null);
 // A sign-in still followed when the panel goes is cancelled, and the person told of a window left open (app/app-sign-in.ts).
 const following=useRef(new Set<AbortController>());
 useEffect(()=>{ const open=following.current; return ()=>open.forEach(controller=>controller.abort()); },[]);
 // The list, each App's own test and a way to read again (app/agent-tools-read.ts, #770); a Conversation's details ask no
 // test (#3892), so an App whose state is not known there has no state line (#4835).
 const {tools,tested,reload}=useAgentToolsRead({company,agent,given,tests});
 // The apps sheet's store changes after a connect there (#458: a tool that needs a token is connected on its page), so
 // the Agent's tools are read again, and a row left Not connected by that handoff shows what the read says.
 const held=useHeldApps(reader); useAppsFollowed(reader);
 // After a handoff the row takes the sheet's state for the App handed off (#1592): the sheet tests every App itself, and
 // the Engine takes one Company's tests one at a time. A handed-off App's row is read again only when its own state on
 // the sheet changes — the sheet reading its apps as it opens, then each of its tests — so the sheet's other results cost
 // this Agent no read and no test. A change made here keeps its own row.
 const [handedOff,setHandedOff]=useState<ReadonlySet<string>>(()=>new Set()); const seen=useRef(new Map<string,AppState|null|undefined>());
 const handOff=(key:string)=>{ seen.current.set(key,sheetStateOf(held,agent,key)); setHandedOff(now=>new Set(now).add(key)); };
 useEffect(()=>{
  const loaded=Array.isArray(held);
  for(const key of handedOff) {
   const state=sheetStateOf(held,agent,key); const last=seen.current.get(key);
   // A handed-off App a loaded sheet no longer lists was removed with its last profile: that is a change, and its read drops the row.
   const gone=loaded&&state===undefined&&last!==undefined;
   if(gone||(state!==undefined&&state!==last)) { seen.current.set(key,state); reload(); }
  }
 },[held,agent,handedOff,reload]);
 // An App the sheet's list shows this Agent holding that its own list lacks (#2697: added from Connect apps, in this tab
 // or another) reads the Agent's list again, once for each such set of Apps, so it shows without a reload.
 const lacking=Array.isArray(held)&&tools?held.filter(item=>{ const state=item.agents.find(one=>one.id===agent)?.state; return state!=null&&state!=='off'; })
  .map(item=>item.key).filter(key=>!handedOff.has(key)&&!tools.some(tool=>tool.key===key&&tool.state!=='missing')).sort().join(','):'';
 // Asked once more on each later App change: a read that still lacks it (the Engine's read failed and an older list
 // answered) is never the last word on it.
 const changed=useAppsChanges();
 const askedFor=useRef('');
 useEffect(()=>{ const ask=`${lacking}|${changed}`; if(given!==undefined||!lacking||askedFor.current===ask) return; askedFor.current=ask; reload(); },[lacking,changed,given,reload]);
 // Connect asks the Company's list whether another Agent is signed in already and how a server a person added signs in
 // (#4487, #4517), and no page reads that list by itself since #4513: it is read once a row offers Connect.
 const offers=owner&&!!tools?.some(tool=>tool.state==='missing'); const {person}=reader;
 useEffect(()=>{ if(offers) warmApps({company,person}); },[offers,company,person]);
 const stateOf=(tool:AgentToolItem):State=>{
  const own=states[tool.key];
  if(own) return own;
  // A handed-off App reads the state the sheet already tested for this Agent, while the hand-off lasts. The sheet's off
  // and checking are no answers: a missing App keeps its Connect, a turned-off one its row's state, and an App still
  // being tested keeps what this Agent's own test said.
  const sheet=handedOff.has(tool.key)?sheetStateOf(held,agent,tool.key):undefined;
  if(sheet!==undefined&&sheet!==null&&sheet!=='off'&&sheet!=='checking') return sheet;
  return settledState(tool,tested);
 };
 const set=(key:string,state:State)=>setStates(now=>({...now,[key]:state}));

 const connect=async(tool:AgentToolItem)=>{
  if(stateOf(tool)!=='missing') return;
  setError(''); set(tool.key,'connecting');
  const controller=new AbortController(); following.current.add(controller);
  const result=await signInToApp({company,agent,app:tool.key,name:tool.name,shared:onForAnother(held,tool.key,agent),auth:held?.find(item=>item.key===tool.key)?.auth,signal:controller.signal,openApp:key=>openSheet?.(null,key,agent)});
  following.current.delete(controller);
  if(controller.signal.aborted) return;
  if('state' in result) { if(result.state==='manual') { handOff(tool.key); setStates(now=>{ const rest={...now}; delete rest[tool.key]; return rest; }); return; } set(tool.key,'connected'); toast(t('connectConnected',tool.name)); void appsChanged(reader,{tests}); }
  else { set(tool.key,'missing'); setError(t(result.error,tool.name)); }
 };
 const disconnect=async(tool:AgentToolItem)=>{
  setError('');
  const done=await removeAgentApp({company,agent,app:tool.key});
  if(!done) { setError(t('agentToolsFailed')); return; }
  set(tool.key,'missing'); toast(t('agentToolDisconnected',tool.name),{icon:'x'}); void appsChanged(reader,{tests});
  manage.current?.focus();
 };

 // A row has at most one state line, drawn under its description inside the text column, and at most one button at its
 // end (#2482): a long state line beside the description left it a column a few letters wide.
 const stateParts=(tool:AgentToolItem):{line:ReactNode,button:ReactNode}=>{
  const state=stateOf(tool);
  const line=(text:string,wait=false,icon?:ReactNode)=><span className={wait?'panel-row__meta panel-row__meta--wait':'panel-row__meta'}>{icon}{text}</span>;
  if(state==='connecting') return {line:line(t('connectConnecting')),button:null};
  if(state==='missing') return owner?{line:null,button:<button type="button" className="btn btn--primary btn--sm" onClick={()=>void connect(tool)}>{t('connectDo')}</button>}
   :{line:line(t('agentToolMissing')),button:null};
  if(managing&&owner) return {line:null,button:<button type="button" className="link-btn" onClick={()=>void disconnect(tool)}>{t('agentToolDisconnect')}</button>};
  // Its own test has not answered yet (#770), in the row's waiting style. A part that asks no test (#3892) knows nothing
  // of this App's state and has no answer to wait for, so its row is the name and the description alone (#4835).
  if(state==='checking') return {line:tests?line(t('agentToolChecking'),true):null,button:null};
  if(state==='turnedOff') return {line:line(t('agentToolOff')),button:null};
  // A sign-in that stopped working, as Settings, Apps shows it (the reference has no such state).
  if(state==='attention') return {line:line(t('agentToolAttention'),true),button:null};
  // On for it and never signed in to (#1362): it waits for its first sign-in, nothing broke.
  // The Owner signs in on the app's page in the sheet, for this Agent; the row takes the sheet's state from then on.
  if(state==='waiting') return {line:line(t('agentToolWaiting'),true),button:owner&&openSheet?<button type="button" className="btn btn--secondary btn--sm" aria-label={t('agentToolSignInTo',tool.name)} onClick={event=>{ handOff(tool.key); openSheet(event.currentTarget,tool.key,agent); }}>{t('agentToolSignIn')}</button>:null};
  // The Engine gave no answer to this app's test, so the row says it was not checked, never that it needs a new sign-in (#1025).
  if(state==='unchecked') return {line:line(t('agentToolUnchecked'),true),button:null};
  return {line:line(t('agentToolConnected'),false,<ShellIcon name="check"/>),button:null};
 };
 const body=tools===undefined?null:tools===null?<div className="panel-card"><p className="panel-empty"><span>{t('agentToolsUnreadable')}</span>{given===undefined&&<> <TryAgain again={reload}/></>}</p></div>
  :!tools.length?<div className="panel-card"><p className="panel-empty">{t('agentNoTools')}</p></div>
  :<ul className="panel-card">{tools.map(tool=>{ const {line,button}=stateParts(tool); return <li key={tool.key} className="panel-row" id={slug?`set-app-${tool.key}`:undefined}><AppTile app={tool}/><span className="panel-row__text">
    <span className="panel-row__t">{slug&&canOpen?<Link className="link-btn" id={`set-app-open-${tool.key}`} href={settingsHref(slug,'apps',{app:tool.key})}><bdi>{tool.name}</bdi></Link>:<bdi>{tool.name}</bdi>}</span>
    <span className="panel-row__d">{stateOf(tool)==='missing'?t('agentToolMissingLine',tool.use):tool.use}</span>{line}</span>{button}</li>; })}</ul>;
 return <section className="dp-sec dp-tools"><h3 className="dp-label"><span>{t('agentTools')}</span>
  {owner&&!!tools?.length&&<button ref={manage} type="button" className="link-btn" aria-pressed={managing} onClick={()=>{ setManaging(on=>!on); manage.current?.focus(); }}>{t(managing?'agentToolsDone':'agentToolsManage')}</button>}</h3>
  {body}
  {error&&<p className="dp-tools__err" role="alert">{error}</p>}
 </section>;
}
