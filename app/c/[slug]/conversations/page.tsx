import '@/app/board.css';
import '@/app/all-conversations.css';
import { notFound, redirect } from 'next/navigation';
import { i18n } from '@/lib/i18n.mjs';
import { supabase } from '@/lib/supabase';
import { companyReader, removedHref } from '@/lib/company-reader';
import Page from '@/app/page-frame';
import { conversationPage, type ConversationTab } from '@/lib/all-conversations';
import AllConversations from './all-conversations';
import { conversationListPage } from '@/app/all-conversations-actions';
import { companyAgents } from '@/lib/sidebar.mjs';
import { ImportFromApp } from '@/app/conversation-import';
import { roleAtLeast } from '@/lib/member-roles.mjs';
import { formerMembers } from '@/lib/former-members';

// All conversations (#673; design-reference-card: renderConvos): every Conversation of the signed-in person in this
// Company, newest message first, Current, Archived (?tab=archived) or both (?tab=both, #1495), a page at a time, filtered
// and ordered in the page (#1495). An Administrator also chooses Everyone or chosen people (#3902).
export default async function AllConversationsPage({params,searchParams}:{params:Promise<{slug:string}>,searchParams:Promise<{tab?:string}>}) {
 const {slug}=await params; const {tab:asked}=await searchParams;
 const tab:ConversationTab=asked==='archived'||asked==='both'?asked:'current';
 const db=await supabase();
 const [{t},reader]=await Promise.all([i18n(),companyReader(slug)]);
 if(!reader) redirect(`/sign-in?next=${encodeURIComponent(`/c/${slug}/conversations${tab==='current'?'':`?tab=${tab}`}`)}`);
 const {company,role,user}=reader;
 if(reader.removed) redirect(removedHref(reader.removed));
 if(!company||!role) notFound();
 // The list and its counts are one read: a second read could land after the Engine's archived mark and disagree with it
 // (#1636).
 const admin=roleAtLeast(role,'owner');
 const [first,agents,former]=await Promise.all([conversationPage(db,company.id,{tab},t,{person:user.id,admin}),reader.canWrite?companyAgents(db,company.id):Promise.resolve([]),admin?formerMembers(db,company.id):[]]);
 // Those who left are offered after the Members: their Conversations stay.
 const here=new Set(reader.faces.map(face=>face.id));
 const people=[...reader.people,...former.filter(one=>!here.has(one.id)).map(one=>({...one,photo:null,former:true}))];
 // The head's "Import from Claude Code or Codex" (#3706; design-reference-layout #/conversations): a writer's import, to
 // the main Agent, as the new-chat page's does to the Agent it is with.
 const lead=(agents as {id:string,name:string,is_default?:boolean}[]).find(agent=>agent.is_default);
 return <Page title={t('allConversations')} actions={lead?<ImportFromApp slug={slug} company={company.id} agent={{id:lead.id,name:lead.name}}/>:undefined}>
  <main className="board-view board-view--page all-convos h-full"><AllConversations slug={slug} company={company.id} person={user.id} tab={tab} first={first} people={admin?people:undefined} conversationListPage={conversationListPage}/></main>
 </Page>;
}
