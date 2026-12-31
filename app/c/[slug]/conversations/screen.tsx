import '@/app/board.css';
import '@/app/all-conversations.css';
import { i18n } from '@/lib/i18n.mjs';
import Page from '@/app/page-frame';
import AllConversations from './all-conversations';
import type { ConversationsScreen } from './screen-read';
import { conversationListPage } from '@/app/all-conversations-actions';
import { ImportFromApp } from '@/app/conversation-import';

/** All conversations drawn from its read, by its page and by the Device app (device/screens.tsx). */
export function ConversationsView({slug,person,data:{company,tab,first,people,lead}}:{slug:string,person:string,data:ConversationsScreen}) {
 const {t}=i18n();
 // The head's "Import from Claude Code or Codex" (#3706; design-reference-layout #/conversations): a writer's import, to
 // the main Agent, as the new-chat page's does to the Agent it is with.
 return <Page title={t('allConversations')} actions={lead?<ImportFromApp slug={slug} company={company} agent={lead}/>:undefined}>
  <main className="board-view board-view--page all-convos h-full"><AllConversations slug={slug} company={company} person={person} tab={tab} first={first} people={people??undefined} conversationListPage={conversationListPage}/></main>
 </Page>;
}
