'use client';
// A question of several parts the Agent asks at once on a Turn on the Engine's socket (#1484, B21; Hermes Desktop's own
// batch card, apps/desktop/src/components/assistant-ui/clarify/pending.tsx, in gtmworks's question card look,
// app/question-card.tsx): "2 of 3 answered" over the parts, each with its lettered choices (a toggle each where several
// may be picked) and a line for the person's own words, and a Skip that leaves it unanswered. Nothing reaches the Engine
// until the one "Confirm and continue", which sends every part's answer at once, a skipped one as skipped, so it is
// confirmed once. Settled, each part shows the answer given, "Skipped", or the question as closed.
// Every word on it but the progress, the letters, Skip and the button is the Engine's, laid out in its own direction
// (#1042).
import { useState } from 'react';
import { ShellIcon } from '@/components/shell-icon';
import { OwnWords, ownDirection } from '@/lib/bidi';
import { useI18n } from '@/lib/i18n-client';
import type { LivePart } from '@/lib/conversation-live.mjs';

// A part's answer on its way: picks (their indexes), words, or skipped.
export type PartGiven={choice:number|number[]}|{text:string}|{skip:true};
// Sends every part's answer, in order; null when taken, else the refusal's message key.
export type AnswerParts=(parts:PartGiven[])=>Promise<string|null>;
type Stage={picks:number[],words:string,skipped:boolean};
const empty:Stage={picks:[],words:'',skipped:false};
// What a part's stage sends, or null while it holds nothing.
const givenOf=(part:LivePart,stage:Stage):PartGiven|null=>{
 if(stage.skipped) return {skip:true};
 if(stage.picks.length) return {choice:part.multiple?stage.picks:stage.picks[0]};
 return stage.words.trim()?{text:stage.words}:null;
};

export function QuestionPartsCard({parts,state,answer,fresh}:{parts:LivePart[],state:{kind:'open'}|{kind:'answered',answers:(string|string[]|null)[]}|{kind:'closed'},answer?:AnswerParts,fresh:boolean}) {
 const {t}=useI18n();
 const keys=Array.from(t('questionLetters'));
 const [stages,setStages]=useState<Stage[]>(()=>parts.map(()=>empty));
 const [sending,setSending]=useState(false); const [error,setError]=useState('');
 const [sent,setSent]=useState<(string|string[]|null)[]|null>(null);
 const stage=(at:number,change:(now:Stage)=>Stage)=>setStages(now=>now.map((each,index)=>index===at?change(each):each));
 const given=parts.map((part,at)=>givenOf(part,stages[at]));
 const answered=given.filter(each=>each&&!('skip' in each)).length;
 // What shows once the parts were sent: the record's answers, else this page's own while they are confirmed.
 const settled=state.kind==='answered'?state.answers:sent;
 const confirm=async()=>{
  if(!answer||sending||!answered) return;
  setSending(true); setError('');
  const all=given.map(each=>each??{skip:true as const});
  const failure=await answer(all);
  if(failure) { setSending(false); setError(failure); return; }
  setSent(all.map((each,at)=>'skip' in each?null:'text' in each?each.text:Array.isArray(each.choice)?each.choice.map(index=>parts[at].choices[index]):parts[at].choices[each.choice]));
 };
 const frame=`reply-card reply-card--question reply-card--parts${settled||state.kind==='closed'?' is-resolved':''}${fresh?' card-in':''}`;
 const label=t('questionProgress',String(settled?settled.filter(each=>each!==null).length:answered),String(parts.length));
 return <div className={frame} role="group" aria-label={label}>
  <div className="qcard__head"><span className="qcard__hint" role="status">{state.kind==='closed'?t('questionClosed'):settled?t('questionAnswered'):label}</span></div>
  {parts.map((part,at)=>{
   const dir=ownDirection(part.text); const now=stages[at];
   const head=(hint?:string)=><div className="qpart__head"><OwnWords className="qcard__q" text={part.text}/>{hint&&<span className="qcard__hint">{hint}</span>}</div>;
   if(settled||state.kind==='closed') {
    const said=settled?.[at]??null;
    if(said===null) return <div key={at} className="qpart" dir={dir}>{head(t(state.kind==='closed'?'questionClosed':'questionSkipped'))}</div>;
    const words=typeof said==='string'?[said]:said;
    return <div key={at} className="qpart" dir={dir}>{head()}<div className="qcard__opts">{words.map((text,index)=>{
     const letter=part.choices.findIndex(choice=>choice.trim()===text.trim());
     return <div key={index} className={`opt is-chosen${letter<0?' opt--typed':''}`}>
      {letter>=0&&<span className="opt__key" aria-hidden="true">{keys[letter]}</span>}<OwnWords className="opt__t" text={text}/><ShellIcon name="check" className="opt__check"/>
     </div>;
    })}</div></div>;
   }
   if(!answer) return <div key={at} className="qpart" dir={dir}>{head()}{part.choices.length>0&&<div className="qcard__opts">{part.choices.map((choice,index)=><div key={index} className="opt opt--static">
    <span className="opt__key" aria-hidden="true">{keys[index]}</span><OwnWords className="opt__t" text={choice}/></div>)}</div>}</div>;
   return <div key={at} className={`qpart${now.skipped?' is-skipped':''}`} dir={dir} role="group" aria-label={part.text}>
    {head(now.skipped?t('questionSkipped'):undefined)}
    {!now.skipped&&part.choices.length>0&&<div className="qcard__opts">{part.choices.map((choice,index)=><button key={index} type="button" className="opt" aria-pressed={now.picks.includes(index)} disabled={sending}
      onClick={()=>stage(at,was=>({...was,words:'',picks:part.multiple?(was.picks.includes(index)?was.picks.filter(each=>each!==index):[...was.picks,index].sort((a,b)=>a-b)):(was.picks[0]===index?[]:[index])}))}>
      <span className="opt__key" aria-hidden="true">{keys[index]}</span><OwnWords className="opt__t" text={choice}/>{now.picks.includes(index)&&<ShellIcon name="check" className="opt__check"/>}
     </button>)}</div>}
    {/* The person's own words, beside the choices too, as the single question takes them: typed, they replace the picks. */}
    {!now.skipped&&<div className="qpart__words"><textarea className="qpart__input" rows={2} dir="auto" maxLength={20000} aria-label={t('questionPartAnswer',part.text)} value={now.words} disabled={sending}
      onChange={event=>{ const words=event.target.value; stage(at,was=>({...was,words,picks:words.trim()?[]:was.picks})); }}/></div>}
    <div className="qpart__skip"><button type="button" className="btn btn--secondary" disabled={sending} onClick={()=>stage(at,was=>was.skipped?empty:{...empty,skipped:true})}>{t(now.skipped?'questionUnskip':'questionSkip')}</button></div>
   </div>;
  })}
  {error&&!settled&&<p className="qcard__error" role="alert">{t(error)}</p>}
  {answer&&!settled&&state.kind==='open'&&<div className="card__actions"><button type="button" className="btn btn--primary" disabled={!answered||sending} aria-busy={sending||undefined} onClick={()=>void confirm()}>{t('questionConfirm')}</button></div>}
 </div>;
}
