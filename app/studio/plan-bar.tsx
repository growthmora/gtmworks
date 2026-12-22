'use client';
import { useMemo, useState } from 'react';
import { ShellIcon } from '@/components/shell-icon';
import { AgentFace } from '@/components/agent-face';
import { toast } from '@/app/toast';
import { cleanContent, instantOf, placeIn } from '@/lib/studio/posts.mjs';
import { planMonth } from '@/lib/studio/month-plan.mjs';
import { blank, newPost, settlePost, type Held } from './store';
import type { Studio } from './studio';
import { locale, w, wn, type Word } from './words';

// The month's plan (lab): the ideas lib/studio/month-plan.mjs proposes, drawn in the calendar itself as dashed posts a
// person renames, moves or takes out before any of them exists. Nothing is kept until "Add"; then each is an idea on its
// day and, when an Agent is to write them, one Task on the Agent's own Kanban board names them all.
type Slots=ReturnType<typeof planMonth>;
type Ghost={id:string,day:string,time:string,content:Held['content']};
export type Plan={ghosts:Held[],leans:Slots['leans']|null,start:()=>void,shuffle:()=>void,close:()=>void,rename:(id:string,title:string)=>void,move:(id:string,day:string)=>void,drop:(id:string)=>void};
const none:Held[]=[];

export function usePlan(studio:Studio,posts:Held[],month:string,now:number):Plan {
 const {kit,zone}=studio; const [held,setHeld]=useState<{month:string,turn:number,list:Ghost[],leans:Slots['leans']}|null>(null);
 const make=(turn:number)=>{
  const {slots,leans}=planMonth({kit,posts,month,now,zone,turn});
  if(!slots.length) { toast(w('planFull'),{icon:'calendar'}); setHeld(null); return; }
  setHeld({month,turn,leans,list:slots.map(slot=>{ const about=slot.about||kit.offerings[0]?.name||studio.name, title=w(`angle_${slot.angle}` as Word,slot.date||about);
   return {id:`ghost:${slot.key}`,day:slot.day,time:slot.time,content:cleanContent({title,brief:slot.date?w('planBriefDate',slot.date):slot.about?w('planBriefAbout',slot.about):w('planBrief',title),pillar:slot.pillar,offering:slot.offering,format:slot.format,channels:slot.channels})}; })});
 };
 const shown=held?.month===month?held:null;
 const ghosts=useMemo(()=>shown?shown.list.map(one=>({...blank(one.id,{content:one.content,at:instantOf(one.day,one.time,zone)}),ghost:true})):none,[shown,zone]);
 const change=(list:(was:Ghost[])=>Ghost[])=>setHeld(was=>{ if(!was) return was; const next=list(was.list); return next.length?{...was,list:next}:null; });
 return {ghosts,leans:shown?.leans??null,start:()=>make(0),shuffle:()=>make((shown?.turn??0)+1),close:()=>setHeld(null),
  rename:(id,title)=>change(list=>list.map(one=>one.id===id?{...one,content:{...one.content,title}}:one)),
  move:(id,day)=>change(list=>list.map(one=>one.id===id?{...one,day}:one)),
  drop:id=>change(list=>list.filter(one=>one.id!==id))};
}

export function PlanBar({plan,studio,month}:{plan:Plan,studio:Studio,month:string}) {
 const {ghosts,leans}=plan; const [writer,setWriter]=useState(''), [busy,setBusy]=useState(false);
 const reason=leans?.part?w('planLeansPart',w(`part_${leans.part}` as Word),leans.lift.toFixed(1)):leans?.format?w('planLeansFormat',w(`formats_${leans.format}` as Word),leans.lift.toFixed(1)):w('planBalanced');
 const agent=studio.agents.find(one=>one.id===writer);
 async function add() {
  setBusy(true);
  const made=ghosts.map(({content,at})=>({id:newPost(studio.company,{...content,title:content.title.trim()},at),title:content.title.trim(),at:at!}));
  plan.close();
  if(!agent) { toast(w('planAdded'),{icon:'calendar'}); return; }
  const kept=await Promise.all(made.map(one=>settlePost(studio.company,one.id)));
  const list=made.filter((_,at)=>kept[at]).map(one=>`- ${placeIn(one.at,studio.zone).day} ${one.title} (post ${one.id})`).join('\n');
  let done=false;
  try { done=(await fetch('/api/board/cards',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company:studio.company,key:crypto.randomUUID(),title:w('planTaskTitle',month),description:w('planTaskBody',list),assignee:`agent:${agent.id}`,priority:0,triage:false})})).ok; } catch { done=false; }
  toast(w(done?'planHanded':'planHandFailed',agent.name),{icon:done?'spark':'alert'});
 }
 return <section className="planbar" aria-label={w('planMonth')}>
  <div className="planbar__says"><b>{wn('planSays',ghosts.length,new Intl.DateTimeFormat(locale,{month:'long',timeZone:studio.zone}).format(new Date(ghosts[0].at!)))}</b><span>{reason}</span></div>
  <label className="planbar__who">{agent?<AgentFace agent={agent.id} size={22}/>:<ShellIcon name="pencil"/>}<select className="st-input" aria-label={w('planWriter')} value={writer} onChange={event=>setWriter(event.target.value)}><option value="">{w('planWriterNone')}</option>{studio.agents.map(one=><option key={one.id} value={one.id}>{w('planWriterAgent',one.name)}</option>)}</select></label>
  <div className="planbar__acts"><button type="button" className="st-btn st-btn--quiet" onClick={plan.close}>{w('cancel')}</button><button type="button" className="st-btn" onClick={plan.shuffle}><ShellIcon name="repeat"/>{w('planShuffle')}</button><button type="button" className="st-btn st-btn--primary" disabled={busy} onClick={()=>void add()}>{wn('planAdd',ghosts.length)}</button></div></section>;
}
