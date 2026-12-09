'use client';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { canMove, columnLabel, columnText, refusalKey } from '@/lib/board-columns.mjs';
import { tickTodo } from '@/lib/card-description.mjs';
import { changeCard, moveCard, type CardChange, type ChangeAnswer } from './card-move';
import { CardDescription } from './card-description';
import { CardLineName, useLineWords } from './card-line';
import { useKeptText } from './kept-text';
import type { BoardLine } from './board-read';
import type { CardLine } from '@/lib/business-lines-skill.mjs';

// What a Member who may write changes in the Card window (spec #831, #837; design-reference-card: cwHeadHTML's status
// button and title, cwDescHTML, cwSideHTML's date and waits-for rows, popHTML 'status' and 'waits', cwSetCol,
// cwTitleSave). Each change is one request with one field (app/card-move.ts), and the Card is read again after it. A
// title or description is saved only over what the person started from: one changed meanwhile by someone else keeps their
// words, the person's own stay in the field, and the window says so. A Viewer gets none of these (app/card-window.tsx).
type Say=(key:string,...values:unknown[])=>string;
type Done=(answer:ChangeAnswer)=>void;
const moves:Record<string,(index:number,count:number)=>number>={ArrowDown:(i,n)=>(i+1)%n,ArrowUp:(i,n)=>(i-1+n)%n,Home:()=>0,End:(_,n)=>n-1};

/** A small menu under its button: opens on press, Escape closes it back to the button without closing the Card. */
function useMenu() {
 const [open,setOpen]=useState(false); const buttonRef=useRef<HTMLButtonElement>(null); const menuRef=useRef<HTMLDivElement>(null); const id=useId();
 useEffect(()=>{
  if(!open) return;
  (menuRef.current?.querySelector<HTMLElement>('[aria-checked="true"]:not([aria-disabled="true"])')??menuRef.current?.querySelector<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"])'))?.focus();
  const outside=(event:PointerEvent)=>{ if(!menuRef.current?.contains(event.target as Node)&&!buttonRef.current?.contains(event.target as Node)) setOpen(false); };
  document.addEventListener('pointerdown',outside);
  return ()=>document.removeEventListener('pointerdown',outside);
 },[open]);
 const keys=(event:KeyboardEvent<HTMLDivElement>)=>{
  if(event.key==='Escape') { event.preventDefault(); event.stopPropagation(); setOpen(false); buttonRef.current?.focus(); return; }
  if(event.key==='Tab') { setOpen(false); return; }
  const move=moves[event.key]; if(!move) return;
  event.preventDefault();
  const list=[...event.currentTarget.querySelectorAll<HTMLElement>('[role^="menuitem"]')];
  list[move(list.indexOf(event.target as HTMLElement),list.length)]?.focus();
 };
 const close=()=>{ setOpen(false); buttonRef.current?.focus(); };
 return {open,setOpen,buttonRef,menuRef,id,keys,close};
}

/** The status in the head, a button that opens the Engine's own columns; a column its workflow does not allow from
 * where the Task is says why, and is not offered. */
export function StatusMenu({company,card,column,lead,columns,manual,onBoard}:{company:string,card:string,column:string,lead:ReactNode,
 columns:import('./board-read').BoardColumn[],manual:Record<string,string[]>,onBoard:Done}) {
 const {t,language}=useI18n(); const {open,setOpen,buttonRef,menuRef,id,keys,close}=useMenu();
 const workflow={columns,manual,archived:'archived'};
 const name=(value:string)=>columnText(workflow,value,t,language==='ar');
 async function choose(to:string) {
  close();
  if(to===column) return;
  await moveCard({company,card,from:column,to,t,columnName:name,workflow:{columns,manual},onBoard});
 }
 return <span className="cw-menu">
  <button ref={buttonRef} type="button" className="cw-status" id="cw-status" aria-haspopup="menu" aria-expanded={open}
   aria-controls={open?id:undefined} aria-label={t('cardStatusIs',name(column))} onClick={()=>setOpen(!open)}>{lead}<span>{name(column)}</span><ShellIcon name="chevronDown"/></button>
  {open&&<div ref={menuRef} className="menu cw-pop cw-pop--start" id={id} role="menu" aria-label={t('cardStatus')} onKeyDown={keys}>
   {columns.map(value=>{ const allowed=canMove(workflow,column,value.key);
    return <button key={value.key} type="button" className="menu__item" role="menuitemradio" aria-checked={value.key===column} aria-disabled={!allowed&&value.key!==column||undefined}
     title={!allowed&&value.key!==column?t(refusalKey(workflow,column,value.key),name(value.key)):undefined} onClick={()=>{ if(allowed) void choose(value.key); }}>
     <span className="menu__t">{name(value.key)}{!allowed&&value.key!==column&&<span className="menu__d">{t(refusalKey(workflow,column,value.key),name(value.key))}</span>}</span>{value.key===column&&<ShellIcon name="check"/>}</button>; })}
  </div>}
 </span>;
}

/** The answer a refused save says, by the route's error. */
const saveRefusal=(c:Say,error?:string)=>error==='cardChanged'?c('cwChanged'):error==='cardInvalid'?c('cwTitleMissing'):c('cwSaveFailed');

/** A moment in this page's order of events: each Card read asked, and each save refused as changed, takes the next one. */
let moments=0;
export const nextMoment=()=>++moments;
/** A title or description field open: the text it started from, the person's words, the moment it opened, and `behind`. */
type Editing={from:string,value:string,since:number,behind:number|null};

/**
 * A title or description saved over text someone else changed meanwhile (#1743, as Company knowledge does, #1359): the
 * person's words stay in the field, the Card is read again, and once a read asked after the refusal has come back, the
 * Card's text as it is now is shown under the field and taken as what the field started from, so the next save is made
 * over it. Until then nothing is shown as the Card's text now, and a read again that fails keeps the field as it is.
 * `behind`: the moment the last refusal as changed came back; `readAt`: the moment the read the window shows was asked.
 */
function caughtUp(editing:Editing|null,now:string,readAt:number,set:(next:Editing)=>void) {
 const caught=!!editing&&editing.behind!==null&&readAt>editing.behind;
 if(caught&&editing.from!==now) set({...editing,from:now});
 return caught;
}

/** Marks the field a save was sent from as refused as changed, now: not a field opened again since, nor another Card's. */
const refusedFrom=(sent:Editing)=>{ const behind=nextMoment(); return <T extends Editing>(now:T|null)=>now&&now.since===sent.since?{...now,behind}:now; };

/**
 * The title: for a Member who may write, a button that becomes a field with Save and Cancel (Enter saves, Escape
 * cancels); for anyone else, and before the Card's read, its text. The window keeps this one heading for every Card it
 * shows, so another Card opened in it starts on its own title with no field open. What is typed is kept in the person's
 * browser (#1746, app/kept-text.ts), and its field opens by itself when a kept title waited.
 */
export function TitleEdit({company,card,title,person,readAt,editable,c,onSaved}:{company:string,card:string,title:string,person:string,readAt:number,editable:boolean,c:Say,onSaved:Done}) {
 const [open,setOpen]=useState<Editing&{card:string}|null>(null);
 const editing=open?.card===card&&editable?open:null;
 const setEditing=(next:Editing|null)=>setOpen(next&&{...next,card});
 const caught=caughtUp(editing,title,readAt,setEditing);
 const [said,setSaid]=useState(''); const [saving,setSaving]=useState(false);
 const field=useRef<HTMLInputElement>(null); const opener=useRef<HTMLButtonElement>(null);
 const kept=useKeptText(person,`card:${card}:title`); const fromDraft=useRef(false);
 useEffect(()=>{
  if(fromDraft.current||!kept.restored||!editable||!title.trim()) return;
  fromDraft.current=true;
  setOpen({card,from:kept.from??title,value:kept.text,since:nextMoment(),behind:null});
 },[kept.restored,editable,title]); // eslint-disable-line react-hooks/exhaustive-deps -- once, when a kept title and the Card's own title are both here
 // A refusal as changed takes the title as it is now as what the field starts from (#1743): the kept draft follows it.
 const startedAt=editing?.from;
 useEffect(()=>{ if(editing&&editing.value===kept.text) kept.write(editing.value,editing.from); },[startedAt]); // eslint-disable-line react-hooks/exhaustive-deps -- only when what the field started from moved
 // On opening only: a refusal keeps the keyboard where it is and the person's words unselected.
 const opened=!!editing;
 useEffect(()=>{ if(opened) { field.current?.focus(); field.current?.select(); } },[opened]);
 const leave=()=>{ setEditing(null); setSaid(''); kept.clear(); requestAnimationFrame(()=>opener.current?.focus()); };
 async function save() {
  if(!editing||saving) return;
  if(!editing.value.trim()) { setSaid(c('cwTitleMissing')); field.current?.focus(); return; }
  if(editing.value.trim()===editing.from) { leave(); return; }
  setSaving(true); setSaid('');
  const answer=await changeCard(company,card,{title:editing.value,was:editing.from});
  setSaving(false);
  if(answer.ok) { onSaved(answer); leave(); return; }
  // Taken now, before the read again it asks below, not when React runs the update.
  if(answer.error==='cardChanged') setOpen(refusedFrom(editing));
  setSaid(saveRefusal(c,answer.error)); onSaved({});
 }
 if(!editing) return <h2 className="cw-title" id="cw-title" tabIndex={-1} dir="auto">{!editable?title:
  <button ref={opener} type="button" className="cw-title-btn" title={c('cwRename')} onClick={()=>setEditing({from:title,value:title,since:nextMoment(),behind:null})}>{title}</button>}</h2>;
 return <div className="cw-title-edit">
  <h2 className="sr-only" id="cw-title" tabIndex={-1}>{title}</h2>
  <label className="sr-only" htmlFor="cw-title-in">{c('cwTitleLabel')}</label>
  <input ref={field} type="text" className="set-input cw-title-in" id="cw-title-in" dir="auto" value={editing.value} maxLength={500} aria-describedby="cw-title-err" aria-invalid={!!said||undefined}
   onChange={event=>{ setEditing({...editing,value:event.target.value}); kept.write(event.target.value,editing.from); }}
   onKeyDown={event=>{ if(event.key==='Enter'&&!event.nativeEvent.isComposing) { event.preventDefault(); void save(); } else if(event.key==='Escape') { event.preventDefault(); event.stopPropagation(); leave(); } }}/>
  <span className="set-err" id="cw-title-err" role="alert" hidden={!said}>{said}</span>
  {caught&&<p className="cw-now cw-now--title" data-now="title" dir="auto">{title}</p>}
  <div className="cw-edit-row"><button type="button" className="btn btn--secondary btn--sm" onClick={leave}>{c('cwCancel')}</button>
   <button type="button" className="btn btn--primary btn--sm" disabled={saving} onClick={()=>void save()}>{c('cwSave')}</button></div>
 </div>;
}

/**
 * The description: read drawn with its to-do items ticked in place, an Edit button beside it (or "Add a description"),
 * and in edit, its Markdown in a field with Cancel and Done. A tick shows at once and is sent as that line alone. What is
 * typed is kept in the person's browser (#1746, app/kept-text.ts), and the field opens by itself when a kept description
 * waited.
 */
export function DescriptionEdit({company,card,body,person,readAt,ui,c,onSaved}:{company:string,card:string,body:string,person:string,readAt:number,ui:'rtl'|'ltr',c:Say,onSaved:Done}) {
 const [editing,setEditing]=useState<Editing|null>(null);
 const caught=caughtUp(editing,body,readAt,setEditing);
 const [said,setSaid]=useState(''); const [saving,setSaving]=useState(false);
 // A tick shows at once, over the description it was made on, until the Card's own read says something new.
 const [ticked,setTicked]=useState<{on:string,body:string}|null>(null);
 if(ticked&&ticked.on!==body) setTicked(null);
 const field=useRef<HTMLTextAreaElement>(null); const pen=useRef<HTMLButtonElement>(null);
 const kept=useKeptText(person,`card:${card}:description`); const fromDraft=useRef(false);
 useEffect(()=>{
  if(fromDraft.current||!kept.restored) return;
  fromDraft.current=true;
  setEditing({from:kept.from??body,value:kept.text,since:nextMoment(),behind:null});
 },[kept.restored,body]); // eslint-disable-line react-hooks/exhaustive-deps -- once, as the kept description and the Card's own read arrive
 // A refusal as changed takes the description as it is now as what the field starts from (#1743): the kept draft follows it.
 const startedAt=editing?.from;
 useEffect(()=>{ if(editing&&editing.value===kept.text) kept.write(editing.value,editing.from); },[startedAt]); // eslint-disable-line react-hooks/exhaustive-deps -- only when what the field started from moved
 const opened=!!editing;
 useEffect(()=>{ if(opened) field.current?.focus(); },[opened]);
 const leave=()=>{ setEditing(null); setSaid(''); kept.clear(); requestAnimationFrame(()=>pen.current?.focus()); };
 async function save() {
  if(!editing||saving) return;
  if(editing.value===editing.from) { leave(); return; }
  setSaving(true); setSaid('');
  const answer=await changeCard(company,card,{description:editing.value,was:editing.from});
  setSaving(false);
  if(answer.ok) { onSaved(answer); leave(); return; }
  if(answer.error==='cardChanged') setEditing(refusedFrom(editing));
  setSaid(saveRefusal(c,answer.error)); onSaved({});
 }
 async function tick(index:number,text:string,done:boolean) {
  const next=tickTodo(ticked?.body??body,index,text,done); if(next===null) return;
  setTicked({on:body,body:next}); setSaid('');
  const answer=await changeCard(company,card,{tick:{index,text,done}} as CardChange);
  if(answer.ok) { onSaved(answer); return; }
  setTicked(null); setSaid(saveRefusal(c,answer.error)); onSaved({});
 }
 const h=<h3 className="sr-only" id="cw-h-desc">{c('cwDescription')}</h3>;
 if(editing) return <section className="cw-sec cw-desc-sec is-edit" aria-labelledby="cw-h-desc">{h}
  <label className="sr-only" htmlFor="cw-desc-in">{c('cwDescription')}</label>
  <textarea ref={field} className="set-input set-textarea cw-desc-in" id="cw-desc-in" dir="auto" rows={8} value={editing.value} maxLength={20000} aria-describedby="cw-desc-err cw-desc-hint"
   onChange={event=>{ setEditing({...editing,value:event.target.value}); kept.write(event.target.value,editing.from); }}
   onKeyDown={event=>{ if(event.key==='Escape') { event.preventDefault(); event.stopPropagation(); leave(); } else if(event.key==='Enter'&&(event.ctrlKey||event.metaKey)) { event.preventDefault(); void save(); } }}/>
  <p className="cw-said" id="cw-desc-hint">{c('cwDescriptionHint')}</p>
  <span className="set-err" id="cw-desc-err" role="alert" hidden={!said}>{said}</span>
  <div className="cw-edit-row"><button type="button" className="btn btn--secondary btn--sm" onClick={leave}>{c('cwCancel')}</button>
   <button type="button" className="btn btn--primary btn--sm" disabled={saving} onClick={()=>void save()}>{c('cwDone')}</button></div>
  {caught&&<div className="cw-now" data-now="description">{body.trim()?<CardDescription body={body} ui={ui} c={c}/>:<p className="cw-said">{c('cwNoDescription')}</p>}</div>}
 </section>;
 const shown=ticked?.body??body;
 const start=()=>{ setSaid(''); setEditing({from:body,value:body,since:nextMoment(),behind:null}); };
 return <section className={`cw-sec cw-desc-sec${shown.trim()?'':' is-empty'}`} aria-labelledby="cw-h-desc">{h}
  {shown.trim()?<div className="cw-desc-row"><div className="de-host"><CardDescription body={shown} ui={ui} c={c} onTick={(index,text,done)=>void tick(index,text,done)}/></div>
   <button ref={pen} type="button" className="ib ib--sm cw-pen" aria-label={c('cwEditDescription')} title={c('cwEdit')} onClick={start}><ShellIcon name="pencil"/></button></div>
   :<button ref={pen} type="button" className="cw-empty cw-empty--btn" onClick={start}>{c('cwAddDescription')}</button>}
  {said&&<p className="cw-said is-bad" role="alert">{said}</p>}
 </section>;
}

/**
 * The publishing date (design-reference-card: cwSideHTML's #cw-date-b row and its 'cw-date' action): a quiet button with
 * the date in the interface's language, or only the calendar symbol, that opens the browser's picker on a hidden date
 * field. A browser that cannot open the picker gets the row's raw date field in the button's place. Cleared is none.
 */
export function DateRow({company,card,publishOn,c,label,onSaved}:{company:string,card:string,publishOn:string|null,c:Say,label:string,onSaved:Done}) {
 const {locale}=useI18n();
 const [said,setSaid]=useState(''); const [value,setValue]=useState<{card:string,on:string|null,value:string}|null>(null);
 const [raw,setRaw]=useState(false);
 const field=useRef<HTMLInputElement>(null); const opener=useRef<HTMLButtonElement>(null);
 if(value&&(value.card!==card||value.on!==publishOn)) setValue(null);
 useEffect(()=>{ if(raw) field.current?.focus(); },[raw]);
 async function save(next:string) {
  setValue({card,on:publishOn,value:next}); setSaid('');
  const answer=await changeCard(company,card,{publishOn:next});
  if(answer.ok) { onSaved(answer); return; }
  setValue(null); setSaid(c('cwSaveFailed'));
 }
 function open() {
  try { field.current!.showPicker(); } catch { setRaw(true); }
 }
 const shown=value?.value??publishOn??'';
 const words=shown?new Date(`${shown}T12:00:00Z`).toLocaleDateString(locale,{day:'numeric',month:'short',timeZone:'UTC'}):'';
 const change=(next:string)=>{ void save(next); if(!raw) opener.current?.focus(); };
 return <>
  {raw?<div className="cwp"><span className="cwp__ic" title={label} aria-hidden="true"><ShellIcon name="calendar"/></span><label className="sr-only" htmlFor="cw-date">{label}</label>
   <input ref={field} type="date" className="set-input cw-input" id="cw-date" value={shown} title={label} onChange={event=>change(event.target.value)}/></div>
   :<div className="cwp cwp--date">
    <button ref={opener} type="button" className={`cwp__b${shown?'':' is-empty'}`} id="cw-date-b" aria-label={c('cwDateIs',words||c('cwNone'))} title={label} onClick={open}>
     <span className="cwp__ic"><ShellIcon name="calendar"/></span>{shown?<span className="num">{words}</span>:<span className="cwp__add">{c('cwAdd')}</span>}</button>
    <input ref={field} type="date" className="cwp__date" id="cw-date" value={shown} tabIndex={-1} aria-hidden="true" onChange={event=>change(event.target.value)}/></div>}
  {said&&<p className="cw-said is-bad" role="alert">{said}</p>}
 </>;
}

export type WaitChoice={id:string,title:string,column:string};
/** The Cards this one waits for: each chip with its remove button, and the add button that opens the Cards it may wait for. */
export function WaitsFor({company,card,chips,choices,c,onSaved}:{company:string,card:string,chips:{id:string|null,title:string|null,node:ReactNode}[],choices:WaitChoice[],c:Say,onSaved:Done}) {
 const {t}=useI18n(); const {open,setOpen,buttonRef,menuRef,id,keys}=useMenu(); const [said,setSaid]=useState('');
 async function send(change:CardChange) {
  setOpen(false); setSaid('');
  const answer=await changeCard(company,card,change);
  if(answer.ok) { onSaved(answer); return; }
  setSaid(answer.error==='cardWaitRefused'?t('cardWaitRefused'):c('cwSaveFailed')); onSaved({});
 }
 const add=<span className="cw-menu">
  <button ref={buttonRef} type="button" className={chips.length?'ib ib--sm':'cwp__b is-empty'} id="cw-waits" aria-haspopup="menu" aria-expanded={open} aria-controls={open?id:undefined}
   aria-label={c('cwWaitFor')} title={c('cwWaitsFor')} onClick={()=>setOpen(!open)}>
   {chips.length?<ShellIcon name="plus"/>:<><span className="cwp__ic"><ShellIcon name="hourglass"/></span><span className="cwp__add">{c('cwAdd')}</span></>}</button>
  {open&&<div ref={menuRef} className="menu cw-pop" id={id} role="menu" aria-label={c('cwWaitFor')} onKeyDown={keys}>
   {choices.length?choices.map(other=><button key={other.id} type="button" className="menu__item" role="menuitem" onClick={()=>void send({waitFor:other.id})}>
    <span className="menu__t"><bdi dir="auto">{other.title}</bdi><span className="menu__d">{(()=>{ const key=columnLabel(other.column); return key?t(key):other.column; })()}</span></span></button>)
    :<p className="menu__label">{c('cwNoWaitChoice')}</p>}
  </div>}
 </span>;
 return <>
  {chips.length?<div className="cwp cwp--chips"><span className="cwp__ic" title={c('cwWaitsFor')} aria-hidden="true"><ShellIcon name="hourglass"/></span><span className="sr-only">{c('cwWaitsFor')}:</span>
   <ul className="cw-chips">{chips.map((chip,index)=><li key={chip.id??`hidden-${index}`} className="cw-chip">{chip.node}
    {chip.id&&<button type="button" className="cw-chip__x" aria-label={c('cwStopWaiting',chip.title??'')} title={c('cwRemove')} onClick={()=>void send({stopWaitingFor:chip.id!})}><ShellIcon name="x"/></button>}</li>)}</ul>{add}</div>
   :<div className="cwp">{add}</div>}
  {said&&<p className="cw-said is-bad" role="alert">{said}</p>}
 </>;
}

/**
 * A Card's Business line (#1162, spec #1050; design-reference-card: cwSideHTML's rows, popHTML): the row is a button that
 * opens every line of the Company and Whole company, checked on the Card's own. A Card under a name that is not a line
 * shows it checked and marked, and is moved under a line from here. The choice shows at once; the plugin's route sets the
 * Engine's tenant and leaves the counted comment, and the board takes the answer, so the Card moves in its filter at once.
 * A refusal puts the Card's line back and says why.
 */
export function LineMenu({company,card,line,lines,c,label,onSaved}:{company:string,card:string,line:CardLine,lines:BoardLine[],c:Say,label:string,onSaved:Done}) {
 const {open,setOpen,buttonRef,menuRef,id,keys,close}=useMenu(); const [said,setSaid]=useState('');
 const [chosen,setChosen]=useState<{card:string,line:CardLine}|null>(null);
 const keyOf=(one:CardLine)=>one.kind==='line'?`line:${one.slug}`:one.kind==='whole'?'whole':`other:${one.name}`;
 // A choice shows at once, until the Card's own read says the same.
 if(chosen&&(chosen.card!==card||keyOf(chosen.line)===keyOf(line))) setChosen(null);
 const shown=chosen?.card===card?chosen.line:line;
 const words=useLineWords();
 async function choose(next:CardLine) {
  close();
  if(keyOf(next)===keyOf(shown)||next.kind==='other') return;
  setChosen({card,line:next}); setSaid('');
  const answer=await changeCard(company,card,{line:next.kind==='line'?next.slug:null});
  if(answer.ok) { onSaved(answer); return; }
  setChosen(null); setSaid(answer.error==='cardInvalid'?c('cwLineGone'):c('cwLineFailed')); onSaved({});
 }
 const choices:CardLine[]=[...lines.map(one=>({kind:'line',slug:one.slug,name:one.name}) as CardLine),{kind:'whole'}];
 const item=(one:CardLine,current:boolean)=><button key={keyOf(one)} type="button" className="menu__item" role="menuitemradio" aria-checked={current}
  aria-disabled={one.kind==='other'||undefined} onClick={()=>void choose(one)}><span className="menu__t"><CardLineName line={one} icon={false}/></span>{current&&<ShellIcon name="check"/>}</button>;
 return <>
  <div className="cwp cw-menu">
   <button ref={buttonRef} type="button" className="cwp__b" id="cw-line" aria-haspopup="menu" aria-expanded={open} aria-controls={open?id:undefined}
    aria-label={c('cwLineIs',words(shown))} title={label} onClick={()=>setOpen(!open)}>
    <span className="cwp__ic"><ShellIcon name="folder"/></span><CardLineName line={shown} icon={false}/></button>
   {open&&<div ref={menuRef} className="menu cw-pop" id={id} role="menu" aria-label={label} onKeyDown={keys}>
    {shown.kind==='other'&&item(shown,true)}
    {choices.map(one=>item(one,keyOf(one)===keyOf(shown)))}
   </div>}
  </div>
  {said&&<p className="cw-said is-bad" role="alert">{said}</p>}
 </>;
}
