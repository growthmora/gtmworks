'use client';
import { useState, type ReactNode } from 'react';
import { ShellIcon } from '@/components/shell-icon';
import { callsFor, captionFor, channelLimits, lengthOn } from '@/lib/studio/check.mjs';
import { cleanSlide, formats } from '@/lib/studio/slides.mjs';
import { mediaHref, Slide } from './slide';
import type { Content } from './store';
import { w } from './words';

// A post as each channel shows it to the people who follow the Company (lab): the picture cropped as it will be, the words
// cut where the channel cuts them, links alive only where they are. Drawn in the browser from what is being written.
type Kit=import('@/lib/studio/brand.mjs').Kit;
type Shown={content:Content,kit:Kit,company:string,name:string,handle:string};

const tag=/((?:^|(?<=[\s(]))#[\p{L}\p{N}_]+|@[\p{L}\p{N}_.]+)/gu, link=/(https?:\/\/\S+|\b[a-z0-9-]+\.(?:com|net|org|io|co|app|shop|store|eg)(?:\/\S*)?)/giu;
function Words({text,links}:{text:string,links:boolean}) {
 return text.split(tag).flatMap((part,at)=>at%2?[<span key={at} className="pv-tag">{part}</span>]:links?part.split(link).map((bit,index)=>index%2?<span key={`${at}-${index}`} className="pv-tag">{bit}</span>:bit):[part]);
}
/** The caption, cut where the channel folds it, with its own word to open it. */
function Caption({text,channel,lead}:{text:string,channel:string,lead?:ReactNode}) {
 const [open,setOpen]=useState(false); const {fold,links}=channelLimits[channel];
 const lines=text.split('\n'), folds=!!fold&&channel!=='x'&&([...text].length>fold||lines.length>3), cut=folds&&!open;
 const shown=cut?[...lines.slice(0,3).join('\n')].slice(0,fold).join('').trimEnd():text;
 if(!text.trim()) return <p className="pv-cap pv-cap--none">{w('previewNoWords')}</p>;
 return <p className="pv-cap" dir="auto">{lead}<Words text={shown} links={links}/>{folds&&<button type="button" onClick={()=>setOpen(!open)}>{cut?w('previewMore'):w('previewLess')}</button>}</p>;
}
/** The post's slides as the channel pages them; `ratio` crops as the channel does. */
function Pictures({content,kit,company,name,most=20}:Shown&{most?:number}) {
 const [at,setAt]=useState(0); const slides=content.slides.slice(0,most), here=Math.min(at,Math.max(0,slides.length-1));
 const empty=!slides.length; const slide=slides[here]??cleanSlide({t:'photo',title:'',art:'none'});
 return <div className="pv-pics">{empty?<div className="pv-nopic" style={{aspectRatio:`${formats[content.format].w}/${formats[content.format].h}`}}><ShellIcon name="image"/><span>{w('previewNoPicture')}</span></div>
  :<Slide slide={slide} format={content.format} kit={kit} name={name} at={here} of={slides.length} src={slide.media?mediaHref(company,slide.media):undefined}/>}
  {slides.length>1&&<>{here>0&&<button type="button" className="pv-turn pv-turn--back" aria-label={w('previewBack')} onClick={()=>setAt(here-1)}><ShellIcon name="forward"/></button>}
   {here<slides.length-1&&<button type="button" className="pv-turn pv-turn--on" aria-label={w('previewOn')} onClick={()=>setAt(here+1)}><ShellIcon name="back"/></button>}
   <span className="pv-dots" aria-hidden="true">{slides.map((_,index)=><i key={index} data-on={index===here||undefined}/>)}</span></>}
 </div>;
}
function Who({name,line,kit}:{name:string,line?:string,kit:Kit}) {
 return <div className="pv-who"><span className="pv-av" style={{background:kit.palette.accent,color:kit.palette.paper}}>{[...name][0]}</span><span><b dir="auto">{name}</b>{line&&<small>{line}</small>}</span><ShellIcon name="dots"/></div>;
}
const Row=({icons}:{icons:(readonly [Parameters<typeof ShellIcon>[0]['name'],string])[]})=><div className="pv-row" aria-hidden="true">{icons.map(([icon,label])=><span key={icon}><ShellIcon name={icon}/>{label}</span>)}</div>;

function Instagram(props:Shown) {
 const {content,kit,name,handle}=props;
 if(content.format==='story'||content.format==='reel') return <Tall {...props} channel="instagram"/>;
 return <article className="pv pv--ig"><Who name={handle} kit={kit}/><Pictures {...props}/>
  <div className="pv-row pv-row--ig" aria-hidden="true"><ShellIcon name="love"/><ShellIcon name="chat"/><ShellIcon name="send"/><ShellIcon name="label"/></div>
  <Caption text={captionFor(content,'instagram')} channel="instagram" lead={<bdi><b>{handle}</b> </bdi>}/><span className="sr-only">{name}</span></article>;
}
/** A reel, a story or a TikTok: the picture fills the phone, the words sit over its foot. */
function Tall({content,kit,company,name,handle,channel}:Shown&{channel:string}) {
 const slide=content.slides[0]; const words=captionFor(content,channel);
 return <article className="pv pv--tall"><div className="pv-pics">{slide?<Slide slide={slide} format="reel" kit={kit} name="" src={slide.media?mediaHref(company,slide.media):undefined}/>:<div className="pv-nopic" style={{aspectRatio:'9/16'}}><ShellIcon name="video"/><span>{w('previewNoPicture')}</span></div>}
  <div className="pv-rail" aria-hidden="true"><ShellIcon name="love"/><ShellIcon name="chat"/><ShellIcon name="label"/><ShellIcon name="send"/></div>
  <div className="pv-over"><b>@{handle}</b>{content.format!=='story'&&<Caption text={words} channel={channel}/>}</div><span className="sr-only">{name}</span></div></article>;
}
function Facebook(props:Shown) {
 const {content,kit,name}=props;
 if(content.format==='story'||content.format==='reel') return <Tall {...props} channel="facebook"/>;
 return <article className="pv"><Who name={name} line={w('previewNow')} kit={kit}/><Caption text={captionFor(content,'facebook')} channel="facebook"/>{content.slides.length>0&&<Pictures {...props} most={10}/>}<Row icons={[['good',w('previewLike')],['chat',w('previewComment')],['forward',w('previewShare')]]}/></article>;
}
function LinkedIn(props:Shown) {
 const {content,kit,name}=props;
 return <article className="pv"><Who name={name} line={w('previewFollowers')} kit={kit}/><Caption text={captionFor(content,'linkedin')} channel="linkedin"/>{content.slides.length>0&&<Pictures {...props}/>}<Row icons={[['good',w('previewLike')],['chat',w('previewComment')],['repeat',w('previewRepost')],['send',w('previewSend')]]}/></article>;
}
function X(props:Shown) {
 const {content,kit,name,handle}=props, text=captionFor(content,'x'), length=lengthOn(text,'x'), over=length>280, shown=[...text];
 return <article className="pv pv--x"><Who name={name} line={`@${handle}`} kit={kit}/>
  {text.trim()?<p className="pv-cap" dir="auto"><Words text={shown.slice(0,280+(text.length-length>0?text.length-length:0)).join('')} links/>{over&&<span className="pv-over280">{shown.slice(280).join('')}</span>}</p>:<p className="pv-cap pv-cap--none">{w('previewNoWords')}</p>}
  {content.slides.length>0&&<div className="pv-round"><Pictures {...props} most={4}/></div>}<Row icons={[['chat',''],['repeat',''],['love',''],['chart','']]}/></article>;
}
function Email({content,kit,company,name}:Shown) {
 const slide=content.slides[0];
 return <article className="pv pv--mail"><header><b dir="auto">{content.title||w('previewNoSubject')}</b><small dir="auto">{name} · {captionFor(content,'email').split('\n')[0].slice(0,80)}</small></header>
  <div className="pv-paper" style={{background:kit.palette.paper,color:kit.palette.ink}}>{slide&&<Slide slide={slide} format="email" kit={kit} name={name} src={slide.media?mediaHref(company,slide.media):undefined}/>}
   <p dir="auto">{captionFor(content,'email')||w('previewNoWords')}</p>{content.link&&<span className="pv-cta" style={{background:kit.palette.accent,color:kit.palette.paper}}>{callsFor(kit,['email'])[0]||w('previewCta')}</span>}</div></article>;
}
function Blog({content,kit,company,name}:Shown) {
 const slide=content.slides[0];
 return <article className="pv pv--blog"><div className="pv-paper" style={{background:kit.palette.paper,color:kit.palette.ink}}>{slide&&<Slide slide={slide} format="article" kit={kit} name={name} src={slide.media?mediaHref(company,slide.media):undefined}/>}
  <h3 dir="auto">{content.title||w('previewNoTitle')}</h3><p dir="auto">{captionFor(content,'blog')||w('previewNoWords')}</p></div></article>;
}
const views:Record<string,(props:Shown)=>ReactNode>={instagram:Instagram,facebook:Facebook,linkedin:LinkedIn,x:X,email:Email,blog:Blog,tiktok:props=><Tall {...props} channel="tiktok"/>};
export function Preview({channel,...props}:Shown&{channel:string}) { const View=views[channel]??Instagram; return <View key={channel} {...props}/>; }

/** A post's picture, small: its first slide, else its words on the Company's paper. */
export function Thumb({content,kit,company,name,still=true}:{content:Content,kit:Kit,company:string,name:string,still?:boolean}) {
 const slide=content.slides[0];
 if(!slide) return <div className="st-nothumb" aria-hidden="true"><ShellIcon name={content.format==='email'?'doc':'image'}/></div>;
 return <Slide slide={slide} format={content.format} kit={kit} name={name} still={still} src={slide.media?mediaHref(company,slide.media):undefined}/>;
}
