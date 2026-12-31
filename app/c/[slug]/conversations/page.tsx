import '@/app/board.css';
import '@/app/all-conversations.css';
import { i18n } from '@/lib/i18n.mjs';
import { drawnFrom } from '@/lib/screen-read';
import Page from '@/app/page-frame';
import AllConversations from './all-conversations';
import { conversationsScreen } from './screen-read';
import { conversationListPage } from '@/app/all-conversations-actions';
import { ImportFromApp } from '@/app/conversation-import';

// All conversations (#673; design-reference-card: renderConvos): every Conversation of the signed-in person in this
// Company, newest message first, Current, Archived (?tab=archived) or both (?tab=both, #1495), a page at a time, filtered
// and ordered in the page (#1495). An Administrator also chooses Everyone or chosen people (#3902). What it is drawn from
// is its screen's read (screen-read.ts, #5781), which GET /api/screens/conversations answers too.
export default async function AllConversationsPage({params,searchParams}:{params:Promise<{slug:string}>,searchParams:Promise<{tab?:string}>}) {
 const {slug}=await params; const {tab:asked}=await searchParams;
 const {person,data:{company,tab,first,people,lead}}=drawnFrom(await conversationsScreen({slug,tab:asked}));
 const {t}=i18n();
 // The head's "Import from Claude Code or Codex" (#3706; design-reference-layout #/conversations): a writer's import, to
 // the main Agent, as the new-chat page's does to the Agent it is with.
 return <Page title={t('allConversations')} actions={lead?<ImportFromApp slug={slug} company={company} agent={lead}/>:undefined}>
  <main className="board-view board-view--page all-convos h-full"><AllConversations slug={slug} company={company} person={person} tab={tab} first={first} people={people??undefined} conversationListPage={conversationListPage}/></main>
 </Page>;
}
