'use client';
import { Fragment, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ShellIcon } from '@/components/shell-icon';
import { joinsRuns, otherRuns, scriptIn } from '@/lib/bidi';
import { lineDirection, numberOf, parseDescription, parseInline, todoRuns, type Block, type Inline } from '@/lib/card-description.mjs';

// A Card's description read drawn (spec #831, #835; design-reference-card: deHTML, deReadHTML, deFold): one block per
// line, each in its own direction with its marker on its own start; the count of each run of to-do items sits above it,
// and each item is ticked or not; a Member who may write ticks one in place (#837, onTick). Nothing is
// drawn as HTML, a link leads only to a web page or an email address, and a picture is drawn as its words, never
// loaded. A long description folds after about twelve lines.

const flat=(parts:Inline[]):string=>parts.map(part=>part.t==='text'||part.t==='code'?part.v:part.t==='br'?'\n':flat(part.in)).join('');

// `rtl` is the line's own direction when it has one: the other script's runs in it are isolated, so an English name or
// id in an Arabic line reads in place (#1042). A run is found across bold, struck, italic and links, so «راجع **Google**
// Ads» isolates "Google Ads" as one run and never reads it reversed; inline code is its own isolate already.
function Phrasing({parts,rtl}:{parts:Inline[],rtl?:boolean}):ReactNode {
 const drawn=(part:Inline,index:number|string,inside?:boolean):ReactNode=>{
  if(part.t==='text') return <Fragment key={index}>{part.v}</Fragment>;
  if(part.t==='code') return <code key={index} className="de-c" dir="ltr">{part.v}</code>;
  if(part.t==='br') return <br key={index}/>;
  if(part.t==='b') return <b key={index}><Phrasing parts={part.in} rtl={inside}/></b>;
  if(part.t==='s') return <s key={index}><Phrasing parts={part.in} rtl={inside}/></s>;
  if(part.t==='i') return <i key={index}><Phrasing parts={part.in} rtl={inside}/></i>;
  if(part.t!=='a') return null;
  return part.href?<a key={index} className="de-a" href={part.href} target="_blank" rel="noopener noreferrer nofollow"><Phrasing parts={part.in} rtl={inside}/></a>:<Fragment key={index}><Phrasing parts={part.in} rtl={inside}/></Fragment>;
 };
 if(rtl===undefined) return parts.map((part,index)=>drawn(part,index));
 // Each piece of the line: a run of the other script, a piece that may join two runs, or one that keeps the line's own.
 const pieces:{kind:'run'|'join'|'own',node:ReactNode}[]=[];
 parts.forEach((part,index)=>{
  if(part.t==='text') { otherRuns(part.v,rtl).forEach((bit,at)=>{ if(bit) pieces.push({kind:at%2?'run':joinsRuns(bit,rtl)?'join':'own',node:<Fragment key={`${index}.${at}`}>{bit}</Fragment>}); }); return; }
  if(part.t==='code'||part.t==='br') { pieces.push({kind:'own',node:drawn(part,index)}); return; }
  const text=flat(part.in), script=scriptIn(text,rtl);
  pieces.push(script==='other'?{kind:'run',node:drawn(part,index)}:script==='none'&&joinsRuns(text,rtl)?{kind:'join',node:drawn(part,index)}:{kind:'own',node:drawn(part,index,rtl)});
 });
 const out:ReactNode[]=[];
 for(let at=0;at<pieces.length;at+=1) {
  if(pieces[at].kind!=='run') { out.push(pieces[at].node); continue; }
  let last=at;
  for(let next=at+1;next<pieces.length&&pieces[next].kind!=='own';next+=1) if(pieces[next].kind==='run') last=next;
  out.push(<bdi key={`run${at}`} dir={rtl?'ltr':'rtl'}>{pieces.slice(at,last+1).map(piece=>piece.node)}</bdi>);
  at=last;
 }
 return out;
}

// A Member who may write ticks a to-do in place (#837; design-reference-card: deReadHTML's is-w, the tick box a button):
// `onTick` is given the item's place among the to-do items, its words and the state asked for.
export function CardDescription({body,ui,c,onTick}:{body:string,ui:'rtl'|'ltr',c:(key:string)=>string,onTick?:(index:number,text:string,done:boolean)=>void}) {
 const id=useId();
 const blocks=parseDescription(body); const runs=todoRuns(blocks);
 const todoIndex=new Map(blocks.flatMap((block,at)=>block.t==='todo'?[at]:[]).map((at,index)=>[at,index]));
 const box=useRef<HTMLDivElement>(null); const [fold,setFold]=useState<'none'|'folded'|'open'>('none');
 useLayoutEffect(()=>{ const element=box.current; if(!element||fold==='open') return;
  const line=parseFloat(getComputedStyle(element).lineHeight)||25; const cap=Math.round(line*12);
  element.style.setProperty('--de-cap',`${cap}px`);
  setFold(element.scrollHeight>cap+line*2?'folded':'none'); },[body,fold]);
 if(!blocks.length) return null;
 return <>
  <div ref={box} id={`${id}-de`} className={`de de--read${fold==='folded'?' is-fold':''}`}>
   {blocks.map((block:Block,index:number)=>{
    const run=runs.get(index);
    const own='x' in block?lineDirection(block.x):block.t==='img'?lineDirection(block.alt):block.t==='table'?lineDirection(block.rows.map(row=>row.join(' ')).join(' ')):'';
    const dir=block.t==='code'?'ltr':own||(block.t==='hr'?ui:'auto');
    const count=run&&<div className={`de-prog${run.done===run.total?' is-all':''}`} dir={lineDirection('x' in block?block.x:'')||ui}>
     <span className="de-prog__t num" dir={ui}><bdi dir="ltr">{run.done}/{run.total}</bdi><span className="sr-only"> {c('deTodosDone')}</span></span>
     <span className="bar de-prog__bar" aria-hidden="true"><span className="bar__fill" style={{transform:`scaleX(${run.total?run.done/run.total:0})`}}/></span></div>;
    const attrs={className:'de-b','data-t':block.t,'data-l':block.l,dir};
    let line:ReactNode;
    if(block.t==='hr') line=<div {...attrs}><hr className="de-hr"/></div>;
    else if(block.t==='img') line=<div {...attrs}><p className="de-t de-img-out">{block.alt||block.src}</p></div>;
    else if(block.t==='table') line=<div {...attrs}><div className="de-tw"><table className="de-tbl"><thead><tr>{block.rows[0].map((cell,n)=><th key={n} dir="auto"><Phrasing parts={parseInline(cell)}/></th>)}</tr></thead>
     <tbody>{block.rows.slice(1).map((row,r)=><tr key={r}>{row.map((cell,n)=><td key={n} dir="auto"><Phrasing parts={parseInline(cell)}/></td>)}</tr>)}</tbody></table></div></div>;
    else if(block.t==='code') line=<div {...attrs}><pre className="de-t"><code>{block.x}</code></pre></div>;
    else {
     let mark:ReactNode=null; const label=`${id}-t${index}`;
     if(block.t==='todo') mark=onTick?<button type="button" className="de-box" role="checkbox" aria-checked={!!block.c} aria-labelledby={label}
       onClick={()=>onTick(todoIndex.get(index)??0,block.x,!block.c)}><ShellIcon name="check"/></button>
      :<span className="de-box" role="checkbox" aria-checked={!!block.c} aria-disabled="true" aria-labelledby={label}><ShellIcon name="check"/></span>;
     else if(block.t==='ul') mark=<span className="de-dot" aria-hidden="true"/>;
     else if(block.t==='ol') mark=<span className="de-num num">{numberOf(blocks,index)}.</span>;
     const heading=block.t==='h1'?{role:'heading','aria-level':3}:block.t==='h2'?{role:'heading','aria-level':4}:{};
     line=<div {...attrs} {...block.t==='todo'?{'data-c':block.c?'1':'0'}:{}}>{mark&&<span className="de-g">{mark}</span>}<div className="de-t" id={label} {...heading}><Phrasing parts={parseInline(block.x)} rtl={own?own==='rtl':undefined}/></div></div>;
    }
    return <Fragment key={index}>{count}{line}</Fragment>;
   })}
  </div>
  {fold!=='none'&&<button type="button" className="de-more" aria-controls={`${id}-de`} aria-expanded={fold==='open'} onClick={()=>setFold(fold==='open'?'folded':'open')}><ShellIcon name="chevronDown" className={fold==='open'?'de-more__up':undefined}/><span>{c(fold==='open'?'deShowLess':'deShowMore')}</span></button>}
 </>;
}
