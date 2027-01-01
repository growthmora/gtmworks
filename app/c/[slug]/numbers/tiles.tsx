'use client';
import { useMemo, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { later } from '@/lib/later';
import { useI18n } from '@/lib/i18n-client';
import type { Period } from '@/lib/numbers.mjs';
import { changed, isFigure, numbersTiles, tileWidths, type KeptLayout, type Layout, type Tile, type TilesChange } from '@/lib/numbers-tiles.mjs';
import type { AdSpend } from '@/lib/engine/ad-spend.mjs';
import type { SalesRead } from '@/lib/engine/sales.mjs';
import type { CompanyFigures } from '@/lib/numbers-figures.mjs';
import { toast } from '@/app/toast';
import { ask, useAppRead } from './app-read';
import { Campaigns } from './campaigns';
import { ChartsPanel, useCharts } from './charts';
import { AppFigure } from './figures';
import { FigureRow } from './numbers-client';
import { SavedFigures } from './saved-figures';
import { PageTargets, type TargetsOfPage } from './target';

// Loaded with the first press of Edit tiles.
const TilesDialog=later(()=>import('./tiles-dialog'),file=>file.default);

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
  return states.some(state=>state!=='no_app'&&state!=='pick')?<Campaigns company={company} period={period} owner={owner} spend={spend} sales={sales}/>:null;
 };
 return <><span className="sr-only" role="status">{states.length?'':t('numbersReading')}</span>
  <FigureRow period={period}>{tileWidths([...tiles]).map(({tile,span,alone})=><div key={tile} data-tile={tile} style={{'--span':span} as CSSProperties}
   className={`tile${isFigure(tile)?'':' tile--row'}${alone?' tile--alone':''}`}>{drawn(tile)}</div>)}</FigureRow></>;
}

/** The place of Edit tiles above the tiles; it stands while they load too. */
export function NumbersHead({children}:{children?:ReactNode}) {
 return <div className="tiles-head">{children}</div>;
}

// What this tab knows, for each person and Company, of the layout past what the server drew: the newest one a change was answered, and the
// changes still on their way. It is the tab's and not the page's, which a change of period draws anew: the new page is told
// when an earlier change is kept, its own wait behind those (`queues`), and a page the browser kept from before a change
// (Back) is drawn with it.
type Own={newest:KeptLayout|null,waiting:TilesChange[]};
const nothing:Own={newest:null,waiting:[]};
const owns=new Map<string,Own>(), queues=new Map<string,Promise<void>>(), listeners=new Set<()=>void>();
const ownOf=(key:string)=>owns.get(key)??nothing;
const put=(key:string,own:Own)=>{ owns.set(key,own); listeners.forEach(told=>told()); };
const subscribe=(told:()=>void)=>{ listeners.add(told); return ()=>{ listeners.delete(told); }; };
const newer=(drawn:KeptLayout,newest:KeptLayout|null)=>newest&&newest.revision>drawn.revision?newest:drawn;

// How long a change waits for its answer before the ones behind it go on.
const answerWithin=20000;

// The Company's layout and the changes to it. Each change is drawn at once and sent one at a time, as itself and never as a
// whole layout, so the server makes it on what another person kept meanwhile and both stay; the answer is what is drawn.
function useLayout(company:string,person:string,drawn:KeptLayout) {
 const {t}=useI18n(); const router=useRouter(); const key=`${person} ${company}`;
 const {newest,waiting}=useSyncExternalStore(subscribe,()=>ownOf(key),()=>nothing);
 const send=async(one:TilesChange)=>{
  const before=newer(drawn,ownOf(key).newest).revision;
  const kept=await ask<KeptLayout&{state:string}>('/api/numbers/layout',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,person,change:one}),signal:AbortSignal.timeout(answerWithin)});
  const own=ownOf(key);
  put(key,{newest:kept?newer(kept,own.newest):own.newest,waiting:own.waiting.filter(other=>other!==one)});
  // With no answer the change may still have been kept, so the page is read again and shows which.
  if(!kept) { toast(t('numbersTilesNotSaved'),{icon:'x'}); router.refresh(); }
  else if('reset' in one) toast(t('numbersTilesResetDone'),{icon:'restore'});
  else if(before>=0&&kept.revision>before+1) toast(t('numbersTilesOthers'));
 };
 const change=(one:TilesChange)=>{
  const own=ownOf(key); put(key,{...own,waiting:[...own.waiting,one]});
  queues.set(key,(queues.get(key)??Promise.resolve()).then(()=>send(one)));
 };
 return {layout:waiting.reduce<Layout>(changed,newer(drawn,newest)),change};
}

/** The Company's tiles under their line, its Saved figures (#5940), then the rest of the page (`children`). One read has the Saved figures
 * and the Targets, which the tiles show theirs of. */
export function NumbersTiles({company,person,period,owner,drawn,noApp,children}:{company:string,person:string,period:Period,owner:boolean,drawn:KeptLayout,noApp:ReactNode,children?:ReactNode}) {
 const {t}=useI18n(); const [editing,setEditing]=useState(false);
 const {layout,change}=useLayout(company,person,drawn);
 const tiles=layout.order.filter(tile=>!layout.hidden.includes(tile));
 const saved=useAppRead<CompanyFigures>('/api/numbers/figures',company,period), {read,reading,again}=saved;
 const page=useMemo<TargetsOfPage>(()=>read?.state==='read'?{company,owner,figures:read,reading,again:figure=>again(figure??false)}:null,[company,owner,read,reading,again]);
 return <><NumbersHead><button type="button" className="btn btn--secondary btn--sm" aria-haspopup="dialog" onClick={()=>setEditing(true)}>{t('numbersTilesEdit')}</button></NumbersHead>
  <PageTargets value={page}><div className="dash__inner">{tiles.length>0&&<AppNumbers company={company} period={period} owner={owner} noApp={noApp} tiles={tiles}/>}<SavedFigures company={company} page={page} read={saved}/>{children}</div></PageTargets>
  {editing&&<TilesDialog layout={layout} change={change} closed={()=>setEditing(false)}/>}</>;
}
