'use client';
import { useActionState, useState, useSyncExternalStore } from 'react';
import { writeSkill } from './skill-actions';

// How a write of a SKILL.md ended (#1360): saved, with the Skill's name; refused by gtmworks for a reason it names; refused
// by the Engine, with the Engine's own sentence (its rules on a Skill's text are Hermes's, never copied here); or failed.
export type SkillAnswer=null|{state:'written',name:string}|{state:'problem',problem:string}|{state:'rejected',reason:string}|{state:'failed'};
// The header a new Skill starts from: the SKILL.md fields the Engine reads. What it takes in them is the Engine's to say.
// As drawn: a saved Skill also names the Agent it was saved for, as chosen when it was saved.
type Shown=null|Exclude<SkillAnswer,{state:'written'}|null>|{state:'written',name:string,agent:string};
const starter='---\nname: \ndescription: \n---\n\n';

// One form that writes a SKILL.md into one Agent's own profile: from a file, or from the text typed in its box. The
// answer is drawn beside the form, and the Agent chosen and the text written stay as they were after a refusal, so the
// person changes what was refused and saves again; a saved Skill is named, and the box starts again from the header.
// Its words come from the server component (skills.en.json, skills.ar.json), so no catalogue reaches the browser.
export default function SkillWrite({company,slug,agents,file,words}:{company:string,slug:string,agents:{id:string,name:string}[],file:boolean,words:Record<string,string>}) {
 const s=(key:string,...values:unknown[])=>words[key].replace(/\{(\d+)\}/g,(_,index)=>String(values[Number(index)] ?? ''));
 const [agent,setAgent]=useState(agents[0]?.id||''); const [text,setText]=useState(starter);
 const [answer,write,pending]=useActionState(async(_previous:Shown,form:FormData):Promise<Shown>=>{ const done=await writeSkill(null,form); if(done?.state!=='written') return done; if(!file) setText(starter); return {...done,agent:agents.find(one=>one.id===form.get('agent'))?.name||''}; },null);
 // Read-only until hydrated: text typed into the server-drawn form before this chunk arrives would be lost.
 const hydrated=useSyncExternalStore(()=>()=>{},()=>true,()=>false);
 const why=answer?.state==='rejected'?<li dir="auto">{answer.reason}</li>:answer?.state==='problem'&&Object.hasOwn(words,answer.problem)?<li>{s(answer.problem)}</li>:null;
 const notice=answer===null?null:answer.state==='written'?<p className="agent-notice" role="status">{s('skillSaved',answer.name,answer.agent)}</p>
  :<section className="panel agent-notice" role="alert">{why?<><p>{s('skillNotInstalled')}</p><ul>{why}</ul>{answer.state==='rejected'&&<p>{s('skillEngineRefused')}</p>}</>:<p>{s('skillCouldNotBeChanged')}</p>}</section>;
 return <>
  <form action={write} className={file?'agent-create-form':'agent-webhook-form'}>
   <input type="hidden" name="company" value={company}/><input type="hidden" name="slug" value={slug}/>
   <label>{s('skillAgent')}{' '}<select className="field" name="agent" required value={agent} onChange={event=>setAgent(event.target.value)}>{agents.map(one=><option key={one.id} value={one.id}>{one.name}</option>)}</select></label>
   {file?<label>{s('skillFile')}{' '}<input name="file" type="file" accept=".md,text/markdown" required/></label>
    :<label>{s('skillText')}{' '}<textarea className="field" name="content" dir="ltr" rows={8} required readOnly={!hydrated} aria-describedby={`skill-header-${slug}`} value={text} onChange={event=>setText(event.target.value)}/></label>}
   {!file&&<p className="skill-header-hint" id={`skill-header-${slug}`}>{s('skillHeaderHint')}</p>}
   <button className="button" disabled={!hydrated||pending}>{s(file?'installSkill':'saveSkill')}</button>
  </form>
  {notice}
 </>;
}
