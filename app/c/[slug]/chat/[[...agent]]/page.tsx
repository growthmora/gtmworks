import { after } from 'next/server';
import { headers } from 'next/headers';
import { renderKind } from '@/lib/diagnostics.mjs';
import { logNewChat, markOpen, startOpen } from '@/lib/chat-open-timing';
import { drawnFrom, type PageParams } from '@/lib/screen-read';
import { NewChatOpened } from './screen';
import { newChatScreen } from './screen-read';

// A new chat with an Agent, drawn from its screen's read (screen-read.ts, #5784), which GET /api/screens/new-chat answers too.
// ?tab=<key> opens the details on that tab.
export default async function AgentChatPage({params,searchParams}:{params:Promise<{slug:string,agent?:string[]}>,searchParams:Promise<PageParams>}) {
 const timing=startOpen(); const {slug,agent:parts}=await params;
 const render=renderKind(await headers(),`/c/${slug}/chat${parts?`/${parts[0]}`:''}`);
 // Each step's time is written once the response has gone (docs/production-logs.md: new_chat_opened).
 const {data,parts:{details}}=drawnFrom(await newChatScreen({slug,agent:parts,asked:await searchParams},company=>after(()=>logNewChat(timing,company,render))));
 markOpen('firstByte',timing);
 return <NewChatOpened slug={slug} data={data} details={details}/>;
}
