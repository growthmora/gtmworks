'use client';
import { useState, type CSSProperties, type KeyboardEvent } from 'react';
import { DndContext, MouseSensor, TouchSensor, closestCenter, useDraggable, useDroppable, useSensor, useSensors } from '@dnd-kit/core';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { pinnedBoards, useBoards, useKept, type BoardInfo } from '@/app/board-kept';

// The boards a person pinned (#4908; Hermes Desktop: pinned-board-tabs.tsx), as tabs above the columns: a press goes to the
// board, and a tab is put elsewhere by carrying it with the mouse or a held finger, or with Alt and an arrow key. A board is
// pinned and unpinned in the switcher. With none pinned nothing is drawn.
export function BoardTabs({company,choice,choose}:{company:string,choice:string,choose:(slug:string)=>void}) {
 const {t}=useI18n(); const pins=useKept(pinnedBoards,company); const list=useBoards(company); const [said,setSaid]=useState('');
 const sensors=useSensors(useSensor(MouseSensor,{activationConstraint:{distance:5}}),useSensor(TouchSensor,{activationConstraint:{delay:250,tolerance:8}}));
 // A pinned board the Engine no longer lists has no tab; its pin stays, for a board that comes back under its address.
 const shown=pins.flatMap(slug=>list?.boards.find(board=>board.slug===slug)??[]);
 if(!shown.length) return null;
 const put=(slug:string,to:number)=>{
  const from=shown.findIndex(board=>board.slug===slug); if(from<0||to<0||to>=shown.length||from===to) return;
  const next=shown.map(board=>board.slug); next.splice(to,0,...next.splice(from,1));
  pinnedBoards.write(company,[...next,...pins.filter(pin=>!next.includes(pin))]);
  setSaid(t('boardTabMoved',shown[from].name,to+1,shown.length));
 };
 const keys=(board:BoardInfo,at:number)=>(event:KeyboardEvent<HTMLButtonElement>)=>{
  if(!event.altKey||event.key!=='ArrowLeft'&&event.key!=='ArrowRight') return;
  event.preventDefault(); put(board.slug,at+(event.key==='ArrowRight'?1:-1));
 };
 return <nav className="board-pins" aria-label={t('boardPins')}>
  <DndContext sensors={sensors} collisionDetection={closestCenter} accessibility={{announcements:{onDragStart:()=>undefined,onDragOver:()=>undefined,onDragEnd:()=>undefined,onDragCancel:()=>undefined}}}
   onDragEnd={({active,over})=>{ if(over) put(String(active.id),shown.findIndex(board=>board.slug===over.id)); }}>
   {shown.map((board,at)=><Tab key={board.slug} board={board} current={board.slug===choice} press={()=>choose(board.slug)} keys={keys(board,at)}/>)}
  </DndContext>
  <span className="sr-only" role="status">{said}</span>
 </nav>;
}

function Tab({board,current,press,keys}:{board:BoardInfo,current:boolean,press:()=>void,keys:(event:KeyboardEvent<HTMLButtonElement>)=>void}) {
 const drag=useDraggable({id:board.slug}); const drop=useDroppable({id:board.slug});
 const place:CSSProperties|undefined=drag.transform?{transform:`translateX(${drag.transform.x}px)`}:undefined;
 return <button ref={node=>{ drag.setNodeRef(node); drop.setNodeRef(node); }} type="button" className={`board-pin${current?' is-current':''}${drag.isDragging?' is-carried':''}${drop.isOver&&!drag.isDragging?' is-over':''}`}
  style={place} aria-current={current?'true':undefined} aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight" title={board.description||undefined} onClick={press} onKeyDown={keys} {...drag.listeners}>
  <BoardMark board={board}/><bdi className="od-truncate">{board.name}</bdi></button>;
}

/** A board's own icon, or the board icon when it has none. */
export function BoardMark({board}:{board:BoardInfo}) {
 return board.icon?<span className="board-mark" aria-hidden="true">{board.icon}</span>:<ShellIcon name="board"/>;
}
