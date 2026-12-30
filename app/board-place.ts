import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { noteBoardPlace, putBackBoard } from '@/addons/plan-board/public/board-place.mjs';

const parts={list:'[data-column] > .col__body',listId:'column',card:'.kcard[data-card-id]',cardId:'card-id'};

/** The Kanban board opens again where its reader left it in this browser tab (#5353): as far along, and with the same Task at the top of each
 * column. `board` names it; `drawn`: how much of it is drawn, nothing, each column's first Tasks or all, so a column left past its
 * first Tasks is put back once the rest are there. */
export function useBoardPlace(columns:RefObject<HTMLElement|null>,board:string|undefined,drawn:'nothing'|'first'|'all') {
 const back=useRef<string|undefined>(undefined);
 useLayoutEffect(()=>{
  const box=columns.current; if(!box||!board||drawn==='nothing'||back.current===board) return;
  putBackBoard(board,box,parts);
  if(drawn!=='all') return; back.current=board;
  // A Task out of sight stands at a height the browser guesses until it is laid out, as the frame is drawn: once more then, before
  // anything of it is seen.
  const laid=new ResizeObserver(()=>{ laid.disconnect(); putBackBoard(board,box,parts); }); laid.observe(box);
  return ()=>laid.disconnect();
 },[columns,board,drawn]);
 useEffect(()=>{
  const box=columns.current; if(!box||!board) return;
  // Not while it is still being put back: a column of first Tasks alone ends above where it was left.
  const heard=(event:Event)=>{ if(back.current===board) noteBoardPlace(board,box,event.target as HTMLElement,parts); };
  box.addEventListener('scroll',heard,{capture:true,passive:true});
  return ()=>box.removeEventListener('scroll',heard,{capture:true});
 },[columns,board]);
}
