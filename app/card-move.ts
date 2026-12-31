'use client';
import { toast } from '@/app/toast';
import { boardChoice, rereadBoard } from '@/app/board-read';
import { movedByHand } from '@/lib/task-news';
import { canMove, undoSeen, undoTarget } from '@/lib/board-columns.mjs';
import type { BoardColumn, BoardLine } from './board-read';

// One change to a Task after it is made (spec #831, #837; the Kanban board #2154), through gtmworks's own route
// (app/api/board/card/edit): the answer, not the request, says whether it was taken, and carries the board as it now
// reads, so the Task is drawn where the Engine put it. A refusal says why in the board's words; nothing is changed in the
// browser before the answer.
export type CardChange={title:string,was:string}|{description:string,was:string}|{tick:{index:number,text:string,done:boolean}}|{column:string,was?:string|string[],summary?:string,fromWindow?:boolean}|{waitFor:string}|{stopWaitingFor:string}|{child:string}|{stopChild:string}|{priority:number}|{model:{provider:string,model:string}|null}|{effort:string|null}|{line:string|null};
export type ChangeAnswer={changed?:string,cards?:unknown[],main?:{id:string,name:string}|null,lines?:BoardLine[],columns?:BoardColumn[],manual?:Record<string,string[]>,error?:string};

/** Sends one change; answers the route's body with `ok`, or `ok:false` with its error (or none when nothing answered). */
export async function changeCard(company:string,card:string,change:CardChange,board=boardChoice(company)):Promise<ChangeAnswer&{ok:boolean}> {
 if('column' in change) movedByHand([card],change.column);
 let response:Response|null=null;
 try { response=await fetch(`/api/board/card/edit?board=${encodeURIComponent(board)}`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,card,change})}); } catch { response=null; }
 const body=await response?.json().catch(()=>null) as ChangeAnswer|null;
 return {...body??{},ok:!!response?.ok};
}

// The line a refused move says (lib/messages: cardMove*), by the route's error.
const refusals:Record<string,string>={cardMoveWaits:'cardMoveWaits',cardMoveRefused:'cardMoveRefused',cardNotFound:'cardMoveGone',cardChanged:'cardMoveStale'};

// Hermes's Block, Complete and send to review leave the Agent of a running Task going (kanban_db.py block_task,
// complete_task, request_review), and its dispatcher's reap two minutes later mostly does not end it either
// (lib/engine/gtmworks-plugin/owned_commands.py), so what the board says after or before any of them says so. gtmworks does
// not stop it: the board behaves as Hermes's does (ADR 0050).
export const agentGoesOn=(from:string,to:string)=>from==='running'&&['blocked','done','review'].includes(to);

/**
 * Moves a Task into a column of the Engine's workflow (design-reference-card: boardMove, cwSetCol): told with "Undo" for
 * six seconds when the Engine's manual allow-list takes the Task back, so Undo asks for its old status again; a move
 * `fromWindow` (the right-click menu's acts) is undone as the Task window's acts are (#3705, undoTarget: Ready for a Task
 * taken out of Running), with the person's name. A move the Engine does not take leaves the Task where it was, and says why in one line. Answers whether it moved.
 * `from` is the column the person saw: a Task moved since is not moved, and the board and the window are read again.
 * `board` is the Task's own board when the place that opened it reads every board (#3338), the choice on the board page.
 */
export async function moveCard({company,card,from,to,t,columnName,workflow,onBoard,fromWindow=false,summary,board=boardChoice(company)}:{company:string,card:string,from:string,to:string,t:(key:string,...values:unknown[])=>string,
 columnName:(column:string)=>string,workflow:{columns?:BoardColumn[],manual?:Record<string,string[]>}|null,onBoard:(answer:ChangeAnswer)=>void,fromWindow?:boolean,summary?:string,board?:string}):Promise<boolean> {
 // Already there: a completion's note has nowhere to go, so it is said.
 if(from===to) { if(summary) toast(t('cardMoveStale'),{icon:'x'}); return false; }
 // A move a Task window's act makes (the right-click menu's, #2535) is written as the window writes it: the person's name on the Task's Activity log.
 const as=fromWindow?{fromWindow:true}:{};
 const answer=await changeCard(company,card,{column:to,was:from,...as,...summary?{summary}:{}},board);
 const stale=()=>{ rereadBoard(company,board); onBoard({}); };
 if(!answer.ok) { toast(t(refusals[answer.error??'']??'cardMoveFailed'),{icon:'x'}); if(answer.error==='cardChanged') stale(); return false; }
 onBoard(answer);
 const landed=(answer.cards as {id:string,column:string}[]|undefined)?.find(found=>found.id===card)?.column??to;
 const shape={columns:answer.columns??workflow?.columns??[],manual:answer.manual??workflow?.manual??{},archived:'archived'};
 const back=fromWindow?undoTarget(shape,landed,from):canMove(shape,landed,from)?from:null;
 const undo=back?{label:t('boardUndo'),undoes:true as const,run:()=>{ void changeCard(company,card,{column:back,was:undoSeen(landed),...as},board).then(answer=>{
  if(!answer.ok) { toast(t(answer.error==='cardChanged'?'cardMoveStale':'boardUndoRefused'),{icon:'x'}); if(answer.error==='cardChanged') stale(); return; }
  onBoard(answer); toast(t('boardBackIn',columnName(back)));
 }); }}:undefined;
 // A completion that carried a summary was asked where the same was said before the press.
 const stillOn=agentGoesOn(from,landed)&&summary===undefined;
 toast(t(stillOn?'boardMovedAgentGoesOn':'boardMoved',columnName(landed)),{action:undo});
 return true;
}
