'use server';
import { withActionLog } from '@/lib/diagnostics.mjs';
import { supabase } from '@/lib/supabase';
import { getI18n } from '@/lib/i18n-server';
import { actionAllowed } from '@/lib/route-permissions.mjs';
import { personConversations } from '@/lib/conversation-list';
import { conversationPage, type ConversationAsked, type ConversationCursor, type ConversationPage, type ConversationTab } from '@/lib/all-conversations';
import { conversationChoices } from '@/lib/conversation-filter.mjs';

// A page of All conversations (#673): the next one after `after`, or the first of a search, a filter or an order (#1495).
// Any Member reads their own; conversation_list keeps it to them in the database. A failed read is null.
export const conversationListPage=withActionLog('conversationListPage',async function conversationListPage(company:string,tab:ConversationTab,asked:ConversationAsked,after:ConversationCursor|null):Promise<ConversationPage|null> {
 const db=await supabase();
 if(!await actionAllowed(db,'conversationListPage',company)) return null;
 const {t,language}=await getI18n();
 const given=asked&&typeof asked==='object'?asked:{};
 const {show,...choices}=conversationChoices({...given,show:tab});
 const cursor=after&&typeof after.at==='string'&&typeof after.id==='string'&&typeof after.created==='string'
  ?{id:after.id,at:after.at,created:after.created,tokens:typeof after.tokens==='number'&&Number.isFinite(after.tokens)?after.tokens:null}:null;
 return conversationPage(db,company,{...choices,tab:show,after:cursor},t,language);
});


// The one search box (#1476): the names of the reader's own current Conversations, newest first, with each one's Agent,
// for the box to narrow by title in the browser as the person types. Names only, never a message (A148). Any Member
// reads their own; conversation_list keeps it to them in the database. A failed read is null.
type BoxConversation={id:string,title:string,agent:string,agentName:string,at:string};
export const searchBoxConversations=withActionLog('searchBoxConversations',async function searchBoxConversations(company:string):Promise<BoxConversation[]|null> {
 const db=await supabase();
 if(!await actionAllowed(db,'searchBoxConversations',company)) return null;
 const {t,language}=await getI18n();
 const conversations=await personConversations(db,company,t,language).catch(()=>null);
 if(!conversations) return null;
 return conversations.filter(chat=>!chat.archived).sort((a,b)=>b.at.localeCompare(a.at)).map(({id,title,agent,agentName,at})=>({id,title,agent,agentName,at}));
});
