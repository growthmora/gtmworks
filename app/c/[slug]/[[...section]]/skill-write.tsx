'use client';
import { startTransition, useActionState, useState } from 'react';
import { useHydrated } from '@/lib/hydrated';
import { writeSkill } from './skill-actions';
import type { SkillAnswer } from './skill-answer';

// As drawn: a saved Skill also names the Agent it was saved for, as chosen when it was saved.
type Shown=null|Exclude<SkillAnswer,{state:'written'}>|{state:'written',name:string,agent:string,openKept?:true};
// The header a new Skill starts from: the SKILL.md fields the Engine reads. What it takes in them is the Engine's to say.
const starter='---\nname: \ndescription: \n---\n\n';

// One form that writes a SKILL.md into one Agent's own profile: from a file, or from the text typed in its box. The
// answer is drawn beside the form, and the Agent chosen and the text written stay as they were after a refusal, so the
// person changes what was refused and saves again; a saved Skill is named, and the box starts again from the header.
// Its words come from the server component (skills.en.json), so no catalogue reaches the browser.
// The form is sent from its own submit, never as `<form action>`: React resets such a form once its action answers, which
// puts the select back on the first Agent while the page still holds the one chosen, and the next save went to the wrong
// Agent. A file is taken out once answered: one changed on disk since it was picked can no longer be read.
export default function SkillWrite({company,slug,agents,file,words}:{company:string,slug:string,agents:{id:string,name:string}[],file:boolean,words:Record<string,string>}) {
 const s=(key:string,...values:unknown[])=>words[key].replace(/\{(\d+)\}/g,(_,index)=>String(values[Number(index)] ?? ''));
 const [agent,setAgent]=useState(agents[0]?.id||''); const [text,setText]=useState(starter); const [round,setRound]=useState(0);
 const [answer,write,pending]=useActionState(async(_previous:Shown,form:FormData):Promise<Shown>=>{ const done:SkillAnswer=await writeSkill(form).catch(()=>({state:'failed'} as const)); if(file) setRound(now=>now+1); if(done?.state!=='written') return done; if(!file) setText(starter); return {...done,agent:agents.find(one=>one.id===form.get('agent'))?.name||''}; },null);
 // Read-only until hydrated, and while a save is on its way: text typed into the server-drawn form before this chunk
 // arrives would be lost, and so would text typed during a save that then succeeds and starts the box again.
 const hydrated=useHydrated();
 const why=answer?.state==='rejected'?<li dir="auto">{answer.reason}</li>:answer?.state==='problem'&&Object.hasOwn(words,answer.problem)?<li>{s(answer.problem)}</li>:null;
 const notice=answer===null?null:answer.state==='written'?<p className="agent-notice" role="status">{s(answer.openKept?'skillSavedOpenKept':'skillSaved',answer.name,answer.agent)}</p>
  :<section className="panel agent-notice" role="alert">{why?<><p>{s('skillNotInstalled')}</p><ul>{why}</ul>{answer.state==='rejected'&&<p>{s('skillEngineRefused')}</p>}</>:<p>{answer.state==='unsure'?s('skillUnsure',answer.name):answer.state==='stopped'&&Object.hasOwn(words,answer.problem)?s(answer.problem):s('skillCouldNotBeChanged')}</p>}</section>;
 return <>
  <form onSubmit={event=>{ event.preventDefault(); if(pending) return; const form=event.currentTarget; const sent=new FormData(form); startTransition(()=>write(sent)); }} className={file?'agent-create-form':'agent-webhook-form'}>
   <input type="hidden" name="company" value={company}/><input type="hidden" name="slug" value={slug}/>
   <label>{s('skillAgent')}{' '}<select className="field" name="agent" required value={agent} onChange={event=>setAgent(event.target.value)}>{agents.map(one=><option key={one.id} value={one.id}>{one.name}</option>)}</select></label>
   {file?<label>{s('skillFile')}{' '}<input key={round} name="file" type="file" accept=".md,text/markdown" required/></label>
    :<label>{s('skillText')}{' '}<textarea className="field" name="content" dir="ltr" rows={8} required readOnly={!hydrated||pending} aria-describedby={`skill-header-${slug}`} value={text} onChange={event=>setText(event.target.value)}/></label>}
   {!file&&<p className="skill-header-hint" id={`skill-header-${slug}`}>{s('skillHeaderHint')}</p>}
   <button className="button" disabled={!hydrated||pending}>{s(file?'installSkill':'saveSkill')}</button>
  </form>
  {notice}
 </>;
}
