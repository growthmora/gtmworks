import 'server-only';
import type { supabase } from './supabase';
import { personConversations, type PersonConversation } from './conversation-list';
import { searchFold } from './arabic-search.mjs';

type Database=Awaited<ReturnType<typeof supabase>>;
type Translate=(key:string,...values:unknown[])=>string;

// All conversations (#673): the reader's own Conversations, newest activity first. Channels were switched off (#923,
// spec #921): their rows stay in the database, unread. `tab` is which list: `current`, or `archived` (#674).
export type ConversationTab='current'|'archived';
export type ListedChat={id:string,title:string,line:string,at:string,face:{id:string,name:string}};
export type ConversationCursor={at:string,id:string};
export type ConversationPage={items:ListedChat[],next:ConversationCursor|null};
export type ConversationCounts={current:number,archived:number};
const conversationPageSize=50;

const oneLine=(text:string|null|undefined)=>(text||'').replace(/\s+/g,' ').trim();
const listedOf=(chat:PersonConversation):ListedChat=>({id:chat.id,title:chat.title,line:oneLine(chat.line),at:chat.at,face:{id:chat.agent,name:chat.agentName}});
const newestFirst=(a:{at:string,id:string},b:{at:string,id:string})=>b.at.localeCompare(a.at)||b.id.localeCompare(a.id);

// The whole of one list: the person's Conversations from their rows and their sessions in the Engine
// (lib/conversation-list.ts), narrowed by a search of titles and previews in the reader's own folding
// (lib/arabic-search.mjs). Null when they could not be read.
async function listOf(db:Database,company:string,tab:ConversationTab,q:string,t:Translate,language:string):Promise<ListedChat[]|null> {
 const archived=tab==='archived';
 const conversations=await personConversations(db,company,t,language).catch(()=>null);
 if(!conversations) return null;
 const wanted=searchFold(q);
 const found=(chat:ListedChat)=>!wanted||searchFold(chat.title).includes(wanted)||searchFold(chat.line).includes(wanted);
 return conversations.filter(chat=>chat.archived===archived).map(listedOf).filter(found).sort(newestFirst);
}

// One page of fifty, the next after `after`. A failed read is null.
export async function conversationPage(db:Database,company:string,{tab='current',q='',after=null}:{tab?:ConversationTab,q?:string,after?:ConversationCursor|null},t:Translate,language:string):Promise<ConversationPage|null> {
 const list=await listOf(db,company,tab,q,t,language);
 if(!list) return null;
 const from=after?list.findIndex(chat=>newestFirst(chat,after)>0):0;
 const rest=from<0?[]:list.slice(from);
 const items=rest.slice(0,conversationPageSize); const last=items.at(-1);
 return {items,next:rest.length>conversationPageSize&&last?{at:last.at,id:last.id}:null};
}

// The two lists' counts, or null when they could not be read: the toolbar then shows none rather than a zero.
export async function conversationCounts(db:Database,company:string,t:Translate,language:string):Promise<ConversationCounts|null> {
 const conversations=await personConversations(db,company,t,language).catch(()=>null);
 if(!conversations) return null;
 const shelved=conversations.filter(chat=>chat.archived).length;
 return {current:conversations.length-shelved,archived:shelved};
}
