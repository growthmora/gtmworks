import { notFound, redirect } from 'next/navigation';
import { getI18n } from '@/lib/i18n-server';
import { supabase } from '@/lib/supabase';
import { companyReader } from '@/lib/company-reader';
import Page from '@/app/page-frame';
import { teamChatPage } from '@/lib/team-chat';
import TeamChat from './team-chat';
import { isUuid } from '@/lib/uuid.mjs';

// An Agent's team chat (#1027, ADR 0037): the Engine's Bot Chat of its profile, opened by pressing the Agent's face in the
// sidebar or its row in the Agents list, and by "Chats" for the main Agent (ADR 0041, #2080); a pen in its head opens a new
// private Conversation with the Agent. The chat is made the first time a Member opens it and found on every later open.
// gtmworks keeps no message of it.
export default async function TeamChatPageView({params}:{params:Promise<{slug:string,agent:string}>}) {
 const {slug,agent:id}=await params;
 const [{t},db,reader]=await Promise.all([getI18n(),supabase(),companyReader(slug)]);
 if(!reader) redirect(`/sign-in?next=${encodeURIComponent(`/c/${slug}/team/${id}`)}`);
 const {company,person}=reader;
 if(!company||!isUuid(id)) notFound();
 const chat=await teamChatPage(db,{company:company.id,agent:id});
 if(chat.state==='missing') notFound();
 if(chat.state==='unread'||chat.state==='failed')
  return <Page title={t('teamChat')}><main className="convo-page h-full"><div className="chat"><div className="transcript"><div className="transcript__col"><p className="note" role="alert">{t('teamChatUnread')}</p></div></div></div></main></Page>;
 return <Page title={t('teamChatWith',chat.agent.name)} agent={chat.agent.id}>
  <main className="convo-page h-full">
   <TeamChat slug={slug} company={company.id} agent={{id:chat.agent.id,name:chat.agent.name}} personName={person?.name??''} record={chat.record} writer={chat.writer} writing={chat.writing} more={chat.more} nextOffset={chat.nextOffset}/>
  </main>
 </Page>;
}
