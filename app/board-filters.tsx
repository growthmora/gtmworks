'use client';
import { Fragment, useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { AgentFace } from '@/components/agent-face';
import { lineChoices, lineKey } from '@/lib/board-views.mjs';
import type { CardLine } from '@/lib/business-lines-skill.mjs';
import { CardLineName, useLineWords } from '@/app/card-line';

// The board's filters (spec #831, #837; design-reference-card: renderBoard's #bf-who and #bf-proj, popHTML 'bf-who' and
// 'bf-proj', bfMatch): by Assignee (everyone, the reader, no one, an Agent or a Member) and by Business line (#1158):
// every line of the Company, Whole Company, and each name that is not a line a Card the reader sees carries
// (lib/board-views.mjs lineChoices). Each is an icon button that shows its value once one is chosen and opens a menu of
// radio items; Escape closes the menu back to its button, arrow keys move and wrap. The Assignees are made from the Cards
// the reader sees, so no Agent hidden from them is offered. A Company with no line has no line filter. A filter lives in
// this page only.
export type FilterCard={agent:{id:string,name:string}|null,person?:{id:string,name:string}|null,line?:CardLine|null};
// `line` is a line key (lib/board-views.mjs lineKey) or 'all'.
export type BoardFilter={who:string,line:string};
export const everything:BoardFilter={who:'all',line:'all'};

/** Whether a Card is shown under the filter (design-reference-card: bfMatch). */
export function shown(card:FilterCard,{who,line}:BoardFilter,me:string):boolean {
 const assignee=card.agent?`agent:${card.agent.id}`:card.person?`member:${card.person.id}`:'';
 if(who==='me'&&assignee!==`member:${me}`) return false;
 if(who==='none'&&assignee) return false;
 if(who!=='all'&&who!=='me'&&who!=='none'&&assignee!==who) return false;
 if(line!=='all'&&lineKey(card.line)!==line) return false;
 return true;
}

const Initial=({name,size}:{name:string,size:number})=><span className="me__av lg-av" style={{'--av':`${size}px`} as CSSProperties} aria-hidden="true">{Array.from(name.trim())[0]||'?'}</span>;
const NoOne=({size}:{size:number})=><span className="cw-noone" style={{'--av':`${size}px`} as CSSProperties} aria-hidden="true"/>;
// An item is a radio of the menu's own value unless it says it is checked itself (a radio of another group, or a
// checkbox) or is a plain action.
type Item={value:string,label:ReactNode,lead?:ReactNode,checked?:boolean,role?:'menuitemcheckbox'|'menuitem'}|{heading:string}|'sep';
const itemRoles='[role="menuitemradio"],[role="menuitemcheckbox"],[role="menuitem"]';
const moves:Record<string,(index:number,count:number)=>number>={ArrowDown:(i,n)=>(i+1)%n,ArrowUp:(i,n)=>(i-1+n)%n,Home:()=>0,End:(_,n)=>n-1};

function MenuItem({item,on,choose}:{item:Exclude<Item,'sep'|{heading:string}>,on:boolean,choose:(value:string)=>void}) {
 const role=item.role??'menuitemradio';
 return <button type="button" className="menu__item" role={role} aria-checked={role==='menuitem'?undefined:on} onClick={()=>choose(item.value)}>
  {item.lead}<span className="menu__t">{item.label}</span>{role!=='menuitem'&&on&&<ShellIcon name="check"/>}</button>;
}

function FilterMenu({id,label,value,shownValue,icon,items,onChoose,className=''}:{id:string,label:string,value:string,shownValue:ReactNode|null,icon:ReactNode,items:Item[],onChoose:(value:string)=>void,className?:string}) {
 const menuId=useId(); const [open,setOpen]=useState(false);
 const button=useRef<HTMLButtonElement>(null); const menu=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  if(!open) return;
  (menu.current?.querySelector<HTMLElement>('[aria-checked="true"]')??menu.current?.querySelector<HTMLElement>(itemRoles))?.focus();
  const outside=(event:PointerEvent)=>{ if(!menu.current?.contains(event.target as Node)&&!button.current?.contains(event.target as Node)) setOpen(false); };
  document.addEventListener('pointerdown',outside);
  return ()=>document.removeEventListener('pointerdown',outside);
 },[open]);
 const choose=(next:string)=>{ setOpen(false); button.current?.focus(); onChoose(next); };
 const keys=(event:KeyboardEvent<HTMLDivElement>)=>{
  if(event.key==='Escape') { event.preventDefault(); event.stopPropagation(); setOpen(false); button.current?.focus(); return; }
  if(event.key==='Tab') { setOpen(false); return; }
  const move=moves[event.key]; if(!move) return;
  event.preventDefault();
  const list=[...event.currentTarget.querySelectorAll<HTMLElement>(itemRoles)];
  list[move(list.indexOf(event.target as HTMLElement),list.length)]?.focus();
 };
 const chosen=value!=='all';
 return <span className={`bf-pick ${className}`.trim()}>
  <button ref={button} type="button" id={id} className={`ib${chosen?' is-val':''}`} aria-haspopup="menu" aria-expanded={open} aria-controls={open?menuId:undefined}
   aria-label={chosen&&shownValue?undefined:label} title={label} onClick={()=>setOpen(!open)}>
   {icon}{chosen&&shownValue&&<><span className="sr-only">{label}: </span><bdi className="ib__v od-truncate">{shownValue}</bdi></>}</button>
  {open&&<div ref={menu} className="menu bf-menu" id={menuId} role="menu" aria-label={label} onKeyDown={keys}>
   {items.map((item,index)=>item==='sep'?<div key={`sep-${index}`} className="menu__sep" role="separator"/>
    :'heading' in item?<div key={`h-${index}`} className="menu__label" role="presentation">{item.heading}</div>
    :<MenuItem key={item.value} item={item} on={item.checked??item.value===value} choose={choose}/>)}
  </div>}
 </span>;
}

// The Assignee and Business line choices both menus offer, made from the Cards the reader sees.
function useFilterItems(cards:FilterCard[],lines:{slug:string,name:string}[],filter:BoardFilter) {
 const {t}=useI18n();
 const words=useLineWords();
 const byName=(a:{name:string},b:{name:string})=>a.name.localeCompare(b.name);
 const agents=[...new Map(cards.flatMap(card=>card.agent?[[card.agent.id,card.agent] as const]:[])).values()].sort(byName);
 const people=[...new Map(cards.flatMap(card=>card.person?[[card.person.id,card.person] as const]:[])).values()].sort(byName);
 const lineValues=lineChoices(lines,cards);
 const who=filter.who;
 const whoName=who==='me'?t('boardFilterMe'):who==='none'?t('boardFilterNoOne'):who.startsWith('agent:')?agents.find(agent=>`agent:${agent.id}`===who)?.name??'':people.find(person=>`member:${person.id}`===who)?.name??'';
 const whoFace=who.startsWith('agent:')?<AgentFace agent={who.slice(6)} size={20}/>:who==='none'?<NoOne size={20}/>:who!=='all'?<Initial name={who==='me'?'':whoName} size={20}/>:<ShellIcon name="user"/>;
 const whoItems:Item[]=[{value:'all',label:t('boardFilterEveryone')},{value:'me',label:t('boardFilterMe')},{value:'none',label:t('boardFilterNoOne'),lead:<NoOne size={22}/>},
  ...agents.length?['sep' as const,{heading:t('ncAgents')},...agents.map(agent=>({value:`agent:${agent.id}`,label:<bdi>{agent.name}</bdi>,lead:<AgentFace agent={agent.id} size={22}/>}))]:[],
  ...people.length?[{heading:t('ncPeople')},...people.map(person=>({value:`member:${person.id}`,label:<bdi>{person.name}</bdi>,lead:<Initial name={person.name} size={22}/>}))]:[]];
 const lineItems:Item[]=[{value:'all',label:t('allBusinessLines')},...lineValues.map(({key,line})=>({value:key,
  label:<CardLineName line={line} icon={false}/>,lead:<ShellIcon name="folder"/>}))];
 const chosenLine=lineValues.find(choice=>choice.key===filter.line);
 const filtered=filter.who!=='all'||filter.line!=='all';
 return {t,words,who,whoName,whoFace,whoItems,lineItems,lineValues,chosenLine,filtered};
}

export function BoardFilters({cards,lines,filter,onFilter}:{cards:FilterCard[],lines:{slug:string,name:string}[],filter:BoardFilter,onFilter:(next:BoardFilter)=>void}) {
 const {t,words,who,whoName,whoFace,whoItems,lineItems,lineValues,chosenLine,filtered}=useFilterItems(cards,lines,filter);
 return <Fragment>
  <FilterMenu id="bf-who" label={t('ncAssignee')} value={who} shownValue={whoName||null} icon={whoFace} items={whoItems} onChoose={value=>onFilter({...filter,who:value})}/>
  {lineValues.length>0&&<FilterMenu id="bf-line" label={t('businessLine')} value={chosenLine?filter.line:'all'} shownValue={chosenLine?words(chosenLine.line):null} icon={<ShellIcon name="folder"/>}
   items={lineItems} onChoose={value=>onFilter({...filter,line:value})}/>}
  {filtered&&<button type="button" className="ib" aria-label={t('boardClearFilters')} title={t('boardClearFilters')} onClick={()=>onFilter(everything)}><ShellIcon name="x"/></button>}
 </Fragment>;
}

/** On a phone the board's tools are one row (#1780; design-reference-card: #bf-all, popHTML 'bf-all'): the Assignee and
    Business line filters, Archived and "Select several cards" are one Filter menu, which counts what is on. While the
    archived Cards are shown, it offers only Archived, as the board's own tools do. */
export function BoardFilterMenu({cards,lines,filter,onFilter,archived,select}:{cards:FilterCard[],lines:{slug:string,name:string}[],filter:BoardFilter,onFilter:(next:BoardFilter)=>void,
 archived:{on:boolean,count:number|null,toggle:()=>void},select?:()=>void}) {
 const {t,who,whoItems,lineItems,lineValues,chosenLine,filtered}=useFilterItems(cards,lines,filter);
 const line=chosenLine?filter.line:'all';
 const on=archived.on?1:(who!=='all'?1:0)+(line!=='all'?1:0);
 const group=(key:string,value:string,list:Item[]):Item[]=>list.map(item=>typeof item==='object'&&'value' in item?{...item,value:`${key}:${item.value}`,checked:item.value===value}:item);
 const items:Item[]=[
  ...archived.on?[]:[{heading:t('ncAssignee')},...group('who',who,whoItems),...lineValues.length?['sep' as const,{heading:t('businessLine')},...group('line',line,lineItems)]:[],'sep' as const],
  {value:'archived',role:'menuitemcheckbox',checked:archived.on,lead:<ShellIcon name="archive"/>,label:archived.count==null?t('boardArchived'):t('boardArchivedCount',archived.count)},
  ...select&&!archived.on?[{value:'select',role:'menuitem' as const,lead:<ShellIcon name="multiSel"/>,label:t('boardSelectCards')}]:[],
  ...filtered&&!archived.on?['sep' as const,{value:'clear',role:'menuitem' as const,lead:<ShellIcon name="x"/>,label:t('boardClearFilters')}]:[]];
 const choose=(value:string)=>{
  if(value==='archived') archived.toggle(); else if(value==='select') select?.(); else if(value==='clear') onFilter(everything);
  else if(value.startsWith('who:')) onFilter({...filter,who:value.slice(4)}); else if(value.startsWith('line:')) onFilter({...filter,line:value.slice(5)});
 };
 return <FilterMenu id="bf-all" className="bt-filter" label={t('boardFilter')} value={on?'on':'all'} shownValue={on?<span className="num">{on}</span>:null} icon={<ShellIcon name="filter"/>} items={items} onChoose={choose}/>;
}
