'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ShellIcon } from '@/components/shell-icon';
import { choiceDrawn, type Moved } from '@/lib/chat-choice';
import { effortLabelKey, effortLevels, knownEffort } from '@/lib/engine-effort.mjs';
import { useI18n } from '@/lib/i18n-client';
import { readOrder } from '@/lib/read-order';
import { read as readRoute } from '@/lib/together.mjs';
import { focusMenu, useMenu } from '@/app/use-menu';
import { TryAgain } from '@/app/try-again';

// The model and the thinking level of this one Conversation (#5604, ADR 0111), under its message box, for its own person while a
// Manager or an Administrator (app/api/conversation-options says so again). The button names both; its menu holds the models the
// Agent can answer with now, by Provider, the levels the chosen model takes, and "Use the Agent's default". A pick is the Engine's
// session's alone and is for the next Turn, so while a Turn runs the button only names them.
// The Conversation is read once as it opens, from its stored session; the models are asked for each time the menu opens, never before.
type Choice=import('@/lib/engine/turns/choice.mjs').Choice;
type Model=import('@/lib/engine/models.mjs').OfferedModel;
type Read={choice:Choice|null,models?:Model[]|null,moved?:Moved};
/** The one line under the button; `running` goes with the Turn it is about. */
type Said={kind:'running'|'moved'|'refused',words:string,why?:string}|null;
const route='/api/conversation-options';
/** Null when the route gave no answer; a Conversation with no session to read has no choice. */
async function readChoice(company:string,conversation:string,models:boolean,signal:AbortSignal):Promise<Read|null> {
 const response=await readRoute(`${route}?${new URLSearchParams({company,conversation,choice:'1',...(models?{models:'1'}:{})})}`,{signal});
 if(!response.ok) return null;
 const body=await response.json() as {state?:string,choice?:Choice,models?:Model[]|null,moved?:Moved};
 return body.state==='found'&&body.choice?{choice:body.choice,...(body.moved?{moved:body.moved}:{}),...(models?{models:body.models??null}:{})}:{choice:null};
}
const is=(row:Model,choice:Choice|null)=>row.provider===choice?.provider&&row.model===choice?.model;

export function ChatChoice({company,conversation,running,held}:{company:string,conversation:string,/** A Turn runs, or a message waits to begin one. */ running:boolean,/** A reply waits for its rate limit's reset. */ held:boolean}) {
 const {t}=useI18n(); const {open,setOpen,buttonRef,menuRef,id,keys,close}=useMenu();
 const [choice,setChoice]=useState<Choice|null|undefined>(undefined); const [models,setModels]=useState<Model[]|null|undefined>(undefined);
 const [unread,setUnread]=useState(false); const [saving,setSaving]=useState(false); const [said,setSaid]=useState<Said>(null); const [reads]=useState(readOrder);
 const name=useCallback((to:Moved)=>setSaid({kind:'moved',words:t('chatChoiceMoved',modelName(to.from),modelName(to.to))}),[t]);
 const look=useCallback((listed:boolean)=>reads.ask(signal=>readChoice(company,conversation,listed,signal),
  found=>{ setChoice(found.choice); if(listed) setModels(found.models??null); if(found.moved) name(found.moved); },
  {failed:()=>{ setUnread(true); if(listed) setModels(null); }}),[company,conversation,reads,name]);
 useEffect(()=>look(false),[look]);
 const shut=running||saving; const shown=open&&!shut;
 // Closed for good by a Turn that begins, not only while it runs.
 if(open&&shut) setOpen(false);
 useEffect(()=>{ if(shown) return look(true); },[shown,look]);
 // The rows come after the menu: the focus goes to the model the Conversation is on, unless the person moved it since.
 useEffect(()=>{ if(shown&&models&&menuRef.current&&!menuRef.current.contains(document.activeElement)) focusMenu(menuRef.current); },[shown,models,menuRef]);
 const press=()=>{
  if(saving) return;
  if(running) { setSaid({kind:'running',words:t('chatChoiceRunning')}); return; }
  setSaid(null); setModels(undefined); setOpen(!open);
 };
 const moved=(to:Moved)=>{ name(to); look(false); };
 const control=useRef({open:press,moved}); useEffect(()=>{ control.current={open:press,moved}; });
 useEffect(()=>choiceDrawn(conversation,{open:()=>{ control.current.open(); buttonRef.current?.focus(); },moved:to=>control.current.moved(to)}),[conversation,buttonRef]);
 // A reply that waited for its rate limit's reset goes on by itself, with no send to say it was moved: the read does.
 const waited=useRef(false);
 useEffect(()=>{ const went=waited.current&&!held; waited.current=held; if(went) look(false); },[held,look]);
 const [wasRunning,setWasRunning]=useState(running);
 if(wasRunning!==running) { setWasRunning(running); if(!running&&said?.kind==='running') setSaid(null); }

 async function pick(key:'model'|'effort'|'default',value?:string) {
  close(); setSaving(true); setSaid(null);
  try {
   const response=await fetch(route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,conversation,key,...(value!==undefined?{value}:{})})});
   const body=await response.json().catch(()=>({})) as {state?:string,choice?:Choice,error?:string,why?:string};
   if(response.ok&&body.state==='saved'&&body.choice) { reads.fence(); setChoice(body.choice); return; }
   refused(body.error??'chatOptionFailed',body.why);
  } catch { refused('chatOptionFailed'); }
  finally { setSaving(false); }
 }
 // What the Engine holds now is read again: a change it refused left the old value, and one whose answer was lost may be there.
 function refused(error:string,why?:string) { setSaid({kind:'refused',words:t(error),...(why?{why}:{})}); look(false); }

 if(choice===null) return null;
 const levelName=(level:string)=>t(effortLabelKey(level));
 const row=models?.find(each=>is(each,choice??null));
 const levels=row?.levels??choice?.levels??effortLevels;
 // Before a list was read, a session set to None may be on a model without reasoning: either way it does not think.
 const known=row?.levels??choice?.levels; const thinks=choice&&(known?known.length>0:choice.effort!=='none')?knownEffort(choice.effort):null;
 const model=choice?.model?modelName(choice.model):'';
 const both=model?[model,...thinks?[levelName(thinks)]:[]].join(' · '):'';
 const providers=[...new Map((models??[]).map(each=>[each.provider,each.providerName])).entries()];
 return <div className="chat-choice" onKeyDown={shown?keys:undefined}>
  <button ref={buttonRef} type="button" className="chat-choice__b" aria-haspopup="menu" aria-expanded={shown} aria-controls={shown?id:undefined} aria-disabled={shut||undefined} aria-busy={saving||choice===undefined&&!unread||undefined}
   aria-label={both?t('chatChoiceIs',both):t('chatChoiceLabel')} title={running?t('chatChoiceRunning'):both||undefined} onClick={press}>
   {both?<><bdi className="chat-choice__m" dir="ltr">{model}</bdi>{thinks&&<span className="chat-choice__l">{levelName(thinks)}</span>}</>:<span className="chat-choice__m">{t('chatChoiceLabel')}</span>}
   <ShellIcon name="chevronDown"/></button>
  {shown&&<div ref={menuRef} className="menu chat-choice__menu" id={id} role="menu" aria-label={t('chatChoiceLabel')}>
   <div className="chat-choice__models">
    {models===undefined&&<p className="chat-choice__line" role="status">{t('chatChoiceReading')}</p>}
    {models===null&&<p className="chat-choice__line" role="alert"><span>{t('chatChoiceUnread')}</span> <TryAgain again={()=>look(true)}/></p>}
    {models?.length===0&&<p className="chat-choice__line" role="status">{t('chatChoiceNone')}</p>}
    {models&&providers.map(([provider,name])=><div key={provider} role="group" aria-label={name}><div className="menu__label" aria-hidden="true">{name}</div>
     {models.filter(each=>each.provider===provider).map(each=>{ const on=is(each,choice??null); return <button key={each.model} type="button" className="menu__item" role="menuitemradio" aria-checked={on} onClick={()=>on?close():void pick('model',`${each.provider}/${each.model}`)}>
      <span className="menu__t"><bdi dir="ltr">{modelName(each.model)}</bdi></span>{on&&<ShellIcon name="check"/>}</button>; })}</div>)}
   </div>
   {models&&levels.length>0&&<div className="chat-choice__levels" role="group" aria-label={t('chatChoiceLevel')}><div className="menu__label" aria-hidden="true">{t('chatChoiceLevel')}</div>
    <div className="chat-choice__row">{levels.map(level=><button key={level} type="button" className="chat-choice__chip" role="menuitemradio" aria-checked={level===thinks} onClick={()=>level===thinks?close():void pick('effort',level)}><span className="menu__t">{levelName(level)}</span></button>)}</div></div>}
   {models!==undefined&&choice?.agent&&<div className="chat-choice__own"><button type="button" className="menu__item" role="menuitem" onClick={()=>void pick('default')}><ShellIcon name="regen"/>
    <span className="menu__t">{t('chatChoiceDefault')}<span className="menu__d"><bdi dir="ltr">{modelName(choice.agent.model??'')}</bdi> · {levelName(choice.agent.effort)}</span></span></button></div>}
  </div>}
  {said&&<p className={`chat-choice__said${said.kind==='refused'?' is-bad':''}`} role={said.kind==='refused'?'alert':'status'}>{said.words}{said.why&&<> <bdi dir="auto">{said.why}</bdi></>}</p>}
 </div>;
}
/** A model by its own name, never the maker's folder before it (#2700). */
const modelName=(model:string)=>model.slice(model.lastIndexOf('/')+1);
