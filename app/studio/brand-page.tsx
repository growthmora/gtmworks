'use client';
import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ShellIcon } from '@/components/shell-icon';
import { toast } from '@/app/toast';
import { channels, contrast, faces, inkOn, pillarColours, wholeShares } from '@/lib/studio/brand.mjs';
import { checkPost } from '@/lib/studio/check.mjs';
import { cleanSlide } from '@/lib/studio/slides.mjs';
import { CheckedText, Findings } from './checked-text';
import { Slide, SlideFonts } from './slide';
import { locale, w, wn, type Word } from './words';

type Kit=import('@/lib/studio/brand.mjs').Kit;
type Read={version:number,kit:Kit,by:string|null,at:string|null};

// Palettes to start from, each ink, paper, accent and second, all readable on each other (lib/studio/brand.mjs inkOn).
const palettes:[string,Kit['palette']][]=[
 ['forest',{ink:'#16201D',paper:'#F4EFE6',accent:'#1F6F5C',second:'#E9A23B'}],
 ['terracotta',{ink:'#2A1A14',paper:'#FBF3EA',accent:'#C4502B',second:'#F0B67F'}],
 ['midnight',{ink:'#0F1630',paper:'#EEF1FA',accent:'#3A4FD8',second:'#FF8A5B'}],
 ['rose',{ink:'#2B1320',paper:'#FBEFF1',accent:'#B4305F',second:'#F3A7A0'}],
 ['citrus',{ink:'#1C1E12',paper:'#FAF8E8',accent:'#3E7C2B',second:'#F4D03F'}],
 ['plum',{ink:'#1D1428',paper:'#F5F0FA',accent:'#6B3FA0',second:'#F2C14E'}],
 ['sea',{ink:'#0C2230',paper:'#EDF6F6',accent:'#0E7C86',second:'#F6AE84'}],
 ['mono',{ink:'#111111',paper:'#F6F6F4',accent:'#3D3D3D',second:'#D9FF43'}],
];
const zones=['Africa/Cairo','Asia/Riyadh','Asia/Dubai','Asia/Kuwait','Asia/Amman','Europe/London','Europe/Berlin','America/New_York','America/Los_Angeles','UTC'];
const dayNames=(from:number)=>Array.from({length:7},(_,at)=>(from+at)%7).map(day=>({day,name:new Intl.DateTimeFormat(locale,{weekday:'short',timeZone:'UTC'}).format(Date.UTC(2023,0,1+day))}));

export function BrandPage({company,name,manage,first}:{company:string,name:string,manage:boolean,first:Read}) {
 const [held,setHeld]=useState(first), [kit,setKit]=useState(first.kit), [saving,setSaving]=useState(false), [history,setHistory]=useState(false);
 const changed=useMemo(()=>JSON.stringify(kit)!==JSON.stringify(held.kit),[kit,held]);
 const set=(part:Partial<Kit>)=>setKit(was=>({...was,...part}));
 const locked=!manage;
 // Leaving with changes unsaved asks first, as the browser does for any page that says so.
 useEffect(()=>{ if(!changed) return; const ask=(event:BeforeUnloadEvent)=>event.preventDefault(); window.addEventListener('beforeunload',ask); return ()=>window.removeEventListener('beforeunload',ask); },[changed]);
 async function save(next=kit) {
  setSaving(true);
  try {
   const answer=await fetch('/api/studio/brand',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,kit:next,expected:held.version})});
   const body=await answer.json();
   if(!answer.ok) { toast(w(body.error==='changed'?'brandChanged':body.error==='notAllowed'?'notAllowed':'saveFailed'),{icon:'alert'}); return; }
   setHeld(body); setKit(body.kit);
   toast(w(body.agents?'brandSaved':'brandSavedAgentsLater'));
  } catch { toast(w('saveFailed'),{icon:'alert'}); }
  finally { setSaving(false); }
 }
 return <main className="st bk">
  <SlideFonts/>
  <div className="bk__in">
   <header className="bk__head">
    <div><h1>{w('brandTitle')}</h1><p>{w('brandSub')}</p></div>
    <div className="bk__state">{held.version>0?<button type="button" className="st-btn st-btn--quiet" onClick={()=>setHistory(true)}><ShellIcon name="history"/>{w('brandVersion',held.version)}{held.by&&<span className="muted">{w('brandBy',held.by)}</span>}</button>:<span className="st-hint">{w('brandNever')}</span>}</div>
   </header>
   <fieldset className="bk__form" disabled={locked}>
    <Look kit={kit} set={set} name={name}/>
    <Voice kit={kit} set={set}/>
    <Words kit={kit} set={set}/>
    <Rules kit={kit} set={set}/>
    <Pillars kit={kit} set={set}/>
    <Sells kit={kit} set={set}/>
    <Rhythm kit={kit} set={set}/>
    <Dates kit={kit} set={set}/>
   </fieldset>
   <Live kit={kit} name={name}/>
  </div>
  {changed&&manage&&<div className="bk__save" role="region" aria-label={w('brandUnsaved')}><span>{w('brandUnsaved')}</span><button type="button" className="st-btn st-btn--quiet" onClick={()=>setKit(held.kit)} disabled={saving}>{w('discard')}</button><button type="button" className="st-btn st-btn--primary" onClick={()=>void save()} disabled={saving}>{saving?w('saving'):w('save')}</button></div>}
  {history&&<History company={company} now={held.version} manage={manage} onClose={()=>setHistory(false)} onBack={next=>{ setHistory(false); void save(next); }}/>}
 </main>;
}

type Part={kit:Kit,set:(part:Partial<Kit>)=>void};
function Section({name,sub,aside,children}:{name:Word,sub?:Word,aside?:ReactNode,children:ReactNode}) { return <section className="st-card"><div className="st-card__h"><h2>{w(name)}</h2>{aside}{sub&&<p>{w(sub)}</p>}</div>{children}</section>; }
const Remove=({label,onClick}:{label:string,onClick:()=>void})=><button type="button" className="st-btn st-btn--quiet st-btn--icon" aria-label={label} title={label} onClick={onClick}><ShellIcon name="x"/></button>;

function Look({kit,set,name}:Part&{name:string}) {
 const sample=cleanSlide({t:'headline',title:w('lookSample')});
 return <Section name="look" sub="lookSub">
  <div className="look__palettes" role="group" aria-label={w('palette')}>{palettes.map(([key,palette])=><button key={key} type="button" className="look__palette" aria-pressed={Object.entries(palette).every(([part,colour])=>kit.palette[part as keyof Kit['palette']]===colour)} aria-label={w(`palette_${key}` as Word)} title={w(`palette_${key}` as Word)} onClick={()=>set({palette})}>{Object.values(palette).map((colour,at)=><i key={at} style={{background:colour}}/>)}</button>)}</div>
  <div className="look__colours">{(['ink','paper','accent','second'] as const).map(part=><label key={part} className="look__colour"><span className="look__swatch" style={{background:kit.palette[part],color:inkOn(kit.palette[part],kit.palette)}}><input type="color" value={kit.palette[part]} onChange={event=>set({palette:{...kit.palette,[part]:event.target.value.toUpperCase()}})}/><b>{w(`colour_${part}` as Word)}</b><span className="num">{kit.palette[part]}</span></span></label>)}</div>
  {contrast(kit.palette.ink,kit.palette.paper)<4.5&&<p className="st-find" data-level="look"><ShellIcon name="bulb"/><span>{w('lookLow')}</span></p>}
  <div className="look__faces" role="group" aria-label={w('typeface')}>{faces.map(face=><button key={face} type="button" className="look__face" aria-pressed={kit.face===face} onClick={()=>set({face})}><Slide slide={sample} format="article" kit={{...kit,face}} name={name}/><span>{w(`face_${face}` as Word)}</span></button>)}</div>
 </Section>;
}

function Voice({kit,set}:Part) {
 return <Section name="voice" sub="voiceSub"><div className="bk__stack">
  <label className="st-field"><span className="st-label">{w('audience')}</span><textarea className="st-area" dir="auto" value={kit.audience} placeholder={w('audienceHint')} onChange={event=>set({audience:event.target.value})}/></label>
  <label className="st-field"><span className="st-label">{w('tone')}</span><textarea className="st-area" dir="auto" value={kit.tone} placeholder={w('toneHint')} onChange={event=>set({tone:event.target.value})}/></label>
  <label className="st-field"><span className="st-label">{w('dialect')}</span><input className="st-input" dir="auto" value={kit.dialect} placeholder={w('dialectHint')} onChange={event=>set({dialect:event.target.value})}/></label>
  <Lines label="examples" hint="examplesHint" lines={kit.examples} most={6} area onChange={examples=>set({examples})}/>
  <Lines label="calls" hint="callsHint" lines={kit.calls} most={8} onChange={calls=>set({calls})}/>
  <Tags tags={kit.hashtags} onChange={hashtags=>set({hashtags})}/>
 </div></Section>;
}
/** A list of short texts, each on its own line, with one more at the end. */
function Lines({label,hint,lines,most,area,onChange}:{label:Word,hint:Word,lines:string[],most:number,area?:boolean,onChange:(lines:string[])=>void}) {
 const change=(at:number,value:string)=>onChange(lines.map((line,index)=>index===at?value:line));
 return <div className="st-field"><span className="st-label">{w(label)}</span>
  {lines.map((line,at)=><div key={at} className="bk__line">{area?<textarea className="st-area" dir="auto" aria-label={w('lineOf',w(label),at+1)} value={line} placeholder={w(hint)} onChange={event=>change(at,event.target.value)}/>:<input className="st-input" dir="auto" aria-label={w('lineOf',w(label),at+1)} value={line} placeholder={w(hint)} onChange={event=>change(at,event.target.value)}/>}<Remove label={w('remove')} onClick={()=>onChange(lines.filter((_,index)=>index!==at))}/></div>)}
  {lines.length<most&&<button type="button" className="st-btn st-btn--quiet bk__add" onClick={()=>onChange([...lines,''])}><ShellIcon name="plus"/>{w(`${label}Add` as Word)}</button>}
 </div>;
}
function Tags({tags,onChange}:{tags:string[],onChange:(tags:string[])=>void}) {
 const [typed,setTyped]=useState('');
 const add=()=>{ const next=typed.split(/[\s,]+/).map(tag=>tag.replace(/^#+/,'')).filter(tag=>tag&&!tags.includes(tag)); if(next.length) onChange([...tags,...next]); setTyped(''); };
 return <div className="st-field"><span className="st-label">{w('hashtags')}</span><div className="bk__tags">{tags.map(tag=><span key={tag} className="st-chip"><bdi>#{tag}</bdi><button type="button" aria-label={w('removeOne',`#${tag}`)} onClick={()=>onChange(tags.filter(one=>one!==tag))}><ShellIcon name="x"/></button></span>)}
  <input className="st-input" dir="auto" aria-label={w('hashtagsAdd')} value={typed} placeholder={w('hashtagsAdd')} onChange={event=>setTyped(event.target.value)} onBlur={add} onKeyDown={event=>{ if(event.key==='Enter'||event.key===',') { event.preventDefault(); add(); } }}/></div></div>;
}

function Words({kit,set}:Part) {
 const change=(at:number,part:Partial<Kit['words'][number]>)=>set({words:kit.words.map((word,index)=>index===at?{...word,...part}:word)});
 return <Section name="words" sub="wordsSub"><div className="bk__words">
  {kit.words.length>0&&<div className="bk__words-h" aria-hidden="true"><span>{w('wordsAvoid')}</span><span>{w('wordsUse')}</span></div>}
  {kit.words.map((word,at)=><div key={at} className="bk__word"><input className="st-input" dir="auto" aria-label={w('wordsAvoid')} value={word.avoid} onChange={event=>change(at,{avoid:event.target.value})}/><ShellIcon name="arrowLtr"/><input className="st-input" dir="auto" aria-label={w('wordsUse')} value={word.use} placeholder={w('wordsNothing')} onChange={event=>change(at,{use:event.target.value})}/><Remove label={w('remove')} onClick={()=>set({words:kit.words.filter((_,index)=>index!==at)})}/></div>)}
  <button type="button" className="st-btn st-btn--quiet bk__add" onClick={()=>set({words:[...kit.words,{avoid:'',use:''}]})}><ShellIcon name="plus"/>{w('wordsAdd')}</button>
 </div></Section>;
}

function Rules({kit,set}:Part) {
 const rules=(part:Partial<Kit['rules']>)=>set({rules:{...kit.rules,...part}});
 const flags:[keyof Kit['rules'],Word,boolean][]=[['prices','rulePrices',true],['promises','rulePromises',false],['call','ruleCall',false],['shouting','ruleShouting',false]];
 return <Section name="rules" sub="rulesSub"><div className="bk__stack">
  <div className="bk__rules">{flags.map(([key,label,inverse])=><label key={key} className="bk__rule"><input type="checkbox" checked={inverse?!kit.rules[key]:!!kit.rules[key]} onChange={event=>rules({[key]:inverse?!event.target.checked:event.target.checked})}/><span>{w(label)}</span></label>)}
   {(['hashtags','emoji'] as const).map(key=><label key={key} className="bk__rule bk__rule--count"><span>{w(key==='hashtags'?'ruleHashtags':'ruleEmoji')}</span><input className="st-input num" type="number" min={0} max={30} value={kit.rules[key]} onChange={event=>rules({[key]:Math.max(0,Math.min(30,Number(event.target.value)||0))})}/></label>)}</div>
  <Lines label="never" hint="neverHint" lines={kit.never} most={12} onChange={never=>set({never})}/>
 </div></Section>;
}

function Pillars({kit,set}:Part) {
 const pillars=kit.pillars, change=(at:number,part:Partial<Kit['pillars'][number]>)=>set({pillars:pillars.map((one,index)=>index===at?{...one,...part}:one)});
 // Moving one share gives or takes from the others in proportion, so the month always adds to 100.
 const share=(at:number,value:number)=>{ const others=pillars.reduce((sum,one,index)=>index===at?sum:sum+one.share,0), left=100-value;
  const shares=wholeShares(pillars.map((one,index)=>index===at?value:others?one.share*left/others:left/Math.max(1,pillars.length-1)));
  set({pillars:pillars.map((one,index)=>({...one,share:shares[index]}))}); };
 const remove=(at:number)=>{ const rest=pillars.filter((_,index)=>index!==at), shares=wholeShares(rest.map(one=>one.share)); set({pillars:rest.map((one,index)=>({...one,share:shares[index]}))}); };
 const add=()=>{ const rest=[...pillars,{key:'',name:'',share:Math.round(100/(pillars.length+1)),colour:pillarColours.find(colour=>!pillars.some(one=>one.colour===colour))??pillarColours[0]}], shares=wholeShares(rest.map(one=>one.share)); set({pillars:rest.map((one,index)=>({...one,share:shares[index]}))}); };
 return <Section name="pillars" sub="pillarsSub">
  <div className="bk__bar" aria-hidden="true">{pillars.map((one,at)=><span key={at} style={{flexGrow:one.share,background:one.colour}}/>)}</div>
  <div className="bk__pillars">{pillars.map((one,at)=><div key={at} className="bk__pillar">
   <label className="bk__colour" style={{background:one.colour}}><input type="color" value={one.colour} aria-label={w('pillarColour',one.name)} onChange={event=>change(at,{colour:event.target.value.toUpperCase()})}/></label>
   <input className="st-input" dir="auto" aria-label={w('pillarName')} value={one.name} placeholder={w('pillarName')} onChange={event=>change(at,{name:event.target.value})}/>
   <input type="range" min={0} max={100} value={one.share} aria-label={w('pillarShare',one.name)} style={{accentColor:one.colour}} onChange={event=>share(at,Number(event.target.value))}/>
   <span className="num">{one.share}%</span><Remove label={w('removeOne',one.name)} onClick={()=>remove(at)}/></div>)}</div>
  {pillars.length<8&&<button type="button" className="st-btn st-btn--quiet bk__add" onClick={add}><ShellIcon name="plus"/>{w('pillarAdd')}</button>}
 </Section>;
}

function Sells({kit,set}:Part) {
 const change=(at:number,part:Partial<Kit['offerings'][number]>)=>set({offerings:kit.offerings.map((one,index)=>index===at?{...one,...part}:one)});
 return <Section name="offerings" sub="offeringsSub"><div className="bk__stack">{kit.offerings.map((one,at)=><div key={at} className="bk__offer"><input className="st-input" dir="auto" aria-label={w('offeringName')} value={one.name} placeholder={w('offeringName')} onChange={event=>change(at,{name:event.target.value})}/><input className="st-input" dir="auto" aria-label={w('offeringLine')} value={one.line} placeholder={w('offeringLine')} onChange={event=>change(at,{line:event.target.value})}/><Remove label={w('removeOne',one.name)} onClick={()=>set({offerings:kit.offerings.filter((_,index)=>index!==at)})}/></div>)}
  <button type="button" className="st-btn st-btn--quiet bk__add" onClick={()=>set({offerings:[...kit.offerings,{key:'',name:'',line:''}]})}><ShellIcon name="plus"/>{w('offeringAdd')}</button></div></Section>;
}

function Rhythm({kit,set}:Part) {
 const rhythm=(part:Partial<Kit['rhythm']>)=>set({rhythm:{...kit.rhythm,...part}});
 const flip=<T,>(list:T[],one:T)=>list.includes(one)?list.length>1?list.filter(other=>other!==one):list:[...list,one];
 const {days,times,channels:on,perWeek,weekStart,zone}=kit.rhythm;
 return <Section name="rhythm" sub="rhythmSub"><div className="bk__stack">
  <div className="st-field"><span className="st-label">{w('rhythmChannels')}</span><div className="bk__chips">{channels.map(channel=><button key={channel} type="button" className="st-chip" aria-pressed={on.includes(channel)} onClick={()=>rhythm({channels:channels.filter(one=>flip(on,channel).includes(one))})}>{w(`channel_${channel}` as Word)}</button>)}</div></div>
  <div className="bk__two">
   <label className="st-field"><span className="st-label">{w('rhythmPerWeek')}</span><input className="st-input num" type="number" min={1} max={21} value={perWeek} onChange={event=>rhythm({perWeek:Math.max(1,Math.min(21,Number(event.target.value)||1))})}/></label>
   <label className="st-field"><span className="st-label">{w('rhythmStart')}</span><select className="st-input" value={weekStart} onChange={event=>rhythm({weekStart:Number(event.target.value)})}>{[6,0,1].map(day=><option key={day} value={day}>{dayNames(day)[0].name}</option>)}</select></label>
   <label className="st-field"><span className="st-label">{w('rhythmZone')}</span><select className="st-input" value={zone} onChange={event=>rhythm({zone:event.target.value})}><option value="">{w('rhythmZoneOwn')}</option>{(zone&&!zones.includes(zone)?[zone,...zones]:zones).map(one=><option key={one} value={one}>{one.replace('_',' ')}</option>)}</select></label>
  </div>
  <div className="st-field"><span className="st-label">{w('rhythmDays')}</span><div className="bk__chips">{dayNames(weekStart).map(({day,name})=><button key={day} type="button" className="st-chip" aria-pressed={days.includes(day)} onClick={()=>rhythm({days:flip(days,day).sort()})}>{name}</button>)}</div></div>
  <div className="st-field"><span className="st-label">{w('rhythmTimes')}</span><div className="bk__chips">{times.map((time,at)=><span key={at} className="bk__time"><input className="st-input num" type="time" aria-label={w('lineOf',w('rhythmTimes'),at+1)} value={time} onChange={event=>event.target.value&&rhythm({times:times.map((one,index)=>index===at?event.target.value:one)})}/>{times.length>1&&<Remove label={w('removeOne',time)} onClick={()=>rhythm({times:times.filter((_,index)=>index!==at)})}/>}</span>)}
   {times.length<6&&<button type="button" className="st-btn st-btn--quiet" onClick={()=>rhythm({times:[...times,'12:00']})}><ShellIcon name="plus"/>{w('rhythmTimesAdd')}</button>}</div></div>
 </div></Section>;
}

function Dates({kit,set}:Part) {
 const change=(at:number,part:Partial<Kit['dates'][number]>)=>set({dates:kit.dates.map((one,index)=>index===at?{...one,...part}:one)});
 return <Section name="dates" sub="datesSub"><div className="bk__stack">{kit.dates.map((one,at)=><div key={at} className="bk__date"><input className="st-input num" type="date" aria-label={w('dateDay')} value={one.date} onChange={event=>change(at,{date:event.target.value})}/><input className="st-input" dir="auto" aria-label={w('dateName')} value={one.name} placeholder={w('dateName')} onChange={event=>change(at,{name:event.target.value})}/><Remove label={w('removeOne',one.name)} onClick={()=>set({dates:kit.dates.filter((_,index)=>index!==at)})}/></div>)}
  <button type="button" className="st-btn st-btn--quiet bk__add" onClick={()=>set({dates:[...kit.dates,{date:new Date().toISOString().slice(0,10),name:''}]})}><ShellIcon name="plus"/>{w('dateAdd')}</button></div></Section>;
}

// What the kit makes, beside it and as it changes: four slides in the look, and a caption of the person's own read by the rules.
function Live({kit,name}:{kit:Kit,name:string}) {
 const drawn=useDeferredValue(kit);
 const [text,setText]=useState(()=>w('trySample')), [on,setOn]=useState<number|null>(null);
 const findings=useMemo(()=>checkPost({caption:text,channels:drawn.rhythm.channels.filter(channel=>!['instagram','tiktok'].includes(channel)).concat('facebook'),slides:[]},drawn),[text,drawn]);
 const offer=drawn.offerings[0]?.name||w('sampleOffer'), quote=drawn.examples[0]?.split(/[.!?\n]/)[0]||w('sampleQuote');
 const slides=[cleanSlide({t:'headline',kicker:drawn.pillars[0]?.name,title:w('sampleHeadline'),art:'blocks',ground:0}),cleanSlide({t:'quote',title:quote,body:name,ground:1}),cleanSlide({t:'number',title:'48',body:w('sampleNumber'),ground:3,art:'arcs'}),cleanSlide({t:'headline',title:offer,body:drawn.calls[0]||w('sampleCall'),art:'waves',ground:2})];
 return <aside className="bk__live" aria-label={w('live')}>
  <section className="bk__slides">{slides.map((slide,at)=><div key={at} className="st-slide"><Slide slide={slide} format="post" kit={drawn} name={name}/></div>)}</section>
  <section className="st-card"><div className="st-card__h"><h2>{w('tryTitle')}</h2><p>{w('trySub')}</p></div>
   <CheckedText value={text} onChange={setText} findings={findings} label={w('tryTitle')} on={on} min={132}/>
   <div className="bk__finds"><Findings findings={findings} value={text} onChange={setText} onPoint={setOn} good={w('checkGood')}/></div>
  </section>
 </aside>;
}

function History({company,now,manage,onClose,onBack}:{company:string,now:number,manage:boolean,onClose:()=>void,onBack:(kit:Kit)=>void}) {
 const dialog=useRef<HTMLDialogElement>(null), [versions,setVersions]=useState<Read[]|null|'failed'>(null);
 useEffect(()=>{ dialog.current?.showModal(); const stop=new AbortController();
  fetch(`/api/studio/brand?company=${company}&history=1`,{signal:stop.signal}).then(answer=>answer.ok?answer.json():Promise.reject()).then(body=>setVersions(body.versions)).catch(()=>{ if(!stop.signal.aborted) setVersions('failed'); });
  return ()=>stop.abort(); },[company]);
 return <dialog ref={dialog} className="gw st st-dialog" onClose={onClose} onClick={event=>{ if(event.target===dialog.current) dialog.current?.close(); }}><div className="st-dialog__in">
  <header><h2>{w('historyTitle')}</h2><button type="button" className="st-btn st-btn--quiet st-btn--icon" aria-label={w('close')} onClick={()=>dialog.current?.close()}><ShellIcon name="x"/></button></header>
  {versions===null?<p className="muted">{w('loading')}</p>:versions==='failed'?<p className="muted">{w('readFailed')}</p>:<ol className="bk__history">{versions.map((one,at)=>{ const older=versions[at+1]; const said=older?changesOf(older.kit,one.kit):[];
   return <li key={one.version}><div><b>{w('versionOf',one.version)}</b><span className="muted">{[one.by,one.at&&new Intl.DateTimeFormat(locale,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(new Date(one.at))].filter(Boolean).join(' · ')}</span><span className="st-hint">{older?said.length?w('versionChanged',said.join(', ')):w('versionSame'):w('versionFirst')}</span></div>
    {one.version===now?<span className="st-chip">{w('versionNow')}</span>:manage&&<button type="button" className="st-btn" onClick={()=>onBack(one.kit)}>{w('versionBack')}</button>}</li>; })}</ol>}
  {Array.isArray(versions)&&<p className="st-hint">{wn('historyKept',versions.length)}</p>}
 </div></dialog>;
}
const partWords:[keyof Kit,Word][]=[['palette','palette'],['face','typeface'],['audience','audience'],['tone','tone'],['dialect','dialect'],['examples','examples'],['calls','calls'],['hashtags','hashtags'],['words','words'],['rules','rules'],['never','never'],['pillars','pillars'],['offerings','offerings'],['rhythm','rhythm'],['dates','dates']];
const changesOf=(was:Kit,now:Kit)=>partWords.filter(([key])=>JSON.stringify(was[key])!==JSON.stringify(now[key])).map(([,word])=>w(word).toLowerCase());
