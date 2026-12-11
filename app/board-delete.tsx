'use client';
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { counted } from '@/lib/i18n.mjs';
import { ArchiveConfirm } from '@/app/archive-confirm';
import { toast } from '@/app/toast';
import type { ArchiveStop } from '@/lib/archive-stops';
import type { BoardAnswer, BoardCardSeen } from '@/app/card-window';
import { boardChoice } from '@/app/board-read';
import en from '@/lib/messages/board-delete.en.json';
import ar from '@/lib/messages/board-delete.ar.json';

// Deleting Tasks for good (spec #2118, #2161; ADR 0050 items 3 and 6; the Engine's own page: the Trash drop zone, deleteTask,
// deleteSelected). An Administrator or a Manager deletes the Tasks they chose from three places: a Task dragged onto the Trash
// zone under the columns (or the chosen Tasks, when the Task carried is one of them), the Task window's More menu, and the bulk
// bar. Each asks once, here, naming the Tasks and saying that their comments, files and Runs go with them and that it cannot be
// undone; confirming asks the server's delete route (app/api/board/delete), which refuses every other Role and asks the Engine's
// delete for each Task. The board is drawn from the answer, a toast says how many were deleted (with no Undo: there is none),
// and a Task left as it was is named. A Contributor and a Viewer are given no control at all; the page decides that, the route
// and the database decide it again.

type Say=(key:string,...values:unknown[])=>string;
/** The words of deleting: its own catalogue, kept out of the one every page loads. */
export function useDeleteText():Say {
 const {language}=useI18n();
 const text:Record<string,string>=language==='ar'?ar:en;
 return (key,...values)=>(text[key]??key).replace(/\{(\d+)\}/g,(_,index)=>String(values[Number(index)]??''));
}

type Why='missing'|'engine'|'unlogged';
type Answer=BoardAnswer&{deleted?:string[],left?:{id:string,why:'missing'|'engine'}[],unlogged?:string[],error?:string};
async function send(company:string,board:string,cards:string[]):Promise<{status:number,answer:Answer|null}> {
 try {
  const response=await fetch(`/api/board/delete?board=${encodeURIComponent(board)}`,{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,cards})});
  return {status:response.status,answer:await response.json().catch(()=>null) as Answer|null};
 } catch { return {status:0,answer:null}; }
}

const leftKey:Record<Why,string>={missing:'deleteLeftMissing',engine:'deleteLeftEngine',unlogged:'deleteLeftUnlogged'};
// The confirmation names this many Tasks; the rest are counted.
const named=8;

/**
 * Deleting: `ask` opens the one confirmation for the Tasks, `confirm` is that dialog while it is open and `left` the line
 * naming the Tasks left as they were. `onBoard` takes the board an answer carries; `refresh` reads the board again after a
 * call whose answer was lost. `done` of `ask` runs with the Tasks that were deleted.
 */
export function useDelete({company,cards,onBoard,refresh}:{company:string,cards:BoardCardSeen[],onBoard:(answer:BoardAnswer)=>void,refresh:()=>void}) {
 const d=useDeleteText(); const {t,language}=useI18n();
 const [asking,setAsking]=useState<{ids:string[],board:string,stops:ArchiveStop[],done?:(deleted:string[])=>void}|null>(null);
 const [left,setLeft]=useState<{why:Why,titles:string[]}[]>([]); const busy=useRef(false);
 // Every title and Agent the board has shown, so a Task that left it meanwhile is still named.
 const seen=useRef(new Map<string,BoardCardSeen>());
 useEffect(()=>{ for(const card of cards) seen.current.set(card.id,card); },[cards]);
 const titleOf=(id:string)=>seen.current.get(id)?.title??'';
 /** Opens the confirmation for the Tasks; nothing is asked of the server until it is confirmed. */
 const ask=(ids:string[],done?:(deleted:string[])=>void,known?:{id:string,title:string})=>{
  if(!ids.length||busy.current) return;
  // The Tasks the confirmation names are those as the board last drew them, with the Agent each is given to. A Task window names its own
  // Task: the title it has loaded is the one it shows, newer than the board's when they differ, and it is there before the board is read.
  const stops:ArchiveStop[]=ids.slice(0,named).map(id=>{ const card=seen.current.get(id); return {about:id,kind:'run',title:known?.id===id?known.title:card?.title??'',agent:card?.agent?.name??null,agent_id:card?.agent?.id??null}; });
  setLeft([]); setAsking({ids,board:boardChoice(company),stops,done});
 };
 async function run({ids,board,done}:{ids:string[],board:string,done?:(deleted:string[])=>void}) {
  busy.current=true;
  try {
   const {status,answer}=await send(company,board,ids);
   // A call that failed may have deleted Tasks whose answer was lost: the board is read again, as the message says.
   if(status!==200||!answer) { toast(d('deleteFailed'),{icon:'x'}); refresh(); return; }
   if(boardChoice(company)===board) onBoard(answer);
   const deleted=answer.deleted??[];
   const groups:{why:Why,ids:string[]}[]=[{why:'missing',ids:(answer.left??[]).filter(one=>one.why==='missing').map(one=>one.id)},{why:'engine',ids:(answer.left??[]).filter(one=>one.why==='engine').map(one=>one.id)},{why:'unlogged',ids:answer.unlogged??[]}];
   setLeft(groups.map(group=>({why:group.why,titles:group.ids.map(titleOf)})).filter(group=>group.titles.length));
   if(deleted.length) { done?.(deleted); toast(d(...counted('deleted',deleted.length)),{icon:'trash'}); }
   else toast(d('deleteNothing'),{icon:'x'});
  } finally { busy.current=false; }
 }
 const quoted=(title:string)=>language==='ar'?<>«<bdi>{title}</bdi>»</>:<>“<bdi>{title}</bdi>”</>;
 const line=left.length>0&&<div className="bulk-left">{left.map(group=>{ const [before,after]=d(leftKey[group.why],'\u0000').split('\u0000');
  return <p key={group.why} role="alert" className="work-error">{before}{group.titles.map((title,n)=><Fragment key={n}>{n>0&&t('boardNamesJoin')}{quoted(title)}</Fragment>)}{after}</p>; })}</div>;
 let confirm:ReactNode=null;
 if(asking) {
  const more=asking.ids.length-asking.stops.length;
  confirm=<ArchiveConfirm stops={asking.stops} heading={d(...counted('deleteHeading',asking.ids.length))} confirmLabel={d('deleteGo')} sentence={()=>'{1}'}
   lead={<><p>{d(...counted('deleteLead',asking.ids.length))}</p>{more>0&&<p>{d('deleteMore',more)}</p>}</>}
   confirm={()=>{ const now=asking; setAsking(null); void run(now); }} cancel={()=>setAsking(null)}/>;
 }
 return {ask,confirm,left:line||null,clearLeft:()=>setLeft([])};
}
