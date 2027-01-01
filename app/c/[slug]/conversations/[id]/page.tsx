import { after } from 'next/server';
import { headers } from 'next/headers';
import { carriesWholePage, renderKind } from '@/lib/diagnostics.mjs';
import { drawnFrom, type PageParams } from '@/lib/screen-read';
import { ConversationOpened } from './screen';
import { conversationScreen } from './screen-read';
import { logOpen, markOpen, startOpen } from '@/lib/chat-open-timing';

// A Conversation, drawn from its screen's read (screen-read.ts, #5784), which GET /api/screens/conversation answers too.
// ?tab=<key> opens the Agent's details on that tab.
export default async function ConversationPage({params,searchParams}:{params:Promise<{slug:string,id:string}>,searchParams:Promise<PageParams>}) {
 const timing=startOpen(); const {slug,id}=await params;
 // Whether it was a person's open, a prefetch or the page drawn again (#762). A person's open, or the page read whole ahead
 // of it, is drawn with its newest messages (#3028). A short prefetch or the page drawn again does not ask the Engine: the
 // transcript open already holds its messages, and reads them itself.
 const asked=await headers(), address=`/c/${slug}/conversations/${id}`;
 const {person,data,parts}=drawnFrom(await conversationScreen({slug,id,asked:await searchParams},{withMessages:carriesWholePage(asked,address),
  // Each step's time, written once the response has gone (docs/production-logs.md: chat_opened).
  opened:company=>after(()=>logOpen(timing,company,id,renderKind(asked,address)))}));
 return <ConversationOpened slug={slug} person={person} data={data} {...parts} drawn={()=>markOpen('firstByte')}/>;
}
