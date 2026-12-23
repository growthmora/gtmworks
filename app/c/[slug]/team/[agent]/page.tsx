import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { i18n } from '@/lib/i18n.mjs';
import { supabase } from '@/lib/supabase';
import { companyReader, removedHref } from '@/lib/company-reader';
import { agentDetails } from '@/app/agent-details-server';
import { panelCookies } from '@/lib/panel-cookies';
import { madeColumns, madeOf } from '@/lib/agent-made';
import Page from '@/app/page-frame';
import { teamChatPage } from '@/lib/team-chat';
import TeamChat from './team-chat';
import TeamChatNotRead from './team-chat-not-read';
import { isUuid } from '@/lib/uuid.mjs';
import { isNewFor } from '@/lib/sidebar.mjs';
import { OpenedMark } from '@/app/agent-made';
import { OpenedHere } from '@/app/sidebar-live';

// An Agent's team chat (#1027, ADR 0037): the Engine's Bot Chat of its profile, opened by pressing the Agent's face in the
// sidebar or its row in the Agents list, and by "Chats" for the main Agent (ADR 0041, #2080); a pen in its head opens a new
// private Conversation with the Agent. The chat is made the first time a Member opens it and found on every later open.
// gtmworks keeps no message of it.
export default async function TeamChatPageView({params}:{params:Promise<{slug:string,agent:string}>}) {
 const {slug,agent:id}=await params;
 const [{t},db,reader]=await Promise.all([i18n(),supabase(),companyReader(slug)]);
 if(!reader) redirect(`/sign-in?next=${encodeURIComponent(`/c/${slug}/team/${id}`)}`);
 const {company,person,user,role}=reader;
 if(reader.removed) redirect(removedHref(reader.removed));
 if(!company||!isUuid(id)) notFound();
 const [chat,{data:row}]=await Promise.all([teamChatPage(db,{company:company.id,agent:id}),db.from('hermes_agents').select(`id,connection_id,name,is_default,${madeColumns}`).eq('id',id).eq('company_id',company.id).maybeSingle()]);
 if(chat.state==='missing') notFound();
 const agentName=('agent' in chat?chat.agent.name:null)??row?.name??'';
 const detailsAgent=row&&agentName?{id,connection_id:row.connection_id,name:agentName,main:row.is_default,made:madeOf(row,user.id)}:null;
 // The Agent's details stream in as the Conversation page's do (#4171): the chat is drawn beside them, never behind their reads.
 const details=detailsAgent?agentDetails(db,{company:company.id,companyName:company.name,agent:detailsAgent.id,name:detailsAgent.name,slug,me:user.id,role}):null;
 details?.catch(()=>{});
 const detailsOpen=(await cookies()).get(panelCookies.details)?.value!=='0';
 // Opening an Agent's Team chat is opening the Agent (#2080), whether or not its chat could be read: its "new" mark goes (#13)
 // and it wakes for this reader (#699), as in a private chat.
 const opened=<>{row&&isNewFor(row,user.id)&&<OpenedMark company={company.id} agent={id}/>}{row&&<OpenedHere company={company.id} agent={id}/>}</>;
 if(chat.state==='unread'||chat.state==='failed')
  return <Page title={t('chats')} heading={<span className="heading">{t('chats')}</span>} agent={id}><main className="convo-page h-full">{opened}<TeamChatNotRead slug={slug} company={company.id} agent={id} personName={person?.name??''} details={details} detailsAgent={detailsAgent} detailsOpen={detailsOpen}/></main></Page>;
 return <Page title={t('chats')} heading={<span className="heading">{t('chats')}</span>} agent={chat.agent.id}>
  <main className="convo-page h-full">
   {opened}
   <TeamChat slug={slug} company={company.id} agent={detailsAgent??{id:chat.agent.id,name:chat.agent.name}} personName={person?.name??''} record={chat.record} writer={chat.writer} writing={chat.writing} more={chat.more} nextOffset={chat.nextOffset} details={details} detailsOpen={detailsOpen}/>
  </main>
 </Page>;
}
