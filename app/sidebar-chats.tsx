'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import Link from '@/lib/link';
import { AgentFace } from '@/components/agent-face';
import { faceStateWords } from '@/lib/agent-face-states';
import { Birth } from '@/components/face-moments';
import { ShellIcon } from '@/components/shell-icon';
import { AgentTile, useAgentStates, useSidebarTeam } from './sidebar-live';
import AgentGrid from './agent-grid';
import { useShellPlace } from './shell-place';
import { useAgentAbouts } from './agent-abouts';
import { agentsRead, shownName, useAgentRenames } from './agent-renames';
import NewPrivateChatLink from './new-private-chat-link';
import { FoldButton, useSectionFold } from './sidebar-view';
import { agentPageHref } from '@/lib/agent-page.mjs';

export type SidebarAgent={id:string,name:string,is_default:boolean,fresh:boolean};

// The menu's one list of Agents (ADR 0041 items 1 to 3, #2080). Pressing an Agent's face opens its Team chat, the chat every
// Member who may talk to the Agent reads; a pen on the face, shown under the pointer or the focus, opens a new private
// Conversation with it, and a Viewer, who writes nowhere, has none. The Owner's "New agent" tile stays here (#1012).
// A face is marked while its Team chat's last message is newer than the moment the reader last opened it, as the sidebar's
// poll reads it (lib/team-chat.ts teamChatMarks, #1028); `team` is the Shell's own read until the poll answers. The chat
// open now is never marked. Nothing is kept here as seen: the open is the server's, recorded only once the shown page
// read the chat, so a read that failed leaves the mark for when the reader leaves.
export default function SidebarChats({slug,company,agents,owner,writer,team:drawn}:{slug:string,company:string,agents:readonly SidebarAgent[],owner:boolean,writer:boolean,team:Record<string,string>}) {
 const {t}=useI18n(); const abouts=useAgentAbouts();
 // A name this tab saved since the layout drew these Agents, as Settings at their own address save one (#3139).
 const renamed=useAgentRenames();
 const shown=agents.map(listed=>({...listed,name:shownName(renamed,listed.id,listed.name)}));
 // A new read of the layout gives a new list: what it read stands over this tab's renames.
 useEffect(()=>{ agentsRead(agents.map(listed=>listed.id)); },[agents]);
 const marks=useSidebarTeam()??drawn;
 const place=useShellPlace();
 const open=place.section==='team'?place.agent:undefined;
 // Folded by the chevron beside the head, the faces are not drawn, and stay so after a reload (#3426).
 const {folded}=useSectionFold('agents');
 return <section className="sb-sec" aria-labelledby="lbl-agents">
  <div className="sb-head"><h2 className="sb-label" id="lbl-agents">{t('agents')}</h2><FoldButton section="agents" name={t('agents')} controls="sb-agents"/></div>
  {/* A tile that arrives during the visit flashes once (#134). */}
  {!folded&&<AgentGrid id="sb-agents" company={company} agents={agents.map(agent=>agent.id)}>{shown.map(agent=>{ const about=abouts[agent.id]; const news=!!marks[agent.id]&&agent.id!==open; return <li key={agent.id} className="agent-cell">
   <AgentTile agent={agent.id} href={`/c/${slug}/team/${agent.id}`} named={[t('teamChatWith',agent.name),agent.is_default&&t('mainAgent'),agent.fresh&&t('agentNew'),news&&t('teamChatNew'),about].filter((part):part is string=>!!part)} title={about?`${agent.name} · ${about}`:agent.name} size={24} line={t('teamChat')}>
    <bdi className="agent-tile__name">{agent.name}</bdi>{agent.is_default&&<span className="agent-tile__main" aria-hidden="true">{t('mainAgent')}</span>}
    {agent.fresh&&<><span className="agent-tile__new" aria-hidden="true">{t('agentNew')}</span><Birth agent={agent.id}/></>}
    {news&&<span className="sb-unread sb-unread--dot agent-tile__news" data-new aria-hidden="true"/>}
   </AgentTile>
   {writer&&<NewPrivateChatLink className="agent-cell__pen" slug={slug} agent={agent.id} name={agent.name}/>}
  </li>})}
  {/* Only the Owner adds an Agent; any other Member tells them (#1012). */}
  {owner&&<li><Link className="agent-tile agent-tile--new" href={`/c/${slug}/chat?new=agent`}><span className="agent-tile__plus"><ShellIcon name="plus"/></span><span className="agent-tile__name">{t('newAgent')}</span></Link></li>}
  </AgentGrid>}
 </section>;
}

// The same accessible Agent list as the Chats panel, available while the panel is folded. Each face opens its Agent's
// card beside the strip (design-reference-layout/app/agents.js GW.pops.agentCard): its face, name and Main, state and
// line, with Open its page, Talk for a writer, and Screen; Escape or a press outside closes it back to the face. The
// white dot says the Agent's Team chat has something new, left off while its state already says it waits on the reader.
export function AgentStrip({slug,agents,owner,writer,team={}}:{slug:string,agents:readonly {id:string,name:string,is_default:boolean}[],owner:boolean,writer:boolean,team?:Record<string,string>}) {
 const {t}=useI18n();
 const states=useAgentStates();
 const renamed=useAgentRenames();
 const place=useShellPlace();
 const abouts=useAgentAbouts();
 const marks=useSidebarTeam()??team;
 const openTeam=place.section==='team'?place.agent:undefined;
 const [open,setOpen]=useState<string|null>(null);
 const [tip,setTip]=useState<{key:string,name:string,state?:string,y:number}|null>(null);
 const id=useId();
 const card=useRef<HTMLDivElement>(null);
 const faces=useRef(new Map<string,HTMLButtonElement>());
 const showTip=(element:Element, told:{key:string,name:string,state?:string})=>{
  const box=element.getBoundingClientRect();
  setTip({...told,y:box.top+box.height/2});
 };
 const hideTip=(key:string)=>setTip(told=>told?.key===key?null:told);
 const current=agents.find(agent=>agent.id===open);
 const currentState=current?states(current.id)??'idle':'idle';
 const currentName=current?shownName(renamed,current.id,current.name):'';
 const currentAbout=current?abouts[current.id]:undefined;
 useEffect(()=>{
  if(!open) return;
  card.current?.querySelector<HTMLElement>('a[href],button')?.focus();
  const close=()=>{ const at=faces.current.get(open); setOpen(null); at?.focus(); };
  const keys=(event:KeyboardEvent)=>{ if(event.key==='Escape'&&!event.isComposing) { event.preventDefault(); event.stopPropagation(); close(); } };
  const outside=(event:PointerEvent)=>{ const at=event.target as Node; if(!card.current?.contains(at)&&!faces.current.get(open)?.contains(at)) close(); };
  document.addEventListener('keydown',keys);
  document.addEventListener('pointerdown',outside);
  return ()=>{ document.removeEventListener('keydown',keys); document.removeEventListener('pointerdown',outside); };
 },[open]);
 return <><aside className="astrip" aria-label={t('agents')}>
  {agents.map(agent=>{
   const state=states(agent.id)??'idle';
   const name=shownName(renamed,agent.id,agent.name);
   const stateWord=t(faceStateWords[state]);
   const label=name+' · '+stateWord;
   const news=!!marks[agent.id]&&agent.id!==openTeam;
   return <button key={agent.id} type="button" className="aface" ref={node=>{ if(node) faces.current.set(agent.id,node); else faces.current.delete(agent.id); }}
    aria-haspopup="dialog" aria-expanded={open===agent.id} aria-controls={open===agent.id?id:undefined} aria-label={label}
    aria-current={place.section==='team'&&place.agent===agent.id?'page':undefined}
    onPointerEnter={event=>{ if(event.pointerType!=='touch') showTip(event.currentTarget,{key:agent.id,name,state:stateWord}); }}
    onPointerLeave={()=>hideTip(agent.id)} onFocus={event=>showTip(event.currentTarget,{key:agent.id,name,state:stateWord})} onBlur={()=>hideTip(agent.id)}
    onClick={()=>setOpen(open===agent.id?null:agent.id)}>
    <AgentFace agent={agent.id} size={24} state={state} dot live/>
    {news&&state!=='waiting'&&<span className="newdot" data-new aria-hidden="true"/>}
   </button>;
  })}
  {owner&&<><span className="astrip-sep"/><Link href={`/c/${slug}/chat?new=agent`} aria-label={t('newAgent')}
   onPointerEnter={event=>{ if(event.pointerType!=='touch') showTip(event.currentTarget,{key:'new-agent',name:t('newAgent')}); }}
   onPointerLeave={()=>hideTip('new-agent')} onFocus={event=>showTip(event.currentTarget,{key:'new-agent',name:t('newAgent')})} onBlur={()=>hideTip('new-agent')}><ShellIcon name="plus"/></Link></>}
 </aside>
 {current&&<div ref={card} className="astrip-card" id={id} role="dialog" aria-label={currentName}>
  <div className="astrip-card__head">
   <AgentFace agent={current.id} size={40} state={currentState} dot live/>
   <div className="astrip-card__who">
    <p className="astrip-card__name"><bdi>{currentName}</bdi>{current.is_default&&<span className="astrip-card__main">{t('mainAgent')}</span>}</p>
    <p className="astrip-card__state">{t(faceStateWords[currentState])}</p>
   </div>
  </div>
  {currentAbout&&<p className="astrip-card__about"><bdi dir="auto">{currentAbout}</bdi></p>}
  <div className="astrip-card__acts">
   <Link className="astrip-card__act astrip-card__act--primary" href={agentPageHref(slug,current.id)}>{t('agentCardOpenPage')}</Link>
   {writer&&<Link className="astrip-card__act" href={`/c/${slug}/chat/${current.id}`}>{t('agentCardTalk')}</Link>}
   <Link className="astrip-card__act" href={agentPageHref(slug,current.id,'activity')}>{t('agentCardScreen')}</Link>
  </div>
 </div>}
 {tip&&tip.key!==open&&<span className="astrip-tip" role="tooltip" style={{top:tip.y}}><bdi>{tip.name}</bdi>{tip.state&&<> · {tip.state}</>}</span>}
 </>;
}
