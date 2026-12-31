'use client';
import { readOrder } from '@/lib/read-order';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { movedByHand } from '@/lib/task-news';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { counted } from '@/lib/i18n.mjs';
import { canMove, undoSeen, type handMoves } from '@/lib/board-columns.mjs';
import { bulkLimit } from '@/lib/task-id.mjs';
import { inParts } from '@/lib/in-parts.mjs';
import { LeftLine } from '@/app/board-left';
import { toast } from '@/app/toast';
import { agentGoesOn } from '@/app/card-move';
import type { BoardAnswer } from '@/app/card-window';
import { boardChoice, type BoardColumn } from '@/app/board-read';
import en from '@/lib/messages/board-bulk.en.json';
import { saveKey } from '@/lib/save-key';
import './board-bulk.css';

// The bulk bar (spec #2118, #2160; the Engine's own page: BulkActionBar, selectedIds, moveSelected, applyBulk): a Member who
// may write chooses several Tasks (a Task's box, Shift or Ctrl with a press, a column's select-all box) and acts on them at
// once: every move the Engine's workflow takes by hand for them (#4908; Block, Unblock and Complete among them), Archive, a priority, or an Agent with "Stop running work first". Each act is
// asked of the Engine's own bulk route (app/api/board/bulk) for the whole selection, `bulkLimit` Tasks at a time however many are
// chosen (lib/in-parts.mjs), and so is dragging several chosen Tasks into a column. The Engine decides Task by Task and the answer names those it left as they were, which the board says in
// a line; a move is told with Undo where the Engine takes the Tasks back. Archive goes through its own route and its one
// confirmation (app/board-archive.tsx), which asks the Engine's bulk route the same way.

type Say=(key:string,...values:unknown[])=>string;
/** The words of the bulk bar and of what its acts say: its own catalogue, kept out of the one every page loads. */
export function useBulkText():Say {
  const text:Record<string,string>=en;
 return (key,...values)=>(text[key]??key).replace(/\{(\d+)\}/g,(_,index)=>String(values[Number(index)]??''));
}

type Act={status:string,was:Record<string,string|string[]>,summary?:string}|{priority:number}|{assignee:string|null,reclaimFirst?:boolean};
type Why='missing'|'engine'|'waits'|'busy'|'moved'|'unnamed'|'unanswered';
type Answer=BoardAnswer&{changed?:string[],left?:{id:string,why:Why}[],unnamed?:string[],error?:string};
type Asked={status:number,answer:Answer|null};
async function ask(company:string,board:string,cards:string[],act:Act):Promise<Asked> {
 if('status' in act) movedByHand(cards,act.status);
 // Each part says where its own Tasks were seen, so the body stays within the route's size.
 const sent='status' in act?{...act,was:Object.fromEntries(cards.map(id=>[id,act.was[id]]))}:act;
 try {
  const response=await fetch(`/api/board/bulk?board=${encodeURIComponent(board)}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,cards,act:sent})});
  return {status:response.status,answer:await response.json().catch(()=>null) as Answer|null};
 } catch { return {status:0,answer:null}; }
}

const leftKey:Record<Exclude<Why,'unanswered'>,string>={waits:'bulkLeftWaits',busy:'bulkLeftBusy',engine:'bulkLeftEngine',missing:'bulkLeftMissing',moved:'bulkLeftMoved',unnamed:'bulkLeftUnnamed'};
type Seen={id:string,title:string,column:string};

/**
 * The bulk acts on the Tasks chosen: `move`, `priority` and `assign` each ask the Engine's bulk route once and answer which
 * Tasks changed and which were left as they were. `left` is the line naming the Tasks left, by why; `refuse` names ones the
 * board itself did not ask for (a column that takes no drop). `onBoard` takes the board an answer carries.
 */
export function useBulk({company,cards,columns,manual,columnName,onBoard,refresh}:{company:string,cards:Seen[],columns:BoardColumn[],manual:Record<string,string[]>,
 columnName:(column:string)=>string,onBoard:(answer:BoardAnswer)=>void,refresh:()=>void}) {
 const b=useBulkText(); const {t}=useI18n();
 const [left,setLeft]=useState<{why:Why,titles:string[]}[]>([]); const [busy,setBusy]=useState(false);
 // Every title the board has shown, so a Task that left it meanwhile is still named.
 const titles=useRef(new Map<string,string>());
 useEffect(()=>{ for(const card of cards) titles.current.set(card.id,card.title); },[cards]);
 const named=(list:{id:string,why:Why}[])=>setLeft((['waits','busy','engine','moved','missing','unnamed','unanswered'] as Why[]).map(why=>({why,titles:list.filter(one=>one.why===why).map(one=>titles.current.get(one.id)??'')})).filter(one=>one.titles.length));
 // An act is asked of the board it was made on (`board`), and an Undo of it too: a person who has chosen another board since
 // finds that board as it was, and the answer's board is drawn only where it belongs.
 async function apply(ids:string[],act:Act,board=boardChoice(company)) {
  setLeft([]); setBusy(true);
  const {taken,unanswered}=await inParts(ids,bulkLimit,part=>ask(company,board,part,act),({status,answer}:Asked)=>status===200&&!!answer);
  setBusy(false);
  const answers=taken.flatMap(({answer})=>answer?[answer]:[]), last=answers.at(-1);
  // A call that failed may have changed Tasks whose answer was lost: the board is read again, as the message says.
  if(!last) { toast(b('bulkFailed'),{icon:'x'}); refresh(); return null; }
  if(boardChoice(company)===board) onBoard(last);
  if(unanswered.length) refresh();
  return {landed:new Map((last.cards??[]).map(card=>[card.id,card.column])),changed:answers.flatMap(answer=>answer.changed??[]),left:[...answers.flatMap(answer=>[...answer.left??[],...(answer.unnamed??[]).map(id=>({id,why:'unnamed' as Why}))]),...unanswered.map(id=>({id,why:'unanswered' as Why}))]};
 }
 /** Moves the Tasks into the column `to`, told with Undo for six seconds where the Engine takes them back. */
 async function move(ids:string[],to:string,{summary,refused=[],seen}:{summary?:string,refused?:string[],seen?:ReadonlyMap<string,string>}={}) {
  const board=boardChoice(company);
  const before=new Map(ids.map(id=>[id,seen?.get(id)??cards.find(card=>card.id===id)?.column??'']));
  const done=ids.length?await apply(ids,{status:to,was:Object.fromEntries(before),...summary?{summary}:{}}):{landed:new Map<string,string>(),changed:[],left:[]};
  if(!done) return null;
  const all=[...done.left,...refused.map(id=>({id,why:'engine' as Why}))];
  named(all);
  if(done.changed.length) {
   const shape={columns,manual,archived:'archived'};
   // Each group of Tasks goes back to the column it came from, where the Engine's own moves allow it from where each
   // landed: one made Ready may be at work already.
   const landed=(id:string)=>done.landed.get(id)??to;
   const groups=new Map<string,string[]>();
   for(const id of done.changed) { const from=before.get(id)??''; if(from&&(from===landed(id)||canMove(shape,landed(id),from))) groups.set(from,[...groups.get(from)??[],id]); }
   const undo=groups.size?{label:b('bulkUndo'),undoes:true as const,run:()=>{ void (async()=>{
    // A Task the Engine's moves do not take back is not offered, and says so as a refused one does.
    const offered=new Set([...groups.values()].flat());
    let refusedAny=done.changed.some(id=>!offered.has(id));
    for(const [from,list] of groups) { const back=await apply(list,{status:from,was:Object.fromEntries(list.map(id=>[id,undoSeen(landed(id))]))},board); if(!back||back.left.length) refusedAny=true; }
    toast(refusedAny?b('bulkUndoRefused'):b('bulkUndone'),refusedAny?{icon:'x'}:{});
   })(); }}:undefined;
   const stillOn=summary===undefined?done.changed.filter(id=>agentGoesOn(before.get(id)??'',landed(id))).length:0;
   const said=to==='done'?b(...counted('bulkCompleted',done.changed.length)):b(...counted('bulkMoved',done.changed.length,done.changed.length,columnName(to)));
   toast(stillOn?`${said}. ${done.changed.length===1?t('boardAgentGoesOn'):stillOn===1?t('boardAgentOfSomeGoesOn'):t('boardAgentsGoOn',stillOn)}`:said,{action:undo});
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
 const line=left.length>0&&<div className="bulk-left">{left.map(({why,titles})=><LeftLine key={why} sentence={why==='unanswered'?t('boardNoAnswer','\u0000'):b(leftKey[why],'\u0000')} titles={titles}/>)}</div>;
 return {move,priority,assign,busy,left:line||null,clearLeft:()=>setLeft([])};
}

type Choices={agents:{id:string,name:string}[]};
type Bar={company:string,count:number,/** The moves the Engine takes by hand for at least one of the Tasks chosen (#4908). */moves:ReturnType<typeof handMoves>,columnName:(column:string)=>string,busy:boolean,
 onMove:(to:string)=>void,onComplete:(summary:string)=>void,onArchive:()=>void,onPriority:(value:number)=>void,
 onAssign:(value:string,agent:string,reclaimFirst:boolean)=>void,onAll:()=>void,onClear:()=>void,
 /** Deleting for good (#2161, app/board-delete.tsx): given to an Administrator or a Manager alone, so for anyone else the bar has no Delete. */
 onDelete?:()=>void,deleteLabel?:string,
 /** How many of the chosen Tasks an Agent is working on, which completing does not stop. */working?:number,
 /** The bar is going and the keyboard stands on it. */onGone?:()=>void};

/** The bar above the columns while any Task is chosen (the Engine's own page: BulkActionBar). */
export function BulkBar({company,count,moves,columnName,busy,onMove,onComplete,onArchive,onPriority,onAssign,onAll,onClear,onDelete,deleteLabel,working=0,onGone}:Bar) {
 const b=useBulkText(); const {t}=useI18n();
 const [priority,setPriority]=useState(''); const [agent,setAgent]=useState(''); const [reclaim,setReclaim]=useState(false);
 const [completing,setCompleting]=useState(false); const [summary,setSummary]=useState('');
 const [choices,setChoices]=useState<Choices|null>(null); const [reads]=useState(readOrder);
 useEffect(()=>reads.ask(signal=>fetch(`/api/board/cards?company=${encodeURIComponent(company)}`,{cache:'no-store',signal}).then(async response=>response.ok?await response.json() as Choices:null),setChoices),[company,reads]);
 const stuck=busy;
 const root=useRef<HTMLDivElement>(null); const gone=useRef(onGone); useEffect(()=>{ gone.current=onGone; });
 // Read before the bar leaves the page: the keyboard is then still on it, or on nothing, as an act disables the button pressed.
 useLayoutEffect(()=>{ const bar=root.current; return ()=>{ const at=document.activeElement; if(at===document.body||bar?.contains(at)) gone.current?.(); }; },[]);
 const button=(key:string,label:ReactNode,act:()=>void,lead?:ReactNode)=><button key={key} data-bulk={key} type="button" className="btn btn--secondary btn--sm" disabled={stuck} onClick={act}>{lead}{label}</button>;
 const arrow=(column:string)=><span>{b('bulkTo',columnName(column))}</span>;
 const number=priority.trim()===''?null:Number(priority);
 // The note is optional (#2984): with none, the person's own line is the Engine's evidence.
 const complete=()=>{ onComplete(summary.trim()); setCompleting(false); setSummary(''); };
 return <div ref={root} className="bbar" role="region" aria-label={b('bulkBar')}>
  <div className="bbar__row">
   <span className="bbar__n" aria-live="polite"><b className="num">{b('bulkSelected',count)}</b></span>
   {/* Beside the count, not at the row's end: on a phone the row is carried sideways, and the way out stays in reach. */}
   <button type="button" className="link-btn bbar__clear" onClick={onClear}>{b('bulkClear')}</button>
   {moves.map(({to,act})=>act==='block'?button(to,b('bulkBlock'),()=>onMove(to),<ShellIcon name="stop"/>):act==='unblock'?button(to,b('bulkUnblock'),()=>onMove(to),<ShellIcon name="play"/>)
    :act==='complete'?button(to,b('bulkComplete'),()=>setCompleting(!completing),<ShellIcon name="check"/>):button(to,arrow(to),()=>onMove(to)))}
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
    <label className="bbar__check"><input type="checkbox" checked={reclaim} onChange={event=>setReclaim(event.target.checked)}/><span>{b('bulkReclaim')}</span></label>
   </span>
   <button type="button" className="link-btn" onClick={onAll}>{b('bulkSelectAll')}</button>
  </div>
  {completing&&<div className="bbar__complete">
   {working>0&&<p>{count===1?t('boardCompleteGoesOn'):working===1?t('boardCompleteOneGoesOn'):t('boardCompleteSomeGoOn',working)}</p>}
   <label className="sr-only" htmlFor="bbar-summary">{b('bulkCompleteSummary')}</label>
   <textarea className="set-input set-textarea" id="bbar-summary" data-pasted="markdown" rows={2} dir="auto" value={summary} maxLength={20000} placeholder={b('bulkCompleteHint')} onChange={event=>setSummary(event.target.value)} onKeyDown={event=>saveKey(event,()=>{ if(!stuck) complete(); })}/>
   <div className="bbar__send">
    <button type="button" className="btn btn--secondary btn--sm" onClick={event=>{ event.currentTarget.closest('.bbar')?.querySelector<HTMLElement>(`[data-bulk="${moves.find(move=>move.act==='complete')?.to}"]`)?.focus(); setCompleting(false); setSummary(''); }}>{b('bulkCancel')}</button>
    <button type="button" className="btn btn--primary btn--sm" disabled={stuck} onClick={complete}>{b('bulkCompleteSend')}</button>
   </div>
  </div>}
 </div>;
}
