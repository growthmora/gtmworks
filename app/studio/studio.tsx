'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from '@/lib/link';
import { ShellIcon } from '@/components/shell-icon';
import { instantOf, isLate, monthAfter, pillarBalance, placeIn } from '@/lib/studio/posts.mjs';
import { ChannelIcon } from './channel-icon';
import { Calendar } from './calendar';
import { Editor } from './editor';
import { Feed, Pipeline } from './boards';
import { PlanBar, usePlan } from './plan-bar';
import { newPost, usePosts, useZone, type Held, type Post } from './store';
import { locale, w, wn, type Word } from './words';

// The Studio's page (lab): what is shown (a month, a feed, a pipeline), what it is narrowed to, and the post that is open.
export type Studio={company:string,slug:string,name:string,handle:string,kit:import('@/lib/studio/brand.mjs').Kit,branded:boolean,me:string,role:string,manage:boolean,canWrite:boolean,people:{id:string,name:string}[],agents:{id:string,name:string,main:boolean}[],zone:string};
export type View='calendar'|'feed'|'pipeline'|'brand';

/** The post open over the page, in the address, so a link opens it and Back closes it. */
export function useOpenPost() {
 const query=useSearchParams(), open=query.get('post');
 const show=useCallback((id:string|null)=>{ const url=new URL(location.href); if(id) url.searchParams.set('post',id); else url.searchParams.delete('post'); if(id&&!new URL(location.href).searchParams.has('post')) history.pushState(null,'',url); else history.replaceState(null,'',url); },[]);
 return {open,show};
}
/** The time now, minute by minute, from the time the page was drawn. */
export function useNow(first:string) { const [now,setNow]=useState(()=>Date.parse(first)); useEffect(()=>{ const tick=()=>setNow(Date.now()); const soon=setTimeout(tick,0), every=setInterval(tick,60000); return ()=>{ clearTimeout(soon); clearInterval(every); }; },[]); return now; }

export function StudioPage({view,now:first,first:read,studio:given}:{view:View,now:string,first:{stamp:string,posts:Post[]|null}|null,studio:Omit<Studio,'zone'>}) {
 const zone=useZone(given.kit.rhythm.zone), studio=useMemo<Studio>(()=>({...given,zone}),[given,zone]);
 const {company,kit,canWrite,slug}=studio; const {posts,read:known,failed}=usePosts(company,read); const now=useNow(first), router=useRouter();
 const {open,show}=useOpenPost(); const today=placeIn(now,zone).day;
 const [month,setMonth]=useState(today.slice(0,7)), [channel,setChannel]=useState<string|null>(null), [pillar,setPillar]=useState<string|null>(null);
 const live=useMemo(()=>posts.filter(post=>!post.archived),[posts]);
 const shown=useMemo(()=>live.filter(post=>(!channel||post.content.channels.includes(channel))&&(!pillar||post.content.pillar===pillar)),[live,channel,pillar]);
 const inMonth=useMemo(()=>live.filter(post=>post.at&&placeIn(post.at,zone).day.startsWith(month)),[live,month,zone]);
 const plan=usePlan(studio,live,month,now); const {ghosts}=plan;
 // Come from Today to plan (?plan=1): the ideas are there as the page is, and the address says it once.
 const planned=useRef(plan.start); useEffect(()=>{ planned.current=plan.start; });
 useEffect(()=>{ const url=new URL(location.href); if(!canWrite||!known||!url.searchParams.has('plan')) return; const soon=setTimeout(()=>{ url.searchParams.delete('plan'); history.replaceState(null,'',url); planned.current(); },0); return ()=>clearTimeout(soon); },[canWrite,known]);
 const balanced=useMemo(()=>ghosts.length?[...inMonth,...ghosts]:inMonth,[inMonth,ghosts]), drawn=useMemo(()=>ghosts.length?[...shown,...ghosts.filter(post=>!pillar||post.content.pillar===pillar)]:shown,[shown,ghosts,pillar]);
 const editing=open?posts.find(post=>post.id===open):undefined;
 const make=useCallback((day:string|null,more:object={})=>show(newPost(company,{channels:channel?[channel]:kit.rhythm.channels.slice(0,2),pillar:pillar??'',...more},day?instantOf(day,kit.rhythm.times[0],zone):null,true)),[company,channel,pillar,kit,zone,show]);
 // N starts a post, as N starts a chat in Chats; never while something is being typed.
 useEffect(()=>{ if(!canWrite) return; const key=(event:KeyboardEvent)=>{ if(event.code!=='KeyN'||event.metaKey||event.ctrlKey||event.altKey||event.shiftKey||document.querySelector('dialog[open]')||(event.target as HTMLElement).closest?.('input,textarea,select,[contenteditable]')) return; event.preventDefault(); event.stopImmediatePropagation(); make(null); }; document.addEventListener('keydown',key,true); return ()=>document.removeEventListener('keydown',key,true); },[canWrite,make]);
 const late=live.filter(post=>isLate(post,now)&&post.status!=='idea').length, review=live.filter(post=>post.status==='review').length;
 const used=[...new Set([...kit.rhythm.channels,...live.flatMap(post=>post.content.channels)])];
 const monthName=new Intl.DateTimeFormat(locale,{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(`${month}-01T00:00:00Z`));
 return <main className="st sd" data-view={view}>
  <div className="sd__bar">
   {view==='calendar'?<div className="sd__month"><h1>{monthName}</h1><button type="button" className="st-btn st-btn--quiet st-btn--icon" aria-label={w('monthBack')} onClick={()=>setMonth(monthAfter(month,-1))}><ShellIcon name="forward"/></button><button type="button" className="st-btn st-btn--quiet st-btn--icon" aria-label={w('monthOn')} onClick={()=>setMonth(monthAfter(month,1))}><ShellIcon name="back"/></button>{month!==today.slice(0,7)&&<button type="button" className="st-btn st-btn--quiet" onClick={()=>setMonth(today.slice(0,7))}>{w('monthNow')}</button>}</div>
    :<div className="sd__month"><h1>{w(`title_${view}` as Word)}</h1></div>}
   <div className="sd__says">{review>0&&<Link href={`/c/${slug}/studio?view=pipeline`} className="st-status" data-status="review"><i/>{wn('saysReview',review)}</Link>}{late>0&&<span className="st-status" data-late><i/>{wn('saysLate',late)}</span>}{failed&&<span className="muted">{w('readFailed')}</span>}</div>
   <div className="sd__acts"><div className="sd__filters" role="group" aria-label={w('filterChannel')}>{used.length>1&&used.map(one=><button key={one} type="button" className="st-chip sd__channel" aria-pressed={channel===one} aria-label={w(`channel_${one}` as Word)} title={w(`channel_${one}` as Word)} onClick={()=>setChannel(channel===one?null:one)}><ChannelIcon channel={one}/></button>)}</div>
    {canWrite&&view==='calendar'&&!ghosts.length&&month>=today.slice(0,7)&&<button type="button" className="st-btn" onClick={plan.start}><ShellIcon name="spark"/>{w('planMonth')}</button>}
    {canWrite&&<button type="button" className="st-btn st-btn--primary" onClick={()=>make(null)}><ShellIcon name="plus"/>{w('postNew')}</button>}</div>
  </div>
  {!studio.branded&&studio.manage&&<Link className="sd__hint" href={`/c/${slug}/studio/brand`}><ShellIcon name="spark"/><span><b>{w('hintBrand')}</b> {w('hintBrandSub')}</span><ShellIcon name="arrowLtr"/></Link>}
  {view==='calendar'&&<Balance posts={balanced} studio={studio} pillar={pillar} onPillar={setPillar}/>}
  {!known?<div className="st-empty"><p>{w('loading')}</p></div>
   :view==='calendar'?<Calendar posts={drawn} studio={studio} month={month} today={today} now={now} onOpen={show} onMake={make} plan={plan}/>
   :view==='feed'?<Feed posts={shown} studio={studio} now={now} onOpen={show} onMake={make}/>
   :<Pipeline posts={shown} studio={studio} now={now} onOpen={show} onMake={make}/>}
  {view==='calendar'&&ghosts.length>0&&<PlanBar plan={plan} studio={studio} month={monthName}/>}
  {editing&&<Editor key={editing.id} post={editing} studio={studio} onClose={()=>show(null)} onOpen={show}/>}
  {open&&!editing&&known&&<Missing onClose={()=>{ show(null); router.refresh(); }}/>}
 </main>;
}
const Missing=({onClose}:{onClose:()=>void})=><div className="sd__hint" role="status"><ShellIcon name="alert"/><span>{w('postGone')}</span><button type="button" className="st-btn" onClick={onClose}>{w('close')}</button></div>;

// How the month shares out between the pillars, against what the Brand asks for: the bar is the month, the ticks the aim.
function Balance({posts,studio,pillar,onPillar}:{posts:Held[],studio:Studio,pillar:string|null,onPillar:(key:string|null)=>void}) {
 const {pillars}=studio.kit; if(!pillars.length) return null;
 const rows=pillarBalance(posts,pillars), any=rows.some(one=>one.count);
 return <div className="sd__balance"><span className="sd__count"><b className="num">{posts.length}</b> {posts.length===1?w('balancePost'):w('balancePosts')}</span>
  <ul>{rows.map(one=>{ const off=any?one.part-one.share:0; return <li key={one.key}><button type="button" aria-pressed={pillar===one.key} onClick={()=>onPillar(pillar===one.key?null:one.key)} title={w('balanceSays',one.name,one.part,one.share)}>
   <span className="sd__pill"><i className="st-dot" style={{'--dot':one.colour} as React.CSSProperties}/><bdi>{one.name}</bdi><b className="num">{one.part}%</b>{any&&Math.abs(off)>=10&&<em data-under={off<0||undefined}>{w(off<0?'balanceUnder':'balanceOver')}</em>}</span>
   <span className="sd__meter" aria-hidden="true"><i style={{width:`${Math.min(100,one.part)}%`,background:one.colour}}/><u style={{insetInlineStart:`${one.share}%`}}/></span></button></li>; })}</ul></div>;
}
