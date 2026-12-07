'use client';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { counted } from '@/lib/i18n.mjs';
import type { CommandNote, CommandSaid } from '@/lib/command-notes';
import type { Agents } from '@/app/conversation/composer';

// A command run from the box (#1490; design-reference-conversation: 2-commands-skills-search, .turn--note): one quiet
// centred line in the thread, its name and the words the Engine answered, never the person's message.
// Hermes's own commands of #1502 say what they did in the reader's language: a /bg links the Conversation it runs in, a
// /btw shows its question and the answer, /agents what runs beside this Conversation, /whoami the reader's Role; and the
// typed session commands of #1509 their buttons' notices.
export function CommandLine({note,slug}:{note:CommandNote,slug:string}) {
 const {t}=useI18n();
 const said=note.said;
 const words=said?<SaidWords said={said} name={note.name} slug={slug}/>
  :note.output.trim()?<span className="turn-note__out" dir="auto">{note.output.trim()}</span>:t('commandRan');
 return <li className="turn turn--note" data-kind="command" data-command={note.name}><p className="turn-note" role="status"><ShellIcon name="slash"/>
  <span><span className="menu__code" dir="ltr">{note.name}</span>{said?.kind==='side'&&<> <bdi dir="auto">{said.asked}</bdi></>} · {words}</span></p></li>;
}
function SaidWords({said,name,slug}:{said:CommandSaid,name:string,slug:string}) {
 const {t,locale}=useI18n();
 const number=(value:number)=>new Intl.NumberFormat(locale).format(value);
 switch(said.kind) {
 case 'whoami': return <span className="turn-note__out">{t('commandWhoami',t(said.role))}</span>;
 case 'needsWords': return <span className="turn-note__out">{t('commandNeedsWords',name)}</span>;
 case 'background': return <><span>{t('commandBackgroundStarted')}</span> <Link className="link-btn" href={`/c/${slug}/conversations/${said.conversation}`}>{t('commandBackgroundOpen')}</Link></>;
 case 'side': return said.answer===null?<span className="turn-note__out">{t('commandSideLate')}</span>:<span className="turn-note__out" dir="auto">{said.answer.trim()||t('commandRan')}</span>;
 case 'agents': return <span className="turn-note__out">{agentsWords(t,said)}</span>;
 case 'steerQueued': return <span className="turn-note__out" dir="auto">{t('commandSteerQueued',said.preview)}</span>;
 case 'steerNext': return <span className="turn-note__out" dir="auto">{t('commandSteerNext',said.preview)}</span>;
 case 'queued': return <span className="turn-note__out" dir="auto">{t('commandQueued',said.preview)}</span>;
 case 'queueCount': return <span className="turn-note__out">{t(...counted('commandQueuedCount',said.count,number(said.count)))}</span>;
 case 'undid': return <span className="turn-note__out">{t(...counted('commandUndid',said.turns,number(said.turns)))}</span>;
 case 'busy': return <span className="turn-note__out">{t('commandBusy',name)}</span>;
 case 'nothing': return <span className="turn-note__out">{t(name==='/retry'?'commandRetryNothing':'commandUndoNothing')}</span>;
 }
}
// The words of /agents as Hermes Desktop lays them out (slash-desktop-commands.ts formatAgents): the sub-agents, each
// under its parent by its depth, with its state and its tool calls, then the background processes still running.
const agentStates:Record<string,string>={running:'commandAgentRunning',completed:'commandAgentDone',done:'commandAgentDone',failed:'commandAgentFailed',error:'commandAgentFailed',interrupted:'commandAgentStopped',cancelled:'commandAgentStopped'};
function agentsWords(t:(key:string,...args:string[])=>string,{agents,processes}:Agents):string {
 if(!agents.length&&!processes.length) return t('commandAgentsNone');
 const lines:string[]=[];
 if(agents.length) {
  lines.push(t('commandAgentsSub',String(agents.length)));
  for(const row of agents) lines.push(`${'  '.repeat(row.depth-1)}- [${agentStates[row.status]?t(agentStates[row.status]):row.status}] ${row.goal||t('commandAgentUnnamed')}${row.tools?` · ${t('commandAgentTools',String(row.tools))}`:''}`);
 }
 if(processes.length) {
  lines.push(t('commandAgentsProcesses',String(processes.length)));
  for(const row of processes) lines.push(`- ${row.command}`);
 }
 return lines.join('\n');
}
