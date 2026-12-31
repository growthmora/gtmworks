import { after } from 'next/server';
import { headers } from 'next/headers';
import { carriesWholePage, renderKind } from '@/lib/diagnostics.mjs';
import { i18n } from '@/lib/i18n.mjs';
import { drawnFrom, type PageParams } from '@/lib/screen-read';
import Page from '@/app/page-frame';
import ConversationView, { EngineLoaded } from './conversation';
import { conversationScreen } from './screen-read';
import { OpenedHere } from '@/app/sidebar-live';
import { logOpen, markOpen, startOpen } from '@/lib/chat-open-timing';
import { pageReadAt } from '@/lib/settings-sections.mjs';
import { FirstPreview } from '@/app/conversation/first-preview';
import type { ConversationRecord } from '@/lib/conversation-frame';
import type { FirstMessages } from '@/lib/conversation-messages/first';

// A Conversation, drawn from its screen's read (screen-read.ts, #5784), which GET /api/screens/conversation answers too.
// ?tab=<key> opens the Agent's details on that tab.
export default async function ConversationPage({params,searchParams}:{params:Promise<{slug:string,id:string}>,searchParams:Promise<PageParams>}) {
 const timing=startOpen(); const {slug,id}=await params; const {t}=i18n();
 // Whether it was a person's open, a prefetch or the page drawn again (#762). A person's open, or the page read whole ahead
 // of it, is drawn with its newest messages (#3028). A short prefetch or the page drawn again does not ask the Engine: the
 // transcript open already holds its messages, and reads them itself.
 const asked=await headers(), address=`/c/${slug}/conversations/${id}`;
 const {person,data,parts}=drawnFrom(await conversationScreen({slug,id,asked:await searchParams},{withMessages:carriesWholePage(asked,address),
  // Each step's time, written once the response has gone (docs/production-logs.md: chat_opened).
  opened:company=>after(()=>logOpen(timing,company,id,renderKind(asked,address)))}));
 const {company,frame,agent,mine,acts,writer,personName}=data;
 return <Page title={t('chats')} agent={frame.conversation.agent_id||undefined}>
  {/* Opening one's own Conversation wakes its Agent and sees a failure there, for this reader (#699). */}
  {mine&&<OpenedHere company={company} agent={frame.conversation.agent_id} place={{conversation:id}}/>}
  <main className="convo-page h-full"><ConversationView slug={slug} agent={agent} details={parts.details} tab={data.tab} company={company} conversation={frame.conversation} title={data.title} titled={data.titled} unnamed={data.unnamed} writer={writer} own={acts} chooses={data.chooses??undefined} person={person} personName={personName} first={data.first??undefined} invites={data.invites} archived={data.archived} modelReadAt={data.asksModel?pageReadAt():undefined}><Loaded frame={frame} team={data.team} open={data.open} limited={data.limited??undefined} owner={data.owner} first={parts.messages??undefined}/></ConversationView></main>
 </Page>;
}

// The chat, drawn from its frame: its messages are its Engine session's, read on their own request (#875). The boundary is
// kept so the page's first bytes leave before the transcript's script.
function Loaded({frame,first,...chat}:{frame:ConversationRecord,team:boolean,open:boolean,limited?:string,owner:boolean,first?:Promise<FirstMessages>}) {
 // Everything outside this boundary is drawn by now, so the page's first bytes leave next.
 markOpen('firstByte');
 // The first messages read here are drawn in the page's HTML, and the transcript takes their place once hydrated (#3028).
 return <FirstPreview key={frame.conversation.id} first={first}><EngineLoaded initial={frame} first={first} {...chat}/></FirstPreview>;
}
