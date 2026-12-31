import { i18n } from '@/lib/i18n.mjs';
import Page from '@/app/page-frame';
import { OpenedMark } from '@/app/agent-made';
import { OpenedHere } from '@/app/sidebar-live';
import type { AgentDetailsView } from '@/app/agent-details-drawn';
import TeamChat from './team-chat';
import TeamChatNotRead from './team-chat-not-read';
import type { TeamChatScreen } from './screen-read';

/** An Agent's Team chat drawn from its read (screen-read.ts), by its page and by the Device app (device/screens.tsx). `details`: the Agent's,
 * still on their way, or in place where the page is read again. */
export function TeamChatOpened({slug,data:{id,company,personName,name,agent,isNew,chat,resumes},details}:{slug:string,data:TeamChatScreen,details:Promise<AgentDetailsView>|AgentDetailsView|null}) {
 const {t}=i18n();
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
