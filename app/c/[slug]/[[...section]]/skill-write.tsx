'use client';
import { startTransition, useActionState, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useHydrated } from '@/lib/hydrated';
import { saveFormKey } from '@/lib/save-key';
import { writeSkill } from './skill-actions';
import type { SkillAnswer, SkillSent } from './skill-answer';
import { useKeptField } from '@/app/kept-text';

// As drawn: a saved Skill also names the Agent it was saved for, as chosen when it was saved.
// A name that is taken keeps what was sent, for the person to send again once they agree to replace that Skill (#4709).
type Shown=null|Exclude<SkillAnswer,{state:'written'|'taken'}>|{state:'written',name:string,agent:string,openKept?:true}|{state:'taken',name:string,agent:string,sent:SkillSent};
// The header a new Skill starts from: the SKILL.md fields the Engine reads. What it takes in them is the Engine's to say.
const starter='---\nname: \ndescription: \n---\n\n';

// One form that writes a SKILL.md into one Agent's own profile: from a file, or from the text typed in its box. The
// answer is drawn beside the form, and the Agent chosen and the text written stay as they were after a refusal, so the
// person changes what was refused and saves again; a saved Skill is named, and the box starts again from the header.
// Its words come from the screen's read (skills.en.json), so no catalogue reaches the browser.
// The form is sent from its own submit, never as `<form action>`: React resets such a form once its action answers, which
// puts the select back on the first Agent while the page still holds the one chosen, and the next save went to the wrong
// Agent. A file is taken out once answered: one changed on disk since it was picked can no longer be read. So its text is
// read here and sent in its place, and is still at hand when the person agrees to replace a Skill of its name. That
// question goes once anything in the form changes: it was asked of what was sent. A file past 128 KB, which no Skill is,
// is never read, and its empty text is refused with the limit.
export default function SkillWrite({company,person,slug,agents,file,words}:{company:string,person:string,slug:string,agents:{id:string,name:string}[],file:boolean,words:Record<string,string>}) {
 const s=(key:string,...values:unknown[])=>words[key].replace(/\{(\d+)\}/g,(_,index)=>String(values[Number(index)] ?? ''));
 const router=useRouter();
 const [agent,setAgent]=useState(agents[0]?.id||''); const [round,setRound]=useState(0);
 // The text written is kept in the person's browser until it is saved (#5222).
 const {value:text,type}=useKeptField(person,`skill:${company}`,starter);
 const [answer,write,pending]=useActionState(async(_previous:Shown,{picked,...given}:SkillSent&{picked?:File}):Promise<Shown>=>{
  let sent=given;
  const send=async()=>{ if(picked) sent={...given,content:picked.size>128*1024?'':await picked.text()}; const answered=await writeSkill(sent); router.refresh(); return answered; };
  // The list of Skills kept from before is read again, whatever was answered: a write that gave no word may be in the Engine. One
  // that never reached the server changed nothing, and a read then would fail too and take the form off the page.
  const done:SkillAnswer=await send().catch(()=>({state:'failed'} as const));
  if(file) setRound(now=>now+1);
  if(done?.state!=='written'&&done?.state!=='taken') return done;
  const named=agents.find(one=>one.id===sent.agent)?.name||'';
  if(done.state==='taken') return {...done,agent:named,sent};
  if(!file) type(starter);
  return {...done,agent:named};
 },null);
 // The question the person left by changing the form.
 const [left,setLeft]=useState<Shown>(null);
 // Read-only until hydrated, and while a save is on its way: text typed into the server-drawn form before this chunk
 // arrives would be lost, and so would text typed during a save that then succeeds and starts the box again.
 const hydrated=useHydrated();
 const why=answer?.state==='rejected'?<li dir="auto">{answer.reason}</li>:answer?.state==='problem'&&Object.hasOwn(words,answer.problem)?<li>{s(answer.problem)}</li>:null;
 const replace=(taken:{name:string,sent:SkillSent})=>{ if(!pending) startTransition(()=>write({...taken.sent,replace:taken.name})); };
 const notice=answer===null||answer===left?null:answer.state==='taken'?<section className="panel agent-notice" role="alert"><p>{s('skillTaken',answer.name,answer.agent)}</p><button type="button" className="button" disabled={pending} onClick={()=>replace(answer)}>{s('skillReplace')}</button></section>
  :answer.state==='written'?<p className="agent-notice" role="status">{s(answer.openKept?'skillSavedOpenKept':'skillSaved',answer.name,answer.agent)}</p>
  :<section className="panel agent-notice" role="alert">{why?<><p>{s('skillNotInstalled')}</p><ul>{why}</ul>{answer.state==='rejected'&&<p>{s('skillEngineRefused')}</p>}</>:<p>{answer.state==='unsure'?s('skillUnsure',answer.name):answer.state==='stopped'&&Object.hasOwn(words,answer.problem)?s(answer.problem):s('skillCouldNotBeChanged')}</p>}</section>;
 return <>
  <form onSubmit={event=>{ event.preventDefault(); if(pending) return; const form=new FormData(event.currentTarget), picked=form.get('file'); startTransition(()=>write({company,slug,agent:String(form.get('agent')),content:file?'':text,...picked instanceof File&&{picked}})); }} onChange={()=>{ if(answer?.state==='taken') setLeft(answer); }} className={file?'agent-create-form':'agent-webhook-form'}>
   <label>{s('skillAgent')}{' '}<select className="field" name="agent" required value={agent} onChange={event=>setAgent(event.target.value)}>{agents.map(one=><option key={one.id} value={one.id}>{one.name}</option>)}</select></label>
   {file?<label>{s('skillFile')}{' '}<input key={round} name="file" type="file" accept=".md,text/markdown" required/></label>
    :<label>{s('skillText')}{' '}<textarea className="field" name="content" data-pasted="markdown" dir="ltr" rows={8} required readOnly={!hydrated||pending} value={text} onChange={event=>type(event.target.value)} onKeyDown={saveFormKey}/></label>}
   <button className="button" disabled={!hydrated||pending}>{s(file?'installSkill':'saveSkill')}</button>
  </form>
  {notice}
 </>;
}
