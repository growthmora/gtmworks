'use client';
import { dragToBox, type ThingDrag } from '@/app/beside-board';
import type { BoardCarried } from '@/lib/carried-boards.mjs';
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type CSSProperties, type MouseEvent as ReactMouseEvent, type ReactNode, type TouchEvent as ReactTouchEvent } from 'react';
import { carrier, columnsOf, type Carrier } from '@/components/board-carry';
import { heldStore, nothingHeld, useCardMark, useColumnMark, useCopy, useSaid, useTrashMark, type HeldStore, type Id } from '@/components/board-carry-store';
import { useI18n } from '@/lib/i18n-client';
import { useBoardPlace } from '@/app/board-place';
import { BoardIcon } from '@/components/board-icon';
import { ShellIcon } from '@/components/shell-icon';
import { prefersReducedMotion, reflow } from '@/lib/motion';
import { placeChanges } from '@/lib/board-columns.mjs';
import { menuPlace } from '@/lib/menu-place.mjs';
import '@/app/board.css';
import { counted } from '@/lib/i18n.mjs';

// What the board's parts are carried by (#5415, board-carry.ts): the same two things for as long as the board is drawn, so
// reading them draws nothing again. Each part reads its own mark of what is in the hand (board-carry-store.ts).
const Carry=createContext<{held:HeldStore,carry:Carrier}|null>(null);
const useCarry=()=>useContext(Carry)!;

// The approved design's board (design-reference: #board-cols, .col, .kcard). A card is carried anywhere with the mouse or
// a finger, and lands above the Card it is dropped on, or at the column's end; the keyboard places it with Shift and the
// arrows (handled by the card's page).
// `about` is what the column means and its Collapse (#4908): the name says it in its tooltip, and a press on the name, which a
// finger and the keyboard have too, opens it with Collapse. `collapsed` draws the column as a strip with its name and count
// that opens on a press and still takes a Task dropped on it.
export function KanbanColumn({column,name,count,waiting=false,lead,head,about,collapsed=false,onCollapse,children,...props}:{column:string,name:string,count:number|string,waiting?:boolean,lead?:ReactNode,head?:ReactNode,
 about?:string,collapsed?:boolean,onCollapse?:()=>void,children:ReactNode}&Omit<ComponentProps<'section'>,'about'>) {
 const {t}=useI18n();
 const mark=useColumnMark(useCarry().held,column);
 const drop=mark?(mark==='blocked'?' is-blocked':' is-over'):'';
 // The keyboard stays on the column's name when a press turns it into a strip, or back.
 const flip=()=>{ onCollapse?.(); requestAnimationFrame(()=>document.getElementById(`col-${column}`)?.querySelector('button')?.focus()); };
 if(collapsed) return <section {...props} data-column={column} aria-labelledby={`col-${column}`} className={`col is-collapsed${drop}`}>
  <h2 className="col__name" id={`col-${column}`}><button type="button" className="col__strip" aria-expanded={false} aria-label={t('boardColumnOpen',name,count)} title={[t('boardColumnOpen',name,count),about].filter(Boolean).join('\n')} onClick={flip}>
   <ShellIcon name="chevron"/><span className="col__count num">{count}</span><span className="col__side">{name}</span></button></h2>
 </section>;
 return <section {...props} data-column={column} aria-labelledby={`col-${column}`} className={`col${waiting?' col--waiting':''}${drop}`}>
  <div className="col__head">{lead}{waiting&&<span className="dot dot--waiting" aria-hidden="true"/>}{onCollapse?<ColumnName column={column} name={name} about={about} collapse={flip}/>:<h2 className="col__name" id={`col-${column}`}>{name}</h2>}<span className={`col__count num${waiting?' approval-count':''}`}>{count}</span>{head}</div>
  <div className={`col__body${mark==='end'?' is-drop-end':''}`}>{children}</div>
 </section>;
}

// The browser's own popover: it opens over everything, a press elsewhere or Escape closes it, and the focus goes back.
function ColumnName({column,name,about,collapse}:{column:string,name:string,about?:string,collapse:()=>void}) {
 const {t}=useI18n(); const button=useRef<HTMLButtonElement>(null); const pop=useRef<HTMLDivElement>(null); const id=`col-about-${column}`;
 const place=()=>{ const from=button.current,box=pop.current; if(!from||!box) return;
  const at=menuPlace(from.getBoundingClientRect(),{width:box.offsetWidth,height:box.offsetHeight},{width:innerWidth,height:innerHeight}); box.style.top=`${at.top}px`; box.style.left=`${at.left}px`; };
 return <><h2 className="col__name" id={`col-${column}`}><button ref={button} type="button" className="col__about" title={about} popoverTarget={id}><span>{name}</span><ShellIcon name="chevronDown"/></button></h2>
  <div ref={pop} id={id} popover="auto" className="menu col__pop" role="group" aria-label={name} onToggle={event=>{ if(event.newState==='open') place(); }}>
   {about&&<p>{about}</p>}
   <button type="button" className="menu__item" onClick={()=>{ pop.current?.hidePopover(); collapse(); }}><ShellIcon name="collapse"/><span className="menu__t">{t('boardColumnCollapse')}</span></button>
  </div></>;
}

export function KanbanCard({children,id,isOverlay=false,disabled=false,blocked,className='',...props}:Omit<ComponentProps<'div'>,'id'>&{id:Id,isOverlay?:boolean,disabled?:boolean,blocked?:(to:string)=>boolean}) {
 const {held,carry}=useCarry();
 const mark=useCardMark(held,isOverlay?null:id);
 useLayoutEffect(()=>{ if(!isOverlay) carry.rule(id,blocked); });
 // The card's link is the one stop for the keyboard; the box a hand carries is not a second one. A Card that cannot be
 // carried is still pressed (a Viewer's link, a Task's box, #2160).
 const grab=disabled||isOverlay?undefined:(event:ReactMouseEvent<HTMLDivElement>|ReactTouchEvent<HTMLDivElement>)=>carry.press(event.nativeEvent,event.currentTarget,id);
 return <div {...props} {...(grab?{onMouseDown:grab,onTouchStart:grab}:{})} data-card-id={isOverlay?undefined:id} aria-hidden={isOverlay||undefined}
  className={`kcard card ${className}${mark&1?' is-drag-src':''}${mark&2?' is-drop-before':''}${isOverlay?' kcard--ghost':''}`}>{children}</div>;
}

// The Card lands where it was put (design-reference: land): it springs from where it was carried into its place and is
// outlined for a moment; a person who wants less motion gets neither.
export function land(el:HTMLElement|null,from:{left:number,top:number}|null=null) {
 if(!el||prefersReducedMotion()) return;
 const to=el.getBoundingClientRect();
 el.style.transition='none';
 el.style.transform=`translate(${from?from.left-to.left:0}px, ${from?from.top-to.top:-6}px)${from?' rotate(2deg) scale(1.03)':''}`;
 reflow(el);
 el.style.transition='transform 320ms var(--gw-ease-spring)';
 el.style.transform='';
 el.classList.add('is-landing');
 window.setTimeout(()=>{ el.style.transition=''; el.classList.remove('is-landing'); },380);
}

// The Trash zone under the columns (#2161; the Engine's own page: TrashDropZone): a Task carried onto it is asked to be deleted for good,
// and stays where it is until that is confirmed.
function KanbanTrash({label,hint,drop}:{label:string,hint:string,drop:string}) {
 const mark=useTrashMark(useCarry().held);
 return <div id="board-trash" data-board-trash className={`board-trash${mark?' is-active':''}${mark===2?' is-over':''}`} role="note">
  <ShellIcon name="trash"/><span className="board-trash__t">{mark===2?drop:label}</span><span className="sr-only">{hint}</span>
 </div>;
}

// The carried Card follows the pointer and never catches it, so the Card under the pointer is the one read (#174). It is
// mounted once, when the Task is picked up, at the box of its Card; from there the carry moves it (board-carry.ts).
function CarriedCopy({render}:{render:(id:Id)=>ReactNode}) {
 const {held,carry}=useCarry();
 const copy=useCopy(held); const {holds}=carry;
 useLayoutEffect(()=>{ if(!copy?.flying) return; return carry.home(copy,()=>{ if(held.get().copy===copy) held.set({copy:null}); }); },[copy,held,carry]);
 if(!copy) return null;
 return <div key={copy.key} ref={holds} style={{position:'fixed',left:copy.left,top:copy.top,width:copy.width,height:copy.height,zIndex:999,pointerEvents:'none',touchAction:'none',transformOrigin:'50% 30%',willChange:'transform'}}>{render(copy.id)}</div>;
}

// What a screen reader is told of the carry, as it goes.
function Said() {
 const said=useSaid(useCarry().held);
 return <div className="sr-only" role="status" aria-live="assertive" aria-atomic="true">{said}</div>;
}

export function KanbanBoard<I extends Id>({label,busy,board,drawn='all',cards,columnName,onMove,onTrash,trash,renderOverlay,carried,message,children}:{label:string,busy:boolean,
 /** The board it is, whose place this browser tab keeps, and how much of it is drawn (app/board-place.ts). */ board?:string,drawn?:Parameters<typeof useBoardPlace>[2],
 cards:{id:I,title:string,column:string}[],columnName:(column:string)=>string,
 onTrash?:(card:I)=>void,trash?:{label:string,hint:string,drop:string},
 /** What a dragged Card is to the message box beside the board (#5173). */ message?:(id:I)=>BoardCarried[],
 carried?:(id:I)=>ReadonlySet<I>|null,
 /** `seen` is the column each Card was drawn in as the Card was picked up: the board may redraw under a Card in the hand. */
 onMove:(card:I,column:string,before:I|null,from:{left:number,top:number},seen:ReadonlyMap<I,string>)=>Promise<boolean>|boolean,renderOverlay:(id:I)=>ReactNode,children:ReactNode}) {
 const {t}=useI18n();
 // What is in the hand and the hand itself, this board's for as long as it is drawn.
 const [parts]=useState(()=>({held:heldStore(),carry:carrier()})); const {held,carry}=parts;
 // The Card on its way to the message box beside the board (#5173).
 const toBox=useRef<ThingDrag|null>(null); useEffect(()=>()=>{ toBox.current?.end(false); },[]);
 // The bars grow in when the board opens; the class that does it is gone 900ms later (design-reference: boardEnter). It
 // is drawn once and taken off the element itself, as the reference does: the board's class never changes in a render, so
 // React never writes it again over the edge fade BoardPager sets on the same element (#572).
 const columns=useRef<HTMLDivElement>(null); useBoardPlace(columns,board,drawn);
 useEffect(()=>{ const timer=window.setTimeout(()=>columns.current?.classList.remove('board--enter'),900); return ()=>clearTimeout(timer); },[]);
 useEffect(()=>carry.mount(columns.current!),[carry]);
 // What was in the hand is let go: the copy flies back to its place where the Card stays, and is gone at once where the
 // Card moves or the person wants less motion.
 const letGo=(stays:boolean,said:string)=>{ const copy=held.get().copy; held.set({...nothingHeld,said,copy:stays&&copy&&!prefersReducedMotion()?{...copy,flying:true}:null}); };
 const picks=useRef(0); const seen=useRef<ReadonlyMap<I,string>>(new Map());
 // The board's listeners are set once, so what the hand does is handed to them as each render draws the board.
 useLayoutEffect(()=>{ carry.draws({
  // The Card a drawn Card's data-card-id names (#837: the old board's ids are numbers, the Engine's strings). It is one of
  // `cards`, so the ids handed back below are the page's own.
  idOf:raw=>cards.find(card=>String(card.id)===String(raw))?.id??null,
  pick:(id,box)=>{
   seen.current=new Map(cards.map(card=>[card.id,card.column]));
   held.set({...nothingHeld,copy:{key:++picks.current,id,...box,flying:false},along:carried?.(id as I)??null,said:t('dragStarted',cards.find(card=>card.id===id)?.title)});
   toBox.current=message?dragToBox(message(id as I)):null;
  },
  read:({column,before,trash,inside},at)=>{
   toBox.current?.over(at);
   // Over no column of the board it says the move is off; between two columns it says nothing new.
   const said=column?t('dragOver',columnName(column)):inside?held.get().said:t('dragCancelled');
   held.set({column,before,trash,blocked:!!column&&carry.refuses(held.get().copy!.id,column),said});
  },
  drop:(id,{column,before,trash},from)=>{
   const card=cards.find(item=>item.id===id); const together=carried?.(id as I)!=null;
   // Let go over the message box, it goes into the message and moves nothing here.
   const put=toBox.current?.end(true); toBox.current=null;
   // A drop on the Trash zone (#2161) moves nothing: the Task flies back to its place, and the page asks whether to delete it.
   const trashed=!put&&!!onTrash&&!!card&&trash;
   // A drop on the Card's own place changes nothing (design-reference: dragEnd's sameSpot).
   // Several chosen Tasks dropped on the column move all of them whichever place the carried one took (#2160).
   const moves=!put&&!trashed&&!!card&&!!column&&(together||placeChanges(cards.filter(item=>item.column===column).map(item=>item.id),id,before));
   letGo(!moves,column?t('dragEnded',columnName(column)):t('dragCancelled'));
   if(trashed) onTrash(id as I);
   // The page lands the Card from where it was let go once the server took the place and the Card is drawn there: a
   // refused move stays where it is, with no motion to say it went.
   else if(moves) void onMove(id as I,column,before as I|null,from,seen.current);
  },
  cancel:()=>{ toBox.current?.end(false); toBox.current=null; letGo(true,t('dragCancelled')); },
 }); });
 return <Carry.Provider value={parts}>
  <div ref={columns} className="board board-cols board--enter" id="board-cols" aria-label={label} aria-busy={busy}>{children}</div>
  {onTrash&&trash&&<KanbanTrash label={trash.label} hint={trash.hint} drop={trash.drop}/>}
  <CarriedCopy render={id=>renderOverlay(id as I)}/>
  <Said/>
 </Carry.Provider>;
}

export {columnsOf};
/** The columns the board shows whole now, in their order. */
export function columnsInSight(scroller:HTMLElement):HTMLElement[] {
 const box=scroller.getBoundingClientRect();
 return columnsOf(scroller).filter(column=>{ const r=column.getBoundingClientRect(); return Math.min(r.right,box.right)-Math.max(r.left,box.left)>=r.width-2; });
}

// Which columns are in view: the position text, the two arrows, and an edge fade where more columns wait
// (design-reference: syncBoardNav, scrollBoard).
export function BoardPager() {
 const {t}=useI18n();
 const [view,setView]=useState({hidden:true,first:1,last:1,count:6,atStart:true,atEnd:true,top:0});
 useEffect(()=>{
  const scroller=document.getElementById('board-cols'); if(!scroller) return;
  const sync=()=>{
   const columns=columnsOf(scroller);
   const full=columnsInSight(scroller).map(column=>columns.indexOf(column));
   const max=scroller.scrollWidth-scroller.clientWidth,position=Math.abs(scroller.scrollLeft);
   const atStart=position<=2,atEnd=position>=max-2;
   scroller.classList.toggle('has-more-start',max>2&&!atStart); scroller.classList.toggle('has-more-end',max>2&&!atEnd);
   setView({hidden:max<=2,first:(full[0]??0)+1,last:(full.at(-1)??0)+1,count:columns.length,atStart,atEnd,top:scroller.offsetTop});
  };
  sync();
  scroller.addEventListener('scroll',sync,{passive:true}); window.addEventListener('resize',sync);
  const observer=new ResizeObserver(sync); observer.observe(scroller);
  return ()=>{scroller.removeEventListener('scroll',sync);window.removeEventListener('resize',sync);observer.disconnect();};
 },[]);
 const scroll=(direction:'prev'|'next')=>{
  const scroller=document.getElementById('board-cols'); if(!scroller) return;
  const columns=columnsOf(scroller); const target=columns[direction==='next'?view.last:view.first-2]; if(!target) return;
  const box=scroller.getBoundingClientRect(),r=target.getBoundingClientRect(),pad=parseFloat(getComputedStyle(scroller).paddingInlineStart)||0;
  const delta=direction==='next'?r.right-(box.right-pad):r.left-(box.left+pad);
  scroller.scrollBy({left:delta,behavior:prefersReducedMotion()?'auto':'smooth'});
 };
 // Each way the board scrolls is a gutter at that edge (design-reference-layout: .board-edge), from the columns' top down;
 // the end's button counts the columns past it. Where the board is already at an edge, that edge has none.
 return <div className="board-nav" role="group" aria-label={t('boardColumnsNav')} hidden={view.hidden} style={{'--board-top':`${view.top}px`} as CSSProperties}>
  <span className="board-nav__pos num sr-only" aria-live="polite">{view.hidden?t(...counted('boardColumnsCount',view.count)):t('boardColumnsRange',view.first,view.last,view.count)}</span>
  {!view.atStart&&<div className="board-edge is-start"><button type="button" className="board-edge__btn" aria-label={t('boardPrevColumns')} aria-controls="board-cols" onClick={()=>scroll('prev')}><BoardIcon name="back"/></button></div>}
  {!view.atEnd&&<div className="board-edge"><button type="button" className="board-edge__btn" aria-label={t('boardNextColumns')} aria-controls="board-cols" onClick={()=>scroll('next')}><BoardIcon name="forward"/><span className="num" aria-hidden="true">{view.count-view.last}</span></button></div>}
 </div>;
}
