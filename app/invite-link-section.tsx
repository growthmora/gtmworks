'use client';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { inviteRoles } from '@/lib/member-roles.mjs';
import { AgentFace } from '@/components/agent-face';
import { SettingsIcon } from './settings-icons';
import { writeClipboard } from '@/lib/clipboard';
import { toast } from './toast';

// #3704: with the Person's email (and an optional note) the link is also emailed to them; `mail` says what became of that.
export type MakeLink=(label:string,role:string,agents:string[],extra?:{email:string,note:string})=>Promise<{link?:string,error?:string,mail?:'sent'|'notSet'|'notSent'}>;
type LinkAgent={id:string,name:string};
// A made link: the Person's name it was made for and the link itself.
type Made={label:string,link:string,mail?:'sent'|'notSet'|'notSent',email?:string};
type State={step:'closed'}|{step:'form',label:string,role:string,agents:string[],email:string,note:string,error:string,pending:boolean};
const fresh:State={step:'form',label:'',role:'contributor',agents:[],email:'',note:'',error:'',pending:false};
// The longest note, as lib/invite-mail.mjs takes it.
const longestNote=500;
// The made link, held outside the section that shows it (#3171). The page is drawn again after a make
// (app/settings-redraw.ts) and keeps this section in place (tests/drawn-without-reload.ts, #3160), but an answer whose tree
// differs above the section makes React mount a new section where the old one was, in the same commit: held in the old
// one's state, the link, shown only once, would be lost with it. Here
// it has an owner, the section that shows it, which draws it while it owns it. The owner's unmount lets it go, with the
// control that had the focus, and a section of the same Company mounted in that commit takes it; otherwise it is dropped
// once the task ends, so a section drawn later (the page left and opened again), or a second one beside the owner,
// shows none. Done drops it. It is kept in this tab's memory only, never in storage.
type Held=Made&{company:string,owner:object|null,focus?:string};
let held:Held|null=null;
let dropping:ReturnType<typeof setTimeout>|undefined;
const heldWatchers=new Set<()=>void>();
const hold=(next:Held|null)=>{ held=next; for(const watcher of heldWatchers) watcher(); };
const watchHeld=(watcher:()=>void)=>{ heldWatchers.add(watcher); return ()=>{ heldWatchers.delete(watcher); }; };

// "Make an invite link" on the Team page (#950, ADR 0019), for an Administrator: the Person's name as its label, the
// Role it gives (never Administrator) and the Agents the Person will see beside the main Agent, which everyone sees.
// The made link is shown once, in full, with a copy button; nothing keeps it after this form closes, as the database
// holds only its hash. It takes its make as a prop, so its component test renders it with no server action.
export function InviteLinkSection({company,agents,make}:{company:string,agents:LinkAgent[],make:MakeLink}) {
 const {t}=useI18n();
 const [state,setState]=useState<State>({step:'closed'});
 // This section, as the owner of a made link.
 const [self]=useState(()=>({}));
 const current=useSyncExternalStore(watchHeld,()=>held,()=>null);
 const made=current?.owner===self&&current.company===company?current:null;
 const focusNext=useRef<string|null>(null);
 useLayoutEffect(()=>{
  // A new section takes the link its predecessor let go of in the same commit, before the browser paints it closed.
  if(held&&held.owner===null&&held.company===company) { clearTimeout(dropping); focusNext.current=held.focus??null; hold({...held,owner:self,focus:undefined}); }
  return ()=>{
   if(held?.owner!==self) return;
   const active=document.activeElement?.id;
   const left={...held,owner:null,focus:active?.startsWith('lnk-')?active:undefined};
   hold(left); clearTimeout(dropping); dropping=setTimeout(()=>{ if(held===left) hold(null); },0);
  };
 },[company,self]);
 const [copied,setCopied]=useState(false);
 const timer=useRef<ReturnType<typeof setTimeout>>(undefined);
 // The focus waits for its control: a link taken from a predecessor is drawn a render after the section mounts.
 useEffect(()=>{ const target=focusNext.current&&document.getElementById(focusNext.current); if(target) { target.focus(); focusNext.current=null; } });
 useEffect(()=>()=>clearTimeout(timer.current),[]);
 const go=(next:State,focus:string)=>{ focusNext.current=focus; setCopied(false); setState(next); };
 // Done: the link is dropped, and nothing keeps it.
 const done=()=>{ if(held?.owner===self) hold(null); go({step:'closed'},'lnk-toggle'); };
 const roles=inviteRoles(t);
 const submit=async()=>{
  if(state.step!=='form'||state.pending) return;
  const label=state.label.trim();
  if(!label) { go({...state,error:'inviteLinkNameEmpty'},'lnk-label'); return; }
  setState({...state,error:'',pending:true});
  // A make that never answers (the connection dropped) is a failed one, so the form can be used again.
  const email=state.email.trim(), note=state.note.trim();
  if(note&&!email) { go({...state,error:'inviteLinkNoteNeedsEmail'},'lnk-email'); return; }
  const answer=await (email?make(label,state.role,state.agents,{email,note}):make(label,state.role,state.agents)).catch(()=>({error:'inviteLinkFailed'} as {link?:string,error?:string,mail?:'sent'|'notSet'|'notSent'}));
  if(!answer.link) { go({...state,error:answer.error||'inviteLinkFailed',pending:false},'lnk-label'); return; }
  // Held from the answer on: a redraw may draw a new section in this one's place before this one has drawn the link.
  hold({company,label,link:answer.link,mail:answer.mail,email:email||undefined,owner:self});
  go({step:'closed'},'lnk-copy');
 };
 const copy=async()=>{
  if(!made||!await writeClipboard(made.link)) return;
  setCopied(true); clearTimeout(timer.current); timer.current=setTimeout(()=>setCopied(false),2000);
  toast(t('inviteLinkCopied',made.label),{icon:'link'});
 };
 const canShare=typeof navigator!=='undefined'&&typeof navigator.share==='function';
 const share=async()=>{
  if(!made||typeof navigator==='undefined'||typeof navigator.share!=='function') return;
  try { await navigator.share({title:t('inviteLinkFor',made.label),url:made.link}); } catch { /* Closing the phone's share sheet changes nothing. */ }
 };
 if(state.step==='closed'&&!made) return <section className="inv-sec" aria-labelledby="lnk-h"><h3 className="sr-only" id="lnk-h">{t('inviteLinkMake')}</h3>
  <button type="button" className="btn btn--secondary inv-open" id="lnk-toggle" onClick={()=>go(fresh,'lnk-label')}><SettingsIcon name="plus"/><span>{t('inviteLinkMake')}</span></button></section>;
 const head=<h3 className="dp-label" id="lnk-h"><span>{t('inviteLinkMake')}</span><button type="button" className="link-btn" onClick={made?done:()=>go({step:'closed'},'lnk-toggle')}>{made?t('teamDone'):t('cancel')}</button></h3>;
 if(made) return <section className="inv-sec" aria-labelledby="lnk-h">{head}
  <div className="inv">
   <div className="set-field"><label className="set-label" htmlFor="lnk-link">{t('inviteLinkFor',made.label)}</label>
    <div className="inv-row inv-row--link"><input className="set-input" id="lnk-link" type="text" dir="ltr" readOnly value={made.link} aria-describedby="lnk-link-d" onFocus={event=>event.currentTarget.select()}/>
     <span className="inv-actions">
      {canShare&&<button type="button" className="btn btn--secondary inv-go inv-go--flush" id="lnk-share" onClick={()=>void share()}><SettingsIcon name="share"/><span>{t('inviteLinkShare')}</span></button>}
      <button type="button" className="btn btn--primary inv-go inv-go--flush" id="lnk-copy" onClick={()=>void copy()}><SettingsIcon name="copy"/><span aria-live="polite">{copied?t('settingsBackupCopied'):t('inviteLinkCopy')}</span></button>
     </span></div></div>
   <p className="set-hint" id="lnk-link-d">{t('inviteLinkOnce')}</p>
   {made.mail&&<p className={made.mail==='sent'?'set-hint':'set-err'} role="status" id="lnk-mail">{t(made.mail==='sent'?'inviteLinkMailSent':made.mail==='notSet'?'inviteLinkMailNotSet':'inviteLinkMailNotSent',made.email??'')}</p>}
  </div></section>;
 // Closed with a link shown is the made view above; here the form is open.
 if(state.step!=='form') return null;
 const chosen=roles.find(item=>item.key===state.role)||roles[0];
 const toggle=(agent:string)=>setState({...state,agents:state.agents.includes(agent)?state.agents.filter(item=>item!==agent):[...state.agents,agent]});
 return <section className="inv-sec" aria-labelledby="lnk-h">{head}
  <form className="inv" noValidate onSubmit={event=>{event.preventDefault(); void submit();}}>
   <div className="inv-row">
    <div className="set-field"><label className="set-label" htmlFor="lnk-label">{t('inviteLinkLabel')} <span aria-hidden="true">*</span></label>
     <input className="set-input" id="lnk-label" type="text" dir="auto" autoComplete="off" maxLength={120} value={state.label} aria-required="true" aria-describedby="lnk-label-err" aria-invalid={state.error?true:undefined}
      onChange={event=>setState({...state,label:event.target.value,error:state.error&&event.target.value.trim()?'':state.error})}/>
     <span className="set-err" id="lnk-label-err" hidden={!state.error}>{state.error&&t(state.error)}</span></div>
    <div className="set-field"><label className="set-label" htmlFor="lnk-role">{t('settingsRole')}</label>
     <select className="set-input" id="lnk-role" aria-describedby="lnk-role-d" value={state.role} onChange={event=>setState({...state,role:event.target.value})}>{roles.map(item=><option key={item.key} value={item.key}>{item.name}</option>)}</select></div>
   </div>
   <p className="set-hint" id="lnk-role-d">{chosen.name}: {chosen.description}</p>
   {/* Invite by email (#3704): the same link, also sent to the Person's email with the Administrator's note. */}
   <div className="inv-row">
    <div className="set-field"><label className="set-label" htmlFor="lnk-email">{t('inviteLinkEmail')}</label>
     <input className="set-input" id="lnk-email" type="email" dir="ltr" autoComplete="off" maxLength={254} value={state.email} aria-describedby="lnk-email-d"
      onChange={event=>setState({...state,email:event.target.value,error:state.error&&state.error!=='inviteLinkNameEmpty'?'':state.error})}/>
     <span className="set-hint" id="lnk-email-d">{t('inviteLinkEmailHint')}</span></div>
   </div>
   <div className="set-field"><label className="set-label" htmlFor="lnk-note">{t('inviteLinkNote')}</label>
    <textarea className="set-input set-textarea" id="lnk-note" dir="auto" rows={3} maxLength={longestNote} value={state.note} aria-describedby="lnk-note-d" disabled={!state.email.trim()}
     onChange={event=>setState({...state,note:event.target.value})}/>
    <span className="set-hint" id="lnk-note-d">{t('inviteLinkNoteHint',String(longestNote-state.note.length))}</span></div>
   {agents.length>0&&<fieldset className="inv-agents"><legend className="set-label">{t('inviteLinkAgents')}</legend>
    <ul className="panel-card">{agents.map(agent=>{ const on=state.agents.includes(agent.id); return <li className="panel-row" key={agent.id}><AgentFace agent={agent.id} size={24}/>
     <span className="panel-row__text"><span className="panel-row__t"><bdi>{agent.name}</bdi></span></span>
     <button type="button" className="switch" role="switch" aria-checked={on} aria-label={agent.name} onClick={()=>toggle(agent.id)}/></li>; })}</ul>
    <p className="set-hint">{t('inviteLinkMainAgent')}</p></fieldset>}
   <button type="submit" className="btn btn--primary inv-go inv-go--end" disabled={state.pending}>{t('inviteLinkGo')}</button>
  </form></section>;
}
