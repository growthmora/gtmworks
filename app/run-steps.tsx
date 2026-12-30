'use client';
// The tool calls the Engine reported for a reply's Run (#141; design-reference: stepsHTML, toggle-steps): how many and
// how long, on a button that opens and closes their list, one line per call and whether it ended ("Done") or failed
// ("Failed", in the danger colour with an alert, and the first line of the Engine's error under it, #1640). A call reads
// as Hermes's own label of it where Hermes gave one (#1329), and
// pressing it shows the raw detail beneath: the tool's name and the Engine's preview, the line a call with no label reads
// as. Opened, the lines rise one after another and each check draws itself, only for a moment after opening (`is-just`).
// Drawn by a Conversation, which supplies the words of its own catalogue; Hermes's labels are its own words, never in it.
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ShellIcon } from '@/components/shell-icon';
import { counted } from '@/lib/i18n.mjs';
import { CopyPill } from '@/app/reply-markdown';
import { RunningTime } from '@/app/running-time';
import type { RunStep, RunSteps } from '@/lib/conversations';
import type { StepDetail, StepFieldName } from '@/lib/step-detail.mjs';
import { stepWords } from '@/lib/step-words.mjs';

export type StepsText=(key:string,...values:unknown[])=>string;
export type StepsBidiText=(key:string,...values:ReactNode[])=>ReactNode[];
// The words of a tool the page names itself (lib/step-words.mjs), live and once the reply is in; Hermes's name for any other.
const stepName=(tool:string,c:StepsText)=>{ const words=stepWords(tool); return words?c(words):tool; };
const justFor=700;
// How many Steps a list that stands open by itself shows, its newest (#5523).
const standingSteps=5;
// A call as the Engine names it: the tool, and its preview after it.
export const rawLine=(step:{tool:string,preview:string|null},c:StepsText,cb:StepsBidiText):ReactNode[]=>
 step.preview?cb('stepLine',stepName(step.tool,c),step.preview):[<bdi key="tool">{stepName(step.tool,c)}</bdi>];

// What a Step opens to (#1475; design-reference-conversation 5-reading-a-reply.html "Steps"): `live` is what the open
// Turn's read sent for it, `load` reads it from the session once the reply is in. While neither has it, a Step opens to
// its raw line, as #1329 drew it.
// `since` and `until` (#1549): when the call running now started and, once the Turn ended, when it did, on the page's clock.
export type StepOpening={live?:(step:RunStep)=>StepDetail|undefined,load?:(index:number)=>Promise<StepDetail|null>,since?:number,until?:number};

const fieldWords:Record<StepFieldName,{name:string,what:string}>={
 query:{name:'stepFieldQuery',what:'stepWhatQuery'},command:{name:'stepFieldCommand',what:'stepWhatCommand'},path:{name:'stepFieldPath',what:'stepWhatPath'},
 link:{name:'stepFieldLink',what:'stepWhatLink'},code:{name:'stepFieldCode',what:'stepWhatCode'},output:{name:'stepFieldOutput',what:'stepWhatOutput'},
};
const copyNames=(what:string,c:StepsText)=>({idle:c('stepCopyWhat',what),done:c('stepCopiedWhat',what),fail:c('stepNotCopiedWhat',what)});
// One part with its small name and Copy, which copies exactly what it shows.
function Field({name,what,text,term,c}:{name:string,what:string,text:string,term?:boolean,c:StepsText}) {
 return <div className="fld"><div className="fld__h"><span className="fld__n">{name}</span><CopyPill text={text} names={copyNames(what,c)} c={c}/></div>
  <pre className={`code${term?' term':''}`} dir="ltr">{text}</pre></div>;
}
function Opened({step,running,detail,id,c,cb}:{step:RunStep,running:boolean,detail:StepDetail|null,id:string,c:StepsText,cb:StepsBidiText}) {
 const raw=useId(); const [rawOpen,setRawOpen]=useState(false);
 const shown=detail?.fields.filter(field=>!running||field.name!=='output')??[];
 const parts=detail?[
  ...(detail.args?[<Field key="args" name={c('stepFieldArguments')} what={c('stepWhatArguments')} text={detail.args} c={c}/>]:[]),
  ...(detail.answer&&!running?[<Field key="answer" name={c('stepFieldAnswer')} what={c('stepWhatAnswer')} text={detail.answer} c={c}/>]:[]),
 ]:[];
 // A call with nothing but its raw call shows its arguments and raw answer at once; any other keeps them one more press away.
 const direct=!shown.length&&!detail?.links.length;
 const seconds=detail?.seconds!=null&&detail.seconds>=1&&!running?c(...counted('stepsSeconds',Math.round(detail.seconds))):null;
 const line=rawLine(step,c,cb);
 return <div className="sdet" id={id}>
  {running&&<p className="sdet__sum"><ShellIcon name="hourglass"/><span>{c('stepRunningNow')}</span></p>}
  {step.state==='failed'&&detail?.error&&<p className="sdet__sum sdet__sum--fail"><ShellIcon name="alert"/><span dir="auto">{detail.error}</span></p>}
  {shown.map(field=><Field key={field.name} name={c(fieldWords[field.name].name)} what={c(fieldWords[field.name].what)} text={field.text} term={field.name==='output'&&step.tool==='terminal'} c={c}/>)}
  {!!detail?.links.length&&<div className="fld"><div className="fld__h"><span className="fld__n">{c('stepFieldLinks')}</span></div>
   <ul className="links">{detail.links.map(link=><li key={link}><ShellIcon name="link"/><a href={link} target="_blank" rel="noreferrer" dir="ltr">{link.replace(/^https?:\/\//,'')}</a>
    <CopyPill text={link} names={copyNames(c('stepWhatLink'),c)} c={c}/></li>)}</ul></div>}
  {!!parts.length&&(direct?parts:<div className="sdet__raw">
   <button type="button" className="link-btn" aria-expanded={rawOpen} aria-controls={raw} onClick={()=>setRawOpen(!rawOpen)}><ShellIcon name="code"/><span>{c('stepRaw')}</span><ShellIcon name="chevronDown" className="chev"/></button>
   <div className="sdet__rawb" id={raw} hidden={!rawOpen}>{parts}</div></div>)}
  <p className="sdet__meta">{seconds?cb('stepTook',<bdi key="line">{line}</bdi>,seconds):line}</p>
 </div>;
}

// A Step's line (#1329): Hermes's label where it gave one, its raw line otherwise; pressing it opens it beneath (#1475).
// `used`: told as it is opened.
function Step({step,index,opening,used,c,cb}:{step:RunStep,index:number,opening?:StepOpening,used:()=>void,c:StepsText,cb:StepsBidiText}) {
 const detail=useId(); const [open,setOpen]=useState(false);
 // What the session read gave: undefined before a read, null while one is on its way, 'failed' when it did not answer,
 // which the next press reads again.
 const [loaded,setLoaded]=useState<StepDetail|null|'failed'|undefined>(undefined);
 const live=opening?.live?.(step);
 // What the live Turn told of it stays shown once the reply is stored under the same Step (#5124).
 const [told,setTold]=useState(live);
 if(live&&live!==told) setTold(live);
 // A Step of the open Turn still running (`started` in a reply once it is in is one that never ended, as today).
 const running=step.state==='started'&&!!opening?.live;
 const opens=!!step.label||!!live||!!opening?.load;
 const press=()=>{
  setOpen(!open); if(!open) used();
  const load=opening?.load;
  if(!open&&!live&&load&&(loaded===undefined||loaded==='failed')) { setLoaded(null); load(index).then(got=>setLoaded(got??'failed'),()=>setLoaded('failed')); }
 };
 const line=step.label?<bdi>{step.label}</bdi>:rawLine(step,c,cb);
 // The call running now counts its own time beside Running (#1549).
 const state=step.state==='started'?(running?<span className="step__state step__state--run"><span>{c('stepRunning')}</span>
  <RunningTime since={opening?.since} until={opening?.until} className="step__time" label={time=>c('stepRunningFor',time)}/></span>:null)
  :<span className={`step__state${step.state==='failed'?' step__state--fail':''}`}>{step.state==='done'?<><ShellIcon name="check" className="step__ck"/>{c('stepDone')}</>:<><ShellIcon name="alert"/>{c('stepFailed')}</>}</span>;
 return <li className={`step step--${running?'run':step.state}`} style={{'--i':index} as CSSProperties}><span className="step__dot" aria-hidden="true"/>
  <span className="step__label">{opens?<button type="button" className="step__open" aria-expanded={open} aria-controls={detail} onClick={press}>{line}</button>:line}</span>
  {state}
  {step.state==='failed'&&step.error&&<p className="step__error" dir="auto">{step.error}</p>}
  {opens&&open&&<Opened step={step} running={running} detail={live??(loaded==='failed'?null:loaded)??told??null} id={detail} c={c} cb={cb}/>}
 </li>;
}

// A stored Step names no call, so each keeps the name it had in the live Turn it takes the place of, by its place (#5124). The live
// one may have told fewer: it stops at the most a read tells (`mostLiveSteps`), so those it told keep their names when they are the
// first of the stored ones.
export function useCallNames(steps:readonly RunStep[]):(at:number)=>string|undefined {
 const [told,setTold]=useState<{call:string,tool:string}[]>([]);
 const named=steps.flatMap(({call,tool})=>call?[{call,tool}]:[]);
 if(named.length&&(named.length!==told.length||named.some((one,at)=>one.call!==told[at].call))) setTold(named);
 const same=told.length===steps.length||told.length<steps.length&&told.every((one,at)=>one.tool===steps[at].tool);
 return at=>steps[at]?.call??(same?told[at]?.call:undefined);
}

// `opened`: as the person left it in the live Turn, when they did (#646); `toggled` hears each press on it, and the first Step
// opened in it, which holds it open. `standing` (#5523): it stands open by itself, the newest group of a Turn at work, on its
// newest Steps alone, with a line that shows the ones before them and leaves the focus on the group's own line, so a Turn of a hundred calls never grows the page by a line each.
// `knowledge` (#2476): the Company knowledge line, drawn with its book icon as the fold's first row; it is no call, so the
// count and the closed fold do not change.
export function StepsList({steps,c,cb,opened,standing=false,toggled,opening,knowledge}:{steps:RunSteps,c:StepsText,cb:StepsBidiText,opened?:boolean,standing?:boolean,toggled?:(open:boolean)=>void,opening?:StepOpening,knowledge?:ReactNode}) {
 const list=useId(); const toggle=useRef<HTMLButtonElement>(null);
 // What the person left it as, and the first Step drawn then: a list they opened shows them all.
 const [left,setLeft]=useState<{open:boolean,from:number}|null>(null); const [openedAt,setOpenedAt]=useState<number|null>(null);
 useEffect(()=>{ if(openedAt===null) return; const timer=setTimeout(()=>setOpenedAt(null),justFor); return ()=>clearTimeout(timer); },[openedAt]);
 const open=left?.open??opened??standing;
 const from=left?.from??(standing&&opened===undefined?Math.max(0,steps.list.length-standingSteps):0);
 const leave=(open:boolean,from:number)=>{ setLeft({open,from}); toggled?.(open); };
 const nameOf=useCallNames(steps.list);
 // A live Turn's call running now is drawn at the list's end (#1475) but is not yet used: the count is of those that ended,
 // and a list of only that call reads Running.
 const count=steps.list.filter(step=>!(opening?.live&&step.state==='started')).length;
 // Each count takes its number's form (#1415): Egyptian Arabic's plural for three to ten (أدوات, دقايق, ثواني) and the
 // singular otherwise, as the reference does up to ten; English's plural from two.
 const used=count||!steps.list.length?c(...counted('stepsUsed',count)):c('stepRunning');
 const minutes=Math.floor((steps.seconds??0)/60); const seconds=(steps.seconds??0)%60;
 const secondsText=c(...counted('stepsSeconds',seconds)); const minutesText=c(...counted('stepsMinutes',minutes));
 const took=steps.seconds===null?null:!minutes?secondsText:seconds?c('stepsMinutesSeconds',minutesText,secondsText):minutesText;
 return <div className="steps">
  <button ref={toggle} type="button" className="steps__toggle" aria-expanded={open} aria-controls={list} onClick={()=>{ leave(!open,0); setOpenedAt(open?null:Date.now()); }}>
   <span>{took?c('stepsUsedTook',used,took):used}</span><ShellIcon name="chevronDown" className="chev"/>
  </button>
  <ol className={`steps__list${open&&openedAt!==null?' is-just':''}`} id={list} hidden={!open}>{knowledge&&<li className="steps__note"><ShellIcon name="book"/><span>{knowledge}</span></li>}{from>0&&<li className="steps__note"><button type="button" className="steps__more" onClick={()=>{ toggle.current?.focus(); leave(true,0); }}>{c('stepsShowEarlier',from)}</button></li>}{steps.list.map((step,index)=>index<from?null:
   <Step key={nameOf(index)??index} step={step} index={index} opening={opening} used={()=>{ if(!left?.open) leave(true,from); }} c={c} cb={cb}/>)}</ol>
 </div>;
}
