'use client';
import { Fragment, useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { AgentFace } from '@/components/agent-face';
import { lineChoices, lineKey } from '@/lib/board-lines.mjs';
import type { CardLine } from '@/lib/business-lines-skill.mjs';
import { CardLineName, useLineWords } from '@/app/card-line';

// The board's filters (spec #831, #837, #2156; design-reference-card: renderBoard's #bf-who and #bf-proj, popHTML 'bf-who' and
// 'bf-proj', bfMatch; the Engine's own page: BoardToolbar): by Assignee (everyone, no one, or an Agent) and by Business line (#1158):
// every line of the Company, Whole Company, and each name that is not a line a Task the reader sees carries
// (lib/board-lines.mjs lineChoices). Each is an icon button that shows its value once one is chosen and opens a menu of
// radio items; Escape closes the menu back to its button, arrow keys move and wrap. The Assignees are made from the Tasks
// the reader sees, so no Agent hidden from them is offered. A Task is given to an Agent only (ADR 0050 item 5), so no
// person is offered. A Company with no line has no line filter. A filter lives in this page only.
export type FilterCard={agent:{id:string,name:string}|null,line?:CardLine|null};
export type SearchCard={id:string,title:string,description?:string,result?:string,summary?:string,agent?:{name:string}|null,line?:CardLine|null};
// `line` is a line key (lib/board-lines.mjs lineKey) or 'all'.
export type BoardFilter={who:string,line:string};
export const everything:BoardFilter={who:'all',line:'all'};

/** Whether a Task is shown under the filter (design-reference-card: bfMatch). */
export function shown(card:FilterCard,{who,line}:BoardFilter):boolean {
 const assignee=card.agent?`agent:${card.agent.id}`:'';
 if(who==='none'&&assignee) return false;
 if(who!=='all'&&who!=='none'&&assignee!==who) return false;
 if(line!=='all'&&lineKey(card.line)!==line) return false;
 return true;
}

/** Whether a Task is found by the search box (#2941; the Engine's own page: filterTask, dist/index.js:820-826): the words, in
 * any case, are part of the seven fields that page reads, its id, its title, its description, its result, its latest Run's
 * summary, its assignee and its tenant. In gtmworks's words the assignee is the Agent, by the name the reader sees, and the
 * tenant is the Business line, by its name and its slug (the Engine's own tenant); Whole Company has no tenant, as there.
 * No words find every Task. */
export function matchesSearch(card:SearchCard,query:string):boolean {
 const words=query.trim().toLowerCase();
 if(!words) return true;
 const line=card.line?.kind==='line'?`${card.line.name} ${card.line.slug}`:card.line?.kind==='other'?card.line.name:'';
 return `${card.id} ${card.title} ${card.description??''} ${card.result??''} ${card.summary??''} ${card.agent?.name??''} ${line}`.toLowerCase().includes(words);
}

const NoOne=({size}:{size:number})=><span className="cw-noone" style={{'--av':`${size}px`} as CSSProperties} aria-hidden="true"/>;
// An item is a radio of the menu's own value, chosen through the menu's onChoose, unless it carries its own `act`: then
// it says whether it is checked itself (a radio of another group, or a checkbox) or is a plain action.
type Choice={value:string,label:ReactNode,lead?:ReactNode,checked?:boolean,role?:'menuitemcheckbox'|'menuitem',act?:()=>void};
type Item=Choice|{heading:string}|'sep';
const itemRoles='[role="menuitemradio"],[role="menuitemcheckbox"],[role="menuitem"]';
const moves:Record<string,(index:number,count:number)=>number>={ArrowDown:(i,n)=>(i+1)%n,ArrowUp:(i,n)=>(i-1+n)%n,Home:()=>0,End:(_,n)=>n-1};

function MenuItem({item,checked,choose}:{item:Choice,checked:boolean,choose:(item:Choice)=>void}) {
 const role=item.role??'menuitemradio';
 return <button type="button" className="menu__item" role={role} aria-checked={role==='menuitem'?undefined:checked} onClick={()=>choose(item)}>
  {item.lead}<span className="menu__t">{item.label}</span>{role!=='menuitem'&&checked&&<ShellIcon name="check"/>}</button>;
}

function FilterMenu({id,label,value,shownValue,icon,items,onChoose=()=>{},className='',button:given}:{id:string,label:string,value:string,shownValue:ReactNode|null,icon:ReactNode,items:Item[],
 onChoose?:(value:string)=>void,className?:string,button?:RefObject<HTMLButtonElement|null>}) {
 const menuId=useId(); const [open,setOpen]=useState(false);
 const own=useRef<HTMLButtonElement>(null); const button=given??own; const menu=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  if(!open) return;
  (menu.current?.querySelector<HTMLElement>('[aria-checked="true"]')??menu.current?.querySelector<HTMLElement>(itemRoles))?.focus();
  const outside=(event:PointerEvent)=>{ if(!menu.current?.contains(event.target as Node)&&!button.current?.contains(event.target as Node)) setOpen(false); };
  document.addEventListener('pointerdown',outside);
  return ()=>document.removeEventListener('pointerdown',outside);
 },[open,button]);
 const choose=(item:Choice)=>{ setOpen(false); button.current?.focus(); if(item.act) item.act(); else onChoose(item.value); };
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
    :<MenuItem key={`${index}:${item.value}`} item={item} checked={item.checked??item.value===value} choose={choose}/>)}
  </div>}
 </span>;
}

// The Assignee and Business line choices both menus offer, made from the Tasks the reader sees.
function useFilterItems(cards:FilterCard[],lines:{slug:string,name:string}[],filter:BoardFilter) {
 const {t}=useI18n();
 const words=useLineWords();
 const byName=(a:{name:string},b:{name:string})=>a.name.localeCompare(b.name);
 const agents=[...new Map(cards.flatMap(card=>card.agent?[[card.agent.id,card.agent] as const]:[])).values()].sort(byName);
 const lineValues=lineChoices(lines,cards);
 const who=filter.who;
 const whoName=who==='none'?t('boardFilterNoOne'):who.startsWith('agent:')?agents.find(agent=>`agent:${agent.id}`===who)?.name??'':'';
 const whoFace=who.startsWith('agent:')?<AgentFace agent={who.slice(6)} size={20}/>:who==='none'?<NoOne size={20}/>:<ShellIcon name="user"/>;
 const whoItems:Item[]=[{value:'all',label:t('boardFilterEveryone')},{value:'none',label:t('boardFilterNoOne'),lead:<NoOne size={22}/>},
  ...agents.length?['sep' as const,{heading:t('ncAgents')},...agents.map(agent=>({value:`agent:${agent.id}`,label:<bdi>{agent.name}</bdi>,lead:<AgentFace agent={agent.id} size={22}/>}))]:[]];
 const lineItems:Item[]=[{value:'all',label:t('allBusinessLines')},...lineValues.map(({key,line})=>({value:key,
  label:<CardLineName line={line} icon={false}/>,lead:<ShellIcon name="folder"/>}))];
 const chosenLine=lineValues.find(choice=>choice.key===filter.line);
 const filtered=filter.who!=='all'||filter.line!=='all';
 return {words,who,whoName,whoFace,whoItems,lineItems,lineValues,chosenLine,filtered};
}

// `cleared` says nothing is on: no filter, no search words, no archived list. "Clear filters" puts all of it back, as the
// Engine's own page does (search, line, Agent and archived), and shows while any is on.
export function BoardFilters({cards,lines,filter,onFilter,onClear,cleared}:{cards:FilterCard[],lines:{slug:string,name:string}[],filter:BoardFilter,onFilter:(next:BoardFilter)=>void,onClear:()=>void,cleared:boolean}) {
 const {t}=useI18n();
 const {words,who,whoName,whoFace,whoItems,lineItems,lineValues,chosenLine}=useFilterItems(cards,lines,filter);
 return <Fragment>
  <FilterMenu id="bf-who" label={t('ncAssignee')} value={who} shownValue={whoName||null} icon={whoFace} items={whoItems} onChoose={value=>onFilter({...filter,who:value})}/>
  {lineValues.length>0&&<FilterMenu id="bf-line" label={t('businessLine')} value={chosenLine?filter.line:'all'} shownValue={chosenLine?words(chosenLine.line):null} icon={<ShellIcon name="folder"/>}
   items={lineItems} onChoose={value=>onFilter({...filter,line:value})}/>}
  {!cleared&&<button type="button" className="ib" aria-label={t('boardClearFilters')} title={t('boardClearFilters')} onClick={onClear}><ShellIcon name="x"/></button>}
 </Fragment>;
}

/** On a phone the board's tools are one row (#1780; design-reference-card: #bf-all, popHTML 'bf-all'): the Agent and
    Business line filters, Archived, "Lanes by profile", Refresh and, for a Member who may write,
    "Nudge dispatcher" are one Filter menu, which counts what is on. While the archived Tasks are shown, it offers only
    Archived, as the board's own tools do. */
export function BoardFilterMenu({cards,lines,filter,onFilter,archived,lanes,refresh,nudge,onClear,cleared,button}:{cards:FilterCard[],lines:{slug:string,name:string}[],filter:BoardFilter,onFilter:(next:BoardFilter)=>void,
 archived:{on:boolean,count:number|null,toggle:()=>void},lanes:{on:boolean,toggle:()=>void},refresh:()=>void,nudge?:()=>void,onClear:()=>void,cleared:boolean,button?:RefObject<HTMLButtonElement|null>}) {
 const {t}=useI18n();
 const {who,whoItems,lineItems,lineValues,chosenLine}=useFilterItems(cards,lines,filter);
 const line=chosenLine?filter.line:'all';
 const activeCount=archived.on?1:(who!=='all'?1:0)+(line!=='all'?1:0);
 // Each choice of a group sets that group's part of the filter.
 const group=(list:Item[],value:string,set:(value:string)=>BoardFilter):Item[]=>list.map(item=>typeof item==='object'&&'value' in item?{...item,checked:item.value===value,act:()=>onFilter(set(item.value))}:item);
 const items:Item[]=[
  ...archived.on?[]:[{heading:t('ncAssignee')},...group(whoItems,who,value=>({...filter,who:value})),
   ...lineValues.length?['sep' as const,{heading:t('businessLine')},...group(lineItems,line,value=>({...filter,line:value}))]:[],'sep' as const],
  {value:'archived',role:'menuitemcheckbox',checked:archived.on,act:archived.toggle,lead:<ShellIcon name="archive"/>,label:archived.count==null?t('boardArchived'):t('boardArchivedCount',archived.count)},
  ...archived.on?[]:[{value:'lanes',role:'menuitemcheckbox' as const,checked:lanes.on,act:lanes.toggle,lead:<ShellIcon name="board"/>,label:t('boardLanes')}],
  'sep' as const,{value:'refresh',role:'menuitem' as const,act:refresh,lead:<ShellIcon name="regen"/>,label:t('boardRefresh')},
  ...nudge?[{value:'nudge',role:'menuitem' as const,act:nudge,lead:<ShellIcon name="bolt"/>,label:t('boardNudge')}]:[],
  ...!cleared?['sep' as const,{value:'clear',role:'menuitem' as const,act:onClear,lead:<ShellIcon name="x"/>,label:t('boardClearFilters')}]:[]];
 return <FilterMenu id="bf-all" className="bt-filter" button={button} label={t('boardFilter')} value={activeCount?'on':'all'} shownValue={activeCount?<span className="num">{activeCount}</span>:null} icon={<ShellIcon name="filter"/>} items={items}/>;
}
