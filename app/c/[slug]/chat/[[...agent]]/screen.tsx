import { i18n } from '@/lib/i18n.mjs';
import Page from '@/app/page-frame';
import type { AgentDetailsView } from '@/app/agent-details-drawn';
import NewChat from './new-chat';
import type { NewChatScreen } from './screen-read';

/** A new chat drawn from its read (screen-read.ts), by its page and by the Device app (device/screens.tsx). `details`: the Agent's, still on
 * their way, or in place where the page is read again. */
export function NewChatOpened({slug,data:{back,roles,first,...data},details}:{slug:string,data:NewChatScreen,details:Promise<AgentDetailsView>|AgentDetailsView|null}) {
 const {t}=i18n();
 // Another project, or none, is another new Conversation: the chat starts again, with no Agent picked from its chips and
 // no Conversation id kept from a send that failed in the one before. So is New agent beside a new chat: each is a tab (#5035).
 return <Page title={t('chats')} agent={data.agent?.id}>
  <main className="convo-page h-full"><NewChat key={`${data.project??''}${data.newAgent&&!back?'?new=agent':''}`} {...data} details={details} slug={slug} roles={roles??undefined} first={first??undefined} importable={!data.project}/></main>
 </Page>;
}
