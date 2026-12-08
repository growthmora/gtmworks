import '@/app/board.css';
import '@/app/all-conversations.css';
import { notFound, redirect } from 'next/navigation';
import { getI18n } from '@/lib/i18n-server';
import { supabase } from '@/lib/supabase';
import { companyReader } from '@/lib/company-reader';
import Page from '@/app/page-frame';
import { conversationPage, type ConversationTab } from '@/lib/all-conversations';
import AllConversations from './all-conversations';
import { conversationListPage } from '@/app/all-conversations-actions';

// All conversations (#673; design-reference-card: renderConvos): every Conversation of the signed-in person in this
// Company, newest message first, Current, Archived (?tab=archived) or both (?tab=both, #1495), a page at a time, filtered
// and ordered in the page (#1495).
export default async function AllConversationsPage({params,searchParams}:{params:Promise<{slug:string}>,searchParams:Promise<{tab?:string}>}) {
 const {slug}=await params; const {tab:asked}=await searchParams;
 const tab:ConversationTab=asked==='archived'||asked==='both'?asked:'current';
 const db=await supabase();
 const [{t,language},reader]=await Promise.all([getI18n(),companyReader(slug)]);
 if(!reader) redirect(`/sign-in?next=${encodeURIComponent(`/c/${slug}/conversations${tab==='current'?'':`?tab=${tab}`}`)}`);
 const {company,role,user}=reader;
 if(!company||!role) notFound();
 // The list and its counts are one read: a second read could land after the Engine's archived mark and disagree with it
 // (#1636).
 const first=await conversationPage(db,company.id,{tab},t,language);
 return <Page title={t('allConversations')}>
  <main className="board-view board-view--page all-convos h-full"><AllConversations slug={slug} company={company.id} person={user.id} tab={tab} first={first} conversationListPage={conversationListPage}/></main>
 </Page>;
}
