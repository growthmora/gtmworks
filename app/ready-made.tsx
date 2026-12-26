'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { openPage } from '@/app/beside-store';
import { useI18n } from '@/lib/i18n-client';
import { clockOf, useZone } from '@/app/agent-made';
import { dateFormatter } from '@/lib/activity-log.mjs';
import { locale } from '@/lib/i18n.mjs';
import { useLeave } from '@/lib/motion';
import { Dialog, DialogContent, DialogTitle } from '@/components/paperclip/ui/dialog';
import { AgentFace } from '@/components/agent-face';
import { LooksProvider } from '@/lib/agent-looks-client';
import { ShellIcon } from '@/components/shell-icon';
import { AppTile } from '@/components/app-tile';
import { postMessageAnswer } from '@/app/conversation-composer';
import { newId } from '@/lib/new-id';
import { toast } from '@/app/toast';
import { askSending, forgetReadyAsk, readyAsks, setReadyAsk, useReadyAsks, type ReadyAsk } from '@/app/ready-made-asks';
import { useAppsReader, useAppsSheet } from '@/app/apps-sheet-open';
import { useCompanyApps } from '@/app/company-apps-read';
import { ProviderLimitLine } from '@/app/provider-limit';
import type { ProviderLimits } from '@/lib/provider-limit';
import type { ReadyRole } from '@/lib/ready-roles';
import type { RoleMark, RoleMarks } from '@/lib/ready-role-marks';
import enText from '@/lib/messages/ready-made.en.json';
import { named } from '@/addons/plan-board/public/meant.mjs';

type Category=ReadyRole['category'];
// The reference's order of categories (TPL_CATS); one with no role is not offered.
const order:Category[]=['ads','content','numbers','code'];
// A role whose ask was taken, or may have been, opens its Conversation from its card.
const opens=(ask:ReadyAsk|undefined)=>ask?.state==='asked'||ask?.state==='maybe';
// What a card shows of its role's ask (#2983): a press on its way or taken on this page is this page's own; otherwise an
// ask the Engine holds in one of the reader's Conversations with Lead (lib/ready-role-marks.ts) is asked, whatever this
// browser remembers; otherwise what this browser remembers of its own press.
// An ask the Engine says made an Agent since removed no longer counts, so the role can be added again; a press still
// sending, or an ask in another Conversation (one made after the marks were read), still does.
// An ask the Engine ended without finishing (#3193) says so over any press this browser made before that end. An Ask again
// pressed on that failure (`failedAt`, the Engine's own time of it) is this browser's own until a later failure, unless it
// was refused: nothing was sent, so the failure still stands and Ask again is offered again. A press with no `failedAt`
// never counts over a failure in its own Conversation (#3203): its time is when the answer reached this browser, by this
// browser's clock, and the Engine can end that Turn before the answer arrives. Only one in another Conversation (an ask
// made after the marks were read) counts by time. A send on its way is always the browser's (#2878).
type Failed=Extract<RoleMark,{state:'failed'}>;
function failedOf(own:ReadyAsk|undefined,mark:RoleMark|undefined):Failed|undefined {
 if(mark?.state!=='failed'||own?.state==='sending') return undefined;
 if(!own||own.state==='refused'&&own.failedAt!==undefined) return mark;
 if(own.failedAt!==undefined) return own.failedAt>=mark.at?undefined:mark;
 return own.conversation!==mark.conversation&&own.at>mark.at?undefined:mark;
}
function askOf(own:ReadyAsk|undefined,mark:RoleMark|undefined):ReadyAsk|undefined {
 if(failedOf(own,mark)) return undefined;
 if(own?.state==='sending') return own;
 if(mark?.state==='removed'&&own&&mark.conversations.includes(own.conversation)) return undefined;
 if(own?.state==='asked') return own;
 return mark?.state==='asked'?{conversation:mark.conversation,sendKey:'',state:'asked',at:0}:own;
}
// No role is marked: the Engine holds no ask, or could not be read.
const none:RoleMarks={};
// The time of a press's ask, read only in its handler: the compiler takes `add`, handed to a card's foot, for render code.
const clock=()=>Date.now();
const aDay=24*60*60*1000;
// The chat's failures that say the message is still in the box, in the gallery's own words (#2879).
const boxed:Record<string,string>={conversationHermesFailed:'failEngine',conversationModelGone:'failModel',conversationEngineBusy:'failBusy',conversationImageStray:'failStray'};
// An ask asked again runs as Regenerate (#3193), whose refusals name the Engine's two causes in its own words; the
// gallery's say to press Ask again.
const boxedAgain:Record<string,string>={conversationRerunFailed:'againFailEngine',conversationRerunBusy:'againFailBusy',conversationModelGone:'failModel'};

// The ready-made gallery (#14, #189; design-reference: galleryHTML, tplCardHTML, tplGridHTML), at ?new=ready over Lead's
// chat. The cards come from the server (lib/ready-roles.ts), with no role's instructions. The Owner adds a role: Lead
// gets the message that asks for it with the role's instructions, built on the server from the role's id, as the
// Owner's own message, so the Agent made starts with them (#993). The gallery is the Owner's alone: no other Member
// adds an Agent or asks for one (#1012).
// Leaving returns to ?new=agent, where the composer takes the focus, or to the chat a card was opened from (`back`, #3238),
// whose box still holds its words. Every way out plays the dialog's leave first and moves the
// page after it (#130; design-reference: closeModal, tpl-open); the scrim stays until the leave ends. It loads in its
// own chunk with its strings (ready-made.en.json).
// A role's ask outlives the gallery (#2878): its Conversation and send key are kept in this browser (ready-made-asks.ts),
// so a role asked for opens its chat instead of asking again, and a send still on its way when the person leaves is told
// where they land, as a toast, however it ends. What the Engine holds says the rest, in any browser and on any day
// (#2983, `marks`): a role the reader asked Lead for in a Conversation is asked, and one Lead made an Agent from there is
// added, its card opening that Agent; neither offers Add it. An ask the Engine ended without finishing (#3193) says so,
// with the provider's limit and its reset when the Engine named them, and offers Ask again: the Engine's Regenerate of that
// ask in the same Conversation, never a new Conversation, so the role is still asked for once (decision 0192).
// Each App tile says whether the Company connected that App, as Connect apps reads it, and opens Connect apps on it
// (#2983): the gallery leaves first, as the "+" menu closes first (app/plus-menu-apps.tsx), and the sheet opens over Lead's
// chat.
export default function ReadyMade({slug,company,person,agent,companyName,lead,roles,marks:given=none,picked=null,back=false,query:asked=null,category:chosen=null,providerLimit=null}:{slug:string,company:string,person:string,agent:string,companyName:string,lead:string,roles:ReadyRole[],marks?:RoleMarks|Promise<RoleMarks>,picked?:string|null,back?:boolean,query?:string|null,category?:string|null,providerLimit?:ProviderLimits|null}) {
 const {t:say}=useI18n(); const text:Record<string,string>=enText;
 const t=(key:string,...values:string[])=>text[key].replace(/\{(\d+)\}/g,(whole,index:string)=>values[Number(index)]??whole);
 const router=useRouter(); const search=useRef<HTMLInputElement>(null);
 // Opened on one role from the search box (?role=, #3075): its name is in the gallery's search, so its card is the one shown.
 const leaving=useLeave(); const [query,setQuery]=useState(()=>asked??roles.find(role=>role.id===picked)?.role??''); const [category,setCategory]=useState<Category|'all'>(()=>order.includes(chosen as Category)?chosen as Category:'all');
 const [failure,setFailure]=useState('');
 // The marks may still be on their way from the Engine (#4909): the gallery is drawn at once, and adds no role until they are
 // read, so one already asked for is never asked twice. The last ones read stay while newer ones come. A promise the server's
 // page handed over is React's own: its `then` returns nothing to chain on.
 const [landed,setLanded]=useState<RoleMarks|null>(null);
 useEffect(()=>{ if(!('then' in given)) return; let gone=false; const land=(read:RoleMarks)=>{ if(!gone) setLanded(read); }; given.then(land,()=>land(none)); return ()=>{ gone=true; }; },[given]);
 const read='then' in given?landed:given; const marks=read??none;
 // One Conversation and send key per role picked, kept for a retry, a second click, or the gallery opened again, so it
 // is asked once; one ask on its way at a time.
 // The marks are this person's in this Company (#2946).
 const scope=`${company}:${person}`;
 const asks=useReadyAsks(scope);
 const apps=useCompanyApps(useAppsReader(company)); const openApps=useAppsSheet();
 const sending=askSending(asks);
 const chat=(conversation:string)=>`/c/${slug}/conversations/${conversation}`;
 // The send's failures say what the person meets here: there is no box and they typed nothing (#2879). Any other
 // refusal says the chat's own words, which name no box.
 const failed=(key:string,role:string,again=false)=>{ const words=again?boxedAgain:boxed; return key in words?t(words[key],lead,role):say(key); };
 // A send still on its way when the gallery closes must not move the page that took its place.
 const active=useRef(true);
 useEffect(()=>{ active.current=true; return ()=>{ active.current=false; }; },[]);
 // The page moves once the gallery has left: a send that comes back meanwhile changes nothing.
 const leave=(to=`/c/${slug}/chat?new=agent`,then?:()=>void)=>{ active.current=false; leaving.close(()=>{ router.replace(to); then?.(); }); };
 // Closing (the X, Escape, the scrim) goes back to the chat a card was opened from (`back`, #3238); the ways out that ask
 // for an Agent from scratch keep the new-agent address.
 const close=()=>leave(back?`/c/${slug}/chat`:`/c/${slug}/chat?new=agent`);
 // Returning from an App's page puts the gallery back as it was left: its search, category and the card it opened from
 // (#3173).
 const galleryUrl=()=>{ const params=new URLSearchParams({new:'ready'}); if(query.trim()) params.set('q',query); if(category!=='all') params.set('cat',category); if(picked) params.set('role',picked); if(back) params.set('back','chat'); return `/c/${slug}/chat?${params}`; };
 const openApp=(key:string)=>leave(undefined,()=>openApps?.(null,key,undefined,galleryUrl()));
 // An App's state as Connect apps holds it: unknown until its list is read and while the App is still being checked.
 const appLabel=(app:ReadyRole['apps'][number])=>{
  const state=apps?apps.find(item=>item.key===app.key)?.state??'off':undefined;
  return state===undefined||state==='checking'||state==='unchecked'?{on:false,label:t('appOpen',app.name)}:state==='connected'?{on:true,label:t('appOn',app.name)}:{on:false,label:t('appOff',app.name)};
 };
 // "Add it" sends Lead the role's message; Lead makes the Agent with the Engine's own make-Agent tool, which the plugin offers on its profile alone (#1057).
 async function add(role:ReadyRole) {
  // Nothing is asked once the gallery is leaving: what comes back could open nothing (the page is moving on).
  // Read now, not from the last draw: a second press in the same frame finds the first on its way.
  const now=readyAsks(scope);
  if(askSending(now)||!read||!active.current) return;
  setFailure('');
  // Ask again runs the failed ask's row again in its Conversation with a key of its own; a press of a refused or lost
  // one sends the same row and key again.
  const mark=marks[role.id]; const retried=failedOf(now[role.id],mark);
  const known=askOf(now[role.id],mark);
  const pick:Pick<ReadyAsk,'conversation'|'sendKey'|'row'|'failedAt'>=retried?{conversation:retried.conversation,sendKey:newId(),row:retried.row??undefined,failedAt:retried.at}
   :{conversation:known?.conversation??newId(),sendKey:known?.sendKey??newId(),row:known?.row,failedAt:known?.failedAt};
  setReadyAsk(scope,role.id,{...pick,state:'sending',at:clock()});
  // The pick names the role; the server sends Lead its words and instructions (lib/ready-roles.ts: readyRoleAsk, #993).
  // One asked again names the ask's row: the Engine cuts the session there and sends the ask's own words again
  // (lib/conversation-rerun.ts). An answer that the session no longer ends on that row (`nothing`: another tab ran it, or
  // the Conversation went on) asks nothing: the press's mark is let go, the Engine's next read says what the ask came to,
  // and the gallery moves to the chat, where the person sees it.
  const {failure:refused,lost,answer}=await postMessageAnswer(pick.row!==undefined
   ?{company,conversation:pick.conversation,intent:'regenerate',row:pick.row,sendKey:pick.sendKey}
   :{company,conversation:pick.conversation,agent,role:role.id,sendKey:pick.sendKey});
  const at=clock(); const stillOpen=active.current;
  if(!refused&&!lost&&(answer as {state?:string}|null)?.state==='nothing') { forgetReadyAsk(scope,role.id); if(stillOpen) leave(chat(pick.conversation)); return; }
  const open={label:t('open'),run:()=>{ openPage(chat(pick.conversation),router.push); }};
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
  const words=lost?t('maybe',lead,role.role):failed(refused??'conversationFailed',role.role,pick.row!==undefined);
  setReadyAsk(scope,role.id,{...pick,state:lost?'maybe':'refused',at});
  if(stillOpen) setFailure(words);
  else toast(words,{icon:'alert',...(lost?{action:open}:{})});
 }
 // Once the leave has run the gallery is taken out at once, scrim and all, as the reference's dialog.close() does.
 if(leaving.gone) return null;
 const needle=query.trim().toLowerCase();
 // Each chip counts the roles the search finds (#2983): a search that finds nothing reads 0 on every chip.
 const found=named(roles,needle,(role,words)=>role.search.includes(words));
 const shown=found.filter(role=>category==='all'||role.category===category);
 return <Dialog open onOpenChange={next=>{if(!next) close();}}>
  <DialogContent showCloseButton={false} aria-describedby={undefined} className={`gw modal${leaving.closing?' is-closing':''}`} inert={leaving.closing||undefined} overlayClassName="gw-scrim-still" onOpenAutoFocus={event=>{event.preventDefault();search.current?.focus();}} onCloseAutoFocus={event=>event.preventDefault()}>
   <div className="modal__inner">
    <header className="modal__head">
     <div className="modal__titles"><DialogTitle className="modal__title">{t('title')} <bdi>{companyName}</bdi></DialogTitle></div>
     <button type="button" className="circle-btn" aria-label={t('close')} onClick={close}><ShellIcon name="x"/></button>
    </header>
    <div className="modal__tools">
     <label className="tpl-search"><ShellIcon name="search"/><span className="sr-only">{t('search')}</span><input ref={search} id="tpl-q" type="search" autoComplete="off" placeholder={t('searchHint')} value={query} onChange={event=>setQuery(event.target.value)}/></label>
     <div className="tpl-cats" role="group" aria-label={t('categories')}>{(['all',...order.filter(kind=>roles.some(role=>role.category===kind))] as const).map(kind=>
      <button key={kind} type="button" className="chip" aria-pressed={category===kind} onClick={()=>setCategory(kind)}>{t(`category.${kind}`)}<span className="chip__n">{found.filter(role=>kind==='all'||role.category===kind).length}</span></button>)}</div>
     <ProviderLimitLine limits={providerLimit} owner where="gallery" slug={slug}/>
     {failure&&<p role="alert" className="composer-error">{failure}</p>}
    </div>
    {/* Each role's face is the look its Agent would be made with now (lib/ready-roles: readyRoleLooks). */}
    <LooksProvider looks={{agents:Object.fromEntries(roles.map(role=>[`ready-${role.id}`,role.look])),removed:{}}}><div className="tpl-grid" aria-live="polite">{shown.length?shown.map(role=>{ const mark=marks[role.id], failed=failedOf(asks[role.id],mark); return <article key={role.id} className="tpl" aria-labelledby={`tpl-t-${role.id}`}>
     <div className="tpl__top"><span className="tpl__face" aria-hidden="true"><AgentFace agent={`ready-${role.id}`} size={44}/></span>
      <div className="tpl__titles"><h3 className="tpl__role" id={`tpl-t-${role.id}`}>{role.role}</h3><span className="tpl__cat">{t(`category.${role.category}`)}</span></div></div>
     <p className="tpl__line">{role.line}</p>
     {role.handoff&&<p className="tpl__hand"><ShellIcon name="hand"/><span>{role.handoff}</span></p>}
     <FailedLine mark={failed} lead={lead} t={t}/>
     <div className="tpl__foot">
      {/* The tiles draw the apps (design-reference: tplCardHTML), each a button that names its App and its state. */}
      <span className="tpl__tools">{role.apps.map(app=><RoleApp key={app.key} app={app} {...appLabel(app)} open={openApp}/>)}</span>
      <RoleFoot role={role} mark={mark} ask={askOf(asks[role.id],mark)} failed={failed} lead={lead} sending={sending||!read} t={t}
       add={()=>void add(role)} leave={leave} chat={chat} slug={slug}/>
     </div>
    </article>; }):<div className="tpl-empty"><b>{needle?t('noMatch',query.trim()):t('noneHere')}</b>
     {needle&&<div className="tpl-empty__acts"><button type="button" className="btn btn--secondary btn--sm" onClick={()=>{setQuery('');search.current?.focus();}}>{t('clear')}</button></div>}</div>}</div></LooksProvider>
    <footer className="modal__foot tpl-foot"><button type="button" className="btn btn--secondary" onClick={()=>leave()}>{t('scratch')}</button></footer>
   </div>
  </DialogContent>
 </Dialog>;
}

// One App tile of a card (#2983): a button named by its App and its state, with a check at its corner when connected.
function RoleApp({app,on,label,open}:{app:ReadyRole['apps'][number],on:boolean,label:string,open:(key:string)=>void}) {
 return <button type="button" className={`tpl__app${on?' is-on':''}`} aria-label={label} title={label} aria-haspopup="dialog" onClick={()=>open(app.key)}>
  <AppTile app={app}/>{on&&<span className="tpl__app-on" aria-hidden="true"><ShellIcon name="check"/></span>}</button>;
}

// A card's foot past its tiles: what the role's ask came to, and the button it leaves.
function RoleFoot({role,mark,ask,failed,lead,sending,t,add,leave,chat,slug}:{role:ReadyRole,mark:RoleMark|undefined,ask:ReadyAsk|undefined,failed:Failed|undefined,lead:string,sending:boolean,t:(key:string,...values:string[])=>string,add:()=>void,leave:(to:string)=>void,chat:(conversation:string)=>string,slug:string}) {
 // An Agent made from the role opens; nothing is asked again (design-reference: tplCardHTML's added foot).
 if(mark?.state==='made') return <><span className="tpl__added"><ShellIcon name="check"/>{t('added')}</span>
  <button type="button" className="btn btn--secondary btn--sm" aria-label={t('openAgentLabel',mark.name)} onClick={()=>leave(`/c/${slug}/chat/${mark.agent}`)}>{t('openAgent')}</button></>;
 // An ask that did not finish opens its chat, and asks again there when the Engine named the ask's row (#3193).
 if(failed) return <><button type="button" className="btn btn--secondary btn--sm" aria-label={t('openLabel',role.role)} onClick={()=>leave(chat(failed.conversation))}>{t('open')}</button>
  {failed.row!==null&&<button type="button" className="btn btn--secondary btn--sm" aria-label={t('againLabel',lead,role.role)} disabled={sending} onClick={add}>{t('again')}</button>}</>;
 // A role asked for, or maybe asked for, opens its chat; one asked for is not offered again (#2878).
 return <>{ask?.state==='asked'&&<span className="tpl__added"><ShellIcon name="check"/>{t('asked')}</span>}
  {opens(ask)&&<button type="button" className="btn btn--secondary btn--sm" aria-label={t('openLabel',role.role)} onClick={()=>leave(chat(ask?.conversation??''))}>{t('open')}</button>}
  {/* A press of an ask asked again, whose answer was lost, runs that ask again: it reads Ask again, not Add it. */}
  {ask?.state!=='asked'&&<button type="button" className="btn btn--secondary btn--sm" aria-label={ask?.row!==undefined?t('againLabel',lead,role.role):t('addLabel',role.role)} disabled={sending} onClick={add}>{ask?.state==='sending'?t('adding'):ask?.row!==undefined?t('again'):t('add')}</button>}</>;
}

// What a card says of an ask the Engine ended without finishing (#3193): that no Agent was added, and, for a provider's
// limit, when it resets in the reader's own zone (the time alone within a day, else the day with it, as the chat says it).
function FailedLine({mark,lead,t}:{mark:Failed|undefined,lead:string,t:(key:string,...values:string[])=>string}) {
 const zone=useZone();
 const [now]=useState(()=>Date.now());
 if(!mark) return null;
 const when=mark.resetsAt!==undefined?new Date(mark.resetsAt):null;
 const time=when?clockOf(when,zone):'';
 const resets=!when?'':Math.abs(when.getTime()-now)<aDay?t('failedResets',time)
  :t('failedResetsOn',dateFormatter(locale,{weekday:'long',day:'numeric',month:'short',timeZone:zone}).format(when),time);
 return <p className="tpl__failed" role="status"><ShellIcon name="alert"/><span>{t(mark.cause==='rateLimit'?'failedLimit':'failed',lead)}{resets&&` ${resets}`}</span></p>;
}
