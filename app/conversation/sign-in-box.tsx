'use client';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { ShellIcon } from '@/components/shell-icon';
import { named } from '@/lib/bidi';
import type { SignInAsked } from '@/lib/engine/sign-in-asks.mjs';
import { readOrder } from '@/lib/read-order';
import { withinLimit } from '@/lib/within-limit';
import { RequestBox, type Pressers } from '@/app/conversation/request-box';
import en from '@/lib/messages/sign-in-box.en.json';

// The box an Agent puts in a chat when a site on its Screen asks for a sign-in it does not have, or for a one-time code (#5402,
// ADR 0098): drawn while the Turn waits on it (asking-card.tsx), and after it from the session's own step (turn.tsx). What is typed
// goes from the fields to /api/sign-in-box at the press and nowhere else: it is in no state of the page, no message and no draft.
// The server says who may answer, for the box and again at the press. What any such box is made of is request-box.tsx.

const say=(key:string,...values:unknown[])=>(en as Record<string,string>)[key].replace(/\{(\d+)\}/g,(_,index)=>String(values[Number(index)]??''));
/** The site as a browser's address bar names it: its address, with `http` kept, since a password goes there unprotected. */
const address=(site:string)=>site.replace(/^https:\/\//,'');

export type SignInAt={conversation:string,run:string}|{agent:string};
export type SignInEnd=SignInAsked['end']|'closed';
type Box={agent:string,want:'login'|'code',site:string};

function Frame({agent,want,site,end,...box}:Box&{end:SignInEnd|null}&Pick<Parameters<typeof RequestBox>[0],'pressers'|'left'|'error'|'children'>) {
 const closed=!end||end==='given'?undefined:<span role="status">{end==='nobody'?named(say,want==='login'?'nobodyLogin':'nobodyCode',agent):named(say,end,agent)}</span>;
 return <RequestBox {...box} named="sign-in" done={end==='given'} closed={closed} tile={<span className="tool-tile" aria-hidden="true"><ShellIcon name="lock"/></span>}
  title={named(say,want,address(site))} words={{done:say(`${want}Given`),who:names=>named(say,`${want}Who`,names)}}
  facts={<div className="app-box__facts"><p>{say(`${want}Use`)}</p>{want==='login'&&<p>{say('loginRead')}</p>}</div>}/>;
}

/** The box while the Turn waits, and how it ended (`end`) as the live read tells it. `settle`: this page's own press landed. */
export function SignInBox({company,at,request,writer,end,settle,...box}:Box&{company:string,at:SignInAt,request:string,writer:boolean,end:SignInEnd|null,settle:(how:'given'|'declined')=>void}) {
 const [read,setRead]=useState<Pressers|null>(null); const [reads]=useState(readOrder);
 const [shown,setShown]=useState(false); const [sending,setSending]=useState<'give'|'skip'|null>(null); const [error,setError]=useState(''); const [late,setLate]=useState(false);
 const field=useId(); const place=useRef<HTMLDivElement>(null); const held=useRef(false); const {want}=box;
 const where=JSON.stringify({company,request,...at}); const over=end??(late?'late':null);
 useEffect(()=>{
  if(over) return;
  let leave=()=>{},again:ReturnType<typeof setTimeout>|undefined;
  // A code is for whoever sent the message, and who that was is kept a moment after the Turn began: a "no" read before then is not
  // the last word, so it is asked again while the box waits.
  const drawn=(now:Pressers)=>{ setRead(now); if(want==='code'&&writer&&!now.may) again=setTimeout(ask,1000); };
  const ask=()=>{ leave=reads.ask(asked=>withinLimit(asked,signal=>fetch(`/api/sign-in-box?${new URLSearchParams(JSON.parse(where) as Record<string,string>)}`,{cache:'no-store',signal})
   .then(answer=>answer.ok?answer.json() as Promise<Pressers>:null)),drawn,{failed:()=>{ again=setTimeout(ask,4000); }}); };
  ask();
  return ()=>{ leave(); clearTimeout(again); };
 },[where,over,reads,want,writer]);
 // A box that ends under its reader's hands keeps their place in the chat: its fields go, and the box itself takes the focus.
 useEffect(()=>{ if(over&&held.current) place.current?.focus({preventScroll:true}); },[over]);
 const send=async(what:Record<string,unknown>)=>{
  if(sending) return;
  setSending('skip' in what?'skip':'give'); setError('');
  let failure='signInFailed';
  try {
   const answer=await fetch('/api/sign-in-box',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...JSON.parse(where) as object,...what})});
   if(answer.ok) { settle('skip' in what?'declined':'given'); return; }
   const {error:told}=await answer.json() as {error?:string};
   if(told==='signInClosed') { setLate(true); return; }
   if(told&&Object.hasOwn(en,told)) failure=told;
  } catch { /* Said below: nothing came back. */ }
  finally { setSending(null); }
  setError(failure);
 };
 const give=(event:FormEvent<HTMLFormElement>)=>{
  event.preventDefault();
  const form=new FormData(event.currentTarget); const typed=(name:string)=>String(form.get(name)??'');
  if(want==='code') return typed('code').trim()?void send({code:typed('code').trim()}):setError('needCode');
  return typed('username').trim()&&typed('password')?void send({name:typed('username').trim(),password:typed('password')}):setError('needName');
 };
 const later=writer?{label:say('later'),run:()=>void send({skip:true}),busy:!!sending}:undefined;
 const missing=error==='needName'||error==='needCode';
 return <div className="sign-in-box" ref={place} tabIndex={-1} onFocus={()=>{ held.current=true; }} onBlur={event=>{ if(event.relatedTarget) held.current=event.currentTarget.contains(event.relatedTarget); }}>
  <Frame {...box} end={over} pressers={read&&{...read,may:read.may&&writer}} left={later} error={error?say(error):undefined}>
   <form className="app-box__form" method="post" autoComplete="on" onSubmit={give} onInput={()=>{ if(missing) setError(''); }}>
    {want==='login'?<>
     <label className="app-box__field"><span>{say('name')}</span><input className="set-input" name="username" type="text" autoComplete="username" autoCapitalize="none" spellCheck={false} dir="auto" aria-invalid={missing||undefined}/></label>
     <div className="app-box__field"><label htmlFor={field}>{say('password')}</label><span className="sign-in-box__secret">
      <input className="set-input" id={field} name="password" type={shown?'text':'password'} autoComplete="current-password" autoCapitalize="none" spellCheck={false} dir="ltr" aria-invalid={missing||undefined}/>
      <button type="button" className="sign-in-box__show" aria-pressed={shown} aria-controls={field} aria-label={say('show')} title={say(shown?'hide':'show')} onClick={()=>setShown(!shown)}><ShellIcon name="eye"/></button></span></div>
    </>:<label className="app-box__field"><span>{say('codeField')}</span><input className="set-input" name="code" type="text" inputMode="text" autoComplete="one-time-code" autoCapitalize="none" spellCheck={false} dir="ltr" aria-invalid={missing||undefined}/></label>}
    <div className="card__actions">
     <button type="submit" className="btn btn--primary" aria-disabled={!!sending}>{say(sending==='give'?'sending':want==='login'?'save':'use')}</button>
     {later&&<button type="button" className="btn btn--secondary" aria-disabled={later.busy} onClick={later.run}>{later.label}</button>}
    </div>
   </form>
  </Frame>
 </div>;
}

/** What a reply's boxes left (its steps' `signIn`): how the last one for each site ended. */
export function SignInsAsked({asked,agent}:{asked:SignInAsked[],agent:string}) {
 return [...new Map(asked.map(one=>[`${one.want}:${address(one.site)}`,one])).entries()].map(([key,one])=><Frame key={key} agent={agent} want={one.want} site={one.site} end={one.end}/>);
}
