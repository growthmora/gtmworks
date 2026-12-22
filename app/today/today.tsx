'use client';
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import Link from '@/lib/link';
import { ShellIcon } from '@/components/shell-icon';
import { useEveryBoardCards, useWaitingCards } from '@/app/board-read';
import { better, figure, isMoney, measures, saysOf, windowOf } from '@/lib/results/figures.mjs';
import { instantOf, isLate, placeIn, postName } from '@/lib/studio/posts.mjs';
import { deckOf, greeting, nextOut, weekAhead, type Row } from '@/lib/today.mjs';
import type { Results } from '../results/numbers';
import { Spark } from '../results/chart';
import { figureText, number, w as resultWord, channelName, type Word as ResultWord } from '../results/words';
import { Preview, Thumb } from '../studio/previews';
import { StatusMark } from '../studio/marks';
import { newPost, usePosts, useZone, type Held, type Post } from '../studio/store';
import { useNow, useOpenPost, type Studio } from '../studio/studio';
import { away, clock, Deck } from './deck';
import { locale, w, wn } from './words';

// Today (lab): the page the app opens on. In one screen: what needs the reader, drawn whole and decided here; what goes out
// in the next seven days and which of them are empty; what the numbers say; and, under them, what Home always showed: the
// Agents with the Task each works now, the Tasks that are stopped, the newest ones and the reader's own Role (`children`).
const Editor=dynamic(()=>import('../studio/editor').then(one=>one.Editor));

export function TodayPage({studio:given,person,now:drawn,first,rows,results,children}:{studio:Omit<Studio,'zone'>,person:string,now:string,first:{stamp:string,posts:Post[]|null}|null,rows:Row[],results:Results|null,children:ReactNode}) {
 const zone=useZone(given.kit.rhythm.zone), studio=useMemo<Studio>(()=>({...given,zone}),[given,zone]); const {company,kit,canWrite}=studio;
 const {posts}=usePosts(company,first), now=useNow(drawn), {open,show}=useOpenPost();
 const every=useEveryBoardCards(company), tasks=useWaitingCards(company);
 const live=posts.filter(post=>!post.archived), week=weekAhead(live,kit.rhythm,now,zone), waiting=deckOf({posts:live,tasks:tasks??[],rows,reader:studio,now}).length;
 const make=(day:string|null)=>show(newPost(company,{channels:kit.rhythm.channels.slice(0,2)},day?instantOf(day,kit.rhythm.times[0],zone):null,true));
 const made=useRef(make); useEffect(()=>{ made.current=make; });
 useEffect(()=>{ if(!canWrite) return; const key=(event:KeyboardEvent)=>{ if(event.code!=='KeyN'||event.metaKey||event.ctrlKey||event.altKey||event.shiftKey||document.querySelector('dialog[open]')||(event.target as HTMLElement).closest?.('input,textarea,select,[contenteditable]')) return; event.preventDefault(); event.stopImmediatePropagation(); made.current(null); }; document.addEventListener('keydown',key,true); return ()=>document.removeEventListener('keydown',key,true); },[canWrite]);
 const today=placeIn(now,zone).day, outToday=week[0].posts.filter(({post})=>!['published','idea'].includes(post.status)&&!isLate(post,now)).length;
 const leads=results?.rows.length?figure(results.rows,windowOf(results.rows,today,30),'leads').change:null;
 const editing=open?posts.find(post=>post.id===open):undefined, called=person.trim().split(/\s+/)[0];
 return <main className="st td home-dashboard">
  <header className="td-head"><div><p className="td-day">{new Intl.DateTimeFormat(locale,{weekday:'long',day:'numeric',month:'long',timeZone:zone}).format(new Date(now))}</p>
    <h1><bdi>{w(greeting(now,zone),called)}</bdi></h1>
    <p className="td-brief">{(tasks!==undefined||waiting>0)&&<>{wn('briefWait',waiting)} </>}{wn('briefOut',outToday)}{leads!==null&&Math.abs(leads)>=.03&&<> {w(leads>0?'briefUp':'briefDown',number(Math.abs(leads)*100))}</>}</p></div>
   {canWrite&&<button type="button" className="st-btn st-btn--primary" onClick={()=>make(null)}><ShellIcon name="plus"/>{w('newPost')}</button>}</header>
  <div className="td-top">
   <Deck studio={studio} posts={live} tasks={tasks} rows={rows} now={now} tasksFailed={every.state==='failed'&&tasks===undefined} reread={every.reread} onOpen={show} onMake={make} clear={<Clear studio={studio} posts={live} now={now} onOpen={show}/>}/>
   <Week week={week} studio={studio} today={today} now={now} onOpen={show} onMake={make}/>
  </div>
  <Figures results={results} today={today} studio={studio}/>
  {children}
  {editing&&<Editor key={editing.id} post={editing} studio={studio} onClose={()=>show(null)} onOpen={show}/>}
 </main>;
}

/** Nothing waits: what goes out next, as people will see it. */
function Clear({studio,posts,now,onOpen}:{studio:Studio,posts:Held[],now:number,onOpen:(id:string)=>void}) {
 const {kit,company,name,handle,slug,zone}=studio, next=nextOut(posts,now);
 return <article className="td-card td-card--clear">{next&&<div className="td-stage"><div className="td-stage__in"><Preview channel={next.content.channels[0]??'instagram'} content={next.content} kit={kit} company={company} name={name} handle={handle}/></div></div>}
  <div className="td-side"><span className="td-clear" aria-hidden="true"><ShellIcon name="passed"/></span><h3>{w('clearTitle')}</h3>
   {next?<><p className="muted">{w('clearNext',away(next.at!,now))}</p><p dir="auto"><b>{postName(next.content)||w('untitled')}</b></p><p className="muted">{clock(next.at!,zone)}</p></>:<p className="muted">{w('clearNone')}</p>}
   <div className="td-acts">{next&&<button type="button" data-open className="st-btn st-btn--lg" onClick={()=>onOpen(next.id)}>{w('open')}</button>}<Link className="st-btn st-btn--lg st-btn--quiet" href={`/c/${slug}/studio${next||!studio.canWrite?'':'?plan=1'}`}>{w(next||!studio.canWrite?'clearStudio':'clearPlan')}</Link></div></div></article>;
}

function Week({week,studio,today,now,onOpen,onMake}:{week:ReturnType<typeof weekAhead>,studio:Studio,today:string,now:number,onOpen:(id:string)=>void,onMake:(day:string)=>void}) {
 const {kit,company,name,slug,canWrite}=studio, empty=!week.some(one=>one.posts.length), say=(day:string,options:Intl.DateTimeFormatOptions)=>new Intl.DateTimeFormat(locale,{...options,timeZone:'UTC'}).format(new Date(`${day}T00:00:00Z`));
 return <section className="st-card td-week" aria-labelledby="td-week"><div className="st-card__h"><h2 id="td-week">{w('week')}</h2><Link className="st-btn st-btn--quiet td-end" href={`/c/${slug}/studio`}>{w('weekOpen')}</Link></div>
  <ol>{week.map(({day,posts,gap},at)=><li key={day} data-today={day===today||undefined} data-gap={gap&&!empty||undefined}><span className="td-date"><b className="num">{say(day,{day:'numeric'})}</b><small>{at===0?w('weekToday'):say(day,{weekday:'short'})}</small></span>
   <div>{posts.slice(0,3).map(({post,time})=>{ const held=post as Held; return <button key={post.id} type="button" className="td-out" onClick={()=>onOpen(post.id)}><span className="td-out__t"><Thumb content={held.content} kit={kit} company={company} name={name}/></span><span className="td-out__n"><span dir="auto">{postName(held.content)||w('untitled')}</span><small><span className="num">{time}</span><StatusMark status={held.status} late={isLate(held,now)}/></small></span></button>; })}
    {posts.length>3&&<Link className="td-out__m" href={`/c/${slug}/studio`}>{w('weekMore',posts.length-3)}</Link>}
    {!posts.length&&<span className="td-none">{w(gap?'weekGap':'weekRest')}{canWrite&&<button type="button" className="st-btn st-btn--quiet st-btn--icon" aria-label={w('weekAdd',say(day,{weekday:'long',day:'numeric',month:'long'}))} onClick={()=>onMake(day)}><ShellIcon name="plus"/></button>}</span>}</div></li>)}</ol>
  {empty&&canWrite&&<Link className="st-btn td-plan" href={`/c/${slug}/studio?plan=1`}><ShellIcon name="spark"/>{w('weekPlan')}</Link>}</section>;
}

function Figures({results,today,studio}:{results:Results|null,today:string,studio:Studio}) {
 const href=`/c/${studio.slug}/numbers`, rows=results?.rows??[], span=windowOf(rows,today,30);
 if(!rows.length) return <section className="st-card td-nonum"><ShellIcon name="chart"/><p><b>{w('numbersNoneTitle')}</b> <span className="muted">{w('numbersNone')}</span></p><Link className="st-btn" href={href}>{w(studio.canWrite?'numbersAdd':'numbersOpen')}</Link></section>;
 const {currency,goals}=results!, [said]=saysOf(rows,span,goals,today,1), spelled=(value:string|number)=>typeof value==='string'&&value.startsWith('¤')?figureText(Number(value.slice(1)),'costPerLead',currency):typeof value==='number'?number(value):value;
 return <section className="st-card td-nums" aria-labelledby="td-nums"><div className="st-card__h"><h2 id="td-nums">{w('numbers')}</h2>{said&&<span className="td-says" data-tone={said.tone}><ShellIcon name={said.tone==='good'?'passed':said.tone==='bad'?'alert':'bulb'}/><bdi>{resultWord(`says_${said.key}` as ResultWord,...said.values.map(spelled)).replace('{c}',channelName(said.channel??''))}</bdi></span>}<Link className="st-btn st-btn--quiet td-end" href={href}>{w('numbersOpen')}</Link></div>
  <dl>{measures.map(one=>{ const {value,change}=figure(rows,span,one), tone=change===null||Math.abs(change)<.005||!better[one]?undefined:Math.sign(change)===better[one]?'good':'bad';
   return <div key={one}><dt>{resultWord(`measure_${one}`)}</dt><dd><b className="num">{value===null?'—':<>{isMoney(one)&&currency&&<small>{currency}</small>}{figureText(value,one,'')}</>}</b>{change!==null&&Math.abs(change)>=.005&&<span className="num" data-tone={tone}><ShellIcon name={change>0?'up':'arrowDown'}/>{number(Math.abs(change)*100)}%</span>}<Spark rows={rows} window={span} measure={one}/></dd></div>; })}</dl></section>;
}
