import { after } from 'next/server';
import { headers } from 'next/headers';
import { renderKind } from '@/lib/diagnostics.mjs';
import { logNewChat, markOpen, startOpen } from '@/lib/chat-open-timing';
import { i18n } from '@/lib/i18n.mjs';
import { drawnFrom, type PageParams } from '@/lib/screen-read';
import { pageReadAt } from '@/lib/settings-sections.mjs';
import Page from '@/app/page-frame';
import NewChat from './new-chat';
import { newChatScreen } from './screen-read';

// A new chat with an Agent, drawn from its screen's read (screen-read.ts, #5784), which GET /api/screens/new-chat answers too.
// ?tab=<key> opens the details on that tab.
export default async function AgentChatPage({params,searchParams}:{params:Promise<{slug:string,agent?:string[]}>,searchParams:Promise<PageParams>}) {
 const timing=startOpen(); const {t}=i18n(); const {slug,agent:parts}=await params;
 const render=renderKind(await headers(),`/c/${slug}/chat${parts?`/${parts[0]}`:''}`);
 // Each step's time is written once the response has gone (docs/production-logs.md: new_chat_opened).
 const {data:{back,roles,first,...data},parts:{details}}=drawnFrom(await newChatScreen({slug,agent:parts,asked:await searchParams},company=>after(()=>logNewChat(timing,company,render))));
 markOpen('firstByte',timing);
 // Another project, or none, is another new Conversation: the chat starts again, with no Agent picked from its chips and
 // no Conversation id kept from a send that failed in the one before. So is New agent beside a new chat: each is a tab (#5035).
 return <Page title={t('chats')} agent={data.agent?.id}>
  <main className="convo-page h-full"><NewChat key={`${data.project??''}${data.newAgent&&!back?'?new=agent':''}`} {...data} details={details} slug={slug} readAt={pageReadAt()} roles={roles??undefined} first={first??undefined} importable={!data.project}/></main>
 </Page>;
}
