import { i18n } from '@/lib/i18n.mjs';
import Page from '@/app/page-frame';
import { OpenedHere } from '@/app/sidebar-live';
import { FirstPreview } from '@/app/conversation/first-preview';
import type { AgentDetailsView } from '@/app/agent-details-drawn';
import type { ConversationRecord } from '@/lib/conversation-frame';
import type { FirstMessages } from '@/lib/conversation-messages/first';
import ConversationView, { EngineLoaded } from './conversation';
import type { ConversationScreen } from './screen-read';

/** A Conversation drawn from its read (screen-read.ts), by its page and by the Device app (device/screens.tsx). `details` and `messages` are
 * what the read has in pieces, still on their way; where the page is read again the details are in place, and its transcript has its messages.
 * `drawn` is told once all but the messages is drawn, for the page's log line. */
export function ConversationOpened({slug,person,data,details,messages,drawn}:{slug:string,person:string,data:ConversationScreen,details:Promise<AgentDetailsView>|AgentDetailsView|null,messages?:Promise<FirstMessages>|null,drawn?:()=>void}) {
 const {t}=i18n();
 const {company,frame,agent,mine,acts,writer,personName}=data;
 return <Page title={t('chats')} agent={frame.conversation.agent_id||undefined}>
  {/* Opening one's own Conversation wakes its Agent and sees a failure there, for this reader (#699). */}
  {mine&&<OpenedHere company={company} agent={frame.conversation.agent_id} place={{conversation:frame.conversation.id}}/>}
  <main className="convo-page h-full"><ConversationView slug={slug} agent={agent} details={details} tab={data.tab} company={company} conversation={frame.conversation} title={data.title} titled={data.titled} unnamed={data.unnamed} writer={writer} own={acts} chooses={data.chooses??undefined} person={person} personName={personName} first={data.first??undefined} invites={data.invites} archived={data.archived} modelReadAt={data.modelReadAt??undefined}><Loaded frame={frame} team={data.team} open={data.open} limited={data.limited??undefined} owner={data.owner} first={messages??undefined} drawn={drawn}/></ConversationView></main>
 </Page>;
}

// The chat, drawn from its frame: its messages are its Engine session's, read on their own request (#875). The boundary is
// kept so the page's first bytes leave before the transcript's script.
function Loaded({frame,first,drawn,...chat}:{frame:ConversationRecord,team:boolean,open:boolean,limited?:string,owner:boolean,first?:Promise<FirstMessages>,drawn?:()=>void}) {
 // Everything outside this boundary is drawn by now, so the page's first bytes leave next.
 drawn?.();
 // The first messages the server read are drawn in the page's HTML, and the transcript takes their place once hydrated (#3028).
 return <FirstPreview key={frame.conversation.id} first={first}><EngineLoaded initial={frame} first={first} {...chat}/></FirstPreview>;
}
