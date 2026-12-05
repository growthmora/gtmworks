'use client';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { localeFor } from '@/lib/i18n.mjs';
import { ShellIcon } from '@/components/shell-icon';
import { AgentFace } from '@/components/agent-face';
import { conversationSorts, conversationStatuses, type ConversationSort, type ConversationStatus, type ConversationView } from '@/lib/conversation-filter.mjs';

// The Conversations list's Filter and order (#1495, B82; design-reference-conversation/7-conversations-list.html: .ltool,
// .lpop--filter, .lpop--sort, .lchips, .lempty). Filter opens a panel under its button: Status (Running, Waiting on you,
// Idle) and Agent, each choice with how many Conversations of the list shown it holds; every tick changes the list at
// once, and the foot keeps "2 of 11 shown". The order button names the order in use and opens Updated, Created and Tokens
// used. Under the toolbar each filter on is a chip with ×, then the count and Clear filters; a filter that shows nothing
// names it and offers each way out that shows something. Escape closes a panel or a menu back to its button, a press
// outside closes it, and the arrow keys move through it.
export type ListFilters={statuses:ConversationStatus[],agents:string[]};
export const noFilters:ListFilters={statuses:[],agents:[]};
type Counts=Pick<ConversationView<unknown>,'shown'|'total'|'choices'|'without'>;

export const statusWords={running:'conversationsStatusRunning',waiting:'conversationsStatusWaiting',idle:'conversationsStatusIdle'} as const;
const sortWords={updated:['conversationsSortUpdated','conversationsSortUpdatedNote'],created:['conversationsSortCreated','conversationsSortCreatedNote'],
 tokens:['conversationsSortTokens','conversationsSortTokensNote']} as const;
const moves:Record<string,(index:number,count:number)=>number>={ArrowDown:(i,n)=>(i+1)%n,ArrowUp:(i,n)=>(i-1+n)%n,Home:()=>0,End:(_,n)=>n-1};

export const filtersOn=(filters:ListFilters)=>filters.statuses.length+filters.agents.length;
// A number in the reader's own figures.
export function useNumber() { const {language}=useI18n(); return (value:number)=>new Intl.NumberFormat(localeFor(language)).format(value); }

// A pop-up under its button: open with the keyboard on its first choice (or the one chosen), closed by Escape back to the
// button, by a press outside both, and a menu by Tab (a panel keeps Tab for its own choices and its foot).
function usePopup(items:string,menu:boolean) {
 const [open,setOpen]=useState(false); const id=useId();
 const button=useRef<HTMLButtonElement>(null); const box=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  if(!open) return;
  const all=[...box.current?.querySelectorAll<HTMLElement>(items)??[]];
  (all.find(item=>item.getAttribute('aria-checked')==='true'&&item.getAttribute('role')==='menuitemradio')??all[0])?.focus();
  const outside=(event:PointerEvent)=>{ if(!box.current?.contains(event.target as Node)&&!button.current?.contains(event.target as Node)) setOpen(false); };
  document.addEventListener('pointerdown',outside);
  return ()=>document.removeEventListener('pointerdown',outside);
 },[open,items]);
 const close=()=>{ setOpen(false); button.current?.focus(); };
 const keys=(event:KeyboardEvent<HTMLDivElement>)=>{
  if(event.key==='Escape') { event.preventDefault(); event.stopPropagation(); close(); return; }
  if(event.key==='Tab'&&menu) { setOpen(false); return; }
  const move=moves[event.key]; if(!move) return;
  event.preventDefault();
  const list=[...event.currentTarget.querySelectorAll<HTMLElement>(items)];
  list[move(list.indexOf(event.target as HTMLElement),list.length)]?.focus();
 };
 return {open,setOpen,id,button,box,close,keys};
}

export function ListFilter({filters,counts,onChange}:{filters:ListFilters,counts:Counts|null,onChange:(next:ListFilters)=>void}) {
 const {t}=useI18n(); const number=useNumber();
 const pop=usePopup('[role="checkbox"]',false); const {button,box}=pop;
 const n=filtersOn(filters);
 const toggle=<K extends keyof ListFilters>(kind:K,value:ListFilters[K][number])=>{
  const was=filters[kind] as string[];
  onChange({...filters,[kind]:was.includes(value)?was.filter(each=>each!==value):[...was,value]});
 };
 const option=(key:string,on:boolean,label:ReactNode,count:number,run:()=>void,lead?:ReactNode)=><button key={key} type="button" className="fopt" role="checkbox" aria-checked={on} onClick={run}>
  <span className="sel-box" aria-hidden="true"><span>{on&&<ShellIcon name="check"/>}</span></span>{lead}<span className="fopt__t od-truncate">{label}</span><span className="fopt__n num">{number(count)}</span>
 </button>;
 return <span className="lpick">
  <button ref={button} type="button" className={`ltool${n?' is-on':''}`} aria-label={t('conversationsFilterNamed')} title={t('conversationsFilterNamed')}
   aria-haspopup="dialog" aria-expanded={pop.open} aria-controls={pop.open?pop.id:undefined} onClick={()=>pop.setOpen(!pop.open)}>
   <ShellIcon name="filter"/><span aria-hidden="true">{t('conversationsFilter')}</span>
   {n>0&&<><span className="ltool__n num" aria-hidden="true">{number(n)}</span><span className="sr-only">{t('conversationsFiltersOn',number(n))}</span></>}
  </button>
  {pop.open&&<div ref={box} className="lpop lpop--filter" id={pop.id} role="dialog" aria-label={t('conversationsFilterNamed')} onKeyDown={pop.keys}>
   <div className="fsec" role="group" aria-labelledby={`${pop.id}-s`}><p className="fsec__t" id={`${pop.id}-s`}>{t('conversationsStatus')}</p>
    {conversationStatuses.map(status=>option(status,filters.statuses.includes(status),t(statusWords[status]),counts?.choices.status[status]??0,()=>toggle('statuses',status)))}</div>
   {!!counts?.choices.agents.length&&<div className="fsec" role="group" aria-labelledby={`${pop.id}-a`}><p className="fsec__t" id={`${pop.id}-a`}>{t('conversationsAgent')}</p>
    {counts.choices.agents.map(agent=>option(agent.id,filters.agents.includes(agent.id),<bdi>{agent.name}</bdi>,agent.count,()=>toggle('agents',agent.id),
     <span className="fopt__face" aria-hidden="true"><AgentFace agent={agent.id} name={agent.name} size={20}/></span>))}</div>}
   <div className="lpop__foot">
    {counts&&<span className="lpop__n num" role="status">{t('conversationsShownOf',number(counts.shown),number(counts.total))}</span>}<span className="od-fill"/>
    {n>0&&<button type="button" className="link-btn" onClick={()=>onChange(noFilters)}>{t('boardClearFilters')}</button>}
   </div>
  </div>}
 </span>;
}

export function ListSort({sort,onChange}:{sort:ConversationSort,onChange:(next:ConversationSort)=>void}) {
 const {t}=useI18n();
 const pop=usePopup('[role="menuitemradio"]',true); const {button,box}=pop;
 const name=t(sortWords[sort][0]);
 return <span className="lpick">
  <button ref={button} type="button" className="ltool" aria-label={t('conversationsSortNamed',name)} title={t('conversationsSort')}
   aria-haspopup="menu" aria-expanded={pop.open} aria-controls={pop.open?pop.id:undefined} onClick={()=>pop.setOpen(!pop.open)}>
   <ShellIcon name="sort"/><span aria-hidden="true">{name}</span><ShellIcon name="chevronDown"/>
  </button>
  {pop.open&&<div ref={box} className="menu lpop lpop--sort" id={pop.id} role="menu" aria-label={t('conversationsSort')} onKeyDown={pop.keys}>
   <p className="lpop__t" aria-hidden="true">{t('conversationsSortBy')}</p>
   {conversationSorts.map(each=><button key={each} type="button" className="menu__item" role="menuitemradio" aria-checked={each===sort} onClick={()=>{ pop.close(); if(each!==sort) onChange(each); }}>
    <span className="menu__t"><span>{t(sortWords[each][0])}</span><span className="menu__d">{t(sortWords[each][1])}</span></span>{each===sort&&<ShellIcon name="check"/>}
   </button>)}
  </div>}
 </span>;
}

// The name a chip and a way out give a filter that is on.
function useFilterName(counts:Counts|null) {
 const {t}=useI18n();
 return (kind:keyof ListFilters,value:string)=>kind==='statuses'?t(statusWords[value as ConversationStatus]):counts?.choices.agents.find(agent=>agent.id===value)?.name??value;
}
const each=(filters:ListFilters)=>[...filters.statuses.map(value=>['statuses',value] as const),...filters.agents.map(value=>['agents',value] as const)];
const without=(filters:ListFilters,kind:keyof ListFilters,value:string):ListFilters=>({...filters,[kind]:(filters[kind] as string[]).filter(each=>each!==value)});

export function FilterChips({filters,counts,onChange}:{filters:ListFilters,counts:Counts|null,onChange:(next:ListFilters)=>void}) {
 const {t}=useI18n(); const named=useFilterName(counts); const number=useNumber();
 if(!filtersOn(filters)) return null;
 return <div className="lchips">
  {each(filters).map(([kind,value])=>{ const name=named(kind,value); return <button key={`${kind}-${value}`} type="button" className="lchip" aria-label={t('conversationsRemoveFilter',name)} title={t('conversationsRemoveFilter',name)} onClick={()=>onChange(without(filters,kind,value))}>
   {kind==='agents'&&<AgentFace agent={value} name={name} size={16}/>}<bdi>{name}</bdi><ShellIcon name="x"/></button>; })}
  {counts&&<span className="lchips__n num" role="status">{t('conversationsShownOf',number(counts.shown),number(counts.total))}</span>}
  <button type="button" className="link-btn" onClick={()=>onChange(noFilters)}>{t('boardClearFilters')}</button>
 </div>;
}

// The empty result of a filter: what was looked for ("Running or Waiting on you and Juno": the choices of one kind add up,
// the kinds narrow each other), and one way out per filter that would show something.
export function FilterEmpty({filters,counts,onChange}:{filters:ListFilters,counts:Counts|null,onChange:(next:ListFilters)=>void}) {
 const {t,language}=useI18n(); const named=useFilterName(counts); const number=useNumber();
 const locale=localeFor(language);
 const kinds=(['statuses','agents'] as const).filter(kind=>filters[kind].length)
  .map(kind=>new Intl.ListFormat(locale,{type:'disjunction'}).format(filters[kind].map(value=>named(kind,value))));
 const lookedFor=new Intl.ListFormat(locale,{type:'conjunction'}).format(kinds);
 const shownWithout=(kind:keyof ListFilters,value:string)=>(kind==='statuses'?counts?.without.status[value as ConversationStatus]:counts?.without.agents[value])??0;
 return <div className="lempty" role="status">
  <span className="lempty__ic" aria-hidden="true"><ShellIcon name="filter"/></span>
  <p className="lempty__t">{t('conversationsFilterNoMatch',lookedFor)}</p>
  <div className="lempty__acts">
   {each(filters).filter(([kind,value])=>shownWithout(kind,value)>0).map(([kind,value])=><button key={`${kind}-${value}`} type="button" className="btn btn--secondary btn--sm" onClick={()=>onChange(without(filters,kind,value))}>
    {t('conversationsRemoveShowing',named(kind,value),number(shownWithout(kind,value)))}</button>)}
   <button type="button" className="btn btn--secondary btn--sm" onClick={()=>onChange(noFilters)}>{t('boardClearFilters')}</button>
  </div>
 </div>;
}
