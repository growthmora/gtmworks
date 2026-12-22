'use client';
import { useMemo, useState, type ReactNode } from 'react';
import { DndContext, DragOverlay, MouseSensor, TouchSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { ShellIcon } from '@/components/shell-icon';
import { toast } from '@/app/toast';
import { dayAfter, instantOf, isLate, monthWeeks, placeIn, postName } from '@/lib/studio/posts.mjs';
import { ChannelIcon } from './channel-icon';
import { Thumb } from './previews';
import { changePost, type Held } from './store';
import type { Plan } from './plan-bar';
import type { Studio } from './studio';
import { locale, w, wn, type Word } from './words';

// The month (lab): a day is a cell, a post is a small picture of itself, and moving it to another day is dragging it there.
// Posts with no day wait in the tray beside the month. On a phone the month is read as a list of its days.
type Shared={posts:Held[],studio:Studio,month:string,today:string,now:number,onOpen:(id:string)=>void,onMake:(day:string|null)=>void,plan:Plan};
const longDay=(day:string,options:Intl.DateTimeFormatOptions={weekday:'long',day:'numeric',month:'long'})=>new Intl.DateTimeFormat(locale,{...options,timeZone:'UTC'}).format(new Date(`${day}T00:00:00Z`));

export function Calendar({posts,studio,month,today,now,onOpen,onMake,plan}:Shared) {
 const {kit,zone,company,canWrite}=studio; const weeks=useMemo(()=>monthWeeks(month,kit.rhythm.weekStart),[month,kit.rhythm.weekStart]);
 const [held,setHeld]=useState<Held|null>(null);
 const sensors=useSensors(useSensor(MouseSensor,{activationConstraint:{distance:5}}),useSensor(TouchSensor,{activationConstraint:{delay:220,tolerance:8}}));
 const days=useMemo(()=>{ const map=new Map<string,Held[]>(); for(const post of posts) if(post.at) { const {day}=placeIn(post.at,zone); map.set(day,[...(map.get(day)??[]),post]); } for(const list of map.values()) list.sort((a,b)=>a.at!.localeCompare(b.at!)||a.id.localeCompare(b.id)); return map; },[posts,zone]);
 const waiting=useMemo(()=>posts.filter(post=>!post.at&&post.status!=='published').sort((a,b)=>b.updated.localeCompare(a.updated)||a.id.localeCompare(b.id)),[posts]);
 const dates=useMemo(()=>new Map(kit.dates.map(one=>[one.date,one.name])),[kit.dates]);
 function drop({active,over}:DragEndEvent) {
  setHeld(null); const post=posts.find(one=>one.id===active.id); if(!post||!over) return;
  if(post.ghost) { if(over.id==='tray') plan.drop(post.id); else plan.move(post.id,String(over.id)); return; }
  const day=over.id==='tray'?null:String(over.id), was=post.at, place=was?placeIn(was,zone):null;
  if((place?.day??null)===day) return;
  changePost(company,post.id,{at:day?instantOf(day,place?.time??kit.rhythm.times[0],zone):null},0);
  toast(day?w('movedTo',longDay(day,{weekday:'short',day:'numeric',month:'short'})):w('movedToTray'),{icon:'calendar',action:{label:w('undo'),run:()=>changePost(company,post.id,{at:was},0)}});
 }
 const chip=(post:Held)=>post.ghost?<Ghost key={post.id} post={post} studio={studio} plan={plan}/>:<Chip key={post.id} post={post} studio={studio} now={now} onOpen={onOpen}/>;
 return <DndContext id="studio" sensors={sensors} onDragStart={({active})=>setHeld(posts.find(one=>one.id===active.id)??null)} onDragCancel={()=>setHeld(null)} onDragEnd={drop}>
  <div className="cal">
   <Tray>{<><h2>{w('tray')} <span className="muted num">{waiting.length||''}</span></h2>{waiting.length?<div className="cal__waiting">{waiting.map(chip)}</div>:<p className="muted">{w(canWrite?'trayEmpty':'trayNone')}</p>}</>}</Tray>
   <div className="cal__grid" role="grid" aria-label={w('calendar')}>
    <div className="cal__names" role="row">{weeks[0].map(day=><span key={day} role="columnheader">{longDay(day,{weekday:'short'})}</span>)}</div>
    {weeks.map(week=><div key={week[0]} className="cal__week" role="row">{week.map(day=><Day key={day} day={day} out={!day.startsWith(month)} today={day===today} past={day<today} date={dates.get(day)} canWrite={canWrite} onMake={onMake}>{days.get(day)?.map(chip)}</Day>)}</div>)}
   </div>
   <Agenda month={month} today={today} days={days} dates={dates} studio={studio} now={now} onOpen={onOpen} onMake={onMake} waiting={waiting} plan={plan}/>
  </div>
  <DragOverlay dropAnimation={{duration:180,easing:'cubic-bezier(0.16, 1, 0.3, 1)'}}>{held&&<ChipFace post={held} studio={studio} now={now}/>}</DragOverlay>
 </DndContext>;
}
function Tray({children}:{children:ReactNode}) { const {setNodeRef,isOver}=useDroppable({id:'tray'}); return <aside ref={setNodeRef} className="cal__tray" data-over={isOver||undefined}>{children}</aside>; }
function Day({day,out,today,past,date,canWrite,onMake,children}:{day:string,out:boolean,today:boolean,past:boolean,date?:string,canWrite:boolean,onMake:(day:string)=>void,children:ReactNode}) {
 const {setNodeRef,isOver}=useDroppable({id:day});
 return <div ref={setNodeRef} role="gridcell" className="cal__day" data-out={out||undefined} data-today={today||undefined} data-past={past||undefined} data-over={isOver||undefined}>
  <header><time dateTime={day}>{Number(day.slice(8))}</time>{date&&<span className="cal__date" dir="auto" title={date}>{date}</span>}{canWrite&&!past&&<button type="button" className="cal__add" aria-label={w('postOn',longDay(day))} onClick={()=>onMake(day)}><ShellIcon name="plus"/></button>}</header>{children}</div>;
}
function Chip({post,studio,now,onOpen}:{post:Held,studio:Studio,now:number,onOpen:(id:string)=>void}) {
 const fixed=!studio.canWrite||post.status==='published';
 const {setNodeRef,listeners,attributes,isDragging}=useDraggable({id:post.id,disabled:fixed});
 return <button ref={setNodeRef} type="button" {...attributes} {...listeners} role="button" className="chipbox" data-held={isDragging||undefined} aria-label={w('postLabel',postName(post.content)||w('postUntitled'),w(isLate(post,now)&&post.status!=='idea'?'status_late':`status_${post.status}`))} aria-roledescription={fixed?undefined:w('dragRole')} onClick={()=>onOpen(post.id)}><ChipFace post={post} studio={studio} now={now}/></button>;
}
/** A post the plan proposes: its words are a line to type over, and one press takes it out. */
function Ghost({post,studio,plan}:{post:Held,studio:Studio,plan:Plan}) {
 const {setNodeRef,listeners,isDragging}=useDraggable({id:post.id}); const pillar=studio.kit.pillars.find(one=>one.key===post.content.pillar);
 return <div ref={setNodeRef} {...listeners} className="ghost" data-held={isDragging||undefined} style={{'--pillar':pillar?.colour} as React.CSSProperties}>
  <textarea dir="auto" rows={1} value={post.content.title} aria-label={w('planLine')} onChange={event=>plan.rename(post.id,event.target.value.replace(/\n/g,' '))} onMouseDown={event=>event.stopPropagation()} onTouchStart={event=>event.stopPropagation()}/>
  <span className="chip__m"><time className="num">{placeIn(post.at!,studio.zone).time}</time><span>{w(`format_${post.content.format}` as Word)}</span></span>
  <button type="button" aria-label={w('planDrop',post.content.title)} onClick={()=>plan.drop(post.id)}><ShellIcon name="x"/></button></div>;
}
export function ChipFace({post,studio,now}:{post:Held,studio:Studio,now:number}) {
 const {content}=post, pillar=studio.kit.pillars.find(one=>one.key===content.pillar), late=isLate(post,now)&&post.status!=='idea';
 return <span className="chip" data-status={post.status} data-late={late||undefined} style={{'--pillar':pillar?.colour} as React.CSSProperties}>
  <span className="chip__pic"><Thumb content={content} kit={studio.kit} company={studio.company} name=""/></span>
  <span className="chip__t"><b dir="auto">{postName(content)||w('postUntitled')}</b><span className="chip__m">{post.at&&<time className="num">{placeIn(post.at,studio.zone).time}</time>}{content.channels.slice(0,3).map(one=><ChannelIcon key={one} channel={one}/>)}<i className="chip__s"/></span></span></span>;
}
// The phone's month: the days that hold something, from today on; what has passed is folded under them.
function Agenda({month,today,days,dates,studio,now,onOpen,onMake,waiting,plan}:Omit<Shared,'posts'>&{days:Map<string,Held[]>,dates:Map<string,string>,waiting:Held[]}) {
 const list:string[]=[]; for(let day=`${month}-01`;day.startsWith(month);day=dayAfter(day,1)) list.push(day);
 const rows=list.filter(day=>days.has(day)||dates.has(day)||day===today);
 const passed=month===today.slice(0,7)?rows.filter(day=>day<today):[], ahead=passed.length?rows.filter(day=>day>=today):rows;
 const row=(day:string)=><section key={day} data-today={day===today||undefined}><header><time dateTime={day}><b className="num">{Number(day.slice(8))}</b><span>{longDay(day,{weekday:'short'})}</span></time></header><div>{dates.has(day)&&<p className="cal__date" dir="auto">{dates.get(day)}</p>}{days.get(day)?.map(post=>post.ghost?<Ghost key={post.id} post={post} studio={studio} plan={plan}/>:<button key={post.id} type="button" className="chipbox" onClick={()=>onOpen(post.id)}><ChipFace post={post} studio={studio} now={now}/></button>)}{!days.has(day)&&day>=today&&studio.canWrite&&<button type="button" className="st-btn st-btn--quiet agenda__add" onClick={()=>onMake(day)}><ShellIcon name="plus"/>{w('postNew')}</button>}</div></section>;
 return <div className="agenda">{ahead.length?ahead.map(row):<div className="st-empty"><b>{w('monthEmpty')}</b></div>}
  {waiting.length>0&&<section><header><span>{w('tray')}</span></header><div>{waiting.map(post=><button key={post.id} type="button" className="chipbox" onClick={()=>onOpen(post.id)}><ChipFace post={post} studio={studio} now={now}/></button>)}</div></section>}
  {passed.length>0&&<details><summary>{w('agendaEarlier')}</summary>{passed.map(row)}</details>}<p className="sr-only">{wn('agendaCount',rows.length)}</p></div>;
}
