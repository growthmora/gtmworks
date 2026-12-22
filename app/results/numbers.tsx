'use client';
import { useMemo, useState, type ReactNode } from 'react';
import Link from '@/lib/link';
import { ShellIcon } from '@/components/shell-icon';
import { toast } from '@/app/toast';
import { better, byChannel, figure, goalsNow, isMoney, measures, saysOf, windowOf, type Measure, type Row } from '@/lib/results/figures.mjs';
import { standout, whatWorks, type Group } from '@/lib/studio/learn.mjs';
import { placeIn, postName, type Post } from '@/lib/studio/posts.mjs';
import type { Kit } from '@/lib/studio/brand.mjs';
import { AgentsFigures } from '@/app/c/[slug]/numbers/numbers-board';
import { Thumb } from '../studio/previews';
import { w as studioWord, type Word as StudioWord } from '../studio/words';
import { AddNumbers, GoalsForm, sendResults, type Way } from './add';
import { Spark, Trend, type Out } from './chart';
import { channelName, dayText, figureText, number, w, wn, type Word } from './words';

// The Numbers page (lab): what the Company's marketing brought in, whoever brought the figures here: a person's sheet, a
// typed day, or an Agent that reads the account. The four figures choose what the one chart shows; beside it stand what the figures
// say in plain words and the month's goals; below, each channel and what the Company's own posts teach. Then, as before,
// the Agents' work, what waits on the reader and the Agents' week, which the server draws (`children`).
export type Keep={id:string,person:string|null,agent:string|null,source:'pasted'|'typed'|'agent',rows:number,first:string,last:string,at:string,undone:boolean};
export type Results={rows:Row[],goals:Record<string,number>,currency:string,keeps:Keep[]};
export type Days=7|30|90;
type Place={company:string,slug:string,name:string,kit:Kit,today:string,zone:string,canWrite:boolean,manage:boolean,people:{id:string,name:string}[],agents:{id:string,name:string,main:boolean}[]};

export function NumbersBoard({place,first,posts,period,children}:{place:Place,first:Results,posts:Post[],period:Days,children:ReactNode}) {
 const [results,setResults]=useState(first), [days,setDays]=useState<Days>(period), [measure,setMeasure]=useState<Measure>('leads'), [adding,setAdding]=useState<Way|null>(null), [goaling,setGoaling]=useState(false);
 const {rows,goals,currency,keeps}=results, {today,kit,zone,canWrite,manage}=place, span=useMemo(()=>windowOf(rows,today,days),[rows,today,days]);
 const pick=(next:Days)=>{ setDays(next); const url=new URL(location.href); if(next===30) url.searchParams.delete('period'); else url.searchParams.set('period',String(next)); history.replaceState(null,'',url); };
 const out=useMemo<Out[]>(()=>posts.flatMap(post=>post.status==='published'&&(post.publishedAt??post.at)?[{id:post.id,title:postName(post.content),day:placeIn((post.publishedAt??post.at)!,zone).day}]:[]),[posts,zone]);
 const works=useMemo(()=>whatWorks(posts,zone),[posts,zone]);
 const spelled=(value:string|number)=>typeof value==='string'&&value.startsWith('¤')?figureText(Number(value.slice(1)),'costPerLead',currency):typeof value==='number'?number(value):value;
 const says:{key:string,tone:string,node:ReactNode}[]=saysOf(rows,span,goals,today).map(one=>{ const text=w(`says_${one.key}` as Word,...one.values.map(spelled)); const [before,after]=text.split('{c}'); return {key:one.key,tone:one.tone,node:after===undefined?text:<>{before}<b dir="auto">{channelName(one.channel??'')}</b>{after}</>}; });
 const pillar=standout(works.pillar), part=standout(works.part);
 if(pillar&&says.length<4) says.push({key:'post',tone:'good',node:w('says_post',kit.pillars.find(one=>one.key===pillar.key)?.name??pillar.key,number(pillar.lift,1))});
 if(part&&says.length<4) says.push({key:'time',tone:'good',node:w('says_time',w(`part_${part.key}` as Word),number(part.lift,1))});
 const channels=[...new Set([...byChannel(rows,span).map(one=>one.channel),...rows.map(row=>row.channel),...kit.rhythm.channels])];
 const month=dayText(today,{month:'long'});
 return <><header className="rs-head"><h1>{w('title')}</h1><div className="st-seg" role="group" aria-label={w('period')}>{([7,30,90] as const).map(one=><button key={one} type="button" aria-pressed={days===one} onClick={()=>pick(one)}>{w(`days_${one}`)}</button>)}</div>
   {canWrite&&rows.length>0&&<button type="button" className="st-btn st-btn--primary" onClick={()=>setAdding('paste')}><ShellIcon name="plus"/>{w('add')}</button>}</header>
  {rows.length?<>
   <div className="rs-top">
    <section className="st-card rs-main"><div className="rs-tiles" role="group" aria-label={w('figures')}>{measures.map(one=>{ const {value,change}=figure(rows,span,one), good=change===null||Math.abs(change)<.005||!better[one]?undefined:Math.sign(change)===better[one]?'good':'bad';
     return <button key={one} type="button" className="rs-tile" aria-pressed={measure===one} onClick={()=>setMeasure(one)}><span className="rs-tile__l">{w(`measure_${one}`)}</span><Spark rows={rows} window={span} measure={one}/>
      <span className="rs-tile__v" data-none={value===null||undefined}>{value===null?w('none'):<>{isMoney(one)&&currency&&<small>{currency}</small>}{figureText(value,one,'')}</>}</span>
      <span className="rs-tile__c" data-tone={good}>{change===null?w('noneBefore'):Math.abs(change)<.005?w('same'):<><ShellIcon name={change>0?'up':'arrowDown'}/>{w(change>0?'changeUp':'changeDown',number(Math.abs(change)*100))} <span className="sr-only">{w('changeThan',days)}</span></>}</span></button>; })}</div>
     <Trend rows={rows} window={span} measure={measure} currency={currency} out={out}/></section>
    <div className="rs-side"><section className="st-card" aria-labelledby="rs-says"><div className="st-card__h"><h2 id="rs-says">{w('says')}</h2></div>{says.length?<ul className="rs-says">{says.map(one=><li key={one.key} data-tone={one.tone}><ShellIcon name={one.tone==='good'?'passed':one.tone==='bad'?'alert':'bulb'}/><span>{one.node}</span></li>)}</ul>:<p className="rs-note">{w('saysNone')}</p>}</section>
     <section className="st-card" aria-labelledby="rs-goals"><div className="st-card__h"><h2 id="rs-goals">{w('goals',month)}</h2>{manage&&Object.keys(goals).length>0&&<button type="button" className="st-btn st-btn--quiet rs-end" onClick={()=>setGoaling(true)}>{w('goalsEdit')}</button>}</div>
      {Object.keys(goals).length?<Goals rows={rows} goals={goals} today={today} currency={currency}/>:<div className="rs-note"><p>{w('goalsNone')}</p>{manage&&<button type="button" className="st-btn" onClick={()=>setGoaling(true)}>{w('goalsSet')}</button>}</div>}</section></div></div>
   <section className="st-card" aria-labelledby="rs-channels"><div className="st-card__h"><h2 id="rs-channels">{w('channels')}</h2></div><Channels rows={rows} window={span} currency={currency}/><Kept keeps={keeps} place={place} onBack={setResults}/></section>
  </>:<Empty place={place} onWay={setAdding}/>}
  <Works works={works} place={place}/>
  <AgentsFigures company={place.company} slug={place.slug} period={String(days) as '7'|'30'|'90'} canUsage={manage}/>
  {children}
  {adding&&<AddNumbers way={adding} to={{company:place.company,rows,currency,today,channels,agents:place.agents}} onClose={()=>setAdding(null)} onKept={setResults}/>}
  {goaling&&<GoalsForm company={place.company} goals={goals} currency={currency} month={month} onClose={()=>setGoaling(false)} onKept={setResults}/>}
 </>;
}

function Goals({rows,goals,today,currency}:{rows:Row[],goals:Record<string,number>,today:string,currency:string}) {
 return <ul className="rs-goals">{goalsNow(rows,goals,today).map(({name,goal,value,share,due,pace})=>{ const budget=name==='spend', behind=budget?share>due*1.1:share<due*.9;
  return <li key={name}><p><span>{w(budget?'budget':`measure_${name}`)}</span><b className="num">{w('goalOf',figureText(value,name,currency),figureText(goal,name,''))}</b></p>
   <div className="rs-meter" role="img" aria-label={w('goalOf',figureText(value,name,currency),figureText(goal,name,currency))} data-behind={behind||undefined}><i style={{width:`${Math.min(100,share*100)}%`}}/><span title={w('goalHere')} style={{insetInlineStart:`${Math.min(99.5,due*100)}%`}}/></div>
   <p className="rs-meter__s">{budget?w('goalBudget',number(share*100),number(due*100)):pace===null?'':w('goalPace',figureText(Math.round(pace),name,currency))}</p></li>; })}</ul>;
}

function Channels({rows,window:span,currency}:{rows:Row[],window:ReturnType<typeof windowOf>,currency:string}) {
 const list=byChannel(rows,span), most=Math.max(1,...list.map(one=>one.leads??0)), columns=(['leads','costPerLead','spend','sales','revenue','return'] as const).filter(one=>list.some(row=>row[one]!==null));
 if(!list.length) return <p className="rs-note">{w('channelsNone')}</p>;
 return <div className="rs-tablebox" tabIndex={0} role="region" aria-label={w('channels')}><table className="rs-table rs-channels"><thead><tr><th scope="col">{w('measure_channel')}</th>{columns.map(one=><th key={one} scope="col" data-of={one}>{w(`measure_${one}`)}</th>)}</tr></thead>
  <tbody>{list.map(row=><tr key={row.channel}><th scope="row" dir="auto">{channelName(row.channel)}</th>{columns.map(one=>{ const was=one==='leads'?row.wasLeads:one==='costPerLead'?row.wasCost:null, value=row[one], change=value!==null&&was?(value-was)/was:null, good=change===null||Math.abs(change)<.05?undefined:Math.sign(change)===better[one]?'good':'bad';
   return <td key={one} data-of={one} className="num">{one==='leads'&&value!==null&&<i className="rs-bar" style={{'--part':value/most} as React.CSSProperties}/>}<span data-none={value===null||undefined}>{figureText(value,one,one==='leads'||one==='return'?'':currency)}</span>{change!==null&&Math.abs(change)>=.05&&<small data-tone={good}><ShellIcon name={change>0?'up':'arrowDown'}/>{number(Math.abs(change)*100)}%</small>}</td>; })}</tr>)}</tbody></table></div>;
}

function Kept({keeps,place,onBack}:{keeps:Keep[],place:Place,onBack:(results:Results)=>void}) {
 const newest=keeps.find(one=>!one.undone)?.id, [busy,setBusy]=useState(false); if(!keeps.length) return null;
 return <details className="rs-kept"><summary>{w('kept')}</summary><ul>{keeps.slice(0,8).map(one=>{ const who=one.agent?place.agents.find(held=>held.id===one.agent)?.name:place.people.find(held=>held.id===one.person)?.name;
  return <li key={one.id} data-undone={one.undone||undefined}><span>{wn('kept',one.rows,w(`keptBy_${one.source}`,who??w('someone')),one.first===one.last?dayText(one.first):`${dayText(one.first)} – ${dayText(one.last)}`)}</span>{one.undone?<em>{w('keptUndone')}</em>:one.id===newest&&place.canWrite&&<button type="button" className="st-btn st-btn--quiet" disabled={busy} onClick={()=>{ setBusy(true); void sendResults(place.company,{act:'undo',keep:one.id}).then(back=>{ setBusy(false); if(back) onBack(back); toast(w(back?'undoneToast':'undoFailed'),{icon:back?'check':'alert'}); }); }}>{w('keptUndo')}</button>}</li>; })}</ul></details>;
}

function Works({works,place}:{works:ReturnType<typeof whatWorks>,place:Place}) {
 const {kit}=place, name:Record<string,(key:string)=>string>={pillar:key=>kit.pillars.find(one=>one.key===key)?.name??key,format:key=>studioWord(`format_${key}` as StudioWord),part:key=>{ const said=w(`part_${key}` as Word); return said[0].toUpperCase()+said.slice(1); }};
 const top=Math.max(.1,...[...works.pillar,...works.format,...works.part].map(one=>one.rate));
 const list=(kind:'pillar'|'format'|'part',label:Word,groups:Group[])=>groups.length>0&&<div className="rs-group"><h3>{w(label)}</h3><ul>{groups.slice(0,5).map(one=><li key={one.key}><span dir="auto">{name[kind](one.key)}</span><span className="rs-rate" title={w('worksCount',one.count)}><i style={{'--part':one.rate/top} as React.CSSProperties} data-best={one.lift>=1.15||undefined}/><b className="num">{number(one.rate,1)}</b></span></li>)}</ul></div>;
 return <section className="st-card" aria-labelledby="rs-works"><div className="st-card__h"><h2 id="rs-works">{w('works')}</h2>{works.count>0&&<p>{w('worksSub',number(works.typical,1))}</p>}</div>
  {works.count<2?<div className="st-empty"><b>{w('worksNoneTitle')}</b><span>{w('worksNone')}</span><Link className="st-btn" href={`/c/${place.slug}/studio?view=pipeline`}>{w('worksGo')}</Link></div>
  :<div className="rs-works">{list('pillar','worksPillar',works.pillar)}{list('format','worksFormat',works.format)}{list('part','worksTime',works.part)}
   <div className="rs-group rs-best"><h3>{w('worksBest')}</h3><ol>{works.best.slice(0,4).map(({post,rate})=><li key={post.id}><Link href={`/c/${place.slug}/studio?post=${post.id}`} aria-label={w('worksOpen',postName(post.content))}><span className="rs-best__t"><Thumb content={post.content} kit={kit} company={place.company} name={place.name}/></span><span className="rs-best__n" dir="auto">{postName(post.content)}</span><b className="num">{number(rate,1)}</b></Link></li>)}</ol></div></div>}</section>;
}

function Empty({place,onWay}:{place:Place,onWay:(way:Way)=>void}) {
 const ways:[Way,Parameters<typeof ShellIcon>[0]['name'],Word,Word][]=[['paste','paste','wayPaste','wayPasteSub'],['type','pencil','wayType','wayTypeSub'],...(place.agents.length?[['agent','spark','wayAgent','wayAgentSub'] as [Way,'spark',Word,Word]]:[])];
 return <section className="rs-empty"><h2>{w('emptyTitle')}</h2><p>{w(place.canWrite?'emptyBody':'emptyViewer')}</p>{place.canWrite&&<div>{ways.map(([way,icon,label,sub])=><button key={way} type="button" onClick={()=>onWay(way)}><ShellIcon name={icon}/><b>{w(label)}</b><span>{w(sub)}</span></button>)}</div>}</section>;
}
