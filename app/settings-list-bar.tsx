'use client';
import './settings-list.css';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { listView, type ListFilter, type ListSort } from '@/lib/settings-list.mjs';

// The one search, sort and filter bar of Settings' long lists (#3427; Hermes Desktop's catalogue filter bar is its
// model): Members, Agents, Apps, the models of a picker, Skills, Routines and Business lines draw it over their rows,
// each with its own orders and filters (lib/settings-list.mjs). It is one row: the search, labelled; Sort and Filter, each
// a button that names its choice and opens a menu of radio items (the arrow keys move and wrap, Escape closes it back to
// its button, Tab or a press outside closes it); and how many rows show, which a screen reader hears as it changes.
// Nothing is written under it (decision 0061): a longer word goes in the button's tooltip. Nothing chosen is kept: each
// visit opens the list in its own order. A list with nothing that matches says so in one line with Clear (`none`).
type BarSort<T>=ListSort<T>&{label:string};
type BarFilter<T>=ListFilter<T>&{label:string};
// `id` prefixes the bar's own ids; `label` names the search ("Search members"), and the bar itself; `placeholder` is the
// search's hint where it is not the label.
// `counted`: the count shows before anything is narrowed too ("4 of 4 shown"), as the Agents place's bar draws it.
export type BarSpec<T>={id:string,label:string,placeholder?:string,text:(item:T)=>string,sorts:BarSort<T>[],filters?:BarFilter<T>[],counted?:boolean};

const items='[role="menuitemradio"]';
const moves:Record<string,(index:number,count:number)=>number>={ArrowDown:(i,n)=>(i+1)%n,ArrowUp:(i,n)=>(i-1+n)%n,Home:()=>0,End:(_,n)=>n-1};

function ListMenu({id,name,value,choices,icon,on,choose}:{id:string,name:string,value:string,choices:{key:string,label:string}[],icon:'sort'|'filter',on:boolean,choose:(key:string)=>void}) {
 const [open,setOpen]=useState(false); const menuId=useId();
 const button=useRef<HTMLButtonElement>(null); const menu=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  if(!open) return;
  (menu.current?.querySelector<HTMLElement>('[aria-checked="true"]')??menu.current?.querySelector<HTMLElement>(items))?.focus();
  const outside=(event:PointerEvent)=>{ if(!menu.current?.contains(event.target as Node)&&!button.current?.contains(event.target as Node)) setOpen(false); };
  document.addEventListener('pointerdown',outside);
  return ()=>document.removeEventListener('pointerdown',outside);
 },[open]);
 const keys=(event:KeyboardEvent<HTMLDivElement>)=>{
  if(event.key==='Escape') { event.preventDefault(); event.stopPropagation(); setOpen(false); button.current?.focus(); return; }
  if(event.key==='Tab') { setOpen(false); return; }
  const move=moves[event.key]; if(!move) return;
  event.preventDefault();
  const list=[...event.currentTarget.querySelectorAll<HTMLElement>(items)];
  list[move(list.indexOf(event.target as HTMLElement),list.length)]?.focus();
 };
 const chosen=choices.find(choice=>choice.key===value)??choices[0];
 const named=`${name}: ${chosen.label}`;
 return <span className="sl-pick">
  <button ref={button} type="button" id={id} className={`sl-btn${on?' is-on':''}`} aria-haspopup="menu" aria-expanded={open} aria-controls={open?menuId:undefined}
   aria-label={named} title={named} onClick={()=>setOpen(!open)}>
   <ShellIcon name={icon}/><span className="sl-btn__v od-truncate" aria-hidden="true">{on||icon==='sort'?chosen.label:name}</span></button>
  {open&&<div ref={menu} className="menu sl-menu" id={menuId} role="menu" aria-label={name} onKeyDown={keys}>
   {choices.map(choice=><button key={choice.key} type="button" className="menu__item" role="menuitemradio" aria-checked={choice.key===chosen.key}
    onClick={()=>{ setOpen(false); button.current?.focus(); choose(choice.key); }}>
    <span className="menu__t">{choice.label}</span>{choice.key===chosen.key&&<ShellIcon name="check"/>}</button>)}
  </div>}
 </span>;
}

/** A list's rows as its bar shows them, the bar itself, and the line drawn in place of the rows when nothing matches;
 * `query` and `clear` for a list whose empty search says more (the Apps list's other ways to reach a service). */
export function useSettingsList<T>(rows:readonly T[],spec:BarSpec<T>) {
 const {t,locale}=useI18n();
 const [query,setQuery]=useState(''); const [sort,setSort]=useState(spec.sorts[0]?.key??''); const [filter,setFilter]=useState('all');
 const search=useRef<HTMLInputElement>(null);
 const view=listView([...rows],spec,{query,sort,filter,locale});
 const reset=()=>{ setQuery(''); setFilter('all'); };
 const clear=()=>{ reset(); search.current?.focus(); };
 const filters=spec.filters?.length?[{key:'all',label:t('listFilterAll')},...spec.filters]:[];
 const bar=<div className="sl-bar" role="search" aria-label={spec.label}>
  <label className="tpl-search sl-find"><ShellIcon name="search"/><span className="sr-only">{spec.label}</span>
   <input ref={search} id={`${spec.id}-q`} type="search" autoComplete="off" spellCheck={false} placeholder={spec.placeholder??spec.label} value={query}
    onChange={event=>setQuery(event.target.value)}
    onKeyDown={event=>{
     // Escape empties the search before it closes anything around it; a key confirming a composed word is the word's.
     if(event.nativeEvent.isComposing||event.key!=='Escape'||!query) return;
     event.preventDefault(); event.stopPropagation(); setQuery('');
    }}/></label>
  {spec.sorts.length>1&&<ListMenu id={`${spec.id}-sort`} name={t('listSort')} value={view.sort} choices={spec.sorts} icon="sort" on={view.sort!==spec.sorts[0].key} choose={setSort}/>}
  {filters.length>0&&<ListMenu id={`${spec.id}-filter`} name={t('listFilter')} value={view.filter} choices={filters} icon="filter" on={view.filter!=='all'} choose={setFilter}/>}
  <span className="sl-count num" id={`${spec.id}-count`} role="status">{view.narrowed||spec.counted?t('listShownOf',String(view.shown.length),String(view.total)):''}</span>
 </div>;
 // Nothing found for what was asked; a list with no rows at all says so in its own words, unless a search was typed in it.
 const none=view.narrowed&&!view.shown.length?<div className="sl-none" id={`${spec.id}-none`}><span>{t('listNoMatch')}</span>
  <button type="button" className="link-btn" onClick={clear}>{t('listClear')}</button></div>:null;
 // `hides`: a row the list keeps drawn, out of sight, while the search or filter leaves it out (`ordered` holds them all).
 const found=new Set(view.shown);
 return {shown:view.shown,ordered:view.ordered,hides:(row:T)=>!found.has(row),narrowed:view.narrowed,bar,none,query,sort:view.sort,clear,reset};
}
