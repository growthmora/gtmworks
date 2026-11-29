'use client';
import { useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { AgentFace } from '@/components/agent-face';
import { useShellPlace } from './shell-place';
import { SidebarEntry } from './sidebar-entry';
import { useSidebarTeam } from './sidebar-live';

// The sidebar's team chats (#1027, #1028; design-reference: .thread-item.is-unread): one fixed entry per Agent the reader
// is shown, above their own Conversations. An entry is marked while its chat's last message is newer than the moment the
// reader last opened it, as the sidebar's poll reads it (lib/team-chat.ts teamChatMarks); `marks` is the Shell's own read
// until the poll answers. The chat open now is never marked, and a mark already seen there stays gone after the reader
// leaves it until a newer message arrives, so the mark does not come back for the poll that was read before they opened it.
export default function TeamChatEntries({slug,agents,marks:drawn}:{slug:string,agents:{id:string,name:string}[],marks:Record<string,string>}) {
 const {t}=useI18n();
 const marks=useSidebarTeam()??drawn;
 const place=useShellPlace();
 const open=place.section==='team'?place.agent:undefined;
 const [seen,setSeen]=useState<Record<string,string>>({});
 const shown=open?marks[open]:undefined;
 // The mark of the chat open now is kept as seen while it is drawn (React's state adjusted during the draw).
 if(open&&shown&&seen[open]!==shown) setSeen({...seen,[open]:shown});
 const marked=(agent:string)=>{
  const at=marks[agent];
  if(!at||agent===open) return false;
  const looked=seen[agent];
  return !looked||Date.parse(at)>Date.parse(looked);
 };
 return <ul aria-labelledby="lbl-team">{agents.map(agent=>{ const fresh=marked(agent.id); return <li key={agent.id} className="thread-row">
  <SidebarEntry className={`sb-item thread-item${fresh?' is-unread':''}`} entry={`team/${agent.id}`} href={`/c/${slug}/team/${agent.id}`} title={t('teamChatWith',agent.name)}>
   <span className="thread-item__team" aria-hidden="true"><AgentFace agent={agent.id} size={18}/></span>
   <span className="od-truncate"><bdi>{agent.name}</bdi></span>
   {fresh&&<span className="sb-unread sb-unread--dot" data-new><span className="sr-only">{t('teamChatNew')}</span></span>}
  </SidebarEntry>
 </li>; })}</ul>;
}
