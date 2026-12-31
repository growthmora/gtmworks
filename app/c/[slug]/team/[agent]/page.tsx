import { i18n } from '@/lib/i18n.mjs';
import { drawnFrom } from '@/lib/screen-read';
import { agentDetailsView } from '@/app/agent-details-drawn';
import Page from '@/app/page-frame';
import TeamChat from './team-chat';
import TeamChatNotRead from './team-chat-not-read';
import { teamChatScreen } from './screen-read';
import { OpenedMark } from '@/app/agent-made';
import { OpenedHere } from '@/app/sidebar-live';

// An Agent's team chat (#1027, ADR 0037): the Engine's Bot Chat of its profile, opened by pressing the Agent's face in the
// sidebar or its row in the Agents list, and by "Chats" for the main Agent (ADR 0041, #2080); a pen in its head opens a new
// private Conversation with the Agent. The chat is made the first time a Member opens it and found on every later open.
// gtmworks keeps no message of it. What it is drawn from is its screen's read (screen-read.ts, #5785), which
// GET /api/screens/team-chat answers too.
export default async function TeamChatPageView({params}:{params:Promise<{slug:string,agent:string}>}) {
 const {slug,agent:id}=await params;
 const {person,data,rest}=drawnFrom(await teamChatScreen({slug,agent:id}));
 const {t}=i18n();
 const {company,role,personName,name,agent,isNew,chat,resumes}=data;
 // The Agent's details stream in as the Conversation page's do (#4171): the chat is drawn beside them, never behind their reads.
 const details=agent?rest.then(({details:seen})=>agentDetailsView(t,{company:company.id,companyName:company.name,agent:agent.id,name:agent.name,slug,me:person,role},seen!)):null;
 details?.catch(()=>{});
 // Opening an Agent's Team chat is opening the Agent (#2080), whether or not its chat could be read: its "new" mark goes (#13)
 // and it wakes for this reader (#699), as in a private chat.
 const opened=<>{isNew&&<OpenedMark company={company.id} agent={id}/>}{agent&&<OpenedHere company={company.id} agent={id}/>}</>;
 const heading=<span className="heading">{t('chats')}</span>;
 if(!chat)
  return <Page title={t('chats')} tabName={name?t('chatTabsTeam',name):undefined} heading={heading} agent={id}><main className="convo-page h-full">{opened}<TeamChatNotRead slug={slug} company={company.id} agent={id} personName={personName} resumes={resumes} details={details} detailsAgent={agent}/></main></Page>;
 return <Page title={t('chats')} heading={heading} agent={chat.agent.id} holds={{chat:true}}>
  <main className="convo-page h-full">
   {opened}
   <TeamChat slug={slug} company={company.id} agent={agent??chat.agent} personName={personName} record={chat.record} writer={chat.writer} writing={chat.writing} more={chat.more} nextOffset={chat.nextOffset} resumes={resumes} details={details}/>
  </main>
 </Page>;
}
