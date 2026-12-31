'use client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { openPage } from '@/app/beside-store';
import Link from '@/lib/link';
import { ShellIcon, type ShellIconName } from '@/components/shell-icon';
import { useI18n } from '@/lib/i18n-client';
import { directionOf } from '@/lib/bidi';
import { handedMessage, ways, type Way } from '@/lib/hand-over.mjs';
import { handOverWindow, type Handed } from '@/lib/hand-over-ask';
import { newId } from '@/lib/new-id';
import { commandsRoute, refusalKey, runSlash, type CommandAnswer } from '@/app/conversation/slash';
import { useSidebarRefresh } from '@/app/sidebar-live';
import { toast } from '@/app/toast';
import { useReads } from '@/app/settled';
import './archive-confirm.css';
import './hand-over.css';
import { whileSaving } from '@/app/while-saving';

// "Hand to an Agent" (#5150): the window a node, a Task, a Plan card or an Agent's reply opens from its menu, drawn once for
// every page. It holds the thing's words to be corrected, says where they came from and offers the Engine's own commands that
// fit, each of which one press sends as if typed (lib/hand-over.mjs, app/api/conversation-commands, the same gate). A reply in
// a private Conversation goes to that Conversation; anything else starts a new private one with the Agent picked. Nothing is
// sent, and no Conversation made, before that press; nothing is kept here.
type Agents={id:string,name:string,main:boolean}[];
type Place={slug:string,company:string,agents:Agents};
const looks:Record<Way,{icon:ShellIconName,name:string,note:string,ask:string}>={
 '/btw':{icon:'chat',name:'handOverBtw',note:'handOverBtwNote',ask:'handOverAskBtw'},
 '/bg':{icon:'clock',name:'handOverBg',note:'handOverBgNote',ask:'handOverAskBg'},
 '/goal':{icon:'check',name:'handOverGoal',note:'handOverGoalNote',ask:'handOverAskGoal'},
 '/learn':{icon:'spark',name:'handOverLearn',note:'handOverLearnNote',ask:'handOverAskLearn'},
};
// The sends no answer came back for: the same words sent the same way go again under the same key, whatever was pressed or
// closed in between, so none is sent twice.
const unanswered=new Map<string,{conversation:string,sendKey:string}>();
const kinds={node:{from:'handOverFromNode',says:'handOverSaysNode'},task:{from:'handOverFromTask',says:'handOverSaysTask'},card:{from:'handOverFromCard',says:'handOverSaysCard'},reply:{from:'handOverFromReply',says:'handOverSaysReply'}} as const;

export function HandOver({slug,company,agents}:Place) {
 const [asked,setAsked]=useState<{thing:Handed,key:number}|null>(null);
 useEffect(()=>{
  const open=(thing:Handed)=>setAsked(now=>({thing,key:(now?.key??0)+1}));
  const gone=handOverWindow(open);
  // The Plan board's page is a frame inside this one (addons/plan-board/public/page/hand-over.js). The event
  // taken tells it that there is a window here.
  const fromCard=(event:Event)=>{
   event.preventDefault();
   const {card,words,name}=(event as CustomEvent<{card?:unknown,words?:unknown,name?:unknown}|null>).detail??{};
   if(typeof card==='string'&&typeof words==='string') open({kind:'card',words,href:`/c/${slug}/plan/c/${encodeURIComponent(card)}`,...(typeof name==='string'?{name}:{})});
  };
  window.addEventListener('planboard:hand',fromCard);
  return ()=>{ gone(); window.removeEventListener('planboard:hand',fromCard); };
 },[slug]);
 return asked&&<HandOverWindow key={asked.key} slug={slug} company={company} agents={agents} thing={asked.thing} close={()=>setAsked(null)}/>;
}

function HandOverWindow({slug,company,agents,thing,close}:Place&{thing:Handed,close:()=>void}) {
 const {t}=useI18n(); const router=useRouter(); const refreshList=useSidebarRefresh();
 const href=typeof thing.href==='string'?thing.href:thing.href(slug);
 const box=useRef<HTMLDialogElement>(null); const pressed=useRef(false);
 const [words,setWords]=useState(thing.words); const [own,setOwn]=useState('');
 const [agent,setAgent]=useState(()=>(agents.find(one=>one.main)??agents[0])?.id??'');
 const [busy,setBusy]=useState<Way|null>(null); const [failed,setFailed]=useState(''); const [answer,setAnswer]=useState<string|null>(null);
 const alive=useRef(true);
 const here=thing.conversation; const to=here?here.agent:agent;
 const name=here?here.agentName:agents.find(one=>one.id===agent)?.name??'';
 // What this person may run there, as "/" lists it: a command their Role or the Agent's Engine leaves out is not offered.
 const [draft]=useState(newId); const [reads,setReads]=useState(0); const [order]=useReads(true);
 const [listed,setListed]=useState<{of:string,ways:Way[]|null}|null>(null); const place=`${here?.id??draft}:${to??''}:${reads}`;
 const offered=listed?.of===place?listed.ways:undefined;
 useEffect(()=>{
  const query=new URLSearchParams({company,conversation:here?.id??draft,...(to?{agent:to}:{})});
  return order.ask(async signal=>{ const response=await fetch(`${commandsRoute}?${query}`,{cache:'no-store',signal}); return response.ok?await response.json() as {commands:{name:string}[]}:null; },
   read=>{ const names=new Set(read.commands.map(one=>one.name)); setListed({of:place,ways:ways.filter(way=>names.has(way)&&(way!=='/btw'||!!here))}); },
   {failed:()=>setListed({of:place,ways:null})});
 },[order,company,draft,here,place,to]);
 useLayoutEffect(()=>{ alive.current=true; const dialog=box.current; if(dialog&&!dialog.open) dialog.showModal(); return ()=>{ alive.current=false; }; },[]);
 const hand=async(way:Way)=>{
  if(busy||!words.trim()) return;
  const text=handedMessage(way,{ask:t(looks[way].ask),from:t(kinds[thing.kind].says,`${location.origin}${href}`),words,own});
  const of=JSON.stringify([company,here?.id,to,text]);
  const send=unanswered.get(of)??{conversation:here?.id??newId(),sendKey:newId()};
  unanswered.set(of,send); setBusy(way); setFailed(''); setAnswer(null);
  const {failure,answer:said}=await runSlash<CommandAnswer>(commandsRoute,{company,conversation:send.conversation,...(to?{agent:to}:{}),text,sendKey:send.sendKey});
  const fail=(line:string)=>{ if(alive.current) { setFailed(line); setBusy(null); } else toast(line,{icon:'alert'}); };
  if(failure||!said) return fail(failure?failure==='conversationHermesFailed'?t('handOverNoEngine'):t(failure):t('handOverLost'));
  unanswered.delete(of);
  if(said.state==='side') { if(alive.current) { setAnswer(said.answer??''); setBusy(null); } return; }
  if(said.state==='refused') return fail(t(refusalKey(said.who),said.name));
  if(said.state==='busy') return fail(t('commandBusy',said.name));
  if(said.state!=='started'&&said.state!=='background') return fail(said.state==='output'&&said.output.trim()||t('conversationFailed'));
  const chat=said.state==='background'?said.conversation:send.conversation;
  if(here&&said.state==='started') thing.taken?.(said.run);
  refreshList?.();
  toast(t('handOverSent',name),{action:{label:t('handOverOpen'),run:()=>{ openPage(`/c/${slug}/conversations/${chat}`,router.push); }}});
  box.current?.close();
 };
 const shut=()=>box.current?.close();
 return <dialog ref={box} className="gw modal cf-dlg hand-over" aria-labelledby="ho-title" data-kind={thing.kind} onClose={close}
  onMouseDown={event=>{ pressed.current=event.target===event.currentTarget; }}
  onMouseUp={event=>{ const outside=pressed.current&&event.target===event.currentTarget; pressed.current=false; if(outside&&!busy) shut(); }}>
  <div className="modal__inner">
   <header className="modal__head"><div className="modal__titles"><h2 className="modal__title" id="ho-title">{t('handOver')}</h2>
    <p className="hand-over__from"><span>{t(kinds[thing.kind].from)}</span>{thing.name&&<bdi dir="auto">{thing.name}</bdi>}<Link className="link-btn" href={href} onClick={shut}>{t('handOverBack')}</Link></p></div>
    <button type="button" className="circle-btn" aria-label={t('close')} title={t('close')} onClick={shut}><ShellIcon name="x"/></button></header>
   <div className="modal__body">
    <div><label className="set-label" htmlFor="ho-words">{t('handOverWords')}</label>
     <textarea id="ho-words" data-pasted="words" className="set-input set-textarea" rows={4} dir="auto" value={words} maxLength={20000} readOnly={!!busy} aria-describedby="ho-quote" onChange={event=>setWords(event.target.value)}/>
     <p className="hand-over__note" id="ho-quote">{t('handOverWordsNote')}</p></div>
    <div><label className="set-label" htmlFor="ho-own">{t('handOverOwn')}</label>
     <textarea id="ho-own" data-pasted="words" className="set-input set-textarea" rows={2} dir="auto" value={own} maxLength={4000} readOnly={!!busy} placeholder={t('handOverOwnHint')} onChange={event=>setOwn(event.target.value)}/></div>
    {!here&&<div><label className="set-label" htmlFor="ho-agent">{t('handOverAgent')}</label>
     <select id="ho-agent" className="set-input" value={agent} {...whileSaving(!!busy)} onChange={event=>{ if(busy) return; setAgent(event.target.value); setFailed(''); }}>{agents.map(one=><option key={one.id} value={one.id} dir={directionOf(one.name,'ltr')}>{one.name}</option>)}</select></div>}
    <p className="hand-over__where">{here?t('handOverHere',name):t(thing.team?'handOverTeam':'handOverNew')}</p>
    {offered?<div className="hand-over__ways" role="group" aria-label={t('handOverWays')}>{offered.map(way=><button key={way} type="button" className="hand-over__way" data-way={way} aria-label={t(looks[way].name)} aria-describedby={`ho-note${way.slice(1)}`} aria-busy={busy===way||undefined} disabled={!words.trim()} {...whileSaving(!!busy)} onClick={()=>void hand(way)}>
      <ShellIcon name={looks[way].icon}/><b>{t(looks[way].name)}</b><small id={`ho-note${way.slice(1)}`}>{t(looks[way].note)}</small></button>)}
      {!offered.length&&<p className="hand-over__note" role="status">{t('handOverNoWays')}</p>}</div>
     :offered===null?<p className="hand-over__failed" role="alert">{t('handOverNoEngine')} <button type="button" className="link-btn" onClick={()=>setReads(reads+1)}>{t('handOverAgain')}</button></p>
     :<p className="hand-over__note" role="status">{t('handOverReading')}</p>}
    {busy&&<p className="hand-over__note" role="status">{busy==='/btw'?t('handOverAsking',name):t('handOverSending')}</p>}
    {failed&&<p className="hand-over__failed" role="alert">{failed}</p>}
    {answer!==null&&<section className="hand-over__answer" role="status" aria-label={t('handOverAnswer',name)}><h3>{t('handOverAnswer',name)}</h3><p dir="auto">{answer.trim()||t('commandSideLate')}</p></section>}
   </div>
  </div>
 </dialog>;
}
