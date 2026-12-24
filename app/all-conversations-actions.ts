'use server';
import { withActionLog } from '@/lib/diagnostics.mjs';
import { supabase } from '@/lib/supabase';
import { i18n } from '@/lib/i18n.mjs';
import { actionAllowed, standingIn } from '@/lib/route-permissions.mjs';
import { roleAtLeast } from '@/lib/member-roles.mjs';
import { personConversations } from '@/lib/conversation-list';
import { conversationPage, type ConversationAsked, type ConversationCursor, type ConversationPage, type ConversationTab } from '@/lib/all-conversations';
import { conversationChoices, cursorTokens } from '@/lib/conversation-filter.mjs';
import { ownMessageHits } from '@/lib/conversation-search.mjs';
import { companyEngine } from '@/lib/engine/handle.mjs';

// A page of All conversations (#673): the next one after `after`, or the first of a search, a filter or an order (#1495).
// Any Member reads their own; an Administrator may ask for Everyone or chosen people (#3902), and the database's read
// policy keeps a non-Administrator to their own rows. A failed read is null.
export const conversationListPage=withActionLog('conversationListPage',async function conversationListPage(company:string,tab:ConversationTab,asked:ConversationAsked,after:ConversationCursor|null):Promise<ConversationPage|null> {
 const db=await supabase(); const {data:{user}}=await db.auth.getUser();
 if(!user||!await actionAllowed(db,'conversationListPage',company,undefined,user.id)) return null;
 const {t}=i18n();
 const given=asked&&typeof asked==='object'?asked:{};
 const {show,...choices}=conversationChoices({...given,show:tab});
 const cursor=after&&typeof after.at==='string'&&typeof after.id==='string'&&typeof after.created==='string'
  ?{id:after.id,at:after.at,created:after.created,tokens:cursorTokens(after.tokens),archived:after.archived===true}:null;
 // The rows a list read again goes to; a longer one is read on from there, page after page.
 const reach=Number.isSafeInteger(given.reach)?Math.min(Math.max(given.reach!,0),2000):0;
 const role=await standingIn(db,company,user.id);
 return conversationPage(db,company,{...choices,tab:show,after:cursor,reach},t,{person:user.id,admin:roleAtLeast(role,'owner')});
});


// The one search box (#1476): the names of the reader's own current Conversations, newest first, with each one's Agent,
// for the box to narrow by title in the browser as the person types. Names only, never a message (A148). Any Member
// reads their own; conversation_list keeps it to them in the database. A failed read is null.
type BoxConversation={id:string,title:string,agent:string,agentName:string,at:string};
export const searchBoxConversations=withActionLog('searchBoxConversations',async function searchBoxConversations(company:string):Promise<BoxConversation[]|null> {
 const db=await supabase(); const {data:{user}}=await db.auth.getUser();
 if(!user||!await actionAllowed(db,'searchBoxConversations',company,undefined,user.id)) return null;
 const {t}=i18n();
 const conversations=await personConversations(db,company,t,{person:user.id}).catch(()=>null);
 if(!conversations) return null;
 return conversations.filter(chat=>!chat.archived).sort((a,b)=>b.at.localeCompare(a.at)).map(({id,title,agent,agentName,at})=>({id,title,agent,agentName,at}));
});

// The one search box's "In messages" (#1551): the Engine's own full-text search of each profile the reader's
// Conversations are on, at once, kept to those Conversations' sessions (lib/conversation-search.mjs). Each
// profile is asked for those sessions alone, however many others' hold the words (`searchSessions`, lib/engine/sessions.mjs).
// gtmworks keeps none of it (ADR 0033): the words go to the Engine as typed, and only a Conversation's id and the
// Engine's snippet come back to the box, which draws the title and the Agent from its own read. A profile whose Engine
// does not answer leaves `failed` true and the other profiles' hits as they are. A query of fewer than two characters
// searches nothing. Any Member searches their own; the rows are read as them. A failed read of the rows is null.
type BoxMessageSearch={items:{id:string,snippet:string}[],failed:boolean};
export const searchBoxMessages=withActionLog('searchBoxMessages',async function searchBoxMessages(company:string,q:string):Promise<BoxMessageSearch|null> {
 const db=await supabase(); const {data:{user}}=await db.auth.getUser();
 if(!user||!await actionAllowed(db,'searchBoxMessages',company,undefined,user.id)) return null;
 const text=typeof q==='string'?q.trim().slice(0,200):'';
 if([...text].length<2) return {items:[],failed:false};
 const {t}=i18n();
 const [conversations,engine]=await Promise.all([personConversations(db,company,t,{person:user.id}).catch(()=>null),companyEngine(company).catch(()=>null)]);
 if(!conversations) return null;
 const own=conversations.filter(chat=>!chat.archived&&chat.session&&chat.profile);
 const profiles=[...new Set(own.flatMap(chat=>chat.profile?[chat.profile]:[]))];
 const reads=await Promise.all(profiles.map(async profile=>{
  const handle=engine?.on(profile);
  return handle?handle.sessions.search(text,own.flatMap(chat=>chat.profile===profile&&chat.session?[chat.session]:[])):{state:'unreachable' as const,hits:null};
 }));
 return ownMessageHits(reads,conversations);
});
