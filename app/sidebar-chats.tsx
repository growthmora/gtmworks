'use client';
import { useI18n } from '@/lib/i18n-client';
import Link from '@/lib/link';
import { Birth } from '@/components/face-moments';
import { ShellIcon } from '@/components/shell-icon';
import { AgentTile } from './sidebar-live';
import AgentGrid from './agent-grid';
import TeamChatEntries from './team-chat-entries';
import { useAgentAbouts } from './agent-abouts';

export type SidebarAgent={id:string,name:string,speciality?:string,is_default:boolean,fresh:boolean};

// The menu's two lists of the same Agents (#1553): the person's own Conversation with each, under "Private chats", and
// the chat every Member who may talk to the Agent reads, under "Team chats · shared". The heading, and each entry's name
// for a screen reader, say which chat it opens. The Owner's "New agent" tile stays in the first list (#1012).
export default function SidebarChats({slug,company,agents,owner,team}:{slug:string,company:string,agents:readonly SidebarAgent[],owner:boolean,team:Record<string,string>}) {
 const {t}=useI18n(); const abouts=useAgentAbouts();
 return <>
  <section className="sb-sec" aria-labelledby="lbl-agents">
   <h2 className="sb-label" id="lbl-agents">{t('privateChats')}</h2>
   {/* A tile that arrives during the visit flashes once (#134). */}
   <AgentGrid company={company} agents={agents.map(agent=>agent.id)}>{agents.map(agent=>{ const about=abouts[agent.id]??agent.speciality; return <li key={agent.id}>
    <AgentTile agent={agent.id} href={`/c/${slug}/chat/${agent.id}`} named={[t('privateChatWith',agent.name),agent.is_default&&t('mainAgent'),agent.fresh&&t('agentNew'),about].filter((part):part is string=>!!part)} title={about?`${agent.name} · ${about}`:agent.name}>
     <bdi className="agent-tile__name">{agent.name}</bdi>{agent.is_default&&<span className="agent-tile__main" aria-hidden="true">{t('mainAgent')}</span>}
     {agent.fresh&&<><span className="agent-tile__new" aria-hidden="true">{t('agentNew')}</span><Birth agent={agent.id}/></>}
    </AgentTile>
   </li>})}
   {/* Only the Owner adds an Agent; any other Member tells them (#1012). */}
   {owner&&<li><Link className="agent-tile agent-tile--new" href={`/c/${slug}/chat?new=agent`}><span className="agent-tile__plus"><ShellIcon name="plus"/></span><span className="agent-tile__name">{t('newAgent')}</span></Link></li>}
   </AgentGrid>
  </section>
  {/* An Agent's team chat (#1027, ADR 0037): one fixed entry per Agent this Member sees, above the person's own
      Conversations, marked when something new arrived since they last opened it (#1028). */}
  {!!agents.length&&<section className="sb-sec" id="sb-team" aria-label={t('teamChatsShared')}>
   <h2 className="sb-label" id="lbl-team">{t('teamChatsShared')}</h2>
   <TeamChatEntries slug={slug} agents={agents.map(({id,name})=>({id,name}))} marks={team}/>
  </section>}
 </>;
}
