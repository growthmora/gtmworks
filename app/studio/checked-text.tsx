'use client';
import { useMemo, useState, type ReactNode, type Ref } from 'react';
import { ShellIcon } from '@/components/shell-icon';
import { w, type Word } from './words';

type Finding=import('@/lib/studio/check.mjs').Finding;
const channelWord=(channel:string)=>w(`channel_${channel}` as Word);
/** What a finding says, in words. */
export function findingText({rule,values,channel}:Finding):ReactNode {
 const [one,two]=values;
 const said=w(`find_${rule}` as Word,String(one??''),String(two??''),channel?channelWord(channel):'');
 // The words found and the words to use stand out, each in its own direction.
 const parts=said.split(/(“[^”]*”)/);
 return parts.map((part,at)=>part.startsWith('“')?<b key={at} dir="auto">{part}</b>:part);
}

/** A textarea whose words the Brand check marks as they are typed. The marks are a second copy of the text drawn under it. */
export function CheckedText({value,onChange,findings,label,placeholder,readOnly,on,ref,min}:{value:string,onChange:(value:string)=>void,findings:Finding[],label:string,placeholder?:string,readOnly?:boolean,on?:number|null,ref?:Ref<HTMLTextAreaElement>,min?:number}) {
 const pieces=useMemo(()=>{
  const spans=findings.map((find,at)=>({find,at})).filter(({find})=>find.field==='caption'&&find.start!==undefined&&find.end!==undefined&&find.rule!=='fold').sort((a,b)=>a.find.start!-b.find.start!);
  const out:ReactNode[]=[]; let from=0;
  for(const {find,at} of spans) { if(find.start!<from) continue; out.push(value.slice(from,find.start)); out.push(<mark key={at} data-level={find.level} data-on={on===at||undefined}>{value.slice(find.start,find.end)}</mark>); from=find.end!; }
  out.push(value.slice(from)); return out;
 },[value,findings,on]);
 return <div className="st-checked" style={min?{'--checked-min':`${min}px`} as React.CSSProperties:undefined}>
  <div className="st-checked__marks" aria-hidden="true" dir="auto">{pieces}{'\n'}</div>
  <textarea ref={ref} className="st-area" dir="auto" value={value} aria-label={label} placeholder={placeholder} readOnly={readOnly} onChange={event=>onChange(event.target.value)}/>
 </div>;
}

/** The findings under a text, each with its one-press change where there is one. `onChange` takes the changed text;
 * `onElsewhere` puts the right word in where it was found in the post's title or on its picture. */
export function Findings({findings,value,onChange,onElsewhere,onPoint,good}:{findings:Finding[],value:string,onChange?:(value:string)=>void,onElsewhere?:(find:Finding)=>void,onPoint?:(at:number|null)=>void,good?:string}) {
 const [all,setAll]=useState(false);
 if(!findings.length) return good?<p className="st-good"><ShellIcon name="passed"/>{good}</p>:null;
 const shown=all?findings:findings.slice(0,6);
 const fix=(find:Finding)=>{
  if(find.swap===undefined||!onChange) return null;
  if(find.rule==='call') return <button type="button" className="st-btn" onClick={()=>onChange(`${value.replace(/\s+$/,'')}\n\n${find.swap}`)}>{w('findAdd')}</button>;
  if(find.field!=='caption') return onElsewhere?<button type="button" className="st-btn" onClick={()=>onElsewhere(find)}>{w('findSwap')}</button>:null;
  if(find.start===undefined||find.end===undefined) return null;
  return <button type="button" className="st-btn" onClick={()=>onChange(value.slice(0,find.start)+cased(value.slice(find.start,find.end),find.swap!)+value.slice(find.end))}>{w('findSwap')}</button>;
 };
 return <><ul className="st-finds">{shown.map((find,at)=><li key={`${find.rule}-${find.channel??''}-${find.start??at}-${at}`} className="st-find" data-level={find.level} onMouseEnter={()=>onPoint?.(at)} onMouseLeave={()=>onPoint?.(null)}>
  <ShellIcon name={find.level==='fix'?'alert':'bulb'}/><span>{find.field==='slides'&&find.values.length>0&&find.rule!=='slides'?<>{w('findOnPicture')} </>:find.field==='title'?<>{w('findInTitle')} </>:null}{findingText(find)}</span>{fix(find)}</li>)}</ul>
  {findings.length>6&&!all&&<button type="button" className="st-btn st-btn--quiet" onClick={()=>setAll(true)}>{w('findMore',findings.length-6)}</button>}</>;
}
// A word put in place of another starts the way it did: capital for capital.
export const cased=(old:string,next:string)=>/^\p{Lu}/u.test(old)&&/^\p{Ll}/u.test(next)?next[0].toUpperCase()+next.slice(1):next;
