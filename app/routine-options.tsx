'use client';
// How a Routine runs beyond its schedule (#3707, the Routines slice; docs/engine-probes/routines.md): how many times it
// runs, how late a missed run may still start and whether missed runs are caught up, the effort its run asks for, the
// tools it may use, where its result goes besides the team chat, where a failed run's notice goes, the page it watches and
// the Routines it follows, which an Administrator may choose among every Agent's (#5426, routine-after.tsx). Each is the Engine's own field of the job; gtmworks keeps none of it. Anyone who
// reads the Routines sees what differs from the Engine's defaults under its schedule (`RoutineFacts`); those who may change
// it open the form from the row, which sends the parts that changed as one change (`options`), checked and logged by the
// database, and "Only when something is new" as another (`look`, #4204, routine-look.tsx). What may be chosen is read from
// the Engine when the form opens (/api/agent-routines/choices).
import { readOrder } from '@/lib/read-order';
import { withinLimit } from '@/lib/within-limit';
import { useCallback, useEffect, useRef, useState, useTransition } from 'react';
import type { Routine, RoutineOptions } from '@/lib/engine.mjs';
import type { RoutineChoices } from '@/lib/agent-routines.mjs';
import { AgentsOlder, agentsOlder } from './agents-older';
import { LookFields, choiceOf, draftOf, lookChanged, lookWrong } from './routine-look';
import { AfterFields, AgreeToReaders, heldAfter, ownOf, sameAfter, sourcesOf, type AfterDraft } from './routine-after';
import type { AfterChoices } from '@/lib/routine-after.mjs';
import type { NewReader } from '@/lib/agent-seers.mjs';
import { toast } from './toast';
import { send, warnUnlogged } from './settings-routines';
import { whileSaving } from './while-saving';
import { TryAgain } from './try-again';

type T=(key:string,...values:unknown[])=>string;
type Found=Omit<Extract<RoutineChoices,{state:'found'}>,'state'>&{starts?:AfterChoices|null};
type Choices={state:'loading'}|{state:'unread'}|({state:'found'}&Found);
const efforts=['none','minimal','low','medium','high','xhigh','max','ultra'] as const;

// What differs from the Engine's defaults, in words, under the Routine's schedule. `names` names the Agent's other
// Routines by id, for the ones it follows; one not among them is named as another Routine.
export function RoutineFacts({t,routine,names}:{t:T,routine:Routine,names:Record<string,string>}) {
 const options=routine.options;
 const facts:string[]=[];
 if(options.repeat.times!==null&&!['once','event'].includes(routine.schedule.kind)) facts.push(t(options.repeat.times===1?'routineFactRepeatOne':'routineFactRepeat',options.repeat.times,options.repeat.completed));
 if(options.graceMinutes!==null) facts.push(t('routineFactGrace',options.graceMinutes));
 if(options.catchUp!==null) facts.push(t(options.catchUp?'routineFactCatchUp':'routineFactSkipMissed'));
 if(options.effort) facts.push(t('routineFactEffort',t(`routineEffort.${options.effort}`)));
 if(options.toolsets) facts.push(options.toolsets.length?t('routineFactToolsets',options.toolsets.join(', ')):t('routineFactNoTools'));
 if(options.alsoTo.length) facts.push(t('routineFactAlsoTo',options.alsoTo.join(', ')));
 if(options.failuresTo) facts.push(t('routineFactFailuresTo',options.failuresTo==='local'?t('routineFailuresNowhere'):options.failuresTo==='bot-chat'?t('routineFailuresTeamChat'):options.failuresTo));
 if(options.watchUrl) facts.push(t('routineFactWatch',options.watchUrl));
 if(options.after.length) facts.push(t('routineFactAfter',options.after.map(id=>names[id]??t('routineAnother')).join(', ')));
 if(options.onEngineDisk) facts.push(t('routineFactEngineDisk'));
 if(!facts.length) return null;
 return <span className="rt-uses rt-facts">{facts.map(fact=><span key={fact}><bdi>{fact}</bdi></span>)}</span>;
}

// The parts of `next` that differ from what the Routine holds: only those are sent.
function changed(held:RoutineOptions,next:Omit<RoutineOptions,'repeat'|'onEngineDisk'>&{repeat:number|null}) {
 const out:Record<string,unknown>={};
 const sameList=(a:string[]|null,b:string[]|null)=>a===b||(!!a&&!!b&&a.length===b.length&&a.every(each=>b.includes(each)));
 if(next.repeat!==held.repeat.times) out.repeat=next.repeat;
 for(const key of ['graceMinutes','catchUp','effort','failuresTo','watchUrl'] as const) if(next[key]!==held[key]) out[key]=next[key];
 for(const key of ['toolsets','alsoTo','after'] as const) if(!sameList(next[key],held[key])) out[key]=next[key];
 return out;
}

export function RoutineOptionsForm({t,company,agent,agentName,routine,idPrefix,onClose,onChanged}:{t:T,company:string,agent:string,agentName:string,routine:Routine,idPrefix:string,onClose:()=>void,onChanged:()=>void}) {
 const held=routine.options;
 const [pending,startTransition]=useTransition();
 const [choices,setChoices]=useState<Choices>({state:'loading'});
 const [reads]=useState(readOrder);
 const [times,setTimes]=useState(held.repeat.times===null?'':String(held.repeat.times));
 const [limited,setLimited]=useState(held.repeat.times!==null);
 const [grace,setGrace]=useState(held.graceMinutes===null?'':String(held.graceMinutes));
 const [catchUp,setCatchUp]=useState(held.catchUp===null?'':held.catchUp?'yes':'no');
 const [effort,setEffort]=useState(held.effort??'');
 const [someTools,setSomeTools]=useState(held.toolsets!==null);
 const [toolsets,setToolsets]=useState<string[]>(held.toolsets??[]);
 const [alsoTo,setAlsoTo]=useState<string[]>(held.alsoTo);
 const [failuresTo,setFailuresTo]=useState(held.failuresTo??'');
 const [watchUrl,setWatchUrl]=useState(held.watchUrl??'');
 const [after,setAfter]=useState<string[]>(held.after);
 const [failed,setFailed]=useState<string|null>(null);
 const [wrong,setWrong]=useState<'times'|'grace'|'watch'|'kind'|'value'|'after'|null>(null);
 // What it starts after (#5426), an Administrator's to choose: what it held as the form read it (`base`) and what is chosen now, and
 // the Members to agree to before that is kept.
 const [base,setBase]=useState<AfterDraft|null>(null);
 const [links,setLinks]=useState<AfterDraft|null>(null);
 const [asks,setAsks]=useState<NewReader[]|null>(null);
 // The start was kept and a later change of the same Save was not: what it hands over is still to be sent.
 const [startKept,setStartKept]=useState(false);
 // Whether it runs only when something is new (#4204), a change of its own beside the job's fields.
 const [look,setLook]=useState(()=>draftOf(routine.look??null));
 const routineId=routine.id; const heldNow=useRef(held.after);
 // Asked as the form opens, and again by the "Try again" on a line that says a part of it could not be read. What the
 // person has chosen since stays.
 const readChoices=useCallback(()=>reads.ask<Choices>(asked=>withinLimit(asked,signal=>fetch(`/api/agent-routines/choices?company=${encodeURIComponent(company)}&agent=${encodeURIComponent(agent)}&routine=${encodeURIComponent(routineId)}`,{cache:'no-store',signal})
   .then(async response=>{ const body=await response.json().catch(()=>null); return response.ok&&body&&Array.isArray(body.models)?{state:'found' as const,...body}:{state:'unread' as const}; }))
   .catch(()=>({state:'unread' as const})),read=>{
    setChoices(read);
    const now=read.state==='found'?heldAfter(read.starts,agent,heldNow.current):null;
    setBase(was=>was??now); setLinks(was=>was??now);
   }),[company,agent,routineId,reads]);
 useEffect(()=>{
  const leave=readChoices();
  document.getElementById(`${idPrefix}-runs`)?.focus();
  return leave;
 },[idPrefix,readChoices]);
 const found=choices.state==='found'?choices:null;
 const once=['once','event'].includes(routine.schedule.kind);
 const cron=routine.schedule.kind==='cron';
 // What the Routine holds is always offered, even a toolset, a channel or a Routine the Engine no longer lists.
 const toolChoices=[...(found?.toolsets??[]),...toolsets.filter(name=>!found?.toolsets?.some(each=>each.name===name)).map(name=>({name,label:name}))];
 const targets=found?.targets??[];
 const targetChoices=[...targets,...held.alsoTo.filter(id=>!targets.some(each=>each.id===id)).map(id=>({id,name:id,ready:true}))];
 const others=(found?.routines??[]).filter(each=>each.id!==routine.id).map(({id,name})=>({id,name,gone:false}));
 const otherChoices=[...others,...held.after.filter(id=>!others.some(each=>each.id===id)).map(id=>({id,name:t('routineAnother'),gone:!!found?.routines}))];
 // The gate before a Run is one: what a Routine starts after takes the place of a look and of a page (#5424). One it holds already
 // stays in sight, as it has to go before the start can be set.
 const linked=links?links.on:!!routine.startsAfter;
 // So does one typed here before the start was turned on, which Save says rather than drops (#5426).
 const typed=links?.on?look.on?'look':watchUrl.trim()?'page':null:null;
 const gates=!linked||!!held.watchUrl||!!routine.look||!!typed;
 const toggle=(list:string[],set:(next:string[])=>void,value:string,on:boolean)=>set(on?[...list.filter(each=>each!==value),value]:list.filter(each=>each!==value));
 const save=(agreed?:NewReader[])=>{
  if(pending) return;
  setWrong(null);
  const count=Number(times);
  if(!once&&limited&&!(Number.isInteger(count)&&count>=1&&count<=1000)) { setWrong('times'); document.getElementById(`${idPrefix}-times`)?.focus(); return; }
  const minutes=Number(grace);
  if(cron&&grace.trim()&&!(Number.isInteger(minutes)&&minutes>=0&&minutes<=1440)) { setWrong('grace'); document.getElementById(`${idPrefix}-grace`)?.focus(); return; }
  // A page is not watched beside a look for something new: the Engine looks at it first and would stop the look (#4204).
  // What it starts after hides both: what was typed before is neither checked nor sent (#5424).
  const page=!gates?held.watchUrl??'':look.on?'':watchUrl.trim();
  if(page&&!/^https?:\/\/\S+$/i.test(page)) { setWrong('watch'); document.getElementById(`${idPrefix}-watch`)?.focus(); return; }
  const relinked=!!links&&!!base&&!sameAfter(base,links);
  if(relinked&&links.on&&!links.chosen.length) { setWrong('after'); document.getElementById(`${idPrefix}-after-on`)?.focus(); return; }
  if(relinked&&typed) { setFailed(`routineAfterRule.${typed}`); return; }
  // Those it starts after hand it their results themselves, its own Agent's among them.
  const follows=!relinked&&!startKept?links?held.after:after:links?.on?[]:links?ownOf(links,agent):after;
  const options=changed(held,{repeat:once?held.repeat.times:limited?count:null,graceMinutes:cron&&grace.trim()?minutes:cron?null:held.graceMinutes,catchUp:catchUp===''?null:catchUp==='yes',
   effort:effort||null,toolsets:someTools?toolsets:null,alsoTo,failuresTo:failuresTo||null,watchUrl:page||null,after:follows});
  const newLook=gates&&lookChanged(routine.look??null,look);
  const lacks=newLook?lookWrong(routine.look??null,look):null;
  if(lacks) { setWrong(lacks); document.getElementById(`${idPrefix}-look-${lacks}`)?.focus(); return; }
  const newStarts=relinked&&(links.on||base.on);
  if(!Object.keys(options).length&&!newLook&&!newStarts) { onClose(); return; }
  startTransition(async()=>{
   setFailed(null);
   // What it starts after goes first: it is the one that may be refused, or ask, and then nothing else was changed.
   const starts=newStarts?await send(company,agent,'after',{routine:routine.id,sources:links.on?sourcesOf(links):null,...(agreed?{agreed}:{})}):null;
   if(starts?.readers) { setAsks(starts.readers); return; }
   setAsks(null);
   if(starts?.error) { onChanged(); setFailed(starts.error); return; }
   if(newStarts) { setBase(links); setStartKept(true); }
   // The look is asked of the App, which may not answer: what the job holds is saved before, and Save then sends only the
   // rest. One turned off goes first, as a page may be watched only then.
   const nothing={error:null,unlogged:false};
   const sendOptions=()=>Object.keys(options).length?send(company,agent,'options',{routine:routine.id,options}):nothing;
   const sendLook=()=>newLook?send(company,agent,'look',{routine:routine.id,look:choiceOf(look)}):nothing;
   const [one,other]=look.on?[sendOptions,sendLook]:[sendLook,sendOptions];
   const first=await one(); const second=first.error?nothing:await other();
   const error=first.error??second.error; const unlogged=!!starts?.unlogged||first.unlogged||second.unlogged;
   // Read again after a failed change too: an answer lost on its way may hide one the Engine made.
   onChanged();
   if(error) { setFailed(error); warnUnlogged(t,!!starts?.unlogged); return; }
   toast(t('routineOptionsSaved',routine.name||routine.prompt.slice(0,40)));
   warnUnlogged(t,unlogged);
   onClose();
  });
 };
 const field=(id:string)=>`${idPrefix}-${id}`;
 // Cancel in the question gives the focus back to the Save that asked it.
 const focusSave=useRef(false);
 useEffect(()=>{ if(!asks&&focusSave.current) { focusSave.current=false; document.getElementById(`${idPrefix}-save`)?.focus(); } },[asks,idPrefix]);
 return <form className="panel-form rt-form rt-options" noValidate onSubmit={event=>{ event.preventDefault(); save(); }} aria-labelledby={field('h')}>
  <h5 className="rt-options__h" id={field('h')}>{t('routineOptionsTitle')}</h5>
  {!once&&<fieldset className="rt-field rt-group">
   <legend className="rt-field__l">{t('routineRuns')}</legend>
   <label className="rt-skill"><input type="radio" id={field('runs')} name={field('runs')} checked={!limited} onChange={()=>setLimited(false)}/><span className="rt-skill__text">{t('routineRunsForever')}</span></label>
   <label className="rt-skill"><input type="radio" name={field('runs')} checked={limited} onChange={()=>{ setLimited(true); if(!times) setTimes('1'); }}/><span className="rt-skill__text">{t('routineRunsTimes')}</span></label>
   {limited&&<div className="rt-field rt-inline"><label className="rt-field__l" htmlFor={field('times')}>{t('routineRunsHowMany')}</label>
    <input className="set-input" id={field('times')} type="number" inputMode="numeric" min={1} max={1000} value={times} aria-invalid={wrong==='times'} aria-describedby={field('times-d')} onChange={event=>setTimes(event.target.value)}/>
    <span className="set-hint" id={field('times-d')}>{wrong==='times'?t('routineRunsWrong'):t('routineRunsDone',held.repeat.completed)}</span></div>}
  </fieldset>}
  {cron&&<div className="rt-when">
   <div className="rt-field"><label className="rt-field__l" htmlFor={field('grace')}>{t('routineGrace')}</label>
    <input className="set-input" id={field('grace')} type="number" inputMode="numeric" min={0} max={1440} placeholder={t('routineEngineDefault')} value={grace} aria-invalid={wrong==='grace'}
     aria-describedby={field('grace-d')} onChange={event=>setGrace(event.target.value)}/>
    <span className="set-err" id={field('grace-d')} hidden={wrong!=='grace'}>{wrong==='grace'?t('routineGraceWrong'):null}</span></div>
   <div className="rt-field"><label className="rt-field__l" htmlFor={field('catch')}>{t('routineCatchUp')}</label>
    <select className="set-input" id={field('catch')} value={catchUp} onChange={event=>setCatchUp(event.target.value)}>
     <option value="">{t('routineEngineDefault')}</option><option value="yes">{t('routineCatchUpYes')}</option><option value="no">{t('routineCatchUpNo')}</option></select></div>
  </div>}
  <div className="rt-field"><label className="rt-field__l" htmlFor={field('effort')}>{t('routineEffort')}</label>
   <select className="set-input" id={field('effort')} value={effort} onChange={event=>setEffort(event.target.value)}>
    <option value="">{t('routineEffortModel')}</option>{efforts.map(level=><option key={level} value={level}>{t(`routineEffort.${level}`)}</option>)}</select></div>
  {choices.state==='loading'&&<p className="set-hint shimmer" role="status">{t('routineChoicesLoading')}</p>}
  {choices.state==='unread'&&<p className="set-hint" role="status"><span>{t('routineChoicesUnread')}</span> <TryAgain again={readChoices}/></p>}
  <fieldset className="rt-field rt-group">
   <legend className="rt-field__l">{t('routineTools')}</legend>
   <label className="rt-skill"><input type="radio" name={field('tools')} checked={!someTools} onChange={()=>setSomeTools(false)}/><span className="rt-skill__text">{t('routineToolsAll')}</span></label>
   <label className="rt-skill"><input type="radio" name={field('tools')} checked={someTools} disabled={!found?.toolsets&&!someTools} onChange={()=>setSomeTools(true)}/><span className="rt-skill__text">{t('routineToolsSome')}</span></label>
   {someTools&&(toolChoices.length?<div className="rt-checks">{toolChoices.map(toolset=><label key={toolset.name} className="rt-skill"><input type="checkbox" checked={toolsets.includes(toolset.name)} onChange={event=>toggle(toolsets,setToolsets,toolset.name,event.target.checked)}/>
     <span className="rt-skill__text"><bdi>{toolset.label}</bdi></span></label>)}</div>:<span className="set-hint"><span>{t('routineToolsUnread')}</span> <TryAgain again={readChoices}/></span>)}
   {someTools&&!toolsets.length&&<span className="set-hint">{t('routineToolsNone')}</span>}
  </fieldset>
  <fieldset className="rt-field rt-group">
   <legend className="rt-field__l">{t('routineAlsoTo')}</legend>
   {targetChoices.length?targetChoices.map(target=><label key={target.id} className="rt-skill"><input type="checkbox" checked={alsoTo.includes(target.id)} disabled={!target.ready&&!alsoTo.includes(target.id)} onChange={event=>toggle(alsoTo,setAlsoTo,target.id,event.target.checked)}/>
     <span className="rt-skill__text"><bdi>{target.name}</bdi>{!target.ready&&<span className="rt-skill__d">{t('routineTargetNoHome')}</span>}</span></label>)
    :found&&<span className="set-hint">{found.targets?t('routineTargetsNone'):<><span>{t('routineTargetsUnread')}</span> <TryAgain again={readChoices}/></>}</span>}
  </fieldset>
  <div className="rt-field"><label className="rt-field__l" htmlFor={field('failures')}>{t('routineFailuresTo')}</label>
   <select className="set-input" id={field('failures')} value={failuresTo} onChange={event=>setFailuresTo(event.target.value)}>
    <option value="">{t('routineFailuresSame')}</option><option value="local">{t('routineFailuresNowhere')}</option><option value="bot-chat">{t('routineFailuresTeamChat')}</option>
    {targetChoices.filter(target=>target.ready).map(target=><option key={target.id} value={target.id}>{target.name}</option>)}
    {failuresTo&&!['local','bot-chat'].includes(failuresTo)&&!targetChoices.some(target=>target.id===failuresTo)&&<option value={failuresTo}>{failuresTo}</option>}</select></div>
  {gates&&(!once||!!routine.look)&&<LookFields t={t} company={company} agent={agent} idPrefix={idPrefix} held={routine.look??null} draft={look} wrong={wrong==='kind'||wrong==='value'?wrong:null} limited={!once&&limited} onChange={next=>{ setLook(next); setWrong(null); }}/>}
  {!look.on&&gates&&<div className="rt-field"><label className="rt-field__l" htmlFor={field('watch')}>{t('routineWatch')}</label>
   <input className="set-input" id={field('watch')} type="url" dir="ltr" inputMode="url" maxLength={2000} placeholder={t('routineWatchPlaceholder')} value={watchUrl} aria-invalid={wrong==='watch'} aria-describedby={field('watch-d')} onChange={event=>setWatchUrl(event.target.value)}/>
   <span className="set-err" id={field('watch-d')} hidden={wrong!=='watch'}>{wrong==='watch'?t('routineWatchWrong'):null}</span></div>}
  {links&&base&&found?.starts?<AfterFields retry={readChoices} t={t} idPrefix={idPrefix} agent={agent} schedule={routine.schedule} zone={routine.timezone} starts={found.starts} base={base} draft={links} wrong={wrong==='after'} onChange={next=>{ setLinks(next); setWrong(null); setAsks(null); setFailed(null); }}/>
   :<fieldset className="rt-field rt-group rt-after">
   <legend className="rt-field__l">{t('routineAfter')}</legend>
   {otherChoices.length?otherChoices.map(other=><label key={other.id} className="rt-skill"><input type="checkbox" checked={after.includes(other.id)} disabled={!!routine.startsAfter&&!after.includes(other.id)} onChange={event=>toggle(after,setAfter,other.id,event.target.checked)}/>
     <span className="rt-skill__text"><bdi>{other.name}</bdi>{other.gone&&<span className="rt-skill__d">{t('routineAfterGone')}</span>}</span></label>)
    :found&&<span className="set-hint">{t('routineAfterNone')}</span>}
   {routine.startsAfter&&choices.state!=='loading'&&<span className="set-hint"><span>{t(choices.state==='unread'||found?.starts?'routineStartsAfterUnread':'routineStartsAfterHint')}</span>{(choices.state==='unread'||found?.starts)&&<> <TryAgain again={readChoices}/></>}</span>}
  </fieldset>}
  {held.onEngineDisk&&<p className="set-hint">{t('routineEngineDiskHint')}</p>}
  {failed===agentsOlder?<span className="set-hint"><AgentsOlder company={company} onUpdated={()=>setFailed(null)}/></span>:failed&&<span className="set-err" role="alert">{t(failed)}</span>}
  {asks?<AgreeToReaders t={t} idPrefix={idPrefix} agentName={agentName} readers={asks} pending={pending} onAgree={()=>save(asks)} onCancel={()=>{ setAsks(null); focusSave.current=true; }}/>:<div className="panel-form__row panel-form__row--end">
   <button type="button" className="btn btn--secondary btn--sm" {...whileSaving(pending)} onClick={()=>{ if(!pending) onClose(); }}>{t('routineCancel')}</button>
   <button type="submit" id={field('save')} className="btn btn--primary btn--sm" {...whileSaving(pending)}>{t('routineSave')}</button></div>}
 </form>;
}
