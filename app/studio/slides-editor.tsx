'use client';
import { useRef, useState } from 'react';
import { ShellIcon, type ShellIconName } from '@/components/shell-icon';
import { toast } from '@/app/toast';
import { cleanSlide, designSlides, formats, groundOf, mostSlides, slideArts, slideKinds } from '@/lib/studio/slides.mjs';
import { channelLimits } from '@/lib/studio/check.mjs';
import { mediaHref, Slide, type SlideSpec } from './slide';
import { sendMedia, type Content } from './store';
import { w, type Word } from './words';

// The picture side of a post (lab): the slide being worked on, large; under it its words and its look; above it the strip
// of all of them. "Design it" makes the slides from the caption in the Company's look, and again gives another arrangement.
type Kit=import('@/lib/studio/brand.mjs').Kit;
const kindIcons:Record<string,ShellIconName>={headline:'doc',quote:'ask',number:'chart',list:'checklist',photo:'image',split:'page',event:'calendar'};
const fields:Record<string,('kicker'|'title'|'body'|'items')[]>={headline:['kicker','title','body'],quote:['title','body'],number:['title','body'],list:['kicker','title','items'],photo:['title','body'],split:['kicker','title','body'],event:['kicker','title','body']};

export function SlidesEditor({content,kit,company,name,locked,onChange}:{content:Content,kit:Kit,company:string,name:string,locked:boolean,onChange:(slides:SlideSpec[],format?:string)=>void}) {
 const {slides,format}=content; const [at,setAt]=useState(0), [turn,setTurn]=useState(0), [sending,setSending]=useState(false); const file=useRef<HTMLInputElement>(null);
 const here=Math.min(at,Math.max(0,slides.length-1)), slide=slides[here]; const frame=formats[format];
 const most=Math.min(mostSlides,frame.slides,...content.channels.map(channel=>channelLimits[channel].slides));
 const change=(part:Partial<SlideSpec>)=>onChange(slides.map((one,index)=>index===here?{...one,...part}:one));
 const design=()=>{ const made=designSlides(content,kit,turn); setTurn(turn+1);
  // A photo already sent is kept: the new words go over it.
  const photo=slides.find(one=>one.media); if(photo&&made[0]) made[0]={...made[0],t:'photo',media:photo.media};
  onChange(made); setAt(0); };
 const move=(by:number)=>{ const next=[...slides], to=here+by; [next[here],next[to]]=[next[to],next[here]]; onChange(next); setAt(to); };
 async function upload(files:FileList|null) {
  const chosen=[...files??[]].slice(0,Math.max(1,mostSlides-slides.length)); if(!chosen.length) return;
  setSending(true);
  const answers=await Promise.all(chosen.map(one=>sendMedia(company,one))); setSending(false);
  const names=answers.flatMap(one=>one.name?[one.name]:[]);
  if(names.length<chosen.length) toast(w(answers.some(one=>one.error==='tooLarge')?'mediaTooLarge':answers.some(one=>one.error==='notMedia')?'mediaNot':'mediaFailed'),{icon:'alert'});
  if(!names.length) return;
  // On a slide with no photo yet, the first one is its photo; the rest, and any sent beside a photo, are slides of their own.
  const made=names.map(media=>cleanSlide({t:'photo',media})), next=slide&&!slide.media?slides.map((one,index)=>index===here?{...one,t:one.t==='split'?'split' as const:'photo' as const,media:names[0]}:one).concat(made.slice(1)):[...slides,...made];
  onChange(next.slice(0,mostSlides),next.length>1&&format==='post'?'carousel':undefined);
 }
 const upButton=<><input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm" multiple hidden onChange={event=>{ void upload(event.target.files); event.target.value=''; }}/><button type="button" className="st-btn" disabled={sending} onClick={()=>file.current?.click()}><ShellIcon name="image"/>{sending?w('mediaSending'):slide?.media?w('mediaChange'):w('mediaAdd')}</button></>;
 return <div className="se" onDragOver={event=>{ if(!locked&&event.dataTransfer.types.includes('Files')) event.preventDefault(); }} onDrop={event=>{ if(locked||!event.dataTransfer.files.length) return; event.preventDefault(); void upload(event.dataTransfer.files); }}>
  {!slides.length?<div className="se__none"><div><ShellIcon name="spark"/><b>{w('designNone')}</b><p>{w('designNoneSub')}</p></div>{!locked&&<div className="se__row"><button type="button" className="st-btn st-btn--accent" onClick={design} disabled={!content.caption.trim()&&!content.title}><ShellIcon name="spark"/>{w('designIt')}</button>{upButton}</div>}</div>
  :<>
   <div className="se__stage" data-tall={frame.h/frame.w>1.5||undefined}><div className="st-slide"><Slide slide={slide} format={format} kit={kit} name={name} at={here} of={slides.length} src={slide.media?mediaHref(company,slide.media):undefined}/></div></div>
   {(slides.length>1||most>1)&&<div className="se__strip" role="tablist" aria-label={w('slides')}>{slides.map((one,index)=><button key={index} type="button" role="tab" aria-selected={index===here} aria-label={w('slideOf',index+1,slides.length)} onClick={()=>setAt(index)}><Slide slide={one} format={format} kit={kit} name="" still src={one.media?mediaHref(company,one.media):undefined}/></button>)}
    {!locked&&slides.length<most&&<button type="button" className="se__add" aria-label={w('slideAdd')} title={w('slideAdd')} onClick={()=>{ onChange([...slides,cleanSlide({t:'headline',title:w('slideNew'),ground:(slides[slides.length-1].ground+1)%4})]); setAt(slides.length); }}><ShellIcon name="plus"/></button>}</div>}
   {!locked&&<><div className="se__row"><button type="button" className="st-btn st-btn--accent" onClick={design}><ShellIcon name="spark"/>{w('designAgain')}</button>{upButton}
    <span className="se__end">{slides.length>1&&<><button type="button" className="st-btn st-btn--quiet st-btn--icon" aria-label={w('slideBack')} title={w('slideBack')} disabled={here===0} onClick={()=>move(-1)}><ShellIcon name="arrow"/></button><button type="button" className="st-btn st-btn--quiet st-btn--icon" aria-label={w('slideOn')} title={w('slideOn')} disabled={here===slides.length-1} onClick={()=>move(1)}><ShellIcon name="arrowLtr"/></button></>}
     <button type="button" className="st-btn st-btn--quiet st-btn--icon" aria-label={w('slideRemove')} title={w('slideRemove')} onClick={()=>{ onChange(slides.filter((_,index)=>index!==here)); setAt(Math.max(0,here-1)); }}><ShellIcon name="trash"/></button></span></div>
   <div className="se__chips" role="group" aria-label={w('slideKind')}>{slideKinds.map(kind=><button key={kind} type="button" className="st-chip" aria-pressed={slide.t===kind} onClick={()=>change({t:kind as SlideSpec['t'],...(kind==='list'&&!slide.items.length?{items:[w('slideItem',1),w('slideItem',2)]}:{})})}><ShellIcon name={kindIcons[kind]}/>{w(`kind_${kind}` as Word)}</button>)}</div>
   {fields[slide.t].map(field=>field==='items'?<label key={field} className="st-field"><span className="st-label">{w('slide_items')}</span><textarea className="st-area" dir="auto" rows={4} value={slide.items.join('\n')} onChange={event=>change({items:event.target.value.split('\n').slice(0,6)})}/></label>
    :field==='title'?<label key={field} className="st-field"><span className="st-label">{w(slide.t==='number'?'slide_figure':slide.t==='quote'?'slide_quote':'slide_title')}</span><textarea className="st-area se__title" dir="auto" rows={2} value={slide.title} onChange={event=>change({title:event.target.value})}/></label>
    :<label key={field} className="st-field"><span className="st-label">{w(field==='kicker'?slide.t==='event'?'slide_when':'slide_kicker':slide.t==='quote'?'slide_by':'slide_body')}</span><input className="st-input" dir="auto" value={slide[field]} onChange={event=>change({[field]:event.target.value})}/></label>)}
   <div className="se__look"><div className="st-field"><span className="st-label">{w('slideGround')}</span><div className="se__grounds">{[0,1,2,3].map(ground=><button key={ground} type="button" aria-pressed={slide.ground===ground} aria-label={w(`colour_${['paper','ink','accent','second'][ground]}` as Word)} style={{background:groundOf(kit.palette,ground).back}} onClick={()=>change({ground})}/>)}</div></div>
    <div className="st-field"><span className="st-label">{w('slideArt')}</span><div className="se__arts">{slideArts.map(art=><button key={art} type="button" aria-pressed={slide.art===art} aria-label={w(`art_${art}` as Word)} title={w(`art_${art}` as Word)} onClick={()=>change({art})}>{art==='none'?<ShellIcon name="x"/>:<span><Slide slide={cleanSlide({t:'headline',title:'',art,ground:slide.ground})} format="post" kit={kit} name="" still/></span>}</button>)}</div></div></div>
   {slide.media&&<button type="button" className="st-btn st-btn--quiet se__nomedia" onClick={()=>change({media:'',t:slide.t==='photo'?'headline':slide.t})}><ShellIcon name="x"/>{w('mediaRemove')}</button>}</>}
  </>}
 </div>;
}
