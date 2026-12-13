'use client';
import { Fragment, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useI18n } from '@/lib/i18n-client';
import { useLeave } from '@/lib/motion';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/paperclip/ui/dialog';
import { AgentFace } from '@/components/agent-face';
import { LooksProvider } from '@/lib/agent-looks-client';
import { ShellIcon } from '@/components/shell-icon';
import { AppTile } from '@/components/app-tile';
import { newId, postMessageAnswer } from '@/app/conversation-composer';
import { toast } from '@/app/toast';
import { askSending, readyAsks, setReadyAsk, useReadyAsks, type ReadyAsk } from '@/app/ready-made-asks';
import type { ReadyRole } from '@/lib/ready-roles';
import enText from '@/lib/messages/ready-made.en.json';
import arText from '@/lib/messages/ready-made.ar.json';

type Category=ReadyRole['category'];
// The reference's order of categories (TPL_CATS); one with no role is not offered.
const order:Category[]=['ads','content','numbers','code'];
// A role whose ask was taken, or may have been, opens its Conversation from its card.
const opens=(ask:ReadyAsk|undefined)=>ask?.state==='asked'||ask?.state==='maybe';
// The chat's failures that say the message is still in the box, in the gallery's own words (#2879).
const boxed:Record<string,string>={conversationHermesFailed:'failEngine',conversationModelGone:'failModel',conversationEngineBusy:'failBusy',conversationImageStray:'failStray'};

// The ready-made gallery (#14, #189; design-reference: galleryHTML, tplCardHTML, tplGridHTML), at ?new=ready over Lead's
// chat. The cards come from the server (lib/ready-roles.ts), with no role's instructions. The Owner adds a role: Lead
// gets the message that asks for it with the role's instructions, built on the server from the role's id, as the
// Owner's own message, so the Agent made starts with them (#993). The gallery is the Owner's alone: no other Member
// adds an Agent or asks for one (#1012).
// Leaving returns to ?new=agent, where the composer takes the focus. Every way out plays the dialog's leave first and moves the
// page after it (#130; design-reference: closeModal, tpl-open); the scrim stays until the leave ends. It loads in its
// own chunk with its strings (ready-made.en.json and ready-made.ar.json).
// A role's ask outlives the gallery (#2878): its Conversation and send key are kept in this browser (ready-made-asks.ts),
// so a role asked for opens its chat instead of asking again, and a send still on its way when the person leaves is told
// where they land, as a toast, however it ends.
export default function ReadyMade({slug,company,person,agent,companyName,alone,lead,roles,picked=null}:{slug:string,company:string,person:string,agent:string,companyName:string,alone:boolean,lead:string,roles:ReadyRole[],picked?:string|null}) {
 const {t:say,language}=useI18n(); const text:Record<string,string>=language==='ar'?arText:enText;
 const t=(key:string,...values:string[])=>text[key].replace(/\{(\d+)\}/g,(whole,index:string)=>values[Number(index)]??whole);
 const router=useRouter(); const search=useRef<HTMLInputElement>(null);
 // Opened on one role from the search box (?role=, #3075): its name is in the gallery's search, so its card is the one shown.
 const leaving=useLeave(); const [query,setQuery]=useState(()=>roles.find(role=>role.id===picked)?.role??''); const [category,setCategory]=useState<Category|'all'>('all');
 const [failure,setFailure]=useState('');
 // One Conversation and send key per role picked, kept for a retry, a second click, or the gallery opened again, so it
 // is asked once; one ask on its way at a time.
 // The marks are this person's in this Company (#2946).
 const scope=`${company}:${person}`;
 const asks=useReadyAsks(scope);
 const sending=askSending(asks);
 const chat=(conversation:string)=>`/c/${slug}/conversations/${conversation}`;
 // The send's failures say what the person meets here: there is no box and they typed nothing (#2879). Any other
 // refusal says the chat's own words, which name no box.
 const failed=(key:string,role:string)=>key in boxed?t(boxed[key],lead,role):say(key);
 // A send still on its way when the gallery closes must not move the page that took its place.
 const active=useRef(true);
 useEffect(()=>{ active.current=true; return ()=>{ active.current=false; }; },[]);
 // The page moves once the gallery has left: a send that comes back meanwhile changes nothing.
 const leave=(to=`/c/${slug}/chat?new=agent`)=>{ active.current=false; leaving.close(()=>router.replace(to)); };
 // "Add it" sends Lead the role's message; Lead makes the Agent with the Engine's own make-Agent tool, which the plugin offers on its profile alone (#1057).
 async function add(role:ReadyRole) {
  // Nothing is asked once the gallery is leaving: what comes back could open nothing (the page is moving on).
  // Read now, not from the last draw: a second press in the same frame finds the first on its way.
  const now=readyAsks(scope);
  if(askSending(now)||!active.current) return;
  setFailure('');
  const known=now[role.id];
  const pick={conversation:known?.conversation??newId(),sendKey:known?.sendKey??newId()};
  setReadyAsk(scope,role.id,{...pick,state:'sending',at:Date.now()});
  // The pick names the role; the server sends Lead its words and instructions (lib/ready-roles.ts: readyRoleAsk, #993).
  const {failure:refused,lost}=await postMessageAnswer({company,conversation:pick.conversation,agent,role:role.id,sendKey:pick.sendKey});
  const at=Date.now(); const stillOpen=active.current;
  const open={label:t('open'),run:()=>router.push(chat(pick.conversation))};
  // Another tab may have had the same key's ask taken meanwhile (#2946): a confirmed ask is never made uncertain again.
  const confirmed=readyAsks(scope)[role.id];
  const taken=lost&&confirmed?.state==='asked'&&confirmed.conversation===pick.conversation&&confirmed.sendKey===pick.sendKey;
  if(!refused&&!lost||taken) {
   setReadyAsk(scope,role.id,{...pick,state:'asked',at});
   // The gallery still open moves to the chat; one the person left says so where they are, with the way to it.
   return stillOpen?leave(chat(pick.conversation)):toast(t('askedToast',lead,role.role),{action:open});
  }
  // No answer that could be read: the server may have taken it. Add it again sends the same key, which the server answers with the ask it
  // took (`again`) while it remembers it.
  const words=lost?t('maybe',lead,role.role):failed(refused??'conversationFailed',role.role);
  setReadyAsk(scope,role.id,{...pick,state:lost?'maybe':'refused',at});
  if(stillOpen) setFailure(words);
  else toast(words,{icon:'alert',...(lost?{action:open}:{})});
 }
 // Once the leave has run the gallery is taken out at once, scrim and all, as the reference's dialog.close() does.
 if(leaving.gone) return null;
 const needle=query.trim().toLowerCase();
 const shown=roles.filter(role=>(category==='all'||role.category===category)&&role.search.includes(needle));
 return <Dialog open onOpenChange={next=>{if(!next) leave();}}>
  <DialogContent showCloseButton={false} className={`gw modal${leaving.closing?' is-closing':''}`} inert={leaving.closing||undefined} overlayClassName="gw-scrim-still" onOpenAutoFocus={event=>{event.preventDefault();search.current?.focus();}} onCloseAutoFocus={event=>event.preventDefault()}>
   <div className="modal__inner">
    <header className="modal__head">
     <div className="modal__titles"><DialogTitle className="modal__title">{t('title')} <bdi>{companyName}</bdi></DialogTitle>
      <DialogDescription className="modal__sub">{alone?t('subAlone',lead):t('subTeam',companyName)}</DialogDescription></div>
     <button type="button" className="circle-btn" aria-label={t('close')} onClick={()=>leave()}><ShellIcon name="x"/></button>
    </header>
    <div className="modal__tools">
     <label className="tpl-search"><ShellIcon name="search"/><span className="sr-only">{t('search')}</span><input ref={search} id="tpl-q" type="search" autoComplete="off" placeholder={t('searchHint')} value={query} onChange={event=>setQuery(event.target.value)}/></label>
     <div className="tpl-cats" role="group" aria-label={t('categories')}>{(['all',...order.filter(kind=>roles.some(role=>role.category===kind))] as const).map(kind=>
      <button key={kind} type="button" className="chip" aria-pressed={category===kind} onClick={()=>setCategory(kind)}>{t(`category.${kind}`)}<span className="chip__n">{roles.filter(role=>kind==='all'||role.category===kind).length}</span></button>)}</div>
     {failure&&<p role="alert" className="composer-error">{failure}</p>}
    </div>
    {/* Each role's face is the look its Agent would be made with now (lib/ready-roles: readyRoleLooks). */}
    <LooksProvider looks={{agents:Object.fromEntries(roles.map(role=>[`ready-${role.id}`,role.look])),removed:{}}}><div className="tpl-grid" aria-live="polite">{shown.length?shown.map(role=><article key={role.id} className="tpl" aria-labelledby={`tpl-t-${role.id}`}>
     <div className="tpl__top"><span className="tpl__face" aria-hidden="true"><AgentFace agent={`ready-${role.id}`} size={44}/></span>
      <div className="tpl__titles"><h3 className="tpl__role" id={`tpl-t-${role.id}`}>{role.role}</h3><span className="tpl__cat">{t(`category.${role.category}`)}{alone?'':` · ${t('team')}`}</span></div></div>
     <p className="tpl__line">{role.line}</p>
     {role.handoff&&<p className="tpl__hand"><ShellIcon name="hand"/><span>{role.handoff}</span></p>}
     <div className="tpl__foot">
      {/* The tiles draw the apps (design-reference: tplCardHTML); a screen reader reads their names. */}
      <span className="tpl__tools">{role.apps.length?<>{role.apps.map(app=><AppTile key={app.key} app={app}/>)}<span className="tpl__apps sr-only">{role.apps.map((app,index)=><Fragment key={app.key}>{index>0&&' · '}<bdi>{app.name}</bdi></Fragment>)}</span></>:<span className="tpl__none">{t('noApps')}</span>}</span>
      {/* A role asked for, or maybe asked for, opens its chat; one asked for is not offered again (#2878). */}
      {opens(asks[role.id])&&<button type="button" className="btn btn--secondary btn--sm" aria-label={t('openLabel',role.role)} onClick={()=>leave(chat(asks[role.id]?.conversation??''))}>{t('open')}</button>}
      {asks[role.id]?.state!=='asked'&&<button type="button" className="btn btn--secondary btn--sm" aria-label={t('addLabel',role.role)} disabled={sending} onClick={()=>void add(role)}>{asks[role.id]?.state==='sending'?t('adding'):t('add')}</button>}
     </div>
    </article>):<div className="tpl-empty"><b>{needle?t('noMatch',query.trim()):t('noneHere')}</b><span>{t('emptyHint')}</span>
     <div className="tpl-empty__acts">{needle&&<button type="button" className="btn btn--secondary btn--sm" onClick={()=>{setQuery('');search.current?.focus();}}>{t('clear')}</button>}
      <button type="button" className="btn btn--secondary btn--sm" onClick={()=>leave()}>{t('scratch')}</button></div></div>}</div></LooksProvider>
    <footer className="modal__foot"><span className="modal__foot-t">{t('notFound')}</span><button type="button" className="btn btn--secondary" onClick={()=>leave()}>{t('scratch')}</button></footer>
   </div>
  </DialogContent>
 </Dialog>;
}
