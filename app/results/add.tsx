'use client';
import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { fields, lookAt, readRows, resultChannels, type Field } from '@/lib/results/sheet.mjs';
import type { Row } from '@/lib/results/figures.mjs';
import { ShellIcon } from '@/components/shell-icon';
import { AgentFace } from '@/components/agent-face';
import { toast } from '@/app/toast';
import { channelName, dayText, figureText, number, w, wn, type Word } from './words';
import type { Results } from './numbers';

// Numbers brought in (lab), three ways in one window: a sheet pasted or dropped, whose columns, dates and currency are
// read from it and shown to be corrected before anything is kept; a day typed channel by channel; or a Task for an Agent.
export type Way='paste'|'type'|'agent';
export type AddTo={company:string,rows:Row[],currency:string,today:string,channels:string[],agents:{id:string,name:string,main:boolean}[]};
export const currencies=['EGP','SAR','AED','USD','EUR','GBP','KWD','QAR','BHD','OMR','JOD','MAD','TRY','INR'];
export async function sendResults(company:string,body:object):Promise<Results|null> { try { const answer=await fetch('/api/results',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,...body})}); return answer.ok?await answer.json():null; } catch { return null; } }

export function AddNumbers({to,way,onClose,onKept}:{to:AddTo,way:Way,onClose:()=>void,onKept:(results:Results)=>void}) {
 const dialog=useRef<HTMLDialogElement>(null); const [at,setAt]=useState(way);
 useEffect(()=>{ dialog.current?.showModal(); },[]);
 const keep=async(rows:Row[],source:'pasted'|'typed',currency:string)=>{
  const id=crypto.randomUUID(), kept=await sendResults(to.company,{act:'keep',keep:id,source,rows,currency});
  if(!kept) { toast(w('keepFailed'),{icon:'alert'}); return; }
  onKept(kept); dialog.current?.close();
  toast(wn('keptToast',rows.length),{action:{label:w('undo'),run:()=>void sendResults(to.company,{act:'undo',keep:id}).then(back=>{ if(back) onKept(back); toast(w(back?'undoneToast':'undoFailed'),{icon:back?'check':'alert'}); })}});
 };
 return <dialog ref={dialog} className="gw st rs-add" aria-label={w('addTitle')} onClose={onClose} onClick={event=>{ if(event.target===event.currentTarget) dialog.current?.close(); }}><div className="rs-add__in">
  <header><h2>{w('addTitle')}</h2><button type="button" className="st-btn st-btn--quiet st-btn--icon" aria-label={w('close')} onClick={()=>dialog.current?.close()}><ShellIcon name="x"/></button></header>
  <div className="st-seg" role="group" aria-label={w('addTitle')}>{([['paste','tabPaste'],['type','tabType'],...(to.agents.length?[['agent','tabAgent']]:[])] as [Way,Word][]).map(([key,label])=><button key={key} type="button" aria-pressed={at===key} onClick={()=>setAt(key)}>{w(label)}</button>)}</div>
  {at==='paste'?<Paste to={to} keep={keep}/>:at==='type'?<TypeDay to={to} keep={keep}/>:<GiveAgent to={to} done={()=>dialog.current?.close()}/>}
 </div></dialog>;
}
type Keep=(rows:Row[],source:'pasted'|'typed',currency:string)=>Promise<void>;
function CurrencyField({value,onChange}:{value:string,onChange:(value:string)=>void}) { return <label className="st-field"><span className="st-label">{w('currency')}</span><select className="st-input" value={value} onChange={event=>onChange(event.target.value)}><option value="">{w('currencyNone')}</option>{currencies.map(one=><option key={one}>{one}</option>)}</select></label>; }

const exampleOf=(today:string)=>{ const day=(back:number)=>new Date(Date.parse(today)-back*86400000).toISOString().slice(0,10); return ['Day\tPlatform\tAmount spent (EGP)\tResults\tReach',...[3,2,1].flatMap((back,i)=>[`${day(back)}\tInstagram\t${[420,385,460][i]}\t${[9,8,12][i]}\t${[5200,4900,6100][i]}`,`${day(back)}\tTikTok\t${[300,310,290][i]}\t${[2,3,2][i]}\t${[8800,9400,8100][i]}`])].join('\n'); };
function Paste({to,keep}:{to:AddTo,keep:Keep}) {
 const [text,setText]=useState(''); const [fixed,setFixed]=useState<{columns?:Field[],dayFirst?:boolean,channel?:string,currency?:string}>({}); const [over,setOver]=useState(false), [busy,setBusy]=useState(false);
 const picker=useRef<HTMLInputElement>(null);
 const seen=useMemo(()=>text.trim()?lookAt(text):null,[text]);
 const columns=useMemo(()=>fixed.columns??seen?.columns??[],[fixed.columns,seen]), dayFirst=fixed.dayFirst??seen?.dayFirst??true, channel=fixed.channel??to.channels[0]??'instagram', currency=fixed.currency??(seen?.currency||to.currency);
 const read=useMemo(()=>seen?readRows(seen.cells,{columns,dayFirst,channel,today:to.today}):null,[seen,columns,dayFirst,channel,to.today]);
 const take=(value:string)=>{ setText(value); setFixed({}); };
 const file=async(one:File|undefined)=>{ if(!one) return; const said=one.size>4_000_000?'\0':await one.text().catch(()=>'\0'); if(said.includes('\0')||/\.(xlsx?|numbers|pdf)$/i.test(one.name)) { toast(w('pasteUnread'),{icon:'alert'}); return; } take(said); };
 const drop=(event:DragEvent)=>{ event.preventDefault(); setOver(false); void file(event.dataTransfer.files[0]); };
 if(!seen||!read) return <div className="rs-drop" data-over={over||undefined} onDragOver={event=>{ event.preventDefault(); setOver(true); }} onDragLeave={()=>setOver(false)} onDrop={drop}>
  <textarea className="st-area" autoFocus value={text} placeholder={w('pasteHint')} aria-label={w('pasteHint')} onChange={event=>take(event.target.value)}/>
  <p><span>{w('pasteDrop')}</span><button type="button" className="st-btn" onClick={()=>picker.current?.click()}><ShellIcon name="file"/>{w('pasteFile')}</button><button type="button" className="st-btn st-btn--quiet" onClick={()=>take(exampleOf(to.today))}>{w('pasteExample')}</button></p>
  <input ref={picker} type="file" hidden accept=".csv,.tsv,.txt,text/csv,text/plain" onChange={event=>{ void file(event.target.files?.[0]); event.target.value=''; }}/></div>;
 const {rows,left,later}=read, here=new Set(to.rows.map(row=>`${row.day} ${row.channel}`)), again=rows.filter(row=>here.has(`${row.day} ${row.channel}`)).length;
 const from=[...new Set(rows.map(row=>row.channel))].map(channelName), days=rows.length?rows[0].day===rows[rows.length-1].day?dayText(rows[0].day):`${dayText(rows[0].day)} – ${dayText(rows[rows.length-1].day)}`:'';
 const setColumn=(i:number,field:Field)=>setFixed({...fixed,columns:columns.map((one,at)=>at===i?field:one===field&&field?'':one)});
 const missing=!columns.includes('day')?'pasteNoDay':!columns.some(one=>one&&one!=='day'&&one!=='channel')?'pasteNoFigures':!rows.length?'pasteNothing':null;
 return <><div className="rs-sheet" tabIndex={0} role="region" aria-label={w('tabPaste')}><table><thead><tr>{columns.map((field,i)=><th key={i} data-used={!!field||undefined}><select className="st-input" aria-label={w('pasteColumn',i+1)} value={field} onChange={event=>setColumn(i,event.target.value as Field)}><option value="">{w('pasteIgnore')}</option>{fields.map(one=><option key={one} value={one}>{w(`measure_${one}` as Word)}</option>)}</select>{seen.head&&<span dir="auto">{seen.head[i]}</span>}</th>)}</tr></thead>
   <tbody>{seen.cells.slice(0,5).map((row,i)=><tr key={i}>{columns.map((field,at)=><td key={at} data-used={!!field||undefined} dir="auto">{row[at]}</td>)}</tr>)}</tbody></table>{seen.cells.length>5&&<p className="muted">{w('pasteMore',number(seen.cells.length-5))}</p>}</div>
  <div className="rs-how">
   {!columns.includes('channel')&&<label className="st-field"><span className="st-label">{w('pasteChannel')}</span><select className="st-input" value={channel} onChange={event=>setFixed({...fixed,channel:event.target.value})}>{[...new Set([...to.channels,...resultChannels])].map(one=><option key={one} value={one}>{channelName(one)}</option>)}</select></label>}
   {columns.some(one=>one==='spend'||one==='revenue')&&<CurrencyField value={currency} onChange={value=>setFixed({...fixed,currency:value})}/>}
   {!seen.dayKnown&&<label className="st-field"><span className="st-label">{w('pasteOrder')}</span><select className="st-input" value={dayFirst?'day':'month'} onChange={event=>setFixed({...fixed,dayFirst:event.target.value==='day'})}><option value="day">{w('pasteDayFirst')}</option><option value="month">{w('pasteMonthFirst')}</option></select><span className="st-hint">{w('pasteOrderUnsure')}</span></label>}</div>
  <div className="rs-found" role="status">{missing?<p data-level="wait"><ShellIcon name="alert"/>{w(missing)}</p>:<p><ShellIcon name="passed"/><b>{rows.length===1?w('pasteFoundOne',1,days):w('pasteFoundMany',number(rows.length),days,from.slice(0,4).join(', '))}</b></p>}
   {again>0&&<p>{wn('pasteReplaces',again)}</p>}{left>0&&!missing&&<p>{wn('pasteLeft',left)}</p>}{later>0&&<p>{wn('pasteLater',later)}</p>}</div>
  <footer><button type="button" className="st-btn st-btn--quiet" onClick={()=>take('')}>{w('pasteAgain')}</button><button type="button" className="st-btn st-btn--primary" disabled={!!missing||busy} onClick={()=>{ setBusy(true); void keep(rows,'pasted',columns.some(one=>one==='spend'||one==='revenue')?currency:'').finally(()=>setBusy(false)); }}>{wn('keep',rows.length)}</button></footer></>;
}

const typed=['spend','leads','sales','revenue'] as const;
function TypeDay({to,keep}:{to:AddTo,keep:Keep}) {
 const [day,setDay]=useState(()=>new Date(Date.parse(to.today)-86400000).toISOString().slice(0,10)); const [channels,setChannels]=useState(()=>to.channels.slice(0,5)); const [boxes,setBoxes]=useState<Record<string,string>>({}); const [currency,setCurrency]=useState(to.currency), [busy,setBusy]=useState(false);
 const held=(channel:string,field:typeof typed[number])=>to.rows.find(row=>row.day===day&&row.channel===channel)?.[field];
 const rows=channels.flatMap(channel=>{ const said=typed.flatMap(field=>{ const value=boxes[`${day} ${channel} ${field}`]; return value===undefined||value.trim()===''||!Number.isFinite(Number(value))||Number(value)<0?[]:[[field,field==='leads'||field==='sales'?Math.round(Number(value)):Number(value)]]; }); return said.length?[{day,channel,...Object.fromEntries(said)} as Row]:[]; });
 const rest=resultChannels.filter(one=>!channels.includes(one));
 return <form className="rs-type" onSubmit={event=>{ event.preventDefault(); if(!rows.length) return; setBusy(true); void keep(rows,'typed',currency).finally(()=>setBusy(false)); }}>
  <div className="rs-how"><label className="st-field"><span className="st-label">{w('typeDay')}</span><input className="st-input num" type="date" max={to.today} value={day} onChange={event=>event.target.value&&setDay(event.target.value)}/></label><CurrencyField value={currency} onChange={setCurrency}/></div>
  <div className="rs-grid4"><div className="rs-grid4__h" aria-hidden="true"><span/>{typed.map(field=><span key={field}>{w(`measure_${field}`)}</span>)}</div>
   {channels.map(channel=><fieldset key={channel}><legend className="sr-only">{channelName(channel)}</legend><span aria-hidden="true">{channelName(channel)}</span>{typed.map(field=><label key={field}><span>{w(`measure_${field}`)}</span><input className="st-input num" type="number" inputMode="decimal" min={0} step={field==='leads'||field==='sales'?1:'any'} aria-label={`${channelName(channel)}, ${w(`measure_${field}`)}`} placeholder={held(channel,field)===undefined?'':String(held(channel,field))} value={boxes[`${day} ${channel} ${field}`]??''} onChange={event=>setBoxes({...boxes,[`${day} ${channel} ${field}`]:event.target.value})}/></label>)}</fieldset>)}</div>
  <p className="st-hint">{w('typeHint')}</p>
  <footer>{rest.length>0&&<select className="st-input rs-more" value="" aria-label={w('typeAdd')} onChange={event=>setChannels([...channels,event.target.value])}><option value="">{w('typeAdd')}</option>{rest.map(one=><option key={one} value={one}>{channelName(one)}</option>)}</select>}<button type="submit" className="st-btn st-btn--primary" disabled={!rows.length||busy}>{w('typeKeep')}</button></footer></form>;
}

function GiveAgent({to,done}:{to:AddTo,done:()=>void}) {
 const ordered=[...to.agents].sort((a,b)=>Number(/ads|analy|perform|growth/i.test(b.name))-Number(/ads|analy|perform|growth/i.test(a.name))); const [chosen,setChosen]=useState(ordered[0].id); const [busy,setBusy]=useState(false);
 const agent=to.agents.find(one=>one.id===chosen)??to.agents[0];
 const give=async()=>{ setBusy(true); let made=false; try { made=(await fetch('/api/board/cards',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company:to.company,key:crypto.randomUUID(),title:w('agentTaskTitle'),description:w('agentTaskBody'),assignee:`agent:${agent.id}`,priority:0,triage:false})})).ok; } catch { made=false; } setBusy(false); toast(w(made?'agentGiven':'agentFailed',agent.name),{icon:made?'spark':'alert'}); if(made) done(); };
 return <><div className="rs-agents" role="radiogroup" aria-label={w('agentWho')}>{ordered.map(one=><button key={one.id} type="button" role="radio" aria-checked={chosen===one.id} onClick={()=>setChosen(one.id)}><AgentFace agent={one.id} size={28}/><bdi>{one.name}</bdi></button>)}</div>
  <p className="rs-note">{w('agentBody')}</p><footer><button type="button" className="st-btn st-btn--primary" disabled={busy} onClick={()=>void give()}><ShellIcon name="spark"/>{w('agentGive')}</button></footer></>;
}

/** The month's goals, over the page. */
export function GoalsForm({company,goals,currency,month,onClose,onKept}:{company:string,goals:Record<string,number>,currency:string,month:string,onClose:()=>void,onKept:(results:Results)=>void}) {
 const dialog=useRef<HTMLDialogElement>(null); const [boxes,setBoxes]=useState<Record<string,string>>(()=>Object.fromEntries(Object.entries(goals).map(([key,value])=>[key,String(value)]))); const [money,setMoney]=useState(currency), [busy,setBusy]=useState(false);
 useEffect(()=>{ dialog.current?.showModal(); },[]);
 const save=async()=>{ setBusy(true); const kept=await sendResults(company,{act:'goals',goals:Object.fromEntries(Object.entries(boxes).flatMap(([key,value])=>Number(value)>0?[[key,Number(value)]]:[])),currency:money}); setBusy(false); if(!kept) { toast(w('keepFailed'),{icon:'alert'}); return; } onKept(kept); toast(w('goalsSaved')); dialog.current?.close(); };
 return <dialog ref={dialog} className="gw st rs-add rs-add--small" aria-label={w('goals',month)} onClose={onClose} onClick={event=>{ if(event.target===event.currentTarget) dialog.current?.close(); }}><form className="rs-add__in" onSubmit={event=>{ event.preventDefault(); void save(); }}>
  <header><h2>{w('goals',month)}</h2><button type="button" className="st-btn st-btn--quiet st-btn--icon" aria-label={w('close')} onClick={()=>dialog.current?.close()}><ShellIcon name="x"/></button></header>
  <div className="rs-how">{(['leads','sales','revenue','spend'] as const).map(field=><label key={field} className="st-field"><span className="st-label">{w(field==='spend'?'budget':`measure_${field}`)}</span><input className="st-input num" type="number" min={0} step={field==='leads'||field==='sales'?1:'any'} inputMode="decimal" value={boxes[field]??''} onChange={event=>setBoxes({...boxes,[field]:event.target.value})}/></label>)}<CurrencyField value={money} onChange={setMoney}/></div>
  <footer><button type="button" className="st-btn st-btn--quiet" onClick={()=>dialog.current?.close()}>{w('cancel')}</button><button type="submit" className="st-btn st-btn--primary" disabled={busy}>{w('save')}</button></footer></form></dialog>;
}
export const moneyText=(value:number|null,currency:string)=>figureText(value,'money',currency);
