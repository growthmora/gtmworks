'use client';
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { daily, isMoney, type Measure, type Row, type Window } from '@/lib/results/figures.mjs';
import { channelName, dayText, figureText, number, w, type Word } from './words';

// One measure day by day (lab): the period as a line in the accent, the days before it as a quiet one behind, and a dot under
// each day a post went out, so a jump can be read beside what caused it. The pointer, a finger or the arrow keys read a
// day whole; the same figures are there as a table.
export type Out={day:string,title:string,id:string};
const nice=(most:number,whole:boolean)=>{ if(!(most>0)) return whole?2:1; const step=10**Math.floor(Math.log10(most)); return [1,1.5,2,2.5,3,4,5,6,8,10].map(one=>one*step).find(one=>one>=most*1.02&&(!whole||one%2===0))??10*step; };
const short=(value:number)=>value>=10000?new Intl.NumberFormat('en-GB',{notation:'compact',maximumFractionDigits:1}).format(value):number(value,value<10?1:0);
/** The line through the days that have a figure, broken where one was not given. */
const pathOf=(points:({x:number,y:number}|null)[])=>{ let path='', pen=false; for(const point of points) { if(!point) { pen=false; continue; } path+=`${pen?'L':'M'}${point.x.toFixed(1)} ${point.y.toFixed(1)}`; pen=true; } return path; };

export function Trend({rows,window:span,measure,currency,out}:{rows:Row[],window:Window,measure:Measure,currency:string,out:Out[]}) {
 const box=useRef<HTMLDivElement>(null); const [[width,tallest],setSize]=useState([720,0]); const [at,setAt]=useState<number|null>(null); const [table,setTable]=useState(false);
 useEffect(()=>{ const held=box.current; if(!held) return; const watch=new ResizeObserver(([one])=>setSize([Math.max(280,one.contentRect.width),one.contentRect.height])); watch.observe(held); return ()=>watch.disconnect(); },[table]);
 const now=daily(rows,span,measure), was=daily(rows,span.was,measure), many=now.length;
 const most=nice(Math.max(0,...now.map(one=>one.value??0),...was.map(one=>one.value??0)),!isMoney(measure));
 const narrow=width<520, height=narrow?210:Math.max(250,Math.min(460,tallest)), left=narrow?38:46, right=14, top=12, bottom=40, plot=width-left-right, tall=height-top-bottom;
 const x=(i:number)=>left+(many<2?plot/2:plot*i/(many-1)), y=(value:number)=>top+tall*(1-value/most);
 const line=(points:typeof now)=>points.map((one,i)=>one.value===null?null:{x:x(i),y:y(one.value)});
 const drawn=line(now), path=pathOf(drawn), told=drawn.flatMap((point,i)=>point?[i]:[]), end=told[told.length-1];
 const posts=new Map<string,Out[]>(); for(const one of out) posts.set(one.day,[...(posts.get(one.day)??[]),one]);
 const labels=narrow?4:7, every=Math.max(1,Math.ceil(many/labels));
 const find=(event:PointerEvent<SVGSVGElement>)=>{ const area=event.currentTarget.getBoundingClientRect(); setAt(Math.min(many-1,Math.max(0,Math.round((event.clientX-area.left-left)/(plot/Math.max(1,many-1)))))); };
 const key=(event:KeyboardEvent)=>{ const step=event.key==='ArrowRight'?1:event.key==='ArrowLeft'?-1:event.key==='Home'?-many:event.key==='End'?many:0; if(event.key==='Escape') setAt(null); if(!step) return; event.preventDefault(); setAt(Math.min(many-1,Math.max(0,(at??(step>0?-1:many))+step))); };
 const name=w(`measure_${measure}` as Word), day=at===null?null:now[at];
 const parts=day?rows.filter(row=>row.day===day.day).flatMap(row=>{ const [{value}]=daily([row],{from:row.day,to:row.day},measure); return value===null?[]:[{channel:row.channel,value}]; }).sort((a,b)=>b.value-a.value).slice(0,4):[];
 const label=w('chartOf',name,dayText(span.from),dayText(span.to));
 return <figure className="rs-trend"><figcaption className="rs-legend"><span><i data-now/>{w('chartNow',span.days)}</span>{was.some(one=>one.value!==null)&&<span><i/>{w('chartWas',span.days)}</span>}{out.some(one=>one.day>=span.from&&one.day<=span.to)&&<span><i data-dot/>{w('chartPosts')}</span>}<button type="button" className="st-btn st-btn--quiet" aria-pressed={undefined} onClick={()=>{ setAt(null); setTable(!table); }}>{w(table?'asChart':'asTable')}</button></figcaption>
  {table?<div className="rs-tablebox" tabIndex={0} role="region" aria-label={label}><table className="rs-table"><thead><tr><th scope="col">{w('measure_day')}</th><th scope="col">{name}</th><th scope="col">{w('chartWas',span.days)}</th></tr></thead><tbody>{[...now.keys()].reverse().map(i=><tr key={now[i].day}><th scope="row">{dayText(now[i].day,{weekday:'short',day:'numeric',month:'short'})}</th><td className="num">{figureText(now[i].value,measure,currency)}</td><td className="num">{figureText(was[i].value,measure,currency)}</td></tr>)}</tbody></table></div>
  :<div ref={box} className="rs-plot">
   <svg width={width} height={height} role="img" aria-label={label} tabIndex={0} onKeyDown={key} onBlur={()=>setAt(null)} onPointerMove={find} onPointerDown={find} onPointerLeave={event=>{ if(event.pointerType==='mouse') setAt(null); }}>
    {[0,.5,1].map(share=><g key={share}><line className="rs-grid" x1={left} x2={width-right} y1={y(most*share)} y2={y(most*share)}/><text className="rs-tick num" x={left-8} y={y(most*share)+4} textAnchor="end">{short(most*share)}</text></g>)}
    {now.map((one,i)=>(many-1-i)%every===0&&<text key={one.day} className="rs-tick" x={x(i)} y={height-4} textAnchor={i===many-1?'end':i===0?'start':'middle'}>{dayText(one.day)}</text>)}
    <path className="rs-was" d={pathOf(line(was))}/>
    {told.length>1&&told[told.length-1]-told[0]+1===told.length&&<path className="rs-wash" d={`${path}L${x(end)} ${y(0)}L${x(told[0])} ${y(0)}Z`}/>}
    <path className="rs-now" d={path}/>
    {told.filter(i=>drawn[i-1]===null&&drawn[i+1]===null||many<=7).map(i=><circle key={i} className="rs-mark" cx={drawn[i]!.x} cy={drawn[i]!.y} r={3}/>)}
    {end!==undefined&&at===null&&<circle className="rs-mark" cx={drawn[end]!.x} cy={drawn[end]!.y} r={4.5}/>}
    {now.map((one,i)=>posts.has(one.day)&&<circle key={one.day} className="rs-post" cx={x(i)} cy={height-bottom+13} r={at===i?4:3}/>)}
    {at!==null&&<><line className="rs-cross" x1={x(at)} x2={x(at)} y1={top} y2={height-bottom}/>{drawn[at]&&<circle className="rs-mark" cx={drawn[at]!.x} cy={drawn[at]!.y} r={5}/>}</>}
   </svg>
   {at!==null&&day&&<div className="rs-tip" role="status" data-end={x(at)>width/2||undefined} style={x(at)>width/2?{insetInlineEnd:width-x(at)+12}:{insetInlineStart:x(at)+12}}>
    <p className="rs-tip__d">{dayText(day.day,{weekday:'long',day:'numeric',month:'long'})}</p><p className="rs-tip__v">{figureText(day.value,measure,currency)}</p>
    {was[at].value!==null&&<p className="rs-tip__w">{w('chartBefore',figureText(was[at].value,measure,currency))}</p>}
    {parts.length>1&&<ul>{parts.map(one=><li key={one.channel}><span dir="auto">{channelName(one.channel)}</span><b className="num">{figureText(one.value,measure,currency)}</b></li>)}</ul>}
    {posts.has(day.day)&&<p className="rs-tip__p"><i data-dot/>{w('wentOut')} <bdi>{posts.get(day.day)!.map(one=>one.title).join(', ')}</bdi></p>}</div>}
  </div>}</figure>;
}
/** A small line of the same days, for a figure's tile: the shape alone, no figure read from it. */
export function Spark({rows,window:span,measure}:{rows:Row[],window:Window,measure:Measure}) {
 const days=daily(rows,span,measure), size=Math.max(1,Math.ceil(days.length/14)), points:(number|null)[]=[];
 for(let i=0;i<days.length;i+=size) { const some=days.slice(i,i+size).flatMap(one=>one.value===null?[]:[one.value]); points.push(some.length?some.reduce((a,b)=>a+b,0)/some.length:null); }
 const told=points.flatMap(one=>one===null?[]:[one]); if(told.length<2) return null;
 const most=Math.max(...told), least=Math.min(...told,most*.5), path=pathOf(points.map((one,i)=>one===null?null:{x:1+i*78/(points.length-1),y:23-(one-least)/(most-least||1)*20}));
 return <svg className="rs-spark" viewBox="0 0 80 26" preserveAspectRatio="none" aria-hidden="true"><path d={path}/></svg>;
}
