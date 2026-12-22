import type { CSSProperties, ReactNode } from 'react';
import { contrast } from '@/lib/studio/brand.mjs';
import { formats, groundOf, seedOf } from '@/lib/studio/slides.mjs';

// One slide of a post, drawn in its Company's palette and typeface (lab). Every style is inline and every length is in the
// slide's own unit (--u), so the same drawing is a thumbnail in the calendar, the picture on a preview phone and, at its
// real pixel size, the PNG a person downloads (app/studio/save-slide.ts): there is one drawing, never two that drift.
// The palette's colours are the Company's, not gtmworks's, so none of this is a token of DESIGN.md.

type Kit=import('@/lib/studio/brand.mjs').Kit;
export type SlideSpec=import('@/lib/studio/slides.mjs').Slide;
type Face={title:string,titleWeight:number,titleTrack:string,titleLead:number,titleSize:number,text:string,textWeight:number,caps?:boolean};
const faces:Record<string,Face>={
 modern:{title:"'GW Bricolage','GW Readex',sans-serif",titleWeight:650,titleTrack:'-0.035em',titleLead:1.02,titleSize:1,text:"'GW Bricolage','GW Readex',sans-serif",textWeight:420},
 editorial:{title:"'GW Fraunces','GW Markazi',serif",titleWeight:480,titleTrack:'-0.03em',titleLead:1.04,titleSize:1.02,text:"'GW Readex',sans-serif",textWeight:340},
 poster:{title:"'GW Anton','GW Lalezar',sans-serif",titleWeight:400,titleTrack:'-0.005em',titleLead:1.06,titleSize:1.22,text:"'GW Readex',sans-serif",textWeight:380,caps:true},
 arabic:{title:"'GW Readex',sans-serif",titleWeight:640,titleTrack:'-0.025em',titleLead:1.14,titleSize:.92,text:"'GW Readex',sans-serif",textWeight:360},
};
const u=(n:number)=>`calc(var(--u) * ${Math.round(n*100)/100})`;
const arabic=/[\u0600-\u06FF]/;
// The way a slide reads: its own first letter's, so an Arabic slide starts at the right whatever page it is on.
const wayOf=(text:string):'rtl'|'ltr'=>{ const first=/[A-Za-z\u00C0-\u024F\u0600-\u06FF]/.exec(text)?.[0]; return first&&arabic.test(first)?'rtl':'ltr'; };

/** The largest size a text takes in a box of a width and a height, all in units: counted from its letters, so a slide is
 * drawn right the first time, on the server too, with nothing measured. */
function fitted(text:string,width:number,height:number,lead:number,most:number,least:number,narrow=1) {
 const longest=Math.max(1,...text.split(/\s+/).map(word=>word.length));
 for(let size=most;size>least;size-=.4) {
  const letter=size*.53*narrow, perLine=Math.floor(width/letter);
  if(longest>perLine) continue;
  let lines=1, used=0;
  for(const word of text.split(/\s+/)) { if(used&&used+1+word.length>perLine) { lines++; used=word.length; } else used+=used?1+word.length:word.length; }
  if(lines*size*lead<=height) return size;
 }
 return least;
}

// ---- the art ----
type Art={w:number,h:number,seed:number,one:string,two:string,back:string};
const roll=(seed:number)=>{ let at=seed||1; return ()=>{ at=Math.imul(at^at>>>15,2246822519)>>>0; at=Math.imul(at^at>>>13,3266489917)>>>0; return ((at^=at>>>16)>>>0)/4294967296; }; };
function arcs({w,h,seed,one,two}:Art) {
 const right=seed%2===0, most=Math.min(w*.98,h*1.02), rings=5+seed%3;
 return Array.from({length:rings},(_,at)=>{ const r=most*(1-at/rings); return <circle key={at} cx={right?w:0} cy={0} r={r} fill={at%2?two:one} opacity={at%2?1:.96}/>; });
}
function sun({w,h,seed,one,two}:Art) {
 const r=Math.min(w,h)*.36, cx=w*(.56+seed%3*.08), cy=h*.52;
 return <><circle cx={cx} cy={cy} r={r} fill={one}/>{Array.from({length:6},(_,at)=><rect key={at} x={0} y={cy+r*(.12+at*.17)} width={w} height={r*(.035+at*.022)} fill={two}/>)}</>;
}
function waves({w,h,seed,one,two,back}:Art) {
 const lines=9;
 return Array.from({length:lines},(_,at)=>{ const y=h*(.12+at/lines*.86), a=h*.06, k=(seed%5+3)*.12;
  const d=Array.from({length:25},(_,x)=>`${x?'L':'M'}${(w*x/24).toFixed(2)} ${(y+Math.sin(x*.52+at*k)*a*(.5+at/lines)).toFixed(2)}`).join('');
  return <path key={at} d={d} fill="none" stroke={at%3===1?two:one} strokeWidth={h*(.022+at*.004)} strokeLinecap="round" opacity={back?1:1}/>; });
}
function dots({w,h,seed,one,two}:Art) {
 const step=w/11, rows=Math.ceil(h/step), out:ReactNode[]=[], cx=seed%2?w*.2:w*.8, cy=h*.25;
 for(let y=0;y<rows;y++) for(let x=0;x<11;x++) { const px=step*(x+.5), py=step*(y+.5), near=1-Math.min(1,Math.hypot(px-cx,py-cy)/(w*.85));
  if(near>.06) out.push(<circle key={`${x}-${y}`} cx={px} cy={py} r={step*.47*near} fill={(x+y+seed)%7===0?two:one}/>); }
 return out;
}
function blocks({w,h,seed,one,two,back}:Art) {
 // As many squares across as let whole rows of them fill the height.
 const across=[4,5,3,6].reduce((best,one)=>{ const off=(count:number)=>Math.abs(h*count/w-Math.round(h*count/w)); return off(one)+.04<off(best)?one:best; },4);
 const size=w/across, down=Math.max(1,Math.ceil(h/size-.12)), next=roll(seed), out:ReactNode[]=[];
 for(let y=0;y<down;y++) for(let x=0;x<across;x++) {
  const kind=Math.floor(next()*6), flip=next()>.5, a=flip?one:two, b=flip?two:one, X=x*size, Y=h-(y+1)*size, turn=Math.floor(next()*4)*90;
  const inside=kind===0?<rect x={-.06} y={-.06} width={size+.12} height={size+.12} fill={a}/>
   :kind===1?<><rect x={-.06} y={-.06} width={size+.12} height={size+.12} fill={a}/><circle cx={size/2} cy={size/2} r={size*.32} fill={back}/></>
   :kind===2?<path d={`M0 0H${size}A${size} ${size} 0 0 1 0 ${size}Z`} fill={a}/>
   :kind===3?<><path d={`M0 0A${size/2} ${size/2} 0 0 0 ${size} 0Z`} fill={a}/><path d={`M0 ${size/2}A${size/2} ${size/2} 0 0 0 ${size} ${size/2}Z`} fill={b}/></>
   :kind===4?<path d={`M0 0L${size} ${size}H0Z`} fill={a}/>:<circle cx={size/2} cy={size/2} r={size/2} fill={b}/>;
  out.push(<g key={`${x}-${y}`} transform={`translate(${X} ${Y}) rotate(${turn} ${size/2} ${size/2})`}>{inside}</g>);
 }
 return out;
}
function petals({w,h,seed,one,two}:Art) {
 const r=Math.min(w,h)*.52, cx=w*(seed%2?.7:.32), cy=h*.44, count=8+seed%3*2;
 return <>{Array.from({length:count},(_,at)=><ellipse key={at} cx={cx} cy={cy-r*.52} rx={r*.17} ry={r*.48} fill={at%2?two:one} transform={`rotate(${at*360/count} ${cx} ${cy})`}/>)}<circle cx={cx} cy={cy} r={r*.14} fill={two}/></>;
}
const drawings:Record<string,(art:Art)=>ReactNode>={arcs,sun,waves,dots,blocks,petals};
function ArtOf({name,style,...art}:Art&{name:string,style:CSSProperties}) {
 const draw=drawings[name]; if(!draw) return null;
 return <svg viewBox={`0 0 ${art.w} ${art.h}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true" style={{display:'block',overflow:'hidden',...style}}>{draw(art)}</svg>;
}

export const mediaHref=(company:string,name:string)=>`/api/studio/media/${company}/${name}`;
const moving=(name:string)=>/\.(mp4|webm)$/.test(name);

/** `src`: where the slide's own picture is, when it has one. `px`: drawn at the format's real pixels, for the saved file. */
export function Slide({slide,format,kit,name,at=0,of=1,src,px=false,still=false}:{slide:SlideSpec,format:string,kit:Kit,name:string,at?:number,of?:number,src?:string,px?:boolean,still?:boolean}) {
 const frame=formats[format]??formats.post, face=faces[kit.face]??faces.modern, wide=frame.w>frame.h, tall=frame.h/frame.w>1.5;
 const W=frame.w/frame.unit, H=frame.h/frame.unit;
 const said=[slide.title,slide.body,...slide.items,slide.kicker].join(' '), way=wayOf(said);
 const picture=src&&['photo','split'].includes(slide.t)?src:undefined;
 // A photo slide with no photo yet is drawn with the art, so a draft never looks broken.
 const art=slide.art!=='none'?slide.art:['photo','split'].includes(slide.t)&&!picture?'blocks':'none';
 const over=slide.t==='photo'&&!!picture;
 const ground=groundOf(kit.palette,slide.ground);
 const words=over?'#FFFFFF':ground.words, back=over?'#111111':ground.back;
 // On a photo no colour of the palette is sure to be read, so the small line is white like the words.
 const mark=over?words:ground.art.find(colour=>contrast(colour,back)>=3)??words;
 const seed=seedOf(`${slide.title}${at}`), pad=W*.074, foot=9.5;
 const artBox={one:ground.art[0],two:ground.art[1],back:ground.back,seed};
 const isArabic=arabic.test(slide.title), lead=face.titleLead*(isArabic?1.22:1), track=isArabic?'normal':face.titleTrack, narrow=face.caps&&!isArabic?.86:1;
 const caps=face.caps&&!isArabic?'uppercase' as const:undefined;
 const title=(width:number,height:number,most:number,least=4.2,text=slide.title):CSSProperties=>({margin:0,fontFamily:face.title,fontWeight:face.titleWeight,letterSpacing:track,lineHeight:lead,textTransform:caps,textWrap:'balance',overflowWrap:'break-word',whiteSpace:'pre-line',
  fontSize:u(fitted(text,width,height,lead,most*face.titleSize,least,narrow))});
 const text=(size:number,strong=false):CSSProperties=>({margin:0,fontFamily:face.text,fontWeight:strong?face.textWeight+180:face.textWeight,fontSize:u(size),lineHeight:1.42,whiteSpace:'pre-line',textWrap:'pretty',letterSpacing:'normal'});
 const kicker=slide.kicker&&slide.t!=='event'?<p style={{...text(3.2,true),color:mark,letterSpacing:arabic.test(slide.kicker)?'normal':'0.01em'}}>{slide.kicker}</p>:null;
 const body=(size=3.9)=>slide.body?<p style={{...text(size),opacity:.86}}>{slide.body}</p>:null;
 const inner=W-pad*2, room=H-pad*2-foot;

 let content:ReactNode, artwork:ReactNode=null;
 const column=(style:CSSProperties,children:ReactNode)=><div style={{position:'absolute',insetInline:u(pad),top:u(pad),bottom:u(pad+foot),display:'flex',flexDirection:'column',gap:u(3),...style}}>{children}</div>;
 if(slide.t==='quote') {
  content=column({justifyContent:'center'},<>
   <svg viewBox="0 0 48 34" aria-hidden="true" style={{width:u(14),height:u(10),flex:'none',transform:way==='rtl'?'scaleX(-1)':undefined}}><path d="M0 34V20C0 8 7 1 19 0v7c-6 1-9 4-9 9h9v18zM28 34V20C28 8 35 1 47 0v7c-6 1-9 4-9 9h9v18z" fill={mark}/></svg>
   <p style={title(wide?inner*.86:inner,room*.66,wide?9:9.6)}>{slide.title}</p>
   {slide.body&&<p style={{...text(3.4),opacity:.8}}>{slide.body}</p>}</>);
  if(art!=='none') artwork=<ArtOf name={art} {...artBox} w={W} h={H*.2} style={{position:'absolute',insetInline:0,top:0,width:'100%',height:'20%'}}/>;
 } else if(slide.t==='number') {
  const big=slide.title.length<=2?62:slide.title.length<=4?40:slide.title.length<=7?25:15;
  content=column({justifyContent:'flex-end',gap:u(2)},<>{kicker}
   <p style={{...title(inner,room,big),fontSize:u((wide?.7:1)*big*(face.caps?1:.94)),lineHeight:.92,letterSpacing:isArabic?'normal':'-0.05em',color:mark,whiteSpace:'nowrap'}}>{slide.title}</p>
   <p style={title(inner,room*.42,wide?6.4:7.4,3.4,slide.body)}>{slide.body}</p></>);
  if(art!=='none') artwork=<ArtOf name={art} {...artBox} w={W*.5} h={W*.5} style={{position:'absolute',insetInlineEnd:0,top:0,width:'50%'}}/>;
 } else if(slide.t==='list') {
  const items=slide.items.filter(item=>item.trim()), rows=Math.max(1,items.length), size=Math.min(6.4,room*.5/(rows*2.3)*.62,rows*Math.max(...items.map(item=>item.length),1)>110?4.4:6.4);
  content=column({justifyContent:'space-between'},<><div style={{display:'grid',gap:u(2.6)}}>{kicker}<p style={title(inner,room*.36,wide?8:13)}>{slide.title}</p></div>
   <ol style={{listStyle:'none',margin:0,padding:0,display:'grid'}}>{items.map((item,index)=><li key={index} style={{display:'flex',alignItems:'baseline',gap:u(3),padding:`${u(1.9)} 0`,borderTop:`max(1px, ${u(.22)}) solid ${words}33`}}>
    <span style={{...text(size*.72,true),color:mark,minWidth:u(4),fontVariantNumeric:'tabular-nums'}}>{isArabic?(index+1).toLocaleString('ar-EG'):index+1}</span><span style={text(size)}>{item}</span></li>)}</ol></>);
 } else if(slide.t==='event') {
  const top=wide?0:.42;
  artwork=art==='none'?null:<ArtOf name={art} {...artBox} w={wide?W*.4:W} h={wide?H:H*top} style={wide?{position:'absolute',insetInlineEnd:0,top:0,width:'40%',height:'100%'}:{position:'absolute',insetInline:0,top:0,width:'100%',height:`${top*100}%`}}/>;
  const free=art==='none'?room:wide?room:H*(1-top)-pad-foot-3;
  content=column({justifyContent:'flex-end',gap:u(3.2),...(wide&&art!=='none'?{insetInlineEnd:'44%'}:{})},<>
   {slide.kicker&&<p style={{...text(3.5,true),alignSelf:'flex-start',padding:`${u(1.3)} ${u(2.8)}`,borderRadius:u(9),background:words,color:back}}>{slide.kicker}</p>}
   <p style={title(wide&&art!=='none'?W*.5:inner,free*.56,wide?8.6:11)}>{slide.title}</p>{body()}</>);
 } else if(slide.t==='photo'||slide.t==='split'||slide.t==='headline') {
  const full=slide.t==='photo'&&over, share=slide.t==='split'?.56:tall?.5:.46;
  // eslint-disable-next-line @next/next/no-img-element -- saved into a PNG as it is drawn, which an optimized image is not
  const shown=picture?(moving(picture)?<video src={picture} muted loop autoPlay={!still} playsInline aria-hidden="true" style={{width:'100%',height:'100%',objectFit:'cover',display:'block'}}/>:<img src={picture} alt="" style={{width:'100%',height:'100%',objectFit:'cover',display:'block'}}/>):null;
  if(full) artwork=<div style={{position:'absolute',inset:0}}>{shown}{said.trim()&&<div style={{position:'absolute',inset:0,background:'linear-gradient(to top, rgba(0,0,0,.78) 0%, rgba(0,0,0,.42) 34%, rgba(0,0,0,0) 66%)'}}/>}</div>;
  else if(shown||art!=='none') {
   const place:CSSProperties=wide?{position:'absolute',insetInlineEnd:0,top:0,width:'42%',height:'100%'}:{position:'absolute',insetInline:0,top:0,width:'100%',height:`${share*100}%`};
   artwork=shown?<div style={{...place,overflow:'hidden'}}>{shown}</div>:<ArtOf name={art} {...artBox} w={wide?W*.42:W} h={wide?H:H*share} style={place}/>;
  }
  const free=full||!artwork?room:wide?room:H*(1-share)-pad-foot-4;
  content=column({justifyContent:artwork||full?'flex-end':'space-between',...(wide&&artwork&&!full?{insetInlineEnd:'46%'}:{})},<>
   {kicker??(!artwork?<span/>:null)}
   <div style={{display:'grid',gap:u(2.6)}}><p style={title(wide&&artwork?W*.48:inner,free*(slide.body?.66:.86),full?10.5:artwork?12:tall?16:15.5)}>{slide.title}</p>{body(artwork?3.5:4)}</div></>);
 }
 const shell:CSSProperties={position:'relative',overflow:'hidden',width:px?`${frame.w}px`:'100%',height:px?`${frame.h}px`:undefined,aspectRatio:px?undefined:`${frame.w} / ${frame.h}`,background:back,color:words,containerType:px?undefined:'inline-size',textAlign:'start'};
 return <div dir={way} lang={isArabic?'ar':undefined} style={shell}>
  <div style={{position:'absolute',inset:0,'--u':px?`${frame.unit}px`:`${100*frame.unit/frame.w}cqw`} as CSSProperties}>
   {artwork}{content}
   <div style={{position:'absolute',insetInline:u(pad),bottom:u(pad*.8),display:'flex',alignItems:'center',justifyContent:'space-between',gap:u(3),...text(2.8,true)}}>
    <span dir="auto">{name}</span>
    {of>1&&<span style={{display:'inline-flex',alignItems:'center',gap:u(1.4),fontVariantNumeric:'tabular-nums'}}>{at+1}/{of}{at<of-1&&<svg viewBox="0 0 20 12" aria-hidden="true" style={{width:u(4.4),transform:way==='rtl'?'scaleX(-1)':undefined}}><path d="M1 6h17M13 1l5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg>}</span>}
   </div>
  </div>
 </div>;
}

/** The typefaces every slide is set in, asked for once per page that draws one. */
// eslint-disable-next-line @next/next/no-css-tags -- a file of public/, read again as text when a slide is saved (save-slide.ts)
export const SlideFonts=()=><link rel="stylesheet" href="/fonts/studio/faces.css" precedence="default"/>;
