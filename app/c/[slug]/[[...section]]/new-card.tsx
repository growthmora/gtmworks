'use client';
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { AgentFace } from '@/components/agent-face';
import type { BoardCard } from './board';
import { boardQuery, type BoardLine } from '@/app/board-read';
import { menuPlace } from '@/lib/menu-place.mjs';
import '@/app/new-card.css';

// New card (spec #831, #836; design-reference-card: ncOpen, ncSave, ncAsgHTML, ncSyncAsg, popHTML 'nc-asg'): one small
// form over the board, a title, a description, an Assignee and a publishing date. The Card is made on the Company's
// Engine: given to an Agent it starts at once (the lightning symbol says so), given to a Member it waits for them and no
// Agent picks it up, and given to nobody it waits. The menu offers "Assign to me" first, then the Agents the reader sees
// and the Members, then "No one yet". One request key for the dialog's life, so a double press or a retried request is
// one Card. Escape, Cancel and Close make nothing; the keyboard goes back where it was when the dialog closes.
// An answer that never came back (the request threw, or no JSON came) is not a Card refused: it may be on the board, and
// the next press, with the same key, will not make it twice (#1744). A retry the server finds changed after the key made
// its Card (cardAlreadyMade) changes nothing; the dialog says so and opens that Card (`onOpen`), where it is changed.
export type MadeBoard={made:string,cards?:BoardCard[],main?:{id:string,name:string}|null};
type Choices={me:string,agents:{id:string,name:string}[],people:{id:string,name:string}[]};
const moves:Record<string,(index:number,count:number)=>number>={ArrowDown:(i,n)=>(i+1)%n,ArrowUp:(i,n)=>(i-1+n)%n,Home:()=>0,End:(_,n)=>n-1};
const Initial=({name,size}:{name:string,size:number})=><span className="me__av lg-av" style={{'--av':`${size}px`} as CSSProperties} aria-hidden="true">{Array.from(name.trim())[0]||'?'}</span>;
const NoOne=({size}:{size:number})=><span className="cw-noone" style={{'--av':`${size}px`} as CSSProperties} aria-hidden="true"/>;

// A Card's Business line is chosen here (#1161, spec #1050), the Engine's tenant, which it takes only when a Card is made:
// a menu of the Company's lines, as the board read them, then Whole company (no tenant), never a typed name. It starts on
// the line the board is filtered by (`line`, a slug; '' for Whole company). A Company with no lines sees no choice.
export default function NewCard({company,line:filteredBy='',lines=[],onClose,onMade,onOpen}:{company:string,line?:string,lines?:BoardLine[],onClose:()=>void,onMade:(answer:MadeBoard)=>void,onOpen?:(card:string)=>void}) {
 const {t}=useI18n();
 const box=useRef<HTMLDialogElement>(null); const titleField=useRef<HTMLInputElement>(null); const pick=useRef<HTMLButtonElement>(null); const linePick=useRef<HTMLButtonElement>(null); const menu=useRef<HTMLDivElement>(null);
 const menuId=useId(); const lineMenuId=useId();
 const [key]=useState(()=>crypto.randomUUID());
 const [choices,setChoices]=useState<Choices|null>(null);
 const [title,setTitle]=useState(''); const [description,setDescription]=useState(''); const [assignee,setAssignee]=useState(''); const [publishOn,setPublishOn]=useState(''); const [chosenLine,setLine]=useState(filteredBy);
 // A line the board no longer reads (removed meanwhile) is Whole company here and in what is sent.
 const line=lines.some(held=>held.slug===chosenLine)?chosenLine:'';
 const [missing,setMissing]=useState(false); const [failed,setFailed]=useState(''); const [saving,setSaving]=useState(false);
 // The Card the request key had already made, when a changed retry was refused; opened once the dialog has closed.
 const [madeBefore,setMadeBefore]=useState(''); const opening=useRef('');
 // The menu open now: the Assignee's, the Business line's, or none.
 const [menuFor,setOpened]=useState<''|'assignee'|'line'>('');
 // The line menu closes when the Company's last line goes while it is open.
 const opened=menuFor==='line'&&!lines.length?'':menuFor; const open=opened!=='';
 const opener=opened==='line'?linePick:pick;
 useLayoutEffect(()=>{ const dialog=box.current; if(dialog&&!dialog.open) dialog.showModal(); titleField.current?.focus(); },[]);
 useEffect(()=>{
  let live=true;
  void fetch(`/api/board/cards?company=${encodeURIComponent(company)}&${boardQuery(company)}`,{cache:'no-store'})
   .then(async response=>response.ok?await response.json() as Choices:null,()=>null).then(found=>{ if(live&&found) setChoices(found); });
  return ()=>{ live=false; };
 },[company]);
 // ...and the keyboard goes back to the title.
 const lineMenuGone=menuFor==='line'&&!lines.length;
 useEffect(()=>{ if(lineMenuGone) titleField.current?.focus(); },[lineMenuGone]);
 // The open menu is placed as the reference places every Card popover (#1777, lib/menu-place.mjs): under its button when
 // it fits in the viewport, else above it, else on the side with more room and no taller than it, so on a phone its last
 // choice can be reached. Placed again when the window changes size or its choices arrive.
 const choiceCount=(choices?.agents.length??0)+(choices?.people.length??0)+lines.length;
 useLayoutEffect(()=>{
  const list=menu.current; const button=opener.current; if(!open||!list||!button) return;
  const place=()=>{
   const parent=(list.offsetParent??list.parentElement) as HTMLElement|null; if(!parent) return;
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
   const from=parent.getBoundingClientRect();
   Object.assign(list.style,{top:`${at.top-from.top-parent.clientTop}px`,left:`${at.left-from.left-parent.clientLeft}px`,maxHeight:`${at.height}px`});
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
 const personOf=(value:string)=>value.startsWith('member:')?choices?.people.find(person=>person.id===value.slice(7)):undefined;
 const nameOf=(value:string)=>agentOf(value)?.name??personOf(value)?.name??'';
 const faceOf=(value:string,size:number)=>{ const agent=agentOf(value); const person=personOf(value);
  return agent?<AgentFace agent={agent.id} size={size}/>:person?<Initial name={person.name} size={size}/>:<NoOne size={size}/>; };
 const shown=nameOf(assignee)||t('ncNoOneYet');
 const starting=agentOf(assignee);
 const choose=(value:string)=>{ setAssignee(value); setOpened(''); setFailed(''); pick.current?.focus(); };
 const chooseLine=(value:string)=>{ setLine(value); setOpened(''); setFailed(''); linePick.current?.focus(); };
 const lineName=lines.find(held=>held.slug===line)?.name;
 const keys=(event:KeyboardEvent<HTMLDivElement>)=>{
  if(event.key==='Escape') { event.preventDefault(); event.stopPropagation(); setOpened(''); opener.current?.focus(); return; }
  if(event.key==='Tab') { setOpened(''); return; }
  const move=moves[event.key]; if(!move) return;
  event.preventDefault();
  const list=[...event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitemradio"]')];
  list[move(list.indexOf(event.target as HTMLElement),list.length)]?.focus();
 };
 const item=(value:string,label:ReactNode,lead:ReactNode,checkable=true)=><button key={checkable?value||'none':'me'} type="button" className="menu__item" role="menuitemradio"
  aria-checked={checkable&&assignee===value} onClick={()=>choose(value)}>{lead}<span className="menu__t">{label}</span>{checkable&&assignee===value&&<ShellIcon name="check"/>}</button>;
 const lineItem=(value:string,label:ReactNode)=><button key={value||'whole'} type="button" className="menu__item" role="menuitemradio" aria-checked={line===value}
  onClick={()=>chooseLine(value)}><ShellIcon name="folder"/><span className="menu__t">{label}</span>{line===value&&<ShellIcon name="check"/>}</button>;
 const close=()=>box.current?.close();
 async function save() {
  if(saving) return;
  if(!title.trim()) { setMissing(true); titleField.current?.focus(); return; }
  setSaving(true); setFailed(''); setMadeBefore('');
  let answer:Response|null=null;
  try { answer=await fetch(`/api/board/cards?${boardQuery(company)}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,key,title,description,assignee,publishOn,...line?{line}:{}})}); } catch { answer=null; }
  const body=await answer?.json().catch(()=>null) as (MadeBoard&{error?:string})|null;
  if(answer?.ok&&body?.made) { onMade(body); close(); return; }
  setSaving(false);
  if(!body) { setFailed(t('ncAnswerLost',t('ncAdd'))); return; }
  if(body.error==='cardAlreadyMade'&&typeof body.made==='string'&&body.made) { setMadeBefore(body.made); setFailed(t('ncAlreadyMade')); return; }
  setFailed(body.error==='cardAssigneeInvalid'?t('ncAssigneeGone'):body.error==='cardLineInvalid'?t('ncLineGone'):t('ncFailed'));
 }
 return <dialog ref={box} className="gw modal modal--sm modal--fit nc-dlg" aria-labelledby="nc-title" onClose={()=>{ onClose(); if(opening.current) onOpen?.(opening.current); }}>
  <div className="modal__inner">
   <header className="modal__head"><div className="modal__titles"><h2 className="modal__title" id="nc-title">{t('newCard')}</h2></div>
    <button type="button" className="circle-btn" data-close aria-label={t('close')} title={t('close')} onClick={close}><ShellIcon name="x"/></button></header>
   <div className="modal__body"><div className="nc-form">
    <div className="nc-field"><label className="sr-only" htmlFor="nc-t">{t('title')}</label>
     <input ref={titleField} type="text" className="set-input nc-title" id="nc-t" dir="auto" autoComplete="off" aria-required="true" aria-describedby="nc-t-err" aria-invalid={missing||undefined}
      placeholder={t('title')} value={title} maxLength={500}
      onChange={event=>{ setTitle(event.target.value); if(event.target.value.trim()) setMissing(false); }}
      onKeyDown={event=>{ if(event.key==='Enter'&&!event.nativeEvent.isComposing) { event.preventDefault(); void save(); } }}
      onBlur={event=>{ if(!event.target.value.trim()&&!(event.relatedTarget as HTMLElement|null)?.closest('[data-close]')) setMissing(true); }}/>
     <span className="set-err" id="nc-t-err" hidden={!missing}>{t('ncTitleMissing')}</span></div>
    <div className="nc-field"><label className="sr-only" htmlFor="nc-d">{t('ncDescription')}</label>
     <textarea className="set-input nc-desc" id="nc-d" dir="auto" placeholder={t('ncDescription')} value={description} maxLength={20000} onChange={event=>setDescription(event.target.value)}/></div>
    <div className="nc-row">
     <button ref={pick} type="button" className="nc-pick" id="nc-asg" aria-haspopup="menu" aria-expanded={opened==='assignee'} aria-controls={opened==='assignee'?menuId:undefined}
      aria-label={t('ncAssigneeIs',shown)} title={t('ncAssignee')} onClick={()=>setOpened(opened==='assignee'?'':'assignee')}>{faceOf(assignee,20)}<span className="od-truncate"><bdi>{shown}</bdi></span><ShellIcon name="chevronDown"/></button>
     {starting&&<span className="sym sym--ok" id="nc-bolt" role="img" aria-label={t('ncStartsAtOnce',starting.name)} title={t('ncStartsAtOnce',starting.name)}><ShellIcon name="bolt"/></span>}
     <span className="od-fill"/>
     <label className="sr-only" htmlFor="nc-date">{t('publishingDate')}</label>
     <input type="date" className="set-input nc-date" id="nc-date" title={t('publishingDate')} value={publishOn} onChange={event=>setPublishOn(event.target.value)}/>
     {lines.length>0&&<button ref={linePick} type="button" className="nc-pick nc-line" id="nc-line" aria-haspopup="menu" aria-expanded={opened==='line'} aria-controls={opened==='line'?lineMenuId:undefined}
      aria-label={t('ncLineIs',lineName??t('wholeCompany'))} title={t('businessLine')} onClick={()=>setOpened(opened==='line'?'':'line')}>
      <ShellIcon name="folder"/><span className="od-truncate">{lineName?<bdi dir="auto">{lineName}</bdi>:t('wholeCompany')}</span><ShellIcon name="chevronDown"/></button>}
     {opened==='line'&&<div ref={menu} className="menu nc-menu nc-line-menu" id={lineMenuId} role="menu" aria-label={t('businessLine')} onKeyDown={keys}>
      {lines.map(held=>lineItem(held.slug,<bdi dir="auto">{held.name}</bdi>))}
      <div className="menu__sep" role="separator"/>
      {lineItem('',t('wholeCompany'))}
     </div>}
     {opened==='assignee'&&<div ref={menu} className="menu nc-menu" id={menuId} role="menu" aria-label={t('ncAssignee')} onKeyDown={keys}>
      {choices&&item(`member:${choices.me}`,t('assignToMe'),<Initial name={choices.people.find(person=>person.id===choices.me)?.name??''} size={22}/>,false)}
      {choices&&<div className="menu__sep" role="separator"/>}
      {!!choices?.agents.length&&<div className="menu__label" role="presentation">{t('ncAgents')}</div>}
      {choices?.agents.map(agent=>item(`agent:${agent.id}`,<bdi>{agent.name}</bdi>,<AgentFace agent={agent.id} size={22}/>))}
      {!!choices?.people.length&&<div className="menu__label" role="presentation">{t('ncPeople')}</div>}
      {choices?.people.map(person=>item(`member:${person.id}`,<><bdi>{person.name}</bdi>{person.id===choices.me&&<> <span className="menu__d" style={{display:'inline'}}>{t('ncYou')}</span></>}</>,<Initial name={person.name} size={22}/>))}
      <div className="menu__sep" role="separator"/>
      {item('',t('ncNoOneYet'),<NoOne size={22}/>)}
     </div>}
    </div>
    {failed&&<p className="set-err" role="alert">{failed}</p>}
    {failed&&madeBefore&&onOpen&&<div className="nc-already"><button type="button" className="btn btn--secondary" onClick={()=>{ opening.current=madeBefore; close(); }}>{t('ncOpenCard')}</button></div>}
   </div></div>
   <footer className="modal__foot modal__foot--end">
    <button type="button" className="btn btn--secondary" data-close onClick={close}>{t('cancel')}</button>
    <button type="button" className="btn btn--primary" disabled={saving} onClick={()=>void save()}>{t('ncAdd')}</button>
   </footer>
  </div>
 </dialog>;
}
