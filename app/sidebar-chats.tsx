'use client';
import { useEffect, useId, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { useI18n } from '@/lib/i18n-client';
import Link from '@/lib/link';
import { AgentFace } from '@/components/agent-face';
import { faceStateWords } from '@/lib/agent-face-states';
import { Birth } from '@/components/face-moments';
import { ShellIcon } from '@/components/shell-icon';
import { AgentTile, useAgentStates, useSidebarChats, useSidebarTeam } from './sidebar-live';
import AgentGrid from './agent-grid';
import { useShellPlace } from './shell-place';
import { useAgentAbouts } from './agent-abouts';
import { agentsRead, shownName, useAgentRenames } from './agent-renames';
import NewPrivateChatLink from './new-private-chat-link';
import { useBesideItem } from './beside-item';
import { useAddressItems } from './conversation-address';
import { useNarrow } from './frame';
import { MoreMenu } from './more-menu';
import { useShellDetails } from './details-panel';
import { HeadChevron, useSidebarView } from './sidebar-view';
import { agentPageHref } from '@/lib/agent-page.mjs';
import { agentsByName, firstAgents, lastUsedAgents, standingOf, toggleAgentNames } from '@/lib/sidebar.mjs';
import type { SidebarChat } from '@/lib/sidebar-chats';

export type SidebarAgent={id:string,name:string,is_default:boolean,fresh:boolean};

// The menu's one list of Agents (ADR 0041 items 1 to 3, #2080). Pressing an Agent's face opens its Team chat, the chat every
// Member who may talk to the Agent reads; a pen on the face, shown under the pointer or the focus, opens a new private
// Conversation with it, and a Viewer, who writes nowhere, has none. The Owner's "New agent" is the head's + (#1012, #4436).
// The head's chevron turns the names into one line of faces and back; a phone starts with the faces (#4436). Of more than
// eight Agents six show, with every one that waits, works or has something new and the three used last (#5248), then a
// press for the rest.
// A face is marked while its Team chat's last message is newer than the moment the reader last opened it, as the sidebar's
// poll reads it (lib/team-chat.ts teamChatMarks, #1028); `team` is the Shell's own read until the poll answers. The chat
// open now is never marked. Nothing is kept here as seen: the open is the server's, recorded only once the shown page
// read the chat, so a read that failed leaves the mark for when the reader leaves.
export default function SidebarChats({slug,company,agents,owner,writer,team:drawn,chats:drawnChats=null,person}:{slug:string,company:string,agents:readonly SidebarAgent[],owner:boolean,writer:boolean,team:Record<string,string>,chats?:SidebarChat[]|null,person?:string}) {
 const {t}=useI18n(); const abouts=useAgentAbouts();
 // A name this tab saved since the layout drew these Agents, as Settings at their own address save one (#3139).
 const renamed=useAgentRenames();
 const shown=agents.map(listed=>({...listed,name:shownName(renamed,listed.id,listed.name)}));
 // A new read of the layout gives a new list: what it read stands over this tab's renames.
 useEffect(()=>{ agentsRead(agents.map(listed=>listed.id)); },[agents]);
 const marks=useSidebarTeam()??drawn; const polledChats=useSidebarChats();
 const place=useShellPlace();
 const open=place.section==='team'?place.agent:undefined;
 const {view,change}=useSidebarView(); const narrow=useNarrow(); const names=agentsByName(view,narrow);
 const beside=useBesideItem(), address=useAddressItems();
 const states=useAgentStates(); const fresh=(agent:SidebarAgent)=>agent.fresh||!!marks[agent.id]&&agent.id!==open;
 const here=place.chat||place.section==='team'?place.agent:undefined;
 const quiet=(agent:SidebarAgent)=>{ const state=states(agent.id)??'idle'; return state==='idle'||state==='asleep'; };
 // A Conversation that waits on the reader, a question it ended on included (#4434), says so of its Agent too.
 const chats=polledChats??drawnChats??[];
 const asking=new Set(chats.flatMap(chat=>chat.agent&&standingOf(chat,person)==='waiting'?[chat.agent]:[]));
 const used=lastUsedAgents(agents.map(agent=>agent.id),chats.filter(chat=>chat.ownerName===undefined));
 const busy=firstAgents(shown,agent=>agent.is_default||agent.id===here||fresh(agent)||asking.has(agent.id)||used.has(agent.id)||!quiet(agent)).map(agent=>agent.id).join(' ');
 // Which ones show changes with their states: while the pointer or the keyboard is on the list it holds still, so a press
 // never lands on another Agent than the one it was aimed at.
 const [pointed,setPointed]=useState(false); const [keyed,setKeyed]=useState(false); const held=pointed||keyed; const [first,setFirst]=useState(busy);
 if(!held&&first!==busy) setFirst(busy);
 const [whole,setWhole]=useState(false);
 const few=shown.filter(agent=>first.split(' ').includes(agent.id)); const rest=shown.filter(agent=>!few.includes(agent));
 // A phone's line of faces swipes, so it holds them all, those first; a computer's has the number more, as the names do.
 const swipes=narrow&&!names;
 const listed=swipes?[...few,...rest]:whole?shown:few;
 return <section className="sb-sec" aria-labelledby="lbl-agents">
  <div className="sb-head"><h2 className="sb-label" id="lbl-agents">{t('agents')}</h2>
   <HeadChevron name={t('sbAgentsNames')} title={t(names?'sbAgentsShowFaces':'sbAgentsShowNames')} open={names} controls="sb-agents" press={()=>{ setWhole(false); change(was=>toggleAgentNames(was,narrow)); }}/>
   {/* Only the Owner adds an Agent; any other Member tells them (#1012). */}
   {owner&&<Link className="ibtn sb-newagent" href={`/c/${slug}/chat?new=agent`} aria-label={t('newAgent')} title={t('newAgent')}><ShellIcon name="plus"/></Link>}</div>
  <div onPointerEnter={event=>setPointed(event.pointerType!=='touch')} onPointerLeave={()=>setPointed(false)} onFocus={event=>setKeyed(event.target.matches(':focus-visible'))} onBlur={()=>setKeyed(false)}>
  {/* A tile that arrives during the visit flashes once (#134). */}
  <AgentGrid id="sb-agents" company={company} faces={!names} agents={agents.map(agent=>agent.id)}>{listed.map(agent=>{ const about=abouts[agent.id]; const news=!!marks[agent.id]&&agent.id!==open; return <li key={agent.id} className="agent-cell">
   <AgentTile agent={agent.id} href={`/c/${slug}/team/${agent.id}`} named={[t('teamChatWith',agent.name),agent.is_default&&t('mainAgent'),agent.fresh&&t('agentNew'),news&&t('teamChatNew'),about].filter((part):part is string=>!!part)} title={about?`${agent.name} · ${about}`:agent.name}>
    <bdi className="agent-tile__name">{agent.name}</bdi>{agent.is_default&&<span className="agent-tile__main" aria-hidden="true">{t('mainAgent')}</span>}
    {agent.fresh&&<><span className="agent-tile__new" aria-hidden="true">{t('agentNew')}</span><Birth agent={agent.id}/></>}
    {news&&<span className="sb-unread sb-unread--dot agent-tile__news" data-new aria-hidden="true"/>}
   </AgentTile>
   {writer&&<NewPrivateChatLink className="agent-cell__pen" slug={slug} agent={agent.id} name={agent.name}/>}
   {/* A phone has one page, so its cell keeps the pen alone (#5172). */}
   {!narrow&&<MoreMenu label={t('conversationMoreOf',t('teamChatWith',agent.name))} look="circle-btn agent-cell__more" className="more-menu agent-cell__menu" area=".agent-cell" items={[...beside(`team/${agent.id}`),...address(`/c/${slug}/team/${agent.id}`)]}/>}
  </li>})}
  {!swipes&&!!rest.length&&<li className="agent-more"><button type="button" className="thread-showmore" aria-expanded={whole} onClick={()=>setWhole(!whole)}>{whole?t('sbAgentsLess'):t('sbAgentsMore',rest.length)}</button></li>}
  </AgentGrid></div>
 </section>;
}

// The same accessible Agent list as the Chats panel, available while the panel is folded. Each face opens its Agent's
// card beside the strip (design-reference-layout/app/agents.js GW.pops.agentCard): its face, name and Main, state and
// line, with Open its page, Talk for a writer, and Screen; Escape or a press outside closes it back to the face. The face of
// the Agent whose chat is open shows and hides its details beside the chat instead, and leaves the page where it is (#4548). The
// white dot says the Agent's Team chat has something new, left off while its state already says it waits on the reader.
export function AgentStrip({slug,agents,owner,writer,team={}}:{slug:string,agents:readonly {id:string,name:string,is_default:boolean}[],owner:boolean,writer:boolean,team?:Record<string,string>}) {
 const {t}=useI18n();
 const states=useAgentStates();
 const renamed=useAgentRenames();
 const place=useShellPlace();
 const abouts=useAgentAbouts();
 const marks=useSidebarTeam()??team;
 const openTeam=place.section==='team'?place.agent:undefined;
 const {chatAgent,detailsOf,panel:details}=useShellDetails();
 const [open,setOpen]=useState<string|null>(null);
 // Its card gives way when its chat is opened, from the card's own Talk too.
 if(open&&open===detailsOf) setOpen(null);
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
 // The strip outlives the page: a link of the card gives way to the page it opens, unless the press opens a new tab (#4586).
 const follow=(event:ReactMouseEvent)=>{ if(!event.ctrlKey&&!event.metaKey&&!event.shiftKey&&!event.altKey) setOpen(null); };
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
   const here=agent.id===detailsOf;
   return <button key={agent.id} type="button" className="aface" ref={node=>{ if(node) faces.current.set(agent.id,node); else faces.current.delete(agent.id); }}
    aria-haspopup={here?undefined:'dialog'} aria-expanded={here?details.expanded:open===agent.id} aria-controls={here?'details':open===agent.id?id:undefined} aria-label={label}
    aria-current={agent.id===chatAgent?'page':undefined}
    onPointerEnter={event=>{ if(event.pointerType!=='touch') showTip(event.currentTarget,{key:agent.id,name,state:stateWord}); }}
    onPointerLeave={()=>hideTip(agent.id)} onFocus={event=>showTip(event.currentTarget,{key:agent.id,name,state:stateWord})} onBlur={()=>hideTip(agent.id)}
    onClick={event=>{ if(here) details.toggle(event.currentTarget); else setOpen(open===agent.id?null:agent.id); }}>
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
   <Link onClick={follow} className="astrip-card__act astrip-card__act--primary" href={agentPageHref(slug,current.id)}>{t('agentCardOpenPage')}</Link>
   {writer&&<Link onClick={follow} className="astrip-card__act" href={`/c/${slug}/chat/${current.id}`}>{t('agentCardTalk')}</Link>}
   <Link onClick={follow} className="astrip-card__act" href={agentPageHref(slug,current.id,'activity')}>{t('agentCardScreen')}</Link>
  </div>
 </div>}
 {tip&&tip.key!==open&&<span className="astrip-tip" role="tooltip" style={{top:tip.y}}><bdi>{tip.name}</bdi>{tip.state&&<> · {tip.state}</>}</span>}
 </>;
}
