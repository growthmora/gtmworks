'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { counted } from '@/lib/i18n.mjs';
import { canMove } from '@/lib/board-columns.mjs';
import { bulkLimit } from '@/lib/task-id.mjs';
import { toast } from '@/app/toast';
import type { BoardAnswer } from '@/app/card-window';
import { boardChoice, type BoardColumn } from '@/app/board-read';
import en from '@/lib/messages/board-bulk.en.json';
import ar from '@/lib/messages/board-bulk.ar.json';
import './board-bulk.css';

// The bulk bar (spec #2118, #2160; the Engine's own page: BulkActionBar, selectedIds, moveSelected, applyBulk): a Member who
// may write chooses several Tasks (a Task's box, Shift or Ctrl with a press, a column's select-all box) and acts on them at
// once: → Todo, → Ready, Block, Unblock, Complete, Archive, a priority, or an Agent with "Reclaim first". Each act is one
// call of the Engine's own bulk route for the whole selection (app/api/board/bulk), and so is dragging several chosen Tasks
// into a column. The Engine decides Task by Task and the answer names those it left as they were, which the board says in
// a line; a move is told with Undo where the Engine takes the Tasks back. Archive goes through its own route and its one
// confirmation (app/board-archive.tsx), which asks the Engine's bulk route the same way.

type Say=(key:string,...values:unknown[])=>string;
/** The words of the bulk bar and of what its acts say: its own catalogue, kept out of the one every page loads. */
export function useBulkText():Say {
 const {language}=useI18n();
 const text:Record<string,string>=language==='ar'?ar:en;
 return (key,...values)=>(text[key]??key).replace(/\{(\d+)\}/g,(_,index)=>String(values[Number(index)]??''));
}

type Act={status:string,summary?:string}|{priority:number}|{assignee:string|null,reclaimFirst?:boolean};
type Why='missing'|'engine'|'waits'|'busy'|'unnamed';
type Answer=BoardAnswer&{changed?:string[],left?:{id:string,why:Why}[],unnamed?:string[],error?:string};
async function ask(company:string,board:string,cards:string[],act:Act):Promise<{status:number,answer:Answer|null}> {
 try {
  const response=await fetch(`/api/board/bulk?board=${encodeURIComponent(board)}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,cards,act})});
  return {status:response.status,answer:await response.json().catch(()=>null) as Answer|null};
 } catch { return {status:0,answer:null}; }
}

const leftKey:Record<Why,string>={waits:'bulkLeftWaits',busy:'bulkLeftBusy',engine:'bulkLeftEngine',missing:'bulkLeftMissing',unnamed:'bulkLeftUnnamed'};
type Seen={id:string,title:string,column:string};

/**
 * The bulk acts on the Tasks chosen: `move`, `priority` and `assign` each ask the Engine's bulk route once and answer which
 * Tasks changed and which were left as they were. `left` is the line naming the Tasks left, by why; `refuse` names ones the
 * board itself did not ask for (a column that takes no drop). `onBoard` takes the board an answer carries.
 */
export function useBulk({company,cards,columns,manual,columnName,onBoard,refresh}:{company:string,cards:Seen[],columns:BoardColumn[],manual:Record<string,string[]>,
 columnName:(column:string)=>string,onBoard:(answer:BoardAnswer)=>void,refresh:()=>void}) {
 const b=useBulkText(); const {t,language}=useI18n();
 const [left,setLeft]=useState<{why:Why,titles:string[]}[]>([]); const [busy,setBusy]=useState(false);
 // Every title the board has shown, so a Task that left it meanwhile is still named.
 const titles=useRef(new Map<string,string>());
 useEffect(()=>{ for(const card of cards) titles.current.set(card.id,card.title); },[cards]);
 const named=(list:{id:string,why:Why}[])=>setLeft((['waits','busy','engine','missing','unnamed'] as Why[]).map(why=>({why,titles:list.filter(one=>one.why===why).map(one=>titles.current.get(one.id)??'')})).filter(one=>one.titles.length));
 // An act is asked of the board it was made on (`board`), and an Undo of it too: a person who has chosen another board since
 // finds that board as it was, and the answer's board is drawn only where it belongs.
 async function apply(ids:string[],act:Act,board=boardChoice(company)) {
  setLeft([]); setBusy(true);
  const {status,answer}=await ask(company,board,ids,act);
  setBusy(false);
  // A call that failed may have changed Tasks whose answer was lost: the board is read again, as the message says.
  if(status!==200||!answer) { toast(b('bulkFailed'),{icon:'x'}); refresh(); return null; }
  if(boardChoice(company)===board) onBoard(answer);
  return {changed:answer.changed??[],left:[...answer.left??[],...(answer.unnamed??[]).map(id=>({id,why:'unnamed' as Why}))]};
 }
 /** Moves the Tasks into the column `to`, told with Undo for six seconds where the Engine takes them back. */
 async function move(ids:string[],to:string,{summary,refused=[]}:{summary?:string,refused?:string[]}={}) {
  const board=boardChoice(company);
  const before=new Map(ids.map(id=>[id,cards.find(card=>card.id===id)?.column??'']));
  const done=ids.length?await apply(ids,{status:to,...summary?{summary}:{}}):{changed:[],left:[]};
  if(!done) return null;
  const all=[...done.left,...refused.map(id=>({id,why:'engine' as Why}))];
  named(all);
  if(done.changed.length) {
   const shape={columns,manual,archived:'archived'};
   // Each group of Tasks goes back to the column it came from, where the Engine's own moves allow it.
   const groups=new Map<string,string[]>();
   for(const id of done.changed) { const from=before.get(id)??''; if(from&&canMove(shape,to,from)) groups.set(from,[...groups.get(from)??[],id]); }
   const undo=groups.size?{label:b('bulkUndo'),run:()=>{ void (async()=>{
    // A Task the Engine's moves do not take back is not offered, and says so as a refused one does.
    const offered=new Set([...groups.values()].flat());
    let refusedAny=done.changed.some(id=>!offered.has(id));
    for(const [from,list] of groups) { const back=await apply(list,{status:from},board); if(!back||back.left.length) refusedAny=true; }
    toast(refusedAny?b('bulkUndoRefused'):b('bulkUndone'),refusedAny?{icon:'x'}:{});
   })(); }}:undefined;
   toast(to==='done'?b(...counted('bulkCompleted',done.changed.length)):b(...counted('bulkMoved',done.changed.length,done.changed.length,columnName(to))),{action:undo});
  } else toast(b('bulkNothing'),{icon:'x'});
  return {changed:done.changed,left:all.map(one=>one.id)};
 }
 async function priority(ids:string[],value:number) {
  const done=await apply(ids,{priority:value}); if(!done) return null;
  named(done.left);
  toast(done.changed.length?b(...counted('bulkPrioritySet',done.changed.length,done.changed.length,value)):b('bulkNothing'),done.changed.length?{}:{icon:'x'});
  return {changed:done.changed,left:done.left.map(one=>one.id)};
 }
 /** Gives the Tasks to an Agent (`value` is `agent:<id>`, named `agent`), or to none (`''`). */
 async function assign(ids:string[],value:string,agent:string,reclaimFirst:boolean) {
  const done=await apply(ids,{assignee:value||null,...reclaimFirst?{reclaimFirst:true}:{}}); if(!done) return null;
  named(done.left);
  const key=value?'bulkAssigned':'bulkUnassigned';
  toast(done.changed.length?b(...counted(key,done.changed.length,done.changed.length,agent)):b('bulkNothing'),done.changed.length?{}:{icon:'x'});
  return {changed:done.changed,left:done.left.map(one=>one.id)};
 }
 const quoted=(title:string)=>language==='ar'?<>«<bdi>{title}</bdi>»</>:<>“<bdi>{title}</bdi>”</>;
 const line=left.length>0&&<div className="bulk-left">{left.map(group=>{ const [before,after]=b(leftKey[group.why],'\u0000').split('\u0000');
  return <p key={group.why} role="alert" className="work-error">{before}{group.titles.map((title,n)=><span key={n}>{n>0&&t('boardNamesJoin')}{quoted(title)}</span>)}{after}</p>; })}</div>;
 return {move,priority,assign,busy,left:line||null,clearLeft:()=>setLeft([])};
}

type Choices={agents:{id:string,name:string}[]};
type Bar={company:string,count:number,columnName:(column:string)=>string,busy:boolean,
 onMove:(to:string)=>void,onComplete:(summary:string)=>void,onArchive:()=>void,onPriority:(value:number)=>void,
 onAssign:(value:string,agent:string,reclaimFirst:boolean)=>void,onAll:()=>void,onClear:()=>void,
 /** Deleting for good (#2161, app/board-delete.tsx): given to an Administrator or a Manager alone, so for anyone else the bar has no Delete. */
 onDelete?:()=>void,deleteLabel?:string};

/** The bar above the columns while any Task is chosen (the Engine's own page: BulkActionBar). */
export function BulkBar({company,count,columnName,busy,onMove,onComplete,onArchive,onPriority,onAssign,onAll,onClear,onDelete,deleteLabel}:Bar) {
 const b=useBulkText();
 const [priority,setPriority]=useState(''); const [agent,setAgent]=useState(''); const [reclaim,setReclaim]=useState(false);
 const [completing,setCompleting]=useState(false); const [summary,setSummary]=useState(''); const [empty,setEmpty]=useState(false);
 const [choices,setChoices]=useState<Choices|null>(null);
 useEffect(()=>{
  let live=true;
  void fetch(`/api/board/cards?company=${encodeURIComponent(company)}`,{cache:'no-store'}).then(async response=>response.ok?await response.json() as Choices:null,()=>null).then(found=>{ if(live&&found) setChoices(found); });
  return ()=>{ live=false; };
 },[company]);
 // The route takes at most `bulkLimit` Tasks, so the bar offers no act for more and says so.
 const stuck=busy||count>bulkLimit;
 const button=(key:string,label:ReactNode,act:()=>void,lead?:ReactNode)=><button key={key} type="button" className="btn btn--secondary btn--sm" disabled={stuck} onClick={act}>{lead}{label}</button>;
 const arrow=(column:string)=><span>{b('bulkTo',columnName(column))}</span>;
 const number=priority.trim()===''?null:Number(priority);
 const complete=()=>{ if(!summary.trim()) { setEmpty(true); return; } onComplete(summary.trim()); setCompleting(false); setSummary(''); setEmpty(false); };
 return <div className="bbar" role="region" aria-label={b('bulkBar')}>
  <div className="bbar__row">
   <span className="bbar__n" aria-live="polite"><b className="num">{b('bulkSelected',count)}</b></span>
   {button('todo',arrow('todo'),()=>onMove('todo'))}
   {button('ready',arrow('ready'),()=>onMove('ready'))}
   {button('block',b('bulkBlock'),()=>onMove('blocked'),<ShellIcon name="stop"/>)}
   {button('unblock',b('bulkUnblock'),()=>onMove('ready'),<ShellIcon name="play"/>)}
   {button('complete',b('bulkComplete'),()=>{ setCompleting(!completing); setEmpty(false); },<ShellIcon name="check"/>)}
   {button('archive',b('bulkArchive'),onArchive,<ShellIcon name="archive"/>)}
   {onDelete&&button('delete',deleteLabel,onDelete,<ShellIcon name="trash"/>)}
   <span className="bbar__group">
    <input type="number" className="set-input bbar__num" inputMode="numeric" step={1} value={priority} placeholder={b('bulkPriority')} aria-label={b('bulkPriorityFor')} onChange={event=>setPriority(event.target.value)}/>
    <button type="button" className="btn btn--secondary btn--sm" disabled={stuck||number===null||!Number.isSafeInteger(number)} onClick={()=>{ if(number!==null&&Number.isSafeInteger(number)) { onPriority(number); setPriority(''); } }}>{b('bulkSetPriority')}</button>
   </span>
   <span className="bbar__group">
    <select className="set-input bbar__select" value={agent} aria-label={b('bulkAgentFor')} onChange={event=>setAgent(event.target.value)}>
     <option value="">{b('bulkReassign')}</option>
     <option value="__none__">{b('bulkNoAgent')}</option>
     {(choices?.agents??[]).map(one=><option key={one.id} value={`agent:${one.id}`}>{one.name}</option>)}
    </select>
    <button type="button" className="btn btn--secondary btn--sm" disabled={stuck||!agent} onClick={()=>{ const value=agent==='__none__'?'':agent;
     onAssign(value,choices?.agents.find(one=>`agent:${one.id}`===agent)?.name??'',reclaim); setAgent(''); }}>{b('bulkApply')}</button>
    <label className="bbar__check" title={b('bulkReclaimHint')}><input type="checkbox" checked={reclaim} onChange={event=>setReclaim(event.target.checked)}/><span>{b('bulkReclaim')}</span></label>
   </span>
   <span className="od-fill"/>
   <button type="button" className="link-btn" onClick={onAll}>{b('bulkSelectAll')}</button>
   <button type="button" className="btn btn--secondary btn--sm" onClick={onClear}>{b('bulkClear')}</button>
  </div>
  {count>bulkLimit&&<p role="status" className="bbar__hint">{b('bulkTooMany',bulkLimit)}</p>}
  {completing&&<div className="bbar__complete">
   <label className="sr-only" htmlFor="bbar-summary">{b('bulkCompleteSummary')}</label>
   <textarea className="set-input set-textarea" id="bbar-summary" rows={2} dir="auto" value={summary} maxLength={20000} placeholder={b('bulkCompleteHint')}
    aria-describedby="bbar-summary-err" aria-invalid={empty||undefined} onChange={event=>{ setSummary(event.target.value); if(event.target.value.trim()) setEmpty(false); }}/>
   <p className="bbar__hint">{b('bulkCompleteStored')}</p>
   <span className="set-err" id="bbar-summary-err" hidden={!empty}>{b('bulkCompleteRequired')}</span>
   <div className="bbar__send">
    <button type="button" className="btn btn--secondary btn--sm" onClick={()=>{ setCompleting(false); setEmpty(false); setSummary(''); }}>{b('bulkCancel')}</button>
    <button type="button" className="btn btn--primary btn--sm" disabled={stuck} onClick={complete}>{b('bulkCompleteSend')}</button>
   </div>
  </div>}
 </div>;
}
