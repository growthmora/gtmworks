'use client';
import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ShellIcon } from '@/components/shell-icon';
import { AgentFace } from '@/components/agent-face';
import { PersonFace } from '@/app/person-face';
import { toast } from '@/app/toast';
import { channels as everyChannel } from '@/lib/studio/brand.mjs';
import { captionFor, channelLimits, checkPost, lengthOn } from '@/lib/studio/check.mjs';
import { formats } from '@/lib/studio/slides.mjs';
import { countNames, formatsFor, instantOf, placeIn, postName } from '@/lib/studio/posts.mjs';
import { ChannelIcon } from './channel-icon';
import { cased, CheckedText, Findings } from './checked-text';
import { Preview } from './previews';
import { pictureOf, saveFile } from './save-slide';
import { mediaHref, Slide } from './slide';
import { SlidesEditor } from './slides-editor';
import { actOnPost, changePost, dropBlank, newPost, settleConflict, type Content, type Held } from './store';
import type { Studio } from './studio';
import { locale, w, wn, type Word } from './words';

// One post, whole (lab): its words, its picture and how each channel will show it, side by side, all three changing as the
// person types; its day, its standing and what was said about it. Opened over whatever view is under it, at ?post=<id>.
type Tab='words'|'picture'|'look'|'talk';
type Event={id:number,kind:string,person:string|null,agent:string|null,note:string|null,content:Content|null,postAt:string|null,at:string};

export const StatusMark=({status,late}:{status:string,late?:boolean})=><span className="st-status" data-status={status} data-late={late||undefined}><i/>{w(late?'status_late':`status_${status}` as Word)}</span>;
export function Maker({post,studio,size=20}:{post:Held,studio:Studio,size?:number}) {
 const agent=post.agent&&studio.agents.find(one=>one.id===post.agent), person=post.person&&studio.people.find(one=>one.id===post.person);
 return post.agent?<span className="st-maker" title={agent?agent.name:undefined}><AgentFace agent={post.agent} name={agent?agent.name:''} size={size}/></span>:person?<span className="st-maker" title={person.name}><PersonFace person={person.id} name={person.name} size={size}/></span>:null;
}
const when=(iso:string,zone:string)=>new Intl.DateTimeFormat(locale,{weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:zone}).format(new Date(iso));

export function Editor({post,studio,onClose,onOpen}:{post:Held,studio:Studio,onClose:()=>void,onOpen:(id:string)=>void}) {
 const {company,kit,name,handle,zone,manage,canWrite,canPublish}=studio;
 const dialog=useRef<HTMLDialogElement>(null), words=useRef<HTMLTextAreaElement>(null);
 const [tab,setTab]=useState<Tab>('words'), [side,setSide]=useState<'look'|'talk'|'publish'>(['approved','published'].includes(post.status)?'publish':'look'), [asking,setAsking]=useState(false), [busy,setBusy]=useState(false), [on,setOn]=useState<number|null>(null), [version,setVersion]=useState<string|null>(null);
 const {content}=post; const shown=useDeferredValue(content);
 const [seen,setSeen]=useState(content.channels[0]??'instagram'); const channel=content.channels.includes(seen)?seen:content.channels[0]??'instagram';
 const locked=!canWrite||post.status==='published'||!!post.archived;
 const findings=useMemo(()=>checkPost({...shown,caption:version?captionFor(shown,version):shown.caption,variants:version?{}:shown.variants,channels:version?[version]:shown.channels},kit),[shown,kit,version]);
 const fixes=findings.filter(find=>find.level==='fix').length;
 useEffect(()=>{ const box=dialog.current; if(box&&!box.open) box.showModal(); if(!content.caption&&canWrite&&window.matchMedia('(min-width: 768px)').matches) words.current?.focus(); },[]); // eslint-disable-line react-hooks/exhaustive-deps -- once, as it opens
 const set=(part:Partial<Content>)=>changePost(company,post.id,was=>({content:{...was.content,...part}}));
 const setCaption=(text:string)=>version?set({variants:{...content.variants,[version]:text}}):set({caption:text});
 // A word the brand does not write, found in the title or on the picture: the right one takes its place wherever it is.
 const swapElsewhere=(find:import('@/lib/studio/check.mjs').Finding)=>{ const old=String(find.values[0]).toLowerCase(), swapped=(text:string)=>{ let out='', from=0; for(let at=text.toLowerCase().indexOf(old);at>=0;at=text.toLowerCase().indexOf(old,from)) { const end=at+old.length; out+=text.slice(from,at)+cased(text.slice(at,end),find.swap!); from=end; } return out+text.slice(from); };
  set(find.field==='title'?{title:swapped(content.title)}:{slides:content.slides.map(one=>({...one,kicker:swapped(one.kicker),title:swapped(one.title),body:swapped(one.body),items:one.items.map(swapped)}))}); };
 const flipChannel=(one:string)=>{ const next=everyChannel.filter(other=>other===one?!content.channels.includes(one):content.channels.includes(other)); const fits=formatsFor(next); set({channels:next,format:fits.includes(content.format)?content.format:fits[0]}); if(next.includes(one)) setSeen(one); };
 async function act(kind:string,more:{note?:string,url?:string,numbers?:Record<string,number>}={},said?:Word) {
  let handed:string|undefined; setBusy(true); const refused=await actOnPost(company,post.id,kind,{...more,handed:agent=>{ handed=studio.agents.find(one=>one.id===agent)?.name; }}); setBusy(false);
  if(refused) { toast(w(refused==='changed'?'postChanged':refused==='notAllowed'?'notAllowed':refused==='postMoved'?'postMoved':'saveFailed'),{icon:'alert'}); return false; }
  if(handed) toast(w('toastChangesAgent',handed),{icon:'spark'}); else if(said) toast(w(said)); return true;
 }
 const approve=async()=>{ if(await act('approve',{},'toastApproved')) setSide('publish'); };
 const close=()=>dialog.current?.close();
 const place=post.at?placeIn(post.at,zone):null;
 const setDay=(day:string,time:string)=>changePost(company,post.id,{at:day?instantOf(day,time||studio.kit.rhythm.times[0],zone):null},300);
 const primary:ReactNode=!canWrite?null:post.status==='published'?null
  :post.status==='approved'?canPublish?<button type="button" className="st-btn st-btn--primary" onClick={()=>{ setSide('publish'); setTab('look'); }}><ShellIcon name="send"/>{w('publishOpen')}</button>:null
  :manage?<>{post.status==='review'?<button type="button" className="st-btn" disabled={busy} aria-label={w('actChanges')} onClick={()=>setAsking(true)}><span className="ed__long">{w('actChanges')}</span><span className="ed__short">{w('actChangesShort')}</span></button>:<button type="button" className="st-btn ed__second" disabled={busy||post.status==='idea'} onClick={()=>void act('send',{},'toastSent')}>{w('actSend')}</button>}<button type="button" className="st-btn st-btn--primary" disabled={busy||post.status==='idea'} onClick={()=>void approve()}><ShellIcon name="check"/>{w('actApprove')}</button></>
  :post.status==='review'?<button type="button" className="st-btn" disabled={busy} onClick={()=>void act('back',{},'toastBack')}>{w('actBack')}</button>
  :<button type="button" className="st-btn st-btn--primary" disabled={busy||post.status==='idea'} onClick={()=>void act('send',{},'toastSent')}>{w('actSend')}</button>;
 return <dialog ref={dialog} className="gw st ed" aria-label={postName(content)||w('postNew')} onClose={()=>{ dropBlank(company,post.id); onClose(); }} onCancel={event=>{ if(asking) { event.preventDefault(); setAsking(false); } }} onKeyDown={event=>{ if(event.key==='Enter'&&(event.metaKey||event.ctrlKey)&&manage&&['draft','review','changes'].includes(post.status)) { event.preventDefault(); void approve(); } }}>
  <header className="ed__head">
   <button type="button" className="st-btn st-btn--quiet st-btn--icon" aria-label={w('close')} onClick={close}><ShellIcon name="x"/></button>
   <StatusMark status={post.archived?'archived':post.status}/>
   <Maker post={post} studio={studio}/>
   <span className="ed__saved" role="status">{post.problem?w('saveFailed'):post.saving||post.unsaved?w('saving'):post.fresh?'':w('saved')}</span>
   <span className="ed__acts">{post.archived?canWrite&&<button type="button" className="st-btn" onClick={()=>void act('restore',{},'toastRestored')}>{w('actRestore')}</button>:primary}<More post={post} studio={studio} act={act} onOpen={onOpen} close={close}/></span>
  </header>
  {post.conflict&&<div className="ed__bar" role="alert"><ShellIcon name="alert"/><span>{w('conflict')}</span><button type="button" className="st-btn" onClick={()=>settleConflict(company,post.id,'theirs')}>{w('conflictTheirs')}</button><button type="button" className="st-btn st-btn--primary" onClick={()=>settleConflict(company,post.id,'mine')}>{w('conflictMine')}</button></div>}
  {post.status==='changes'&&post.note&&<div className="ed__bar" data-ask><ShellIcon name="sendBackLtr"/><span dir="auto"><b>{w('changesAsked',studio.people.find(one=>one.id===post.decidedBy)?.name??w('someone'))}</b> {post.note}</span></div>}
  <nav className="ed__tabs" aria-label={w('postParts')}><div className="st-seg">{(['words','picture','look','talk'] as const).map(one=><button key={one} type="button" aria-pressed={tab===one} onClick={()=>{ setTab(one); if(one==='talk') setSide('talk'); if(one==='look'&&side==='talk') setSide(post.status==='approved'?'publish':'look'); }}>{w(`tab_${one}`)}{one==='words'&&fixes>0&&<i className="ed__count">{fixes}</i>}</button>)}</div></nav>
  <div className="ed__body" data-tab={tab}>
   <section className="ed__words">
    <div className="ed__chips" role="group" aria-label={w('channels')}>{everyChannel.map(one=><button key={one} type="button" className="st-chip" aria-pressed={content.channels.includes(one)} disabled={locked} onClick={()=>flipChannel(one)}><ChannelIcon channel={one}/>{w(`channel_${one}` as Word)}</button>)}</div>
    <input className="ed__title" dir="auto" value={content.title} readOnly={locked} placeholder={w('titleHint')} aria-label={w('title')} onChange={event=>set({title:event.target.value})}/>
    <div className="ed__cap"><div className="ed__caph"><span className="st-label">{w('caption')}</span>
     {content.channels.length>1&&<div className="ed__versions" role="group" aria-label={w('captionFor')}><button type="button" aria-pressed={version===null} onClick={()=>setVersion(null)}>{w('captionAll')}</button>{content.channels.map(one=><button key={one} type="button" aria-pressed={version===one} aria-label={w(`channel_${one}` as Word)} title={w(`channel_${one}` as Word)} data-own={!!content.variants[one]||undefined} onClick={()=>{ setVersion(one); setSeen(one); }}><ChannelIcon channel={one}/></button>)}</div>}</div>
     <CheckedText ref={words} value={version?captionFor(content,version):content.caption} onChange={setCaption} findings={findings} label={w('caption')} placeholder={w('captionHint')} readOnly={locked} on={on} min={190}/>
     <Counts content={content} only={version}/>
     {version&&content.variants[version]&&!locked&&<button type="button" className="st-btn st-btn--quiet ed__same" onClick={()=>{ const rest={...content.variants}; delete rest[version]; set({variants:rest}); }}>{w('captionSame')}</button>}</div>
    {(content.caption.trim()||content.slides.length>0||content.title)&&<div className="ed__check"><Findings findings={findings} value={version?captionFor(content,version):content.caption} onChange={locked?undefined:setCaption} onElsewhere={locked?undefined:swapElsewhere} onPoint={setOn} good={w('checkGood')}/>
     {kit.never.length>0&&post.status==='review'&&manage&&<details className="ed__never"><summary>{w('neverRead')}</summary><ul>{kit.never.map(one=><li key={one} dir="auto">{one}</li>)}</ul></details>}</div>}
    <div className="ed__details">
     <div className="st-field ed__wide"><span className="st-label">{w('when')}</span><div className="ed__when"><input className="st-input num" type="date" aria-label={w('day')} value={place?.day??''} readOnly={locked} onChange={event=>setDay(event.target.value,place?.time??'')}/><input className="st-input num" type="time" aria-label={w('time')} value={place?.time??''} readOnly={locked||!place} onChange={event=>place&&event.target.value&&setDay(place.day,event.target.value)}/>{place&&!locked&&<button type="button" className="st-btn st-btn--quiet st-btn--icon" aria-label={w('whenNone')} title={w('whenNone')} onClick={()=>setDay('','')}><ShellIcon name="x"/></button>}</div></div>
     <div className="st-field ed__wide"><span className="st-label">{w('pillar')}</span><div className="ed__chips">{kit.pillars.map(one=><button key={one.key} type="button" className="st-chip" dir="auto" aria-pressed={content.pillar===one.key} disabled={locked} onClick={()=>set({pillar:content.pillar===one.key?'':one.key})}><i className="st-dot" style={{'--dot':one.colour} as React.CSSProperties}/>{one.name}</button>)}</div></div>
     <label className="st-field"><span className="st-label">{w('format')}</span><select className="st-input" value={content.format} disabled={locked} onChange={event=>set({format:event.target.value})}>{formatsFor(content.channels).map(one=><option key={one} value={one}>{w(`format_${one}` as Word)}</option>)}</select></label>
     {kit.offerings.length>0&&<label className="st-field"><span className="st-label">{w('offering')}</span><select className="st-input" value={content.offering} disabled={locked} onChange={event=>set({offering:event.target.value})}><option value="">{w('offeringNone')}</option>{kit.offerings.map(one=><option key={one.key} value={one.key}>{one.name}</option>)}</select></label>}
     <label className="st-field ed__wide"><span className="st-label">{w('link')}</span><input className="st-input" dir="ltr" inputMode="url" value={content.link} readOnly={locked} placeholder={w('linkHint')} onChange={event=>set({link:event.target.value})}/></label>
     <label className="st-field ed__wide"><span className="st-label">{w('brief')}</span><textarea className="st-area" dir="auto" value={content.brief} readOnly={locked} placeholder={w('briefHint')} onChange={event=>set({brief:event.target.value})}/></label>
    </div>
   </section>
   <section className="ed__picture" aria-label={w('tab_picture')}><SlidesEditor content={content} kit={kit} company={company} name={name} locked={locked} onChange={(slides,format)=>set({slides,...(format?{format}:{})})}/></section>
   <section className="ed__side">
    <div className="st-seg ed__sides" role="group" aria-label={w('postParts')}><button type="button" aria-pressed={side==='look'} onClick={()=>setSide('look')}>{w('tab_look')}</button>{['approved','published'].includes(post.status)&&<button type="button" aria-pressed={side==='publish'} onClick={()=>setSide('publish')}>{w(post.status==='published'?'tab_results':'tab_publish')}</button>}<button type="button" data-talk aria-pressed={side==='talk'} onClick={()=>setSide('talk')}>{w('tab_talk')}</button></div>
    {side==='look'?<><div className="ed__seen" role="group" aria-label={w('previewOf')}>{(content.channels.length?content.channels:['instagram']).map(one=><button key={one} type="button" aria-pressed={channel===one} aria-label={w(`channel_${one}` as Word)} title={w(`channel_${one}` as Word)} onClick={()=>setSeen(one)}><ChannelIcon channel={one}/></button>)}</div>
      <div className="ed__phone"><Preview channel={channel} content={shown} kit={kit} company={company} name={name} handle={handle}/></div></>
     :side==='publish'?<PublishKit post={post} studio={studio} act={act}/>:<Talk key={post.revision} post={post} studio={studio} act={act}/>}
   </section>
  </div>
  {asking&&<AskChanges onClose={()=>setAsking(false)} onSend={async note=>{ if(await act('changes',{note},'toastChanges')) setAsking(false); }}/>}
 </dialog>;
}

function Counts({content,only}:{content:Content,only:string|null}) {
 const on=only?[only]:content.channels;
 return <div className="ed__counts" aria-hidden="true">{on.map(channel=>{ const length=lengthOn(captionFor(content,channel),channel), most=channelLimits[channel].most; if(most>300&&length<most*.7) return null; return <span key={channel} data-over={length>most||undefined}><ChannelIcon channel={channel}/><i style={{'--part':`${Math.min(100,length*100/most)}%`} as React.CSSProperties}/><b className="num">{most-length}</b></span>; })}</div>;
}

/** The note that goes with asking for changes, over the editor, with the brand's own rules a press away. */
export function AskChanges({onClose,onSend}:{onClose:()=>void,onSend:(note:string)=>void|Promise<void>}) {
 const [note,setNote]=useState(''); const quick=(['changesTone','changesShorter','changesPicture','changesDate'] as const);
 return <div className="ed__ask" role="dialog" aria-modal="true" aria-label={w('actChanges')} onClick={event=>{ if(event.target===event.currentTarget) onClose(); }}><form onSubmit={event=>{ event.preventDefault(); if(note.trim()) void onSend(note); }}>
  <h2>{w('changesTitle')}</h2><textarea className="st-area" dir="auto" autoFocus value={note} placeholder={w('changesHint')} aria-label={w('changesTitle')} onChange={event=>setNote(event.target.value)} onKeyDown={event=>{ if(event.key==='Escape') { event.stopPropagation(); event.preventDefault(); onClose(); } if(event.key==='Enter'&&(event.metaKey||event.ctrlKey)) { event.preventDefault(); event.stopPropagation(); if(note.trim()) void onSend(note); } }}/>
  <div className="ed__chips">{quick.map(one=><button key={one} type="button" className="st-chip" onClick={()=>setNote(was=>`${was.trim()?`${was.trim()} `:''}${w(one)}`)}>{w(one)}</button>)}</div>
  <div className="ed__askfoot"><button type="button" className="st-btn st-btn--quiet" onClick={onClose}>{w('cancel')}</button><button type="submit" className="st-btn st-btn--primary" disabled={!note.trim()}>{w('changesSend')}</button></div></form></div>;
}

function More({post,studio,act,onOpen,close}:{post:Held,studio:Studio,act:(kind:string,more?:object,said?:Word)=>Promise<boolean>,onOpen:(id:string)=>void,close:()=>void}) {
 const [open,setOpen]=useState(false); const box=useRef<HTMLSpanElement>(null);
 useEffect(()=>{ if(!open) return; const away=(event:PointerEvent)=>{ if(!box.current?.contains(event.target as Node)) setOpen(false); }; document.addEventListener('pointerdown',away); return ()=>document.removeEventListener('pointerdown',away); },[open]);
 if(!studio.canWrite) return null;
 const item=(label:Word,icon:Parameters<typeof ShellIcon>[0]['name'],run:()=>void)=><button type="button" role="menuitem" onClick={()=>{ setOpen(false); run(); }}><ShellIcon name={icon}/>{w(label)}</button>;
 return <span ref={box} className="st-more" onKeyDown={event=>{ if(event.key==='Escape'&&open) { event.preventDefault(); event.stopPropagation(); setOpen(false); } }}><button type="button" className="st-btn st-btn--quiet st-btn--icon" aria-label={w('more')} aria-haspopup="menu" aria-expanded={open} onClick={()=>setOpen(!open)}><ShellIcon name="dots"/></button>
  {open&&<div role="menu" className="st-menu">
   {item('duplicate','copy',()=>onOpen(newPost(studio.company,{...post.content,title:post.content.title?w('copyOf',post.content.title):''},null)))}
   {studio.manage&&post.status==='approved'&&item('actBack','unsent',()=>void act('back',{},'toastBack'))}
   {studio.canPublish&&post.status==='published'&&item('unpublish','unsent',()=>void act('unpublish',{},'toastUnpublished'))}
   {!post.archived&&!post.fresh&&item('archive','archive',()=>void act('archive').then(done=>{ if(!done) return; close(); toast(w('toastArchived'),{action:{label:w('undo'),run:()=>void actOnPost(studio.company,post.id,'restore').then(refused=>toast(w(refused?'saveFailed':'toastRestored'),{icon:refused?'alert':'check'}))}}); }))}
  </div>}</span>;
}

// ---- publishing by hand, made short ----
const places:Record<string,string>={instagram:'https://www.instagram.com/',facebook:'https://business.facebook.com/latest/composer',tiktok:'https://www.tiktok.com/tiktokstudio/upload',linkedin:'https://www.linkedin.com/feed/?shareActive=true',x:'https://x.com/compose/post'};
function PublishKit({post,studio,act}:{post:Held,studio:Studio,act:(kind:string,more?:{url?:string,numbers?:Record<string,number>},said?:Word)=>Promise<boolean>}) {
 const {content}=post, {kit,company,name}=studio; const drawn=useRef<HTMLDivElement>(null), [url,setUrl]=useState(''), [saving,setSaving]=useState(false), [done,setDone]=useState<string[]>([]);
 const mark=(one:string)=>setDone(was=>was.includes(one)?was:[...was,one]);
 async function pictures() {
  setSaving(true);
  try { const base=(postName(content)||'post').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'-').slice(0,40).replace(/^-|-$/g,'');
   for(const [at,node] of [...drawn.current!.children].entries()) { const slide=content.slides[at], {w:wide,h:high}=formats[content.format];
    if(/\.(mp4|webm)$/.test(slide.media)) saveFile(await (await fetch(mediaHref(company,slide.media))).blob(),`${base}-${at+1}.${slide.media.split('.')[1]}`);
    else saveFile(await pictureOf(node.firstElementChild as HTMLElement,wide,high),`${base}-${at+1}.png`); }
   mark('pictures'); toast(wn('picturesSaved',content.slides.length));
  } catch { toast(w('picturesFailed'),{icon:'alert'}); }
  setSaving(false);
 }
 const copy=async(channel:string)=>{ try { await navigator.clipboard.writeText(captionFor(content,channel)); mark(channel); toast(w('captionCopied',w(`channel_${channel}` as Word))); } catch { toast(w('copyFailed'),{icon:'alert'}); } };
 const tick=(one:string)=>done.includes(one)&&<ShellIcon name="passed" className="ed__done"/>;
 if(post.status==='published') return <div className="ed__kit"><p>{w('publishedAt',when(post.publishedAt!,studio.zone))}{post.url&&<> <a href={post.url} target="_blank" rel="noreferrer">{w('publishedSee')}</a></>}</p>{studio.canWrite&&<Numbers post={post} act={act}/>}</div>;
 return <div className="ed__kit"><p className="muted">{w('kitSub')}</p><ol>
  {content.slides.length>0&&<li><div><b>{wn('kitPictures',content.slides.length)}</b><span className="st-hint">{w('kitPicturesSub',formats[content.format].w,formats[content.format].h)}</span></div>{tick('pictures')}<button type="button" className="st-btn" disabled={saving} onClick={()=>void pictures()}><ShellIcon name="download"/>{saving?w('picturesSaving'):w('picturesSave')}</button></li>}
  {content.channels.map(channel=><li key={channel}><div><b>{w(`channel_${channel}` as Word)}</b><span className="st-hint" dir="auto">{captionFor(content,channel).split('\n')[0].slice(0,60)}</span></div>{tick(channel)}<button type="button" className="st-btn" onClick={()=>void copy(channel)}><ShellIcon name="copy"/>{w('captionCopy')}</button>{places[channel]&&<a className="st-btn st-btn--icon" href={places[channel]} target="_blank" rel="noreferrer" aria-label={w('openChannel',w(`channel_${channel}` as Word))} title={w('openChannel',w(`channel_${channel}` as Word))}><ShellIcon name="external"/></a>}</li>)}</ol>
  {studio.canPublish?<form className="ed__out" onSubmit={event=>{ event.preventDefault(); void act('publish',{url:url.trim()&&!/^https?:/i.test(url)?`https://${url.trim()}`:url.trim()},'toastPublished'); }}><label className="st-field"><span className="st-label">{w('publishedLink')}</span><input className="st-input" dir="ltr" inputMode="url" value={url} placeholder={w('publishedLinkHint')} onChange={event=>setUrl(event.target.value)}/></label><button type="submit" className="st-btn st-btn--primary st-btn--lg"><ShellIcon name="check"/>{w('actPublish')}</button></form>:<p className="muted">{w('publishNot')}</p>}
  <div ref={drawn} className="ed__export" aria-hidden="true" inert>{content.slides.map((slide,at)=><div key={at}><Slide slide={slide} format={content.format} kit={kit} name={name} at={at} of={content.slides.length} px still src={slide.media?mediaHref(company,slide.media):undefined}/></div>)}</div>
 </div>;
}
function Numbers({post,act}:{post:Held,act:(kind:string,more?:{numbers?:Record<string,number>},said?:Word)=>Promise<boolean>}) {
 const [typed,setTyped]=useState<Record<string,string>>(()=>Object.fromEntries(Object.entries(post.numbers).map(([key,value])=>[key,String(value)])));
 return <form className="ed__numbers" onSubmit={event=>{ event.preventDefault(); void act('numbers',{numbers:Object.fromEntries(Object.entries(typed).flatMap(([key,value])=>{ const count=Math.round(Number(value.replace(/[,\s]/g,''))); return value.trim()&&Number.isFinite(count)&&count>=0?[[key,count]]:[]; }))},'toastNumbers'); }}>
  <h3>{w('numbersTitle')}</h3><p className="st-hint">{w('numbersSub')}</p><div>{countNames.map(one=><label key={one} className="st-field"><span className="st-label">{w(`count_${one}` as Word)}</span><input className="st-input num" inputMode="numeric" value={typed[one]??''} onChange={event=>setTyped({...typed,[one]:event.target.value})}/></label>)}</div><button type="submit" className="st-btn">{w('save')}</button></form>;
}

// ---- what was said and done ----
function Talk({post,studio,act}:{post:Held,studio:Studio,act:(kind:string,more?:{note?:string},said?:Word)=>Promise<boolean>}) {
 const [events,setEvents]=useState<Event[]|null|'failed'>(null), [note,setNote]=useState('');
 useEffect(()=>{ if(post.fresh) return; const stop=new AbortController(); fetch(`/api/studio/posts/history?company=${studio.company}&post=${post.id}`,{signal:stop.signal}).then(answer=>answer.ok?answer.json():Promise.reject()).then(body=>setEvents(body.events)).catch(()=>{ if(!stop.signal.aborted) setEvents('failed'); }); return ()=>stop.abort(); },[studio.company,post.id,post.fresh]);
 const nameOf=(event:Event)=>event.agent?studio.agents.find(one=>one.id===event.agent)?.name??w('anAgent'):studio.people.find(one=>one.id===event.person)?.name??w('someone');
 const back=(content:Content)=>{ changePost(studio.company,post.id,{content},0); toast(w('toastPutBack')); };
 return <div className="ed__talk">{studio.canWrite&&!post.fresh&&<form onSubmit={event=>{ event.preventDefault(); if(note.trim()) void act('note',{note}).then(done=>{ if(done) setNote(''); }); }}><textarea className="st-area" dir="auto" value={note} placeholder={w('noteHint')} aria-label={w('noteHint')} onChange={event=>setNote(event.target.value)}/>{note.trim()&&<button type="submit" className="st-btn st-btn--primary">{w('noteAdd')}</button>}</form>}
  {post.fresh?<p className="muted">{w('talkFresh')}</p>:events===null?<p className="muted">{w('loading')}</p>:events==='failed'?<p className="muted">{w('readFailed')}</p>:<ol>{events.map((event,at)=><li key={event.id} data-kind={event.kind}><span className="ed__face">{event.agent?<AgentFace agent={event.agent} size={22}/>:<PersonFace person={event.person??undefined} name={nameOf(event)} size={22}/>}</span>
   <div><p><b dir="auto">{nameOf(event)}</b> {event.kind==='moved'&&event.postAt?w('event_movedTo',when(event.postAt,studio.zone)):w(`event_${event.kind}` as Word)} <span className="muted">{when(event.at,studio.zone)}</span></p>{event.note&&<blockquote dir="auto">{event.note}</blockquote>}
    {event.content&&at>0&&studio.canWrite&&post.status!=='published'&&JSON.stringify(event.content)!==JSON.stringify(post.content)&&<button type="button" className="st-btn st-btn--quiet" onClick={()=>back(event.content!)}><ShellIcon name="unsent"/>{w('putBack')}</button>}</div></li>)}</ol>}</div>;
}
