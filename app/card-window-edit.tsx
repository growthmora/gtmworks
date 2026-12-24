'use client';
import { effortLabelKey, effortLevels, knownEffort } from '@/lib/engine-effort.mjs';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { AgentsOlder, agentsOlder } from './agents-older';
import { ShellIcon } from '@/components/shell-icon';
import { canMove, columnLabel, columnText, refusalKey } from '@/lib/board-columns.mjs';
import { tickTodo } from '@/lib/card-description.mjs';
import { changeCard, moveCard, type CardChange, type ChangeAnswer } from './card-move';
import { CardDescription } from './card-description';
import { CardLineName, useLineWords } from './card-line';
import { useKeptText } from './kept-text';
import { ModelOptions, modelPicked, useModelOptions } from './card-model';
import { boardChoice, type BoardLine } from './board-read';
import type { CardLine } from '@/lib/business-lines-skill.mjs';

// What a Member who may write changes in the Task window (spec #831, #837; design-reference-card: cwHeadHTML's status
// button and title, cwDescHTML, cwSideHTML's waits-for rows, popHTML 'status' and 'waits', cwSetCol,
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
export function StatusMenu({company,board,card,column,lead,columns,manual,onBoard}:{company:string,board:string,card:string,column:string,lead:ReactNode,
 columns:import('./board-read').BoardColumn[],manual:Record<string,string[]>,onBoard:Done}) {
 const {t}=useI18n(); const {open,setOpen,buttonRef,menuRef,id,keys,close}=useMenu();
 const workflow={columns,manual,archived:'archived'};
 const name=(value:string)=>columnText(workflow,value);
 async function choose(to:string) {
  close();
  if(to===column) return;
  await moveCard({company,card,from:column,to,t,columnName:name,workflow:{columns,manual},onBoard,board});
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
const saveRefusal=(c:Say,error?:string)=>error===agentsOlder?agentsOlder:error==='cardChanged'?c('cwChanged'):error==='cardInvalid'?c('cwTitleMissing'):c('cwSaveFailed');

/** A moment in this page's order of events: each Card read asked, and each save refused as changed, takes the next one. */
let moments=0;
export const nextMoment=()=>++moments;
/** A choice shown at once, before the Card's read says it: the Card it was made on, and the moment its save was answered. */
export type Chosen={card:string,saved?:number};
/** Whether a choice gives way to what the Card's read says: another Card's, or a read asked after the choice was saved, which
 * says what the Task has now, though someone else chose again meanwhile (#4210). */
export const letGo=(chosen:Chosen,card:string,readAt:number)=>chosen.card!==card||chosen.saved!==undefined&&readAt>chosen.saved;
/** Marks a choice as saved, now, when it is still the one saved (`mine`): not one made again since. */
export const savedNow=<T extends Chosen>(mine:(one:T)=>boolean)=>{ const saved=nextMoment(); return (now:T|null)=>now&&mine(now)?{...now,saved}:now; };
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
export function TitleEdit({company,board=boardChoice(company),card,title,person,readAt,editable,c,onSaved}:{company:string,board?:string,card:string,title:string,person:string,readAt:number,editable:boolean,c:Say,onSaved:Done}) {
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
  const answer=await changeCard(company,card,{title:editing.value,was:editing.from},board);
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
  <input ref={field} type="text" className="set-input cw-title-in" id="cw-title-in" dir="auto" value={editing.value} maxLength={500} aria-describedby="cw-title-err" aria-invalid={!!said&&said!==agentsOlder||undefined}
   onChange={event=>{ setEditing({...editing,value:event.target.value}); kept.write(event.target.value,editing.from); }}
   onKeyDown={event=>{ if(event.key==='Enter'&&!event.nativeEvent.isComposing) { event.preventDefault(); void save(); } else if(event.key==='Escape') { event.preventDefault(); event.stopPropagation(); leave(); } }}/>
  {said===agentsOlder?<p className="cw-said" id="cw-title-err"><AgentsOlder company={company} onUpdated={()=>setSaid('')}/></p>:<span className="set-err" id="cw-title-err" role="alert" hidden={!said}>{said}</span>}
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
export function DescriptionEdit({company,board=boardChoice(company),card,body,person,readAt,c,onSaved}:{company:string,board?:string,card:string,body:string,person:string,readAt:number,c:Say,onSaved:Done}) {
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
  const answer=await changeCard(company,card,{description:editing.value,was:editing.from},board);
  setSaving(false);
  if(answer.ok) { onSaved(answer); leave(); return; }
  if(answer.error==='cardChanged') setEditing(refusedFrom(editing));
  setSaid(saveRefusal(c,answer.error)); onSaved({});
 }
 async function tick(index:number,text:string,done:boolean) {
  const next=tickTodo(ticked?.body??body,index,text,done); if(next===null) return;
  setTicked({on:body,body:next}); setSaid('');
  const answer=await changeCard(company,card,{tick:{index,text,done}} as CardChange,board);
  if(answer.ok) { onSaved(answer); return; }
  setTicked(null); setSaid(saveRefusal(c,answer.error)); onSaved({});
 }
 const h=<h3 className="sr-only" id="cw-h-desc">{c('cwDescription')}</h3>;
 if(editing) return <section className="cw-sec cw-desc-sec is-edit" aria-labelledby="cw-h-desc">{h}
  <label className="sr-only" htmlFor="cw-desc-in">{c('cwDescription')}</label>
  <textarea ref={field} className="set-input set-textarea cw-desc-in" id="cw-desc-in" dir="auto" rows={8} value={editing.value} maxLength={20000} placeholder={c('cwDescriptionHint')} aria-describedby="cw-desc-err"
   onChange={event=>{ setEditing({...editing,value:event.target.value}); kept.write(event.target.value,editing.from); }}
   onKeyDown={event=>{ if(event.key==='Escape') { event.preventDefault(); event.stopPropagation(); leave(); } else if(event.key==='Enter'&&(event.ctrlKey||event.metaKey)) { event.preventDefault(); void save(); } }}/>
  {said===agentsOlder?<p className="cw-said" id="cw-desc-err"><AgentsOlder company={company} onUpdated={()=>setSaid('')}/></p>:<span className="set-err" id="cw-desc-err" role="alert" hidden={!said}>{said}</span>}
  <div className="cw-edit-row"><button type="button" className="btn btn--secondary btn--sm" title={c('cwCancelTip')} onClick={leave}>{c('cwCancel')}</button>
   <button type="button" className="btn btn--primary btn--sm" title={c('cwDoneTip')} disabled={saving} onClick={()=>void save()}>{c('cwDone')}</button></div>
  {caught&&<div className="cw-now" data-now="description">{body.trim()?<CardDescription body={body} c={c}/>:<p className="cw-said">{c('cwNoDescription')}</p>}</div>}
 </section>;
 const shown=ticked?.body??body;
 const start=()=>{ setSaid(''); setEditing({from:body,value:body,since:nextMoment(),behind:null}); };
 return <section className={`cw-sec cw-desc-sec${shown.trim()?'':' is-empty'}`} aria-labelledby="cw-h-desc">{h}
  {shown.trim()?<div className="cw-desc-row"><div className="de-host"><CardDescription body={shown} c={c} onTick={(index,text,done)=>void tick(index,text,done)}/></div>
   <button ref={pen} type="button" className="ib ib--sm cw-pen" aria-label={c('cwEditDescription')} title={c('cwEdit')} onClick={start}><ShellIcon name="pencil"/></button></div>
   :<button ref={pen} type="button" className="cw-empty cw-empty--btn" onClick={start}>{c('cwAddDescription')}</button>}
  {said===agentsOlder?<p className="cw-said"><AgentsOlder company={company} onUpdated={()=>setSaid('')}/></p>:said&&<p className="cw-said is-bad" role="alert">{said}</p>}
 </section>;
}

export type WaitChoice={id:string,title:string,column:string};
/** The Cards this one waits for, or the Cards that wait for it: each chip with its remove button, and the add button
 * that opens the Cards it may be linked to. @param kind `parent` for the Cards this one waits for, `child` for the ones
 * that wait for it. */
export function WaitsFor({company,board=boardChoice(company),card,chips,choices,c,kind='parent',onSaved}:{company:string,board?:string,card:string,chips:{id:string|null,title:string|null,node:ReactNode}[],choices:WaitChoice[],c:Say,kind?:'parent'|'child',onSaved:Done}) {
 const {t}=useI18n(); const {open,setOpen,buttonRef,menuRef,id,keys}=useMenu(); const [said,setSaid]=useState('');
 const word=c(kind==='parent'?'cwWaitsFor':'cwChildren');
 const addWord=c(kind==='parent'?'cwWaitFor':'cwAddChild');
 const empty=c(kind==='parent'?'cwNoWaitChoice':'cwNoChildChoice');
 async function send(change:CardChange) {
  setOpen(false); setSaid('');
  const answer=await changeCard(company,card,change,board);
  if(answer.ok) { onSaved(answer); return; }
  setSaid(answer.error==='cardWaitRefused'?t('cardWaitRefused'):c('cwSaveFailed')); onSaved({});
 }
 const add=<span className="cw-menu">
  <button ref={buttonRef} type="button" className={chips.length?'ib ib--sm':'cwp__b is-empty'} aria-haspopup="menu" aria-expanded={open} aria-controls={open?id:undefined}
   aria-label={addWord} title={word} onClick={()=>setOpen(!open)}>
   {chips.length?<ShellIcon name="plus"/>:<><span className="cwp__ic"><ShellIcon name="hourglass"/></span><span className="cwp__add">{c('cwAdd')}</span></>}</button>
  {open&&<div ref={menuRef} className="menu cw-pop" id={id} role="menu" aria-label={addWord} onKeyDown={keys}>
   {choices.length?choices.map(other=><button key={other.id} type="button" className="menu__item" role="menuitem" onClick={()=>void send(kind==='parent'?{waitFor:other.id}:{child:other.id})}>
    <span className="menu__t"><bdi dir="auto">{other.title}</bdi><span className="menu__d">{(()=>{ const key=columnLabel(other.column); return key?t(key):other.column; })()}</span></span></button>)
    :<p className="menu__label">{empty}</p>}
  </div>}
 </span>;
 return <>
  {chips.length?<div className="cwp cwp--chips" data-label={word}><span className="cwp__ic" title={word} aria-hidden="true"><ShellIcon name="hourglass"/></span><span className="sr-only">{word}:</span>
   <ul className="cw-chips">{chips.map((chip,index)=><li key={chip.id??`hidden-${index}`} className="cw-chip">{chip.node}
    {chip.id&&<button type="button" className="cw-chip__x" aria-label={c(kind==='parent'?'cwStopWaiting':'cwRemoveChild',chip.title??'')} title={c('cwRemove')}
     onClick={()=>void send(kind==='parent'?{stopWaitingFor:chip.id!}:{stopChild:chip.id!})}><ShellIcon name="x"/></button>}</li>)}</ul>{add}</div>
   :<div className="cwp" data-label={word}>{add}</div>}
  {said===agentsOlder?<p className="cw-said"><AgentsOlder company={company} onUpdated={()=>setSaid('')}/></p>:said&&<p className="cw-said is-bad" role="alert">{said}</p>}
 </>;
}

/** A Task's priority (#2158): a number the Engine orders its queue by, higher first. A button becomes the field; Enter
 * saves it, Escape leaves it. */
export function PriorityEdit({company,board=boardChoice(company),card,priority,editable,c,onSaved}:{company:string;board?:string;card:string;priority:number;editable:boolean;c:Say;onSaved:Done}) {
 const [editing,setEditing]=useState<string|null>(null); const [said,setSaid]=useState(''); const [saving,setSaving]=useState(false);
 const field=useRef<HTMLInputElement>(null); const opener=useRef<HTMLButtonElement>(null);
 const opened=editing!==null;
 useEffect(()=>{ if(opened) { field.current?.focus(); field.current?.select(); } },[opened]);
 const leave=()=>{ setEditing(null); setSaid(''); requestAnimationFrame(()=>opener.current?.focus()); };
 async function save() {
  if(editing===null||saving) return;
  // An empty field is not a priority: Number('') is 0, which would quietly save 0.
  const value=editing.trim()===''?NaN:Number(editing);
  if(!Number.isSafeInteger(value)) { setSaid(c('cwPriorityInvalid')); field.current?.focus(); return; }
  if(value===priority) { leave(); return; }
  setSaving(true); setSaid('');
  const answer=await changeCard(company,card,{priority:value},board);
  setSaving(false);
  if(answer.ok) { onSaved(answer); leave(); return; }
  setSaid(c('cwPriorityFailed')); onSaved({});
 }
 return <>
  <div className="cwp" data-label={c('cwPriority')}>
   <span className="cwp__ic" title={c('cwPriority')} aria-hidden="true"><ShellIcon name="chart"/></span>
   <span className="sr-only">{c('cwPriority')}:</span>
   {editable&&editing!==null?<>
    <label className="sr-only" htmlFor="cw-priority">{c('cwPriority')}</label>
    <input ref={field} type="number" className="set-input cw-input cw-priority-in" id="cw-priority" value={editing} disabled={saving} step="1" aria-describedby={said?'cw-priority-err':undefined} aria-invalid={!!said||undefined}
     onChange={event=>setEditing(event.target.value)} onKeyDown={event=>{ if(event.key==='Enter') { event.preventDefault(); void save(); } else if(event.key==='Escape') { event.preventDefault(); event.stopPropagation(); leave(); } }}/>
   </>:editable?<button ref={opener} type="button" className="cwp__b" aria-label={c('cwPriorityIs',String(priority))} title={c('cwPriority')} onClick={()=>setEditing(String(priority))}><span className="num">{priority}</span></button>
    :<span className="cwp__s"><span className="num">{priority}</span></span>}
  </div>
  {said&&<p className="cw-said is-bad" id="cw-priority-err" role="alert">{said}</p>}
 </>;
}

/** A Task's model (#2158): the Engine's own model options, grouped by provider, with the profile default first; an
 * Engine with no options is typed. The choice is sent as the Engine's provider/model pair, or cleared. */
export function ModelEdit({company,board=boardChoice(company),card,model,provider,editable,c,onSaved}:{company:string;board?:string;card:string;model:string|null;provider:string|null;editable:boolean;c:Say;onSaved:Done}) {
 const [open,setOpen]=useState(false); const providers=useModelOptions(company,open); const [typed,setTyped]=useState(''); const [said,setSaid]=useState(''); const [saving,setSaving]=useState(false);
 const button=useRef<HTMLButtonElement>(null); const select=useRef<HTMLSelectElement>(null); const input=useRef<HTMLInputElement>(null);
 useEffect(()=>{ if(!open||!providers) return; if(providers.length) select.current?.focus(); else input.current?.focus(); },[open,providers]);
 const words=model?(provider?`${provider}: ${model}`:model):c('cwModelDefault');
 const choices=providers??[];
 // A model typed without a provider is drawn by a provider's own option when that catalog holds it, so the select never
 // falls back to "Default" for a model that is set.
 const currentValue=model?(provider?`${provider}::${model}`:choices.flatMap(one=>one.models.includes(model)?[`${one.slug}::${model}`]:[])[0]??model):'';
 const inCatalog=!model||choices.some(one=>one.models.includes(model)&&(!provider||one.slug===provider));
 const close=()=>{ setOpen(false); setSaid(''); requestAnimationFrame(()=>button.current?.focus()); };
 async function send(next:{provider:string,model:string}|null) {
  setSaving(true); setSaid('');
  const answer=await changeCard(company,card,{model:next},board);
  setSaving(false);
  if(answer.ok) { onSaved(answer); close(); return; }
  setSaid(c('cwModelFailed')); onSaved({});
 }
 if(!editable) return <div className="cwp" data-label={c('cwModel')}><span className="cwp__ic" title={c('cwModel')} aria-hidden="true"><ShellIcon name="cpu"/></span><span className="sr-only">{c('cwModel')}:</span><span className="cwp__s"><bdi dir="auto">{words}</bdi></span></div>;
 return <div className="cwp cw-menu" data-label={c('cwModel')}>
  <span className="cwp__ic" title={c('cwModel')} aria-hidden="true"><ShellIcon name="cpu"/></span>
  <span className="sr-only">{c('cwModel')}:</span>
  <button ref={button} type="button" className="cwp__b" aria-haspopup="dialog" aria-expanded={open} aria-label={c('cwModelIs',words)} title={c('cwModel')} onClick={()=>setOpen(!open)}><bdi className="od-truncate">{words}</bdi></button>
  {open&&<div className="menu cw-pop cw-model-pop" role="group" aria-label={c('cwModel')}>
   {!providers?<p className="menu__label">{c('cwReadingModels')}</p>
    :providers.length?<>
     <label className="sr-only" htmlFor="cw-model">{c('cwModel')}</label>
     <select ref={select} className="set-input cw-model-sel" id="cw-model" value={currentValue} disabled={saving}
      onKeyDown={event=>{ if(event.key==='Escape') { event.preventDefault(); event.stopPropagation(); close(); } }} onChange={event=>void send(modelPicked(event.target.value))}>
      <option value="">{c('cwModelDefault')}</option>
      {model&&!inCatalog&&<option value={provider?`${provider}::${model}`:model}>{words}</option>}
      <ModelOptions providers={providers}/>
     </select>
    </>:<>
     <label className="sr-only" htmlFor="cw-model-typed">{c('cwModel')}</label>
     <input ref={input} className="set-input cw-input" id="cw-model-typed" dir="ltr" value={typed} disabled={saving} placeholder={c('cwModelType')}
      onChange={event=>setTyped(event.target.value)} onKeyDown={event=>{ if(event.key==='Enter') { event.preventDefault(); if(typed.trim()) void send({provider:'',model:typed.trim()}); else void send(null); } else if(event.key==='Escape') { event.preventDefault(); event.stopPropagation(); close(); } }}/>
     <div className="cw-edit-row"><button type="button" className="btn btn--secondary btn--sm" onClick={()=>void send(null)}>{c('cwModelDefault')}</button>
      <button type="button" className="btn btn--primary btn--sm" disabled={saving||!typed.trim()} onClick={()=>void send({provider:'',model:typed.trim()})}>{c('cwSave')}</button></div>
    </>}
   {said&&<p className="cw-said is-bad" role="alert">{said}</p>}
  </div>}
 </div>;
}

/** A Task's thinking level (#4908; the Engine's reasoning_effort), its own beside its model: a menu of the Engine's levels, with
 * the Agent's own first, which clears it. A Viewer reads it, and only where the Task has one. */
export function EffortEdit({company,board=boardChoice(company),card,effort,editable,c,onSaved}:{company:string;board?:string;card:string;effort:string|null;editable:boolean;c:Say;onSaved:Done}) {
 const {t}=useI18n(); const {open,setOpen,buttonRef,menuRef,id,keys,close}=useMenu(); const [saving,setSaving]=useState(false); const [said,setSaid]=useState('');
 const words=(level:string|null)=>!level?c('cwEffortOwn'):knownEffort(level)?t(effortLabelKey(level)):level;
 const icon=<span className="cwp__ic" title={c('cwEffort')} aria-hidden="true"><ShellIcon name="thought"/></span>;
 async function choose(next:string|null) {
  close(); if(next===effort||saving) return;
  setSaving(true); setSaid('');
  const answer=await changeCard(company,card,{effort:next},board);
  setSaving(false);
  if(answer.ok) { onSaved(answer); return; }
  setSaid(c('cwEffortFailed')); onSaved({});
 }
 if(!editable) return effort?<div className="cwp" data-label={c('cwEffort')}>{icon}<span className="sr-only">{c('cwEffort')}:</span><span className="cwp__s">{words(effort)}</span></div>:null;
 const levels=[null,...effort&&!knownEffort(effort)?[effort]:[],...effortLevels];
 return <>
  <div className="cwp cw-menu" data-label={c('cwEffort')}>{icon}
   <button ref={buttonRef} type="button" className="cwp__b" aria-haspopup="menu" aria-expanded={open} aria-controls={open?id:undefined} aria-label={c('cwEffortIs',words(effort))} title={c('cwEffort')} disabled={saving} onClick={()=>setOpen(!open)}><span className="od-truncate">{words(effort)}</span></button>
   {open&&<div ref={menuRef} className="menu cw-pop" id={id} role="menu" aria-label={c('cwEffort')} onKeyDown={keys}>
    {levels.map(level=><button key={level??'own'} type="button" className="menu__item" role="menuitemradio" aria-checked={level===effort} onClick={()=>void choose(level)}><span className="menu__t">{words(level)}</span>{level===effort&&<ShellIcon name="check"/>}</button>)}
   </div>}
  </div>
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
export function LineMenu({company,board=boardChoice(company),card,line,lines,readAt,c,label,onSaved}:{company:string,board?:string,card:string,line:CardLine,lines:BoardLine[],readAt:number,c:Say,label:string,onSaved:Done}) {
 const {open,setOpen,buttonRef,menuRef,id,keys,close}=useMenu(); const [said,setSaid]=useState('');
 const [chosen,setChosen]=useState<Chosen&{line:CardLine}|null>(null);
 const keyOf=(one:CardLine)=>one.kind==='line'?`line:${one.slug}`:one.kind==='whole'?'whole':`other:${one.name}`;
 // A choice shows at once, until the Card's own read says the same, or is one asked after the choice was saved (#4210).
 if(chosen&&(keyOf(chosen.line)===keyOf(line)||letGo(chosen,card,readAt))) setChosen(null);
 const shown=chosen?.card===card?chosen.line:line;
 const words=useLineWords();
 async function choose(next:CardLine) {
  close();
  if(keyOf(next)===keyOf(shown)||next.kind==='other') return;
  setChosen({card,line:next}); setSaid('');
  const answer=await changeCard(company,card,{line:next.kind==='line'?next.slug:null},board);
  if(answer.ok) { setChosen(savedNow(one=>keyOf(one.line)===keyOf(next))); onSaved(answer); return; }
  setChosen(null); setSaid(answer.error===agentsOlder?agentsOlder:answer.error==='cardInvalid'?c('cwLineGone'):c('cwLineFailed')); onSaved({});
 }
 const choices:CardLine[]=[...lines.map(one=>({kind:'line',slug:one.slug,name:one.name}) as CardLine),{kind:'whole'}];
 const item=(one:CardLine,current:boolean)=><button key={keyOf(one)} type="button" className="menu__item" role="menuitemradio" aria-checked={current}
  aria-disabled={one.kind==='other'||undefined} onClick={()=>void choose(one)}><span className="menu__t"><CardLineName line={one} icon={false}/></span>{current&&<ShellIcon name="check"/>}</button>;
 return <>
  <div className="cwp cw-menu" data-label={label}>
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
