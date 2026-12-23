'use client';
import { useLayoutEffect, useRef, useState, type DragEvent } from 'react';
import { useI18n } from '@/lib/i18n-client';
import type { Layout, Tile, TilesChange } from '@/lib/numbers-tiles.mjs';
import { ShellIcon } from '@/components/shell-icon';
import { useMoveSaid } from '@/app/sidebar-view';

const names={spend:'numbersSpend',leads:'numbersLeads',sales:'numbersSales',costPerSale:'numbersCostPerSale',revenue:'numbersRevenue',costPerLead:'numbersCostPerLead',days:'numbersByDay',channels:'numbersByChannel',campaigns:'numbersCampaigns'} as const;

// Every tile there is, on the page or not by its checkbox, and ordered by dragging its row or by its two buttons, as
// Customize the sidebar is (app/sidebar-view.tsx, whose stylesheet draws the rows). A button that can go no further keeps
// the keyboard's place.
export default function TilesDialog({layout:{order,hidden},change,closed}:{layout:Layout,change:(one:TilesChange)=>void,closed:()=>void}) {
 const {t}=useI18n(); const {say,live}=useMoveSaid(); const [dragged,setDragged]=useState<Tile|null>(null);
 const box=useRef<HTMLDialogElement>(null);
 useLayoutEffect(()=>{ const dialog=box.current; if(dialog&&!dialog.open) dialog.showModal(); },[]);
 const move=(tile:Tile,to:number)=>{
  const from=order.indexOf(tile);
  if(from===to||to<0||to>=order.length) return;
  change({tile,before:order[to<from?to:to+1]??null}); say(t('numbersTileMoved',t(names[tile]),to+1,order.length));
 };
 const drop=(event:DragEvent,at:number)=>{ event.preventDefault(); if(dragged) move(dragged,at); setDragged(null); };
 const button=(tile:Tile,to:number,label:string,icon:'up'|'arrowDown')=><button type="button" className="ibtn" aria-label={label} title={label} aria-disabled={to<0||to>=order.length||undefined} onClick={()=>move(tile,to)}><ShellIcon name={icon}/></button>;
 return <dialog ref={box} className="gw modal modal--sm cf-dlg sbc-dlg tiles-dlg" aria-labelledby="tiles-t" aria-describedby="tiles-d" onClose={closed}>
  <div className="modal__inner">
   <header className="modal__head"><div className="modal__titles"><h2 className="modal__title" id="tiles-t">{t('numbersTiles')}</h2><p className="modal__sub" id="tiles-d">{t('numbersTilesSub')}</p></div>
    <button type="button" className="ibtn" aria-label={t('close')} onClick={()=>box.current?.close()}><ShellIcon name="x"/></button></header>
   <div className="modal__body">
    <ol className="sbc-list" aria-labelledby="tiles-t">{order.map((tile,at)=>{ const name=t(names[tile]); return <li key={tile} className={`sbc-row${dragged===tile?' is-dragged':''}`} data-row={tile} draggable
     onDragStart={event=>{ event.dataTransfer.effectAllowed='move'; event.dataTransfer.setData('text/plain',name); setDragged(tile); }}
     onDragOver={event=>{ if(dragged) event.preventDefault(); }} onDrop={event=>drop(event,at)} onDragEnd={()=>setDragged(null)}>
     <span className="sbc-grip" title={t('numbersTileDrag')} aria-hidden="true"><ShellIcon name="grip"/></span>
     <label className="sbc-show"><input type="checkbox" checked={!hidden.includes(tile)} aria-label={t('numbersTileShow',name)} onChange={event=>change({tile,shown:event.target.checked})}/><span className="sbc-name">{name}</span></label>
     <span className="sbc-moves">{button(tile,at-1,t('numbersTileUp',name),'up')}{button(tile,at+1,t('numbersTileDown',name),'arrowDown')}</span></li>; })}</ol>
    {live}
   </div>
   <footer className="modal__foot">
    <button type="button" className="btn btn--secondary" onClick={()=>change({reset:true})}><ShellIcon name="restore"/>{t('numbersTilesReset')}</button>
    <button type="button" className="btn btn--primary" autoFocus onClick={()=>box.current?.close()}>{t('numbersRuleDone')}</button>
   </footer>
  </div>
 </dialog>;
}
