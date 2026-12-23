'use client';
import { lazy, Suspense, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import type { Period } from '@/lib/numbers.mjs';
import { changed, isFigure, numbersTiles, tileWidths, type KeptLayout, type Layout, type Tile, type TilesChange } from '@/lib/numbers-tiles.mjs';
import type { AdSpend } from '@/lib/engine/ad-spend.mjs';
import type { SalesRead } from '@/lib/engine/sales.mjs';
import { toast } from '@/app/toast';
import { ask, useAppRead } from './app-read';
import { Campaigns } from './campaigns';
import { ChartsPanel, useCharts } from './charts';
import { AppFigure } from './figures';
import { FigureRow } from './numbers-client';

// Loaded with the first press of Edit tiles.
const TilesDialog=lazy(()=>import('./tiles-dialog'));

// The part of Numbers read from the Company's apps, as the Company laid it out (#4202): the figures, the charts by day and by
// channel and the campaigns are each a tile, on the page or off it, in one order for every Administrator and Manager. They
// are money, so the server draws this part for nobody else, and its routes answer nobody else.

/** The tiles given, in their order, all from the same two readings. With neither app connected `noApp` stands once, where the
 * first panel would. The campaigns are drawn once it is known that one of the apps has any to read. */
export function AppNumbers({company,period,owner,noApp,tiles=numbersTiles}:{company:string,period:Period,owner:boolean,noApp?:ReactNode,tiles?:readonly Tile[]}) {
 const {t}=useI18n();
 const spend=useAppRead<AdSpend>('/api/numbers/spend',company,period), sales=useAppRead<SalesRead>('/api/numbers/sales',company,period);
 const charts=useCharts({company,period,owner,spend,sales,on:tiles.includes('days')||tiles.includes('channels')});
 const states=spend.read&&sales.read?[spend.read.state,sales.read.state]:[];
 const none=states.length>0&&states.every(state=>state==='no_app'), first=tiles.find(tile=>!isFigure(tile));
 const drawn=(tile:Tile)=>{
  if(isFigure(tile)) return <AppFigure name={tile} company={company} period={period} owner={owner} spend={spend} sales={sales}/>;
  if(none) return tile===first?noApp:null;
  if(tile!=='campaigns') return <ChartsPanel part={tile} figures={charts}/>;
  return states.some(state=>state!=='no_app'&&state!=='pick')?<Campaigns company={company} period={period} spend={spend} sales={sales}/>:null;
 };
 return <><span className="sr-only" role="status">{states.length?'':t('numbersReading')}</span>
  <FigureRow period={period}>{tileWidths([...tiles]).map(({tile,span,alone})=><div key={tile} data-tile={tile} style={{'--span':span} as CSSProperties}
   className={`tile${isFigure(tile)?'':' tile--panel'}${alone?' tile--alone':''}`}>{drawn(tile)}</div>)}</FigureRow></>;
}

/** The line above the tiles; it stands while they load too. */
export function NumbersHead({children}:{children?:ReactNode}) {
 const {t}=useI18n();
 return <div className="tiles-head"><p className="page-sub">{t('numbersSub')}</p>{children}</div>;
}

// The newest layout a change here was answered, by Company: a page the browser kept from before the change (Back) is drawn
// with it, and one the server drew since has a later revision.
const answered=new Map<string,KeptLayout>();

// The Company's layout and the changes to it. Each change is drawn at once and sent one at a time, as itself and never as a
// whole layout, so the server makes it on what another person kept meanwhile and both stay; the answer is what is drawn.
function useLayout(company:string,drawn:KeptLayout) {
 const {t}=useI18n(); const [waiting,setWaiting]=useState<TilesChange[]>([]); const queue=useRef(Promise.resolve());
 const newest=()=>{ const own=answered.get(company); return own&&own.revision>drawn.revision?own:drawn; };
 const send=async(one:TilesChange)=>{
  const before=newest().revision;
  const kept=await ask<KeptLayout&{state:string}>('/api/numbers/layout',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,change:one})});
  if(!kept) toast(t('numbersTilesNotSaved'),{icon:'x'});
  else {
   answered.set(company,kept);
   if('reset' in one) toast(t('numbersTilesResetDone'),{icon:'restore'});
   else if(before>=0&&kept.revision>before+1) toast(t('numbersTilesOthers'));
  }
  setWaiting(all=>all.filter(other=>other!==one));
 };
 const change=(one:TilesChange)=>{ setWaiting(all=>[...all,one]); queue.current=queue.current.then(()=>send(one)); };
 return {layout:waiting.reduce<Layout>(changed,newest()),change};
}

/** The Company's tiles under their line, then the rest of the page (`children`). */
export function NumbersTiles({company,period,owner,drawn,noApp,children}:{company:string,period:Period,owner:boolean,drawn:KeptLayout,noApp:ReactNode,children?:ReactNode}) {
 const {t}=useI18n(); const [editing,setEditing]=useState(false);
 const {layout,change}=useLayout(company,drawn);
 const tiles=layout.order.filter(tile=>!layout.hidden.includes(tile));
 return <><NumbersHead><button type="button" className="btn btn--secondary btn--sm" aria-haspopup="dialog" onClick={()=>setEditing(true)}>{t('numbersTilesEdit')}</button></NumbersHead>
  <div className="dash__inner">{tiles.length>0&&<AppNumbers company={company} period={period} owner={owner} noApp={noApp} tiles={tiles}/>}{children}</div>
  {editing&&<Suspense><TilesDialog layout={layout} change={change} closed={()=>setEditing(false)}/></Suspense>}</>;
}
