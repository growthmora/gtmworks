'use client';
import { useEffect } from 'react';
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

// The same accessible Agent list as the Chats panel, available while the panel is folded.
export function AgentStrip({slug,agents,owner}:{slug:string,agents:readonly {id:string,name:string}[],owner:boolean}) {
 const {t}=useI18n();
 const states=useAgentStates();
 const renamed=useAgentRenames();
 const place=useShellPlace();
 return <aside className="astrip" aria-label={t('agents')}>
  {agents.map(agent=>{
   const state=states(agent.id)??'idle';
   const name=shownName(renamed,agent.id,agent.name);
   const label=name+' · '+t(faceStateWords[state]);
   return <Link key={agent.id} href={`/c/${slug}/team/${agent.id}`} aria-label={label} title={label}
    aria-current={place.section==='team'&&place.agent===agent.id?'page':undefined}>
    <AgentFace agent={agent.id} size={24} state={state} dot live/>
   </Link>;
  })}
  {owner&&<><span className="astrip-sep"/><Link href={`/c/${slug}/chat?new=agent`} aria-label={t('newAgent')} title={t('newAgent')}><ShellIcon name="plus"/></Link></>}
 </aside>;
}
