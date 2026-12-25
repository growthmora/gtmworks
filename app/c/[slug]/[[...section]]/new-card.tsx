'use client';
import { readOrder } from '@/lib/read-order';
import { useEffect, useId, useLayoutEffect, useRef, useState, type ClipboardEvent, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { AgentFace } from '@/components/agent-face';
import type { BoardCard } from './board';
import { boardQuery, useBoardChoice, type BoardLine } from '@/app/board-read';
import { useBoards } from '@/app/board-kept';
import { useKeptText } from '@/app/kept-text';
import { EffortOptions, ModelOptions, modelPicked, useModelOptions } from '@/app/card-model';
import { EstimateSaid, useEstimate } from '@/app/card-estimate';
import { toast } from '@/app/toast';
import { titled } from '@/addons/plan-board/public/titled.mjs';
import { menuPlace } from '@/lib/menu-place.mjs';
import { BoardNotMember } from '@/app/board-not-member';
import '@/app/new-card.css';

// New Task (spec #2118, #2157; Hermes's own create form, kanban/dashboard dist/index.js InlineCreate): a person who may
// write presses "+" on a column or New task, and gives a Task every option Hermes's form has: a title, a description, an Agent or none
// (so the dispatcher picks), a priority, skills, a workspace (temporary, a git worktree or a folder, with its path), a
// parent Task, and goal mode with a turn limit. An Agent chosen with no parent starts at once (the bolt); with a parent
// the Engine may make the Task `todo` until that parent is done. In Triage the Agent field is the specifier, as Hermes's does. The
// Business line is a choice of the Company's lines (ADR 0038), never a typed name. The form is Hermes's: it sends only
// the fields it holds, and the Engine decides the Task's status (triage from Triage, ready else, todo behind an open
// parent) with every other field as Hermes's form sends it. One request key for the dialog's life, so a double press or
// a retried request is one Task. Escape, Cancel and Close make nothing; the keyboard goes back where it was when the
// dialog closes. An answer that never came back (the request threw, or no JSON came) is not a Task refused: it may be on
// the board, and the next press, with the same key, will not make it twice (#1744). A retry the server finds changed
// after the key made its Task (cardAlreadyMade) changes nothing; the dialog says so and opens that Task (`onOpen`).
// What a person typed as the title and description is kept in their browser (#4908, app/kept-text.ts) until the Task is
// made or Cancel is pressed; the request key of an answer that never came back waits with it, so adding it after a reload
// is still one Task. A kept folder starts as the board's own default. The model, the thinking level and the estimate wait
// under Advanced. A Task the Engine says nothing will start is said so as the dialog closes.
export type MadeBoard={made:string,waits?:true,cards?:BoardCard[],main?:{id:string,name:string}|null};
// A Task's title as a choice of the menu: its start, and its id beside it only where two would read the same.
const short=(title:string)=>title.length>50?`${title.slice(0,49)}…`:title;
// Each choice says in its own name what it does, with no line under it (#4457): the workspace that is deleted, what empty means.
type Choices={agents:{id:string,name:string}[]};
const moves:Record<string,(index:number,count:number)=>number>={ArrowDown:(i,n)=>(i+1)%n,ArrowUp:(i,n)=>(i-1+n)%n,Home:()=>0,End:(_,n)=>n-1};
const NoOne=({size}:{size:number})=><span className="cw-noone" style={{'--av':`${size}px`} as CSSProperties} aria-hidden="true"/>;

// `column` is the column whose "+" opened it, and `columnName` its label in the reader's language; neither is given when
// New task opens the board's own form. `tasks` is the board as the reader sees it, offered as the one parent Hermes's form
// offers. `line` is the Business line the board is filtered by (a slug, '' for Whole company).
// `removedFrom` names the Company when the board's read found the person no longer a Member of it (#3423): the form
// stays as it was left, its fields and its request key, for a read that finds them a Member again, but sends nothing,
// says why, and shows none of the Agents it read before; they are read again once the person is back.
// `start` is what the form opens with where the Task is made of something else (#5053, a whiteboard's node): its title, its
// description and the place its request key waits in, so an answer lost there is asked for again there and nowhere else.
export default function NewCard({company,person='',start,column='',columnName='',line:filteredBy='',lines=[],tasks=[],removedFrom,onClose,onMade,onOpen}:{company:string,person?:string,start?:{title:string,description:string,place:string},column?:string,columnName?:string,line?:string,lines?:BoardLine[],tasks?:{id:string,title:string}[],removedFrom?:string,onClose:()=>void,onMade:(answer:MadeBoard)=>void,onOpen?:(card:string)=>void}) {
 const {t}=useI18n();
 const box=useRef<HTMLDialogElement>(null); const titleField=useRef<HTMLInputElement>(null); const pick=useRef<HTMLButtonElement>(null); const linePick=useRef<HTMLButtonElement>(null); const menu=useRef<HTMLDivElement>(null);
 const menuId=useId(); const lineMenuId=useId();
 // Triage's Agent is the specifier, as Hermes's form labels it. "A Specifier writes it out first" (#3705; the Engine's own
 // form: its Triage switch) makes the Task in Triage from any column, its Agent the Specifier; it starts on for Triage's "+".
 const [specifies,setSpecifies]=useState(column==='triage');
 const triage=specifies;
 const lostKey=useKeptText(person,`new-task:${company}${start?`:${start.place}`:''}:key`); const [ownKey]=useState(()=>crypto.randomUUID()); const key=lostKey.text||ownKey;
 const [read,setChoices]=useState<Choices|null>(null); const removed=removedFrom!==undefined; const choices=removed?null:read; const [reads]=useState(readOrder);
 const keptTitle=useKeptText(person,`new-task:${company}:title`); const keptDescription=useKeptText(person,`new-task:${company}:description`);
 const [started,setStarted]=useState({title:start?.title??'',description:start?.description??''});
 const title=start?started.title:keptTitle.text; const description=start?started.description:keptDescription.text;
 const setTitle=(next:string)=>start?setStarted(was=>({...was,title:next})):keptTitle.write(next); const setDescription=(next:string)=>start?setStarted(was=>({...was,description:next})):keptDescription.write(next);
 const [assignee,setAssignee]=useState(''); const [priority,setPriority]=useState('0'); const [skills,setSkills]=useState('');
 const [workspaceKind,setWorkspaceKind]=useState('scratch'); const [typedPath,setWorkspacePath]=useState<string|null>(null);
 const board=useBoardChoice(company); const boards=useBoards(company)?.boards;
 // The path as typed, or the board's own folder until the person writes one.
 const workspacePath=typedPath??boards?.find(one=>one.slug===board)?.folder??'';
 const [advanced,setAdvanced]=useState(false); const providers=useModelOptions(company,advanced&&!removed); const [model,setModel]=useState(''); const [effort,setEffort]=useState('');
 const estimate=useEstimate(company,{title,description});
 const [parent,setParent]=useState(''); const [goalMode,setGoalMode]=useState(false); const [goalTurns,setGoalTurns]=useState('');
 const [chosenLine,setLine]=useState(filteredBy);
 // A line the board no longer reads (removed meanwhile) is Whole company here and in what is sent.
 const line=lines.some(held=>held.slug===chosenLine)?chosenLine:'';
 const [missing,setMissing]=useState(false); const [failed,setFailed]=useState(''); const [saving,setSaving]=useState(false);
 // The Task the request key had already made, when a changed retry was refused; opened once the dialog has closed.
 const [madeBefore,setMadeBefore]=useState(''); const opening=useRef('');
 // The menu open now: the Agent's, the Business line's, or none.
 const [menuFor,setOpened]=useState<''|'assignee'|'line'>('');
 // The line menu closes when the Company's last line goes while it is open.
 const opened=removed||menuFor==='line'&&!lines.length?'':menuFor; const open=opened!=='';
 const opener=opened==='line'?linePick:pick;
 useLayoutEffect(()=>{ const dialog=box.current; if(dialog&&!dialog.open) dialog.showModal(); titleField.current?.focus(); },[]);
 useEffect(()=>{
  if(removed) return;
  return reads.ask(signal=>fetch(`/api/board/cards?company=${encodeURIComponent(company)}&${boardQuery(company)}`,{cache:'no-store',signal})
   .then(async response=>response.ok?await response.json() as Choices:null),setChoices);
 },[company,removed,reads]);
 // ...and the keyboard goes back to the title.
 const lineMenuGone=menuFor==='line'&&!lines.length;
 useEffect(()=>{ if(lineMenuGone) titleField.current?.focus(); },[lineMenuGone]);
 // The open menu is placed as the reference places every Task popover (#1777, lib/menu-place.mjs): under its button when
 // it fits in the viewport, else above it, else on the side with more room and no taller than it, so on a phone its last
 // choice can be reached. Placed again when the window changes size or its choices arrive.
 const choiceCount=(choices?.agents.length??0)+lines.length;
 useLayoutEffect(()=>{
  const list=menu.current; const button=opener.current; if(!open||!list||!button) return;
  const place=()=>{
   const el=(list.offsetParent??list.parentElement) as HTMLElement|null; if(!el) return;
   // Its side is read from the stylesheet's --nc-menu-side (the line menu starts at its button's end, at its start on a phone), then it
   // is measured at the row's start, where it has the row's whole width.
   Object.assign(list.style,{maxHeight:'',top:'',left:'',right:'',bottom:''});
   const style=getComputedStyle(list); const atEnd=style.getPropertyValue('--nc-menu-side').trim()==='end'; const rtl=style.direction==='rtl';
   Object.assign(list.style,{left:'0px',right:'auto'});
   const tallest=Math.min(list.scrollHeight+list.offsetHeight-list.clientHeight,Number.parseFloat(style.maxHeight)||Infinity);
   // Placed in the part of the page that is visible (a phone's keyboard or a pinch zoom shrinks and moves it), then moved
   // back to the page's own coordinates.
   const view=window.visualViewport; const x=view?.offsetLeft??0; const y=view?.offsetTop??0;
   const seen=button.getBoundingClientRect();
   const placed=menuPlace({top:seen.top-y,bottom:seen.bottom-y,left:seen.left-x,right:seen.right-x},{width:list.offsetWidth,height:tallest},{width:view?.width??window.innerWidth,height:view?.height??window.innerHeight},{atEnd,rtl});
   const at={...placed,top:placed.top+y,left:placed.left+x};
   const from=el.getBoundingClientRect();
   Object.assign(list.style,{top:`${at.top-from.top-el.clientTop}px`,left:`${at.left-from.left-el.clientLeft}px`,maxHeight:`${at.height}px`});
   // Choices that arrive after it opened do not push the chosen one out of sight.
   if(list.contains(document.activeElement)) document.activeElement?.scrollIntoView({block:'nearest'});
  };
  place();
  window.addEventListener('resize',place); window.visualViewport?.addEventListener('resize',place); window.visualViewport?.addEventListener('scroll',place);
  return ()=>{ window.removeEventListener('resize',place); window.visualViewport?.removeEventListener('resize',place); window.visualViewport?.removeEventListener('scroll',place); };
 },[open,opened,opener,choiceCount]);
 useEffect(()=>{
  if(!open) return;
  menu.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
  const button=opener.current;
  const outside=(event:PointerEvent)=>{ if(!menu.current?.contains(event.target as Node)&&!button?.contains(event.target as Node)) setOpened(''); };
  document.addEventListener('pointerdown',outside);
  return ()=>document.removeEventListener('pointerdown',outside);
 },[open,opener]);
 const agentOf=(value:string)=>value.startsWith('agent:')?choices?.agents.find(agent=>agent.id===value.slice(6)):undefined;
 const nameOf=(value:string)=>agentOf(value)?.name??'';
 const shown=nameOf(assignee)||t('ncNoOneYet');
 const starting=agentOf(assignee);
 const choose=(value:string)=>{ setAssignee(value); setOpened(''); setFailed(''); pick.current?.focus(); };
 const chooseLine=(value:string)=>{ setLine(value); setOpened(''); setFailed(''); linePick.current?.focus(); };
 const lineName=lines.find(held=>held.slug===line)?.name;
 const agentLabel=triage?t('ncSpecifier'):t('ncAgent');
 const keys=(event:KeyboardEvent<HTMLDivElement>)=>{
  if(event.key==='Escape') { event.preventDefault(); event.stopPropagation(); setOpened(''); opener.current?.focus(); return; }
  if(event.key==='Tab') { setOpened(''); return; }
  const move=moves[event.key]; if(!move) return;
  event.preventDefault();
  const list=[...event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitemradio"]')];
  list[move(list.indexOf(event.target as HTMLElement),list.length)]?.focus();
 };
 const item=(value:string,label:ReactNode,lead:ReactNode)=><button key={value||'none'} type="button" className="menu__item" role="menuitemradio"
  aria-checked={assignee===value} onClick={()=>choose(value)}>{lead}<span className="menu__t">{label}</span>{assignee===value&&<ShellIcon name="check"/>}</button>;
 const lineItem=(value:string,label:ReactNode)=><button key={value||'whole'} type="button" className="menu__item" role="menuitemradio" aria-checked={line===value}
  onClick={()=>chooseLine(value)}><ShellIcon name="folder"/><span className="menu__t">{label}</span>{line===value&&<ShellIcon name="check"/>}</button>;
 const close=()=>box.current?.close();
 // An answer pasted in the title is a Task whole (#5164): its first line there, the rest under what the description holds. One the
 // title has no room for stands in the description too, so no word is cut unsaid. One short line is the browser's own paste.
 const pasted=(event:ClipboardEvent<HTMLInputElement>)=>{
  const field=event.currentTarget, words=event.clipboardData.getData('text/plain').trim(); const {name,description:rest}=titled(words);
  const from=field.selectionStart??0, to=field.selectionEnd??0; const next=field.value.slice(0,from)+name+field.value.slice(to);
  if(!rest&&next.length<=field.maxLength) return;
  event.preventDefault();
  // Never half of an emoji where it is cut.
  setTitle(next.slice(0,field.maxLength).replace(/[\uD800-\uDBFF]$/,'')); setMissing(false);
  setDescription([description.trimEnd(),next.length>field.maxLength?words:rest].filter(Boolean).join('\n\n'));
 };
 const forget=()=>{ if(!start) { keptTitle.clear(); keptDescription.clear(); } lostKey.clear(); };
 async function save() {
  if(removed) return;
  if(saving) return;
  if(!title.trim()) { setMissing(true); titleField.current?.focus(); return; }
  // Hermes's numbers are whole numbers: a priority of 0 or more (blank is 0), and a turn limit of at least one.
  if(priority.trim()&&(!/^\d+$/.test(priority.trim())||!Number.isSafeInteger(Number(priority)))) { setFailed(t('ncNumberInvalid')); return; }
  const turns=goalTurns.trim();
  if(goalMode&&turns&&(!/^\d+$/.test(turns)||Number(turns)<1||Number(turns)>1000||!Number.isSafeInteger(Number(turns)))) { setFailed(t('ncGoalTurnsInvalid')); return; }
  if(workspaceKind==='dir'&&!workspacePath.trim()) { setFailed(t('ncWorkspacePathMissing')); return; }
  setSaving(true); setFailed(''); setMadeBefore('');
  const skillList=skills.split(',').map(skill=>skill.trim()).filter(Boolean);
  const runs=modelPicked(model.trim());
  const body={company,key,title,...description.trim()?{description}:{},assignee,priority:Number(priority)||0,
   ...skillList.length?{skills:skillList}:{},
   ...workspaceKind!=='scratch'?{workspace_kind:workspaceKind}:{},
   ...workspaceKind!=='scratch'&&workspacePath.trim()?{workspace_path:workspacePath.trim()}:{},
   ...parent?{parents:[parent]}:{},triage,
   ...goalMode?{goal_mode:true,...turns?{goal_max_turns:Number(turns)}:{}}:{},
   ...runs?{model:runs.model,...runs.provider?{provider:runs.provider}:{}}:{},...effort?{effort}:{},
   ...line?{line}:{}};
  let answer:Response|null=null;
  try { answer=await fetch(`/api/board/cards?${boardQuery(company)}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}); } catch { answer=null; }
  const sent=await answer?.json().catch(()=>null) as (MadeBoard&{error?:string})|null;
  if(answer?.ok&&sent?.made) { forget(); onMade(sent); close(); if(sent.waits) toast(t('ncNothingStarts'),{icon:'alert'}); return; }
  setSaving(false);
  if(!sent) { lostKey.write(key); setFailed(t('ncAnswerLost',t('ncAdd'))); return; }
  if(sent.error==='cardAlreadyMade'&&typeof sent.made==='string'&&sent.made) { lostKey.clear(); setMadeBefore(sent.made); setFailed(t('ncAlreadyMade')); return; }
  setFailed(sent.error==='cardAssigneeInvalid'?t('ncAssigneeGone'):sent.error==='cardLineInvalid'?t('ncLineGone'):sent.error==='cardParentInvalid'?t('ncParentGone'):t('ncFailed'));
 }
 return <dialog ref={box} className="gw modal modal--sm modal--fit nc-dlg" aria-labelledby="nc-title" onClose={()=>{ onClose(); if(opening.current) onOpen?.(opening.current); }}>
  <div className="modal__inner">
   <header className="modal__head"><div className="modal__titles"><h2 className="modal__title" id="nc-title">{columnName?t('ncTitleIn',columnName):t('newCard')}</h2></div>
    <button type="button" className="circle-btn" data-close aria-label={t('close')} title={t('close')} onClick={close}><ShellIcon name="x"/></button></header>
   <div className="modal__body"><div className="nc-form">
    <div className="nc-field"><label className="nc-label" htmlFor="nc-t">{t('title')}</label>
     <input ref={titleField} type="text" className="set-input nc-title" id="nc-t" dir="auto" autoComplete="off" aria-required="true" aria-describedby="nc-t-err" aria-invalid={missing||undefined}
      placeholder={triage?t('ncTriageTitle'):undefined} value={title} maxLength={500}
      onChange={event=>{ setTitle(event.target.value); if(event.target.value.trim()) setMissing(false); }} onPaste={pasted}
      onKeyDown={event=>{ if(event.key==='Enter'&&!event.nativeEvent.isComposing) { event.preventDefault(); void save(); } }}/>
     <span className="set-err" id="nc-t-err" hidden={!missing}>{t('ncTitleMissing')}</span></div>
    <div className="nc-field"><label className="nc-label" htmlFor="nc-d">{t('ncDescription')}</label>
     <textarea className="set-input set-textarea nc-desc" id="nc-d" dir="auto" rows={3} value={description} maxLength={20000}
      onChange={event=>setDescription(event.target.value)} onKeyDown={event=>{ if(event.key==='Enter'&&(event.ctrlKey||event.metaKey)) { event.preventDefault(); void save(); } }}/></div>
    <div className="nc-grid">
     <div className="nc-field nc-agent"><span className="nc-label" id="nc-ag-l">{agentLabel}</span>
      <button ref={pick} type="button" className="nc-pick" id="nc-ag" aria-haspopup="menu" aria-expanded={opened==='assignee'} aria-controls={opened==='assignee'?menuId:undefined}
       aria-label={t(triage?'ncSpecifierIs':'ncAgentIs',shown)} title={agentLabel} disabled={removed} onClick={()=>setOpened(opened==='assignee'?'':'assignee')}>{agentOf(assignee)?<AgentFace agent={assignee.slice(6)} size={20}/>:<NoOne size={20}/>}<span className="od-truncate"><bdi>{shown}</bdi></span><ShellIcon name="chevronDown"/></button>
      {starting&&!triage&&!parent&&<span className="sym sym--ok" id="nc-bolt" role="img" aria-label={t('ncStartsAtOnce',starting.name)} title={t('ncStartsAtOnce',starting.name)}><ShellIcon name="bolt"/></span>}
      {opened==='assignee'&&<div ref={menu} className="menu nc-menu" id={menuId} role="menu" aria-label={agentLabel} onKeyDown={keys}>
       {!!choices?.agents.length&&<div className="menu__label" role="presentation">{t('ncAgents')}</div>}
       {choices?.agents.map(agent=>item(`agent:${agent.id}`,<bdi>{agent.name}</bdi>,<AgentFace agent={agent.id} size={22}/>))}
       <div className="menu__sep" role="separator"/>
       {item('',t('ncNoOneYet'),<NoOne size={22}/>)}
      </div>}
     </div>
     <div className="nc-field nc-priority"><label className="nc-label" htmlFor="nc-pri">{t('ncPriority')}</label>
      <input type="number" className="set-input" id="nc-pri" min={0} step={1} inputMode="numeric" value={priority} onChange={event=>setPriority(event.target.value)}/></div>
    </div>
    <div className="nc-field"><label className="nc-check nc-specify"><input type="checkbox" checked={specifies} onChange={event=>{ setSpecifies(event.target.checked); setFailed(''); }}/><span>{t('ncSpecify')}</span></label></div>
    <div className="nc-field"><label className="nc-label" htmlFor="nc-skills">{t('ncSkills')}</label>
     <input type="text" className="set-input" id="nc-skills" dir="auto" autoComplete="off" placeholder={t('ncSkillsPlaceholder')} value={skills} maxLength={200} onChange={event=>setSkills(event.target.value)}/></div>
    <div className="nc-field"><label className="nc-label" htmlFor="nc-ws">{t('ncWorkspace')}</label>
     <select className="set-input" id="nc-ws" value={workspaceKind} onChange={event=>{ setWorkspaceKind(event.target.value); setFailed(''); }}>
      <option value="scratch">{t('ncWorkspaceScratch')}</option>
      <option value="worktree">{t('ncWorkspaceWorktree')}</option>
      <option value="dir">{t('ncWorkspaceDir')}</option>
     </select>
     {workspaceKind!=='scratch'&&<><label className="nc-label" htmlFor="nc-wsp">{t('ncWorkspacePath')}</label>
      <input type="text" className="set-input" id="nc-wsp" dir="ltr" autoComplete="off" spellCheck={false} placeholder={workspaceKind==='dir'?t('ncWorkspacePathDir'):t('ncWorkspacePathWorktree')} value={workspacePath} maxLength={1000} onChange={event=>{ setWorkspacePath(event.target.value); setFailed(''); }}/></>}</div>
    <div className="nc-field"><label className="nc-label" htmlFor="nc-parent">{t('ncParent')}</label>
     <select className="set-input" id="nc-parent" value={parent} onChange={event=>setParent(event.target.value)}>
      <option value="">{t('ncNoParent')}</option>
      {tasks.map(task=><option key={task.id} value={task.id}>{short(task.title)}{tasks.some(other=>other.id!==task.id&&short(other.title)===short(task.title))&&` (${task.id})`}</option>)}
     </select></div>
    <div className="nc-field nc-goal">
     <label className="nc-check"><input type="checkbox" checked={goalMode} onChange={event=>{ setGoalMode(event.target.checked); setFailed(''); }}/><span>{t('ncGoalMode')}</span></label>
     {goalMode&&<input type="number" className="set-input" id="nc-turns" min={1} max={1000} step={1} inputMode="numeric" aria-label={t('ncGoalMaxTurns')} placeholder={t('ncGoalMaxTurns')} value={goalTurns} onChange={event=>setGoalTurns(event.target.value)}/>}</div>
    {lines.length>0&&<div className="nc-field nc-line-field"><span className="nc-label">{t('businessLine')}</span>
     <button ref={linePick} type="button" className="nc-pick nc-line" id="nc-line" aria-haspopup="menu" aria-expanded={opened==='line'} aria-controls={opened==='line'?lineMenuId:undefined}
      aria-label={t('ncLineIs',lineName??t('wholeCompany'))} title={t('businessLine')} onClick={()=>setOpened(opened==='line'?'':'line')}>
      <ShellIcon name="folder"/><span className="od-truncate">{lineName?<bdi dir="auto">{lineName}</bdi>:t('wholeCompany')}</span><ShellIcon name="chevronDown"/></button>
     {opened==='line'&&<div ref={menu} className="menu nc-menu nc-line-menu" id={lineMenuId} role="menu" aria-label={t('businessLine')} onKeyDown={keys}>
      {lines.map(held=>lineItem(held.slug,<bdi dir="auto">{held.name}</bdi>))}
      <div className="menu__sep" role="separator"/>
      {lineItem('',t('wholeCompany'))}
     </div>}</div>}
    <details className="nc-adv" onToggle={event=>setAdvanced(event.currentTarget.open)}><summary>{t('ncAdvanced')}</summary>
     <div className="nc-form">
      <div className="nc-field"><label className="nc-label" htmlFor="nc-model">{t('ncModel')}</label>
       {providers&&!providers.length?<input type="text" className="set-input" id="nc-model" dir="ltr" autoComplete="off" spellCheck={false} placeholder={t('ncModelOwn')} value={model} maxLength={200} onChange={event=>setModel(event.target.value)}/>
        :<select className="set-input" id="nc-model" value={model} aria-busy={!providers||undefined} onChange={event=>setModel(event.target.value)}><option value="">{t('ncModelOwn')}</option>{providers&&<ModelOptions providers={providers}/>}</select>}</div>
      <div className="nc-field"><label className="nc-label" htmlFor="nc-effort">{t('ncEffort')}</label>
       <select className="set-input" id="nc-effort" value={effort} onChange={event=>setEffort(event.target.value)}><EffortOptions own={t('ncEffortOwn')}/></select></div>
      <div className="nc-field nc-estimate"><button type="button" className="btn btn--secondary btn--sm" disabled={removed||estimate.asking||!title.trim()} aria-busy={estimate.asking||undefined} onClick={()=>void estimate.ask()}>{t(estimate.asking?'estimateAsking':'estimateAsk')}</button><EstimateSaid estimate={estimate}/></div>
     </div></details>
    {removed&&<BoardNotMember name={removedFrom} className="set-err"/>}
    {failed&&<p className="set-err" role="alert">{failed}</p>}
    {failed&&madeBefore&&onOpen&&<div className="nc-already"><button type="button" className="btn btn--secondary" onClick={()=>{ opening.current=madeBefore; forget(); close(); }}>{t('ncOpenCard')}</button></div>}
   </div></div>
   <footer className="modal__foot modal__foot--end">
    <button type="button" className="btn btn--secondary" data-close onClick={()=>{ forget(); close(); }}>{t('cancel')}</button>
    <button type="button" className="btn btn--primary" disabled={saving||removed} onClick={()=>void save()}>{t('ncAdd')}</button>
   </footer>
  </div>
 </dialog>;
}
