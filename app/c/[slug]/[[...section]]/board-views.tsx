'use client';
import { useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import Link from '@/lib/link';
import { AuthoredTitle } from '@/lib/authored-title';
import { AgentFace } from '@/components/agent-face';
import { TaskList, TaskListRow } from '@/components/paperclip/TaskList';
import { columnText } from '@/lib/board-columns.mjs';
import { calendarMonth, filterCards, lineChoices, sortCards, viewChoices } from '@/lib/board-views.mjs';
import { CardLineName, useLineWords } from '@/app/card-line';
import { workDate } from '@/lib/work-date.mjs';
import { boardQuery, useBoard, type Board, type BoardCard } from '@/app/board-read';
import { ShellIcon } from '@/components/shell-icon';
import '@/app/board.css';

// The list and the calendar (spec #831, #845): the same Cards as the board, read from the same answer (/api/board,
// useBoard) and never from a table of gtmworks's own. The list sorts and filters what the board read returned, by
// Assignee, status (the board's column) and Business line (#1158: every line, Whole Company and each name that is not a
// line a Card carries); the calendar filters by line too, places a Card on its publishing date, and lists every Card with
// none beside it. A Company with no line has no line filter and no line column. An archived Card is on no board, so in neither view.
//
// Both draw their frame (the head, the filters, the empty table or the month's grid) before the board answers, and keep
// its last good read, shared with the board in this browser's memory, while it reads again and when it does not answer.
// A Contributor and above change a Card's publishing date in place through the board's own route; the answer is the
// board as it now reads, so the Card moves with no reload of the frame.

type View='list'|'calendar';
type SortKey=''|'title'|'column'|'assignee'|'line'|'publishOn';
const thisMonth=()=>new Date().toISOString().slice(0,7);
const monthName=(month:string,locale:string)=>new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7))-1,1)).toLocaleDateString(locale,{month:'long',year:'numeric',timeZone:'UTC'});
const daysIn=(month:string)=>new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7)),0)).getUTCDate();
const firstWeekday=(month:string)=>new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7))-1,1)).getUTCDay();
const weekdays=['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];

/** A Card's publishing date, changed in place: sent when the field is left or Enter is pressed, put back with Escape. */
function DateField({card,label,save}:{card:BoardCard,label:string,save:(card:BoardCard,day:string)=>Promise<void>}) {
 const [draft,setDraft]=useState<string|null>(null); const sending=useRef<string|null>(null);
 const commit=()=>{
  if(draft===null||sending.current===draft) return;
  if(draft===(card.publishOn??'')) { setDraft(null); return; }
  sending.current=draft;
  void save(card,draft).finally(()=>{ sending.current=null; setDraft(null); });
 };
 return <input type="date" className="view-date" aria-label={label} value={draft??card.publishOn??''} onChange={e=>setDraft(e.target.value)} onBlur={commit}
  onKeyDown={e=>{ if(e.key==='Enter') { e.preventDefault(); commit(); } else if(e.key==='Escape'&&draft!==null) { e.preventDefault(); setDraft(null); } }}/>;
}

export default function BoardViews({company,slug,view,writer}:{company:string,slug:string,view:View,writer:boolean}) {
 const {t,language,locale}=useI18n();
 const read=useBoard(company);
 const hydrated=useSyncExternalStore(()=>()=>{},()=>true,()=>false);
 const [assignee,setAssignee]=useState(''); const [column,setColumn]=useState(''); const [chosenLine,setLine]=useState(''); const [listMonth,setListMonth]=useState('');
 const [month,setMonth]=useState(thisMonth);
 const [sort,setSort]=useState<{key:SortKey,direction:'ascending'|'descending'}>({key:'',direction:'ascending'});
 const [dateFailed,setDateFailed]=useState(false);
 const cards=read.board?.cards??null; const workflow={columns:read.board?.columns??[],manual:read.board?.manual??{},archived:'archived'};
 const lineWords=useLineWords();
 const lineValues=lineChoices(read.board?.lines??[],cards??[]);
 // A line value no longer offered (a name that is not a line, whose last Card left) filters nothing.
 const line=lineValues.some(choice=>choice.key===chosenLine)?chosenLine:'';
 const base=`/c/${slug}/work`;
 const cardHref=(card:BoardCard)=>`${base}/kanban?card=${encodeURIComponent(card.id)}`;
 const columnName=(name:string)=>columnText(workflow,name,t,language==='ar');
 const save=async(card:BoardCard,day:string)=>{
  setDateFailed(false);
  const response=await fetch(`/api/board/cards?${boardQuery(company)}`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,card:card.id,publishOn:day})}).catch(()=>null);
  const body=await response?.json().catch(()=>null) as {cards?:unknown,main?:Board['main'],lines?:Board['lines'],columns?:Board['columns'],manual?:Board['manual']}|null;
  if(response?.ok&&body&&Array.isArray(body.cards)) read.accept({cards:body.cards as BoardCard[],main:body.main??null,...Array.isArray(body.lines)?{lines:body.lines}:{},
   ...Array.isArray(body.columns)?{columns:body.columns}:{},...body.manual&&typeof body.manual==='object'?{manual:body.manual}:{}});
  else setDateFailed(true);
 };
 const dateOf=(card:BoardCard)=>writer?<DateField card={card} label={t('viewDateOf',card.title)} save={save}/>:card.publishOn?<span className="num">{workDate(card.publishOn,language,{month:'short',year:'numeric'})}</span>:null;
 const who=(card:BoardCard)=>card.agent?<><span aria-hidden="true"><AgentFace agent={card.agent.id} size={20}/></span> <bdi>{card.agent.name}</bdi></>
  :card.person?<><span className="avatar" aria-hidden="true">{Array.from(card.person.name.trim())[0]||'?'}</span> <bdi>{card.person.name}</bdi></>:<span className="muted">{t('boardCardNoOne')}</span>;
 const choices=viewChoices(cards??[]);
 const select=(label:string,value:string,change:(value:string)=>void,options:ReactNode)=><label>{label}{' '}
  <select data-toolbar-control aria-label={label} disabled={!hydrated} value={value} onChange={e=>change(e.target.value)}>{options}</select></label>;
 const lineFilter=lineValues.length>0&&select(t('businessLine'),line,setLine,<><option value="">{t('allBusinessLines')}</option>{lineValues.map(choice=><option dir="auto" key={choice.key} value={choice.key}>{lineWords(choice.line)}</option>)}</>);
 const months=[...new Set((cards??[]).flatMap(card=>card.publishOn?[card.publishOn.slice(0,7)]:[]))].concat(listMonth?[listMonth]:[]);

 const views=<div className="work-toolbar" data-canonical-toolbar="work"><nav className="tabs segmented" aria-label={t('boardViews')}>{(['kanban','calendar','list'] as const).map(path=>
  <Link key={path} data-slot="button" data-active={path===view} aria-current={path===view?'page':undefined} className={`button ${path===view?'active':''}`} href={`${base}/${path}`}>{t(path==='kanban'?'board':path)}</Link>)}</nav></div>;
 const status=<>
  {read.state==='reading'&&!cards&&<p role="status" className="board-status">{t('boardReading')}</p>}
  {read.state==='failed'&&(cards?<p role="status" className="board-status">{t('boardRefreshFailed')}</p>:<p role="alert" className="work-error">{t('boardReadFailed')}</p>)}
  {dateFailed&&<p role="alert" className="work-error">{t('viewDateFailed')}</p>}
 </>;

 const sortable:[SortKey,string][]=[['title',t('title')],['column',t('viewStatus')],['assignee',t('ncAssignee')],...lineValues.length?[['line',t('businessLine')] as [SortKey,string]]:[],['publishOn',t('publishingDate')]];
 const shown=sortCards(filterCards(cards??[],{assignee,column,line,month:listMonth}),sort,workflow.columns.map(one=>one.key));
 const listFilters=<div className="work-filters" data-canonical-toolbar="work-filters">
   {select(t('month'),listMonth,setListMonth,<><option value="">{t('allMonths')}</option>{[...new Set(months)].sort().reverse().map(value=><option key={value} value={value}>{monthName(value,locale)}</option>)}</>)}
   {select(t('ncAssignee'),assignee,setAssignee,<><option value="">{t('boardAll')}</option>{choices.assignees.map(choice=><option dir="auto" key={choice.key} value={choice.key}>{choice.name}</option>)}<option value="none">{t('boardCardNoOne')}</option></>)}
   {select(t('viewStatus'),column,setColumn,<><option value="">{t('boardAll')}</option>{workflow.columns.map(one=><option key={one.key} value={one.key}>{columnName(one.key)}</option>)}</>)}
   {lineFilter}
  </div>;
 const list=<>
  {status}
  <TaskList emptyMessage={cards&&!shown.length?t('noCardsToDisplay'):undefined}>
   <thead><tr>{sortable.map(([key,label])=><th key={key} aria-sort={sort.key===key?sort.direction:undefined}>
    <button type="button" onClick={()=>setSort(now=>now.key===key?{key,direction:now.direction==='ascending'?'descending':'ascending'}:{key,direction:'ascending'})}>{label} ↕</button></th>)}</tr></thead>
   <tbody aria-busy={read.state==='reading'}>{shown.map(card=><TaskListRow key={card.id}>
    <td><AuthoredTitle href={cardHref(card)}>{card.title}</AuthoredTitle></td>
    <td>{columnName(card.column)}</td>
    <td>{who(card)}</td>
    {lineValues.length>0&&<td>{card.line&&<CardLineName line={card.line} icon={false}/>}</td>}
    <td>{dateOf(card)}</td>
   </TaskListRow>)}</tbody>
  </TaskList>
 </>;

 const {days,undated}=calendarMonth(filterCards(cards??[],{line}),month);
 const dated=[...days].sort(([a],[b])=>a-b).flatMap(([,found])=>found);
 const today=new Date().toISOString().slice(0,10);
 const dayLabel=(date:string)=>new Date(`${date}T00:00:00Z`).toLocaleDateString(locale,{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'});
 // Beside the grid, where the grid already links a dated Card, its row names it and holds its date.
 const sideRow=(card:BoardCard)=><li key={card.id} className="view-side__row">{card.publishOn?<AuthoredTitle as="span">{card.title}</AuthoredTitle>:<AuthoredTitle href={cardHref(card)}>{card.title}</AuthoredTitle>}{dateOf(card)}</li>;
 const calendarFilters=<div className="work-filters" data-canonical-toolbar="work-filters"><label>{t('month')}{' '}<input data-toolbar-control type="month" disabled={!hydrated} value={month} onChange={e=>setMonth(e.target.value||thisMonth())}/></label>
   {lineFilter}</div>;
 const calendar=<>
  {status}
  <div className="view-calendar">
   <div className="panel calendar-wrap" aria-busy={read.state==='reading'}>
    <h2 className="calendar-title">{monthName(month,locale)}</h2>
    {cards&&!days.size&&<p className="empty-column">{t('noCardsThisMonth')}</p>}
    <div className="calendar">
     {weekdays.map(day=><div className="day calendar-heading" key={day}>{t(day)}</div>)}
     {Array.from({length:firstWeekday(month)},(_,at)=><div className="day" key={`empty-${at}`}/>)}
     {Array.from({length:daysIn(month)},(_,at)=>{
      // A phone draws the month as these days alone: each that holds a Card, and today even with none (#1781).
      const date=`${month}-${String(at+1).padStart(2,'0')}`;
      const found=days.get(at+1)??[];
      const todayHere=date===today;
      return <div className={`day${found.length?' has-cards':''}${todayHere?' is-today':''}`} key={at}>
       <h3 className="day__head">{dayLabel(date)}{todayHere&&<> <span className="day__today">{t('today')}</span></>}</h3>
       <span className="day__n num">{at+1}</span>
       {found.map(card=><div className="day__card" key={card.id}>
        <AuthoredTitle href={cardHref(card)}>{card.title}</AuthoredTitle>
        <span className="day__meta"><span className="day__status">{columnName(card.column)}</span> <span aria-hidden="true">·</span> {who(card)}</span>
       </div>)}
      </div>;
     })}
    </div>
   </div>
   <aside className="view-side">
    {writer&&dated.length>0&&<section className="panel view-side__part" aria-labelledby="view-month"><h2 id="view-month" className="view-side__h">{t('viewThisMonth')}</h2><ul>{dated.map(sideRow)}</ul></section>}
    <section className="panel view-side__part" aria-labelledby="view-undated"><h2 id="view-undated" className="view-side__h">{t('viewUndated')}</h2>
     {undated.length?<ul>{undated.map(sideRow)}</ul>:cards&&<p className="muted">{t('viewUndatedNone')}</p>}</section>
   </aside>
  </div>
 </>;

 return <div className="work-root"><div className="board-view board-view--page">
  {/* The board's head (#1780): its name once, as the board's own heading says it (./board.tsx); the views open the one
      row of tools, then this view's filters, then New card at its end. */}
  <h1 className="board-h1">{t('kanbanBoard')}</h1>
  <div className="board-tools">{views}{view==='list'?listFilters:calendarFilters}
   {writer&&<Link className="btn btn--primary btn--sm bt-new" data-slot="button" data-toolbar-primary href={`${base}/new`} aria-label={t('newCard')} title={t('newCard')}><ShellIcon name="plus"/><span className="bt-new__t">{t('newCard')}</span></Link>}</div>
  <div className="board-body">{view==='list'?list:calendar}</div>
 </div></div>;
}
