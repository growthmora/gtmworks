'use client';
// One tool call the Engine reported for a Turn (#141, #1475, #5660): a row of the card its work opens to (app/turn-work.tsx), what was done in
// quiet grey and then its subject, and "Failed" in the danger colour, the only state said. A call reads as Hermes's own label of it
// where Hermes gave one (#1329), else in the page's words (lib/step-words.mjs), and pressing it opens what the Engine holds of it
// beneath: the parts that matter for its kind, and the raw detail.
// Drawn by a Conversation, which supplies the words of its own catalogue; Hermes's labels are its own words, never in it.
import { useId, useState, type ReactNode } from 'react';
import { ShellIcon } from '@/components/shell-icon';
import { counted } from '@/lib/i18n.mjs';
import { CopyPill } from '@/app/reply-markdown';
import type { RunStep } from '@/lib/conversations';
import type { StepDetail, StepFieldName } from '@/lib/step-detail.mjs';
import { saysCode, saysFile, stepWords } from '@/lib/step-words.mjs';
import { directionOf } from '@/lib/bidi';

export type StepsText=(key:string,...values:unknown[])=>string;
export type StepsBidiText=(key:string,...values:ReactNode[])=>ReactNode[];
// The words of a tool the page names itself (lib/step-words.mjs), as it runs or once it ended; Hermes's name for any other.
const stepName=(tool:string,c:StepsText,ended=false)=>{ const words=stepWords(tool); return words?c(ended?words.done:words.now):tool; };
/** What a call is said as: Hermes's own label where it gave one, else the page's words. */
export const saidOf=({tool,label}:{tool:string,label?:string},c:StepsText,ended:boolean)=>label??stepName(tool,c,ended);
// A call with its preview after it, on one line. `ended`: in the words of a call that is over.
export const rawLine=(step:{tool:string,preview:string|null},c:StepsText,cb:StepsBidiText,ended=false):ReactNode[]=>
 step.preview?cb('stepLine',stepName(step.tool,c,ended),step.preview):[<bdi key="tool">{stepName(step.tool,c,ended)}</bdi>];

// What a Step opens to (#1475; design-reference-conversation 5-reading-a-reply.html "Steps"): `live` is what the open
// Turn's read sent for it, `load` reads it from the session once the reply is in. While neither has it, a Step opens to
// its raw line, as #1329 drew it.
export type StepOpening={live?:(step:RunStep)=>StepDetail|undefined,load?:(index:number)=>Promise<StepDetail|null>};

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
 const line=rawLine(step,c,cb,!running); const error=detail?.error??step.error;
 return <div className="sdet" id={id}>
  {running&&<p className="sdet__sum"><ShellIcon name="hourglass"/><span>{c('stepRunningNow')}</span></p>}
  {step.state==='failed'&&error&&<p className="sdet__sum sdet__sum--fail"><ShellIcon name="alert"/><span dir="auto">{error}</span></p>}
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

// A Step's row: what was done, its subject on the same line, cut when too long, and "Failed" after it; pressing it opens it beneath
// (#1475). A chevron only where there is more to open. `used`: told as it is opened.
export function Step({step,index,opening,working=false,used,c,cb}:{step:RunStep,index:number,opening?:StepOpening,working?:boolean,used:()=>void,c:StepsText,cb:StepsBidiText}) {
 const detail=useId(); const [open,setOpen]=useState(false);
 // What the session read gave: undefined before a read, null while one is on its way, 'failed' when it did not answer,
 // which the next press reads again.
 const [loaded,setLoaded]=useState<StepDetail|null|'failed'|undefined>(undefined);
 const live=opening?.live?.(step);
 // What the live Turn told of it stays shown once the reply is stored under the same Step (#5124).
 const [told,setTold]=useState(live);
 if(live&&live!==told) setTold(live);
 // `working`: the work it is of goes on. A Step of it still running (`started` in a reply once it is in is one that never ended, as today).
 const running=step.state==='started'&&working; const failed=step.state==='failed';
 const opens=!!step.label||!!live||!!opening?.load||failed&&!!step.error;
 const press=()=>{
  setOpen(!open); if(!open) used();
  const load=opening?.load;
  if(!open&&!live&&load&&(loaded===undefined||loaded==='failed')) { setLoaded(null); load(index).then(got=>setLoaded(got??'failed'),()=>setLoaded('failed')); }
 };
 const said=saidOf(step,c,!running);
 // Hermes's label of its tool search names what it searched for already.
 const subject=step.preview&&!step.label?.includes(step.preview)?step.preview:null; const code=saysCode(step.tool);
 // A file's path with right-to-left words in it: its folder and its name apart, so the name is read in its own direction and
 // cut at its own end. Any other stays one run of text, and is read aloud with nothing put into it.
 const path=subject&&saysFile(step.tool)?/^(.*\/)([^/]+)$/.exec(subject):null;
 const file=path?.slice(1).some(part=>directionOf(part,'ltr')==='rtl')?path:null;
 const line=<><span className="step__label"><bdi className="step__said">{said}</bdi>{subject&&<>{' '}{file?<span className="step__subject step__subject--file" dir="ltr"><bdi className="step__folder" dir="ltr">{file[1]}</bdi><bdi className="step__name" dir="auto">{file[2]}</bdi></span>
  :<bdi className={`step__subject${code?' step__subject--code':''}`} dir={code?'ltr':'auto'}>{subject}</bdi>}</>}</span>
  {failed&&<>{' '}<span className="step__state step__state--fail">{c('stepFailed')}</span></>}</>;
 return <li className={`step step--${running?'run':step.state}`}>
  {opens?<button type="button" className="step__open" aria-expanded={open} aria-controls={detail} onClick={press}>{line}<ShellIcon name="chevronDown" className="chev"/></button>:<div className="step__line">{line}</div>}
  {opens&&open&&<Opened step={step} running={running} detail={live??(loaded==='failed'?null:loaded)??told??null} id={detail} c={c} cb={cb}/>}
 </li>;
}

// A stored Step names no call, so each keeps the name it had in the live Turn it takes the place of, by its place (#5124). The live
// one may have told fewer: a read can be cut before the Turn's last calls, so those it told keep their names when they are the
// first of the stored ones.
export function useCallNames(steps:readonly RunStep[]):(at:number)=>string|undefined {
 const [told,setTold]=useState<{call:string,tool:string}[]>([]);
 const named=steps.flatMap(({call,tool})=>call?[{call,tool}]:[]);
 if(named.length&&(named.length!==told.length||named.some((one,at)=>one.call!==told[at].call))) setTold(named);
 const same=told.length===steps.length||told.length<steps.length&&told.every((one,at)=>one.tool===steps[at].tool);
 return at=>steps[at]?.call??(same?told[at]?.call:undefined);
}
