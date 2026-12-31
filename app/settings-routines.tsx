'use client';
import { readOrder } from '@/lib/read-order';
import { withinLimit } from '@/lib/within-limit';
import { useCallback, useEffect, useRef, useState, useTransition, type ReactNode } from 'react';
import { useParams } from 'next/navigation';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { AgentsOlder, agentsOlder } from './agents-older';
import { AgentFace } from '@/components/agent-face';
import { cronOf, formOf, fullTimeOf, inZone, onceFormOf, scheduleLabel, whenOf, type ScheduleForm } from '@/lib/routine-schedule.mjs';
import type { ScheduleDraft } from '@/lib/routine-sentence.mjs';
import type { AgentRoutines, RoutineAction, RoutineChoices } from '@/lib/agent-routines.mjs';
import type { Routine, RoutineLastResult } from '@/lib/engine.mjs';
import type { NewReader } from '@/lib/agent-seers.mjs';
import { readRuns, RunHistory, useReaderZone, type RunsPart } from './routine-runs';
import { Head } from './settings-page-parts';
import { SettingsIcon } from './settings-icons';
import { toast } from './toast';
import { counted } from '@/lib/i18n.mjs';
import { useSettingsRedraw } from './settings-redraw';
import { browserZone } from '@/lib/time-zone.mjs';
import { useSettingsList } from './settings-list-bar';
import { byText } from '@/lib/settings-list.mjs';
import { saveFormKey } from '@/lib/save-key';
import { focusBack, whileSaving } from './while-saving';
import { useKeptText } from './kept-text';
import { LookFact } from './routine-look';
import { StartsFact } from './routine-starts';
import { RoutineFacts, RoutineOptionsForm } from './routine-options';
import { RoutineAsk } from './routine-ask';
import { BlueprintPicker } from './routine-blueprints';
import { RowOpener, useOpenRow } from './row-opener';
import { CauseFix, routineCauseKey } from './run-cause';
import { named } from '@/lib/bidi';
import { TryAgain } from './try-again';

type T=ReturnType<typeof useI18n>['t'];
// The row a Routine was just made in (#205, #1782) keeps the one flash class for this long, in Settings and in the Agent's
// details: both lists mark a new row, and the CSS in app/shell/details.css draws it, animation or not.
const flashFor=1500;
// Settings marks a row by its Agent and its Routine together: two Agents' Engine profiles may each hold a job of the same id,
// and only the one the line or the add is about is marked.
const flashKey=(agent:string,id:string)=>`${agent}\n${id}`;
export function useFlash() {
 const [flash,setFlash]=useState<string|null>(null);
 useEffect(()=>{ if(!flash) return; const timer=setTimeout(()=>setFlash(null),flashFor); return ()=>clearTimeout(timer); },[flash]);
 return [flash,setFlash] as const;
}
// A row brought into view at once, its own switch taking the focus where asked: a Routine just added from Settings (#1782)
// and the newest Routine "See it in details" opens (#205). Reduced motion scrolls instantly, as the reference does.
export function revealRoutine(row:HTMLElement|null,focus=false) {
 if(!row) return;
 row.scrollIntoView({block:'nearest',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
 if(focus) (row.querySelector<HTMLElement>(':scope > .switch')??row).focus({preventScroll:true});
}

// The Routine an add in Settings just made, until its row is drawn and marked (#1782). Kept out of the list's own state:
// the read that draws the row is the page read afresh (app/settings-redraw.ts), and a list mounted anew, as when a section
// is reached again or the tree above it changes, would forget a ref of its own (#3140, #3160). One add at a time; a row
// not drawn within `madeFor` (the person left, or the read failed) is not marked later, on another visit.
const madeFor=30000;
let justMade:{company:string,id:string,at:number}|null=null;

// Recurring tasks (#31; design-reference/app.js: sovRoutinesHTML, routineRowHTML). Every Routine of every Agent the
// reader sees, grouped by Agent, main Agent first, read from each Agent's own Engine profile. The Owner and the Managers
// switch one off or on, run one now, change when it runs, delete it, or add one; anyone else reads them, each marked On
// or Off. Every change goes through /api/agent-routines, which the database checks and logs.
export function RoutinesSection({company,person='',state,agents,canManage,canWrite=canManage,now,agent:wantedAgent,routine:wantedRoutine,retry}:{retry?:ReactNode,company:string,person?:string,state:'found'|'noEngine'|'failed'|'invalid',agents:AgentRoutines[],canManage:boolean,canWrite?:boolean,now:string,agent?:string,routine?:string}) {
 const {t}=useI18n();
 const withAny=agents.filter(agent=>agent.routines?.length);
 const all=withAny.reduce((count,agent)=>count+(agent.routines?.length??0),0);
 const on=withAny.reduce((count,agent)=>count+(agent.routines?.filter(routine=>routine.on).length??0),0);
 const [adding,setAdding]=useState<string|null>(null);
 // A Routine made from one of the Engine's blueprints (#3707): its own form, for the Agent chosen in it.
 const [fromBlueprint,setFromBlueprint]=useState(false);
 // The Add that opened the form takes the focus back once it closes (#1782): while the new row is on its way, or when the
 // read that would draw it fails, the person stays on a control rather than on the page's body. A drawn row takes it next.
 const opener=useRef<string|null>(null);
 const open=(agent:string)=>{ opener.current=agent; setAdding(agent); };
 const blueprintOpener=useRef(false);
 useEffect(()=>{
  if(fromBlueprint||!blueprintOpener.current) return;
  blueprintOpener.current=false; document.getElementById('rt-bp')?.focus();
 },[fromBlueprint]);
 useEffect(()=>{
  if(adding!==null||opener.current===null) return;
  const agent=opener.current; opener.current=null;
  (document.getElementById(`rt-add-${agent}`)??document.getElementById('rt-add'))?.focus();
 },[adding]);
 // The row the add made is drawn when the page is read again; then it is brought into view and marked, its switch focused
 // (#1782), so a Routine added to an Agent far down the list is found without a search. The mark starts with the row, not
 // with the answer, so a slow read does not eat its moment.
 const [flash,setFlash]=useFlash();
 useEffect(()=>{
  if(justMade&&Date.now()-justMade.at>madeFor) justMade=null;
  const id=justMade?.company===company?justMade.id:null;
  if(!id) return;
  const owner=agents.find(agent=>agent.routines?.some(routine=>routine.id===id));
  if(!owner) return;
  const row=document.getElementById(`rt-${id}`)?.closest<HTMLElement>('.rt-row');
  if(!row) return;
  justMade=null; setFlash(flashKey(owner.agent,id)); revealRoutine(row,true);
 },[company,agents,setFlash]);
 // A Routine an Activity log line opened (#3370): its own row is brought into view, open, and marked, so the line lands on the
 // thing it names. The row is found by the Engine's own id of the Routine (#3384), which a renamed Routine keeps and a
 // same-named one never takes; a Routine deleted since has no row.
 const revealed=useRef(false);
 useEffect(()=>{
  if(revealed.current||!wantedRoutine) return;
  const owner=(wantedAgent?agents.filter(each=>each.agent===wantedAgent):agents).find(each=>each.routines?.some(routine=>routine.id===wantedRoutine));
  const found=owner?.routines?.find(routine=>routine.id===wantedRoutine);
  if(!owner||!found) return;
  // The row is looked for in this section's own group of that Agent: the Agent's details draw the same Routine's row with
  // the same `data-rt`, and the first such row in the page may be theirs, not this one.
  const group=document.getElementById(`rt-h-${owner.agent}`)?.closest('section');
  const row=[...group?.querySelectorAll<HTMLElement>('.rt-row')??[]].find(each=>each.dataset.rt===found.id);
  if(!row) return;
  revealed.current=true; setFlash(flashKey(owner.agent,found.id)); revealRoutine(row);
 },[agents,wantedAgent,wantedRoutine,setFlash]);
 // How many run is new information beside the name; how to make one is the page's optional help (#614).
 const count=withAny.length?t(...counted('settingsRoutinesCount',withAny.length,on,all,withAny.length)):undefined;
 const addable=agents.filter(agent=>agent.state==='found');
 // The head's Add a task is for an Agent that has no Routine yet, so no section of its own to add from.
 const add=canManage&&addable.some(agent=>!agent.routines?.length)&&adding===null?<button type="button" className="link-btn" id="rt-add" onClick={()=>open(addable.find(agent=>!agent.routines?.length)!.agent)}>{t('routineAdd')}</button>:null;
 const blueprint=canManage&&addable.length>0&&!fromBlueprint&&adding===null?<button type="button" className="link-btn" id="rt-bp" onClick={()=>{ blueprintOpener.current=true; setFromBlueprint(true); }}>{t('routineFromBlueprint')}</button>:null;
 const extra=add||blueprint?<>{blueprint}{add}</>:undefined;
 const unread=agents.filter(agent=>agent.state!=='found');
 // The search, sort and filter of Settings' long lists (#3427, app/settings-list-bar.tsx): a Routine is found by its name,
 // what it asks and its Agent's name; each Agent's Routines are in their own order, by name or by their next run (none
 // last); and filtered to the Routines on or off. The Agents stay the groups, each with the Routines left of it.
 type Listed={agent:string,routine:Routine};
 const listed:Listed[]=withAny.flatMap(agent=>agent.routines!.map(routine=>({agent:agent.agent,routine})));
 const names=Object.fromEntries(agents.map(agent=>[agent.agent,agent.name]));
 const next=(item:Listed)=>item.routine.nextRunAt?Date.parse(item.routine.nextRunAt):Infinity;
 const {ordered,hides,narrowed,bar,none,reset}=useSettingsList(listed,{id:'rt',label:t('routinesSearch'),text:({agent,routine})=>`${routine.name||routine.prompt} ${names[agent]??''}`,
  sorts:[{key:'given',label:t('routinesSortGiven'),compare:null},{key:'name',label:t('routinesSortName'),compare:byText(({routine})=>routine.name||routine.prompt)},
   {key:'next',label:t('routinesSortNext'),compare:(a,b)=>next(a)-next(b)||0}],
  filters:[{key:'on',label:t('routineOn'),keep:({routine})=>routine.on},{key:'off',label:t('routineOff'),keep:({routine})=>!routine.on}]});
 // A Routine the search or filter leaves out stays drawn, hidden, and so does an Agent with none left: a run being followed,
 // an edit open and its words outlive the search. A Routine just added clears the search and filter (onAdded), so it is
 // in sight when it is brought into view.
 const itemsOf=(agent:string)=>ordered.filter(item=>item.agent===agent);
 const anyShown=(agent:string)=>itemsOf(agent).some(item=>!hides(item));
 return <><Head title={t('settingsRoutines')} info={t('settingsRoutinesSub')} meta={count} extra={extra}/>
  {state!=='found'?<div className="panel-card"><p className="panel-empty" role="status"><span>{t('routineNoEngine')}</span>{retry&&<> {retry}</>}</p></div>:<>
   {adding!==null&&<NewRoutine t={t} company={company} person={person} agents={addable} agent={adding} onClose={()=>setAdding(null)} onAdded={routine=>{ justMade=routine?{company,id:routine.id,at:Date.now()}:null; if(routine) reset(); }}/>}
   {fromBlueprint&&<BlueprintPicker t={t} company={company} agents={addable} agent={addable[0]?.agent??''} onClose={()=>setFromBlueprint(false)} onAdded={routine=>{ justMade=routine?{company,id:routine.id,at:Date.now()}:null; if(routine) reset(); }}/>}
   {listed.length>0&&bar}{none&&<div className="panel-card">{none}</div>}
   {withAny.map(agent=><section key={agent.agent} className="dp-sec" aria-labelledby={`rt-h-${agent.agent}`} hidden={!anyShown(agent.agent)||undefined}>
    <h4 className="dp-label" id={`rt-h-${agent.agent}`}><span className="sov-ag-l"><AgentFace agent={agent.agent} size={20}/><bdi>{agent.name}</bdi> <span className="muted num">{agent.routines!.length}</span></span>
     {canManage&&adding===null&&<button type="button" className="link-btn rt-add-to" id={`rt-add-${agent.agent}`} aria-label={t('routineAdd')} title={t('routineAdd')} onClick={()=>open(agent.agent)}><SettingsIcon name="plus"/></button>}</h4>
    <ul className="panel-card">{itemsOf(agent.agent).map(item=>({routine:item.routine,hidden:hides(item)})).map(({routine,hidden})=><RoutineRow key={routine.id} hidden={hidden} wanted={routine.id===wantedRoutine&&(!wantedAgent||wantedAgent===agent.agent)} t={t} company={company} person={person} agent={agent.agent} agentName={agent.name} routine={routine} canManage={canManage} canWrite={canWrite} now={now} flash={flash===flashKey(agent.agent,routine.id)} names={routineNames(agent.routines!)}/>)}</ul>
   </section>)}
   {!narrowed&&unread.map(agent=><section key={agent.agent} className="dp-sec" aria-labelledby={`rt-h-${agent.agent}`}>
    <h4 className="dp-label" id={`rt-h-${agent.agent}`}><span className="sov-ag-l"><AgentFace agent={agent.agent} size={20}/><bdi>{agent.name}</bdi></span></h4>
    <div className="panel-card"><p className="panel-empty"><span>{t('routineUnread')}</span>{retry&&<> {retry}</>}</p></div></section>)}
   {!withAny.length&&!unread.length&&adding===null&&<div className="panel-card"><p className="panel-empty">{t('settingsRoutinesEmpty')}</p></div>}
  </>}</>;
}

// One change sent: no error, or the message key of the one to show. A change done but not written in the Company log
// answers `unlogged`, so the caller shows that warning last, over its own message (one toast shows at a time).
// A create answers the Routine the Engine made (`routine`), so the Agent's details can mark the new row.
export async function send(company:string,agent:string,action:RoutineAction|'after',fields:Record<string,unknown>={}):Promise<{error:string|null,unlogged:boolean,routine?:Routine|null,readers?:NewReader[]}> {
 const response=await fetch('/api/agent-routines',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,agent,action,...fields})}).catch(()=>null);
 // No answer came (#4222): it may be done, and a Routine made twice runs, and is paid for, twice.
 if(!response) return {error:'routineLost',unlogged:false};
 const body=await response.json().catch(()=>null) as {error?:string,logged?:boolean,routine?:Routine|null,readers?:NewReader[]}|null;
 if(response.ok) return {error:null,unlogged:body?.logged===false,routine:body?.routine??null};
 // A model or a Skill the Agent may not use, and a change the Engine answered without, say so in their own words (#1258).
 // A toolset or a channel the Agent cannot use, and a change the Engine refused (#3707), likewise.
 // What it starts after (#5426): the rule a choice breaks, and the Members to agree to before it is kept (`readers`).
 if(body?.error==='routineAfterAsks'&&body.readers) return {error:body.error,unlogged:false,readers:body.readers};
 const said=[agentsOlder,'routineBusy','routineZoneUnknown','routineModelNotOffered','routineSkillUnknown','routineNotKept','routineTextChanged','routineToolsetUnknown','routineTargetUnknown','routineRefused','routineLookNoApp','routineLookOwnScript','routineLookWatchesPage','routineLookBadValue','routineLookUnread','routineStartsAfterOnly','routineStartsAfterDaily'];
 return {error:body?.error&&(said.includes(body.error)||body.error.startsWith('routineAfterRule.'))?body.error:'routineFailed',unlogged:false,routine:body?.routine??null};
}
// An Agent's Routines by their id, for the ones a Routine follows (#3707).
export const routineNames=(routines:Routine[])=>Object.fromEntries(routines.map(routine=>[routine.id,routine.name||routine.prompt.slice(0,80)]));
export const warnUnlogged=(t:T,unlogged:boolean)=>{ if(unlogged) toast(t('routineNotLogged'),{icon:'shield'}); };

// A Routine's last result (#1029), read from the Engine when the person asks for it and drawn under the row as text; a
// run that wrote nothing, stayed silent, failed or is still going says so in words. A run the Engine holds as a session
// opens from it (#1825), with its steps and what it ended with, read-only; and a person who can write takes the result to a
// new Conversation with the Agent (#5155, app/routine-ask.tsx).
type LastRead={state:'loading'}|{state:'unread',older?:boolean}|{state:'found',result:Extract<RoutineLastResult,{state:'found'}>['result']};
function LastResult({t,id,agent,routine,title,read,timezone,now,canWrite,retry}:{retry:()=>void,t:T,id:string,agent:string,routine:string,title:string,read:LastRead,timezone:string|null,now:string,canWrite:boolean}) {
 const {locale}=useI18n(); const {slug}=useParams<{slug:string}>(); const reader=useReaderZone();
 if(read.state==='loading') return <span className="rt-result" id={id} role="status"><span className="shimmer">{t('routineLastResultLoading')}</span></span>;
 if(read.state==='unread') return <span className="rt-result" id={id} role="alert"><span>{t('routineLastResultUnread')}</span> <TryAgain again={retry}/></span>;
 const result=read.result;
 if(!result) return <span className="rt-result" id={id} data-outcome="none">{t('routineLastResultNone')}</span>;
 const said={silent:'routineLastResultSilent',empty:'routineLastResultEmpty',gone:'routineResultGone',failed:'routineLastResultFailed',running:'routineLastResultRunning'} as const;
 const from=result.at?t('routineLastResultFrom',whenOf(t,locale,result.at,timezone,new Date(now),reader)):null;
 return <span className="rt-result" id={id} data-outcome={result.outcome}>
  {from&&<span className="rt-result__at">{from}</span>}
  {result.outcome==='failed'&&result.text&&<span className="rt-result__text">{t('routineLastResultCut')}</span>}
  {(result.outcome==='text'||result.outcome==='failed')&&result.text?<span className="rt-result__text" dir="auto">{result.text}</span>:<span className="rt-result__text">{t(said[result.outcome as keyof typeof said])}</span>}
  {result.session&&<Link className="link-btn rt-result__open" href={`/c/${slug}/routines/${agent}/runs/${encodeURIComponent(result.session)}?routine=${encodeURIComponent(routine)}`}>{t('routineOpenRun')}</Link>}
  {canWrite&&(result.outcome==='text'||result.outcome==='failed')&&result.text&&<RoutineAsk slug={slug} agent={agent} routine={title} when={inZone(t,fullTimeOf(locale,result.at,timezone),timezone,reader,result.at)} text={result.text}/>}
 </span>;
}

// A Routine's earlier runs (#3996), read from the Engine when the person asks for them: each with when it started, how
// long it took, how it ended and the result it answered, newest first. A run the Engine keeps a session for opens its
// run page, as the last result does.
type RunsRead={state:'loading'}|RunsPart;
function EarlierRuns({t,id,company,agent,routine,read,timezone,now,retry}:{retry:()=>void,t:T,id:string,company:string,agent:string,routine:string,read:RunsRead,timezone:string|null,now:string}) {
 if(read.state==='loading') return <span className="rt-result rt-runs" id={id} role="status"><span className="shimmer">{t('routineEarlierRunsLoading')}</span></span>;
 if(read.state==='unread') return <span className="rt-result rt-runs" id={id} role="alert"><span>{t('routineEarlierRunsUnread')}</span> <TryAgain again={retry}/></span>;
 if(!read.runs.length) return <span className="rt-result rt-runs" id={id}>{t('routineEarlierRunsNone')}</span>;
 return <div className="rt-result rt-runs" id={id}><RunHistory first={read.runs} next={read.next} company={company} agent={agent} routine={routine} timezone={timezone} now={now}/></div>;
}

// One Routine's row (design-reference: routineRowHTML), in Settings and in the Agent's details (#205). After a change
// Settings draws the page again; the details read the Agent's list again (`onChanged`). `idPrefix` keeps the row's ids
// apart from the same Routine's row in Settings, which can be open over the details. `flash` marks a row just made.
// A closed row (#4465) is its name, when it runs and last ran, its next run, Run now and its switch, with whatever went
// wrong: a last run that didn't finish, with why when the model provider refused it (#5382), a look that failed, a change refused. The rest waits in the opened row: how it
// differs from the Engine's defaults, its last result (read as the row opens, for one that has run, #5155) and earlier runs, its three forms, and (#1029) the switch that sends
// its result to the Agent's team chat, with the line that says what it costs, for those who change Routines (a reader sees
// only that it does). A Routine switched off says so by its switch alone.
export function RoutineRow({t,company,person='',agent,agentName,routine,canManage,canWrite=canManage,now,onChanged,idPrefix='rt',flash=false,hidden=false,wanted=false,names={}}:{t:T,company:string,person?:string,agent:string,agentName:string,routine:Routine,canManage:boolean,canWrite?:boolean,now:string,onChanged?:()=>void,idPrefix?:string,flash?:boolean,hidden?:boolean,wanted?:boolean,names?:Record<string,string>}) {
 const {locale}=useI18n(); const redraw=useSettingsRedraw(); const reader=useReaderZone();
 const [pending,startTransition]=useTransition();
 const [running,setRunning]=useState(false);
 const [following,setFollowing]=useState(false);
 const [failed,setFailed]=useState<string|null>(null);
 const {open:shown,toggle,body}=useOpenRow<HTMLDivElement>(wanted);
 const [editing,setEditing]=useState(false);
 const [editingText,setEditingText]=useState(false);
 // How it runs beyond its schedule (#3707), one form of its own beside the text and the schedule.
 const [tuning,setTuning]=useState(false);
 const [lastResult,setLastResult]=useState<LastRead|null>(wanted&&routine.lastRunAt?{state:'loading'}:null);
 const [lastRuns,setLastRuns]=useState<RunsRead|null>(null);
 const title=routine.name||routine.prompt;
 // Its last result and its earlier runs are each read on a press, on a timer while a run goes on, and once the Agents were
 // updated: each in its own order, so an older answer never says that an ended run is still going (lib/read-order.ts).
 const [lastReads]=useState(readOrder); const [runReads]=useState(readOrder);
 const readLast=useCallback((until?:AbortSignal)=>lastReads.take(async asked=>{
  const read=await withinLimit(asked,async signal=>{
   const response=await fetch(`/api/agent-routines?company=${encodeURIComponent(company)}&agent=${encodeURIComponent(agent)}&routine=${encodeURIComponent(routine.id)}`,{cache:'no-store',signal});
   return {ok:response.ok,body:await response.json() as {error?:string,result?:Extract<LastRead,{state:'found'}>['result']}|null};
  }).catch(()=>null);
  const body=read?.body;
  return read?.ok&&body&&'result' in body?{state:'found' as const,result:body.result??null}:{state:'unread' as const,older:body?.error===agentsOlder};
 },until),[company,agent,routine.id,lastReads]);
 const layLast=()=>void readLast().then(read=>{ if(read?.answer) setLastResult(read.answer); });
 const layRuns=()=>void runReads.ask(signal=>readRuns(company,agent,routine.id,signal),setLastRuns);
 const showLast=()=>{
  if(lastResult) { if(lastResult.state!=='loading') setLastResult(null); return; }
  setLastResult({state:'loading'}); layLast();
 };
 // A Routine is opened to read what it made, so a row that has run opens on its last result, read anew each time.
 const openRow=()=>{
  if(!shown&&routine.lastRunAt) { setLastResult(was=>was??{state:'loading'}); layLast(); }
  toggle();
 };
 const landed=useRef(false);
 useEffect(()=>{
  if(landed.current||!wanted||!routine.lastRunAt) return;
  landed.current=true;
  void readLast().then(read=>{ if(read?.answer) setLastResult(read.answer); });
 },[wanted,routine.lastRunAt,readLast]);
 const showRuns=()=>{
  if(lastRuns) { if(lastRuns.state!=='loading') setLastRuns(null); return; }
  setLastRuns({state:'loading'}); layRuns();
 };
 // A run still going is read again until it ends, so the result it promises shows without reopening.
 const stillRunning=lastResult?.state==='found'&&lastResult.result?.outcome==='running';
 useEffect(()=>{
  if(!stillRunning||following) return;
  const left=new AbortController();
  const timer=setTimeout(()=>{ void readLast(left.signal).then(read=>{ if(read?.answer) setLastResult(current=>current?read.answer:current); }); },5000);
  return ()=>{ left.abort(); clearTimeout(timer); };
 },[stillRunning,following,lastResult,readLast]);
 // Run now (#1356): "Running" is drawn the moment it is pressed, outside the transition (whose updates draw only when it
 // ends). The press is answered once the Engine has started the run, which goes on: the row follows it from the Engine's
 // run history until it ends (the open "Last result" with it), then reads the Routine again, so its "Last run" shows. A
 // read that fails is tried again on the next pass, three times at most, so a blip does not offer "Run now" mid-run.
 const changed=useRef(onChanged);
 useEffect(()=>{ changed.current=onChanged; });
 useEffect(()=>{
  if(!following) return;
  const left=new AbortController(); let timer:ReturnType<typeof setTimeout>|undefined; let missed=0;
  const look=async()=>{
   const taken=await readLast(left.signal);
   if(left.signal.aborted) return;
   // A press read it again meanwhile: the run is followed from there.
   if(!taken?.answer) { timer=setTimeout(()=>void look(),5000); return; }
   const read=taken.answer;
   if(read.state==='unread'&&++missed<3) { timer=setTimeout(()=>void look(),5000); return; }
   setLastResult(current=>current?read:current);
   if(read.state==='found'&&read.result?.outcome==='running') { missed=0; timer=setTimeout(()=>void look(),5000); return; }
   setFollowing(false); setRunning(false);
   if(changed.current) changed.current(); else redraw.inPlace();
  };
  timer=setTimeout(()=>void look(),2000);
  return ()=>{ left.abort(); clearTimeout(timer); };
 },[following,readLast,redraw]);
 const id=`${idPrefix}-${routine.id}`;
 const at=new Date(now);
 // A form closed (saved or cancelled) gives the focus back to the link that opened it, drawn again in its place, and Run
 // now, which "Running" takes the place of, gives it to the row's own opener (#3518), where its result will be read.
 const editButton=useRef<HTMLButtonElement>(null); const changeButton=useRef<HTMLButtonElement>(null); const tuneButton=useRef<HTMLButtonElement>(null);
 const refocus=useRef<'edit'|'change'|'opener'|'tune'|null>(null);
 useEffect(()=>{
  const back=refocus.current==='edit'?editButton.current:refocus.current==='change'?changeButton.current:refocus.current==='opener'?document.getElementById(`${id}-more`):refocus.current==='tune'?tuneButton.current:null;
  if(back) { refocus.current=null; focusBack(back); }
 });
 // "Change time" puts the cursor in its form's first field, as Edit and How it runs do (#5475): the form opens at the end of
 // the row, so it is brought into sight whole, its Save too. Only here: a form that holds these fields keeps its own cursor.
 // A finished repeating one's Delete asks first, the cursor on Cancel.
 useEffect(()=>{
  if(!editing) return;
  const first=document.getElementById(`${idPrefix}-e-${routine.id}-kind`) as HTMLSelectElement|null;
  first?.focus(); first?.form?.scrollIntoView({block:'nearest'});
  document.getElementById(`${idPrefix}-e-${routine.id}-keep`)?.focus();
 },[editing,idPrefix,routine.id]);
 const closeEditor=()=>{ refocus.current='edit'; setEditingText(false); };
 const closeChange=()=>{ refocus.current='change'; setEditing(false); };
 const closeTuning=()=>{ refocus.current='tune'; setTuning(false); };
 // A control pressed keeps the keyboard focus while its change is sent (whileSaving, #3518): a press meanwhile does nothing.
 const act=(action:RoutineAction,fields:Record<string,unknown>={},done?:()=>void)=>{
  if(pending) return;
  setFailed(null);
  if(action==='run') { refocus.current='opener'; setRunning(true); }
  startTransition(async()=>{
   const {error,unlogged}=await send(company,agent,action,fields);
   // Another change that fails while a run is followed leaves "Running" as it is.
   if(error) { if(action==='run') setRunning(false); setFailed(error); return; }
   done?.();
   warnUnlogged(t,unlogged);
   if(action==='run') { setFollowing(true); return; }
   if(onChanged) onChanged(); else redraw.inPlace();
  });
 };
 // One that made its last run is over (the Engine's `completed`), and is not switched on again. A one-time one takes a
 // new time, which starts it again; a repeating one only goes.
 const done=routine.state==='completed', ended=done&&routine.schedule.kind!=='once';
 const next=done?t('routineDoneNext'):routine.on&&routine.nextRunAt?t(routine.startsAfter?'routineNextLatest':'routineNext',whenOf(t,locale,routine.nextRunAt,routine.timezone,at,reader)):'';
 // A schedule that says a time of day names the zone it is read in (inZone); "Every hour" and a one-time run say none.
 // Where it did, the last run beside it on the same line is read in that zone and does not name it again.
 const clocked=routine.schedule.kind==='cron'&&formOf(routine.schedule.expr)?.kind!=='hourly';
 const schedule=clocked?inZone(t,scheduleLabel(t,routine.schedule),routine.timezone,reader,routine.nextRunAt):scheduleLabel(t,routine.schedule);
 const lastReader=schedule===scheduleLabel(t,routine.schedule)?reader:null;
 const last=routine.lastRunAt?t(routine.lastStatus==='failed'?'routineLastFailed':routine.lastStatus==='unsent'?'routineLastUnsent':routine.lastStatus==='cancelled'?'routineLastStopped':'routineLast',whenOf(t,locale,routine.lastRunAt,routine.timezone,at,lastReader)):'';
 // What the Routine looks at first (#4204): in sight on the closed row when the look failed or could not be read.
 const lookWrong=routine.look?.state==='unread'||routine.look?.state==='found'&&routine.look.outcome==='failed';
 const look=routine.look?.state==='unread'&&routine.look.older?<span className="rt-uses rt-facts rt-look"><AgentsOlder company={company} onUpdated={()=>{ if(onChanged) onChanged(); else redraw.inPlace(); }}/></span>:<LookFact t={t} look={routine.look??null} when={iso=>whenOf(t,locale,iso,routine.timezone,at,reader)}/>;
 // What it starts after (#5424): its own time is then the latest one.
 const starts=routine.startsAfter;
 return <li className={`panel-row rt-row${flash?' is-flash':''}`} data-rt={routine.id} hidden={hidden||undefined}><span className="panel-row__icon"><SettingsIcon name="repeat"/></span>
  <div className="panel-row__text">
   <RowOpener id={id} title={<bdi>{title}</bdi>} line={<><bdi>{starts?t('routineAtLatest',schedule):schedule}</bdi>{last&&` ${last}`}</>} open={shown} onOpen={openRow} controls={`${id}-body`}/>
   {(next||running||canManage&&routine.on)&&<span className="rt-meta">{next&&<span className={`rt-next${routine.on?'':' is-off'}`}>{next}</span>}
    {running?<span className="rt-running shimmer" role="status">{t('routineRunning')}</span>
     :canManage&&routine.on&&<button type="button" className="link-btn rt-run" {...whileSaving(pending)} aria-label={t('routineRunLabel',title)} onClick={()=>act('run',{routine:routine.id},()=>toast(t('routineStarted',title)))}>{t('routineRunNow')}</button>}</span>}
   {/* One the Engine paused by itself says so on its closed row, in place of its last run's cause. */}
   {routine.stopped&&<span className="rt-uses rt-why">{t(routine.stopped==='empty'?'routineStoppedEmpty':'routineStoppedEngine')}</span>}
   {!routine.stopped&&routine.lastCause&&<span className="rt-uses rt-why">{t(routineCauseKey[routine.lastCause])}<CauseFix cause={routine.lastCause}/></span>}
   {lookWrong&&look}
   {failed===agentsOlder?<span className="set-hint"><AgentsOlder company={company} onUpdated={()=>setFailed(null)}/></span>:failed&&<span className="set-err" role="alert">{t(failed)}</span>}
   <div className="row-body" id={`${id}-body`} ref={body} hidden={!shown}>
   {/* Its own model and Skills (#1258), as the Engine's job holds them; none is the Agent's own, and says nothing. */}
   {(routine.model||routine.skills.length>0)&&<span className="rt-uses">
    {routine.model&&<span className="rt-uses__model">{t('routineUsesModel')} <bdi dir="ltr">{modelText(routine.model)}</bdi></span>}
    {routine.skills.length>0&&<span className="rt-uses__skills">{t('routineUsesSkills')} <bdi dir="ltr">{routine.skills.join(', ')}</bdi></span>}</span>}
   <RoutineFacts t={t} routine={routine} names={names}/>
   {!lookWrong&&look}
   {starts&&(starts.state==='unread'&&starts.older?<span className="rt-uses rt-facts rt-starts"><AgentsOlder company={company} onUpdated={()=>{ if(onChanged) onChanged(); else redraw.inPlace(); }}/></span>:<StartsFact t={t} starts={starts} when={iso=>whenOf(t,locale,iso,routine.timezone,at,reader)}/>)}
   <span className="rt-meta">
    <button type="button" className="link-btn rt-last" aria-expanded={!!lastResult} aria-controls={lastResult?`${id}-last`:undefined} aria-label={lastResult?undefined:t('routineLastResultLabel',title)} onClick={()=>void showLast()}>{lastResult?t('routineLastResultHide'):t('routineLastResult')}</button>
    <button type="button" className="link-btn rt-runs-btn" aria-expanded={!!lastRuns} aria-controls={lastRuns?`${id}-runs`:undefined} aria-label={lastRuns?undefined:t('routineEarlierRunsLabel',title)} onClick={()=>void showRuns()}>{lastRuns?t('routineEarlierRunsHide'):t('routineEarlierRuns')}</button>
    {canManage&&!editingText&&<button type="button" className="link-btn rt-edit" ref={editButton} {...whileSaving(pending)} aria-label={t('routineEditLabel',title)} onClick={()=>{ if(pending) return; setEditing(false); setTuning(false); setEditingText(true); }}>{t('routineEdit')}</button>}
    {/* How it runs would act on no run of a finished one, and a finished repeating one takes no new time. */}
    {canManage&&!editing&&<button type="button" className={`link-btn ${ended?'rt-remove':'rt-change'}`} ref={changeButton} {...whileSaving(pending)} aria-label={t(ended?'routineDeleteLabel':'routineChangeLabel',title)} onClick={()=>{ if(pending) return; setEditingText(false); setTuning(false); setEditing(true); }}>{t(ended?'routineDelete':'routineChange')}</button>}
    {canManage&&!done&&!tuning&&<button type="button" className="link-btn rt-tune" ref={tuneButton} {...whileSaving(pending)} aria-label={t('routineOptionsLabel',title)} onClick={()=>{ if(pending) return; setEditingText(false); setEditing(false); setTuning(true); }}>{t('routineOptions')}</button>}</span>
   {canManage?<span className="rt-chat">
     <button type="button" className="switch" role="switch" aria-checked={routine.toTeamChat} aria-label={t('routineToTeamChatLabel',title)} aria-describedby={`${id}-chat-d`} {...whileSaving(pending)} onClick={()=>act('deliver',{routine:routine.id,toTeamChat:!routine.toTeamChat})}/>
     <span className="rt-chat__text"><span className="rt-chat__t" aria-hidden="true">{t('routineToTeamChat')}</span><span className="rt-chat__d" id={`${id}-chat-d`}>{named(t,'routineToTeamChatCost',agentName)}</span></span></span>
    :routine.toTeamChat&&<span className="rt-chat rt-chat__d">{t('routineSendsToTeamChat')}</span>}
   {editingText&&<RoutineEditor t={t} company={company} person={person} agent={agent} routine={routine} idPrefix={`${idPrefix}-x-${routine.id}`} onClose={closeEditor}
    onChanged={()=>{ if(onChanged) onChanged(); else redraw.inPlace(); }}/>}
   {tuning&&!done&&<RoutineOptionsForm t={t} company={company} agent={agent} agentName={agentName} routine={routine} idPrefix={`${idPrefix}-o-${routine.id}`} onClose={closeTuning}
    onChanged={()=>{ if(onChanged) onChanged(); else redraw.inPlace(); }}/>}
   {editing&&ended&&<span className="panel-form__row panel-form__row--end">
    <button type="button" className="btn btn--secondary btn--sm" id={`${idPrefix}-e-${routine.id}-keep`} {...whileSaving(pending)} onClick={()=>{ if(!pending) closeChange(); }}>{t('routineCancel')}</button>
    <button type="button" className="btn btn--secondary btn--sm" {...whileSaving(pending)} aria-label={t('routineDeleteLabel',title)} onClick={()=>{ if(!pending) act('delete',{routine:routine.id},()=>toast(t('routineDeleted',title))); }}>{t('routineDelete')}</button></span>}
   {editing&&!ended&&<SchedulePicker t={t} idPrefix={`${idPrefix}-e-${routine.id}`} onlyOnce={done} timeLabel={inZone(t,t('routineTime'),routine.timezone,reader,routine.nextRunAt)} initial={done?null:routine.schedule.kind==='once'&&routine.nextRunAt?onceFormOf(routine.nextRunAt):formOf(routine.schedule.expr)} busy={pending} submitLabel={t('routineSave')}
    onCancel={closeChange} onSubmit={form=>act('change',{routine:routine.id,schedule:cronOf(form),timezone:routine.timezone},()=>{ closeChange(); toast(t('routineSaved')); })}
    onDelete={()=>act('delete',{routine:routine.id},()=>toast(t('routineDeleted',title)))} deleteLabel={t('routineDeleteLabel',title)}/>}
   {lastResult?.state==='unread'&&lastResult.older?<span className="rt-result" id={`${id}-last`}><AgentsOlder company={company} onUpdated={layLast}/></span>:lastResult&&<LastResult retry={layLast} t={t} id={`${id}-last`} agent={agent} routine={routine.id} title={title} read={lastResult} timezone={routine.timezone} now={now} canWrite={canWrite}/>}
   {lastRuns?.state==='unread'&&lastRuns.older?<span className="rt-result rt-runs" id={`${id}-runs`}><AgentsOlder company={company} onUpdated={layRuns}/></span>:lastRuns&&<EarlierRuns retry={layRuns} t={t} id={`${id}-runs`} company={company} agent={agent} routine={routine.id} read={lastRuns} timezone={routine.timezone} now={now}/>}
   </div>
  </div>
  {canManage&&!done?<button type="button" className="switch" role="switch" aria-checked={routine.on} aria-labelledby={id} {...whileSaving(pending)} onClick={()=>act(routine.on?'pause':'resume',{routine:routine.id})}/>
   :<span className="panel-row__meta">{done?t('routineDone'):routine.on?t('routineOn'):t('routineOff')}</span>}
 </li>;
}

// When a Routine runs: every day, every week on one day, or every hour. A new Routine runs on the person's own clock;
// a changed one keeps the zone it runs in, so the time the form shows (read in that zone) is the time it keeps.
// A sentence read in the Agent's details that does not say fully when (#205) opens it filled with what it did say.
const dayOf=(at:Date)=>`${at.getFullYear()}-${String(at.getMonth()+1).padStart(2,'0')}-${String(at.getDate()).padStart(2,'0')}`;
export function SchedulePicker({t,idPrefix,initial,busy,submitLabel,onSubmit,onCancel,onDelete,deleteLabel,children,footer,check,onlyOnce,timeLabel,className=''}:{t:T,idPrefix:string,initial:ScheduleForm|ScheduleDraft|null,className?:string,busy:boolean,submitLabel:string,onSubmit:(form:ScheduleForm)=>void,onCancel:()=>void,onDelete?:()=>void,deleteLabel?:string,children?:React.ReactNode,footer?:React.ReactNode,check?:()=>boolean,onlyOnce?:boolean,timeLabel?:string}) {
 const [kind,setKind]=useState<ScheduleForm['kind']>(onlyOnce?'once':initial?.kind??'daily');
 const [dow,setDow]=useState(initial?.kind==='weekly'?initial.dow??1:1);
 const [time,setTime]=useState(initial&&initial.kind!=='hourly'&&'h' in initial&&initial.h!==undefined?`${String(initial.h).padStart(2,'0')}:${String(initial.m??0).padStart(2,'0')}`:'09:00');
 // A one-time run (#3707): a day on the person's own calendar, tomorrow unless one was given; a moment already past is
 // refused here before the Engine is asked, which refuses it too.
 const [date,setDate]=useState(()=>initial?.kind==='once'&&'date' in initial?initial.date:dayOf(new Date(Date.now()+864e5)));
 const [past,setPast]=useState(false);
 const submit=(event:React.FormEvent)=>{
  event.preventDefault();
  if(busy||check&&!check()) return;
  const [h,m]=time.split(':').map(Number);
  if(kind==='once') {
   const moment=cronOf({kind,date,h,m});
   if(!moment||Date.parse(moment)<=Date.now()) { setPast(true); document.getElementById(`${idPrefix}-date`)?.focus(); return; }
   onSubmit({kind,date,h,m}); return;
  }
  onSubmit(kind==='hourly'?{kind}:kind==='weekly'?{kind,dow,h,m}:{kind:kind as 'daily'|'monthly',h,m});
 };
 return <form className={`panel-form rt-form${className?` ${className}`:''}`} onSubmit={submit}>
  {children}
  <div className="rt-when">
   <div className="rt-field"><label className="rt-field__l" htmlFor={`${idPrefix}-kind`}>{t('routineWhen')}</label>
    <select className="set-input" id={`${idPrefix}-kind`} value={kind} onChange={event=>setKind(event.target.value as ScheduleForm['kind'])}>
     {!onlyOnce&&<><option value="daily">{t('routineDaily')}</option><option value="weekly">{t('routineWeekly')}</option>{initial?.kind==='monthly'&&<option value="monthly">{t('routineMonthly')}</option>}<option value="hourly">{t('routineHourly')}</option></>}<option value="once">{t('routineOnceKind')}</option></select></div>
   {kind==='once'&&<div className="rt-field"><label className="rt-field__l" htmlFor={`${idPrefix}-date`}>{t('routineDate')}</label>
    <input className="set-input" type="date" id={`${idPrefix}-date`} required value={date} aria-invalid={past} aria-describedby={past?`${idPrefix}-past`:undefined} onChange={event=>{ setDate(event.target.value); setPast(false); }}/></div>}
   {kind==='weekly'&&<div className="rt-field"><label className="rt-field__l" htmlFor={`${idPrefix}-day`}>{t('routineDay')}</label>
    <select className="set-input" id={`${idPrefix}-day`} value={dow} onChange={event=>setDow(Number(event.target.value))}>
     {[0,1,2,3,4,5,6].map(day=><option key={day} value={day}>{t(`routineWeekday${day}`)}</option>)}</select></div>}
   {kind!=='hourly'&&<div className="rt-field">{/* A repeating time is read in the Routine's zone (`timeLabel` names it); a one-time run's is on the person's own clock. */}
    <label className="rt-field__l" htmlFor={`${idPrefix}-time`}>{kind!=='once'&&timeLabel||t('routineTime')}</label>
    <input className="set-input" type="time" id={`${idPrefix}-time`} required value={time} onChange={event=>setTime(event.target.value)}/></div>}
  </div>
  {past&&<span className="panel-form__err" id={`${idPrefix}-past`}>{t('routineOncePast')}</span>}
  {footer}
  <div className="panel-form__row panel-form__row--end">
   {onDelete&&<button type="button" className="btn btn--secondary btn--sm rt-delete" {...whileSaving(busy)} aria-label={deleteLabel} onClick={()=>{ if(!busy) onDelete(); }}>{t('routineDelete')}</button>}
   <button type="button" className="btn btn--secondary btn--sm" {...whileSaving(busy)} onClick={()=>{ if(!busy) onCancel(); }}>{t('routineCancel')}</button>
   <button type="submit" className="btn btn--primary btn--sm" {...whileSaving(busy)}>{submitLabel}</button></div>
 </form>;
}

// A new Routine, made in Settings on the chosen Agent's own profile: what to do in the person's words and when, and
// where its result arrives (#1824: the Agent's team chat, checked by default as a result nobody reads does nothing).
// `onAdded` hands the Engine's answer back, so the list can mark the row it draws next (#1782). What to do is kept in the
// person's browser until it is added or cancelled (#5222, app/kept-text.ts).
function NewRoutine({t,company,person,agents,agent,onClose,onAdded}:{t:T,company:string,person:string,agents:AgentRoutines[],agent:string,onClose:()=>void,onAdded:(routine:Routine|null)=>void}) {
 const redraw=useSettingsRedraw();
 const [pending,startTransition]=useTransition();
 const [who,setWho]=useState(agent);
 const kept=useKeptText(person,`routine:${company}:new`); const what=kept.text;
 const [deliver,setDeliver]=useState(true);
 const [empty,setEmpty]=useState(false);
 const [failed,setFailed]=useState<string|null>(null);
 useEffect(()=>{ document.getElementById('rt-new')?.focus(); },[]);

 const chatName=agents.find(each=>each.agent===who)?.name??'';
 return <div className="panel-card rt-new"><SchedulePicker t={t} idPrefix="rt-n" initial={null} busy={pending} submitLabel={t('routineAddButton')} onCancel={()=>{ kept.clear(); onClose(); }}
  check={()=>{ const ok=what.trim().length>0; setEmpty(!ok); if(!ok) document.getElementById('rt-new')?.focus(); return ok; }}
  footer={<div className="rt-field"><label className="rt-skill"><input type="checkbox" checked={deliver} onChange={event=>setDeliver(event.target.checked)}/>
   <span className="rt-skill__text"><bdi>{t('routineAddToTeamChat',chatName)}</bdi></span></label></div>}
  onSubmit={form=>startTransition(async()=>{
   setFailed(null);
   // A Routine runs at the wall time of the person who made it: the Engine reads a job's time in the zone it names.
   const {error,unlogged,routine}=await send(company,who,'create',{prompt:what.trim(),schedule:cronOf(form),timezone:browserZone(),toTeamChat:deliver});
   // A failed add still refreshes the list, so a Routine the Engine did make shows rather than inviting a second one.
   if(error) { setFailed(error); redraw.inPlace(); return; }
   const title=what.trim().length>40?`${what.trim().slice(0,40)}…`:what.trim();
   // The chat could not be made, so the Routine was made with its result kept on the task: the toast says so, and with
   // a failed log write it says that too rather than one toast replacing the other.
   const missed=deliver&&routine&&!routine.toTeamChat;
   if(missed) toast(t(unlogged?'routineAddedNoChatNotLogged':'routineAddedNoChat',title));
   else { toast(t('routineAdded',title)); warnUnlogged(t,unlogged); }
   // Add keeps the focus while the list is read, so a read that fails leaves a control under the person (#1782); the new
   // row takes the focus once it is drawn (`RoutinesSection`).
   kept.clear(); onClose(); onAdded(routine??null); redraw.inPlace();
  })}>
  {agents.length>1&&<div className="rt-field"><label className="rt-field__l" htmlFor="rt-n-agent">{t('routineAgent')}</label>
   <select className="set-input" id="rt-n-agent" value={who} onChange={event=>setWho(event.target.value)}>{agents.map(each=><option key={each.agent} value={each.agent}>{each.name}</option>)}</select></div>}
  <div className="rt-field"><label className="rt-field__l" htmlFor="rt-new">{t('routineWhat')}</label>
   <input className="set-input" id="rt-new" dir="auto" maxLength={4000} placeholder={t('routineWhatHint')} value={what} aria-invalid={empty} aria-describedby={empty?'rt-err':undefined}
    onChange={event=>{ kept.write(event.target.value); if(empty) setEmpty(false); }}/></div>
  {empty&&<span className="panel-form__err" id="rt-err">{t('routineWhatEmpty')}</span>}
  {failed&&<span className="set-err" role="alert">{t(failed)}</span>}
 </SchedulePicker></div>;
}

// A Routine's text and name, its own model and its own Skills (#1258), for those who may change it: what it may be given
// is read from the Engine when the form opens (/api/agent-routines/choices), and each part that differs is one change
// sent on Save (`edit`, `model`, `skills`), each written to the Engine's job and read back, checked and logged by the
// database. The model is one the Company may use on this Agent, or the Agent's own; the Skills are the Agent's, or none
// for its own. A part refused or not kept says why, and the row shows what the Engine holds.
type Choices={state:'loading'}|{state:'unread'}|({state:'found'}&Omit<Extract<RoutineChoices,{state:'found'}>,'state'>);
const modelText=(model:{provider:string|null,model:string}|null)=>model?`${model.provider??''}${model.provider&&model.model?'/':''}${model.model}`:'';
function RoutineEditor({t,company,person,agent,routine,idPrefix,onClose,onChanged}:{t:T,company:string,person:string,agent:string,routine:Routine,idPrefix:string,onClose:()=>void,onChanged:()=>void}) {
 const [pending,startTransition]=useTransition();
 const [name,setName]=useState(routine.name);
 // A text left unsaved is in the field again (#5222), over the text it was started from: one changed meanwhile is refused on Save.
 const kept=useKeptText(person,`routine:${agent}:${routine.id}`); const [startedFrom]=useState(kept.from??routine.prompt);
 const [text,setText]=useState(kept.restored?kept.text:routine.prompt);
 const close=()=>{ kept.clear(); onClose(); };
 const [model,setModel]=useState(modelText(routine.model));
 const [skills,setSkills]=useState<string[]>(routine.skills);
 // What the form opened with, moved on by each part a Save got through: a part the person did not touch is never sent,
 // even when the row was read again under it (another person's change to it stays), and a part saved and then put back
 // is sent again.
 const opened=useRef({name:routine.name,prompt:startedFrom,model:modelText(routine.model),skills:routine.skills});
 const [empty,setEmpty]=useState(false);
 const [failed,setFailed]=useState<string[]>([]);
 // The text another person saved while this one was being written: nothing was written over it, and the next Save is over it.
 const [theirs,setTheirs]=useState<string|null>(null);
 const [choices,setChoices]=useState<Choices>({state:'loading'}); const [reads]=useState(readOrder);
 // Asked as the form opens, and again by the "Try again" on the line that says it could not be read.
 const readChoices=useCallback(()=>reads.ask<Choices>(asked=>withinLimit(asked,signal=>fetch(`/api/agent-routines/choices?company=${encodeURIComponent(company)}&agent=${encodeURIComponent(agent)}`,{cache:'no-store',signal})
   .then(async response=>{ const body=await response.json().catch(()=>null); return response.ok&&Array.isArray(body?.models)&&Array.isArray(body?.skills)?{state:'found' as const,...body}:{state:'unread' as const}; }))
   .catch(()=>({state:'unread' as const})),setChoices),[company,agent,reads]);
 useEffect(()=>{
  const leave=readChoices();
  document.getElementById(`${idPrefix}-name`)?.focus();
  return leave;
 },[company,agent,idPrefix,reads]);
 const found=choices.state==='found'?choices:null;
 // What the Routine holds is always a choice, even one no longer offered, so the form never shows it as changed.
 const held=modelText(routine.model);
 // A model two Providers offer under one name is told apart by its Provider.
 const twice=(model:string)=>(found?.models.filter(choice=>choice.model===model).length??0)>1;
 const models=found?[...found.models.map(choice=>({value:`${choice.provider}/${choice.model}`,label:twice(choice.model)?`${choice.model} · ${choice.providerName}`:choice.model})),
  ...(held&&!found.models.some(choice=>`${choice.provider}/${choice.model}`===held)?[{value:held,label:held}]:[])]:[];
 const skillNames=found?[...found.skills.map(skill=>skill.name),...routine.skills.filter(skill=>!found.skills.some(each=>each.name===skill))]:[];
 const describe=(skill:string)=>found?.skills.find(each=>each.name===skill)?.description??'';
 const agentModel=found?.agentModel?t('routineAgentModel',`${found.agentModel.provider}/${found.agentModel.model}`):t('routineAgentModelNone');
 const save=(event:React.FormEvent)=>{
  event.preventDefault();
  if(pending) return;
  const base=opened.current;
  const nameChanged=name.trim()!==base.name; const promptChanged=text.trim()!==base.prompt;
  const textChanged=nameChanged||promptChanged;
  const skillsChanged=!!found&&(skills.length!==base.skills.length||skills.some(skill=>!base.skills.includes(skill)));
  // Clearing the text asks for Skills in its place; a Routine that had no text already (its Skills or a script drive it)
  // keeps none, and the Engine refuses a job left with nothing to run.
  const finalSkills=found?skills:routine.skills;
  if(text.trim()!==base.prompt&&!text.trim()&&!finalSkills.length) { setEmpty(true); document.getElementById(`${idPrefix}-text`)?.focus(); return; }
  startTransition(async()=>{
   setFailed([]); setTheirs(null);
   // Only the part the person changed is sent: a name saved alone leaves the text another person wrote meanwhile.
   const textChange:[RoutineAction,Record<string,unknown>][]=textChanged?[['edit',{...(nameChanged?{name:name.trim()}:{}),...(promptChanged?{prompt:text.trim(),was:base.prompt}:{})}]]:[];
   const skillsChange:[RoutineAction,Record<string,unknown>][]=skillsChanged?[['skills',{skills}]]:[];
   const modelChange:[RoutineAction,Record<string,unknown>][]=found&&model!==base.model?[['model',{model:model||null}]]:[];
   // In the order the Engine accepts each step: text given before Skills are taken away, Skills given before the text is.
   const changes=text.trim()?[...textChange,...modelChange,...skillsChange]:[...skillsChange,...modelChange,...textChange];
   const errors:string[]=[]; let done=0; let unlogged=false;
   for(const [action,fields] of changes) {
    const answer=await send(company,agent,action,{routine:routine.id,...fields});
    if(answer.error==='routineTextChanged'&&answer.routine) { const {prompt}=answer.routine; opened.current={...opened.current,prompt}; kept.write(text,prompt); setTheirs(prompt); }
    if(answer.error) { errors.push(answer.error); continue; }
    done++; unlogged||=answer.unlogged;
    if(action==='edit'&&promptChanged) kept.clear();
    if(action==='edit') opened.current={...opened.current,...(nameChanged?{name:name.trim()}:{}),...(promptChanged?{prompt:text.trim()}:{})};
    if(action==='model') opened.current={...opened.current,model};
    if(action==='skills') opened.current={...opened.current,skills};
   }
   // Read again after any change asked for, a failed one included: an answer lost on its way may hide one the Engine made.
   if(changes.length) onChanged();
   if(errors.length) { setFailed([...new Set(errors)]); warnUnlogged(t,unlogged); return; }
   if(done) toast(t('routineEdited',name.trim()||text.trim().slice(0,40)));
   warnUnlogged(t,unlogged);
   close();
  });
 };
 const toggle=(skill:string,on:boolean)=>setSkills(current=>on?[...current.filter(each=>each!==skill),skill].sort((a,b)=>skillNames.indexOf(a)-skillNames.indexOf(b)):current.filter(each=>each!==skill));
 return <form className="panel-form rt-form rt-editor" onSubmit={save}>
  <div className="rt-field"><label className="rt-field__l" htmlFor={`${idPrefix}-name`}>{t('routineName')}</label>
   <input className="set-input" id={`${idPrefix}-name`} dir="auto" maxLength={200} value={name} onChange={event=>setName(event.target.value)}/></div>
  <div className="rt-field"><label className="rt-field__l" htmlFor={`${idPrefix}-text`}>{t('routineWhat')}</label>
   <textarea className="set-input set-textarea" id={`${idPrefix}-text`} dir="auto" maxLength={4000} data-pasted="words" value={text} aria-invalid={empty} aria-describedby={empty?`${idPrefix}-err`:undefined}
    onChange={event=>{ setText(event.target.value); kept.write(event.target.value,opened.current.prompt); if(empty) setEmpty(false); }} onKeyDown={saveFormKey}/></div>
  {empty&&<span className="panel-form__err" id={`${idPrefix}-err`}>{t('routineWhatEmpty')}</span>}
  {choices.state==='loading'&&<p className="set-hint shimmer" role="status">{t('routineChoicesLoading')}</p>}
  {choices.state==='unread'&&<p className="set-hint" role="status"><span>{t('routineChoicesUnread')}</span> <TryAgain again={readChoices}/></p>}
  {found&&<>
   <div className="rt-field"><label className="rt-field__l" htmlFor={`${idPrefix}-model`}>{t('routineModel')}</label>
    <select className="set-input" id={`${idPrefix}-model`} value={model} onChange={event=>setModel(event.target.value)}>
     <option value="">{agentModel}</option>
     {models.map(choice=><option key={choice.value} value={choice.value}>{choice.label}</option>)}
    </select></div>
   <fieldset className="rt-field rt-skills">
    <legend className="rt-field__l">{t('routineSkills')}</legend>
    {skillNames.length?skillNames.map(skill=><label key={skill} className="rt-skill"><input type="checkbox" checked={skills.includes(skill)} onChange={event=>toggle(skill,event.target.checked)}/>
     <span className="rt-skill__text"><bdi dir="ltr" className="rt-skill__name">{skill}</bdi>{describe(skill)&&<span className="rt-skill__d"><bdi>{describe(skill)}</bdi></span>}</span></label>)
     :<span className="set-hint">{t('routineSkillsNone')}</span>}
   </fieldset>
  </>}
  {failed.map(error=><span key={error} className="set-err" role="alert">{t(error)}</span>)}
  {theirs!==null&&<span className="rt-result__text" dir="auto">{theirs}</span>}
  <div className="panel-form__row panel-form__row--end">
   <button type="button" className="btn btn--secondary btn--sm" {...whileSaving(pending)} onClick={()=>{ if(!pending) close(); }}>{t('routineCancel')}</button>
   <button type="submit" className="btn btn--primary btn--sm" {...whileSaving(pending)}>{t('routineSave')}</button></div>
 </form>;
}
