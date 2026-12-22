'use client';
import { useMemo, useState } from 'react';
import { ShellIcon } from '@/components/shell-icon';
import { toast } from '@/app/toast';
import { isLate, postName, statuses } from '@/lib/studio/posts.mjs';
import { ChannelIcon } from './channel-icon';
import { Maker, StatusMark } from './editor';
import { Thumb } from './previews';
import { changePost, type Held } from './store';
import type { Studio } from './studio';
import { locale, w, wn, type Word } from './words';

type Shared={posts:Held[],studio:Studio,now:number,onOpen:(id:string)=>void,onMake:(day:string|null,more?:object)=>void};
const shortDay=(iso:string,zone:string)=>new Intl.DateTimeFormat(locale,{day:'numeric',month:'short',timeZone:zone}).format(new Date(iso));

// The feed (lab): the Company's Instagram grid as it will look when everything planned is out, newest first. Dragging one
// onto another swaps their days, which is how a grid is really arranged.
export function Feed({posts,studio,now,onOpen,onMake}:Shared) {
 const {kit,name,handle,company,zone,canWrite}=studio; const [held,setHeld]=useState<string|null>(null), [over,setOver]=useState<string|null>(null);
 const grid=useMemo(()=>posts.filter(post=>post.content.channels.includes('instagram')&&post.at&&post.content.format!=='story'&&post.status!=='idea').sort((a,b)=>b.at!.localeCompare(a.at!)),[posts]);
 const out=grid.filter(post=>post.status==='published').length;
 function swap(from:string,to:string) {
  const one=grid.find(post=>post.id===from), two=grid.find(post=>post.id===to); setHeld(null); setOver(null);
  if(!one||!two||one===two) return;
  if(one.status==='published'||two.status==='published') { toast(w('feedOut'),{icon:'lock'}); return; }
  const back=()=>{ changePost(company,one.id,{at:one.at},0); changePost(company,two.id,{at:two.at},0); };
  changePost(company,one.id,{at:two.at},0); changePost(company,two.id,{at:one.at},0);
  toast(w('feedSwapped'),{icon:'calendar',action:{label:w('undo'),run:back}});
 }
 return <div className="feed-in"><header className="feed-in__who"><span className="pv-av" style={{background:kit.palette.accent,color:kit.palette.paper}}>{[...name][0]}</span><div><b>{handle}</b><p dir="auto">{name}</p><span className="muted">{w('feedCounts',grid.length-out,out)}</span></div></header>
  {grid.length?<div className="feed-in__grid">{grid.map(post=><button key={post.id} type="button" className="feed-in__one" draggable={canWrite&&post.status!=='published'} data-status={post.status} data-held={held===post.id||undefined} data-over={over===post.id&&held!==post.id||undefined} aria-label={w('postLabel',postName(post.content)||w('postUntitled'),shortDay(post.at!,zone))} onClick={()=>onOpen(post.id)}
    onDragStart={event=>{ setHeld(post.id); event.dataTransfer.effectAllowed='move'; }} onDragEnd={()=>{ setHeld(null); setOver(null); }} onDragOver={event=>{ if(!held) return; event.preventDefault(); setOver(post.id); }} onDrop={event=>{ event.preventDefault(); if(held) swap(held,post.id); }}>
    <span className="feed-in__pic"><Thumb content={post.content} kit={kit} company={company} name=""/></span>
    <span className="feed-in__veil"><StatusMark status={post.status} late={isLate(post,now)}/><time>{shortDay(post.at!,zone)}</time></span>{post.content.format==='carousel'&&<ShellIcon name="multiSel" className="feed-in__many"/>}{post.content.format==='reel'&&<ShellIcon name="video" className="feed-in__many"/>}</button>)}</div>
   :<div className="st-empty"><ShellIcon name="grid"/><b>{w('feedEmpty')}</b><p>{w('feedEmptySub')}</p>{canWrite&&<button type="button" className="st-btn st-btn--primary" onClick={()=>onMake(null,{channels:['instagram']})}>{w('postNew')}</button>}</div>}</div>;
}

// The pipeline (lab): every post by where it stands, each as a picture of itself, so a pile-up is seen before it hurts.
export function Pipeline({posts,studio,now,onOpen,onMake}:Shared) {
 const {kit,company,zone}=studio;
 const lanes=useMemo(()=>statuses.map(status=>({status,posts:posts.filter(post=>post.status===status).sort((a,b)=>status==='published'?(b.publishedAt??'').localeCompare(a.publishedAt??''):(a.at??'9').localeCompare(b.at??'9'))})),[posts]);
 return <div className="pipe">{lanes.map(({status,posts})=><section key={status} className="pipe__lane" aria-label={w(`status_${status}` as Word)}><header><StatusMark status={status}/><span className="muted num">{posts.length}</span>{status==='idea'&&studio.canWrite&&<button type="button" className="st-btn st-btn--quiet st-btn--icon" aria-label={w('postNew')} onClick={()=>onMake(null)}><ShellIcon name="plus"/></button>}</header>
  <div>{posts.slice(0,status==='published'?20:200).map(post=>{ const pillar=kit.pillars.find(one=>one.key===post.content.pillar), late=isLate(post,now)&&status!=='idea'; return <button key={post.id} type="button" className="pcard" onClick={()=>onOpen(post.id)}>
   {post.content.slides.length>0&&<span className="pcard__pic"><Thumb content={post.content} kit={kit} company={company} name=""/></span>}
   <b dir="auto">{postName(post.content)||w('postUntitled')}</b>{status==='changes'&&post.note&&<q dir="auto">{post.note}</q>}
   <span className="pcard__m">{pillar&&<i className="st-dot" title={pillar.name} style={{'--dot':pillar.colour} as React.CSSProperties}/>}{post.content.channels.slice(0,4).map(one=><ChannelIcon key={one} channel={one}/>)}{post.at&&<time data-late={late||undefined}>{shortDay(post.at,zone)}</time>}<Maker post={post} studio={studio} size={18}/></span></button>; })}
   {!posts.length&&<p className="muted">{w(`lane_${status}` as Word)}</p>}{status==='published'&&posts.length>20&&<p className="muted">{wn('laneMore',posts.length-20)}</p>}</div></section>)}</div>;
}
